/**
 * Planar polygon subdivision (half-edge face extraction), exact polygon
 * intersection area via triangulation + Sutherland-Hodgman clipping,
 * and local rigid-pose optimization.
 */

import {
  EPS,
  GEOM_EPS,
  TARGET_AREA,
  add,
  sub,
  cross,
  dot,
  dist,
  distSq,
  lerpPoint,
  signedArea,
  polygonArea,
  ensureCCW,
  simplifyPolygon,
  segmentIntersection,
  projectPointToSegment,
  pointInPolygon,
  polygonBBox,
  polygonCentroid,
  transformPolygon,
} from './geometry.js';

/**
 * Clip a line segment (p0, p1) against a convex polygon (e.g. equilateral triangle T).
 * Returns [q0, q1] or null if outside / degenerate.
 */
export function clipSegmentToConvexPolygon(p0, p1, convexPoly) {
  const poly = ensureCCW(convexPoly);
  let tMin = 0;
  let tMax = 1;
  const d = sub(p1, p0);

  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const edge = sub(b, a);
    // Inward normal for CCW polygon is (-edge.y, edge.x)
    const n = { x: -edge.y, y: edge.x };
    const num = dot(n, sub(a, p0));
    const den = dot(n, d);
    if (Math.abs(den) < EPS) {
      if (num > GEOM_EPS) return null; // parallel and outside
    } else {
      const t = num / den;
      if (den > 0) {
        if (t > tMin) tMin = t;
      } else {
        if (t < tMax) tMax = t;
      }
      if (tMin > tMax + GEOM_EPS) return null;
    }
  }
  const tc0 = Math.max(0, Math.min(1, tMin));
  const tc1 = Math.max(0, Math.min(1, tMax));
  const q0 = lerpPoint(p0, p1, tc0);
  const q1 = lerpPoint(p0, p1, tc1);
  if (dist(q0, q1) < 1e-6) return null;
  return [q0, q1];
}

/**
 * Extract all simple interior polygonal faces produced by slicing outerPoly
 * with a list of straight cut segments [{ a, b }, ...].
 * Handles T-junctions, X-crossings, enclosed polygons, and non-convex faces.
 */
export function subdividePolygonWithSegments(outerPoly, cutSegments, mergeTol = 1e-6) {
  const poly = ensureCCW(outerPoly);
  const allSegs = [];

  for (let i = 0; i < poly.length; i++) {
    allSegs.push({ a: poly[i], b: poly[(i + 1) % poly.length], isBoundary: true });
  }
  for (const seg of cutSegments) {
    const clipped = clipSegmentToConvexPolygon(seg.a, seg.b, poly);
    if (clipped) {
      allSegs.push({ a: clipped[0], b: clipped[1], isBoundary: false });
    }
  }

  // Split every segment at every intersection or endpoint touching it
  const splitParams = allSegs.map(() => [0, 1]);
  for (let i = 0; i < allSegs.length; i++) {
    const s1 = allSegs[i];
    for (let j = i + 1; j < allSegs.length; j++) {
      const s2 = allSegs[j];
      const hit = segmentIntersection(s1.a, s1.b, s2.a, s2.b, 1e-6);
      if (hit) {
        splitParams[i].push(hit.t);
        splitParams[j].push(hit.u);
      } else {
        // Check collinear overlap endpoints
        for (const pt of [s2.a, s2.b]) {
          const pr = projectPointToSegment(pt, s1.a, s1.b);
          if (pr.dist < mergeTol) splitParams[i].push(pr.t);
        }
        for (const pt of [s1.a, s1.b]) {
          const pr = projectPointToSegment(pt, s2.a, s2.b);
          if (pr.dist < mergeTol) splitParams[j].push(pr.t);
        }
      }
    }
  }

  // Deduplicate vertices
  const vertices = [];
  function getVertexId(pt) {
    for (let i = 0; i < vertices.length; i++) {
      if (dist(vertices[i], pt) <= mergeTol) return i;
    }
    vertices.push({ x: pt.x, y: pt.y });
    return vertices.length - 1;
  }

  const edgeSet = new Set();
  const undirectedEdges = [];

  for (let i = 0; i < allSegs.length; i++) {
    const s = allSegs[i];
    const ts = splitParams[i].slice().sort((a, b) => a - b);
    const uniqueTs = [ts[0]];
    for (let k = 1; k < ts.length; k++) {
      if (ts[k] - uniqueTs[uniqueTs.length - 1] > 1e-6) {
        uniqueTs.push(ts[k]);
      }
    }
    for (let k = 0; k < uniqueTs.length - 1; k++) {
      const p0 = lerpPoint(s.a, s.b, uniqueTs[k]);
      const p1 = lerpPoint(s.a, s.b, uniqueTs[k + 1]);
      if (dist(p0, p1) <= mergeTol) continue;
      const u = getVertexId(p0);
      const v = getVertexId(p1);
      if (u === v) continue;
      const key = u < v ? `${u}:${v}` : `${v}:${u}`;
      if (!edgeSet.has(key)) {
        edgeSet.add(key);
        undirectedEdges.push([u, v]);
      }
    }
  }

  // Prune degree-1 dangling cut edges iteratively
  let changed = true;
  let activeEdges = undirectedEdges.slice();
  while (changed) {
    changed = false;
    const deg = new Int32Array(vertices.length);
    for (const [u, v] of activeEdges) {
      deg[u]++;
      deg[v]++;
    }
    const nextEdges = [];
    for (const e of activeEdges) {
      if (deg[e[0]] >= 2 && deg[e[1]] >= 2) {
        nextEdges.push(e);
      } else {
        changed = true;
      }
    }
    activeEdges = nextEdges;
  }

  // Build half-edges and cyclic CCW adjacency
  const halfEdges = [];
  const outgoing = Array.from({ length: vertices.length }, () => []);

  for (const [u, v] of activeEdges) {
    const he1 = halfEdges.length;
    const he2 = he1 + 1;
    halfEdges.push({ id: he1, from: u, to: v, twin: he2, angle: Math.atan2(vertices[v].y - vertices[u].y, vertices[v].x - vertices[u].x) });
    halfEdges.push({ id: he2, from: v, to: u, twin: he1, angle: Math.atan2(vertices[u].y - vertices[v].y, vertices[u].x - vertices[v].x) });
    outgoing[u].push(he1);
    outgoing[v].push(he2);
  }

  const outIndex = new Map();
  for (let v = 0; v < vertices.length; v++) {
    outgoing[v].sort((a, b) => halfEdges[a].angle - halfEdges[b].angle);
    outgoing[v].forEach((heId, idx) => outIndex.set(heId, idx));
  }

  const visited = new Uint8Array(halfEdges.length);
  const faces = [];

  for (let i = 0; i < halfEdges.length; i++) {
    if (visited[i]) continue;
    const cycle = [];
    let curr = i;
    let safety = 0;
    while (!visited[curr] && safety < halfEdges.length + 2) {
      visited[curr] = 1;
      cycle.push(vertices[halfEdges[curr].from]);
      const twin = halfEdges[curr].twin;
      const v = halfEdges[curr].to;
      const list = outgoing[v];
      const idx = outIndex.get(twin);
      // Previous in CCW order keeps the minimal interior face on the left
      curr = list[(idx - 1 + list.length) % list.length];
      safety++;
    }
    if (cycle.length >= 3) {
      const area = signedArea(cycle);
      if (area > 1e-6) {
        const simplified = simplifyPolygon(cycle, 1e-6);
        if (simplified.length >= 3 && polygonArea(simplified) > 1e-6) {
          faces.push(simplified);
        }
      }
    }
  }

  return { faces, vertices, edges: activeEdges };
}

/**
 * Ear-clipping triangulation of a simple CCW polygon.
 * Returns array of triangles [[a, b, c], ...].
 */
export function triangulatePolygon(poly) {
  const pts = simplifyPolygon(ensureCCW(poly));
  if (pts.length < 3) return [];
  if (pts.length === 3) return [[pts[0], pts[1], pts[2]]];

  const indices = pts.map((_, i) => i);
  const triangles = [];

  function pointInTriangle(p, a, b, c) {
    const c1 = cross(sub(b, a), sub(p, a));
    const c2 = cross(sub(c, b), sub(p, b));
    const c3 = cross(sub(a, c), sub(p, c));
    return c1 >= -GEOM_EPS && c2 >= -GEOM_EPS && c3 >= -GEOM_EPS;
  }

  let guard = 0;
  while (indices.length > 3 && guard < pts.length * pts.length) {
    guard++;
    let clipped = false;
    const m = indices.length;
    for (let i = 0; i < m; i++) {
      const iPrev = indices[(i - 1 + m) % m];
      const iCurr = indices[i];
      const iNext = indices[(i + 1) % m];
      const a = pts[iPrev];
      const b = pts[iCurr];
      const c = pts[iNext];
      if (cross(sub(b, a), sub(c, a)) <= EPS) continue; // reflex or collinear

      let hasInside = false;
      for (let j = 0; j < m; j++) {
        const idx = indices[j];
        if (idx === iPrev || idx === iCurr || idx === iNext) continue;
        if (pointInTriangle(pts[idx], a, b, c)) {
          hasInside = true;
          break;
        }
      }
      if (!hasInside) {
        triangles.push([a, b, c]);
        indices.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) break;
  }
  if (indices.length === 3) {
    triangles.push([pts[indices[0]], pts[indices[1]], pts[indices[2]]]);
  }
  return triangles;
}

/**
 * Sutherland-Hodgman polygon clipping of a convex subject polygon against a convex clip polygon (both CCW).
 */
export function clipConvexPolygons(subject, clip) {
  let output = ensureCCW(subject);
  const clipCCW = ensureCCW(clip);
  for (let i = 0; i < clipCCW.length; i++) {
    const a = clipCCW[i];
    const b = clipCCW[(i + 1) % clipCCW.length];
    const input = output;
    output = [];
    if (input.length === 0) break;

    const edge = sub(b, a);
    const isInside = (p) => cross(edge, sub(p, a)) >= -EPS;

    let s = input[input.length - 1];
    for (const e of input) {
      const eIn = isInside(e);
      const sIn = isInside(s);
      if (eIn) {
        if (!sIn) {
          const inter = lineSegmentIntersectLine(s, e, a, b);
          if (inter) output.push(inter);
        }
        output.push(e);
      } else if (sIn) {
        const inter = lineSegmentIntersectLine(s, e, a, b);
        if (inter) output.push(inter);
      }
      s = e;
    }
  }
  return output;
}

function lineSegmentIntersectLine(p1, p2, a, b) {
  const r = sub(p2, p1);
  const s = sub(b, a);
  const denom = cross(r, s);
  if (Math.abs(denom) < 1e-12) return null;
  const t = cross(sub(a, p1), s) / denom;
  return { x: p1.x + t * r.x, y: p1.y + t * r.y };
}

function bboxesDisjoint(b1, b2) {
  return b1.maxX < b2.minX - GEOM_EPS || b2.maxX < b1.minX - GEOM_EPS ||
         b1.maxY < b2.minY - GEOM_EPS || b2.maxY < b1.minY - GEOM_EPS;
}

/**
 * Exact intersection area between two arbitrary simple polygons (convex or non-convex).
 */
export function polygonIntersectionArea(polyA, polyB) {
  if (bboxesDisjoint(polygonBBox(polyA), polygonBBox(polyB))) return 0;
  const trisA = triangulatePolygon(polyA);
  const trisB = triangulatePolygon(polyB);
  let total = 0;
  for (const ta of trisA) {
    const ba = polygonBBox(ta);
    for (const tb of trisB) {
      if (bboxesDisjoint(ba, polygonBBox(tb))) continue;
      const clipped = clipConvexPolygons(ta, tb);
      if (clipped.length >= 3) {
        total += polygonArea(clipped);
      }
    }
  }
  return total;
}

/**
 * Evaluate how well a set of transformed pieces covers targetSquare without overlap.
 * Returns { insideArea, overlapArea, effectiveCoverage, coverageRatio, overlapRatio, overflowArea, loss }.
 */
export function evaluateSquarePlacement(placedPolygons, targetSquare) {
  const targetArea = polygonArea(targetSquare);
  let insideArea = 0;
  let totalPieceArea = 0;
  for (const poly of placedPolygons) {
    totalPieceArea += polygonArea(poly);
    insideArea += polygonIntersectionArea(poly, targetSquare);
  }
  let overlapArea = 0;
  for (let i = 0; i < placedPolygons.length; i++) {
    for (let j = i + 1; j < placedPolygons.length; j++) {
      overlapArea += polygonIntersectionArea(placedPolygons[i], placedPolygons[j]);
    }
  }
  const overflowArea = Math.max(0, totalPieceArea - insideArea);
  // Effective covered area inside square (capped by targetArea)
  const effectiveCoverage = Math.max(0, Math.min(targetArea, insideArea - overlapArea));
  const coverageRatio = effectiveCoverage / targetArea;
  const overlapRatio = overlapArea / targetArea;
  const loss = (targetArea - insideArea) + 2.5 * overlapArea + overflowArea;
  return {
    targetArea,
    totalPieceArea,
    insideArea,
    overlapArea,
    overflowArea,
    effectiveCoverage,
    coverageRatio,
    overlapRatio,
    loss,
  };
}

/**
 * Coordinate-descent local pose optimizer to refine piece placements over targetSquare.
 * Preserves flip state unless allowFlip is true.
 */
export function optimizePiecePlacements(basePolygons, initialTransforms, targetSquare, options = {}) {
  const { iterations = 120, allowFlip = false } = options;
  const transforms = initialTransforms.map((tf) => ({
    tx: tf.tx || 0,
    ty: tf.ty || 0,
    angle: tf.angle || 0,
    flipped: allowFlip ? !!tf.flipped : false,
  }));

  const evalState = (tfs) => {
    const placed = basePolygons.map((poly, idx) => transformPolygon(poly, tfs[idx]));
    return evaluateSquarePlacement(placed, targetSquare);
  };

  let bestMetrics = evalState(transforms);
  let stepXY = 0.08;
  let stepAng = 0.12;

  for (let iter = 0; iter < iterations; iter++) {
    let improved = false;
    for (let i = 0; i < transforms.length; i++) {
      const orig = { ...transforms[i] };
      const candidates = [
        { ...orig, tx: orig.tx + stepXY },
        { ...orig, tx: orig.tx - stepXY },
        { ...orig, ty: orig.ty + stepXY },
        { ...orig, ty: orig.ty - stepXY },
        { ...orig, angle: orig.angle + stepAng },
        { ...orig, angle: orig.angle - stepAng },
      ];
      for (const cand of candidates) {
        transforms[i] = cand;
        const m = evalState(transforms);
        if (m.loss < bestMetrics.loss - 1e-8) {
          bestMetrics = m;
          improved = true;
          break;
        } else {
          transforms[i] = orig;
        }
      }
    }
    if (!improved) {
      stepXY *= 0.55;
      stepAng *= 0.55;
      if (stepXY < 1e-4 && stepAng < 1e-4) break;
    }
  }

  return { transforms, metrics: bestMetrics };
}

export function polygonContainsPoint(poly, p) {
  return pointInPolygon(p, poly, true);
}

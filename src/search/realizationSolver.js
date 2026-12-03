/**
 * Nonlinear 2D geometric realization solver for candidate (G_T, G_S, VD, ED) matchings.
 *
 * Parameterizes boundary-side vertices along the edges of T and S and internal
 * vertices in 2D, then minimizes the smooth congruence + flatness + interiority
 * residual vector using damped Levenberg-Marquardt (Gauss-Newton with adaptive damping).
 *
 * Verified low-residual solutions are reconstructed into concrete 2D polygons and
 * checked with exact polygon-clipping coverage & overlap evaluation.
 */

import {
  SQRT3,
  SQ_SIDE,
  TRI_SIDE,
  createEquilateralTriangle,
  createEqualAreaSquare,
  dist,
  sub,
  cross,
  lerpPoint,
  signedArea,
  ensureCCW,
  interiorAngle,
  rigidTransformFromEdgePair,
  transformPolygon,
} from '../math/geometry.js';
import { evaluateSquarePlacement } from '../math/polygonOps.js';
import { PIECE_COLORS, PIECE_NAMES, createDudeneyDissection } from '../math/dudeney.js';

/**
 * Attempt to realize a combinatorial candidate into concrete 2D pieces in T and S.
 *
 * Candidate:
 *   {
 *     gT, gS,
 *     faceMapping: Array<{ tFaceIdx, sFaceIdx, cornerShift, flipped }>,
 *     linearSolution
 *   }
 *
 * Returns:
 *   {
 *     solved: boolean,
 *     residual: number,
 *     classification: 'UNREALIZABLE' | 'DUDENEY' | 'DUDENEY_MIRROR' | 'NOVEL_CANDIDATE',
 *     dissection: object | null,
 *     metrics: object | null
 *   }
 */
export function solveGeometricRealization(candidate, options = {}) {
  const {
    maxRestarts = 4,
    maxIters = 70,
    allowFlip = false,
    deepRetryThreshold = 0.55,
    deepRestarts = 24,
    deepMaxIters = 100,
    exhaustiveRestarts = false,
    rngSeed = 1337,
    wideJitter = 0.14,
    baseParams = null,
  } = options;
  const { gT, gS, faceMapping, linearSolution } = candidate;

  const tri = createEquilateralTriangle(TRI_SIDE);
  const sq = createEqualAreaSquare(TRI_SIDE);

  // Build compact parameter layout for both G_T and G_S
  const layoutT = buildParamLayout(gT, tri, 0);
  const layoutS = buildParamLayout(gS, sq, layoutT.paramCount);

  // Precompute flat-vertex collinearity triples (prev, flatV, next) on both graphs
  const flatTriplesT = extractFlatTriples(gT);
  const flatTriplesS = extractFlatTriples(gS);

  // Precompute boundary-order constraints (vertices sharing a target side stay ordered)
  const orderPairsT = extractBoundaryOrderPairs(gT, layoutT);
  const orderPairsS = extractBoundaryOrderPairs(gS, layoutS);

  // Build deterministic smart seeds informed by linearSolution.determinedVars
  const seeds = buildInitialSeeds(layoutT, layoutS, gT, gS, linearSolution, maxRestarts, {
    rngSeed,
    wideJitter,
    baseParams,
  });

  // Residual evaluator F(params) -> Float64Array
  function evalResiduals(params) {
    const ptsT = decodePoints(params, layoutT, tri);
    const ptsS = decodePoints(params, layoutS, sq);
    const res = [];

    // 1. Piece congruence residuals (edge lengths + interior angles + chord diagonals for >=4-gons)
    for (const fm of faceMapping) {
      const fT = gT.faces[fm.tFaceIdx];
      const fS = gS.faces[fm.sFaceIdx];
      const n = fT.corners.length;
      const polyT = fT.corners.map((vid) => ptsT[vid]);
      const polyS = fS.corners.map((vid) => ptsS[vid]);

      // Map corner index k in T -> corresponding corner index in S
      const mapIdx = (k) => (fm.flipped
        ? ((fm.cornerShift - k) % n + n) % n
        : (fm.cornerShift + k) % n);

      // Edge length congruence
      for (let k = 0; k < n; k++) {
        const aT = polyT[k];
        const bT = polyT[(k + 1) % n];
        const s0 = mapIdx(k);
        const s1 = mapIdx((k + 1) % n);
        const aS = polyS[s0];
        const bS = polyS[s1];
        res.push((dist(aT, bT) - dist(aS, bS)) * 2.5);
      }

      // Diagonal congruence (for n >= 4, locks full rigid shape including reflex angles!)
      if (n >= 4) {
        for (let k = 0; k < n; k++) {
          const aT = polyT[k];
          const bT = polyT[(k + 2) % n];
          const aS = polyS[mapIdx(k)];
          const bS = polyS[mapIdx((k + 2) % n)];
          res.push((dist(aT, bT) - dist(aS, bS)) * 2.0);
        }
      }

      // Signed area matching (prevents degenerate/inverted pieces and enforces chirality!)
      const areaT = signedArea(polyT);
      const areaS = signedArea(polyS);
      res.push((areaT - areaS) * 1.5);
      if (areaT < 0.02) res.push((0.02 - areaT) * 8.0);
      if (areaS < 0.02) res.push((0.02 - areaS) * 8.0);
    }

    // 2. Flat-vertex straightness residuals (cross product = 0 and vertex strictly between neighbors)
    for (const [a, v, b] of flatTriplesT) {
      const pa = ptsT[a], pv = ptsT[v], pb = ptsT[b];
      const ab = sub(pb, pa);
      const len = Math.hypot(ab.x, ab.y) + 1e-6;
      res.push((cross(ab, sub(pv, pa)) / len) * 3.0);
      // Softly ensure pv projects strictly onto segment pa-pb
      const t = ((pv.x - pa.x) * ab.x + (pv.y - pa.y) * ab.y) / (len * len);
      if (t < 0.03) res.push((0.03 - t) * 5.0);
      if (t > 0.97) res.push((t - 0.97) * 5.0);
    }
    for (const [a, v, b] of flatTriplesS) {
      const pa = ptsS[a], pv = ptsS[v], pb = ptsS[b];
      const ab = sub(pb, pa);
      const len = Math.hypot(ab.x, ab.y) + 1e-6;
      res.push((cross(ab, sub(pv, pa)) / len) * 3.0);
      const t = ((pv.x - pa.x) * ab.x + (pv.y - pa.y) * ab.y) / (len * len);
      if (t < 0.03) res.push((0.03 - t) * 5.0);
      if (t > 0.97) res.push((t - 0.97) * 5.0);
    }

    // 3. Soft boundary parameter clamping [0.02, 0.98] & ordering along shared sides
    for (const idx of layoutT.boundaryParamIndices) {
      const u = params[idx];
      if (u < 0.02) res.push((0.02 - u) * 6.0);
      if (u > 0.98) res.push((u - 0.98) * 6.0);
    }
    for (const idx of layoutS.boundaryParamIndices) {
      const u = params[idx];
      if (u < 0.02) res.push((0.02 - u) * 6.0);
      if (u > 0.98) res.push((u - 0.98) * 6.0);
    }
    for (const [iA, iB] of orderPairsT) {
      if (params[iA] > params[iB] - 0.02) {
        res.push((params[iA] - params[iB] + 0.02) * 6.0);
      }
    }
    for (const [iA, iB] of orderPairsS) {
      if (params[iA] > params[iB] - 0.02) {
        res.push((params[iA] - params[iB] + 0.02) * 6.0);
      }
    }

    // 4. Keep internal vertices strictly inside their target polygons (soft barrier)
    for (const vid of layoutT.internalVids) {
      const p = ptsT[vid];
      const pen = convexPolygonOutsidePenalty(p, tri);
      if (pen > 0) res.push(pen * 6.0);
    }
    for (const vid of layoutS.internalVids) {
      const p = ptsS[vid];
      const pen = convexPolygonOutsidePenalty(p, sq);
      if (pen > 0) res.push(pen * 6.0);
    }

    return res;
  }

  let bestParams = null;
  let bestCost = Infinity;

  for (let sIdx = 0; sIdx < seeds.length; sIdx++) {
    // Fast 25-iteration screen; only polish if it enters a promising basin
    const screen = levenbergMarquardt(evalResiduals, seeds[sIdx], Math.min(25, maxIters));
    let result = screen;
    if (screen.cost < 0.12 && screen.cost > 1e-11 && maxIters > 25) {
      result = levenbergMarquardt(evalResiduals, screen.params, maxIters - 25);
    }
    if (result.cost < bestCost) {
      bestCost = result.cost;
      bestParams = result.params;
    }
    if (bestCost < 1e-11) break;
    // Skip remaining restarts if first two starts stall far from Euclidean closure (unless exhaustive)
    if (!exhaustiveRestarts && maxRestarts <= 4 && sIdx >= 1 && bestCost > 0.18) break;
  }

  let rmsResidual = Math.sqrt(bestCost);
  let deepRetried = false;

  // Deep retry on borderline close calls so narrow solution pockets aren't missed
  if (bestParams && rmsResidual > 1e-4 && rmsResidual < deepRetryThreshold && deepRestarts > 0) {
    deepRetried = true;
    const extraSeeds = buildInitialSeeds(layoutT, layoutS, gT, gS, linearSolution, deepRestarts, {
      rngSeed: 7919,
      wideJitter: 0.42,
      baseParams: bestParams,
    });
    for (const seed of extraSeeds) {
      const screen = levenbergMarquardt(evalResiduals, seed, Math.min(30, deepMaxIters));
      let result = screen;
      if (screen.cost < Math.max(0.12, bestCost * 1.5) && screen.cost > 1e-11 && deepMaxIters > 30) {
        result = levenbergMarquardt(evalResiduals, screen.params, deepMaxIters - 30);
      }
      if (result.cost < bestCost) {
        bestCost = result.cost;
        bestParams = result.params;
      }
      if (bestCost < 1e-11) break;
    }
    rmsResidual = Math.sqrt(bestCost);
  }

  if (rmsResidual > 1e-4 || !bestParams) {
    return {
      solved: false,
      residual: rmsResidual,
      deepRetried,
      classification: 'UNREALIZABLE',
      dissection: null,
      metrics: null,
      _buildAttempt: () =>
        bestParams
          ? buildAttemptFromParams(bestParams, candidate, layoutT, layoutS, tri, sq, rmsResidual, allowFlip)
          : null,
    };
  }

  // Reconstruct concrete 2D polygons & verify exact coverage, zero overlap, and flip rule
  for (const fm of faceMapping) {
    if (fm.flipped && !allowFlip) {
      return { solved: false, residual: rmsResidual, deepRetried, classification: 'UNREALIZABLE', dissection: null, metrics: null };
    }
  }

  const attempt = buildAttemptFromParams(bestParams, candidate, layoutT, layoutS, tri, sq, rmsResidual, allowFlip);
  if (!attempt) {
    return { solved: false, residual: rmsResidual, deepRetried, classification: 'UNREALIZABLE', dissection: null, metrics: null };
  }

  const { pieces, metrics, dissection } = attempt;

  // Verify strict geometric validity: >99.9% square coverage and <0.1% overlap
  const valid =
    metrics.coverageRatio > 0.999 &&
    metrics.overlapRatio < 0.001 &&
    metrics.overflowArea < 0.002;

  if (!valid) {
    return {
      solved: false,
      residual: Math.max(rmsResidual, metrics.loss),
      deepRetried,
      classification: 'UNREALIZABLE',
      dissection,
      metrics,
    };
  }

  const classification = classifySolutionAgainstDudeney(pieces);
  dissection.id = `solved-${candidate.id || Date.now()}`;
  dissection.name =
    classification === 'DUDENEY'
      ? 'Rediscovered: Dudeney (1902)'
      : classification === 'DUDENEY_MIRROR'
        ? 'Rediscovered: Dudeney (Mirror)'
        : `Candidate Solution (${gT.family} → ${gS.family})`;
  dissection.classification = classification;

  return {
    solved: true,
    residual: rmsResidual,
    deepRetried,
    classification,
    metrics,
    dissection,
  };
}

function buildAttemptFromParams(params, candidate, layoutT, layoutS, tri, sq, rmsResidual, allowFlip) {
  const { gT, gS, faceMapping } = candidate;
  const ptsT = decodePoints(params, layoutT, tri);
  const ptsS = decodePoints(params, layoutS, sq);

  for (const p of ptsT) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  }
  for (const p of ptsS) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  }

  const pieces = [];
  for (let idx = 0; idx < faceMapping.length; idx++) {
    const fm = faceMapping[idx];
    const flipped = !!(fm.flipped && allowFlip);
    const fT = gT.faces[fm.tFaceIdx];
    const fS = gS.faces[fm.sFaceIdx];
    const rawTriPts = fT.corners.map((vid) => ptsT[vid]);
    const triPoly = ensureCCW(rawTriPts);
    const sqPolyRaw = fS.corners.map((vid) => ptsS[vid]);
    if (triPoly.length < 3 || sqPolyRaw.length < 3) return null;

    const n = fT.corners.length;
    const s0 = flipped ? ((fm.cornerShift) % n + n) % n : fm.cornerShift % n;
    const s1 = flipped ? ((fm.cornerShift - 1) % n + n) % n : (fm.cornerShift + 1) % n;

    const a1 = rawTriPts[0];
    const b1 = rawTriPts[1];
    const a2 = sqPolyRaw[s0];
    const b2 = sqPolyRaw[s1];

    let tf;
    if (dist(a1, b1) < 1e-7 || dist(a2, b2) < 1e-7) {
      const cT = centroidOfPoints(rawTriPts);
      const cS = centroidOfPoints(sqPolyRaw);
      tf = {
        tx: cS.x - (flipped ? -cT.x : cT.x),
        ty: cS.y - cT.y,
        angle: 0,
        flipped,
      };
    } else {
      tf = rigidTransformFromEdgePair(a1, b1, a2, b2, flipped);
    }
    if (!Number.isFinite(tf.tx) || !Number.isFinite(tf.ty) || !Number.isFinite(tf.angle)) return null;

    const placed = ensureCCW(transformPolygon(triPoly, tf));
    for (const p of placed) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
    }

    pieces.push({
      id: idx,
      name: PIECE_NAMES[idx] || `Piece ${idx + 1}`,
      color: PIECE_COLORS[idx % PIECE_COLORS.length],
      trianglePoly: triPoly,
      squarePoly: placed,
      transform: tf,
    });
  }

  const metrics = evaluateSquarePlacement(
    pieces.map((p) => p.squarePoly),
    sq
  );
  if (!Number.isFinite(metrics.coverageRatio) || !Number.isFinite(metrics.overlapRatio)) {
    return null;
  }

  return {
    pieces,
    metrics,
    dissection: {
      id: `attempt-${candidate.id || Date.now()}`,
      name: `Near-Miss (${gT.family} → ${gS.family}, res ${rmsResidual.toFixed(3)})`,
      triangle: tri,
      square: sq,
      pieces,
      cuts: extractInternalCutsFromGraph(gT, ptsT),
      isHinged: false,
      residual: rmsResidual,
    },
  };
}

function centroidOfPoints(pts) {
  let sx = 0;
  let sy = 0;
  for (const p of pts) {
    sx += p.x;
    sy += p.y;
  }
  const n = Math.max(1, pts.length);
  return { x: sx / n, y: sy / n };
}

function buildParamLayout(g, targetPoly, offset) {
  const nSides = targetPoly.length;
  const vertexDefs = [];
  const boundaryParamIndices = [];
  const internalVids = [];
  let cursor = offset;

  // Determine which target side each SIDE vertex sits on by inspecting its incident boundary edges
  for (const v of g.vertices) {
    if (v.type === 'CORNER') {
      vertexDefs.push({ kind: 'FIXED_CORNER', cornerIdx: v.targetCornerIdx });
    } else if (v.type === 'SIDE') {
      const bEdge = g.edges.find((e) => e.isBoundary && (e.u === v.id || e.v === v.id));
      const sideIdx = bEdge ? bEdge.boundarySide : 0;
      vertexDefs.push({ kind: 'SIDE_PARAM', sideIdx, pIdx: cursor });
      boundaryParamIndices.push(cursor);
      cursor++;
    } else {
      vertexDefs.push({ kind: 'FREE_XY', pIdx: cursor });
      internalVids.push(v.id);
      cursor += 2;
    }
  }

  return {
    offset,
    paramCount: cursor - offset,
    vertexDefs,
    boundaryParamIndices,
    internalVids,
    nSides,
  };
}

function decodePoints(params, layout, targetPoly) {
  const nSides = targetPoly.length;
  return layout.vertexDefs.map((def) => {
    if (def.kind === 'FIXED_CORNER') {
      const p = targetPoly[def.cornerIdx % nSides];
      return { x: p.x, y: p.y };
    }
    if (def.kind === 'SIDE_PARAM') {
      const a = targetPoly[def.sideIdx % nSides];
      const b = targetPoly[(def.sideIdx + 1) % nSides];
      return lerpPoint(a, b, params[def.pIdx]);
    }
    return { x: params[def.pIdx], y: params[def.pIdx + 1] };
  });
}

function extractFlatTriples(g) {
  const triples = [];
  for (const v of g.vertices) {
    if (v.type !== 'FLAT' || v.flatFace < 0) continue;
    const face = g.faces[v.flatFace];
    if (!face) continue;
    const cyc = face.rawCycle;
    const idx = cyc.indexOf(v.id);
    if (idx === -1) continue;
    const prev = cyc[(idx - 1 + cyc.length) % cyc.length];
    const next = cyc[(idx + 1) % cyc.length];
    triples.push([prev, v.id, next]);
  }
  return triples;
}

function extractBoundaryOrderPairs(g, layout) {
  // For any two SIDE vertices lying on the same boundary side, find their CCW order
  const pairs = [];
  const bySide = new Map();
  for (const v of g.vertices) {
    if (v.type !== 'SIDE') continue;
    const def = layout.vertexDefs[v.id];
    if (!bySide.has(def.sideIdx)) bySide.set(def.sideIdx, []);
    bySide.get(def.sideIdx).push(v.id);
  }
  for (const [sideIdx, vids] of bySide.entries()) {
    if (vids.length < 2) continue;
    // Order them by walking boundary edges from corner `sideIdx`
    const startCorner = g.vertices.find((v) => v.type === 'CORNER' && v.targetCornerIdx === sideIdx);
    if (!startCorner) continue;
    const ordered = [];
    let curr = startCorner.id;
    const visited = new Set([curr]);
    for (let step = 0; step < vids.length + 2; step++) {
      const nextEdge = g.edges.find(
        (e) => e.isBoundary && e.boundarySide === sideIdx && (e.u === curr || e.v === curr) && !visited.has(e.u === curr ? e.v : e.u)
      );
      if (!nextEdge) break;
      curr = nextEdge.u === curr ? nextEdge.v : nextEdge.u;
      visited.add(curr);
      if (g.vertices[curr].type === 'SIDE') ordered.push(curr);
    }
    for (let i = 0; i < ordered.length - 1; i++) {
      pairs.push([layout.vertexDefs[ordered[i]].pIdx, layout.vertexDefs[ordered[i + 1]].pIdx]);
    }
  }
  return pairs;
}

function buildInitialSeeds(layoutT, layoutS, gT, gS, linearSolution, count, seedOpts = {}) {
  const { rngSeed = 1337, wideJitter = 0.14, baseParams = null } = seedOpts;
  const total = layoutT.paramCount + layoutS.paramCount;
  const seeds = [];

  // Deterministic pseudo-random helper
  let rng = rngSeed >>> 0;
  const rand = () => {
    rng = (rng * 1664525 + 1013904223) >>> 0;
    return rng / 4294967296;
  };

  // Compute algebraic hints for SIDE vertex parameters from linearSolution.determinedVars!
  const sideHintsT = computeSideHints(gT, layoutT, linearSolution, 0, TRI_SIDE);
  const sideHintsS = computeSideHints(gS, layoutS, linearSolution, gT.edges.length, SQ_SIDE);

  const triCentroid = { x: 1, y: SQRT3 / 3 };
  const sqCentroid = { x: SQ_SIDE / 2, y: SQ_SIDE / 2 };

  const boundarySet = baseParams
    ? new Set([...layoutT.boundaryParamIndices, ...layoutS.boundaryParamIndices])
    : null;
  const localPerturbCount = baseParams ? Math.min(4, count) : 0;

  for (let s = 0; s < count; s++) {
    const p = new Float64Array(total);
    if (baseParams && s < localPerturbCount) {
      for (let j = 0; j < total; j++) {
        if (boundarySet.has(j)) {
          p[j] = Math.max(0.04, Math.min(0.96, baseParams[j] + (rand() - 0.5) * 0.12));
        } else {
          p[j] = baseParams[j] + (rand() - 0.5) * 0.16;
        }
      }
    } else {
      const jitter = s === 0 && !baseParams ? 0.0 : wideJitter;
      fillLayoutSeed(p, layoutT, gT, sideHintsT, triCentroid, 0.35, jitter, rand);
      fillLayoutSeed(p, layoutS, gS, sideHintsS, sqCentroid, 0.25, jitter, rand);
    }
    seeds.push(p);
  }
  return seeds;
}

function computeSideHints(g, layout, linearSolution, edgeOffset, sideLength) {
  const hints = new Map();
  if (!linearSolution || !linearSolution.determinedVars) return hints;
  const detMap = linearSolution.determinedVars instanceof Map
    ? linearSolution.determinedVars
    : Array.isArray(linearSolution.determinedVars)
      ? new Map(linearSolution.determinedVars)
      : null;
  if (!detMap) return hints;
  const nSides = layout.nSides;

  for (let sideIdx = 0; sideIdx < nSides; sideIdx++) {
    const startCorner = g.vertices.find((v) => v.type === 'CORNER' && v.targetCornerIdx === sideIdx);
    if (!startCorner) continue;
    let curr = startCorner.id;
    const visited = new Set([curr]);
    let accum = 0;
    let known = true;

    for (let step = 0; step < 6; step++) {
      const nextEdge = g.edges.find(
        (e) => e.isBoundary && e.boundarySide === sideIdx && (e.u === curr || e.v === curr) && !visited.has(e.u === curr ? e.v : e.u)
      );
      if (!nextEdge) break;
      const det = detMap.get(edgeOffset + nextEdge.id);
      if (!det) {
        known = false;
        break;
      }
      accum += det.value;
      curr = nextEdge.u === curr ? nextEdge.v : nextEdge.u;
      visited.add(curr);
      if (g.vertices[curr].type === 'SIDE' && known) {
        hints.set(curr, Math.max(0.05, Math.min(0.95, accum / sideLength)));
      }
    }
  }
  return hints;
}

function fillLayoutSeed(p, layout, g, hints, centroid, spread, jitter, rand) {
  // Group side vertices by sideIdx so default evenly spaces them
  const sideBuckets = new Map();
  for (const v of g.vertices) {
    if (v.type !== 'SIDE') continue;
    const sideIdx = layout.vertexDefs[v.id].sideIdx;
    if (!sideBuckets.has(sideIdx)) sideBuckets.set(sideIdx, []);
    sideBuckets.get(sideIdx).push(v.id);
  }

  for (const [sideIdx, vids] of sideBuckets.entries()) {
    vids.forEach((vid, i) => {
      const def = layout.vertexDefs[vid];
      const base = hints.has(vid) ? hints.get(vid) : (i + 1) / (vids.length + 1);
      p[def.pIdx] = Math.max(0.06, Math.min(0.94, base + (rand() - 0.5) * jitter));
    });
  }

  const internals = layout.internalVids;
  internals.forEach((vid, k) => {
    const def = layout.vertexDefs[vid];
    const ang = (2 * Math.PI * k) / Math.max(1, internals.length) + 0.4;
    const r = internals.length === 1 ? 0.05 : spread * 0.5;
    p[def.pIdx] = centroid.x + r * Math.cos(ang) + (rand() - 0.5) * jitter;
    p[def.pIdx + 1] = centroid.y + r * Math.sin(ang) + (rand() - 0.5) * jitter;
  });
}

function convexPolygonOutsidePenalty(p, poly) {
  let pen = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ab = sub(b, a);
    const len = Math.hypot(ab.x, ab.y);
    const signedDist = cross(ab, sub(p, a)) / len;
    if (signedDist < 0.01) {
      pen += 0.01 - signedDist;
    }
  }
  return pen;
}

/**
 * Compact damped Levenberg-Marquardt nonlinear least-squares solver.
 */
function levenbergMarquardt(evalFn, initParams, maxIters = 70) {
  const n = initParams.length;
  let x = Float64Array.from(initParams);
  let r = evalFn(x);
  const m = r.length;
  let cost = sumSq(r);
  let lambda = 1e-2;
  const h = 1e-6;

  for (let iter = 0; iter < maxIters; iter++) {
    if (cost < 1e-13) break;

    // Numerical Jacobian J (m x n)
    const J = Array.from({ length: n }, () => new Float64Array(m));
    for (let j = 0; j < n; j++) {
      const orig = x[j];
      x[j] = orig + h;
      const rp = evalFn(x);
      x[j] = orig;
      const col = J[j];
      for (let i = 0; i < m; i++) {
        col[i] = (rp[i] - r[i]) / h;
      }
    }

    // Build normal equations (J^T J + lambda * diag) * dx = -J^T r
    const A = Array.from({ length: n }, () => new Float64Array(n));
    const g = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      const colJ = J[j];
      let gj = 0;
      for (let i = 0; i < m; i++) gj -= colJ[i] * r[i];
      g[j] = gj;

      for (let k = j; k < n; k++) {
        const colK = J[k];
        let s = 0;
        for (let i = 0; i < m; i++) s += colJ[i] * colK[i];
        A[j][k] = s;
        A[k][j] = s;
      }
      A[j][j] += lambda * (A[j][j] + 1.0);
    }

    const dx = solveDenseLinear(A, g);
    if (!dx) {
      lambda *= 10;
      if (lambda > 1e8) break;
      continue;
    }

    const cand = new Float64Array(n);
    let stepNorm = 0;
    for (let j = 0; j < n; j++) {
      const step = Math.max(-0.35, Math.min(0.35, dx[j]));
      cand[j] = x[j] + step;
      stepNorm += step * step;
    }

    const rCand = evalFn(cand);
    const costCand = sumSq(rCand);

    if (costCand < cost) {
      x = cand;
      r = rCand;
      const improvement = cost - costCand;
      cost = costCand;
      lambda = Math.max(1e-7, lambda * 0.35);
      if (improvement < 1e-14 && stepNorm < 1e-14) break;
    } else {
      lambda *= 4.0;
      if (lambda > 1e8) break;
    }
  }

  return { params: x, cost };
}

function sumSq(arr) {
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += arr[i] * arr[i];
  return s;
}

function solveDenseLinear(A, b) {
  const n = b.length;
  const M = A.map((row, i) => {
    const out = new Float64Array(n + 1);
    out.set(row);
    out[n] = b[i];
    return out;
  });

  for (let col = 0; col < n; col++) {
    let piv = col;
    let best = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > best) {
        best = v;
        piv = r;
      }
    }
    if (best < 1e-12) return null;
    if (piv !== col) {
      const tmp = M[col];
      M[col] = M[piv];
      M[piv] = tmp;
    }
    const diag = M[col][col];
    for (let r = col + 1; r < n; r++) {
      const f = M[r][col] / diag;
      for (let j = col; j <= n; j++) {
        M[r][j] -= f * M[col][j];
      }
    }
  }

  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i][n];
    for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j];
    x[i] = s / M[i][i];
  }
  return x;
}

function extractInternalCutsFromGraph(gT, ptsT) {
  return gT.edges
    .filter((e) => !e.isBoundary)
    .map((e) => ({ a: ptsT[e.u], b: ptsT[e.v] }));
}

/**
 * Compare a solved 4-piece set against Dudeney's classic and mirror solutions
 * by comparing sorted piece-area + sorted edge-length signatures (invariant to rotation/relabeling).
 */
let _dudeneyRefSig = null;
function getDudeneyRefSignature() {
  if (_dudeneyRefSig) return _dudeneyRefSig;
  const d = createDudeneyDissection({ mirrored: false });
  _dudeneyRefSig = pieceSetInvariantSignature(d.pieces.map((p) => p.trianglePoly));
  return _dudeneyRefSig;
}

function pieceSetInvariantSignature(polys) {
  return polys
    .map((poly) => {
      const lens = poly.map((p, i) => dist(p, poly[(i + 1) % poly.length])).sort((a, b) => a - b);
      return lens;
    })
    .sort((a, b) => a.length - b.length || a[0] - b[0]);
}

function classifySolutionAgainstDudeney(pieces) {
  const sig = pieceSetInvariantSignature(pieces.map((p) => p.trianglePoly));
  const ref = getDudeneyRefSignature();
  if (sig.length !== ref.length) return 'NOVEL_CANDIDATE';

  let maxDiff = 0;
  for (let i = 0; i < sig.length; i++) {
    if (sig[i].length !== ref[i].length) return 'NOVEL_CANDIDATE';
    for (let j = 0; j < sig[i].length; j++) {
      maxDiff = Math.max(maxDiff, Math.abs(sig[i][j] - ref[i][j]));
    }
  }
  if (maxDiff < 1e-2) {
    // Distinguish classic vs mirror by checking where the right triangle's hypotenuse sits on AB
    const triPiece = pieces.find((p) => p.trianglePoly.length === 3);
    if (triPiece) {
      const cx = triPiece.trianglePoly.reduce((acc, pt) => acc + pt.x, 0) / 3;
      // Classic Dudeney has the right triangle centered around x ≈ 1.07 (slightly right of x=1);
      // Mirror has it slightly left (x ≈ 0.93) — check angle orientation robustly
      return cx >= 1.0 ? 'DUDENEY' : 'DUDENEY_MIRROR';
    }
    return 'DUDENEY';
  }
  return 'NOVEL_CANDIDATE';
}

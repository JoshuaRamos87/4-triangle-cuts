/**
 * Cut Graph representation G_X = (V, E, F) for a target polygon X in {T, S},
 * implementing the six vertex types from Demaine, Kamata, and Uehara (arXiv:2412.03865):
 *
 *   Type 1: CORNER  — boundary corner of target shape X (w = pi/3 in T, pi/2 in S)
 *   Type 2: SIDE    — boundary vertex on a side of X (w = pi)
 *   Type 3: PAIRED  — internal vertex where exactly 2 piece corners meet (w = 2*pi)
 *   Type 4: CONVEX  — internal vertex where >=3 convex piece corners meet (w = 2*pi)
 *   Type 5: REFLEX  — internal vertex where >=3 piece corners meet, 1 reflex (w = 2*pi)
 *   Type 6: FLAT    — internal vertex where >=2 piece corners & 1 piece side meet (w = pi)
 */

import {
  GEOM_EPS,
  dist,
  interiorAngle,
  isPointOnSegment,
  projectPointToSegment,
  ensureCCW,
} from './geometry.js';

export const VERTEX_TYPES = {
  CORNER: { id: 1, key: 'CORNER', label: 'Type 1: Corner', short: 'T1', color: '#B43E2A' },
  SIDE:   { id: 2, key: 'SIDE',   label: 'Type 2: Side',   short: 'T2', color: '#2B5B84' },
  PAIRED: { id: 3, key: 'PAIRED', label: 'Type 3: Paired', short: 'T3', color: '#7D5BA6' },
  CONVEX: { id: 4, key: 'CONVEX', label: 'Type 4: Convex', short: 'T4', color: '#2E7D6B' },
  REFLEX: { id: 5, key: 'REFLEX', label: 'Type 5: Reflex', short: 'T5', color: '#C86D1F' },
  FLAT:   { id: 6, key: 'FLAT',   label: 'Type 6: Flat',   short: 'T6', color: '#8C6D1F' },
};

export function vertexTypeWeight(typeKey, targetKind) {
  switch (typeKey) {
    case 'CORNER':
      return targetKind === 'T' ? Math.PI / 3 : Math.PI / 2;
    case 'SIDE':
    case 'FLAT':
      return Math.PI;
    case 'PAIRED':
    case 'CONVEX':
    case 'REFLEX':
      return 2 * Math.PI;
    default:
      return 0;
  }
}

/**
 * Extract the cut graph G_X from a realized set of 2D polygonal pieces inside targetPoly.
 *
 * Each piece has { id, poly } (CCW array of {x, y}).
 * Returns:
 *   {
 *     targetKind: 'T' | 'S',
 *     targetPoly,
 *     vertices: [{ id, x, y, type, weight, boundarySide, isTargetCorner, corners: [{pieceId, cornerIdx, angle}], flatOnSides: [{pieceId, sideIdx}] }],
 *     edges: [{ id, u, v, length, isBoundary, boundarySide, pieceSides: [{pieceId, sideIdx, fullSide}] }],
 *     pieceSideToEdges: Map<"pieceId:sideIdx", number[]>
 *   }
 */
export function extractCutGraphFromPieces(targetPoly, pieces, targetKind = 'T', tol = 1e-4) {
  const target = ensureCCW(targetPoly);
  const vertices = [];

  function findOrAddVertex(pt) {
    for (let i = 0; i < vertices.length; i++) {
      if (dist(vertices[i], pt) <= tol) return i;
    }
    const id = vertices.length;
    vertices.push({
      id,
      x: pt.x,
      y: pt.y,
      type: null,
      weight: 0,
      isTargetCorner: false,
      targetCornerIdx: -1,
      boundarySide: -1,
      corners: [],
      flatOnSides: [],
    });
    return id;
  }

  // Register target polygon corners first so their indices are canonical
  for (let i = 0; i < target.length; i++) {
    const vid = findOrAddVertex(target[i]);
    vertices[vid].isTargetCorner = true;
    vertices[vid].targetCornerIdx = i;
  }

  // Register all piece corners
  const normalizedPieces = pieces.map((p, idx) => ({
    id: p.id !== undefined ? p.id : idx,
    poly: ensureCCW(p.poly),
  }));

  const pieceCornerVertexIds = new Map(); // "pieceId:cornerIdx" -> vid

  for (const piece of normalizedPieces) {
    const n = piece.poly.length;
    for (let c = 0; c < n; c++) {
      const vid = findOrAddVertex(piece.poly[c]);
      const angle = interiorAngle(piece.poly, c);
      vertices[vid].corners.push({ pieceId: piece.id, cornerIdx: c, angle });
      pieceCornerVertexIds.set(`${piece.id}:${c}`, vid);
    }
  }

  // Check boundary membership for every vertex
  for (const v of vertices) {
    if (v.isTargetCorner) continue;
    for (let s = 0; s < target.length; s++) {
      const a = target[s];
      const b = target[(s + 1) % target.length];
      if (isPointOnSegment(v, a, b, tol)) {
        v.boundarySide = s;
        break;
      }
    }
  }

  // Detect vertices lying strictly in the interior of any piece side (Flat vertices!)
  for (const piece of normalizedPieces) {
    const n = piece.poly.length;
    for (let s = 0; s < n; s++) {
      const a = piece.poly[s];
      const b = piece.poly[(s + 1) % n];
      const sideLen = dist(a, b);
      for (const v of vertices) {
        if (dist(v, a) <= tol || dist(v, b) <= tol) continue;
        const pr = projectPointToSegment(v, a, b);
        if (pr.dist <= tol && pr.t > tol / sideLen && pr.t < 1 - tol / sideLen) {
          v.flatOnSides.push({ pieceId: piece.id, sideIdx: s, t: pr.t });
        }
      }
    }
  }

  // Classify every vertex into Demaine–Kamata–Uehara's 6 vertex types
  for (const v of vertices) {
    if (v.isTargetCorner) {
      v.type = 'CORNER';
    } else if (v.boundarySide !== -1) {
      v.type = 'SIDE';
    } else if (v.flatOnSides.length > 0) {
      v.type = 'FLAT';
    } else if (v.corners.length === 2) {
      v.type = 'PAIRED';
    } else if (v.corners.length >= 3) {
      const hasReflex = v.corners.some((c) => c.angle > Math.PI + 1e-4);
      v.type = hasReflex ? 'REFLEX' : 'CONVEX';
    } else {
      // Fallback for incomplete/manual sandbox placements
      v.type = v.corners.length <= 1 ? 'SIDE' : 'PAIRED';
    }
    v.weight = vertexTypeWeight(v.type, targetKind);
    v.label = `${targetKind}${v.id}`;
  }

  // Build atomic edges of G_X by subdividing each piece side at any vertices along it
  const edgeMap = new Map();
  const edges = [];
  const pieceSideToEdges = new Map();

  function getOrAddEdge(u, v) {
    const a = Math.min(u, v);
    const b = Math.max(u, v);
    const key = `${a}:${b}`;
    if (edgeMap.has(key)) return edgeMap.get(key);
    const va = vertices[a];
    const vb = vertices[b];
    // Determine if edge lies on a boundary side of target
    let boundarySide = -1;
    for (let s = 0; s < target.length; s++) {
      const ta = target[s];
      const tb = target[(s + 1) % target.length];
      if (isPointOnSegment(va, ta, tb, tol) && isPointOnSegment(vb, ta, tb, tol)) {
        boundarySide = s;
        break;
      }
    }
    const id = edges.length;
    const edge = {
      id,
      u: a,
      v: b,
      length: dist(va, vb),
      isBoundary: boundarySide !== -1,
      boundarySide,
      pieceSides: [],
      label: `e${targetKind}${id}`,
    };
    edges.push(edge);
    edgeMap.set(key, id);
    return id;
  }

  for (const piece of normalizedPieces) {
    const n = piece.poly.length;
    for (let s = 0; s < n; s++) {
      const a = piece.poly[s];
      const b = piece.poly[(s + 1) % n];
      const uStart = pieceCornerVertexIds.get(`${piece.id}:${s}`);
      const uEnd = pieceCornerVertexIds.get(`${piece.id}:${(s + 1) % n}`);

      // Collect interior vertices on this piece side ordered by parameter t
      const along = [{ vid: uStart, t: 0 }];
      for (const v of vertices) {
        if (v.id === uStart || v.id === uEnd) continue;
        const pr = projectPointToSegment(v, a, b);
        if (pr.dist <= tol && pr.t > 1e-5 && pr.t < 1 - 1e-5) {
          along.push({ vid: v.id, t: pr.t });
        }
      }
      along.push({ vid: uEnd, t: 1 });
      along.sort((p, q) => p.t - q.t);

      const atomicEdgeIds = [];
      const isSplitByFlat = along.length > 2;
      for (let k = 0; k < along.length - 1; k++) {
        const eid = getOrAddEdge(along[k].vid, along[k + 1].vid);
        atomicEdgeIds.push(eid);
        edges[eid].pieceSides.push({
          pieceId: piece.id,
          sideIdx: s,
          fullSide: !isSplitByFlat,
        });
      }
      pieceSideToEdges.set(`${piece.id}:${s}`, atomicEdgeIds);
    }
  }

  // Count vertex types summary
  const typeCounts = { CORNER: 0, SIDE: 0, PAIRED: 0, CONVEX: 0, REFLEX: 0, FLAT: 0 };
  for (const v of vertices) {
    if (typeCounts[v.type] !== undefined) typeCounts[v.type]++;
  }

  return {
    targetKind,
    targetPoly: target,
    vertices,
    edges,
    pieceSideToEdges,
    pieceCornerVertexIds,
    typeCounts,
  };
}

/**
 * Vertex Matching Diagram (VD) and Edge Matching Diagram (ED) construction,
 * validation, Lemma 18 angle-conservation checking, and linear equation extraction
 * following Demaine, Kamata, and Uehara (arXiv:2412.03865).
 */

import { SQ_SIDE, TRI_SIDE } from './geometry.js';
import { extractCutGraphFromPieces } from './cutGraph.js';
import { solveLinearSystemQ3Fourth } from './linearSolver.js';

/**
 * Build full Cut Graphs (G_T, G_S) and Matching Diagrams (VD, ED)
 * from a realized dissection { triangle, square, pieces }.
 *
 * Each piece in `pieces` must have { id, color, trianglePoly, squarePoly, transform }.
 */
export function buildMatchingDiagramsFromDissection(dissection) {
  const triPieces = dissection.pieces.map((p) => ({ id: p.id, poly: p.trianglePoly }));
  const sqPieces = dissection.pieces.map((p) => ({ id: p.id, poly: p.squarePoly }));

  const gT = extractCutGraphFromPieces(dissection.triangle, triPieces, 'T');
  const gS = extractCutGraphFromPieces(dissection.square, sqPieces, 'S');

  // Map each piece corner in T to its exact corresponding corner in S.
  // Rigid transform preserves cyclic vertex order (or reverses it if flipped).
  const vdLinks = [];
  const edLinks = [];

  for (const piece of dissection.pieces) {
    const n = piece.trianglePoly.length;
    const isFlipped = !!(piece.transform && piece.transform.flipped);

    // Find vertex index correspondence between trianglePoly and squarePoly
    // by matching transformed trianglePoly[c] to nearest squarePoly[k]
    const cornerMap = matchPieceCornerIndices(piece);

    for (let c = 0; c < n; c++) {
      const tVid = gT.pieceCornerVertexIds.get(`${piece.id}:${c}`);
      const sCornerIdx = cornerMap[c];
      const sVid = gS.pieceCornerVertexIds.get(`${piece.id}:${sCornerIdx}`);
      if (tVid === undefined || sVid === undefined) continue;

      const tCornerObj = gT.vertices[tVid].corners.find(
        (x) => x.pieceId === piece.id && x.cornerIdx === c
      );
      vdLinks.push({
        id: `vc-${piece.id}-${c}`,
        pieceId: piece.id,
        color: piece.color,
        tCornerIdx: c,
        sCornerIdx,
        tNodeId: `T:${tVid}`,
        sNodeId: `S:${sVid}`,
        angle: tCornerObj ? tCornerObj.angle : 0,
      });
    }

    // Match each piece side (c -> (c+1)%n in T) to the corresponding side in S
    for (let s = 0; s < n; s++) {
      const c0 = s;
      const c1 = (s + 1) % n;
      const sc0 = cornerMap[c0];
      const sc1 = cornerMap[c1];
      // In S (CCW), the corresponding edge is either sc0->sc1 (unflipped) or sc1->sc0 (flipped)
      const sSideIdx = isFlipped ? sc1 : sc0;

      const tAtomic = gT.pieceSideToEdges.get(`${piece.id}:${s}`) || [];
      const sAtomic = gS.pieceSideToEdges.get(`${piece.id}:${sSideIdx}`) || [];

      edLinks.push({
        id: `es-${piece.id}-${s}`,
        pieceId: piece.id,
        color: piece.color,
        tSideIdx: s,
        sSideIdx,
        tAtomicEdges: tAtomic,
        sAtomicEdges: sAtomic,
        length: Math.hypot(
          piece.trianglePoly[c1].x - piece.trianglePoly[c0].x,
          piece.trianglePoly[c1].y - piece.trianglePoly[c0].y
        ),
      });
    }
  }

  const vd = assembleVertexMatchingDiagram(gT, gS, vdLinks);
  const ed = assembleEdgeMatchingDiagram(gT, gS, edLinks);

  return { gT, gS, vd, ed };
}

function matchPieceCornerIndices(piece) {
  const n = piece.trianglePoly.length;
  const tf = piece.transform || { tx: 0, ty: 0, angle: 0, flipped: false };
  const c = Math.cos(tf.angle || 0);
  const s = Math.sin(tf.angle || 0);
  const map = new Array(n).fill(0);

  for (let i = 0; i < n; i++) {
    const p = piece.trianglePoly[i];
    const px = tf.flipped ? -p.x : p.x;
    const tx = px * c - p.y * s + (tf.tx || 0);
    const ty = px * s + p.y * c + (tf.ty || 0);
    let bestJ = 0;
    let bestD = Infinity;
    for (let j = 0; j < piece.squarePoly.length; j++) {
      const q = piece.squarePoly[j];
      const d = Math.hypot(q.x - tx, q.y - ty);
      if (d < bestD) {
        bestD = d;
        bestJ = j;
      }
    }
    map[i] = bestJ;
  }
  return map;
}

/**
 * Assemble VD bipartite graph, find connected components, and validate
 * angle-weight balance and Lemma 18 (Demaine–Kamata–Uehara).
 */
export function assembleVertexMatchingDiagram(gT, gS, links) {
  const nodesT = gT.vertices.map((v) => ({
    id: `T:${v.id}`,
    rawId: v.id,
    side: 'T',
    label: v.label || `T${v.id}`,
    type: v.type,
    weight: v.weight,
    degree: 0,
  }));
  const nodesS = gS.vertices.map((v) => ({
    id: `S:${v.id}`,
    rawId: v.id,
    side: 'S',
    label: v.label || `S${v.id}`,
    type: v.type,
    weight: v.weight,
    degree: 0,
  }));

  const nodeMap = new Map();
  for (const n of nodesT) nodeMap.set(n.id, n);
  for (const n of nodesS) nodeMap.set(n.id, n);

  const adj = new Map();
  for (const id of nodeMap.keys()) adj.set(id, []);

  for (const link of links) {
    if (!nodeMap.has(link.tNodeId) || !nodeMap.has(link.sNodeId)) continue;
    nodeMap.get(link.tNodeId).degree++;
    nodeMap.get(link.sNodeId).degree++;
    adj.get(link.tNodeId).push(link.sNodeId);
    adj.get(link.sNodeId).push(link.tNodeId);
  }

  // Extract connected components
  const visited = new Set();
  const components = [];
  let allBalanced = true;
  let allLemma18Pass = true;

  for (const id of nodeMap.keys()) {
    if (visited.has(id)) continue;
    const queue = [id];
    visited.add(id);
    const compNodes = [];
    while (queue.length) {
      const curr = queue.shift();
      compNodes.push(nodeMap.get(curr));
      for (const nxt of adj.get(curr)) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }
    const tNodes = compNodes.filter((n) => n.side === 'T');
    const sNodes = compNodes.filter((n) => n.side === 'S');
    const weightT = tNodes.reduce((acc, n) => acc + n.weight, 0);
    const weightS = sNodes.reduce((acc, n) => acc + n.weight, 0);
    const tCornerCount = tNodes.filter((n) => n.type === 'CORNER').length;
    const sCornerCount = sNodes.filter((n) => n.type === 'CORNER').length;

    const weightBalanced = Math.abs(weightT - weightS) < 1e-5;
    // Lemma 18: Every connected component has {0, 3} T-corners and an even number of S-corners
    const lemma18Pass =
      (tCornerCount === 0 || tCornerCount === 3) && sCornerCount % 2 === 0;

    if (!weightBalanced) allBalanced = false;
    if (!lemma18Pass) allLemma18Pass = false;

    const compId = components.length;
    for (const n of compNodes) n.componentId = compId;
    components.push({
      id: compId,
      tNodeIds: tNodes.map((n) => n.id),
      sNodeIds: sNodes.map((n) => n.id),
      weightT,
      weightS,
      tCornerCount,
      sCornerCount,
      weightBalanced,
      lemma18Pass,
      summary: `${Math.round((weightT * 180) / Math.PI)}° = ${Math.round((weightS * 180) / Math.PI)}°`,
    });
  }

  for (const link of links) {
    const nT = nodeMap.get(link.tNodeId);
    link.componentId = nT ? nT.componentId : -1;
  }

  return {
    nodesT,
    nodesS,
    links,
    components,
    allBalanced,
    allLemma18Pass,
  };
}

/**
 * Assemble ED bipartite graph (including virtual nodes for flat-vertex-spanning sides),
 * find equal-length paths through degree-2 internal nodes, and solve the resulting
 * Q(3^(1/4)) edge-length linear system.
 */
export function assembleEdgeMatchingDiagram(gT, gS, rawLinks) {
  const nodesT = gT.edges.map((e) => ({
    id: `ET:${e.id}`,
    rawEdgeIds: [e.id],
    side: 'T',
    label: e.label || `eT${e.id}`,
    kind: e.isBoundary ? 'BOUNDARY' : 'INTERNAL',
    boundarySide: e.boundarySide,
    length: e.length,
    degree: 0,
  }));
  const nodesS = gS.edges.map((e) => ({
    id: `ES:${e.id}`,
    rawEdgeIds: [e.id],
    side: 'S',
    label: e.label || `eS${e.id}`,
    kind: e.isBoundary ? 'BOUNDARY' : 'INTERNAL',
    boundarySide: e.boundarySide,
    length: e.length,
    degree: 0,
  }));

  const virtualMapT = new Map();
  const virtualMapS = new Map();

  function getOrCreateNode(side, atomicIds, rawEdges, nodeList, virtualMap) {
    if (atomicIds.length === 1) {
      return `${side === 'T' ? 'ET' : 'ES'}:${atomicIds[0]}`;
    }
    const key = atomicIds.slice().sort((a, b) => a - b).join('+');
    if (virtualMap.has(key)) return virtualMap.get(key);
    const id = `${side === 'T' ? 'VT' : 'VS'}:${virtualMap.size}`;
    const totalLen = atomicIds.reduce((acc, eid) => acc + (rawEdges[eid]?.length || 0), 0);
    const label = atomicIds.map((eid) => rawEdges[eid]?.label || `e${eid}`).join('+');
    nodeList.push({
      id,
      rawEdgeIds: atomicIds.slice(),
      side,
      label,
      kind: 'FLAT_VIRTUAL',
      boundarySide: -1,
      length: totalLen,
      degree: 0,
    });
    virtualMap.set(key, id);
    return id;
  }

  const links = [];
  const nodeMap = new Map();
  for (const n of nodesT) nodeMap.set(n.id, n);
  for (const n of nodesS) nodeMap.set(n.id, n);

  for (const rl of rawLinks) {
    if (!rl.tAtomicEdges.length || !rl.sAtomicEdges.length) continue;
    const tNodeId = getOrCreateNode('T', rl.tAtomicEdges, gT.edges, nodesT, virtualMapT);
    const sNodeId = getOrCreateNode('S', rl.sAtomicEdges, gS.edges, nodesS, virtualMapS);
    if (!nodeMap.has(tNodeId)) nodeMap.set(tNodeId, nodesT[nodesT.length - 1]);
    if (!nodeMap.has(sNodeId)) nodeMap.set(sNodeId, nodesS[nodesS.length - 1]);
    nodeMap.get(tNodeId).degree++;
    nodeMap.get(sNodeId).degree++;
    links.push({
      id: rl.id,
      pieceId: rl.pieceId,
      color: rl.color,
      tSideIdx: rl.tSideIdx,
      sSideIdx: rl.sSideIdx,
      tNodeId,
      sNodeId,
      length: rl.length,
    });
  }

  // Build linear equations over atomic edges of G_T (0..nT-1) and G_S (nT..nT+nS-1)
  const nT = gT.edges.length;
  const nS = gS.edges.length;
  const numVars = nT + nS;
  const varNames = [
    ...gT.edges.map((e) => e.label || `eT${e.id}`),
    ...gS.edges.map((e) => e.label || `eS${e.id}`),
  ];

  const equations = [];

  // 1. Each ED link enforces sum(tAtomicEdges) - sum(sAtomicEdges) = 0
  for (const rl of rawLinks) {
    if (!rl.tAtomicEdges.length || !rl.sAtomicEdges.length) continue;
    const coeffs = new Array(numVars).fill(0);
    for (const eid of rl.tAtomicEdges) coeffs[eid] += 1;
    for (const eid of rl.sAtomicEdges) coeffs[nT + eid] -= 1;
    equations.push({ coeffs, rhsConst: 0, rhsS: 0 });
  }

  // 2. Boundary sum on each of the 3 sides of T equals TRI_SIDE (= 2)
  for (let side = 0; side < 3; side++) {
    const sideEdges = gT.edges.filter((e) => e.isBoundary && e.boundarySide === side);
    if (sideEdges.length > 0) {
      const coeffs = new Array(numVars).fill(0);
      for (const e of sideEdges) coeffs[e.id] = 1;
      equations.push({ coeffs, rhsConst: TRI_SIDE, rhsS: 0 });
    }
  }

  // 3. Boundary sum on each of the 4 sides of S equals SQ_SIDE (= 3^(1/4))
  for (let side = 0; side < 4; side++) {
    const sideEdges = gS.edges.filter((e) => e.isBoundary && e.boundarySide === side);
    if (sideEdges.length > 0) {
      const coeffs = new Array(numVars).fill(0);
      for (const e of sideEdges) coeffs[nT + e.id] = 1;
      equations.push({ coeffs, rhsConst: 0, rhsS: 1 });
    }
  }

  const linearSolution = solveLinearSystemQ3Fourth(equations, numVars, {
    upperBound: TRI_SIDE + 1e-5,
    varNames,
  });

  // Assign connected component IDs in ED (equal-length chains!)
  const adj = new Map();
  for (const id of nodeMap.keys()) adj.set(id, []);
  for (const link of links) {
    adj.get(link.tNodeId).push(link.sNodeId);
    adj.get(link.sNodeId).push(link.tNodeId);
  }
  const visited = new Set();
  const chains = [];
  for (const id of nodeMap.keys()) {
    if (visited.has(id)) continue;
    const q = [id];
    visited.add(id);
    const comp = [];
    while (q.length) {
      const curr = q.shift();
      comp.push(nodeMap.get(curr));
      for (const nxt of adj.get(curr)) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          q.push(nxt);
        }
      }
    }
    const chainId = chains.length;
    for (const n of comp) n.chainId = chainId;
    chains.push({
      id: chainId,
      nodeIds: comp.map((n) => n.id),
      length: comp[0]?.length || 0,
    });
  }
  for (const link of links) {
    link.chainId = nodeMap.get(link.tNodeId)?.chainId ?? -1;
  }

  return {
    nodesT,
    nodesS,
    links,
    chains,
    linearSolution,
    varNames,
  };
}

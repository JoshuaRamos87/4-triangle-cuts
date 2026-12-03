/**
 * Combinatorial enumerator of planar 4-face cut-graph skeletons inside a disk,
 * extended with:
 *   - 11 topological 4-face planar families (including boundary V-junctions, fans, zigzags)
 *   - Target-polygon corner placements BOTH along boundary arcs AND directly on
 *     cut attachment vertices (corner-incident cuts!)
 *   - Demaine–Kamata–Uehara vertex-type assignments (Type 1–6)
 *   - Optional subdivision depth k = 1 (Type 3 PAIRED degree-2 bend vertices)
 */

import { vertexTypeWeight } from '../math/cutGraph.js';

export const SKELETON_FAMILIES = [
  { id: 'H-TREE',        name: 'H-Tree / Chord + 2 Branches', description: 'Internal bridge with 4 spokes (includes Dudeney G_T)' },
  { id: 'CROSS-X',       name: 'Cross-X (Degree-4 Hub)',      description: 'Single interior degree-4 hub (includes Dudeney G_S)' },
  { id: '3-CHORD-PAR',   name: '3-Chord Ladder',              description: 'Three non-crossing ladder chords' },
  { id: '3-CHORD-STAR',  name: '3-Chord Star',                description: 'Three chords around a central region' },
  { id: 'Y-CHORD',       name: 'Y-Junction + Chord',          description: 'One interior degree-3 junction plus a disjoint chord' },
  { id: 'INSCRIBED-TRI', name: 'Inscribed Triangle',          description: 'Three chords meeting pairwise on the boundary' },
  { id: 'RING-3SPOKE',   name: 'Enclosed Face + 3 Spokes',   description: 'Internal triangle face with 3 spokes to boundary' },
  { id: 'FAN-3',         name: '3-Chord Boundary Fan',        description: 'Three chords radiating from a single boundary vertex or corner' },
  { id: 'ZIGZAG-3',      name: 'Z-Chain (Alternating V)',     description: 'Three chords linked via two boundary V-junctions' },
  { id: 'V-PLUS-CHORD',  name: 'Boundary V + Disjoint Chord', description: 'Two chords sharing a boundary vertex plus a separate chord' },
  { id: 'V-PLUS-T',      name: 'Boundary V + Internal T',     description: 'Boundary V-junction with an internal T-branch on one leg' },
];

/**
 * Each template specifies:
 * - boundaryCount B: boundary attachment vertices 0..B-1 in CCW order around disk
 * - internalCount I: internal vertices B..B+I-1
 * - internalEdges: [u, v] internal cut segments
 * - rawFaces: array of 4 CCW face step lists: [{ u, v, arc?: arcIndex }]
 *   When `arc` is defined, step u->v traverses boundary arc `arc` (which may contain inserted corners).
 *   When `arc` is omitted, step u->v traverses internal cut edge (u, v).
 */
export function getBaseSkeletonTemplates() {
  const S = (u, v, arc = -1) => (arc >= 0 ? { u, v, arc } : { u, v });

  return [
    // 1. H-TREE: b0..b3, internal h=4, g=5
    {
      family: 'H-TREE',
      boundaryCount: 4,
      internalCount: 2,
      internalEdges: [[0, 4], [3, 4], [1, 5], [2, 5], [4, 5]],
      rawFaces: [
        [S(3, 0, 3), S(0, 4), S(4, 3)],
        [S(0, 1, 0), S(1, 5), S(5, 4), S(4, 0)],
        [S(1, 2, 1), S(2, 5), S(5, 1)],
        [S(2, 3, 2), S(3, 4), S(4, 5), S(5, 2)],
      ],
      flatOptions: [
        { v: 4, faces: [1, 3] },
        { v: 5, faces: [1, 3] },
      ],
    },

    // 2. CROSS-X: b0..b3, internal hub c=4
    {
      family: 'CROSS-X',
      boundaryCount: 4,
      internalCount: 1,
      internalEdges: [[0, 4], [1, 4], [2, 4], [3, 4]],
      rawFaces: [
        [S(3, 0, 3), S(0, 4), S(4, 3)],
        [S(0, 1, 0), S(1, 4), S(4, 0)],
        [S(1, 2, 1), S(2, 4), S(4, 1)],
        [S(2, 3, 2), S(3, 4), S(4, 2)],
      ],
      flatOptions: [{ v: 4, faces: [0, 1, 2, 3] }],
    },

    // 3. 3-CHORD-PAR: b0..b5, chords (0,5), (1,4), (2,3)
    {
      family: '3-CHORD-PAR',
      boundaryCount: 6,
      internalCount: 0,
      internalEdges: [[0, 5], [1, 4], [2, 3]],
      rawFaces: [
        [S(5, 0, 5), S(0, 5)],
        [S(0, 1, 0), S(1, 4), S(4, 5, 4), S(5, 0)],
        [S(1, 2, 1), S(2, 3), S(3, 4, 3), S(4, 1)],
        [S(2, 3, 2), S(3, 2)],
      ],
      flatOptions: [],
    },

    // 4. 3-CHORD-STAR: b0..b5, chords (0,1), (2,3), (4,5)
    {
      family: '3-CHORD-STAR',
      boundaryCount: 6,
      internalCount: 0,
      internalEdges: [[0, 1], [2, 3], [4, 5]],
      rawFaces: [
        [S(0, 1, 0), S(1, 0)],
        [S(2, 3, 2), S(3, 2)],
        [S(4, 5, 4), S(5, 4)],
        [S(1, 2, 1), S(2, 3), S(3, 4, 3), S(4, 5), S(5, 0, 5), S(0, 1)],
      ],
      flatOptions: [],
    },

    // 5. Y-CHORD: b0..b4, y=5 connected to 0,3,4; disjoint chord (1,2)
    {
      family: 'Y-CHORD',
      boundaryCount: 5,
      internalCount: 1,
      internalEdges: [[0, 5], [3, 5], [4, 5], [1, 2]],
      rawFaces: [
        [S(1, 2, 1), S(2, 1)],
        [S(0, 1, 0), S(1, 2), S(2, 3, 2), S(3, 5), S(5, 0)],
        [S(3, 4, 3), S(4, 5), S(5, 3)],
        [S(4, 0, 4), S(0, 5), S(5, 4)],
      ],
      flatOptions: [{ v: 5, faces: [1, 2, 3] }],
    },

    // 6. INSCRIBED-TRI: b0..b2, chords (0,1), (1,2), (2,0)
    {
      family: 'INSCRIBED-TRI',
      boundaryCount: 3,
      internalCount: 0,
      internalEdges: [[0, 1], [1, 2], [2, 0]],
      rawFaces: [
        [S(0, 1, 0), S(1, 0)],
        [S(1, 2, 1), S(2, 1)],
        [S(2, 0, 2), S(0, 2)],
        [S(0, 1), S(1, 2), S(2, 0)],
      ],
      flatOptions: [],
    },

    // 7. RING-3SPOKE: b0..b2, internal triangle 3,4,5
    {
      family: 'RING-3SPOKE',
      boundaryCount: 3,
      internalCount: 3,
      internalEdges: [[0, 3], [1, 4], [2, 5], [3, 4], [4, 5], [5, 3]],
      rawFaces: [
        [S(0, 1, 0), S(1, 4), S(4, 3), S(3, 0)],
        [S(1, 2, 1), S(2, 5), S(5, 4), S(4, 1)],
        [S(2, 0, 2), S(0, 3), S(3, 5), S(5, 2)],
        [S(3, 4), S(4, 5), S(5, 3)],
      ],
      flatOptions: [
        { v: 3, faces: [0, 2] },
        { v: 4, faces: [0, 1] },
        { v: 5, faces: [1, 2] },
      ],
    },

    // 8. FAN-3: 3 chords radiating from b0 to b1, b2, b3
    {
      family: 'FAN-3',
      boundaryCount: 4,
      internalCount: 0,
      internalEdges: [[0, 1], [0, 2], [0, 3]],
      rawFaces: [
        [S(0, 1, 0), S(1, 0)],
        [S(0, 1), S(1, 2, 1), S(2, 0)],
        [S(0, 2), S(2, 3, 2), S(3, 0)],
        [S(0, 3), S(3, 0, 3)],
      ],
      flatOptions: [],
    },

    // 9. ZIGZAG-3: Z-chain chords (0,1), (1,3), (2,3)
    {
      family: 'ZIGZAG-3',
      boundaryCount: 4,
      internalCount: 0,
      internalEdges: [[0, 1], [1, 3], [2, 3]],
      rawFaces: [
        [S(0, 1, 0), S(1, 0)],
        [S(0, 1), S(1, 3), S(3, 0, 3)],
        [S(3, 1), S(1, 2, 1), S(2, 3)],
        [S(2, 3, 2), S(3, 2)],
      ],
      flatOptions: [],
    },

    // 10. V-PLUS-CHORD: V at b0 with chords (0,1), (0,2), plus disjoint chord (3,4)
    {
      family: 'V-PLUS-CHORD',
      boundaryCount: 5,
      internalCount: 0,
      internalEdges: [[0, 1], [0, 2], [3, 4]],
      rawFaces: [
        [S(0, 1, 0), S(1, 0)],
        [S(0, 1), S(1, 2, 1), S(2, 0)],
        [S(0, 2), S(2, 3, 2), S(3, 4), S(4, 0, 4)],
        [S(3, 4, 3), S(4, 3)],
      ],
      flatOptions: [],
    },

    // 11. V-PLUS-T: V at b0 with chord (0,3) + leg (0-4-2) and T-branch (1-4)
    {
      family: 'V-PLUS-T',
      boundaryCount: 4,
      internalCount: 1,
      internalEdges: [[0, 4], [4, 2], [1, 4], [0, 3]],
      rawFaces: [
        [S(0, 1, 0), S(1, 4), S(4, 0)],
        [S(4, 1), S(1, 2, 1), S(2, 4)],
        [S(0, 4), S(4, 2), S(2, 3, 2), S(3, 0)],
        [S(0, 3), S(3, 0, 3)],
      ],
      flatOptions: [{ v: 4, faces: [2] }],
    },
  ];
}

/**
 * Generate corner placement descriptors around a boundary with B attachment vertices
 * and B open arcs: total 2*B slots ordered cyclically:
 *   slot 2*i     = boundary vertex b_i (capacity 0 if !allowCornerCuts, else 1)
 *   slot 2*i + 1 = open arc i (b_i -> b_{i+1}) (capacity maxPerArc)
 */
function generateCornerPlacements(B, totalCorners, allowCornerCuts, maxPerArc) {
  const numSlots = 2 * B;
  const results = [];
  const curr = new Int8Array(numSlots);

  function bt(slot, rem) {
    if (rem === 0) {
      results.push(Array.from(curr));
      return;
    }
    if (slot === numSlots) return;

    const isVertexSlot = slot % 2 === 0;
    const cap = isVertexSlot ? (allowCornerCuts ? 1 : 0) : maxPerArc;
    const lim = Math.min(rem, cap);
    for (let k = 0; k <= lim; k++) {
      curr[slot] = k;
      bt(slot + 1, rem - k);
    }
    curr[slot] = 0;
  }

  bt(0, totalCorners);
  return results;
}

/**
 * Instantiate a concrete combinatorial cut graph from a template and corner slot vector
 * `cornerSlots` of length 2*B (even indices = vertex b_i is a corner; odd = corners on arc i).
 */
export function instantiateCutGraph(template, targetKind, cornerSlots, internalTypes, subdivideEdgeIdx = -1) {
  const B = template.boundaryCount;
  const totalCorners = targetKind === 'T' ? 3 : 4;

  const vertices = [];
  let cornerCounter = 0;

  // 1. Create boundary attachment vertices 0..B-1 (SIDE, or CORNER if cornerSlots[2*i] === 1)
  // Assign corner indices in exact CCW traversal order around the boundary!
  const boundaryCornerIndex = new Int8Array(B).fill(-1);
  const arcCornerIndices = Array.from({ length: B }, () => []);

  for (let i = 0; i < B; i++) {
    if (cornerSlots[2 * i] === 1) {
      boundaryCornerIndex[i] = cornerCounter++;
    }
    for (let c = 0; c < cornerSlots[2 * i + 1]; c++) {
      arcCornerIndices[i].push(cornerCounter++);
    }
  }

  for (let i = 0; i < B; i++) {
    const isCorner = boundaryCornerIndex[i] >= 0;
    const vType = isCorner ? 'CORNER' : 'SIDE';
    vertices.push({
      id: i,
      label: isCorner ? `${targetKind}C${boundaryCornerIndex[i]}` : `${targetKind}${i}`,
      type: vType,
      weight: vertexTypeWeight(vType, targetKind),
      isBoundary: true,
      isTargetCorner: isCorner,
      targetCornerIdx: boundaryCornerIndex[i],
      flatFace: -1,
      boundaryArc: i,
      cornerDegree: 0,
    });
  }

  // 2. Internal skeleton vertices B..B+I-1
  for (let i = 0; i < template.internalCount; i++) {
    const vid = B + i;
    const assign = internalTypes.get(vid) || { type: 'CONVEX', flatFace: -1 };
    vertices.push({
      id: vid,
      label: `${targetKind}${vid}`,
      type: assign.type,
      weight: vertexTypeWeight(assign.type, targetKind),
      isBoundary: false,
      isTargetCorner: false,
      targetCornerIdx: -1,
      flatFace: assign.type === 'FLAT' ? assign.flatFace : -1,
      boundaryArc: -1,
      cornerDegree: 0,
    });
  }

  // 3. Inserted open-arc Type 1 CORNER vertices
  const arcCornerVids = Array.from({ length: B }, () => []);
  for (let arc = 0; arc < B; arc++) {
    for (const cIdx of arcCornerIndices[arc]) {
      const vid = vertices.length;
      vertices.push({
        id: vid,
        label: `${targetKind}C${cIdx}`,
        type: 'CORNER',
        weight: vertexTypeWeight('CORNER', targetKind),
        isBoundary: true,
        isTargetCorner: true,
        targetCornerIdx: cIdx,
        flatFace: -1,
        boundaryArc: arc,
        cornerDegree: 0,
      });
      arcCornerVids[arc].push(vid);
    }
  }

  // 4. Optional k=1 PAIRED vertex splitting an internal edge
  let pairedVid = -1;
  let splitEdgePair = null;
  if (subdivideEdgeIdx >= 0 && subdivideEdgeIdx < template.internalEdges.length) {
    pairedVid = vertices.length;
    splitEdgePair = template.internalEdges[subdivideEdgeIdx];
    vertices.push({
      id: pairedVid,
      label: `${targetKind}P${pairedVid}`,
      type: 'PAIRED',
      weight: vertexTypeWeight('PAIRED', targetKind),
      isBoundary: false,
      isTargetCorner: false,
      targetCornerIdx: -1,
      flatFace: -1,
      boundaryArc: -1,
      cornerDegree: 0,
    });
  }

  // Build full CCW boundary cycle to assign boundarySide (0..totalCorners-1) to each boundary edge
  const boundaryCycle = [];
  for (let arc = 0; arc < B; arc++) {
    boundaryCycle.push(arc);
    for (const cv of arcCornerVids[arc]) boundaryCycle.push(cv);
  }

  const firstCornerPos = boundaryCycle.findIndex((vid) => vertices[vid].targetCornerIdx === 0);
  const boundaryEdgeSide = new Map();
  let currSide = 0;
  const bcLen = boundaryCycle.length;
  for (let step = 0; step < bcLen; step++) {
    const u = boundaryCycle[(firstCornerPos + step) % bcLen];
    const v = boundaryCycle[(firstCornerPos + step + 1) % bcLen];
    if (step > 0 && vertices[u].isTargetCorner) {
      currSide = (currSide + 1) % totalCorners;
    }
    // Tag key with `B:` so a boundary edge never collides with an internal chord sharing endpoints
    const a = Math.min(u, v);
    const b = Math.max(u, v);
    boundaryEdgeSide.set(`${a}:${b}`, currSide);
  }

  const edgeMap = new Map();
  const edges = [];

  function getOrAddEdge(u, v, isBoundaryEdge) {
    const a = Math.min(u, v);
    const b = Math.max(u, v);
    const key = `${isBoundaryEdge ? 'B' : 'I'}:${a}:${b}`;
    if (edgeMap.has(key)) return edgeMap.get(key);
    const bSide = isBoundaryEdge ? (boundaryEdgeSide.get(`${a}:${b}`) ?? -1) : -1;
    const id = edges.length;
    edges.push({
      id,
      u: a,
      v: b,
      isBoundary: isBoundaryEdge && bSide !== -1,
      boundarySide: bSide,
      label: `e${targetKind}${id}`,
    });
    edgeMap.set(key, id);
    return id;
  }

  const faces = [];
  for (let fIdx = 0; fIdx < template.rawFaces.length; fIdx++) {
    const steps = template.rawFaces[fIdx];
    const expandedVids = [];
    const expandedAtomicEdges = [];

    for (const st of steps) {
      if (st.arc !== undefined) {
        // Boundary arc from st.u -> (arc corners) -> st.v
        const chain = [st.u, ...arcCornerVids[st.arc], st.v];
        for (let k = 0; k < chain.length - 1; k++) {
          expandedVids.push(chain[k]);
          expandedAtomicEdges.push(getOrAddEdge(chain[k], chain[k + 1], true));
        }
      } else {
        // Internal cut edge from st.u -> st.v
        const isSplit =
          splitEdgePair &&
          ((st.u === splitEdgePair[0] && st.v === splitEdgePair[1]) ||
            (st.u === splitEdgePair[1] && st.v === splitEdgePair[0]));
        if (isSplit) {
          expandedVids.push(st.u);
          expandedAtomicEdges.push(getOrAddEdge(st.u, pairedVid, false));
          expandedVids.push(pairedVid);
          expandedAtomicEdges.push(getOrAddEdge(pairedVid, st.v, false));
        } else {
          expandedVids.push(st.u);
          expandedAtomicEdges.push(getOrAddEdge(st.u, st.v, false));
        }
      }
    }

    // Collapse any vertex marked FLAT specifically on this face
    const effectiveCorners = [];
    const effectiveSides = [];
    const n = expandedVids.length;
    let startIdx = 0;
    while (startIdx < n && vertices[expandedVids[startIdx]].flatFace === fIdx) {
      startIdx++;
    }

    let k = 0;
    while (k < n) {
      const idx = (startIdx + k) % n;
      const vid = expandedVids[idx];
      effectiveCorners.push(vid);
      const sideEdges = [expandedAtomicEdges[idx]];
      k++;
      while (k < n && vertices[expandedVids[(startIdx + k) % n]].flatFace === fIdx) {
        sideEdges.push(expandedAtomicEdges[(startIdx + k) % n]);
        k++;
      }
      effectiveSides.push(sideEdges);
    }

    for (const vid of effectiveCorners) {
      vertices[vid].cornerDegree++;
    }

    const targetCornerCount = effectiveCorners.filter((vid) => vertices[vid].isTargetCorner).length;
    faces.push({
      id: fIdx,
      rawCycle: expandedVids,
      corners: effectiveCorners,
      sides: effectiveSides,
      sideCount: effectiveCorners.length,
      targetCornerCount,
    });
  }

  // Reject any cut graph where an internal chord connects two adjacent vertices on the SAME straight side of T or S!
  // (A straight chord between two points on the same straight side has zero interior area!)
  let hasZeroAreaChord = false;
  for (const e of edges) {
    if (e.isBoundary) continue;
    const vu = vertices[e.u];
    const vv = vertices[e.v];
    if (vu.isBoundary && vv.isBoundary) {
      // Check if u and v share a common boundary side (and aren't separated by a corner)
      if (shareSingleTargetSide(vu, vv, edges)) {
        hasZeroAreaChord = true;
        break;
      }
    }
  }

  const typeCounts = { CORNER: 0, SIDE: 0, PAIRED: 0, CONVEX: 0, REFLEX: 0, FLAT: 0 };
  for (const v of vertices) typeCounts[v.type]++;

  const hasCornerCut = vertices.some((v) => v.isTargetCorner && v.cornerDegree >= 2);
  const faceSideMultiset = faces.map((f) => f.sideCount).sort((a, b) => a - b);

  return {
    id: `${template.family}:${targetKind}:s[${cornerSlots.join('')}]:sub${subdivideEdgeIdx}`,
    family: template.family,
    targetKind,
    boundaryCount: B,
    cornerSlots: cornerSlots.slice(),
    vertices,
    edges,
    faces,
    typeCounts,
    hasCornerCut,
    hasZeroAreaChord,
    subdivided: subdivideEdgeIdx >= 0,
    faceSideMultiset,
    violatesLemma14: targetKind === 'T' && faces.some((f) => f.targetCornerCount >= 2),
  };
}

function shareSingleTargetSide(vu, vv, edges) {
  const sidesU = new Set();
  const sidesV = new Set();
  for (const e of edges) {
    if (!e.isBoundary) continue;
    if (e.u === vu.id || e.v === vu.id) sidesU.add(e.boundarySide);
    if (e.u === vv.id || e.v === vv.id) sidesV.add(e.boundarySide);
  }
  for (const s of sidesU) {
    if (sidesV.has(s)) return true;
  }
  return false;
}

/**
 * Enumerate canonical combinatorial cut graphs G_X for targetKind ('T' or 'S').
 */
export function enumerateCutGraphs(targetKind, options = {}) {
  const {
    families = SKELETON_FAMILIES.map((f) => f.id),
    maxSubdivisions = 0,
    allowCornerCuts = true,
    includeLemma14Violations = true,
  } = options;

  const familySet = new Set(families);
  const templates = getBaseSkeletonTemplates().filter((t) => familySet.has(t.family));
  const totalCorners = targetKind === 'T' ? 3 : 4;

  const graphs = [];
  const seenCanon = new Set();

  for (const tpl of templates) {
    const maxPerArc = targetKind === 'T' ? (includeLemma14Violations ? 2 : 1) : 2;
    const rawPlacements = generateCornerPlacements(tpl.boundaryCount, totalCorners, allowCornerCuts, maxPerArc);
    const uniquePlacements = deduplicateSlotPlacements(tpl, rawPlacements);
    const typeCombos = enumerateInternalTypeAssignments(tpl);

    const subIndices = [-1];
    if (maxSubdivisions >= 1 && tpl.internalEdges.length > 0) {
      subIndices.push(0);
    }

    for (const slots of uniquePlacements) {
      for (const internalTypes of typeCombos) {
        for (const subIdx of subIndices) {
          const g = instantiateCutGraph(tpl, targetKind, slots, internalTypes, subIdx);
          if (g.hasZeroAreaChord) continue;
          if (g.faces.some((f) => f.sideCount < 3)) continue;
          const canonKey = canonicalGraphKey(g);
          if (seenCanon.has(canonKey)) continue;
          seenCanon.add(canonKey);
          graphs.push(g);
        }
      }
    }
  }

  return graphs;
}

function deduplicateSlotPlacements(tpl, placements) {
  const seen = new Set();
  const out = [];
  const B = tpl.boundaryCount;
  const syms = getTemplateSymmetries(tpl);

  for (const p of placements) {
    let best = p.join('');
    for (const perm of syms) {
      const mapped = new Array(2 * B);
      for (let i = 0; i < B; i++) {
        mapped[2 * i] = p[2 * perm[i]];
        mapped[2 * i + 1] = p[2 * perm[i] + 1];
      }
      const s = mapped.join('');
      if (s < best) best = s;
    }
    if (!seen.has(best)) {
      seen.add(best);
      out.push(p);
    }
  }
  return out;
}

function getTemplateSymmetries(tpl) {
  const B = tpl.boundaryCount;
  const id = Array.from({ length: B }, (_, i) => i);
  if (tpl.family === 'CROSS-X' || tpl.family === 'INSCRIBED-TRI' || tpl.family === 'RING-3SPOKE') {
    return Array.from({ length: B }, (_, shift) => id.map((i) => (i + shift) % B));
  }
  if (tpl.family === 'H-TREE') {
    return [id, [2, 3, 0, 1]];
  }
  if (tpl.family === '3-CHORD-STAR') {
    return [id, [2, 3, 4, 5, 0, 1], [4, 5, 0, 1, 2, 3]];
  }
  return [id];
}

function enumerateInternalTypeAssignments(tpl) {
  if (tpl.internalCount === 0) return [new Map()];
  const B = tpl.boundaryCount;
  const optMap = new Map();
  for (const opt of tpl.flatOptions) optMap.set(opt.v, opt.faces);

  const perVertexChoices = [];
  for (let i = 0; i < tpl.internalCount; i++) {
    const vid = B + i;
    const choices = [
      { type: 'CONVEX', flatFace: -1 },
      { type: 'REFLEX', flatFace: -1 },
    ];
    for (const ff of optMap.get(vid) || []) {
      choices.push({ type: 'FLAT', flatFace: ff });
    }
    perVertexChoices.push({ vid, choices });
  }

  const results = [];
  const curr = new Map();
  function bt(idx) {
    if (idx === perVertexChoices.length) {
      results.push(new Map(curr));
      return;
    }
    const { vid, choices } = perVertexChoices[idx];
    for (const ch of choices) {
      curr.set(vid, ch);
      bt(idx + 1);
    }
  }
  bt(0);
  return results;
}

function canonicalGraphKey(g) {
  const fKeys = g.faces
    .map((f) => {
      const tStr = f.corners.map((v) => `${g.vertices[v].type[0]}${g.vertices[v].cornerDegree}`).join('.');
      const parts = tStr.split('.');
      let minRot = tStr;
      for (let i = 1; i < parts.length; i++) {
        const r = [...parts.slice(i), ...parts.slice(0, i)].join('.');
        if (r < minRot) minRot = r;
      }
      return `${f.sideCount}:${f.targetCornerCount}:${minRot}`;
    })
    .sort()
    .join('|');
  const flatInfo = g.vertices
    .filter((v) => v.type === 'FLAT')
    .map((v) => g.faces[v.flatFace]?.sideCount ?? -1)
    .sort()
    .join(',');
  return `${g.family}:${g.targetKind}:${g.subdivided ? 1 : 0}:${g.hasCornerCut ? 'C' : 'S'}:${g.cornerSlots.join('')}:${fKeys}:fl[${flatInfo}]`;
}

/**
 * Combinatorial enumerator of planar 4-face cut-graph skeletons inside a disk,
 * extended with target-polygon corner placements (3 corners for T, 4 for S)
 * and Demaine–Kamata–Uehara vertex-type assignments (Type 1–6).
 *
 * Families covered:
 *   1. H-TREE        : Internal bridge (h-g) with 4 boundary spokes (covers chord+2T opp/same, Dudeney G_T)
 *   2. CROSS-X       : Single internal degree-4 vertex with 4 boundary spokes (covers Dudeney G_S)
 *   3. 3-CHORD-PAR   : 3 parallel/ladder chords (4 faces: 2 end + 2 middle)
 *   4. 3-CHORD-STAR  : 3 disjoint chords surrounding a central face
 *   5. Y-CHORD       : Internal degree-3 Y-junction + 1 disjoint chord
 *   6. INSCRIBED-TRI : 3 chords meeting pairwise at boundary vertices (central triangle + 3 outer)
 *   7. RING-3SPOKE   : Enclosed central triangle with 3 spokes to boundary
 *
 * Optional subdivision depth k = 1 adds a Type 3 PAIRED (degree-2 bend) vertex
 * on an internal edge to represent non-convex / indented pieces.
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
];

/**
 * Define abstract topological disk skeletons.
 * Each skeleton has:
 * - boundaryCount: number of boundary attachment vertices b0..b(B-1) in CCW order around disk
 * - internalVertices: list of { id, degree, initPos: {x, y} } (in unit-disk local coords for preview)
 * - internalEdges: [u, v] using ids: 0..B-1 are boundary vertices, B..B+I-1 are internal vertices
 * - rawFaces: array of 4 CCW vertex-id cycles around each face.
 *   Consecutive boundary vertices (b_i -> b_{(i+1)%B}) along a face traverse boundary arc i!
 */
export function getBaseSkeletonTemplates() {
  return [
    // 1. H-TREE: b0, b1, b2, b3 on boundary; h=4, g=5 internal.
    // Bridge h-g; spokes b0-h, b3-h, b1-g, b2-g.
    // Faces (CCW):
    //   F0: [b3, b0, h]       (uses boundary arc 3: b3->b0)
    //   F1: [b0, b1, g, h]    (uses boundary arc 0: b0->b1)
    //   F2: [b1, b2, g]       (uses boundary arc 1: b1->b2)
    //   F3: [b2, b3, h, g]    (uses boundary arc 2: b2->b3)
    {
      family: 'H-TREE',
      boundaryCount: 4,
      internalCount: 2,
      internalEdges: [[0, 4], [3, 4], [1, 5], [2, 5], [4, 5]],
      rawFaces: [
        [3, 0, 4],
        [0, 1, 5, 4],
        [1, 2, 5],
        [2, 3, 4, 5],
      ],
      // Which (internalVertex, faceIdx) pairs can be Type 6 FLAT (straight edge across that internal vertex on that face)
      flatOptions: [
        { v: 4, faces: [1, 3] }, // h can be flat on F1 (b0-h-g) or F3 (b3-h-g)
        { v: 5, faces: [1, 3] }, // g can be flat on F1 (h-g-b1) or F3 (h-g-b2)
      ],
    },

    // 2. CROSS-X: b0, b1, b2, b3 on boundary; c=4 internal degree-4 hub.
    // Spokes: b0-c, b1-c, b2-c, b3-c.
    // Faces (CCW):
    //   F0: [b3, b0, c]
    //   F1: [b0, b1, c]
    //   F2: [b1, b2, c]
    //   F3: [b2, b3, c]
    {
      family: 'CROSS-X',
      boundaryCount: 4,
      internalCount: 1,
      internalEdges: [[0, 4], [1, 4], [2, 4], [3, 4]],
      rawFaces: [
        [3, 0, 4],
        [0, 1, 4],
        [1, 2, 4],
        [2, 3, 4],
      ],
      flatOptions: [
        // Hub c can be flat on any 1 face (meaning its opposite 2 spokes form a straight line!)
        // Wait: in CROSS-X, if spoke b0-c-b1? No! Opposite spokes are b0-c-b2 or b1-c-b3!
        // In Dudeney G_S, P2 is a triangle (H'' - J' - F') whose straight side J'-F' passes through C,
        // meaning spokes (J'-C) and (F'-C) are ADJACENT around the disk (b0-c and b1-c), forming a
        // 180-deg straight line on face F1 [b0, b1, c] while the other 3 pieces meet on the other side!
        // YES! Geometrically, the 3 pieces F0, F3, F2 occupy 60°+60°+60° = 180° on one side of line b0-c-b1,
        // and face F1 occupies the remaining 180° straight side!
        { v: 4, faces: [0, 1, 2, 3] },
      ],
    },

    // 3. 3-CHORD-PAR: b0..b5 on boundary; chords (b0-b5), (b1-b4), (b2-b3)
    {
      family: '3-CHORD-PAR',
      boundaryCount: 6,
      internalCount: 0,
      internalEdges: [[0, 5], [1, 4], [2, 3]],
      rawFaces: [
        [5, 0],
        [0, 1, 4, 5],
        [1, 2, 3, 4],
        [2, 3],
      ],
      flatOptions: [],
    },

    // 4. 3-CHORD-STAR: b0..b5 on boundary; chords (b0-b1), (b2-b3), (b4-b5)
    {
      family: '3-CHORD-STAR',
      boundaryCount: 6,
      internalCount: 0,
      internalEdges: [[0, 1], [2, 3], [4, 5]],
      rawFaces: [
        [0, 1],
        [2, 3],
        [4, 5],
        [1, 2, 3, 4, 5, 0],
      ],
      flatOptions: [],
    },

    // 5. Y-CHORD: b0..b4 on boundary; y=5 internal degree-3 hub connected to b0, b2, b4; disjoint chord b1-b2? No, disjoint chord b1-b3? Wait: non-crossing!
    // Spokes: b0-5, b3-5, b4-5; disjoint chord: b1-b2 cuts the b0..b3 face!
    {
      family: 'Y-CHORD',
      boundaryCount: 5,
      internalCount: 1,
      internalEdges: [[0, 5], [3, 5], [4, 5], [1, 2]],
      rawFaces: [
        [1, 2],
        [0, 1, 2, 3, 5],
        [3, 4, 5],
        [4, 0, 5],
      ],
      flatOptions: [
        { v: 5, faces: [1, 2, 3] },
      ],
    },

    // 6. INSCRIBED-TRI: b0, b1, b2 on boundary; chords (b0-b1), (b1-b2), (b2-b0)
    {
      family: 'INSCRIBED-TRI',
      boundaryCount: 3,
      internalCount: 0,
      internalEdges: [[0, 1], [1, 2], [2, 0]],
      rawFaces: [
        [0, 1],
        [1, 2],
        [2, 0],
        [0, 1, 2],
      ],
      flatOptions: [],
    },

    // 7. RING-3SPOKE: b0, b1, b2 on boundary; internal triangle i0=3, i1=4, i2=5; spokes b0-3, b1-4, b2-5
    {
      family: 'RING-3SPOKE',
      boundaryCount: 3,
      internalCount: 3,
      internalEdges: [[0, 3], [1, 4], [2, 5], [3, 4], [4, 5], [5, 3]],
      rawFaces: [
        [0, 1, 4, 3],
        [1, 2, 5, 4],
        [2, 0, 3, 5],
        [3, 4, 5],
      ],
      flatOptions: [
        { v: 3, faces: [0, 2] },
        { v: 4, faces: [0, 1] },
        { v: 5, faces: [1, 2] },
      ],
    },
  ];
}

/**
 * Generate all weak compositions of `total` items into `bins` slots,
 * optionally enforcing a maximum per bin (e.g., maxPerBin = 1 for Lemma 14 on T!).
 */
function compositions(total, bins, maxPerBin = total) {
  const results = [];
  const curr = new Array(bins).fill(0);
  function bt(idx, rem) {
    if (idx === bins - 1) {
      if (rem <= maxPerBin) {
        curr[idx] = rem;
        results.push(curr.slice());
      }
      return;
    }
    const lim = Math.min(rem, maxPerBin);
    for (let k = 0; k <= lim; k++) {
      curr[idx] = k;
      bt(idx + 1, rem - k);
    }
  }
  bt(0, total);
  return results;
}

/**
 * Build a concrete combinatorial cut-graph object from a template,
 * corner placement vector `arcCorners` (length = boundaryCount, sum = targetCorners),
 * internal vertex type assignment `internalTypes` (Map<vId, { type, flatFace }>),
 * and optional `subdivideEdgeIdx` (-1 for k=0, or an internal edge index for k=1).
 */
export function instantiateCutGraph(template, targetKind, arcCorners, internalTypes, subdivideEdgeIdx = -1) {
  const B = template.boundaryCount;
  const totalCorners = targetKind === 'T' ? 3 : 4;

  // Assign vertex objects:
  // First: boundary attachment vertices 0..B-1 (Type 2 SIDE)
  // Next: internal skeleton vertices B..B+I-1
  // Next: inserted Type 1 CORNER vertices placed strictly inside boundary arcs where arcCorners[arc] > 0
  // Next (optional): Type 3 PAIRED vertex splitting internalEdges[subdivideEdgeIdx]
  const vertices = [];
  for (let i = 0; i < B; i++) {
    vertices.push({
      id: i,
      label: `${targetKind}${i}`,
      type: 'SIDE',
      weight: vertexTypeWeight('SIDE', targetKind),
      isBoundary: true,
      flatFace: -1,
      boundaryArc: i,
    });
  }
  for (let i = 0; i < template.internalCount; i++) {
    const vid = B + i;
    const assign = internalTypes.get(vid) || { type: 'CONVEX', flatFace: -1 };
    vertices.push({
      id: vid,
      label: `${targetKind}${vid}`,
      type: assign.type,
      weight: vertexTypeWeight(assign.type, targetKind),
      isBoundary: false,
      flatFace: assign.type === 'FLAT' ? assign.flatFace : -1,
      boundaryArc: -1,
    });
  }

  // Insert corner vertices along boundary arcs
  // arc i connects boundary vertex i -> (i+1)%B
  const arcCornerVids = Array.from({ length: B }, () => []);
  let cornerCounter = 0;
  for (let arc = 0; arc < B; arc++) {
    for (let c = 0; c < arcCorners[arc]; c++) {
      const vid = vertices.length;
      vertices.push({
        id: vid,
        label: `${targetKind}C${cornerCounter}`,
        type: 'CORNER',
        weight: vertexTypeWeight('CORNER', targetKind),
        isBoundary: true,
        isTargetCorner: true,
        targetCornerIdx: cornerCounter,
        flatFace: -1,
        boundaryArc: arc,
      });
      arcCornerVids[arc].push(vid);
      cornerCounter++;
    }
  }

  // Optional k=1 paired vertex on an internal edge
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
      flatFace: -1,
      boundaryArc: -1,
    });
  }

  // Build boundary cycle with corners inserted so we know which boundarySide (0..totalCorners-1)
  // every atomic boundary edge belongs to!
  const boundaryCycle = [];
  for (let arc = 0; arc < B; arc++) {
    boundaryCycle.push(arc);
    for (const cv of arcCornerVids[arc]) {
      boundaryCycle.push(cv);
    }
  }

  // Map each consecutive pair in boundaryCycle to its target polygon side (0..totalCorners-1)
  // Start side 0 at targetCornerIdx === 0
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
    boundaryEdgeSide.set(`${u}:${v}`, currSide);
    boundaryEdgeSide.set(`${v}:${u}`, currSide);
  }

  // Build atomic edges and expanded face vertex cycles
  const edgeMap = new Map();
  const edges = [];

  function getOrAddEdge(u, v) {
    const a = Math.min(u, v);
    const b = Math.max(u, v);
    const key = `${a}:${b}`;
    if (edgeMap.has(key)) return edgeMap.get(key);
    const bSide = boundaryEdgeSide.has(key) ? boundaryEdgeSide.get(key) : -1;
    const id = edges.length;
    edges.push({
      id,
      u: a,
      v: b,
      isBoundary: bSide !== -1,
      boundarySide: bSide,
      label: `e${targetKind}${id}`,
    });
    edgeMap.set(key, id);
    return id;
  }

  const faces = [];
  for (let fIdx = 0; fIdx < template.rawFaces.length; fIdx++) {
    const rf = template.rawFaces[fIdx];
    const expanded = [];
    const m = rf.length;

    // Special case: 2-vertex rawFace [u, v] means boundary arc u->v followed by internal chord v->u
    for (let k = 0; k < m; k++) {
      const u = rf[k];
      const v = rf[(k + 1) % m];
      expanded.push(u);

      // Check if u -> v is boundary arc u (i.e. u < B and v === (u + 1) % B)
      const isBoundaryStep = u < B && v === (u + 1) % B;
      // For a 2-vertex face [b_i, b_{i+1}], k=0 is boundary arc, k=1 is the internal chord!
      if (isBoundaryStep && !(m === 2 && k === 1)) {
        for (const cv of arcCornerVids[u]) {
          expanded.push(cv);
        }
      } else if (
        splitEdgePair &&
        ((u === splitEdgePair[0] && v === splitEdgePair[1]) ||
          (u === splitEdgePair[1] && v === splitEdgePair[0]))
      ) {
        expanded.push(pairedVid);
      }
    }

    // Build atomic edge sequence around the expanded cycle
    const atomicCycleEdges = [];
    for (let k = 0; k < expanded.length; k++) {
      const u = expanded[k];
      const v = expanded[(k + 1) % expanded.length];
      atomicCycleEdges.push(getOrAddEdge(u, v));
    }

    // Now collapse any vertex in `expanded` that is FLAT specifically on THIS face fIdx!
    // When v is flat on fIdx, v is NOT a corner of this piece, and its two incident atomic
    // edges merge into a single piece side!
    const effectiveCorners = [];
    const effectiveSides = []; // each entry: array of atomicEdgeIds making up this piece side

    const n = expanded.length;
    // Find starting index that is NOT flat on this face
    let startIdx = 0;
    while (startIdx < n && vertices[expanded[startIdx]].flatFace === fIdx) {
      startIdx++;
    }

    let k = 0;
    while (k < n) {
      const idx = (startIdx + k) % n;
      const vid = expanded[idx];
      effectiveCorners.push(vid);

      const sideEdges = [atomicCycleEdges[idx]];
      k++;
      while (k < n && vertices[expanded[(startIdx + k) % n]].flatFace === fIdx) {
        sideEdges.push(atomicCycleEdges[(startIdx + k) % n]);
        k++;
      }
      effectiveSides.push(sideEdges);
    }

    // Count target corners in this face
    const targetCornerCount = effectiveCorners.filter((vid) => vertices[vid].isTargetCorner).length;

    faces.push({
      id: fIdx,
      rawCycle: expanded,
      corners: effectiveCorners,
      sides: effectiveSides,
      sideCount: effectiveCorners.length,
      targetCornerCount,
    });
  }

  // Canonical deduplication signature
  const faceSigs = faces
    .map((f) => `${f.sideCount}:${f.targetCornerCount}:${f.corners.map((v) => vertices[v].type[0]).sort().join('')}`)
    .sort()
    .join('|');
  const vTypesSig = vertices.map((v) => v.type[0]).sort().join('');
  const signature = `${template.family}:${targetKind}:c[${arcCorners.join(',')}]:${vTypesSig}:${faceSigs}:sub${subdivideEdgeIdx}`;

  // Count vertex types
  const typeCounts = { CORNER: 0, SIDE: 0, PAIRED: 0, CONVEX: 0, REFLEX: 0, FLAT: 0 };
  for (const v of vertices) typeCounts[v.type]++;

  return {
    id: signature,
    family: template.family,
    targetKind,
    boundaryCount: B,
    arcCorners: arcCorners.slice(),
    vertices,
    edges,
    faces,
    typeCounts,
    subdivided: subdivideEdgeIdx >= 0,
    faceSideMultiset: faces.map((f) => f.sideCount).sort((a, b) => a - b),
    violatesLemma14: targetKind === 'T' && faces.some((f) => f.targetCornerCount >= 2),
  };
}

/**
 * Enumerate non-isomorphic combinatorial cut graphs G_X for targetKind ('T' or 'S').
 *
 * Options:
 *   - families: array of family ids (default all)
 *   - maxSubdivisions: 0 (straight cuts) or 1 (allow 1 Type 3 paired bend vertex)
 *   - includeLemma14Violations: if true, include invalid T corner placements so the
 *     search pipeline's Stage 1 Lemma 14 funnel counter can explicitly prune & count them!
 */
export function enumerateCutGraphs(targetKind, options = {}) {
  const {
    families = SKELETON_FAMILIES.map((f) => f.id),
    maxSubdivisions = 0,
    includeLemma14Violations = true,
  } = options;

  const familySet = new Set(families);
  const templates = getBaseSkeletonTemplates().filter((t) => familySet.has(t.family));
  const totalCorners = targetKind === 'T' ? 3 : 4;

  const graphs = [];
  const seenCanon = new Set();

  for (const tpl of templates) {
    // Corner placements onto boundary arcs (keeping max 2 per arc on T if counting Lemma 14 prunes, max 2 on S)
    const maxPerArc = targetKind === 'T' ? (includeLemma14Violations ? 2 : 1) : 2;
    const rawPlacements = compositions(totalCorners, tpl.boundaryCount, maxPerArc);

    // Deduplicate cyclic rotations of arcCorners where template has rotational symmetry
    const uniquePlacements = deduplicateArcPlacements(tpl, rawPlacements);

    // Enumerate internal vertex type combinations
    const typeCombos = enumerateInternalTypeAssignments(tpl);

    // Subdivision indices: -1 (none), plus optionally 0 (first internal edge) for k=1
    const subIndices = [-1];
    if (maxSubdivisions >= 1 && tpl.internalEdges.length > 0) {
      subIndices.push(0);
    }

    for (const arcCorners of uniquePlacements) {
      for (const internalTypes of typeCombos) {
        for (const subIdx of subIndices) {
          const g = instantiateCutGraph(tpl, targetKind, arcCorners, internalTypes, subIdx);
          // Skip degenerate < 3-sided faces
          if (g.faces.some((f) => f.sideCount < 3)) continue;
          // Canonical check to avoid symmetric duplicates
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

function deduplicateArcPlacements(tpl, placements) {
  const seen = new Set();
  const out = [];
  const B = tpl.boundaryCount;

  // Determine symmetry group of boundary indices for each template
  const syms = getTemplateSymmetries(tpl);
  for (const p of placements) {
    let best = p.join(',');
    for (const perm of syms) {
      const mapped = new Array(B);
      for (let i = 0; i < B; i++) mapped[i] = p[perm[i]];
      const s = mapped.join(',');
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
    // Full cyclic rotations
    return Array.from({ length: B }, (_, shift) =>
      id.map((i) => (i + shift) % B)
    );
  }
  if (tpl.family === 'H-TREE') {
    // 180° rotation swapping (0,1,2,3) -> (2,3,0,1)
    return [id, [2, 3, 0, 1]];
  }
  if (tpl.family === '3-CHORD-STAR') {
    // 3-fold rotational symmetry shifting by 2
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
    const flatFaces = optMap.get(vid) || [];
    for (const ff of flatFaces) {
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
  // Include family, sorted face signatures (side count, corner count, vertex types in cyclic order),
  // and vertex type histogram.
  const fKeys = g.faces.map((f) => {
    const tStr = f.corners.map((v) => g.vertices[v].type[0]).join('');
    // Smallest cyclic rotation of tStr
    let minRot = tStr;
    for (let i = 1; i < tStr.length; i++) {
      const r = tStr.slice(i) + tStr.slice(0, i);
      if (r < minRot) minRot = r;
    }
    return `${f.sideCount}:${f.targetCornerCount}:${minRot}`;
  }).sort().join('|');
  const flatInfo = g.vertices
    .filter((v) => v.type === 'FLAT')
    .map((v) => g.faces[v.flatFace]?.sideCount ?? -1)
    .sort()
    .join(',');
  return `${g.family}:${g.targetKind}:${g.subdivided ? 1 : 0}:${g.arcCorners.join('')}:${fKeys}:fl[${flatInfo}]`;
}

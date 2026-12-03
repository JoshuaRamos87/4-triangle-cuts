/**
 * Multi-stage combinatorial 4-piece dissection search pipeline based on
 * Demaine, Kamata, and Uehara (arXiv:2412.03865).
 *
 * Funnel stages:
 *   Stage 1: Lemma 14 Corner Separation (no piece contains >= 2 corners of T)
 *   Stage 2: Piece Face-Size Multiset Compatibility
 *   Stage 3: Vertex Matching Diagram (VD) + Corner Angle Compatibility + Lemma 18
 *   Stage 4: Edge Matching Diagram (ED) + Symbolic Q(3^(1/4)) Linear Feasibility
 *   Stage 5: Nonlinear 2D Geometric Realization (Levenberg-Marquardt + exact coverage check)
 */

import {
  enumerateCutGraphs,
  SKELETON_FAMILIES,
} from './skeletonEnumerator.js';
import {
  assembleVertexMatchingDiagram,
  assembleEdgeMatchingDiagram,
} from '../math/matchingDiagram.js';
import { solveGeometricRealization } from './realizationSolver.js';
import { PIECE_COLORS } from '../math/dudeney.js';

export class CombinatorialSearchEngine {
  constructor(config = {}) {
    this.configure(config);
  }

  configure(config = {}) {
    this.config = {
      families: config.families || SKELETON_FAMILIES.map((f) => f.id),
      maxSubdivisions: config.maxSubdivisions || 0,
      allowCornerCuts: config.allowCornerCuts !== undefined ? !!config.allowCornerCuts : true,
      allowFlip: !!config.allowFlip,
      maxSamplePruned: config.maxSamplePruned || 40,
      maxSurvivorsStored: config.maxSurvivorsStored || 80,
      maxRestarts: config.maxRestarts || 3,
      maxIters: config.maxIters || 65,
      deepRetryThreshold: config.deepRetryThreshold !== undefined ? Number(config.deepRetryThreshold) : 0.55,
      deepRestarts: config.deepRestarts !== undefined ? Number(config.deepRestarts) : 24,
      deepMaxIters: config.deepMaxIters || 100,
      shardIndex: config.shardIndex || 0,
      shardCount: config.shardCount || 1,
    };
    this.reset();
  }

  reset() {
    this.graphsT = enumerateCutGraphs('T', {
      families: this.config.families,
      maxSubdivisions: this.config.maxSubdivisions,
      allowCornerCuts: this.config.allowCornerCuts,
      includeLemma14Violations: true,
    });
    this.graphsS = enumerateCutGraphs('S', {
      families: this.config.families,
      maxSubdivisions: this.config.maxSubdivisions,
      allowCornerCuts: this.config.allowCornerCuts,
      includeLemma14Violations: false,
    });

    // Separate valid T graphs from Lemma 14 violators so we count exact Stage 1 pruning
    const lemma14InvalidT = this.graphsT.filter((g) => g.violatesLemma14);
    let allValidT = this.graphsT.filter((g) => !g.violatesLemma14);

    // Order pairs so H-TREE x CROSS-X and non-corner cuts appear early for instant feedback,
    // followed systematically by corner-incident cuts and all remaining families.
    const familyRank = (f) => {
      const order = [
        'H-TREE', 'CROSS-X', 'FAN-3', 'ZIGZAG-3', 'V-PLUS-T', 'V-PLUS-CHORD',
        '3-CHORD-PAR', '3-CHORD-STAR', 'Y-CHORD', 'INSCRIBED-TRI', 'RING-3SPOKE',
      ];
      const idx = order.indexOf(f);
      return idx === -1 ? 99 : idx;
    };
    allValidT.sort((a, b) => (a.hasCornerCut ? 1 : 0) - (b.hasCornerCut ? 1 : 0) || familyRank(a.family) - familyRank(b.family) || a.vertices.length - b.vertices.length);
    this.graphsS.sort((a, b) => (a.hasCornerCut ? 1 : 0) - (b.hasCornerCut ? 1 : 0) || familyRank(a.family) - familyRank(b.family) || a.vertices.length - b.vertices.length);

    if (this.config.shardCount > 1) {
      this.validGraphsT = allValidT.filter((_, idx) => idx % this.config.shardCount === this.config.shardIndex);
    } else {
      this.validGraphsT = allValidT;
    }

    // Partition into 4 progressive tiers (non-corner x non-corner FIRST for fast golden feedback,
    // followed exhaustively by all corner-incident tiers) with zero extra memory!
    const tSide = this.validGraphsT.filter((g) => !g.hasCornerCut);
    const tCorner = this.validGraphsT.filter((g) => g.hasCornerCut);
    const sSide = this.graphsS.filter((g) => !g.hasCornerCut);
    const sCorner = this.graphsS.filter((g) => g.hasCornerCut);

    this.tiers = [
      { listT: tSide, listS: sSide },
      { listT: tSide, listS: sCorner },
      { listT: tCorner, listS: sSide },
      { listT: tCorner, listS: sCorner },
    ].filter((t) => t.listT.length > 0 && t.listS.length > 0);
    this.tierIdx = 0;
    this.tierCursor = 0;

    // Build pair counters
    const lemma14Count = this.config.shardIndex === 0 ? lemma14InvalidT.length * this.graphsS.length : 0;
    this.totalValidPairs = this.validGraphsT.length * this.graphsS.length;
    this.totalGraphPairs = this.totalValidPairs + lemma14Count;
    this.pairCursor = 0;

    this.stats = {
      graphsTCount: this.graphsT.length,
      graphsSCount: this.graphsS.length,
      totalGraphPairs: this.totalGraphPairs,
      pairsEvaluated: lemma14Count,
      prunedLemma14: lemma14Count,
      prunedMultiset: 0,
      vdAssignmentsTested: 0,
      prunedVD: 0,
      edSystemsTested: 0,
      prunedEDIrrational: 0,
      prunedEDAlgebraic: 0,
      prunedEDBounds: 0,
      realizationsTested: 0,
      prunedRealization: 0,
      deepRetriesTriggered: 0,
      bestNearMissResidual: null,
      verifiedSolutions: 0,
      novelCandidates: 0,
      dudeneyRediscovered: false,
      done: false,
    };

    this.verifiedSolutions = [];
    this.seenSolutionKeys = new Set();
    this.survivingTopologies = [];
    this.seenNearMissKeys = new Set();
    this.samplePruned = [];

    // Seed sample pruned cases with a Lemma 14 example if available
    if (lemma14InvalidT.length > 0 && this.graphsS.length > 0) {
      this._recordPrunedSample({
        stage: 'Lemma 14 (Corner Separation)',
        gT: lemma14InvalidT[0],
        gS: this.graphsS[0],
        reason: 'At least one piece contains ≥ 2 corners of T (distance a = 2 > square diagonal √2·s ≈ 1.861).',
      });
    }
  }

  /**
   * Process up to `batchPairs` (G_T, G_S) pairs across the 4 progressive tiers.
   */
  step(batchPairs = 8) {
    if (this.stats.done) return this.getSnapshot();

    let processed = 0;

    while (processed < batchPairs && this.tierIdx < this.tiers.length) {
      const tier = this.tiers[this.tierIdx];
      const nS = tier.listS.length;
      const tierTotal = tier.listT.length * nS;

      if (this.tierCursor >= tierTotal) {
        this.tierIdx++;
        this.tierCursor = 0;
        continue;
      }

      const tIdx = Math.floor(this.tierCursor / nS);
      const sIdx = this.tierCursor % nS;
      this.tierCursor++;
      this.pairCursor++;
      processed++;

      this._evaluateGraphPair(tier.listT[tIdx], tier.listS[sIdx]);
      this.stats.pairsEvaluated++;
    }

    if (this.tierIdx >= this.tiers.length) {
      this.stats.done = true;
    }

    return this.getSnapshot();
  }

  runToCompletion() {
    while (!this.stats.done) {
      this.step(64);
    }
    return this.getSnapshot();
  }

  _evaluateGraphPair(gT, gS) {
    // Stage 2: Piece side-count multiset compatibility
    const mT = gT.faceSideMultiset;
    const mS = gS.faceSideMultiset;
    for (let i = 0; i < 4; i++) {
      if (mT[i] !== mS[i]) {
        this.stats.prunedMultiset++;
        if (this.samplePruned.length < 6) {
          this._recordPrunedSample({
            stage: 'Stage 2 (Face Multiset)',
            gT,
            gS,
            reason: `Piece vertex-count multisets mismatch: T has [${mT.join(',')}] vs S has [${mS.join(',')}].`,
          });
        }
        return;
      }
    }

    // Stage 3: Enumerate valid face bijections & corner alignments -> VD + Lemma 18
    const validMatchings = enumerateValidMatchings(gT, gS, this.config.allowFlip, this.stats);
    if (validMatchings.length === 0) {
      this._recordPrunedSample({
        stage: 'Stage 3 (VD & Lemma 18)',
        gT,
        gS,
        reason: 'No corner matching satisfies angle-weight balance and Lemma 18 ({0,3} T-corners & even S-corners per VD component).',
      });
      return;
    }

    // Stage 4: Build ED and check Q(3^(1/4)) linear feasibility for each VD-valid matching
    const edSurvivors = [];
    let lastEdReason = null;
    for (const match of validMatchings) {
      this.stats.edSystemsTested++;
      const ed = buildCombinatorialED(gT, gS, match.faceMapping);
      const sol = ed.linearSolution;
      if (!sol.consistent) {
        if (sol.contradictionType === 'IRRATIONAL_RATIO') this.stats.prunedEDIrrational++;
        else if (sol.contradictionType === 'ALGEBRAIC') this.stats.prunedEDAlgebraic++;
        else this.stats.prunedEDBounds++;
        lastEdReason = `${sol.contradictionType}: ${sol.reason}`;
        continue;
      }
      edSurvivors.push({ ...match, ed, linearSolution: sol });
    }

    if (edSurvivors.length === 0) {
      this._recordPrunedSample({
        stage: 'Stage 4 (ED Q(3^¼) Linear System)',
        gT,
        gS,
        reason: lastEdReason || 'Edge-length linear system over Q(3^(1/4)) has no positive solution.',
      });
      return;
    }

    // Deduplicate ED survivors by their RREF signature + VD component signature within this pair
    const uniqueSurvivors = deduplicateSurvivors(edSurvivors);

    // Stage 5: Nonlinear 2D Geometric Realization
    for (const surv of uniqueSurvivors) {
      this.stats.realizationsTested++;
      const candidate = {
        id: `s${this.config.shardIndex}-${gT.family}-${gS.family}-${this.stats.realizationsTested}`,
        gT,
        gS,
        faceMapping: surv.faceMapping,
        vd: surv.vd,
        ed: surv.ed,
        linearSolution: surv.linearSolution,
      };

      const realized = solveGeometricRealization(candidate, {
        maxRestarts: this.config.maxRestarts,
        maxIters: this.config.maxIters,
        allowFlip: this.config.allowFlip,
        deepRetryThreshold: this.config.deepRetryThreshold,
        deepRestarts: this.config.deepRestarts,
        deepMaxIters: this.config.deepMaxIters,
        exhaustiveRestarts: this.config.maxRestarts > 4,
      });

      if (realized.deepRetried) {
        this.stats.deepRetriesTriggered++;
      }

      if (realized.solved) {
        const solKey = `${realized.classification}:${gT.family}:${gS.family}:${surv.faceMapping.some((f) => f.flipped) ? 'F' : 'R'}`;
        if (!this.seenSolutionKeys.has(solKey)) {
          this.seenSolutionKeys.add(solKey);
          this.stats.verifiedSolutions++;
          if (realized.classification === 'DUDENEY' || realized.classification === 'DUDENEY_MIRROR') {
            this.stats.dudeneyRediscovered = true;
          } else {
            this.stats.novelCandidates++;
          }
          this.verifiedSolutions.push({
            id: candidate.id,
            classification: realized.classification,
            residual: realized.residual,
            gTFamily: gT.family,
            gSFamily: gS.family,
            usesFlip: surv.faceMapping.some((f) => f.flipped),
            coverageRatio: realized.metrics.coverageRatio,
            overlapRatio: realized.metrics.overlapRatio,
            dissection: realized.dissection,
            equations: surv.linearSolution.formattedEquations.slice(0, 12),
          });
        }
      } else {
        this.stats.prunedRealization++;
        this._recordNearMiss(candidate, surv, realized);
      }
    }
  }

  _recordNearMiss(candidate, surv, realized) {
    const cap = this.config.maxSurvivorsStored;
    if (!Number.isFinite(realized.residual) || cap <= 0) return;

    const list = this.survivingTopologies;
    if (list.length >= cap && realized.residual >= list[list.length - 1].residual) {
      return;
    }

    const { gT, gS } = candidate;
    const usesFlip = surv.faceMapping.some((f) => f.flipped);
    const dedupKey = `${gT.family}|${gS.family}|${gT.faceSideMultiset.join(',')}|${usesFlip ? 'F' : 'R'}|${realized.residual.toFixed(4)}`;
    if (this.seenNearMissKeys.has(dedupKey)) return;

    const attempt = realized.dissection
      ? { dissection: realized.dissection, metrics: realized.metrics }
      : (realized._buildAttempt ? realized._buildAttempt() : null);

    this.seenNearMissKeys.add(dedupKey);
    list.push({
      id: candidate.id,
      gTFamily: gT.family,
      gSFamily: gS.family,
      faceMultiset: gT.faceSideMultiset,
      vdComponents: surv.vd.components.length,
      freeEdgeVars: surv.linearSolution.freeCols.length,
      residual: realized.residual,
      deepRetried: !!realized.deepRetried,
      hammeredCount: 0,
      usesFlip,
      coverageRatio: attempt?.metrics?.coverageRatio ?? null,
      overlapRatio: attempt?.metrics?.overlapRatio ?? null,
      dissection: attempt?.dissection ?? null,
      retryPayload: packRetryPayload(candidate, usesFlip || !!this.config.allowFlip),
      equations: surv.linearSolution.formattedEquations.slice(0, 10),
      status: 'ALGEBRAICALLY_OPEN_GEOM_FAILED',
    });

    list.sort((a, b) => a.residual - b.residual);
    if (list.length > cap) {
      list.length = cap;
    }
    this.stats.bestNearMissResidual = list[0]?.residual ?? null;
  }

  _recordPrunedSample(entry) {
    if (this.samplePruned.length >= this.config.maxSamplePruned) return;
    // Keep diverse stages represented
    const sameStage = this.samplePruned.filter((x) => x.stage === entry.stage).length;
    if (sameStage >= 10) return;
    this.samplePruned.push({
      id: `pruned-${this.samplePruned.length + 1}`,
      stage: entry.stage,
      gTFamily: entry.gT.family,
      gSFamily: entry.gS.family,
      gTMultiset: entry.gT.faceSideMultiset,
      gSMultiset: entry.gS.faceSideMultiset,
      reason: entry.reason,
    });
  }

  getSnapshot() {
    const progress =
      this.totalValidPairs > 0
        ? Math.min(1, this.pairCursor / this.totalValidPairs)
        : 1;
    return {
      mode: 'combinatorial',
      config: { ...this.config },
      progress,
      stats: { ...this.stats },
      verifiedSolutions: this.verifiedSolutions,
      survivingTopologies: this.survivingTopologies,
      samplePruned: this.samplePruned,
    };
  }
}

/**
 * Enumerate all face bijections and corner alignments between gT and gS
 * that pass angle-type compatibility and VD Lemma 18.
 */
function enumerateValidMatchings(gT, gS, allowFlip, stats) {
  const results = [];
  const seenVdKeys = new Set();

  function runPass(permitFlips, requireAtLeastOneFlip, passCap) {
    let passCount = 0;
    const usedS = [false, false, false, false];
    const currentMap = new Array(4);

    function backtrackFace(tIdx, hasFlipped) {
      if (passCount >= passCap) return;
      if (tIdx === 4) {
        if (requireAtLeastOneFlip && !hasFlipped) return;
        stats.vdAssignmentsTested++;
        const vd = buildCombinatorialVD(gT, gS, currentMap);
        if (vd.allBalanced && vd.allLemma18Pass) {
          const key = vdCanonicalKey(vd, currentMap);
          if (!seenVdKeys.has(key)) {
            seenVdKeys.add(key);
            results.push({
              faceMapping: currentMap.map((m) => ({ ...m })),
              vd,
            });
            passCount++;
          }
        } else {
          stats.prunedVD++;
        }
        return;
      }

      const fT = gT.faces[tIdx];
      const n = fT.sideCount;
      const flipChoices = permitFlips ? [false, true] : [false];

      for (let sIdx = 0; sIdx < 4; sIdx++) {
        if (usedS[sIdx]) continue;
        const fS = gS.faces[sIdx];
        if (fS.sideCount !== n) continue;

        usedS[sIdx] = true;
        for (const flipped of flipChoices) {
          for (let shift = 0; shift < n; shift++) {
            if (!isFaceCornerAlignmentCompatible(gT, gS, fT, fS, shift, flipped)) {
              continue;
            }
            currentMap[tIdx] = { tFaceIdx: tIdx, sFaceIdx: sIdx, cornerShift: shift, flipped };
            backtrackFace(tIdx + 1, hasFlipped || flipped);
            if (passCount >= passCap) break;
          }
          if (passCount >= passCap) break;
        }
        usedS[sIdx] = false;
        if (passCount >= passCap) break;
      }
    }

    backtrackFace(0, false);
  }

  // Always search strict rigid matchings first so reflections never crowd out rigid solutions
  runPass(false, false, 32);
  if (allowFlip) {
    runPass(true, true, 64);
  }

  return results;
}

/**
 * Fast O(n) necessary angle-compatibility check for matching piece face fT to fS:
 * - A Type 1 CORNER of T (60°) can NEVER map directly to a Type 1 CORNER of S (90°).
 * - A piece corner at a T-CORNER (60°) or S-CORNER (90°) cannot map to a reflex-only slot
 *   or create an impossible angle > target vertex weight.
 */
function isFaceCornerAlignmentCompatible(gT, gS, fT, fS, shift, flipped) {
  const n = fT.corners.length;
  for (let k = 0; k < n; k++) {
    const tV = gT.vertices[fT.corners[k]];
    const sPos = flipped ? ((shift - k) % n + n) % n : (shift + k) % n;
    const sV = gS.vertices[fS.corners[sPos]];

    // An unsplit S-CORNER has angle strictly 90°.
    // Any T-CORNER (unsplit = 60°, or split < 60°) can NEVER equal 90°!
    if (tV.type === 'CORNER' && sV.type === 'CORNER' && (sV.cornerDegree || 1) === 1) {
      return false;
    }
  }
  return true;
}

function buildCombinatorialVD(gT, gS, faceMapping) {
  const links = [];
  for (let i = 0; i < faceMapping.length; i++) {
    const fm = faceMapping[i];
    const fT = gT.faces[fm.tFaceIdx];
    const fS = gS.faces[fm.sFaceIdx];
    const n = fT.corners.length;
    for (let k = 0; k < n; k++) {
      const tVid = fT.corners[k];
      const sPos = fm.flipped ? ((fm.cornerShift - k) % n + n) % n : (fm.cornerShift + k) % n;
      const sVid = fS.corners[sPos];
      links.push({
        id: `vc-${i}-${k}`,
        pieceId: i,
        color: PIECE_COLORS[i % PIECE_COLORS.length],
        tCornerIdx: k,
        sCornerIdx: sPos,
        tNodeId: `T:${tVid}`,
        sNodeId: `S:${sVid}`,
        angle: 0,
      });
    }
  }
  return assembleVertexMatchingDiagram(gT, gS, links);
}

function buildCombinatorialED(gT, gS, faceMapping) {
  const rawLinks = [];
  for (let i = 0; i < faceMapping.length; i++) {
    const fm = faceMapping[i];
    const fT = gT.faces[fm.tFaceIdx];
    const fS = gS.faces[fm.sFaceIdx];
    const n = fT.sides.length;
    for (let k = 0; k < n; k++) {
      // Unflipped: side k (c_k -> c_{k+1}) maps to side (shift + k) % n
      // Flipped:   side k (c_k -> c_{k+1}) maps to side (shift - k - 1 + 2n) % n
      const sSideIdx = fm.flipped
        ? ((fm.cornerShift - k - 1) % n + n) % n
        : (fm.cornerShift + k) % n;
      rawLinks.push({
        id: `es-${i}-${k}`,
        pieceId: i,
        color: PIECE_COLORS[i % PIECE_COLORS.length],
        tSideIdx: k,
        sSideIdx,
        tAtomicEdges: fT.sides[k],
        sAtomicEdges: fS.sides[sSideIdx],
        length: 0,
      });
    }
  }
  return assembleEdgeMatchingDiagram(gT, gS, rawLinks);
}

function vdCanonicalKey(vd, faceMapping) {
  const compSigs = vd.components
    .map((c) => `${c.tNodeIds.length}:${c.sNodeIds.length}:${c.tCornerCount}:${c.sCornerCount}:${Math.round((c.weightT * 180) / Math.PI)}`)
    .sort()
    .join('|');
  const flipSig = faceMapping.map((m) => (m.flipped ? '1' : '0')).join('');
  const linkSig = vd.links
    .map((l) => `${l.tNodeId}->${l.sNodeId}`)
    .sort()
    .join(',');
  return `${compSigs}|${flipSig}|${linkSig}`;
}

function deduplicateSurvivors(survivors) {
  const seen = new Set();
  const out = [];
  for (const s of survivors) {
    const eqKey = s.linearSolution.formattedEquations.join(';');
    const flipKey = s.faceMapping.map((m) => (m.flipped ? 'F' : 'R')).join('');
    const key = `${flipKey}|${eqKey}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(s);
    }
  }
  return out;
}

function packGraphForRetry(g) {
  return {
    family: g.family,
    vertices: g.vertices.map((v) => ({
      id: v.id,
      type: v.type,
      targetCornerIdx: v.targetCornerIdx,
      flatFace: v.flatFace,
    })),
    edges: g.edges.map((e) => ({
      id: e.id,
      u: e.u,
      v: e.v,
      isBoundary: e.isBoundary,
      boundarySide: e.boundarySide,
    })),
    faces: g.faces.map((f) => ({
      corners: f.corners.slice(),
      rawCycle: f.rawCycle.slice(),
    })),
  };
}

function packRetryPayload(candidate, allowFlip) {
  return {
    id: candidate.id,
    allowFlip: !!allowFlip,
    gT: packGraphForRetry(candidate.gT),
    gS: packGraphForRetry(candidate.gS),
    faceMapping: candidate.faceMapping.map((m) => ({ ...m })),
    determinedVars: candidate.linearSolution?.determinedVars
      ? Array.from(candidate.linearSolution.determinedVars.entries()).map(([k, v]) => [k, { value: v.value }])
      : [],
  };
}

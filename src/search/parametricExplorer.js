/**
 * Continuous Parametric 3-Cut Family Explorer.
 *
 * Samples concrete 3-cut geometric configurations inside the equilateral triangle T:
 *   1. Dudeney Neighborhood Perturbation (demonstrates Greg Egan's rigidity observation:
 *      perturbing D, E, F, or cut angles immediately breaks square coverage!)
 *   2. Chord + 2 Opposite-Side T-Branches (generalized H-tree)
 *   3. 3-Chord Families & Y+Chord Families
 *
 * Uses exact polygon subdivision + fast heuristic/greedy square packing + local pose refinement
 * (respecting `allowFlip`) to score each sampled 4-piece set.
 */

import {
  SQRT3,
  SQ_SIDE,
  TRI_SIDE,
  createEquilateralTriangle,
  createEqualAreaSquare,
  add,
  sub,
  scale,
  lerpPoint,
  projectPointToSegment,
  rigidTransformFromEdgePair,
  transformPolygon,
  polygonArea,
  ensureCCW,
  dist,
} from '../math/geometry.js';
import {
  subdividePolygonWithSegments,
  evaluateSquarePlacement,
  optimizePiecePlacements,
} from '../math/polygonOps.js';
import { createDudeneyDissection, PIECE_COLORS, PIECE_NAMES } from '../math/dudeney.js';

export class ParametricSearchEngine {
  constructor(config = {}) {
    this.configure(config);
  }

  configure(config = {}) {
    this.config = {
      allowFlip: !!config.allowFlip,
      maxSamples: config.maxSamples || 240,
      family: config.parametricFamily || 'ALL',
    };
    this.reset();
  }

  reset() {
    this.tri = createEquilateralTriangle(TRI_SIDE);
    this.sq = createEqualAreaSquare(TRI_SIDE);
    this.dudeneyRef = createDudeneyDissection({ mirrored: false });
    this.rngState = 202604;
    this.sampleIdx = 0;

    this.stats = {
      samplesTested: 0,
      validFourPieceCuts: 0,
      bestCoverage: 0,
      bestOverlap: 1,
      highFitCandidates: 0,
      done: false,
    };

    this.topCandidates = [];
    this.rigidityCurve = []; // { delta, coverage } around Dudeney!
  }

  _rand() {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  step(batchSize = 8) {
    if (this.stats.done) return this.getSnapshot();

    for (let b = 0; b < batchSize && this.sampleIdx < this.config.maxSamples; b++) {
      const idx = this.sampleIdx++;
      this.stats.samplesTested++;

      let sample;
      if (idx < 25) {
        // First 25 samples systematically sweep a perturbation around Dudeney's cut
        // to produce a live rigidity profile (delta in [-0.18, +0.18])
        const delta = ((idx - 12) / 12) * 0.18;
        sample = this._sampleDudeneyPerturbation(delta);
        if (sample) {
          this.rigidityCurve.push({
            delta: Number(delta.toFixed(4)),
            coverage: sample.metrics.coverageRatio,
            overlap: sample.metrics.overlapRatio,
          });
        }
      } else {
        const famRoll = idx % 3;
        if (famRoll === 0) sample = this._sampleGeneralizedHTree();
        else if (famRoll === 1) sample = this._sampleThreeChords();
        else sample = this._sampleYPlusChord();
      }

      if (sample) {
        this.stats.validFourPieceCuts++;
        if (sample.metrics.coverageRatio > this.stats.bestCoverage) {
          this.stats.bestCoverage = sample.metrics.coverageRatio;
          this.stats.bestOverlap = sample.metrics.overlapRatio;
        }
        if (sample.metrics.coverageRatio > 0.92 && sample.metrics.overlapRatio < 0.05) {
          this.stats.highFitCandidates++;
        }
        this._recordCandidate(sample);
      }
    }

    if (this.sampleIdx >= this.config.maxSamples) {
      this.stats.done = true;
    }

    return this.getSnapshot();
  }

  _sampleDudeneyPerturbation(delta) {
    const A = this.tri[0], B = this.tri[1], C = this.tri[2];
    const tD = Math.max(0.2, Math.min(0.8, 0.5 + delta * 0.6));
    const tE = Math.max(0.2, Math.min(0.8, 0.5 - delta * 0.4));
    const D = lerpPoint(A, C, tD);
    const E = lerpPoint(B, C, tE);

    const baseXF = 0.5 + Math.sqrt(SQRT3 - 0.75);
    const xF = Math.max(0.9, Math.min(1.85, baseXF + delta * 0.8));
    const xJ = Math.max(0.15, Math.min(xF - 0.35, xF - 1.0 + delta * 0.2));
    const F = { x: xF, y: 0 };
    const J = { x: xJ, y: 0 };

    const G = projectPointToSegment(E, D, F).point;
    const H = projectPointToSegment(J, D, F).point;

    const cuts = [
      { a: D, b: F },
      { a: E, b: G },
      { a: J, b: H },
    ];
    return this._evaluateCuts('Dudeney Perturbation', cuts, Math.abs(delta) < 1e-6);
  }

  _sampleGeneralizedHTree() {
    const A = this.tri[0], B = this.tri[1], C = this.tri[2];
    const D = lerpPoint(A, C, 0.25 + this._rand() * 0.5);
    const F = lerpPoint(A, B, 0.45 + this._rand() * 0.45);
    const J = lerpPoint(A, F, 0.25 + this._rand() * 0.55);
    const E = lerpPoint(B, C, 0.25 + this._rand() * 0.5);
    const G = lerpPoint(D, F, 0.45 + this._rand() * 0.4);
    const H = lerpPoint(D, F, 0.15 + this._rand() * 0.4);
    const cuts = [
      { a: D, b: F },
      { a: E, b: G },
      { a: J, b: H },
    ];
    return this._evaluateCuts('Generalized H-Tree', cuts, false);
  }

  _sampleThreeChords() {
    const A = this.tri[0], B = this.tri[1], C = this.tri[2];
    const p1 = lerpPoint(A, C, 0.2 + this._rand() * 0.2);
    const q1 = lerpPoint(A, B, 0.2 + this._rand() * 0.25);
    const p2 = lerpPoint(A, C, 0.45 + this._rand() * 0.2);
    const q2 = lerpPoint(B, C, 0.45 + this._rand() * 0.2);
    const p3 = lerpPoint(B, C, 0.2 + this._rand() * 0.2);
    const q3 = lerpPoint(A, B, 0.6 + this._rand() * 0.25);
    return this._evaluateCuts('3-Chord Star', [
      { a: p1, b: q1 },
      { a: p2, b: q2 },
      { a: p3, b: q3 },
    ], false);
  }

  _sampleYPlusChord() {
    const A = this.tri[0], B = this.tri[1], C = this.tri[2];
    const hub = { x: 0.7 + this._rand() * 0.6, y: 0.35 + this._rand() * 0.5 };
    const b0 = lerpPoint(A, B, 0.25 + this._rand() * 0.5);
    const b1 = lerpPoint(B, C, 0.35 + this._rand() * 0.45);
    const b2 = lerpPoint(A, C, 0.35 + this._rand() * 0.45);
    const c1 = lerpPoint(A, B, 0.1 + this._rand() * 0.12);
    const c2 = lerpPoint(A, C, 0.1 + this._rand() * 0.18);
    return this._evaluateCuts('Y-Junction + Chord', [
      { a: hub, b: b0 },
      { a: hub, b: b1 },
      { a: hub, b: b2 },
      { a: c1, b: c2 },
    ], false);
  }

  _evaluateCuts(familyLabel, cuts, isExactDudeneySeed) {
    const { faces } = subdividePolygonWithSegments(this.tri, cuts);
    if (faces.length !== 4) return null;

    // Filter out tiny sliver faces
    if (faces.some((f) => polygonArea(f) < 0.05)) return null;

    let transforms;
    let metrics;

    if (isExactDudeneySeed) {
      // Align with exact Dudeney reference transforms (plain cloneable object, no functions)
      const ref = this.dudeneyRef;
      const pieces = ref.pieces;
      metrics = evaluateSquarePlacement(pieces.map((p) => p.squarePoly), this.sq);
      return {
        id: `param-${this.sampleIdx}`,
        family: `${familyLabel} (δ = 0, Dudeney)`,
        metrics,
        dissection: {
          id: `param-dudeney-${this.sampleIdx}`,
          name: 'Parametric δ=0 (Exact Dudeney)',
          mirrored: false,
          triangle: ref.triangle,
          square: ref.square,
          pieces: ref.pieces,
          cuts: ref.cuts,
          hinges: ref.hinges,
          keyPoints: ref.keyPoints,
          isHinged: false,
        },
      };
    }

    // Fast heuristic placement: snap largest edges of the 4 pieces onto the 4 sides of S
    // then run brief coordinate-descent optimization.
    const initialTfs = buildHeuristicSquarePlacement(faces, this.sq, this.config.allowFlip, () => this._rand());
    const opt = optimizePiecePlacements(faces, initialTfs, this.sq, {
      iterations: 28,
      allowFlip: this.config.allowFlip,
    });
    transforms = opt.transforms;
    metrics = opt.metrics;

    const pieces = faces.map((poly, idx) => ({
      id: idx,
      name: PIECE_NAMES[idx] || `Piece ${idx + 1}`,
      color: PIECE_COLORS[idx % PIECE_COLORS.length],
      trianglePoly: ensureCCW(poly),
      squarePoly: ensureCCW(transformPolygon(poly, transforms[idx])),
      transform: transforms[idx],
    }));

    return {
      id: `param-${this.sampleIdx}`,
      family: familyLabel,
      metrics,
      dissection: {
        id: `param-${this.sampleIdx}`,
        name: `${familyLabel} (${(metrics.coverageRatio * 100).toFixed(1)}% fit)`,
        triangle: this.tri,
        square: this.sq,
        pieces,
        cuts,
        isHinged: false,
      },
    };
  }

  _recordCandidate(sample) {
    this.topCandidates.push(sample);
    this.topCandidates.sort((a, b) => b.metrics.coverageRatio - a.metrics.coverageRatio);
    if (this.topCandidates.length > 16) {
      this.topCandidates.length = 16;
    }
  }

  getSnapshot() {
    return {
      mode: 'parametric',
      config: { ...this.config },
      progress: Math.min(1, this.sampleIdx / this.config.maxSamples),
      stats: { ...this.stats },
      rigidityCurve: this.rigidityCurve.slice().sort((a, b) => a.delta - b.delta),
      topCandidates: this.topCandidates.map((c) => ({
        id: c.id,
        family: c.family,
        coverageRatio: c.metrics.coverageRatio,
        overlapRatio: c.metrics.overlapRatio,
        dissection: c.dissection,
      })),
    };
  }
}

function buildHeuristicSquarePlacement(faces, sq, allowFlip, rand) {
  // Align each piece's longest edge with one of the 4 sides of S
  const sideStarts = [sq[0], sq[1], sq[2], sq[3]];
  const sideEnds = [sq[1], sq[2], sq[3], sq[0]];

  return faces.map((poly, i) => {
    let bestEdge = 0;
    let bestLen = -1;
    for (let k = 0; k < poly.length; k++) {
      const l = dist(poly[k], poly[(k + 1) % poly.length]);
      if (l > bestLen) {
        bestLen = l;
        bestEdge = k;
      }
    }
    const a = poly[bestEdge];
    const b = poly[(bestEdge + 1) % poly.length];
    const sa = sideStarts[i % 4];
    const sb = sideEnds[i % 4];
    const flipped = allowFlip && rand() < 0.35;
    const anchor = lerpPoint(sa, sb, 0.15);
    const dir = sub(sb, sa);
    const scaleL = bestLen / SQ_SIDE;
    const targetB = add(anchor, scale(dir, scaleL));
    return rigidTransformFromEdgePair(a, b, anchor, targetB, flipped);
  });
}

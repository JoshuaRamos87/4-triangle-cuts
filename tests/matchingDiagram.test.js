import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createDudeneyDissection } from '../src/math/dudeney.js';
import { buildMatchingDiagramsFromDissection } from '../src/math/matchingDiagram.js';
import { solveLinearSystemQ3Fourth } from '../src/math/linearSolver.js';

describe('Cut Graphs, Matching Diagrams & Q(3^(1/4)) Linear Solver', () => {
  it('extracts exact Demaine-Kamata-Uehara vertex types and Lemma 18 compliance for Dudeney', () => {
    const d = createDudeneyDissection({ mirrored: false });
    const { gT, gS, vd, ed } = buildMatchingDiagramsFromDissection(d);

    // G_T: 3 Corner, 4 Side, 2 Flat (H and G), 0 Paired/Convex/Reflex
    assert.deepEqual(gT.typeCounts, {
      CORNER: 3,
      SIDE: 4,
      PAIRED: 0,
      CONVEX: 0,
      REFLEX: 0,
      FLAT: 2,
    });

    // G_S: 4 Corner, 4 Side, 1 Flat (C where 3x60° meet straight side JF)
    assert.deepEqual(gS.typeCounts, {
      CORNER: 4,
      SIDE: 4,
      PAIRED: 0,
      CONVEX: 0,
      REFLEX: 0,
      FLAT: 1,
    });

    // VD must satisfy angle conservation and Lemma 18 on every connected component
    assert.equal(vd.allBalanced, true);
    assert.equal(vd.allLemma18Pass, true);

    // Check that one component holds all 3 T-corners and 0 S-corners
    const triCornerComp = vd.components.find((c) => c.tCornerCount === 3);
    assert.ok(triCornerComp, 'Expected VD component containing all 3 corners of T');
    assert.equal(triCornerComp.sCornerCount, 0);

    // ED linear system over Q(3^(1/4)) must be consistent and deduce exact Dudeney lengths
    assert.equal(ed.linearSolution.consistent, true);
  });

  it('detects symbolic irrationality contradictions in Q(3^(1/4))', () => {
    // x0 = 2 and x0 = s  =>  0 = 2 - s  =>  s = 2 (impossible since 3^(1/4) is irrational!)
    const eqs = [
      { coeffs: [1], rhsConst: 2, rhsS: 0 },
      { coeffs: [1], rhsConst: 0, rhsS: 1 },
    ];
    const res = solveLinearSystemQ3Fourth(eqs, 1);
    assert.equal(res.consistent, false);
    assert.equal(res.contradictionType, 'IRRATIONAL_RATIO');
  });

  it('detects non-positive forced lengths', () => {
    // x0 + x1 = 2, x0 = 2  =>  x1 = 0 <= 0
    const eqs = [
      { coeffs: [1, 1], rhsConst: 2, rhsS: 0 },
      { coeffs: [1, 0], rhsConst: 2, rhsS: 0 },
    ];
    const res = solveLinearSystemQ3Fourth(eqs, 2);
    assert.equal(res.consistent, false);
    assert.equal(res.contradictionType, 'NON_POSITIVE');
  });
});

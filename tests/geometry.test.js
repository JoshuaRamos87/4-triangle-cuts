import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  SQRT3,
  SQ_SIDE,
  TRI_SIDE,
  dist,
  polygonArea,
  createEquilateralTriangle,
  createEqualAreaSquare,
} from '../src/math/geometry.js';
import {
  subdividePolygonWithSegments,
  evaluateSquarePlacement,
  polygonIntersectionArea,
} from '../src/math/polygonOps.js';
import { createDudeneyDissection } from '../src/math/dudeney.js';

describe('Core Geometry & Dudeney Exact Reference', () => {
  it('constructs equal-area triangle and square with exact areas', () => {
    const tri = createEquilateralTriangle(TRI_SIDE);
    const sq = createEqualAreaSquare(TRI_SIDE);
    assert.ok(Math.abs(polygonArea(tri) - SQRT3) < 1e-12);
    assert.ok(Math.abs(polygonArea(sq) - SQRT3) < 1e-12);
    assert.ok(Math.abs(SQ_SIDE * SQ_SIDE - SQRT3) < 1e-12);
  });

  it('verifies Dudeney 1902 dissection covers 100% of S with zero overlap and no flipping', () => {
    for (const mirrored of [false, true]) {
      const d = createDudeneyDissection({ mirrored });
      assert.equal(d.pieces.length, 4);

      const triSum = d.pieces.reduce((acc, p) => acc + polygonArea(p.trianglePoly), 0);
      assert.ok(Math.abs(triSum - SQRT3) < 1e-10, `Triangle piece areas sum to ${triSum}`);

      for (const p of d.pieces) {
        assert.equal(p.transform.flipped, false, 'Classic Dudeney must not flip pieces');
      }

      const metrics = evaluateSquarePlacement(
        d.pieces.map((p) => p.squarePoly),
        d.square
      );
      assert.ok(metrics.coverageRatio > 0.999999, `Coverage too low: ${metrics.coverageRatio}`);
      assert.ok(metrics.overlapRatio < 1e-9, `Unexpected overlap: ${metrics.overlapRatio}`);
      assert.ok(metrics.overflowArea < 1e-9, `Unexpected overflow: ${metrics.overflowArea}`);
    }
  });

  it('verifies getHingedFrame(t) aligns seamlessly to canonical end square with continuous motion and attached hinges', () => {
    const minVertexDistToPoly = (pt, poly) =>
      Math.min(...poly.map((q) => dist(pt, q)));

    for (const mirrored of [false, true]) {
      const d = createDudeneyDissection({ mirrored });
      const endFrame = d.getHingedFrame(1);

      // Exact canonical bounds [0, SQ_SIDE] x [0, SQ_SIDE] at t = 1
      assert.ok(Math.abs(endFrame.bounds.minX) < 1e-10);
      assert.ok(Math.abs(endFrame.bounds.minY) < 1e-10);
      assert.ok(Math.abs(endFrame.bounds.maxX - SQ_SIDE) < 1e-10);
      assert.ok(Math.abs(endFrame.bounds.maxY - SQ_SIDE) < 1e-10);

      // Every vertex of endFrame.pieces[i].poly must match d.pieces[i].squarePoly within 1e-10
      for (let i = 0; i < 4; i++) {
        for (const pt of endFrame.pieces[i].poly) {
          const dMin = minVertexDistToPoly(pt, d.pieces[i].squarePoly);
          assert.ok(dMin < 1e-10, `Mirrored=${mirrored} piece ${i} mismatch at t=1: ${dMin}`);
        }
      }

      // Smooth continuity from t = 0.995 to t = 1.0 (no abrupt rotational snap)
      const nearEnd = d.getHingedFrame(0.995);
      let maxDisp = 0;
      for (let i = 0; i < 4; i++) {
        const polyA = nearEnd.pieces[i].poly;
        const polyB = endFrame.pieces[i].poly;
        for (let k = 0; k < polyA.length; k++) {
          maxDisp = Math.max(maxDisp, dist(polyA[k], polyB[k]));
        }
      }
      assert.ok(maxDisp < 0.03, `Expected smooth t=0.995->1.0 motion (<0.03), got ${maxDisp}`);

      // Hinges stay pinned to their shared piece vertices throughout [0, 1]
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const fr = d.getHingedFrame(t);
        // D shared by P0 and P3
        assert.ok(minVertexDistToPoly(fr.hinges.D, fr.pieces[0].poly) < 1e-10);
        assert.ok(minVertexDistToPoly(fr.hinges.D, fr.pieces[3].poly) < 1e-10);
        // E shared by P2 and P3
        assert.ok(minVertexDistToPoly(fr.hinges.E, fr.pieces[2].poly) < 1e-10);
        assert.ok(minVertexDistToPoly(fr.hinges.E, fr.pieces[3].poly) < 1e-10);
        // F shared by P1 and P2
        assert.ok(minVertexDistToPoly(fr.hinges.F, fr.pieces[1].poly) < 1e-10);
        assert.ok(minVertexDistToPoly(fr.hinges.F, fr.pieces[2].poly) < 1e-10);
      }
    }
  });

  it('subdivides the triangle with Dudeney cuts into 4 exact faces', () => {
    const d = createDudeneyDissection({ mirrored: false });
    const { faces } = subdividePolygonWithSegments(d.triangle, d.cuts);
    assert.equal(faces.length, 4);
    const total = faces.reduce((acc, f) => acc + polygonArea(f), 0);
    assert.ok(Math.abs(total - SQRT3) < 1e-7);

    // Side counts must be [3, 4, 4, 4]
    const counts = faces.map((f) => f.length).sort((a, b) => a - b);
    assert.deepEqual(counts, [3, 4, 4, 4]);
  });

  it('computes exact intersection area for non-convex L-shaped polygon', () => {
    const lShape = [
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 1 },
      { x: 1, y: 1 },
      { x: 1, y: 2 },
      { x: 0, y: 2 },
    ];
    const unitSq = [
      { x: 0.5, y: 0.5 },
      { x: 1.5, y: 0.5 },
      { x: 1.5, y: 1.5 },
      { x: 0.5, y: 1.5 },
    ];
    // Overlap is unitSq minus top-right 0.5x0.5 corner = 0.75
    const inter = polygonIntersectionArea(lShape, unitSq);
    assert.ok(Math.abs(inter - 0.75) < 1e-9, `Expected 0.75, got ${inter}`);
  });
});

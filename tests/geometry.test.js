import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  SQRT3,
  SQ_SIDE,
  TRI_SIDE,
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

/**
 * Exact closed-form model of Henry Ernest Dudeney's 1902 Haberdasher's Puzzle
 * (4-piece hinged dissection of an equilateral triangle into a square).
 *
 * Geometry for equilateral triangle T of side a = 2 (area = sqrt(3)),
 * equal-area square S of side s = 3^(1/4):
 * - A = (0, 0), B = (2, 0), C = (1, sqrt(3))
 * - Midpoints D = (0.5, sqrt(3)/2) on AC, E = (1.5, sqrt(3)/2) on BC
 * - F on AB such that |DF| = s: x_F = 0.5 + sqrt(sqrt(3) - 0.75)
 * - J on AB such that |JF| = 1: x_J = x_F - 1
 * - H = foot of perpendicular from J onto DF
 * - G = foot of perpendicular from E onto DF
 *
 * All 4 pieces transform by pure 180° rotations around hinges D, E, F
 * (followed by a single global rigid alignment into [0, s] x [0, s]).
 */

import {
  SQRT3,
  SQ_SIDE,
  TRI_SIDE,
  add,
  sub,
  scale,
  dot,
  rotatePoint,
  ensureCCW,
  rigidTransformFromEdgePair,
  transformPolygon,
  createEquilateralTriangle,
  createEqualAreaSquare,
} from './geometry.js';

export const PIECE_COLORS = [
  '#D95D39', // Terracotta
  '#2B5B84', // Prussian Blue
  '#D49A2A', // Ochre Gold
  '#2E7D6B', // Sage Teal
];

export const PIECE_NAMES = [
  'Piece A (Left Corner)',
  'Piece B (Right Triangle)',
  'Piece C (Right Corner)',
  'Piece D (Top Corner)',
];

/**
 * Compute exact Dudeney dissection geometry (and optional horizontal mirror).
 */
export function createDudeneyDissection({ mirrored = false } = {}) {
  const s = SQ_SIDE;
  const A = { x: 0, y: 0 };
  const B = { x: TRI_SIDE, y: 0 };
  const C = { x: 1, y: SQRT3 };

  const D = { x: 0.5, y: SQRT3 / 2 };
  const E = { x: 1.5, y: SQRT3 / 2 };

  const dxDF = Math.sqrt(SQRT3 - 0.75);
  const F = { x: 0.5 + dxDF, y: 0 };
  const J = { x: F.x - 1, y: 0 };

  // Unit direction along DF
  const uDF = scale(sub(F, D), 1 / s);
  const tG = dot(sub(E, D), uDF); // ≈ 0.752986
  const tH = dot(sub(J, D), uDF); // ≈ 0.563088, note tG + tH === s exactly!

  const G = add(D, scale(uDF, tG));
  const H = add(D, scale(uDF, tH));

  // Raw pieces in T (CCW)
  // P0 (A-J-H-D): contains corner A (60°), 90° at H
  // P1 (J-F-H): right triangle, 90° at H (edge HF passes through flat vertex G)
  // P2 (F-B-E-G): contains corner B (60°), 90° at G
  // P3 (D-G-E-C): contains corner C (60°), 90° at G (edge DG passes through flat vertex H)
  let rawPieces = [
    [A, J, H, D],
    [J, F, H],
    [F, B, E, G],
    [D, G, E, C],
  ];

  let cuts = [
    { a: D, b: F, label: 'DF' },
    { a: E, b: G, label: 'EG' },
    { a: J, b: H, label: 'JH' },
  ];

  let hinges = { D, E, F };
  let keyPoints = { A, B, C, D, E, F, G, H, J };

  if (mirrored) {
    const mirrorPt = (p) => ({ x: TRI_SIDE - p.x, y: p.y });
    rawPieces = rawPieces.map((poly) => ensureCCW(poly.map(mirrorPt)));
    cuts = cuts.map((c) => ({ a: mirrorPt(c.a), b: mirrorPt(c.b), label: c.label }));
    hinges = { D: mirrorPt(D), E: mirrorPt(E), F: mirrorPt(F) };
    keyPoints = Object.fromEntries(
      Object.entries(keyPoints).map(([k, v]) => [k, mirrorPt(v)])
    );
  } else {
    rawPieces = rawPieces.map(ensureCCW);
  }

  const triangle = createEquilateralTriangle(TRI_SIDE);
  const square = createEqualAreaSquare(TRI_SIDE);

  // Compute exact square placement for each piece by evaluating hinged morph at t = 1
  // and aligning the resulting square cleanly onto [0, s] x [0, s].
  const hingedEnd = computeRawHingedPolygons(rawPieces, hinges, 1, mirrored);

  // Determine global alignment from hinged square to canonical [0, s] x [0, s]:
  // In the hinged square (anchored on P3 = D-G-E-C):
  // - For non-mirrored: corner G is a 90° square corner, edge G->D->H' runs along -uDF,
  //   and edge G->E->G' runs along unit(E - G).
  // Let's map corner G -> (0, 0) and direction along (G -> D) -> +X axis (or +Y for CCW).
  const pG = keyPoints.G;
  const pD = keyPoints.D;
  const pE = keyPoints.E;
  const dirGD = sub(pD, pG);
  const dirGE = sub(pE, pG);
  // Check orientation: cross(dirGD, dirGE) > 0 means dirGD is +X and dirGE is +Y
  const gdIsX = dirGD.x * dirGE.y - dirGD.y * dirGE.x > 0;
  const axisPt = gdIsX ? pD : pE;
  const axisLen = Math.hypot(axisPt.x - pG.x, axisPt.y - pG.y);
  const targetAxisPt = { x: axisLen, y: 0 };
  const globalAlign = rigidTransformFromEdgePair(pG, axisPt, { x: 0, y: 0 }, targetAxisPt, false);

  const squarePolygons = hingedEnd.map((poly) => ensureCCW(transformPolygon(poly, globalAlign)));

  // Exact rigid transform from each triangle piece to its square polygon
  const transforms = rawPieces.map((triPoly, idx) => {
    const sqPoly = squarePolygons[idx];
    // Find matching edge pair (same index since rigid transforms preserve vertex order)
    // Note: ensureCCW doesn't reverse since rigid rotation without flip preserves CCW!
    const rotated = transformPolygon(hingedEnd[idx], globalAlign);
    return rigidTransformFromEdgePair(triPoly[0], triPoly[1], rotated[0], rotated[1], false);
  });

  const pieces = rawPieces.map((triPoly, idx) => ({
    id: idx,
    name: PIECE_NAMES[idx],
    color: PIECE_COLORS[idx],
    trianglePoly: triPoly,
    squarePoly: squarePolygons[idx],
    transform: transforms[idx],
  }));

  const targetAngle = Math.atan2(Math.sin(globalAlign.angle), Math.cos(globalAlign.angle));

  return {
    id: mirrored ? 'dudeney-mirror' : 'dudeney-classic',
    name: mirrored ? "Dudeney's Dissection (Mirror)" : "Dudeney's 1902 Dissection",
    mirrored,
    triangle,
    square,
    pieces,
    cuts,
    hinges,
    keyPoints,
    globalAlign,
    isHinged: true,
    getHingedFrame: (t) => {
      const clamped = Math.max(0, Math.min(1, t));
      const rawFrame = computeRawHingedPolygons(rawPieces, hinges, clamped, mirrored);
      const sgn = mirrored ? -1 : 1;
      const rawHinges = {
        D: { x: hinges.D.x, y: hinges.D.y },
        E: { x: hinges.E.x, y: hinges.E.y },
        F: rotatePoint(hinges.F, sgn * Math.PI * clamped, hinges.E),
      };

      const ang = targetAngle * clamped;
      const origin = { x: 0, y: 0 };
      const rotPolys = rawFrame.map((poly) => poly.map((p) => rotatePoint(p, ang, origin)));
      const rotHinges = {
        D: rotatePoint(rawHinges.D, ang, origin),
        E: rotatePoint(rawHinges.E, ang, origin),
        F: rotatePoint(rawHinges.F, ang, origin),
      };

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const poly of rotPolys) {
        for (const p of poly) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
      }

      const boxCx = (minX + maxX) / 2;
      const boxCy = (minY + maxY) / 2;
      const dx = s / 2 - boxCx;
      const dy = s / 2 - boxCy;

      const alignedPolys = rotPolys.map((poly) =>
        poly.map((p) => ({ x: p.x + dx, y: p.y + dy }))
      );
      const alignedHinges = {
        D: { x: rotHinges.D.x + dx, y: rotHinges.D.y + dy },
        E: { x: rotHinges.E.x + dx, y: rotHinges.E.y + dy },
        F: { x: rotHinges.F.x + dx, y: rotHinges.F.y + dy },
      };

      return {
        pieces: alignedPolys.map((poly, idx) => ({
          id: idx,
          color: PIECE_COLORS[idx],
          name: PIECE_NAMES[idx],
          poly,
        })),
        hinges: alignedHinges,
        bounds: {
          minX: minX + dx,
          maxX: maxX + dx,
          minY: minY + dy,
          maxY: maxY + dy,
          cx: s / 2,
          cy: s / 2,
          spanX: maxX - minX,
          spanY: maxY - minY,
        },
      };
    },
  };
}

/**
 * Hinged chain anchored on Piece 3 (top quadrilateral D-G-E-C):
 * - Piece 0 rotates around hinge D by ±pi * t
 * - Piece 2 rotates around hinge E by ∓pi * t
 * - Piece 1 is hinged to Piece 2 at F, rotating with Piece 2 around E AND
 *   additionally rotating around the moving hinge F' by ±pi * t.
 */
function computeRawHingedPolygons(rawPieces, hinges, t, mirrored) {
  const sgn = mirrored ? -1 : 1;
  const angD = -sgn * Math.PI * t;
  const angE = sgn * Math.PI * t;
  const angF = sgn * Math.PI * t;

  const p0 = rawPieces[0].map((p) => rotatePoint(p, angD, hinges.D));
  const p2 = rawPieces[2].map((p) => rotatePoint(p, angE, hinges.E));

  // Hinge F rides along with Piece 2 as Piece 2 rotates around E
  const movingF = rotatePoint(hinges.F, angE, hinges.E);
  const p1 = rawPieces[1].map((p) => {
    const step1 = rotatePoint(p, angE, hinges.E);
    return rotatePoint(step1, angF, movingF);
  });

  const p3 = rawPieces[3].map((p) => ({ x: p.x, y: p.y }));
  return [p0, p1, p2, p3];
}

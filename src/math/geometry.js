/**
 * Core 2D computational geometry primitives for the equilateral triangle
 * and equal-area square dissection lab.
 *
 * Convention:
 * - Equilateral triangle T has side length a = 2, area = sqrt(3).
 * - Equal-area square S has side length s = 3^(1/4) ≈ 1.3160740129524924.
 * - All simple polygons are stored in counterclockwise (CCW) vertex order.
 */

export const EPS = 1e-9;
export const GEOM_EPS = 1e-7;
export const SQRT3 = Math.sqrt(3);
export const TRI_SIDE = 2;
export const TARGET_AREA = SQRT3;
export const SQ_SIDE = Math.pow(3, 0.25); // 3^(1/4)

export function vec(x, y) {
  return { x, y };
}

export function add(a, b) {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function scale(a, s) {
  return { x: a.x * s, y: a.y * s };
}

export function dot(a, b) {
  return a.x * b.x + a.y * b.y;
}

export function cross(a, b) {
  return a.x * b.y - a.y * b.x;
}

export function normSq(a) {
  return a.x * a.x + a.y * a.y;
}

export function norm(a) {
  return Math.hypot(a.x, a.y);
}

export function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function distSq(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

export function normalize(a) {
  const n = Math.hypot(a.x, a.y);
  if (n < EPS) return { x: 0, y: 0 };
  return { x: a.x / n, y: a.y / n };
}

export function lerpPoint(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function rotatePoint(p, angle, origin = { x: 0, y: 0 }) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const dx = p.x - origin.x;
  const dy = p.y - origin.y;
  return {
    x: origin.x + dx * c - dy * s,
    y: origin.y + dx * s + dy * c,
  };
}

/**
 * Rigid transform (optionally allowing reflection across local X axis before rotation).
 * Transform object: { tx, ty, angle, flipped? }
 */
export function applyTransform(p, tf) {
  const px = tf.flipped ? -p.x : p.x;
  const py = p.y;
  const c = Math.cos(tf.angle || 0);
  const s = Math.sin(tf.angle || 0);
  return {
    x: px * c - py * s + (tf.tx || 0),
    y: px * s + py * c + (tf.ty || 0),
  };
}

export function transformPolygon(poly, tf) {
  const pts = poly.map((p) => applyTransform(p, tf));
  return tf.flipped ? ensureCCW(pts) : pts;
}

export function signedArea(poly) {
  let a = 0;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % n];
    a += p.x * q.y - q.x * p.y;
  }
  return 0.5 * a;
}

export function polygonArea(poly) {
  return Math.abs(signedArea(poly));
}

export function ensureCCW(poly) {
  if (poly.length < 3) return poly.slice();
  return signedArea(poly) < 0 ? poly.slice().reverse() : poly.slice();
}

export function polygonCentroid(poly) {
  const n = poly.length;
  if (n === 0) return { x: 0, y: 0 };
  let cx = 0;
  let cy = 0;
  let a = 0;
  for (let i = 0; i < n; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % n];
    const f = p.x * q.y - q.x * p.y;
    a += f;
    cx += (p.x + q.x) * f;
    cy += (p.y + q.y) * f;
  }
  if (Math.abs(a) < EPS) {
    const sx = poly.reduce((acc, p) => acc + p.x, 0);
    const sy = poly.reduce((acc, p) => acc + p.y, 0);
    return { x: sx / n, y: sy / n };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

export function polygonBBox(poly) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/**
 * Interior angle at vertex i of a CCW polygon, in (0, 2*PI).
 */
export function interiorAngle(poly, i) {
  const n = poly.length;
  const prev = poly[(i - 1 + n) % n];
  const curr = poly[i];
  const next = poly[(i + 1) % n];
  const v1 = sub(prev, curr);
  const v2 = sub(next, curr);
  // CCW interior angle from v2 (outgoing) to v1 (incoming)
  let ang = Math.atan2(cross(v2, v1), dot(v2, v1));
  if (ang <= 0) ang += 2 * Math.PI;
  return ang;
}

export function interiorAngles(poly) {
  const ccw = ensureCCW(poly);
  return ccw.map((_, i) => interiorAngle(ccw, i));
}

export function edgeLengths(poly) {
  const n = poly.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(dist(poly[i], poly[(i + 1) % n]));
  }
  return out;
}

/**
 * Remove nearly duplicate consecutive vertices and collinear (180-deg) vertices.
 */
export function simplifyPolygon(poly, tol = GEOM_EPS) {
  if (poly.length < 3) return poly.slice();
  // Remove duplicates
  const dedup = [];
  for (const p of poly) {
    if (dedup.length === 0 || dist(dedup[dedup.length - 1], p) > tol) {
      dedup.push({ x: p.x, y: p.y });
    }
  }
  if (dedup.length > 1 && dist(dedup[0], dedup[dedup.length - 1]) <= tol) {
    dedup.pop();
  }
  if (dedup.length < 3) return dedup;

  // Remove collinear vertices
  const clean = [];
  const n = dedup.length;
  for (let i = 0; i < n; i++) {
    const prev = dedup[(i - 1 + n) % n];
    const curr = dedup[i];
    const next = dedup[(i + 1) % n];
    const v1 = normalize(sub(curr, prev));
    const v2 = normalize(sub(next, curr));
    const cr = Math.abs(cross(v1, v2));
    const dt = dot(v1, v2);
    if (cr > 1e-6 || dt < 0) {
      clean.push(curr);
    }
  }
  return ensureCCW(clean);
}

/**
 * Segment-segment intersection between p1-p2 and p3-p4.
 * Returns null if parallel/disjoint, or { point, t, u } with t, u in [0, 1].
 */
export function segmentIntersection(p1, p2, p3, p4, eps = GEOM_EPS) {
  const r = sub(p2, p1);
  const s = sub(p4, p3);
  const rxs = cross(r, s);
  if (Math.abs(rxs) < EPS) return null;
  const qp = sub(p3, p1);
  const t = cross(qp, s) / rxs;
  const u = cross(qp, r) / rxs;
  if (t >= -eps && t <= 1 + eps && u >= -eps && u <= 1 + eps) {
    const tc = Math.max(0, Math.min(1, t));
    const uc = Math.max(0, Math.min(1, u));
    return {
      point: { x: p1.x + tc * r.x, y: p1.y + tc * r.y },
      t: tc,
      u: uc,
    };
  }
  return null;
}

/**
 * Project point p onto segment ab. Returns { point, t, dist }.
 */
export function projectPointToSegment(p, a, b) {
  const ab = sub(b, a);
  const lenSq = normSq(ab);
  if (lenSq < EPS) {
    return { point: { x: a.x, y: a.y }, t: 0, dist: dist(p, a) };
  }
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / lenSq));
  const proj = { x: a.x + t * ab.x, y: a.y + t * ab.y };
  return { point: proj, t, dist: dist(p, proj) };
}

export function isPointOnSegment(p, a, b, tol = GEOM_EPS) {
  const pr = projectPointToSegment(p, a, b);
  return pr.dist <= tol;
}

export function pointInPolygon(p, poly, includeBoundary = true, tol = GEOM_EPS) {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    if (isPointOnSegment(p, poly[i], poly[(i + 1) % n], tol)) {
      return includeBoundary;
    }
  }
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const pi = poly[i];
    const pj = poly[j];
    const intersect =
      pi.y > p.y !== pj.y > p.y &&
      p.x < ((pj.x - pi.x) * (p.y - pi.y)) / (pj.y - pi.y) + pi.x;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Standard equilateral triangle T of side length a = 2, base on y = 0.
 * A = (0, 0), B = (2, 0), C = (1, sqrt(3)).
 */
export function createEquilateralTriangle(side = TRI_SIDE) {
  const h = (SQRT3 / 2) * side;
  return [
    { x: 0, y: 0 },
    { x: side, y: 0 },
    { x: side / 2, y: h },
  ];
}

/**
 * Standard equal-area square S with side s = 3^(1/4) * (side / 2).
 * Centered nicely near origin [0, s] x [0, s].
 */
export function createEqualAreaSquare(triSide = TRI_SIDE) {
  const s = SQ_SIDE * (triSide / 2);
  return [
    { x: 0, y: 0 },
    { x: s, y: 0 },
    { x: s, y: s },
    { x: 0, y: s },
  ];
}

/**
 * Compute rigid transform mapping ordered points (a1, b1) -> (a2, b2)
 * assuming dist(a1,b1) ≈ dist(a2,b2).
 */
export function rigidTransformFromEdgePair(a1, b1, a2, b2, flipped = false) {
  const p1 = flipped ? { x: -a1.x, y: a1.y } : a1;
  const q1 = flipped ? { x: -b1.x, y: b1.y } : b1;
  const ang1 = Math.atan2(q1.y - p1.y, q1.x - p1.x);
  const ang2 = Math.atan2(b2.y - a2.y, b2.x - a2.x);
  const angle = ang2 - ang1;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const rx = p1.x * c - p1.y * s;
  const ry = p1.x * s + p1.y * c;
  return {
    tx: a2.x - rx,
    ty: a2.y - ry,
    angle,
    flipped,
  };
}

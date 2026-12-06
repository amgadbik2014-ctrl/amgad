import { Vec2, Vec3 } from './types';

export const EPS = 1e-4;

export function v3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

export function add3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scale3(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function len3(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

export function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function norm3(a: Vec3): Vec3 {
  const l = len3(a);
  if (l < 1e-8) return { x: 0, y: 1, z: 0 };
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}

export function rotateVec3AroundAxis(v: Vec3, axis: Vec3, angleRad: number): Vec3 {
  const k = norm3(axis);
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  const kCrossV = cross3(k, v);
  const kDotV = dot3(k, v);
  return {
    x: v.x * cosA + kCrossV.x * sinA + k.x * kDotV * (1 - cosA),
    y: v.y * cosA + kCrossV.y * sinA + k.y * kDotV * (1 - cosA),
    z: v.z * cosA + kCrossV.z * sinA + k.z * kDotV * (1 - cosA),
  };
}

export function local2ToWorld3(
  p: Vec2,
  origin: Vec3,
  uAxis: Vec3,
  vAxis: Vec3
): Vec3 {
  return {
    x: origin.x + uAxis.x * p.x + vAxis.x * p.y,
    y: origin.y + uAxis.y * p.x + vAxis.y * p.y,
    z: origin.z + uAxis.z * p.x + vAxis.z * p.y,
  };
}

export function world3ToLocal2(
  p: Vec3,
  origin: Vec3,
  uAxis: Vec3,
  vAxis: Vec3
): Vec2 {
  const d = sub3(p, origin);
  return {
    x: dot3(d, uAxis),
    y: dot3(d, vAxis),
  };
}

export function signedDistanceToPlane(
  p: Vec3,
  planeOrigin: Vec3,
  planeNormal: Vec3
): number {
  return dot3(sub3(p, planeOrigin), planeNormal);
}

export function polygonSignedArea2D(pts: Vec2[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

export function ensureCCW2D(pts: Vec2[]): Vec2[] {
  if (pts.length < 3) return pts;
  return polygonSignedArea2D(pts) < 0 ? [...pts].reverse() : pts;
}

export function polygonPerimeter2D(pts: Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return sum;
}

export function pointInPolygon2D(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function bounds2D(pts: Vec2[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function buildBasisFromNormal(normal: Vec3, hintU?: Vec3): { uAxis: Vec3; vAxis: Vec3; normal: Vec3 } {
  const n = norm3(normal);
  let u: Vec3;
  if (hintU && len3(cross3(n, hintU)) > 1e-4) {
    // Project hintU orthogonal to n
    const proj = sub3(hintU, scale3(n, dot3(hintU, n)));
    u = norm3(proj);
  } else {
    const ref = Math.abs(n.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    u = norm3(cross3(ref, n));
  }
  const v = norm3(cross3(n, u));
  return { uAxis: u, vAxis: v, normal: n };
}

/**
 * Clips a 2D line (p0 + t*dir) against a 2D polygon and returns intervals [t0, t1] inside the polygon.
 */
export function clipLineAgainstPolygon2D(
  p0: Vec2,
  dir: Vec2,
  poly: Vec2[]
): [number, number][] {
  const ts: number[] = [];
  const dirLenSq = dir.x * dir.x + dir.y * dir.y;
  if (dirLenSq < 1e-10) return [];

  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const denom = dir.x * ey - dir.y * ex;
    if (Math.abs(denom) < 1e-8) continue;
    const dx = a.x - p0.x;
    const dy = a.y - p0.y;
    const t = (dx * ey - dy * ex) / denom;
    const u = (dx * dir.y - dy * dir.x) / denom;
    if (u >= -1e-4 && u <= 1 + 1e-4) {
      ts.push(t);
    }
  }

  ts.sort((a, b) => a - b);
  // Deduplicate close t values (vertices)
  const unique: number[] = [];
  for (const t of ts) {
    if (unique.length === 0 || Math.abs(t - unique[unique.length - 1]) > 1e-3) {
      unique.push(t);
    }
  }

  const intervals: [number, number][] = [];
  for (let i = 0; i + 1 < unique.length; i++) {
    const t0 = unique[i];
    const t1 = unique[i + 1];
    if (t1 - t0 < 1e-2) continue;
    const tm = (t0 + t1) * 0.5;
    const mid = { x: p0.x + dir.x * tm, y: p0.y + dir.y * tm };
    if (pointInPolygon2D(mid, poly)) {
      intervals.push([t0, t1]);
    }
  }
  return intervals;
}

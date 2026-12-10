import type { Rect } from './types';

export const TAU = Math.PI * 2;
export const deg = (d: number) => (d * Math.PI) / 180;
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Shortest signed angle from a to b, in -PI..PI. */
export function angleDiff(a: number, b: number): number {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

/** Distance along a ray (unit direction dx, dy) to a rectangle, or Infinity if it misses. */
export function rayRect(ox: number, oy: number, dx: number, dy: number, r: Rect): number {
  let tmin = -Infinity;
  let tmax = Infinity;
  if (dx !== 0) {
    const t1 = (r.x - ox) / dx, t2 = (r.x + r.w - ox) / dx;
    tmin = Math.max(tmin, Math.min(t1, t2));
    tmax = Math.min(tmax, Math.max(t1, t2));
  } else if (ox < r.x || ox > r.x + r.w) return Infinity;
  if (dy !== 0) {
    const t1 = (r.y - oy) / dy, t2 = (r.y + r.h - oy) / dy;
    tmin = Math.max(tmin, Math.min(t1, t2));
    tmax = Math.min(tmax, Math.max(t1, t2));
  } else if (oy < r.y || oy > r.y + r.h) return Infinity;
  if (tmax < Math.max(tmin, 0)) return Infinity;
  return Math.max(tmin, 0);
}

/** Distance along a ray (unit direction) to a circle, or Infinity if it misses. */
export function rayCircle(ox: number, oy: number, dx: number, dy: number, cx: number, cy: number, radius: number): number {
  const fx = ox - cx, fy = oy - cy;
  const b = fx * dx + fy * dy;
  const c = fx * fx + fy * fy - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : Infinity;
}

/** Distance to the first rectangle along a ray, capped at maxDist. */
export function castRay(ox: number, oy: number, angle: number, maxDist: number, rects: Rect[]): number {
  const dx = Math.cos(angle), dy = Math.sin(angle);
  let best = maxDist;
  for (const r of rects) {
    const t = rayRect(ox, oy, dx, dy, r);
    if (t < best) best = t;
  }
  return best;
}

/** Pushes a circle out of a rectangle. Returns true if it moved. */
export function pushCircleOutOfRect(p: { x: number; y: number }, radius: number, r: Rect): boolean {
  const cx = clamp(p.x, r.x, r.x + r.w);
  const cy = clamp(p.y, r.y, r.y + r.h);
  const dx = p.x - cx, dy = p.y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= radius * radius) return false;
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    p.x += (dx / d) * (radius - d);
    p.y += (dy / d) * (radius - d);
  } else {
    // Centre is inside the rectangle: push out the shortest way.
    const left = p.x - r.x, right = r.x + r.w - p.x, top = p.y - r.y, bottom = r.y + r.h - p.y;
    const m = Math.min(left, right, top, bottom);
    if (m === left) p.x = r.x - radius;
    else if (m === right) p.x = r.x + r.w + radius;
    else if (m === top) p.y = r.y - radius;
    else p.y = r.y + r.h + radius;
  }
  return true;
}

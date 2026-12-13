import type { Rect, Slab } from './types';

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
  if (r.slab) return raySlab(ox, oy, dx, dy, r.slab);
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
  if (r.slab) return pushCircleOutOfSlab(p, radius, r.slab);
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

/** True if the point is inside the rectangle (or its slab), grown by `pad` on every side. */
export function pointInRect(x: number, y: number, r: Rect, pad = 0): boolean {
  if (r.slab) return slabDistance(x, y, r.slab) < r.slab.r + pad;
  return x > r.x - pad && x < r.x + r.w + pad && y > r.y - pad && y < r.y + r.h + pad;
}

/** The box around a slab, so code that only knows rectangles still has a rough idea where it is. */
export function slabRect(s: Slab): Rect {
  const x = Math.min(s.x1, s.x2) - s.r, y = Math.min(s.y1, s.y2) - s.r;
  return { x, y, w: Math.abs(s.x2 - s.x1) + s.r * 2, h: Math.abs(s.y2 - s.y1) + s.r * 2, slab: s };
}

/** Closest point on the slab's centre line to (x, y). */
function closestOnSlab(x: number, y: number, s: Slab): { x: number; y: number } {
  const ex = s.x2 - s.x1, ey = s.y2 - s.y1;
  const l2 = ex * ex + ey * ey;
  const t = l2 > 0 ? clamp(((x - s.x1) * ex + (y - s.y1) * ey) / l2, 0, 1) : 0;
  return { x: s.x1 + ex * t, y: s.y1 + ey * t };
}

/** Distance from a point to the slab's centre line. */
export function slabDistance(x: number, y: number, s: Slab): number {
  const c = closestOnSlab(x, y, s);
  return Math.hypot(x - c.x, y - c.y);
}

/** Distance along a ray (unit direction) to a slab, or Infinity if it misses. */
export function raySlab(ox: number, oy: number, dx: number, dy: number, s: Slab): number {
  if (slabDistance(ox, oy, s) <= s.r) return 0;
  // The straight middle part: a box in the slab's own frame (u along it, v across it).
  const ex = s.x2 - s.x1, ey = s.y2 - s.y1, len = Math.hypot(ex, ey);
  let best = Infinity;
  if (len > 0) {
    const ux = ex / len, uy = ey / len;
    const lx = ox - s.x1, ly = oy - s.y1;
    const box = rayRectPlain(lx * ux + ly * uy, -lx * uy + ly * ux, dx * ux + dy * uy, -dx * uy + dy * ux, { x: 0, y: -s.r, w: len, h: s.r * 2 });
    best = box;
  }
  // The rounded ends.
  best = Math.min(best, rayCircle(ox, oy, dx, dy, s.x1, s.y1, s.r), rayCircle(ox, oy, dx, dy, s.x2, s.y2, s.r));
  return best;
}

function rayRectPlain(ox: number, oy: number, dx: number, dy: number, r: Rect): number {
  return rayRect(ox, oy, dx, dy, { x: r.x, y: r.y, w: r.w, h: r.h });
}

/** Pushes a circle off a slab. Returns true if it moved. */
export function pushCircleOutOfSlab(p: { x: number; y: number }, radius: number, s: Slab): boolean {
  const c = closestOnSlab(p.x, p.y, s);
  let dx = p.x - c.x, dy = p.y - c.y;
  const d = Math.hypot(dx, dy), want = radius + s.r;
  if (d >= want) return false;
  if (d > 1e-9) { dx /= d; dy /= d; } else {
    // Exactly on the line: push out sideways.
    const ex = s.x2 - s.x1, ey = s.y2 - s.y1, l = Math.hypot(ex, ey) || 1;
    dx = -ey / l; dy = ex / l;
  }
  p.x = c.x + dx * want;
  p.y = c.y + dy * want;
  return true;
}

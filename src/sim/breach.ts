import type { Block } from './map';
import type { Rect } from './types';

/**
 * Hard breaching: a breaching charge on an inside wall blows a hole through it.
 *
 * A breaching charge only gets through walls marked `breakable` (the thin inside walls of generated buildings).
 * A shaped charge also cuts through a building's outside walls (`exterior`). The map border, bank vault,
 * compound perimeter, sheds and chimneys can't be breached at all.
 *
 * A hole is just a rectangle. cutHole() takes it out of every breakable wall it touches, splitting a wall
 * in two if the hole is in the middle. Cutting the same hole twice does nothing the second time, so the
 * server can send the whole list of holes and every browser can apply it again safely.
 */

export const HOLE = {
  width: 64, // along the wall: wide enough to walk through (a player is 28 across)
  minPiece: 6, // wall left over that's shorter than this is cleared away too
  reach: 22, // how close to the wall (from your edge) you must stand to plant on it
};

/** A hole blown through a wall. `outer`: made by a shaped charge, so it also cuts outside walls.
 *  `glass`: a window punched out (window punch): only takes out the glass, nothing else. */
export type Hole = Rect & { outer?: boolean; glass?: boolean };

/** Windows that can be punched out: house and office glass, not grilles or the training cage. */
export const punchable = (b: Block) => b.kind === 'window' && b.name !== 'grille' && b.name !== 'cage' && b.name !== 'bars' && b.name !== 'chain fence';

const overlaps = (p: Rect, q: Rect) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;

/** Takes the hole out of every breakable wall it touches (in place). Returns true if anything changed. */
export function cutHole(blocks: Block[], hole: Hole): boolean {
  let changed = false;
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i];
    if (hole.glass) {
      if (punchable(b) && overlaps(b, hole)) { blocks.splice(i, 1); changed = true; }
      continue;
    }
    if (!(b.breakable || (hole.outer && b.exterior)) || !overlaps(b, hole)) continue;
    changed = true;
    const pieces: Block[] = [];
    if (b.h >= b.w) {
      // Vertical wall: keep what's above and below the hole.
      const top = hole.y - b.y, bottom = b.y + b.h - (hole.y + hole.h);
      if (top >= HOLE.minPiece) pieces.push({ ...b, h: top });
      if (bottom >= HOLE.minPiece) pieces.push({ ...b, y: hole.y + hole.h, h: bottom });
    } else {
      const left = hole.x - b.x, right = b.x + b.w - (hole.x + hole.w);
      if (left >= HOLE.minPiece) pieces.push({ ...b, w: left });
      if (right >= HOLE.minPiece) pieces.push({ ...b, x: hole.x + hole.w, w: right });
    }
    // Keep the first piece where the wall was (its art stays the same), add the other at the end.
    if (pieces.length) {
      blocks[i] = pieces[0];
      if (pieces[1]) blocks.push(pieces[1]);
    } else blocks.splice(i, 1);
  }
  return changed;
}

/** Where a charge planted by someone standing at (x, y) would go: the nearest breakable wall within reach
 *  (with `shaped`, outside walls count too). Returns the hole it would make and where the charge sticks
 *  (on your side of the wall), or null. */
export function wallSpot(blocks: Block[], x: number, y: number, radius: number, shaped = false): { hole: Hole; cx: number; cy: number; dir: number } | null {
  let best: { hole: Hole; cx: number; cy: number; dir: number } | null = null;
  let bestDist = radius + HOLE.reach;
  const walls = blocks.filter((b) => b.kind === 'wall');
  const half = HOLE.width / 2;
  for (const b of blocks) {
    if (!b.breakable && !(shaped && b.exterior)) continue;
    const vertical = b.h >= b.w;
    const along = vertical ? y : x;
    // Other walls running into this one (outside walls at its ends, inside walls meeting it in a T)
    // split it into free stretches. The hole goes in the stretch you're standing by, so it opens fully.
    const cuts: [number, number][] = [];
    for (const u of walls) {
      if (u === b || !overlaps(b, u)) continue;
      cuts.push(vertical ? [u.y, u.y + u.h] : [u.x, u.x + u.w]);
    }
    cuts.sort((p, q) => p[0] - q[0]);
    let lo = vertical ? b.y : b.x, hi = vertical ? b.y + b.h : b.x + b.w;
    const stretches: [number, number][] = [];
    for (const [c0, c1] of cuts) {
      if (c0 > lo) stretches.push([lo, Math.min(c0, hi)]);
      lo = Math.max(lo, c1);
    }
    if (hi > lo) stretches.push([lo, hi]);
    const fits = stretches.filter(([s0, s1]) => s1 - s0 >= HOLE.width * 0.6); // shorter is a stub: nothing worth blowing open
    if (!fits.length) continue;
    const gap = (s: [number, number]) => (along < s[0] ? s[0] - along : along > s[1] ? along - s[1] : 0);
    [lo, hi] = fits.reduce((p, q) => (gap(q) < gap(p) ? q : p));
    const r: Rect = vertical ? { x: b.x, y: lo, w: b.w, h: hi - lo } : { x: lo, y: b.y, w: hi - lo, h: b.h };
    const px = Math.max(r.x, Math.min(x, r.x + r.w)), py = Math.max(r.y, Math.min(y, r.y + r.h));
    const dist = Math.hypot(px - x, py - y);
    if (dist >= bestDist) continue;
    const m = Math.min(half, (hi - lo) / 2);
    const at = Math.max(lo + m, Math.min(along, hi - m)); // centre of the hole along the wall
    if (vertical) {
      const side = Math.sign(x - (b.x + b.w / 2)) || 1;
      best = { hole: { x: b.x - 1, y: at - half, w: b.w + 2, h: HOLE.width, ...(b.exterior ? { outer: true } : {}) }, cx: b.x + b.w / 2 + side * (b.w / 2 + 3), cy: at, dir: 0 };
    } else {
      const side = Math.sign(y - (b.y + b.h / 2)) || 1;
      best = { hole: { x: at - half, y: b.y - 1, w: HOLE.width, h: b.h + 2, ...(b.exterior ? { outer: true } : {}) }, cx: at, cy: b.y + b.h / 2 + side * (b.h / 2 + 3), dir: Math.PI / 2 };
    }
    bestDist = dist;
  }
  return best;
}

/** The window a player standing at (x, y) could punch out: the nearest punchable glass within reach.
 *  Returns the hole (the whole pane, a hair thicker so it's sure to overlap), or null. */
export function windowSpot(blocks: Block[], x: number, y: number, radius: number, reach: number): Hole | null {
  let best: Hole | null = null, bestDist = radius + reach;
  for (const b of blocks) {
    if (!punchable(b)) continue;
    const px = Math.max(b.x, Math.min(x, b.x + b.w)), py = Math.max(b.y, Math.min(y, b.y + b.h));
    const d = Math.hypot(px - x, py - y);
    if (d >= bestDist) continue;
    bestDist = d;
    best = b.h > b.w ? { x: b.x - 1, y: b.y, w: b.w + 2, h: b.h, glass: true } : { x: b.x, y: b.y - 1, w: b.w, h: b.h + 2, glass: true };
  }
  return best;
}

import type { Block } from './map';
import type { Rect } from './types';

/**
 * Destructible wooden cover: tables, desks, benches, crates, bookshelves...
 *
 * Every wooden block has health. Bullets that hit it chip it away (shots fly over low cover unless
 * someone is crouched behind it, so tables only get chewed up when they're actually being used as cover).
 * Frags and breaching charges splinter it too. At 0 health it breaks: the block is gone, so you can walk,
 * see and shoot through where it was, and a pile of splinters is left on the floor.
 *
 * Blocks are named by `id`: their place in the map as it was made (Game.setMap stamps it on), so the
 * server and every browser agree which table is which even after walls get breached.
 */

/** Health for each kind of wooden thing. A rifle round does 34, a shotgun shell about 100 in all. */
export const WOOD = {
  light: 180, // side tables, benches, cardboard boxes: half a rifle mag
  medium: 360, // tables and desks: about 11 rifle rounds, 4 shotgun shells
  heavy: 600, // crates, bookshelves, wardrobes: about 18 rifle rounds
  blastFactor: 2, // frags and breaching charges hit wood this many times harder than people
};

const LIGHT = ['side table', 'coffee table', 'tv stand', 'lectern', 'bench', 'park bench', 'boxes', 'low table'];
const MEDIUM = ['table', 'dining table', 'meeting table', 'desk', 'office desk', 'cubicle desk', 'front desk', 'reception desk',
  'dresser', 'vanity', 'pallet', 'stalls', 'chest'];
const HEAVY = ['crate', 'crates', 'ammo crate', 'bookshelf', 'wardrobe', 'cabinet', 'shelf', 'workbench', 'shelf divider'];

/** How much health a block starts with, or 0 if it isn't wood (walls, sofas, fridges, sandbags...). */
export function woodHealth(b: Block): number {
  if (b.kind !== 'low' && b.kind !== 'crate') return 0;
  // Plain unnamed crates are drawn as wooden crates.
  const name = b.name ?? (b.kind === 'crate' ? 'crate' : '');
  if (LIGHT.includes(name)) return WOOD.light;
  if (MEDIUM.includes(name)) return WOOD.medium;
  if (HEAVY.includes(name)) return WOOD.heavy;
  return 0;
}

/** Distance from a point to the nearest edge of a rectangle (0 inside it). */
export function distToRect(x: number, y: number, r: Rect): number {
  const cx = Math.max(r.x, Math.min(x, r.x + r.w)), cy = Math.max(r.y, Math.min(y, r.y + r.h));
  return Math.hypot(x - cx, y - cy);
}

/** Flowing smoke (and gas): instead of a perfect circle, a cloud spreads over the floor from where it
 *  lands, like water. It fills the room, pours out through open doors and holes, curls around corners
 *  and never passes through a wall. The cloud has a fixed amount of smoke (`cells`), so in a small room
 *  it fills the room and spills out, and in the open it spreads into a rough circle.
 *
 *  The floor is split into small square cells. Starting at the landing spot, cells are taken in order of
 *  how far the smoke has to travel to reach them (around walls, not through them). The order is the flow:
 *  a growing cloud has the first N cells, a thinning one gives the last ones back. Worked out once per
 *  cloud, the same way on the server and in every browser. */
import { castRay, pointInRect } from './geometry';
import type { Rect } from './types';

/** Size of one floor cell (world units). */
export const SMOKE_CELL = 12;
/** How close (world units) a cell's middle may get to a wall. Keeps the puffs off the walls. */
const WALL_GAP = 5;
const OFF = 512; // cell keys: (i + OFF) * 1024 + (j + OFF)

export interface Fill {
  /** Cell centres, x then y, in the order the smoke reaches them. */
  pts: number[];
  /** Cell key -> its place in that order. */
  order: Map<number, number>;
  /** Furthest any cell is from the landing spot, in a straight line (for quick "is it even close" checks). */
  reach: number;
}

const key = (i: number, j: number) => (i + OFF) * 1024 + (j + OFF);

/** Works out how `cells` cells of smoke spread from (x, y) around `blockers`. */
export function smokeFill(blockers: Rect[], x: number, y: number, cells: number): Fill {
  const maxReach = Math.sqrt(cells) * SMOKE_CELL * 2.2; // it can't flow further than this however it winds
  const near = blockers.filter((b) => {
    const dx = x - Math.max(b.x, Math.min(x, b.x + b.w)), dy = y - Math.max(b.y, Math.min(y, b.y + b.h));
    return dx * dx + dy * dy <= (maxReach + 20) ** 2;
  });
  const free = (i: number, j: number) => !near.some((r) => pointInRect(x + i * SMOKE_CELL, y + j * SMOKE_CELL, r, WALL_GAP));
  // Can smoke get straight from one cell's middle to its neighbour's? (A thin wall between them stops it.)
  const link = (i1: number, j1: number, i2: number, j2: number) => {
    const ax = x + i1 * SMOKE_CELL, ay = y + j1 * SMOKE_CELL, bx = x + i2 * SMOKE_CELL, by = y + j2 * SMOKE_CELL;
    const d = Math.hypot(bx - ax, by - ay);
    return castRay(ax, ay, Math.atan2(by - ay, bx - ax), d, near) >= d - 0.01;
  };
  const pts: number[] = [];
  const order = new Map<number, number>();
  const best = new Map<number, number>([[key(0, 0), 0]]);
  // Frontier: [distance, i, j]. Small, so a plain array is quick enough.
  const open: [number, number, number][] = [[0, 0, 0]];
  let reach = 0;
  const steps: [number, number, number][] = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  while (open.length && pts.length / 2 < cells) {
    let m = 0;
    for (let k = 1; k < open.length; k++) if (open[k][0] < open[m][0]) m = k;
    const [d, i, j] = open[m];
    open[m] = open[open.length - 1];
    open.pop();
    const k0 = key(i, j);
    if (order.has(k0) || d > (best.get(k0) ?? Infinity)) continue;
    order.set(k0, pts.length / 2);
    pts.push(x + i * SMOKE_CELL, y + j * SMOKE_CELL);
    reach = Math.max(reach, Math.hypot(i, j) * SMOKE_CELL);
    for (const [di, dj, cost] of steps) {
      const ni = i + di, nj = j + dj, nk = key(ni, nj);
      if (order.has(nk) || Math.abs(ni) >= OFF || Math.abs(nj) >= OFF) continue;
      // A little wobble in the cost so the edge isn't a perfect polygon (same on every machine: from the cell).
      const nd = d + cost * (1 + 0.18 * hash(ni, nj));
      if (nd >= (best.get(nk) ?? Infinity) || nd * SMOKE_CELL > maxReach) continue;
      if (!free(ni, nj) || !link(i, j, ni, nj)) continue;
      best.set(nk, nd);
      open.push([nd, ni, nj]);
    }
  }
  return { pts, order, reach };
}

/** Is (x, y) inside the first `filled` cells of the cloud that landed at (cx, cy)? */
export function inFill(f: Fill, cx: number, cy: number, filled: number, x: number, y: number): boolean {
  const i = Math.round((x - cx) / SMOKE_CELL), j = Math.round((y - cy) / SMOKE_CELL);
  const o = f.order.get(key(i, j));
  return o !== undefined && o < filled;
}

/** A steady pseudo-random number in [0, 1) for a cell. */
export function hash(i: number, j: number): number {
  const s = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0;
  return (Math.imul(s ^ (s >>> 13), 1274126177) >>> 0) / 4294967296;
}

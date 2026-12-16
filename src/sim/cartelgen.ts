import type { Block, MapDef, Spawn } from './map';
import type { Rect } from './types';
import {
  DOOR, PASS, Rng, WALL, Openings, finishBuilding, grow, overlaps, placeFree, sharedEdge, snap, splitEven, withRetries,
  type Item, type Placer, type PlanRoom,
  NORMAL_SIZE, type SizeScale,
} from './genkit';

/**
 * Cartel safe house generator: a jungle clearing.
 *
 *     jungle      [ refinery shed: tables, drums, drying racks ]        jungle
 *                         +--------+-------+--------+
 *     trees               | bunks  | stash | armory |            trees
 *  Blue  pickup          []--------+--[]---+--------[]            pickup  Orange
 *                         | living   kitchen |  wc   |
 *                         +--------+-------+--------+
 *                 [ refinery shed ]              [ refinery shed ]
 *
 * A squat concrete safe house in the middle of a clearing, with barred windows, bunk rooms, an armory
 * and a stash room. Around it stand open-sided refinery sheds under tarps: long work tables, chemical
 * drums, drying racks and a generator. The sheds have no walls, only posts: you see straight through
 * them, but the clutter inside makes good cover. Jungle trees and bushes crowd the edges.
 */

export function generateCartel(seed: number, size: SizeScale = NORMAL_SIZE): MapDef {
  return withRetries(seed, (s) => tryCartel(s, size), 'safe house');
}

const BUNKS: Item[] = [
  { name: 'bunk', kind: 'low', along: 100, depth: 46, at: 'wall', count: [2, 3] },
  { name: 'lockers', kind: 'crate', along: 60, depth: 28, at: 'wall', chance: 0.5 },
];
const STASH: Item[] = [
  { name: 'cash pallet', kind: 'low', along: 70, depth: 60, at: 'center', count: [1, 2] },
  { name: 'safe', kind: 'crate', along: 44, depth: 44, at: 'wall' },
  { name: 'packages', kind: 'crate', along: 80, depth: 40, at: 'wall', count: [1, 2] },
];
const ARMORY: Item[] = [
  { name: 'gun rack', kind: 'crate', along: 80, depth: 24, at: 'wall', count: [1, 2] },
  { name: 'ammo crate', kind: 'crate', along: 50, depth: 34, at: 'wall', count: [1, 2] },
  { name: 'workbench', kind: 'low', along: 100, depth: 40, at: 'wall', chance: 0.6 },
];
const LIVING: Item[] = [
  { name: 'sofa', kind: 'low', along: 120, depth: 44, at: 'wall' },
  { name: 'low table', kind: 'low', along: 70, depth: 44, at: 'center', chance: 0.7 },
  { name: 'tv stand', kind: 'crate', along: 70, depth: 30, at: 'wall', chance: 0.6 },
];
const KITCHEN: Item[] = [
  { name: 'counter', kind: 'low', along: 130, depth: 34, at: 'wall' },
  { name: 'fridge', kind: 'crate', along: 44, depth: 40, at: 'wall' },
  { name: 'dining table', kind: 'low', along: 90, depth: 60, at: 'center', chance: 0.7 },
];
const BATH: Item[] = [{ name: 'vanity', kind: 'low', along: 60, depth: 30, at: 'wall' }];

function tryCartel(seed: number, size: SizeScale): MapDef | null {
  const rng = new Rng(seed);
  const L = snap(Math.max(760, rng.float(1000, 1150) * size.len)), D = snap(Math.max(520, rng.float(560, 640) * size.depth));
  const yardX = snap(Math.max(420, 640 * size.yard)), yardY = snap(Math.max(340, 460 * size.yard));
  const width = L + yardX * 2, height = D + yardY * 2;
  const x0 = yardX, y0 = yardY, x1 = x0 + L, y1 = y0 + D;
  const house: Rect = { x: x0, y: y0, w: L, h: D };

  // Two rows of rooms with doors between them.
  const yMid = y0 + snap(D * rng.float(0.45, 0.55));
  const top = splitEven(rng, x0, x1, 220, 340).map((s): PlanRoom => ({ type: 'bedroom', x: s.a, y: y0, w: s.b - s.a, h: yMid - y0 }));
  const bot = splitEven(rng, x0, x1, 230, 360).map((s): PlanRoom => ({ type: 'living', x: s.a, y: yMid, w: s.b - s.a, h: y1 - yMid }));
  if (top.length < 3 || bot.length < 2) return null;
  rng.pick(top.slice(1, -1)).type = 'vault'; // the stash room, in the middle, away from the outside walls
  rng.pick(top.filter((r) => r.type === 'bedroom')).type = 'storeroom'; // the armory
  const botSorted = [...bot].sort((p, q) => p.w - q.w);
  botSorted[0].type = 'bathroom';
  if (botSorted[1]) botSorted[1].type = 'kitchen';
  const rooms = [...top, ...bot];

  const open = new Openings(rng);
  // Every top room opens into a room below it; the bottom row is linked end to end.
  for (const r of top) {
    const len = (q: PlanRoom) => { const e = sharedEdge(r, q); return e ? e.b - e.a : 0; };
    const below = bot.reduce((best, q) => (len(q) > len(best) ? q : best), bot[0]);
    if (len(below) < DOOR + 40 || !open.door(r, below, 20)) return null;
  }
  for (let i = 0; i + 1 < bot.length; i++) if (!open.door(bot[i], bot[i + 1], 20)) return null;
  for (let i = 0; i + 1 < top.length; i++) if (rng.chance(0.3) && top[i].type !== 'vault' && top[i + 1].type !== 'vault') open.door(top[i], top[i + 1]);
  // Doors out: at both ends, and one on a long side.
  if (!open.outsideDoor(rng.pick([top[0], bot[0]]), 'w', 30)) return null;
  if (!open.outsideDoor(rng.pick([top[top.length - 1], bot[bot.length - 1]]), 'e', 30)) return null;
  open.outsideDoor(rng.pick(bot.filter((r) => r.type !== 'bathroom')), 's', 30);
  if (rng.chance(0.5)) open.outsideDoor(rng.pick(top.filter((r) => r.type === 'bedroom' || r.type === 'storeroom')), 'n', 30);
  // Small barred windows.
  open.windows(rooms.filter((r) => r.type !== 'vault'), house, { every: 260, size: [50, 70] });
  for (const o of open.list) if (o.kind === 'window') o.name = 'grille';

  // The refinery sheds: one north of the house, one south, and a third on Gigantic maps / by chance.
  const labs: PlanRoom[] = [];
  const shed = (band: Rect): void => {
    const w = snap(rng.float(300, 380)), h = snap(Math.min(band.h, rng.float(190, 230)));
    if (h < 170) return;
    if (band.w < w || band.h < h) return;
    for (let i = 0; i < 20; i++) {
      const r: PlanRoom = { type: 'lab', x: snap(rng.float(band.x, band.x + band.w - w)), y: snap(rng.float(band.y, band.y + band.h - h)), w, h };
      if (!labs.some((q) => overlaps(r, q, 120))) { labs.push(r); return; }
    }
  };
  const bandX = { x: x0 - 220, w: L + 440 };
  const north: Rect = { ...bandX, y: 50, h: y0 - 50 - 70 };
  const south: Rect = { ...bandX, y: y1 + 70, h: height - 50 - y1 - 70 };
  shed(north);
  shed(south);
  if (size.len > 1.2 || rng.chance(0.4)) shed(rng.chance(0.5) ? north : south);
  if (labs.length < 2) return null;

  const spawns: Spawn[] = [
    { x: 120, y: snap(rng.float(y0 - 60, y1 + 60)), angle: 0 },
    { x: width - 120, y: snap(rng.float(y0 - 60, y1 + 60)), angle: Math.PI },
  ];
  // Corner posts of the sheds (thin, they stop bullets).
  const fixed: Block[] = [];
  for (const l of labs) {
    for (const [px, py] of [[l.x, l.y], [l.x + l.w - 14, l.y], [l.x, l.y + l.h - 14], [l.x + l.w - 14, l.y + l.h - 14]]) {
      fixed.push({ x: px, y: py, w: 14, h: 14, kind: 'crate', name: 'post' });
    }
  }

  return finishBuilding({
    rng, env: 'cartel', width, height, house, rooms, openings: open, spawns, fixed,
    outdoor: 'jungle', floors: labs,
    yardMargin: PASS + 40,
    decorate: (p) => {
      for (const r of rooms) {
        if (r.type === 'bedroom') p.furnish(r, BUNKS);
        else if (r.type === 'vault') p.furnish(r, STASH);
        else if (r.type === 'storeroom') p.furnish(r, ARMORY);
        else if (r.type === 'living') p.furnish(r, LIVING);
        else if (r.type === 'kitchen') p.furnish(r, KITCHEN);
        else if (r.type === 'bathroom') p.furnish(r, BATH);
      }
      for (const l of labs) refinery(p, l);
      jungle(p, house, labs, spawns, width, height);
    },
  });
}

/** One refinery shed: long work tables, drums of chemicals, drying racks, a generator. */
function refinery(p: Placer, lab: Rect): void {
  const { rng } = p;
  const f = grow(lab, -18);
  // Work tables in a row or two down the middle.
  const rows = f.h >= 150 ? 2 : 1;
  for (let i = 0; i < rows; i++) {
    const y = snap(f.y + ((i + 0.5) * f.h) / rows - 22);
    placeFree(p, 'lab table', 'low', snap(f.w * rng.float(0.4, 0.55)), 44, { x: f.x + PASS, y: y - 10, w: f.w - PASS * 2, h: 64 }, [], 20, false);
  }
  for (let i = rng.int(2, 4); i > 0; i--) placeFree(p, 'drum', 'crate', 28, 28, f, [], 30, false);
  for (let i = rng.int(1, 2); i > 0; i--) placeFree(p, 'drying rack', 'low', 80, 30, f);
  if (rng.chance(0.7)) placeFree(p, 'generator', 'crate', 50, 40, f);
  if (rng.chance(0.6)) placeFree(p, 'mixing vat', 'crate', 46, 46, f, [], 30, false);
}

/** The clearing's edge: jungle trees and bushes, pickups on the dirt track, fuel drums, sandbags. */
function jungle(p: Placer, house: Rect, labs: Rect[], spawns: Spawn[], width: number, height: number): void {
  const { rng } = p;
  const whole: Rect = { x: 30, y: 30, w: width - 60, h: height - 60 };
  const avoid = [...labs.map((l) => grow(l, PASS + 6)), grow(house, WALL / 2 + PASS + 30)];
  for (const s of spawns) {
    const ahead = s.angle === 0 ? 1 : -1;
    p.placeYard('sandbags', 'low', 40, 130, { x: s.x + ahead * 160 - 20, y: s.y - 200, w: 40, h: 400 });
  }
  // Pickups parked by the house.
  for (let i = rng.int(1, 2); i > 0; i--) placeFree(p, 'pickup', 'crate', 80, 180, { x: house.x - 300, y: house.y - 200, w: house.w + 600, h: house.h + 400 }, avoid);
  // Jungle: trees and bushes thick round the edges, a few in the clearing.
  const edge = 260;
  const bands: Rect[] = [
    { x: whole.x, y: whole.y, w: whole.w, h: edge }, { x: whole.x, y: whole.y + whole.h - edge, w: whole.w, h: edge },
    { x: whole.x, y: whole.y, w: edge, h: whole.h }, { x: whole.x + whole.w - edge, y: whole.y, w: edge, h: whole.h },
  ];
  for (let i = rng.int(14, 20); i > 0; i--) placeFree(p, rng.chance(0.3) ? 'palm' : 'tree', 'crate', 40, 40, rng.pick(bands), avoid, 20, false);
  for (let i = rng.int(8, 12); i > 0; i--) placeFree(p, 'bush', 'low', 60, 50, rng.chance(0.7) ? rng.pick(bands) : whole, avoid, 20);
  for (let i = rng.int(2, 4); i > 0; i--) placeFree(p, 'tree', 'crate', 40, 40, whole, avoid, 20, false);
  for (let i = rng.int(2, 3); i > 0; i--) placeFree(p, 'barrels', 'crate', 50, 50, whole, avoid);
  placeFree(p, 'water tank', 'crate', 80, 80, whole, avoid);
  for (let i = rng.int(1, 2); i > 0; i--) placeFree(p, 'sandbags', 'low', 130, 40, whole, avoid);
}

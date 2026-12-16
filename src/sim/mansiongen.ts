import type { Block, MapDef, Spawn } from './map';
import type { Rect } from './types';
import {
  DOOR, PASS, Rng, WALL, Openings, addIndoor, balcony, finishBuilding, grow, interior, placeFree, sharedEdge, sideEdge, snap, splitEven, withRetries,
  type Item, type Placer, type PlanRoom,
  NORMAL_SIZE, type SizeScale,
} from './genkit';

/**
 * Mansion generator.
 *
 *    front drive                 mansion                                   back garden
 *               +---------+---------+====landing====+---------+--------+
 *    fountain   | library | dining  |stairs   stairs| lounge  | cellar |      +-------+
 *  Blue  cars   +---[]----+---[]----+  grand foyer  +---[]----+--[]----+      | pool  |
 *               | study   | kitchen []             []  ...    |        |  POOL | house | Orange
 *               +---------+---------+---[][]--------+---------+--------+      +-------+
 *
 * A grand foyer in the middle with a double staircase up to a landing, wings of rooms on both sides
 * (a library full of bookshelves, a dining room, a kitchen, a study...), a stone wine cellar with racks
 * (its walls can't be breached), and out the back a swimming pool and a little pool house.
 */

const BAL = 80;
const STAIRS = 130;

export function generateMansion(seed: number, size: SizeScale = NORMAL_SIZE): MapDef {
  return withRetries(seed, (s) => tryMansion(s, size), 'mansion');
}

const ITEMS: Partial<Record<string, Item[]>> = {
  meeting: [ // the dining room
    { name: 'dining table', kind: 'low', along: 200, depth: 80, at: 'center' },
    { name: 'sideboard', kind: 'crate', along: 120, depth: 34, at: 'wall', chance: 0.7 },
    { name: 'plant', kind: 'crate', along: 30, depth: 30, at: 'wall', chance: 0.6 },
  ],
  kitchen: [
    { name: 'counter', kind: 'low', along: 180, depth: 34, at: 'wall' },
    { name: 'stove', kind: 'low', along: 80, depth: 40, at: 'wall' },
    { name: 'fridge', kind: 'crate', along: 50, depth: 44, at: 'wall' },
    { name: 'kitchen island', kind: 'low', along: 130, depth: 60, at: 'center', chance: 0.8 },
  ],
  study: [
    { name: 'office desk', kind: 'low', along: 120, depth: 56, at: 'center' },
    { name: 'bookshelf', kind: 'crate', along: 100, depth: 26, at: 'wall', count: [1, 2] },
    { name: 'armchair', kind: 'low', along: 44, depth: 44, at: 'wall', chance: 0.7 },
    { name: 'globe', kind: 'crate', along: 30, depth: 30, at: 'wall', chance: 0.5 },
  ],
  living: [
    { name: 'sofa', kind: 'low', along: 140, depth: 44, at: 'center' },
    { name: 'armchair', kind: 'low', along: 44, depth: 44, at: 'center', count: [1, 2] },
    { name: 'piano', kind: 'crate', along: 90, depth: 70, at: 'wall', chance: 0.5 },
    { name: 'fireplace', kind: 'wall', along: 90, depth: 24, at: 'wall', chance: 0.6 },
    { name: 'plant', kind: 'crate', along: 30, depth: 30, at: 'wall', chance: 0.6 },
  ],
  bedroom: [
    { name: 'bed', kind: 'low', along: 100, depth: 120, at: 'wall' },
    { name: 'wardrobe', kind: 'crate', along: 100, depth: 34, at: 'wall', chance: 0.7 },
    { name: 'armchair', kind: 'low', along: 44, depth: 44, at: 'wall', chance: 0.5 },
  ],
};
const FOYER: Item[] = [
  { name: 'statue', kind: 'crate', along: 36, depth: 36, at: 'wall', count: [1, 2] },
  { name: 'round table', kind: 'low', along: 70, depth: 70, at: 'center', chance: 0.7 },
  { name: 'plant', kind: 'crate', along: 30, depth: 30, at: 'wall', chance: 0.6 },
];
const CELLAR: Item[] = [
  { name: 'wine barrels', kind: 'crate', along: 50, depth: 50, at: 'wall', count: [1, 2] },
  { name: 'tasting table', kind: 'low', along: 70, depth: 50, at: 'center', chance: 0.6 },
];

function tryMansion(seed: number, size: SizeScale): MapDef | null {
  const rng = new Rng(seed);
  const L = snap(Math.max(1200, rng.float(1650, 1850) * size.len)), D = snap(Math.max(740, rng.float(800, 880) * size.depth));
  const frontW = snap(440 * size.yard), backW = snap(Math.max(560, 700 * size.yard)), yardY = snap(220 * size.yard);
  const width = frontW + L + backW, height = D + yardY * 2;
  const x0 = frontW, y0 = yardY, x1 = x0 + L, y1 = y0 + D;
  const house: Rect = { x: x0, y: y0, w: L, h: D };

  // The foyer in the middle, the full depth of the house.
  const fw = snap(Math.max(340, Math.min(420, L * rng.float(0.2, 0.24))));
  const fx = x0 + snap((L - fw) / 2 + rng.float(-60, 60));
  const foyer: PlanRoom = { type: 'lobby', x: fx, y: y0, w: fw, h: D };
  const yMid = y0 + snap(D * rng.float(0.45, 0.55));
  const wing = (a: number, b: number): PlanRoom[][] => splitEven(rng, a, b, 240, 360).map((s) => [
    { type: 'living', x: s.a, y: y0, w: s.b - s.a, h: yMid - y0 },
    { type: 'living', x: s.a, y: yMid, w: s.b - s.a, h: y1 - yMid },
  ]);
  const west = wing(x0, fx), east = wing(fx + fw, x1);
  if (west.length < 2 || east.length < 2) return null;
  // Columns ordered from the foyer outwards.
  west.reverse();
  const all = [...west.flat(), ...east.flat()];
  // Name the rooms: one library (the biggest), dining next to a kitchen, a study, a lounge, bedrooms.
  const library = [...all].sort((p, q) => q.w * q.h - p.w * p.h)[0];
  library.type = 'library';
  const cellarCol = rng.pick([west, east]);
  const cellar = rng.pick(cellarCol[cellarCol.length - 1].filter((r) => r !== library));
  cellar.type = 'cellar';
  const pool = rng.shuffle(all.filter((r) => r !== library && r !== cellar));
  const names = ['kitchen', 'meeting', 'study', 'living', 'bedroom', 'bedroom', 'study', 'living', 'bedroom'] as const; // meeting = the dining room
  pool.forEach((r, i) => { r.type = names[i] ?? 'bedroom'; });
  const rooms: PlanRoom[] = [foyer, ...all];

  const open = new Openings(rng);
  const ff = interior(foyer);
  const bal = balcony(ff, 'n', BAL, ['w', 'e'], STAIRS);
  const below = ff.y + BAL + STAIRS + 20; // doors into the foyer go below the staircases
  // The grand front door (double) on the south of the foyer, a back door on the north is the landing's.
  const front = sideEdge(foyer, 's');
  const fd = snap(fx + fw / 2 - DOOR + rng.float(-30, 30));
  open.put(front, fd, fd + DOOR, 'door');
  open.put(front, fd + DOOR, fd + DOOR * 2, 'door');
  for (const side of [west, east]) {
    for (const [ci, [n, s]] of side.entries()) {
      // Each column: its two rooms connect (unless one is the cellar, then from the other side).
      if (n.type !== 'cellar' && s.type !== 'cellar') open.door(n, s);
      const inner = ci === 0 ? foyer : null;
      for (const r of [n, s]) {
        if (inner) {
          if (r.type === 'cellar') continue;
          const e = sharedEdge(r, foyer)!;
          if (!open.add({ ...e, a: Math.max(e.a, below) }, DOOR, 'door', { margin: 20 })) return null;
        } else {
          const prev = side[ci - 1].find((q) => q.y === r.y)!;
          const partner = n === r ? s : n;
          if (r.type === 'cellar' || prev.type === 'cellar' || partner.type === 'cellar' || rng.chance(0.8)) { if (!open.door(r, prev)) return null; }
        }
      }
    }
  }
  // Outside doors: a back door from a wing room, French windows (glass) on the garden side.
  const backSide = rng.pick(all.filter((r) => r.y === y0 && r.type !== 'cellar' && r.type !== 'library'));
  if (backSide) open.outsideDoor(backSide, 'n');
  const sideRoom = rng.pick(east[east.length - 1].filter((r) => r.type !== 'cellar'));
  if (!open.outsideDoor(sideRoom, 'e', 40)) return null;
  const westRoom = rng.pick(west[west.length - 1].filter((r) => r.type !== 'cellar'));
  if (!open.outsideDoor(westRoom, 'w', 40)) return null;
  open.windows(all.filter((r) => r.type !== 'cellar'), house, { every: 200, size: [80, 120] });
  for (let i = 0; i < 2; i++) open.add(front, snap(rng.float(60, 90)), 'window', { margin: WALL + 20, outside: true, name: 'window' });

  // Out the back: the pool with its paved deck, and the pool house.
  const gx0 = x1 + 100, gx1 = width - 200;
  const poolW = snap(Math.min(gx1 - gx0 - 40, rng.float(300, 380))), poolH = snap(rng.float(150, 190));
  const deckW = poolW + 120, deckH = poolH + 120;
  const deck: PlanRoom = { type: 'pool', x: snap(gx0 + (gx1 - gx0 - deckW) / 2), y: snap(y0 + (D - deckH) / 2 + rng.float(-80, 80)), w: deckW, h: deckH };
  const poolBlock: Block = { x: deck.x + 60, y: deck.y + 60, w: poolW, h: poolH, kind: 'low', name: 'pool' };
  const phW = snap(rng.float(240, 300)), phH = snap(rng.float(160, 190));
  const phTop = rng.chance(0.5);
  const ph: Rect = { x: snap(deck.x + deckW / 2 - phW / 2 + rng.float(-40, 40)), y: phTop ? snap(Math.max(80, deck.y - phH - 40)) : snap(Math.min(height - 80 - phH, deck.y + deckH + 40)), w: phW, h: phH };
  const split = ph.x + snap(phW * rng.float(0.55, 0.65));
  const cabana: PlanRoom[] = [
    { type: 'cabin', x: ph.x, y: ph.y, w: split - ph.x, h: phH },
    { type: 'cabin', x: split, y: ph.y, w: ph.x + phW - split, h: phH }, // changing room
  ];
  rooms.push(...cabana);
  if (!open.add(sideEdge(cabana[0], phTop ? 's' : 'n'), DOOR, 'door', { margin: 20, outside: true })) return null;
  if (!open.door(cabana[0], cabana[1], 20)) return null;
  open.add(sideEdge(cabana[0], phTop ? 'n' : 's'), 90, 'window', { margin: 30, outside: true, name: 'window' });

  const spawns: Spawn[] = [
    { x: 120, y: snap(rng.float(y0 + 80, y1 - 80)), angle: 0 },
    { x: width - 110, y: snap(rng.float(y0 + 80, y1 - 80)), angle: Math.PI },
  ];

  const fixed: Block[] = [...bal.rails, poolBlock];
  const carpet: PlanRoom = { type: 'rug', x: fd + 30, y: snap(ff.y + BAL + 50), w: DOOR * 2 - 60, h: snap(ff.y + ff.h - 20 - (ff.y + BAL + 50)) };
  const poolHouse = grow(ph, WALL / 2 + PASS + 10);
  const map = finishBuilding({
    rng, env: 'mansion', width, height, house, rooms, openings: open, spawns, fixed, outdoor: 'grass',
    strong: [cellar],
    floors: [...bal.floors, carpet, deck],
    keepClear: [bal.zone, ...bal.feet, carpet, grow(deck, PASS)],
    mustReach: [...bal.reach, { x: ph.x + 40, y: ph.y + phH / 2 }],
    decorate: (p) => {
      p.furnish(foyer, FOYER);
      for (const r of all) {
        if (r.type === 'library') libraryShelves(p, interior(r));
        else if (r.type === 'cellar') wineRacks(p, interior(r));
        else p.furnish(r, ITEMS[r.type] ?? []);
      }
      p.furnish(cabana[0], [
        { name: 'sofa', kind: 'low', along: 110, depth: 40, at: 'wall' },
        { name: 'bar', kind: 'low', along: 100, depth: 34, at: 'wall', chance: 0.7 },
      ]);
      p.furnish(cabana[1], [{ name: 'vanity', kind: 'low', along: 60, depth: 30, at: 'wall' }]);
      grounds(p, { x: x0, y: y0, w: L, h: D }, deck, poolHouse, spawns, width, height, fd + DOOR);
    },
  });
  if (!map) return null;
  addIndoor(map, (r) => r.type === 'cabin');
  return map;
}

/** Library: rows of tall bookshelves with reading aisles, a reading table. */
function libraryShelves(p: Placer, f: Rect): void {
  const { rng } = p;
  const vertical = f.h >= f.w;
  const depth = 30, aisle = snap(rng.float(70, 90));
  const lenA = vertical ? f.w : f.h, lenB = vertical ? f.h : f.w; // rows run across lenA, step along lenB
  for (let t = 40; t + depth < lenB - 40; t += depth + aisle) {
    // Against one wall or the other, with a walkway past the free end; shorter if a door is in the way.
    const first = rng.chance(0.5);
    let placed = false;
    for (const k of [0.62, 0.5, 0.4]) {
      const shelfLen = snap(lenA * k);
      for (const fromStart of [first, !first]) {
        const off = fromStart ? 0 : lenA - shelfLen;
        const b: Block = vertical
          ? { x: f.x + off, y: f.y + t, w: shelfLen, h: depth, kind: 'crate', name: 'bookshelf' }
          : { x: f.x + t, y: f.y + off, w: depth, h: shelfLen, kind: 'crate', name: 'bookshelf' };
        if (!placed && p.fits(b, f)) { p.add(b); placed = true; }
      }
    }
  }
  placeFree(p, 'reading table', 'low', 90, 50, f);
  placeFree(p, 'armchair', 'low', 44, 44, f);
}

/** Wine cellar: racks of bottles along the walls and in rows. */
function wineRacks(p: Placer, f: Rect): void {
  const { rng } = p;
  for (let i = rng.int(3, 5); i > 0; i--) placeFree(p, 'wine rack', 'crate', snap(rng.float(90, 140)), 28, f);
  p.furnish({ type: 'cellar', ...grow(f, WALL / 2) }, CELLAR);
}

/** The grounds: a fountain and parked cars on the front drive, hedges, statues, loungers by the pool. */
function grounds(p: Placer, house: Rect, deck: Rect, poolHouse: Rect, spawns: Spawn[], width: number, height: number, frontDoorX: number): void {
  const { rng } = p;
  const drive: Rect = { x: 40, y: 40, w: house.x - 80, h: height - 80 };
  const back: Rect = { x: house.x + house.w + 40, y: 40, w: width - house.x - house.w - 80, h: height - 80 };
  const avoid = [grow(deck, PASS), poolHouse];
  p.placeYard('fountain', 'low', 110, 110, { x: drive.x + 60, y: house.y + house.h / 2 - 160, w: drive.w - 120, h: 320 });
  for (let i = rng.int(1, 2); i > 0; i--) p.placeYard('car', 'crate', 60, 130, drive);
  // Front lawn in front of the door: hedges and a statue.
  const lawn: Rect = { x: house.x, y: house.y + house.h + 40, w: house.w, h: height - house.y - house.h - 80 };
  if (lawn.h > 80) {
    for (let i = rng.int(2, 3); i > 0; i--) p.placeYard('hedge', 'low', snap(rng.float(110, 180)), 34, lawn);
    p.placeYard('statue', 'crate', 36, 36, { x: frontDoorX - 120, y: lawn.y, w: 240, h: lawn.h });
  }
  for (let i = rng.int(3, 5); i > 0; i--) placeFree(p, 'hedge', 'low', snap(rng.float(110, 200)), 34, back, avoid);
  for (let i = rng.int(2, 4); i > 0; i--) p.placeYard('tree', 'crate', 40, 40, rng.chance(0.5) ? drive : back);
  // Loungers along the pool deck's edge.
  for (let i = rng.int(2, 3); i > 0; i--) {
    placeFree(p, 'lounger', 'low', 30, 80, { x: deck.x - 60, y: deck.y - 100, w: deck.w + 120, h: deck.h + 200 }, [grow(deck, 6), poolHouse], 40, false);
  }
  for (const s of spawns) {
    const ahead = s.angle === 0 ? 1 : -1;
    p.placeYard('hedge', 'low', 34, 130, { x: s.x + ahead * 150 - 17, y: s.y - 200, w: 34, h: 400 });
  }
}

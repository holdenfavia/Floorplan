import type { Block, MapDef, Spawn } from './map';
import type { Rect } from './types';
import {
  DOOR, PASS, Rng, WALL, Openings, finishBuilding, interior, overlaps, sideEdge, snap, splitEven, withRetries,
  type Item, type Placer, type PlanRoom,
  NORMAL_SIZE, type SizeScale,
} from './genkit';

/**
 * Warehouse generator: one huge open floor.
 *
 *   +---------------+=glass=[]======+-------------------------------+
 *   |               | catwalk office|                               |
 *   |    shelving   +---------------+ catwalk ----------- stairs    |
 *   []   rows       |  |  |  |  |       open floor:          ||  loading
 *   |    |  |  |    |  |  |  |  |       forklifts, pallets       bays (open)
 *   |    |  |  |                         |  |  |  |  shelving       |
 *   +-------[]------+-----[]------+------[]-------+-----------------+
 *   | office        | break room  |  wc  | storage                  |
 *   +---------------+-------------+------+--------------------------+
 *
 * A raised office sits against the north wall with glass looking out over the floor. In front of it a
 * catwalk with railings runs along the wall to a staircase: from up there you can see (and shoot) over
 * the floor, but the only way up or down is the stairs. Tall shelving racks stop bullets and block sight.
 */

const CAT = 84; // catwalk width
const STAIRS = 120; // stairs length

export function generateWarehouse(seed: number, size: SizeScale = NORMAL_SIZE): MapDef {
  return withRetries(seed, (s) => tryWarehouse(s, size), 'warehouse');
}

const OFFICE: Item[] = [
  { name: 'office desk', kind: 'low', along: 110, depth: 50, at: 'wall', count: [1, 2] },
  { name: 'filing cabinet', kind: 'crate', along: 40, depth: 30, at: 'wall', count: [1, 2] },
  { name: 'boxes', kind: 'crate', along: 44, depth: 44, at: 'center', chance: 0.4 },
];
const BREAKROOM: Item[] = [
  { name: 'counter', kind: 'low', along: 140, depth: 34, at: 'wall' },
  { name: 'fridge', kind: 'crate', along: 44, depth: 40, at: 'wall' },
  { name: 'vending machine', kind: 'crate', along: 50, depth: 40, at: 'wall', chance: 0.7 },
  { name: 'dining table', kind: 'low', along: 90, depth: 60, at: 'center' },
  { name: 'lockers', kind: 'crate', along: 120, depth: 30, at: 'wall', chance: 0.6 },
];
const RESTROOM: Item[] = [
  { name: 'vanity', kind: 'low', along: 80, depth: 30, at: 'wall' },
  { name: 'stalls', kind: 'crate', along: 110, depth: 50, at: 'wall', chance: 0.7 },
];
const STORAGE: Item[] = [
  { name: 'shelving', kind: 'crate', along: 160, depth: 40, at: 'wall', count: [1, 2] },
  { name: 'crates', kind: 'crate', along: 50, depth: 50, at: 'center', count: [1, 2] },
  { name: 'barrels', kind: 'crate', along: 50, depth: 50, at: 'wall', chance: 0.6 },
  { name: 'tool chest', kind: 'crate', along: 60, depth: 34, at: 'wall', chance: 0.6 },
];

function tryWarehouse(seed: number, size: SizeScale): MapDef | null {
  const rng = new Rng(seed);
  const L = snap(Math.max(1140, rng.float(1900, 2200) * size.len)), D = snap(Math.max(900, rng.float(1120, 1300) * size.depth)); // floor: smallest that still lays out
  const yardX = snap(400 * size.yard), yardY = snap(240 * size.yard);
  const width = L + yardX * 2, height = D + yardY * 2;
  const x0 = yardX, y0 = yardY, x1 = x0 + L, y1 = y0 + D;
  const house: Rect = { x: x0, y: y0, w: L, h: D };

  const yS = y1 - snap(rng.float(220, 260)); // main floor | small rooms
  const main: PlanRoom = { type: 'warehouse', x: x0, y: y0, w: L, h: yS - y0 };
  const strip = splitEven(rng, x0, x1, 260, 520).map((s): PlanRoom => ({ type: 'warehouse', x: s.a, y: yS, w: s.b - s.a, h: y1 - yS }));
  if (strip.length < 4) return null;
  const bySize = [...strip].sort((p, q) => p.w - q.w);
  bySize[0].type = 'bathroom';
  bySize[1].type = 'breakroom';
  bySize[2].type = 'office';

  // The catwalk office: against the north wall, somewhere in the middle third.
  const ow = snap(rng.float(300, 380)), od = snap(rng.float(190, 220));
  const ox = snap(x0 + L * rng.float(0.3, 0.55));
  const office: PlanRoom = { type: 'office', x: ox, y: y0, w: ow, h: od };
  const rooms = [main, ...strip, office];

  // The catwalk runs along the front of the office, with stairs down at one end.
  const catY = y0 + od + WALL / 2;
  const toEast = rng.chance(0.5);
  const catA = ox - WALL / 2, catB = ox + ow + WALL / 2;
  const catwalk: PlanRoom = { type: 'catwalk', x: catA, y: catY, w: catB - catA, h: CAT };
  const stairX = toEast ? catB - CAT : catA;
  const stairs: PlanRoom = { type: 'stairwell', x: stairX, y: catY + CAT, w: CAT, h: STAIRS };
  const RAIL = 8;
  const railY = catY + CAT - RAIL;
  // Railings: along the front (leaving the top of the stairs open), across both ends, and down both sides of the stairs.
  const fixed: Block[] = [
    toEast ? { x: catA, y: railY, w: stairX - catA, h: RAIL, kind: 'low', name: 'rail' }
      : { x: stairX + CAT, y: railY, w: catB - stairX - CAT, h: RAIL, kind: 'low', name: 'rail' },
    { x: catA, y: catY, w: RAIL, h: toEast ? CAT : CAT + STAIRS - 10, kind: 'low', name: 'rail' },
    { x: catB - RAIL, y: catY, w: RAIL, h: toEast ? CAT + STAIRS - 10 : CAT, kind: 'low', name: 'rail' },
    { x: toEast ? stairX : stairX + CAT - RAIL, y: catY + CAT, w: RAIL, h: STAIRS - 10, kind: 'low', name: 'rail' },
  ];

  const open = new Openings(rng);
  // The office door opens onto the catwalk; the rest of its front is glass.
  const front = sideEdge(office, 's');
  open.add(front, DOOR, 'door', { margin: 30 });
  open.glass(front);
  // Small rooms open onto the main floor.
  for (const r of strip) if (!open.door(r, main, 40)) return null;
  for (let i = 0; i + 1 < strip.length; i++) if (rng.chance(0.25) && strip[i].type !== 'bathroom' && strip[i + 1].type !== 'bathroom') open.door(strip[i], strip[i + 1]);
  // Personnel doors on the west, loading bays (open roller doors) on the east, a door or two on the long walls.
  const westWall = { axis: 'v' as const, at: x0, a: y0, b: yS };
  if (!open.add(westWall, DOOR, 'door', { margin: 80, outside: true })) return null;
  if (rng.chance(0.6)) open.add(westWall, DOOR, 'door', { margin: 80, outside: true });
  if (rng.chance(0.5)) open.add(westWall, 130, 'open', { margin: 80, outside: true, startsOpen: true, name: 'bay' });
  const eastWall = { axis: 'v' as const, at: x1, a: y0, b: yS };
  const bays = rng.int(2, 3);
  for (let i = 0; i < bays; i++) {
    const seg = { ...eastWall, a: eastWall.a + ((eastWall.b - eastWall.a) * i) / bays, b: eastWall.a + ((eastWall.b - eastWall.a) * (i + 1)) / bays };
    open.add(seg, 130, 'open', { margin: 40, outside: true, startsOpen: true, name: 'bay' });
  }
  open.add(eastWall, DOOR, 'door', { margin: 40, outside: true });
  const outsideStrip = strip.filter((r) => r.type !== 'bathroom');
  open.outsideDoor(rng.pick(outsideStrip), 's');
  if (rng.chance(0.5)) {
    const northWall = { axis: 'h' as const, at: y0, a: x0, b: x1 };
    const nw = rng.chance(0.5) ? { ...northWall, b: catA - 60 } : { ...northWall, a: catB + 60 };
    if (nw.b - nw.a > 200) open.add(nw, DOOR, 'door', { margin: 60, outside: true });
  }
  // High windows here and there.
  for (const side of ['n'] as const) {
    const e = sideEdge(main, side);
    for (let i = rng.int(2, 4); i > 0; i--) open.add({ ...e, a: e.a, b: e.b }, snap(rng.float(80, 120)), 'window', { margin: 60, outside: true, name: 'window', gap: 120 });
  }
  open.windows(strip, house, { skip: ['warehouse'] });

  const spawns: Spawn[] = [
    { x: 120, y: snap(rng.float(y0 + 80, yS - 80)), angle: 0 },
    { x: width - 120, y: snap(rng.float(y0 + 80, yS - 80)), angle: Math.PI },
  ];

  // Keep the catwalk, the stairs and the bottom of the stairs clear of floor clutter.
  const stairFoot: Rect = { x: stairX - 40, y: catY + CAT + STAIRS - 20, w: CAT + 80, h: 90 };
  const catZone: Rect = { x: catA - PASS, y: y0, w: catB - catA + PASS * 2, h: od + CAT + STAIRS };

  return finishBuilding({
    rng, env: 'warehouse', width, height, house, rooms, openings: open, spawns, fixed,
    floors: [catwalk, stairs],
    keepClear: [stairFoot, catZone],
    mustReach: [{ x: stairX + CAT / 2, y: catY + CAT / 2 }, { x: stairX + CAT / 2, y: catY + CAT + STAIRS + 30 }],
    decorate: (p) => {
      p.furnish(office, [
        { name: 'office desk', kind: 'low', along: 110, depth: 50, at: 'wall', count: [1, 2] },
        { name: 'filing cabinet', kind: 'crate', along: 40, depth: 30, at: 'wall', count: [1, 2] },
        { name: 'safe', kind: 'crate', along: 40, depth: 40, at: 'wall', chance: 0.4 },
      ]);
      for (const r of strip) {
        if (r.type === 'office') p.furnish(r, OFFICE);
        else if (r.type === 'breakroom') p.furnish(r, BREAKROOM);
        else if (r.type === 'bathroom') p.furnish(r, RESTROOM);
        else p.furnish(r, STORAGE);
      }
      floorLayout(p, interior(main), catZone, x0, x1);
      loadingYard(p, spawns, width, height, house);
    },
  });
}

/** Shelving racks in blocks of rows, an open middle, forklifts, pallets and crates. */
function floorLayout(p: Placer, f: Rect, catZone: Rect, x0: number, x1: number): void {
  const { rng } = p;
  const L = x1 - x0;
  // Two blocks of racks, one each side of the open middle; the open middle wanders a bit.
  const midA = f.x + L * rng.float(0.38, 0.45), midB = f.x + L * rng.float(0.56, 0.64);
  const blocks: Rect[] = [
    { x: f.x + 150, y: f.y + 40, w: midA - f.x - 150, h: f.h - 80 },
    { x: midB, y: f.y + 40, w: f.x + f.w - 170 - midB, h: f.h - 80 },
  ];
  for (const area of blocks) {
    const vertical = rng.chance(0.6);
    const depth = 44, aisle = snap(rng.float(100, 130));
    const cross = snap(rng.float(100, 140)); // a cross aisle cuts each block in two
    if (vertical) {
      for (let x = area.x; x + depth <= area.x + area.w; x += depth + aisle) {
        const cut = area.y + snap(area.h * rng.float(0.35, 0.65));
        for (const [a, b] of [[area.y, cut - cross / 2], [cut + cross / 2, area.y + area.h]]) {
          const rack: Block = { x: snap(x), y: snap(a), w: depth, h: snap(b - a), kind: 'crate', name: 'shelving' };
          if (rack.h >= 120 && !overlaps(rack, catZone) && p.fits(rack, f)) p.add(rack);
        }
      }
    } else {
      for (let y = area.y; y + depth <= area.y + area.h; y += depth + aisle) {
        const cut = area.x + snap(area.w * rng.float(0.35, 0.65));
        for (const [a, b] of [[area.x, cut - cross / 2], [cut + cross / 2, area.x + area.w]]) {
          const rack: Block = { x: snap(a), y: snap(y), w: snap(b - a), h: depth, kind: 'crate', name: 'shelving' };
          if (rack.w >= 120 && !overlaps(rack, catZone) && p.fits(rack, f)) p.add(rack);
        }
      }
    }
  }
  const avoidCat = (b: Rect) => !overlaps(b, catZone);
  const place = (name: string, kind: 'crate' | 'low', w: number, h: number) => {
    for (let i = 0; i < 40; i++) {
      const turn = rng.chance(0.5);
      const bw = turn ? h : w, bh = turn ? w : h;
      const b: Block = { x: snap(rng.float(f.x + PASS, f.x + f.w - bw - PASS)), y: snap(rng.float(f.y + PASS, f.y + f.h - bh - PASS)), w: bw, h: bh, kind, name };
      if (avoidCat(b) && p.fits(b, f)) { p.add(b); return; }
    }
  };
  for (let i = rng.int(2, 3); i > 0; i--) place('forklift', 'crate', 50, 90);
  for (let i = rng.int(3, 5); i > 0; i--) place('pallet', 'low', 60, 50);
  for (let i = rng.int(3, 5); i > 0; i--) place('crates', 'crate', rng.chance(0.5) ? 50 : 100, 50);
  for (let i = rng.int(1, 2); i > 0; i--) place('barrels', 'crate', 50, 50);
  for (let i = rng.int(1, 2); i > 0; i--) place('pallet jack', 'low', 26, 60);
}

/** Outside: trucks and a container in the loading yard, pallets and barrels, cover ahead of each spawn. */
function loadingYard(p: Placer, spawns: Spawn[], width: number, height: number, house: Rect): void {
  const { rng } = p;
  for (const s of spawns) {
    const ahead = s.angle === 0 ? 1 : -1;
    p.placeYard('crates', 'crate', 50, 100, { x: s.x + ahead * 170 - 25, y: s.y - 200, w: 50, h: 400 });
  }
  const westYard: Rect = { x: 0, y: 0, w: house.x, h: height };
  const eastYard: Rect = { x: house.x + house.w, y: 0, w: width - house.x - house.w, h: height };
  const top: Rect = { x: 0, y: 0, w: width, h: house.y };
  const bottom: Rect = { x: 0, y: house.y + house.h, w: width, h: height - house.y - house.h };
  p.placeYard('truck', 'crate', 64, 170, eastYard);
  if (rng.chance(0.6)) p.placeYard('truck', 'crate', 64, 170, westYard);
  p.placeYard('container', 'crate', 240, 60, rng.chance(0.5) ? top : bottom);
  for (let i = rng.int(2, 4); i > 0; i--) p.placeYard('pallet', 'low', 60, 50, rng.chance(0.5) ? westYard : eastYard);
  for (let i = rng.int(1, 2); i > 0; i--) p.placeYard('barrels', 'crate', 50, 50, rng.chance(0.5) ? top : bottom);
  for (let i = rng.int(1, 2); i > 0; i--) p.placeYard('crates', 'crate', 50, 50, rng.chance(0.5) ? top : bottom);
  p.placeYard('dumpster', 'crate', 90, 50, rng.chance(0.5) ? top : bottom);
}

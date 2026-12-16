import type { Block, MapDef, Spawn } from './map';
import type { Rect } from './types';
import {
  DOOR, PASS, Rng, WALL, Openings, addIndoor, balcony, finishBuilding, grow, interior, placeFree, sharedEdge, sideEdge, snap, splitEven, withRetries,
  type Item, type Placer, type PlanRoom,
  NORMAL_SIZE, type SizeScale,
} from './genkit';

/**
 * Prison block generator.
 *
 *    exercise yard (chain-link)        cell block                                 parking
 *   +--------------------+     +------+==|==|==|==|==|==|==|==+------+
 *   |  [tower]           |     | cont |  upper tier cells     | mess |
 *   |   court   weights  |     | rol  |=balcony==============-|      |
 *  Blue  benches       gate   []room []    dayroom: tables      []    []  Orange
 *   |                    |     |      |                       |      |
 *   +--------------------+     | show |  lower tier cells     | off  |
 *                              +------+==|==|==|==|==|==|==|==+------+
 *
 * The cell block: a long dayroom with tables, cells along both sides. The north cells are the upper
 * tier: they open onto a railed walkway reached by stairs at both ends, so you can see down over the
 * whole dayroom from up there. The cells' fronts are bars (see and shoot through, no way through).
 * Blue starts in the fenced exercise yard with a guard tower; Orange by the parking lot.
 */

const CELL = 150; // cell depth
const BAL = 84;
const STAIRS = 120;

export function generatePrison(seed: number, size: SizeScale = NORMAL_SIZE): MapDef {
  return withRetries(seed, (s) => tryPrison(s, size), 'prison');
}

const CELL_ITEMS: Item[] = [
  { name: 'bunk', kind: 'low', along: 90, depth: 40, at: 'wall' },
  { name: 'toilet', kind: 'low', along: 30, depth: 30, at: 'wall', chance: 0.7 },
];
const CONTROL: Item[] = [
  { name: 'control desk', kind: 'low', along: 140, depth: 44, at: 'wall' },
  { name: 'monitors', kind: 'crate', along: 90, depth: 26, at: 'wall', chance: 0.8 },
  { name: 'lockers', kind: 'crate', along: 90, depth: 28, at: 'wall', chance: 0.6 },
  { name: 'gun rack', kind: 'crate', along: 60, depth: 24, at: 'wall', chance: 0.5 },
];
const OFFICE: Item[] = [
  { name: 'office desk', kind: 'low', along: 100, depth: 46, at: 'wall' },
  { name: 'filing cabinet', kind: 'crate', along: 40, depth: 30, at: 'wall', count: [1, 2] },
];
const MESS: Item[] = [
  { name: 'counter', kind: 'low', along: 140, depth: 34, at: 'wall' },
  { name: 'mess table', kind: 'low', along: 120, depth: 50, at: 'center', count: [1, 2] },
];
const SHOWERS: Item[] = [
  { name: 'shower stalls', kind: 'crate', along: 120, depth: 40, at: 'wall' },
  { name: 'vanity', kind: 'low', along: 80, depth: 30, at: 'wall', chance: 0.7 },
];

function tryPrison(seed: number, size: SizeScale): MapDef | null {
  const rng = new Rng(seed);
  const L = snap(Math.max(1200, rng.float(1750, 1950) * size.len)), D = snap(Math.max(820, rng.float(880, 960) * size.depth));
  const yardW = snap(Math.max(420, 560 * size.yard)), eastW = snap(300 * size.yard), yardY = snap(200 * size.yard);
  const width = yardW + L + eastW, height = D + yardY * 2;
  const x0 = yardW, y0 = yardY, x1 = x0 + L, y1 = y0 + D;
  const house: Rect = { x: x0, y: y0, w: L, h: D };

  // End columns: a control room (or mess hall) in the middle with a room above and below.
  const wW = snap(rng.float(220, 260)), eW = snap(rng.float(220, 260));
  const xa = x0 + wW, xb = x1 - eW;
  const dayY0 = y0 + CELL, dayY1 = y1 - CELL;
  const dayroom: PlanRoom = { type: 'dayroom', x: xa, y: dayY0, w: xb - xa, h: dayY1 - dayY0 };
  const ends: PlanRoom[][] = [];
  for (const [a, w, mid, top, bot] of [[x0, wW, 'guard', 'office', 'bathroom'], [xb, eW, 'kitchen', 'office', 'storeroom']] as const) {
    ends.push([
      { type: top, x: a, y: y0, w, h: CELL },
      { type: mid, x: a, y: dayY0, w, h: dayY1 - dayY0 },
      { type: bot, x: a, y: dayY1, w, h: CELL },
    ]);
  }
  const upper = splitEven(rng, xa, xb, 130, 160).map((s): PlanRoom => ({ type: 'cell', x: s.a, y: y0, w: s.b - s.a, h: CELL }));
  const lower = splitEven(rng, xa, xb, 130, 160).map((s): PlanRoom => ({ type: 'cell', x: s.a, y: dayY1, w: s.b - s.a, h: CELL }));
  if (upper.length < 4 || lower.length < 4) return null;

  // Every few cells, one is a utility closet or a guard post instead (no bars).
  const rooms: PlanRoom[] = [dayroom, ...ends.flat(), ...upper, ...lower];
  const open = new Openings(rng);
  const df = interior(dayroom);
  const bal = balcony(df, 'n', BAL, ['w', 'e'], STAIRS);
  // Upper tier: open barred doorways onto the walkway (a swinging door would block it), bars either side.
  for (const c of upper) {
    const e = sharedEdge(c, dayroom)!;
    const a = snap((e.a + e.b) / 2 - 30);
    open.put(e, a, a + 60, 'open');
    open.glass(e, { name: 'bars', endGap: WALL / 2 + 4, doorGap: 4, min: 14 });
  }
  // Lower tier: cell doors onto the dayroom floor, bars either side.
  for (const c of lower) {
    const e = sharedEdge(c, dayroom)!;
    const a = snap((e.a + e.b) / 2 - DOOR / 2 + rng.float(-10, 10));
    open.put(e, a, a + DOOR, 'door', { startsOpen: rng.chance(0.4) });
    open.glass(e, { name: 'bars', endGap: WALL / 2 + 4, doorGap: 4, min: 14 });
  }
  // End columns: the middle room opens onto the dayroom (below the stairs) and outside; the rooms above
  // and below open into the middle room.
  for (const [top, mid, bot] of ends) {
    const e = sharedEdge(mid, dayroom)!;
    if (!open.add({ ...e, a: df.y + BAL + STAIRS + 20 }, DOOR, 'door', { margin: 20 })) return null;
    if (!open.door(top, mid, 20) || !open.door(bot, mid, 20)) return null;
    const outer = mid.x === x0 ? 'w' : 'e';
    if (!open.add(sideEdge(mid, outer), DOOR, 'door', { margin: 60, outside: true })) return null;
    if (rng.chance(0.5)) open.add(sideEdge(rng.chance(0.5) ? top : bot, outer), DOOR, 'door', { margin: 30, outside: true });
  }
  // High barred windows in the outside walls of the cells, and windows in the end rooms.
  for (const c of [...upper, ...lower]) if (rng.chance(0.5)) open.add(sideEdge(c, c.y === y0 ? 'n' : 's'), 40, 'window', { margin: 40, outside: true, name: 'grille' });
  open.windows(ends.flat().filter((r) => r.type !== 'bathroom'), house, { every: 240, size: [60, 90] });

  // The exercise yard: a chain-link fence round it with gates, and a guard tower in a corner.
  const yd: Rect = { x: 60, y: y0 - snap(rng.float(40, 100)), w: x0 - 60 - snap(Math.max(140, 160 * size.yard)), h: D + snap(rng.float(60, 160)) };
  yd.y = Math.max(50, yd.y); yd.h = Math.min(height - 50 - yd.y, yd.h);
  const fixed: Block[] = [...bal.rails];
  const F = 10;
  const fence = (r: Rect) => { if (r.w > 4 && r.h > 4) fixed.push({ ...r, kind: 'window', name: 'chain fence' }); };
  // East side: two gates toward the building. North and south: one gate each.
  const gy1 = snap(rng.float(yd.y + 80, yd.y + yd.h / 2 - 120)), gy2 = snap(rng.float(yd.y + yd.h / 2 + 20, yd.y + yd.h - 180));
  const G = 100;
  fence({ x: yd.x + yd.w - F, y: yd.y, w: F, h: gy1 - yd.y });
  fence({ x: yd.x + yd.w - F, y: gy1 + G, w: F, h: gy2 - gy1 - G });
  fence({ x: yd.x + yd.w - F, y: gy2 + G, w: F, h: yd.y + yd.h - gy2 - G });
  const gx = snap(rng.float(yd.x + 140, yd.x + yd.w - 140 - G));
  for (const y of [yd.y, yd.y + yd.h - F]) {
    fence({ x: yd.x, y, w: gx - yd.x, h: F });
    fence({ x: gx + G, y, w: yd.x + yd.w - gx - G, h: F });
  }
  const tower: PlanRoom = { type: 'guard', x: yd.x + 40, y: rng.chance(0.5) ? yd.y + 40 : yd.y + yd.h - 40 - 120, w: 120, h: 120 };
  rooms.push(tower);
  open.add(sideEdge(tower, 'e'), DOOR, 'door', { margin: 18, outside: true });
  for (const s of ['n', 's', 'w'] as const) open.add(sideEdge(tower, s), 60, 'window', { margin: 24, outside: true, name: 'window' });

  const spawns: Spawn[] = [
    { x: snap(yd.x + yd.w / 2), y: snap(rng.float(y0 + 140, y1 - 140)), angle: 0 },
    { x: width - snap(eastW / 2), y: snap(rng.float(y0 + 140, y1 - 140)), angle: Math.PI },
  ];

  const map = finishBuilding({
    rng, env: 'prison', width, height, house, rooms, openings: open, spawns, fixed,
    floors: bal.floors,
    keepClear: [bal.zone, ...bal.feet, grow(tower, WALL / 2 + PASS + 10),
      { x: yd.x + yd.w - 100, y: gy1 - 20, w: 200, h: G + 40 }, { x: yd.x + yd.w - 100, y: gy2 - 20, w: 200, h: G + 40 },
      { x: gx - 20, y: yd.y - 80, w: G + 40, h: 160 }, { x: gx - 20, y: yd.y + yd.h - 80, w: G + 40, h: 160 }],
    mustReach: [...bal.reach, { x: tower.x + tower.w / 2, y: tower.y + tower.h / 2 }],
    yardMargin: PASS + 30,
    decorate: (p) => {
      for (const c of [...upper, ...lower]) p.furnish(c, CELL_ITEMS);
      for (const [top, mid, bot] of ends) {
        for (const r of [top, mid, bot]) {
          if (r.type === 'guard') p.furnish(r, CONTROL);
          else if (r.type === 'kitchen') p.furnish(r, MESS);
          else if (r.type === 'office') p.furnish(r, OFFICE);
          else if (r.type === 'bathroom') p.furnish(r, SHOWERS);
          else p.furnish(r, [{ name: 'shelving', kind: 'crate', along: 120, depth: 34, at: 'wall', count: [1, 2] }, { name: 'laundry cart', kind: 'low', along: 50, depth: 40, at: 'center', chance: 0.7 }]);
        }
      }
      dayroomProps(p, { x: df.x + BAL + 20, y: df.y + BAL + 30, w: df.w - (BAL + 20) * 2, h: df.h - BAL - 30 - 60 });
      p.furnish(tower, [{ name: 'searchlight', kind: 'low', along: 34, depth: 34, at: 'wall' }]);
      yardProps(p, grow(yd, -(F + PASS)), grow(tower, WALL / 2 + PASS + 10), spawns, width, height);
    },
  });
  if (!map) return null;
  addIndoor(map, (r) => r.type === 'guard' && r.w < 120);
  // The tower is concrete: only a shaped charge gets in.
  for (const b of map.blocks) {
    if (b.kind === 'wall' && b.breakable && towerWall(map, b)) { delete b.breakable; b.exterior = true; }
  }
  return map;
}

function towerWall(map: MapDef, b: Rect): boolean {
  const t = map.rooms?.find((r) => r.type === 'guard' && r.w < 120);
  if (!t) return false;
  const o = grow(t, WALL + 1);
  return b.x >= o.x && b.y >= o.y && b.x + b.w <= o.x + o.w && b.y + b.h <= o.y + o.h;
}

/** The dayroom: steel tables with fixed stools in rows, a TV stand. */
function dayroomProps(p: Placer, area: Rect): void {
  const { rng } = p;
  const n = Math.max(3, Math.floor(area.w / 220));
  for (let i = 0; i < n; i++) {
    const cx = area.x + ((i + 0.5) * area.w) / n;
    const cy = area.y + area.h * rng.float(0.3, 0.7);
    const b: Block = { x: snap(cx - 45), y: snap(cy - 35), w: 90, h: 70, kind: 'low', name: 'steel table' };
    if (p.fits(b, area)) p.add(b);
  }
  placeFree(p, 'tv stand', 'crate', 70, 30, area);
}

/** The yard: a basketball hoop, weight benches, picnic tables. Outside the fence: a bus and barriers. */
function yardProps(p: Placer, yard: Rect, tower: Rect, spawns: Spawn[], width: number, height: number): void {
  const { rng } = p;
  placeFree(p, 'hoop', 'crate', 30, 30, yard, [tower]);
  for (let i = rng.int(1, 2); i > 0; i--) placeFree(p, 'weights', 'low', 80, 40, yard, [tower]);
  for (let i = rng.int(1, 2); i > 0; i--) placeFree(p, 'picnic table', 'low', 90, 60, yard, [tower]);
  const s = spawns[1];
  p.placeYard('barrier', 'low', 26, 130, { x: s.x - 150 - 13, y: s.y - 200, w: 26, h: 400 });
  const east: Rect = { x: width - (width - s.x) * 2, y: 0, w: (width - s.x) * 2, h: height };
  p.placeYard('prison bus', 'crate', 70, 220, east);
  if (rng.chance(0.6)) p.placeYard('car', 'crate', 60, 130, east);
}

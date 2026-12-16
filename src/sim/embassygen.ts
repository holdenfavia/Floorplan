import type { Block, MapDef, Spawn } from './map';
import type { Rect } from './types';
import {
  DOOR, PASS, Rng, WALL, Openings, balcony, finishBuilding, grow, hardenOutline, interior, outlineOf, placeFree, sharedEdge, snap, splitEven, withRetries,
  type Item, type Placer, type PlanRoom,
  NORMAL_SIZE, type SizeScale,
} from './genkit';

/**
 * Embassy generator.
 *
 *            street                                          street
 *      +==========================================================+
 *      ||   garden: hedges, fountain, flagpoles, parked cars      ||
 *      ||        +---------+==balcony===+---------+               ||
 *      ||        | office  |  stairs    | RECORDS |               ||
 *  Blue []      []--hall--[]  grand    []--hall--[]           [] Orange
 *  gate []       | office  |  lobby     | office  |              back gate
 *      ||        +---------+---[][]-----+---------+               ||
 *      ||                                                         ||
 *      +==========================================================+
 *
 * A high wall round a garden with a double gate on Blue's side and a small gate on Orange's. The
 * embassy stands in the middle: a grand lobby with a balcony and a staircase, an office wing on each
 * side, and a records room whose walls can't be breached (only its door gets you in). In Bomb Defuse
 * the records room is always a bomb site. The building's outside walls only give to a shaped charge.
 */

const HALL = 120;
const BAL = 80; // balcony depth
const OUTER = 20; // extra thickness on the outside of the garden wall

export function generateEmbassy(seed: number, size: SizeScale = NORMAL_SIZE): MapDef {
  return withRetries(seed, (s) => tryEmbassy(s, size), 'embassy');
}

const OFFICE: Item[] = [
  { name: 'office desk', kind: 'low', along: 110, depth: 50, at: 'wall' },
  { name: 'filing cabinet', kind: 'crate', along: 40, depth: 30, at: 'wall', count: [1, 2] },
  { name: 'bookshelf', kind: 'crate', along: 90, depth: 26, at: 'wall', chance: 0.6 },
  { name: 'flag stand', kind: 'crate', along: 24, depth: 24, at: 'wall', chance: 0.5 },
  { name: 'plant', kind: 'crate', along: 30, depth: 30, at: 'wall', chance: 0.5 },
  { name: 'sofa', kind: 'low', along: 100, depth: 40, at: 'wall', chance: 0.35 },
];
const MEETING: Item[] = [
  { name: 'meeting table', kind: 'low', along: 160, depth: 70, at: 'center' },
  { name: 'flag stand', kind: 'crate', along: 24, depth: 24, at: 'wall', count: [1, 2] },
  { name: 'plant', kind: 'crate', along: 30, depth: 30, at: 'wall', chance: 0.6 },
];
const RECORDS: Item[] = [
  { name: 'filing cabinet', kind: 'crate', along: 40, depth: 30, at: 'wall', count: [3, 5] },
  { name: 'archive shelves', kind: 'crate', along: 140, depth: 34, at: 'center', count: [1, 2] },
  { name: 'safe', kind: 'crate', along: 44, depth: 44, at: 'wall' },
  { name: 'shredder', kind: 'crate', along: 30, depth: 26, at: 'wall', chance: 0.7 },
];
const RESTROOM: Item[] = [
  { name: 'vanity', kind: 'low', along: 80, depth: 30, at: 'wall' },
];
const LOBBY: Item[] = [
  { name: 'pillar', kind: 'wall', along: 40, depth: 40, at: 'center', count: [2, 2] },
  { name: 'sofa', kind: 'low', along: 110, depth: 40, at: 'center', chance: 0.7 },
  { name: 'planter', kind: 'crate', along: 40, depth: 40, at: 'wall', count: [1, 2] },
  { name: 'flag stand', kind: 'crate', along: 24, depth: 24, at: 'wall', count: [1, 2] },
];

function tryEmbassy(seed: number, size: SizeScale): MapDef | null {
  const rng = new Rng(seed);
  const L = snap(Math.max(1400, rng.float(1850, 2050) * size.len)), D = snap(Math.max(1000, rng.float(1100, 1250) * size.depth));
  const yardX = snap(380 * size.yard), yardY = snap(220 * size.yard);
  const width = L + yardX * 2, height = D + yardY * 2;
  const x0 = yardX, y0 = yardY, x1 = x0 + L, y1 = y0 + D;
  const garden: PlanRoom = { type: 'courtyard', x: x0, y: y0, w: L, h: D };

  // The embassy itself, in the middle of the garden.
  const bw = snap(Math.max(1000, L * rng.float(0.6, 0.66))), bd = snap(Math.max(620, D * rng.float(0.56, 0.62)));
  const bx = x0 + snap((L - bw) / 2 + rng.float(-50, 50)), by = y0 + snap((D - bd) / 2 + rng.float(-30, 30));
  const lw = snap(Math.max(380, Math.min(520, bw * rng.float(0.3, 0.36))));
  const lx = bx + snap((bw - lw) / 2 + rng.float(-40, 40));
  const lobby: PlanRoom = { type: 'lobby', x: lx, y: by, w: lw, h: bd };
  const hallMid = snap(by + bd / 2 + 30 + rng.float(-20, 30)); // a little south: the balcony runs along the north wall
  const yN = hallMid - HALL / 2, yS = hallMid + HALL / 2;
  const wings: { hall: PlanRoom; rooms: PlanRoom[]; outer: 'w' | 'e' }[] = [];
  for (const [a, b, outer] of [[bx, lx, 'w'], [lx + lw, bx + bw, 'e']] as [number, number, 'w' | 'e'][]) {
    const hall: PlanRoom = { type: 'hallway', x: a, y: yN, w: b - a, h: HALL };
    const north = splitEven(rng, a, b, 200, 330).map((s): PlanRoom => ({ type: 'office', x: s.a, y: by, w: s.b - s.a, h: yN - by }));
    const south = splitEven(rng, a, b, 200, 330).map((s): PlanRoom => ({ type: 'office', x: s.a, y: yS, w: s.b - s.a, h: by + bd - yS }));
    wings.push({ hall, rooms: [...north, ...south], outer });
  }
  const wingRooms = wings.flatMap((w) => w.rooms);
  if (wingRooms.length < 6) return null;
  // The records room: a wing room right next to the lobby.
  const records = rng.pick(wingRooms.filter((r) => r.x === lx + lw || r.x + r.w === lx));
  records.type = 'records';
  const rest = wingRooms.filter((r) => r !== records);
  rest.sort((p, q) => p.w * p.h - q.w * q.h)[0].type = 'bathroom';
  rng.pick(rest.filter((r) => r.type === 'office')).type = 'meeting';
  const rooms: PlanRoom[] = [garden, lobby, ...wings.map((w) => w.hall), ...wingRooms];

  const open = new Openings(rng);
  // The lobby: a grand double door out front (south), doors into both wing hallways.
  const front = { axis: 'h' as const, at: by + bd, a: lx, b: lx + lw };
  const fd = snap(lx + lw / 2 - DOOR + rng.float(-40, 40));
  open.put(front, fd, fd + DOOR, 'door');
  open.put(front, fd + DOOR, fd + DOOR * 2, 'door');
  for (const w of wings) {
    if (!open.add(sharedEdge(lobby, w.hall)!, DOOR, 'door', { margin: 16 })) return null;
    // A side door out to the garden at the far end of each wing hallway.
    if (!open.add({ axis: 'v', at: w.outer === 'w' ? bx : bx + bw, a: yN, b: yS }, DOOR, 'door', { margin: 16, outside: true })) return null;
    for (const r of w.rooms) if (!open.door(r, w.hall, r === records ? 24 : undefined)) return null;
    const north = w.rooms.filter((r) => r.y === by), south = w.rooms.filter((r) => r.y !== by);
    for (const strip of [north, south]) {
      for (let i = 0; i + 1 < strip.length; i++) {
        if (strip[i] !== records && strip[i + 1] !== records && rng.chance(0.3)) open.door(strip[i], strip[i + 1]);
      }
    }
  }
  // A back door from one of the offices to the garden, sometimes.
  const backs = wingRooms.filter((r) => r.y === by && r !== records && r.type !== 'bathroom');
  if (backs.length && rng.chance(0.5)) open.outsideDoor(rng.pick(backs), 'n');
  // Tall windows all round the building (none in the records room).
  for (const r of [lobby, ...wingRooms]) {
    if (r === records) continue;
    for (const side of ['n', 's', 'w', 'e'] as const) {
      const e = side === 'n' ? { axis: 'h' as const, at: r.y, a: r.x, b: r.x + r.w } : side === 's' ? { axis: 'h' as const, at: r.y + r.h, a: r.x, b: r.x + r.w }
        : side === 'w' ? { axis: 'v' as const, at: r.x, a: r.y, b: r.y + r.h } : { axis: 'v' as const, at: r.x + r.w, a: r.y, b: r.y + r.h };
      const onBuilding = e.axis === 'h' ? e.at === by || e.at === by + bd : e.at === bx || e.at === bx + bw;
      if (!onBuilding) continue;
      const n = r === lobby ? 2 : r.type === 'bathroom' ? 1 : Math.max(1, Math.floor((e.b - e.a) / 220));
      for (let i = 0; i < n; i++) open.add(e, r.type === 'bathroom' ? 50 : snap(rng.float(70, 100)), 'window', { margin: WALL + 30, outside: true, name: 'window' });
    }
  }

  // Gates in the garden wall: a double gate west, a small one east.
  const ga = snap(rng.float(y0 + 140, y1 - 140 - DOOR * 2));
  const westWall = { axis: 'v' as const, at: x0, a: y0, b: y1 };
  open.put(westWall, ga, ga + DOOR, 'door', { outside: true });
  open.put(westWall, ga + DOOR, ga + DOOR * 2, 'door', { outside: true });
  const gb = snap(rng.float(y0 + 140, y1 - 140 - DOOR));
  open.put({ axis: 'v', at: x1, a: y0, b: y1 }, gb, gb + DOOR, 'door', { outside: true });

  // The balcony over the lobby, with the grand staircase down at one end (or both).
  const lf = interior(lobby);
  const ends: ('w' | 'e')[] = rng.chance(0.4) ? ['w', 'e'] : [rng.chance(0.5) ? 'w' : 'e'];
  const bal = balcony(lf, 'n', BAL, ends, 130);
  if (bal.zone.y + bal.zone.h > yN - 20) return null; // the stairs would land in front of a wing door

  // The garden wall: thick, with pillars at the corners, stopping short of the gates.
  const fixed: Block[] = [...bal.rails];
  const thick = (r: Rect) => fixed.push({ ...r, kind: 'wall', name: 'embassy wall' });
  const o = WALL / 2, FLARE = 60;
  thick({ x: x0 - o - OUTER, y: y0 - o - OUTER, w: L + (o + OUTER) * 2, h: OUTER });
  thick({ x: x0 - o - OUTER, y: y1 + o, w: L + (o + OUTER) * 2, h: OUTER });
  thick({ x: x0 - o - OUTER, y: y0 - o, w: OUTER, h: ga - FLARE - (y0 - o) });
  thick({ x: x0 - o - OUTER, y: ga + DOOR * 2 + FLARE, w: OUTER, h: y1 + o - ga - DOOR * 2 - FLARE });
  thick({ x: x1 + o, y: y0 - o, w: OUTER, h: gb - FLARE - (y0 - o) });
  thick({ x: x1 + o, y: gb + DOOR + FLARE, w: OUTER, h: y1 + o - gb - DOOR - FLARE });

  const spawns: Spawn[] = [
    { x: 120, y: snap(Math.min(height - 160, Math.max(160, ga + DOOR + rng.float(-100, 100)))), angle: 0 },
    { x: width - 120, y: snap(Math.min(height - 160, Math.max(160, gb + DOOR / 2 + rng.float(-100, 100)))), angle: Math.PI },
  ];

  // A red carpet runner from the front door into the lobby.
  const runner: PlanRoom = { type: 'rug', x: fd + 20, y: snap(lf.y + BAL + 40), w: DOOR * 2 - 40, h: snap(lf.y + lf.h - (lf.y + BAL + 40)) };
  const building: Rect = { x: bx, y: by, w: bw, h: bd };
  const map = finishBuilding({
    rng, env: 'embassy', width, height, house: garden, rooms, openings: open, spawns, fixed,
    outdoor: 'street', strong: [records],
    floors: [...bal.floors, runner],
    keepClear: [bal.zone, ...bal.feet, runner,
      { x: x0 - 40, y: ga - 30, w: 240, h: DOOR * 2 + 60 }, { x: x1 - 200, y: gb - 30, w: 240, h: DOOR + 60 }],
    mustReach: bal.reach,
    yardMargin: OUTER + PASS + 40,
    decorate: (p) => {
      p.furnish(lobby, LOBBY);
      for (const r of wingRooms) {
        if (r.type === 'office') p.furnish(r, OFFICE);
        else if (r.type === 'meeting') p.furnish(r, MEETING);
        else if (r.type === 'records') p.furnish(r, RECORDS);
        else if (r.type === 'bathroom') p.furnish(r, RESTROOM);
      }
      for (const w of wings) p.furnish(w.hall, [{ name: 'plant', kind: 'crate', along: 30, depth: 30, at: 'wall', count: [1, 2] }]);
      gardenProps(p, interior(garden), grow(building, WALL / 2 + PASS + 20), fd, by + bd);
      streetOutside(p, spawns, width, height);
    },
  });
  if (!map) return null;
  // The garden wall (the outline of the garden): name it so it's drawn as stone and railings.
  const g = outlineOf(map, (r) => r.type === 'courtyard');
  const bld = outlineOf(map, (r) => r.type !== 'courtyard' && r.type !== 'rug' && r.type !== 'catwalk' && r.type !== 'stairwell');
  if (bld) hardenOutline(map, bld);
  if (g) for (const b of map.blocks) {
    if (b.kind !== 'wall' || b.name) continue;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const onG = (b.h > b.w && (Math.abs(cx - g.x) < 2 || Math.abs(cx - g.x - g.w) < 2)) || (b.w > b.h && (Math.abs(cy - g.y) < 2 || Math.abs(cy - g.y - g.h) < 2));
    if (onG) { b.name = 'embassy wall'; delete b.exterior; delete b.breakable; }
  }
  return map;
}

/** The garden: a fountain on the front lawn, hedges, flagpoles by the door, cars on the drive. */
function gardenProps(p: Placer, area: Rect, building: Rect, frontDoorX: number, frontY: number): void {
  const { rng } = p;
  const avoid = [building];
  // The fountain out front, in line with the door.
  const fz: Rect = { x: frontDoorX - 40, y: frontY + 120, w: DOOR * 2 + 80, h: Math.max(130, area.y + area.h - frontY - 140) };
  placeFree(p, 'fountain', 'low', 110, 110, fz, avoid, 40, false);
  // Flagpoles either side of the front steps.
  p.place('flagpole', 'crate', 20, 20, { x: frontDoorX - 90, y: frontY + 40, w: 60, h: 60 });
  p.place('flagpole', 'crate', 20, 20, { x: frontDoorX + DOOR * 2 + 30, y: frontY + 40, w: 60, h: 60 });
  for (let i = rng.int(4, 6); i > 0; i--) placeFree(p, 'hedge', 'low', snap(rng.float(110, 200)), 34, area, avoid);
  for (let i = rng.int(2, 3); i > 0; i--) placeFree(p, 'tree', 'crate', 40, 40, area, avoid);
  for (let i = rng.int(1, 2); i > 0; i--) placeFree(p, 'car', 'crate', 60, 130, area, avoid);
  for (let i = rng.int(2, 3); i > 0; i--) placeFree(p, 'planter', 'crate', 40, 40, area, avoid);
  placeFree(p, 'bench', 'low', 30, 90, area, avoid);
}

/** Outside the wall: barriers ahead of each spawn, parked cars and planters along the street. */
function streetOutside(p: Placer, spawns: Spawn[], width: number, height: number): void {
  const { rng } = p;
  for (const s of spawns) {
    const ahead = s.angle === 0 ? 1 : -1;
    p.placeYard('barrier', 'low', 26, 130, { x: s.x + ahead * 150 - 13, y: s.y - 200, w: 26, h: 400 });
  }
  const whole = { x: 0, y: 0, w: width, h: height };
  for (let i = rng.int(2, 3); i > 0; i--) p.placeYard('car', 'crate', 130, 60, whole);
  for (let i = rng.int(1, 3); i > 0; i--) p.placeYard('planter', 'crate', 40, 40, whole);
}

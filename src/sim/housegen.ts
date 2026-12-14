import type { Block, BlockKind, DoorDef, MapDef, Room, RoomType, Spawn } from './map';
import type { Rect } from './types';
import {
  BORDER, DOOR, NORMAL_SIZE, PASS, WALL, Rng, type SizeScale, buildWalls, furnish, grow, inside, interior, mirror, overlaps,
  allReachable, reachPoints, sharedEdge, sideEdge, snap, type Edge, type Item, type Opening, type OpeningKind, type PlanRoom, type Side,
} from './genkit';

export { allReachable } from './genkit';

/**
 * Random house generator. generateHouse(seed) always builds the same house for the same seed,
 * so the server only has to pick a number and send the result to everyone.
 *
 * How a house is laid out (before it is randomly mirrored):
 *
 *   +-----------+-------+--------+------+
 *   |  kitchen  |  bed  |  bath  |      |
 *   |-----  ----+--[]---+---[]---+      |      west yard: Blue spawn
 *   |           |    hallway     [] end |      east yard: Orange spawn
 *   |  living   +--[]----------[]+ room |
 *   |           |  bedroom | study|     |      [] = door, gaps = open archways
 *   +-----------+----------+------+-----+
 *
 * The west part is the open living area (living room + kitchen), the east part is a hallway with
 * rooms on both sides, and sometimes a big room across the far end. Every room gets a door, outside
 * walls get windows, and rooms get furniture that fits their type. At the end a flood fill checks that
 * every room can be reached from both spawns; furniture that blocks a path is taken away.
 */

const HALL = 130; // hallway width (wall centre to wall centre)

/** big: the training range's house. Longer and deeper (more rooms down the hallway),
 *  with a narrow yard and no border walls, because it gets dropped into a bigger map. */
export interface HouseOptions { big?: boolean; size?: SizeScale }

/** Makes a house from a seed (any whole number). */
export function generateHouse(seed: number, opts: HouseOptions = {}): MapDef {
  // A few seeds make a house that fails the checks; the next seed along is just as random.
  for (let attempt = 0; attempt < 20; attempt++) {
    const map = tryHouse((seed + attempt * 7919) >>> 0, opts);
    if (map) return { ...map, seed, env: 'house' };
  }
  throw new Error(`Could not generate a house for seed ${seed}`);
}

/** A random seed for the next house. */
export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

// --- One attempt at a house ----------------------------------------------------------------

function tryHouse(seed: number, opts: HouseOptions): MapDef | null {
  const rng = new Rng(seed);
  const big = !!opts.big;
  const size = opts.size ?? NORMAL_SIZE;

  // Footprint and yard.
  const L = big ? snap(rng.float(1650, 1850)) : snap(rng.float(1150, 1450) * size.len); // house length (west to east)
  const D = big ? snap(rng.float(960, 1080)) : snap(rng.float(740, 900) * size.depth); // house depth (north to south)
  const yardX = big ? 150 : snap(440 * size.yard), yardY = big ? 150 : snap(280 * size.yard);
  const width = L + yardX * 2, height = D + yardY * 2;
  const x0 = yardX, y0 = yardY, x1 = x0 + L, y1 = y0 + D;
  const house: Rect = { x: x0, y: y0, w: L, h: D };

  // Living area in the west, hallway wing in the east.
  const xa = x0 + snap(Math.min(L * rng.float(0.34, 0.44), 640)); // capped: big houses get more hallway rooms, not a giant living room
  const hallMid = snap(y0 + D / 2 + rng.float(-50, 50));
  const yN = hallMid - HALL / 2, yS = hallMid + HALL / 2;
  const hasEndRoom = rng.chance(0.4);
  const xc = hasEndRoom ? x1 - snap(rng.float(260, 330)) : x1;

  // The kitchen sits on the smaller side of the hallway line, the living room on the bigger side,
  // so the hallway always opens straight into the living room.
  const kitchenNorth = rng.chance(0.5);
  const kitchen: PlanRoom = kitchenNorth
    ? { type: 'kitchen', x: x0, y: y0, w: xa - x0, h: yN - y0 }
    : { type: 'kitchen', x: x0, y: yS, w: xa - x0, h: y1 - yS };
  const living: PlanRoom = kitchenNorth
    ? { type: 'living', x: x0, y: yN, w: xa - x0, h: y1 - yN }
    : { type: 'living', x: x0, y: y0, w: xa - x0, h: yS - y0 };
  const hall: PlanRoom = { type: 'hallway', x: xa, y: yN, w: xc - xa, h: HALL };

  const wing: PlanRoom[] = [];
  const maxRooms = big ? 4 : Math.max(3, Math.round(3 * size.len)); // bigger sizes: more rooms down the hallway
  const north = splitStrip(rng, xa, xc, maxRooms).map((s) => ({ type: 'bedroom' as RoomType, x: s.a, y: y0, w: s.b - s.a, h: yN - y0 }));
  const south = splitStrip(rng, xa, xc, maxRooms).map((s) => ({ type: 'bedroom' as RoomType, x: s.a, y: yS, w: s.b - s.a, h: y1 - yS }));
  wing.push(...north, ...south);
  const endRoom: PlanRoom | null = hasEndRoom ? { type: 'bedroom', x: xc, y: y0, w: x1 - xc, h: D } : null;
  // Smallest wing room is the bathroom; sometimes another is a study.
  const bySize = [...wing].sort((p, q) => p.w * p.h - q.w * q.h);
  bySize[0].type = 'bathroom';
  if (bySize.length > 2 && rng.chance(0.5)) bySize[1].type = 'study';

  const rooms: PlanRoom[] = [kitchen, living, hall, ...wing, ...(endRoom ? [endRoom] : [])];

  // --- Openings ---
  const openings: Opening[] = [];
  const free = (e: Edge, gap: number) => !openings.some((o) =>
    o.axis === e.axis && o.at === e.at && e.a < o.b + gap && o.a < e.b + gap);
  /** Puts an opening of `size` somewhere along edge e, away from the corners and other openings. */
  const addOpening = (e: Edge, size: number, kind: OpeningKind, opts: { margin?: number; startsOpen?: boolean; outside?: boolean } = {}) => {
    const margin = Math.min(opts.margin ?? WALL + 22, (e.b - e.a - size) / 2);
    const lo = e.a + margin, hi = e.b - margin - size;
    if (hi < lo) return null;
    for (let i = 0; i < 12; i++) {
      const a = Math.round(rng.float(lo, hi));
      const o: Opening = { ...e, a, b: a + size, kind, startsOpen: opts.startsOpen ?? false, outside: opts.outside ?? false };
      if (free(o, kind === 'window' ? 40 : 60)) { openings.push(o); return o; }
    }
    return null;
  };
  const interiorDoor = (p: PlanRoom, q: PlanRoom, margin?: number) => {
    const e = sharedEdge(p, q);
    return e ? addOpening(e, DOOR, 'door', { margin, startsOpen: rng.chance(0.35) }) : null;
  };

  // The hallway opens fully into the living room.
  openings.push({ axis: 'v', at: xa, a: yN + WALL / 2, b: yS - WALL / 2, kind: 'open', startsOpen: true, outside: false });
  // Kitchen to living room: a wide archway.
  addOpening(sharedEdge(kitchen, living)!, snap(rng.float(140, 200)), 'open');
  // Every wing room has a door to the hallway.
  for (const r of wing) if (!interiorDoor(r, hall)) return null;
  if (endRoom && !interiorDoor(endRoom, hall, 20)) return null;
  // A few extra connections make more routes to clear.
  for (const strip of [north, south]) {
    for (let i = 0; i + 1 < strip.length; i++) if (rng.chance(0.2)) interiorDoor(strip[i], strip[i + 1]);
    const firstNeighbour = strip === north ? (kitchenNorth ? kitchen : living) : (kitchenNorth ? living : kitchen);
    if (rng.chance(0.35)) interiorDoor(strip[0], firstNeighbour);
    if (endRoom && rng.chance(0.2)) interiorDoor(strip[strip.length - 1], endRoom);
  }

  // Outside doors. West side (Blue) and east side (Orange) always get one each.
  const outsideDoor = (r: PlanRoom, side: Side, margin?: number) => addOpening(sideEdge(r, side), DOOR, 'door', { margin, outside: true });
  if (!outsideDoor(living, 'w')) return null;
  if (rng.chance(0.5)) outsideDoor(kitchen, 'w');
  if (!(endRoom ? outsideDoor(endRoom, 'e') : outsideDoor(hall, 'e', 20))) return null;
  if (!endRoom && rng.chance(0.5)) outsideDoor(rng.pick([north[north.length - 1], south[south.length - 1]]), 'e');
  // Sometimes a side door on the long walls.
  for (const side of ['n', 's'] as Side[]) {
    if (!rng.chance(0.45)) continue;
    const candidates = rooms.filter((r) => r.type !== 'bathroom' && r.type !== 'hallway' && (side === 'n' ? r.y === y0 : r.y + r.h === y1));
    outsideDoor(rng.pick(candidates), side);
  }
  // Windows in outside walls.
  for (const r of rooms) {
    if (r.type === 'hallway') continue;
    for (const side of ['n', 's', 'w', 'e'] as Side[]) {
      const e = sideEdge(r, side);
      const onOutside = side === 'n' ? r.y === y0 : side === 's' ? r.y + r.h === y1 : side === 'w' ? r.x === x0 : r.x + r.w === x1;
      if (!onOutside) continue;
      const len = e.b - e.a;
      const count = r.type === 'bathroom' ? 1 : Math.max(len >= 200 ? 1 : 0, Math.floor(len / 300));
      for (let i = 0; i < count; i++) {
        addOpening(e, r.type === 'bathroom' ? 50 : snap(rng.float(70, 110)), 'window', { margin: WALL + 30, outside: true });
      }
    }
  }

  // --- Walls ---
  const blocks: Block[] = [];
  const doors: DoorDef[] = [];
  buildWalls(rooms, openings, blocks, doors, house);
  const structural = blocks.length;

  // Map border.
  if (!big) blocks.push(
    { x: 0, y: 0, w: width, h: BORDER, kind: 'wall' }, { x: 0, y: height - BORDER, w: width, h: BORDER, kind: 'wall' },
    { x: 0, y: BORDER, w: BORDER, h: height - BORDER * 2, kind: 'wall' }, { x: width - BORDER, y: BORDER, w: BORDER, h: height - BORDER * 2, kind: 'wall' },
  );

  // Spawns in the yards on opposite sides, facing the house.
  const spawns: Spawn[] = [
    { x: 120, y: snap(rng.float(y0 + 80, y1 - 80)), angle: 0 },
    { x: width - 120, y: snap(rng.float(y0 + 80, y1 - 80)), angle: Math.PI },
  ];

  // Places where nothing may be put: in front of doors and archways, and around spawns.
  const keepClear: Rect[] = [];
  for (const o of openings) {
    if (o.kind === 'window') continue;
    const reach = o.outside ? 130 : 64;
    keepClear.push(o.axis === 'h'
      ? { x: o.a - 12, y: o.at - reach, w: o.b - o.a + 24, h: reach * 2 }
      : { x: o.at - reach, y: o.a - 12, w: reach * 2, h: o.b - o.a + 24 });
  }
  for (const s of spawns) keepClear.push({ x: s.x - 90, y: s.y - 110, w: 180, h: 220 });

  // --- Furniture ---
  const furniture: Block[] = [];
  const fits = (b: Rect, area: Rect) =>
    inside(b, area) && !keepClear.some((k) => overlaps(b, k)) && !furniture.some((f) => overlaps(b, f, PASS));
  for (const r of rooms) furnish(rng, ROOM_ITEMS[r.type] ?? [], interior(r), furniture, fits);

  // --- Yard: cars, hedges, a shed, bins, and some cover near each spawn ---
  const yard: Rect = grow({ x: 0, y: 0, w: width, h: height }, -(BORDER + PASS));
  const nearHouse = grow(house, WALL / 2 + PASS + 30);
  const yardFits = (b: Rect) => fits(b, yard) && !overlaps(b, nearHouse);
  const placeYard = (name: string, kind: BlockKind, w: number, h: number, area: Rect, tries = 40) => {
    for (let i = 0; i < tries; i++) {
      const b: Block = { x: snap(rng.float(area.x, area.x + area.w - w)), y: snap(rng.float(area.y, area.y + area.h - h)), w, h, kind, name };
      if (yardFits(b)) { furniture.push(b); return true; }
    }
    return false;
  };
  for (const s of spawns) {
    // A low garden wall a little ahead of each spawn, so neither team starts in the open.
    const ahead = s.angle === 0 ? 1 : -1;
    const area = { x: s.x + ahead * 170 - 20, y: s.y - 200, w: 40, h: 400 };
    placeYard('garden wall', 'low', 26, snap(rng.float(100, 150)), area);
  }
  const whole = { x: 0, y: 0, w: width, h: height };
  const northYard = { x: 0, y: 0, w: width, h: y0 };
  const southYard = { x: 0, y: y1, w: width, h: height - y1 };
  for (let i = rng.int(1, 2); i > 0; i--) placeYard('car', 'crate', 130, 60, rng.chance(0.5) ? northYard : southYard);
  for (let i = rng.int(2, 4); i > 0; i--) {
    const len = snap(rng.float(120, 220));
    if (rng.chance(0.5)) placeYard('hedge', 'low', len, 28, whole); else placeYard('hedge', 'low', 28, len, whole);
  }
  if (rng.chance(0.5)) placeYard('shed', 'wall', 110, 90, rng.chance(0.5) ? northYard : southYard);
  for (let i = rng.int(1, 2); i > 0; i--) placeYard('bins', 'crate', 34, 34, whole);
  for (let i = rng.int(1, 3); i > 0; i--) placeYard('fence', 'low', snap(rng.float(80, 140)), 20, rng.chance(0.5) ? northYard : southYard);
  // Solid yard cover (stops bullets): stacked crates, oil drums, a wood pile, and a pallet or two.
  for (let i = rng.int(2, 4); i > 0; i--) placeYard('crates', 'crate', 50, 50, whole);
  for (let i = rng.int(1, 2); i > 0; i--) placeYard('barrels', 'crate', 50, 50, whole);
  if (rng.chance(0.6)) { if (rng.chance(0.5)) placeYard('woodpile', 'crate', 100, 34, whole); else placeYard('woodpile', 'crate', 34, 100, whole); }
  for (let i = rng.int(0, 2); i > 0; i--) placeYard('pallet', 'low', 60, 50, whole);

  // --- Make sure everything is reachable; drop furniture that blocks the way ---
  const map: MapDef = {
    width, height,
    indoor: [grow(house, WALL / 2)],
    rooms: rooms.map((r): Room => ({ type: r.type, ...interior(r) })),
    blocks: [...blocks, ...furniture],
    doors, spawns,
  };
  const checkPoints = reachPoints(map, openings);
  while (!allReachable(map, checkPoints)) {
    // Remove the most recently placed furniture first (yard items, then room items).
    const last = map.blocks.length - 1;
    if (last < structural + (big ? 0 : 4)) return null; // only walls left and still blocked: try another seed
    map.blocks.splice(last, 1);
  }
  return mirror(map, rng.chance(0.5), rng.chance(0.5));
}

/** Cuts the strip from a to b into 1 to maxRooms rooms, each at least 230 wide. */
function splitStrip(rng: Rng, a: number, b: number, maxRooms = 3): { a: number; b: number }[] {
  const min = 230, len = b - a;
  let n = len >= min * 3 + 60 && rng.chance(0.55) ? 3 : len >= min * 2 ? 2 : 1;
  if (maxRooms >= 4) n = len >= min * 4 + 60 && rng.chance(0.6) ? 4 : len >= min * 3 ? 3 : n; // big houses: more, smaller rooms
  // Large and Gigantic houses: rooms about 260-360 wide, as many as fit.
  if (maxRooms >= 5) n = Math.max(n, Math.min(maxRooms, rng.int(Math.ceil(len / 360), Math.max(Math.ceil(len / 360), Math.floor(len / 260)))));
  const weights = Array.from({ length: n }, () => rng.float(0.5, 1.5));
  const total = weights.reduce((s, w) => s + w, 0);
  const spare = len - min * n;
  const out: { a: number; b: number }[] = [];
  let x = a;
  for (let i = 0; i < n; i++) {
    const end = i === n - 1 ? b : snap(x + min + (spare * weights[i]) / total);
    out.push({ a: x, b: end });
    x = end;
  }
  return out;
}

/** Furniture for each kind of house room (apartments use it too). */
export const ROOM_ITEMS: Partial<Record<RoomType, Item[]>> = {
  living: [
    { name: 'sofa', kind: 'low', along: 130, depth: 44, at: 'wall' },
    { name: 'tv stand', kind: 'low', along: 100, depth: 26, at: 'wall' },
    { name: 'bookshelf', kind: 'crate', along: 90, depth: 26, at: 'wall', chance: 0.7 },
    { name: 'coffee table', kind: 'low', along: 70, depth: 40, at: 'center' },
    { name: 'armchair', kind: 'low', along: 44, depth: 44, at: 'center', chance: 0.6 },
    { name: 'dining table', kind: 'low', along: 110, depth: 70, at: 'center', chance: 0.5 },
    // Solid things to hide behind (they stop bullets): a brick chimney column, a tall shelf
    // standing out into the room as a divider, and moving boxes stacked head high.
    { name: 'chimney', kind: 'wall', along: 40, depth: 40, at: 'center', chance: 0.45 },
    { name: 'shelf divider', kind: 'crate', along: 100, depth: 26, at: 'center', chance: 0.6 },
    { name: 'boxes', kind: 'crate', along: 50, depth: 44, at: 'center', chance: 0.7 },
  ],
  kitchen: [
    { name: 'counter', kind: 'low', along: 180, depth: 34, at: 'wall' },
    { name: 'fridge', kind: 'crate', along: 44, depth: 40, at: 'wall' },
    { name: 'counter', kind: 'low', along: 110, depth: 34, at: 'wall', chance: 0.6 },
    { name: 'island', kind: 'low', along: 110, depth: 54, at: 'center', chance: 0.7 },
    { name: 'pantry', kind: 'crate', along: 50, depth: 44, at: 'wall', chance: 0.6 },
    { name: 'boxes', kind: 'crate', along: 44, depth: 44, at: 'center', chance: 0.4 },
  ],
  bedroom: [
    { name: 'bed', kind: 'low', along: 90, depth: 120, at: 'wall' },
    { name: 'wardrobe', kind: 'crate', along: 90, depth: 32, at: 'wall' },
    { name: 'dresser', kind: 'low', along: 70, depth: 30, at: 'wall', chance: 0.6 },
    { name: 'desk', kind: 'low', along: 80, depth: 40, at: 'wall', chance: 0.35 },
    { name: 'boxes', kind: 'crate', along: 50, depth: 44, at: 'center', chance: 0.55 },
  ],
  study: [
    { name: 'desk', kind: 'low', along: 100, depth: 44, at: 'wall' },
    { name: 'bookshelf', kind: 'crate', along: 100, depth: 26, at: 'wall' },
    { name: 'bookshelf', kind: 'crate', along: 80, depth: 26, at: 'wall', chance: 0.6 },
    { name: 'filing cabinet', kind: 'crate', along: 40, depth: 30, at: 'wall', chance: 0.6 },
    { name: 'boxes', kind: 'crate', along: 44, depth: 44, at: 'center', chance: 0.5 },
  ],
  bathroom: [
    { name: 'bathtub', kind: 'low', along: 110, depth: 50, at: 'wall' },
    { name: 'vanity', kind: 'low', along: 60, depth: 30, at: 'wall' },
    { name: 'cabinet', kind: 'crate', along: 40, depth: 26, at: 'wall', chance: 0.5 },
  ],
  hallway: [
    { name: 'side table', kind: 'low', along: 60, depth: 24, at: 'wall', chance: 0.4 },
    { name: 'boxes', kind: 'crate', along: 44, depth: 36, at: 'wall', chance: 0.35 },
  ],
  concrete: [],
};


import type { Block, BlockKind, DoorDef, MapDef, Room, RoomType, Spawn } from './map';
import { PLAYER } from './tuning';
import type { Rect } from './types';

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

const WALL = 16; // wall thickness
const DOOR = 80; // door width
const GRID = 10;
const PASS = PLAYER.radius * 2 + 10; // the narrowest gap we leave between furniture, so players fit
const BORDER = 24; // thickness of the walls around the whole map
const HALL = 130; // hallway width (wall centre to wall centre)

/** big: the training range's house. Longer and deeper (more rooms down the hallway),
 *  with a narrow yard and no border walls, because it gets dropped into a bigger map. */
export interface HouseOptions { big?: boolean }

/** Makes a house from a seed (any whole number). */
export function generateHouse(seed: number, opts: HouseOptions = {}): MapDef {
  // A few seeds make a house that fails the checks; the next seed along is just as random.
  for (let attempt = 0; attempt < 20; attempt++) {
    const map = tryHouse((seed + attempt * 7919) >>> 0, opts);
    if (map) return { ...map, seed };
  }
  throw new Error(`Could not generate a house for seed ${seed}`);
}

/** A random seed for the next house. */
export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

// --- Random numbers from a seed ------------------------------------------------------

class Rng {
  private a: number;
  constructor(seed: number) { this.a = seed >>> 0; }
  /** 0 <= n < 1 (mulberry32) */
  next(): number {
    this.a = (this.a + 0x6d2b79f5) | 0;
    let t = Math.imul(this.a ^ (this.a >>> 15), 1 | this.a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  float(lo: number, hi: number): number { return lo + (hi - lo) * this.next(); }
  int(lo: number, hi: number): number { return Math.floor(this.float(lo, hi + 1)); }
  chance(p: number): boolean { return this.next() < p; }
  pick<T>(items: T[]): T { return items[Math.floor(this.next() * items.length)]; }
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }
}

const snap = (v: number) => Math.round(v / GRID) * GRID;

// --- Rooms and the openings in their walls ----------------------------------------------

/** A room measured on its wall centre lines (neighbouring rooms share an edge exactly). */
interface PlanRoom extends Rect { type: RoomType }

/** A straight piece of wall line. axis 'h' = horizontal line at y = at, from x = a to b. */
interface Edge { axis: 'h' | 'v'; at: number; a: number; b: number }
type OpeningKind = 'door' | 'open' | 'window';
interface Opening extends Edge { kind: OpeningKind; startsOpen: boolean; outside: boolean }

/** The wall line two rooms share, if they touch. */
function sharedEdge(p: Rect, q: Rect): Edge | null {
  if (p.x + p.w === q.x || q.x + q.w === p.x) {
    const at = p.x + p.w === q.x ? q.x : p.x;
    const a = Math.max(p.y, q.y), b = Math.min(p.y + p.h, q.y + q.h);
    if (b > a) return { axis: 'v', at, a, b };
  }
  if (p.y + p.h === q.y || q.y + q.h === p.y) {
    const at = p.y + p.h === q.y ? q.y : p.y;
    const a = Math.max(p.x, q.x), b = Math.min(p.x + p.w, q.x + q.w);
    if (b > a) return { axis: 'h', at, a, b };
  }
  return null;
}

type Side = 'n' | 's' | 'w' | 'e';
function sideEdge(r: Rect, side: Side): Edge {
  switch (side) {
    case 'n': return { axis: 'h', at: r.y, a: r.x, b: r.x + r.w };
    case 's': return { axis: 'h', at: r.y + r.h, a: r.x, b: r.x + r.w };
    case 'w': return { axis: 'v', at: r.x, a: r.y, b: r.y + r.h };
    case 'e': return { axis: 'v', at: r.x + r.w, a: r.y, b: r.y + r.h };
  }
}

/** The rectangle an opening (or a wall piece) takes up. */
function edgeRect(axis: 'h' | 'v', at: number, a: number, b: number): Rect {
  return axis === 'h'
    ? { x: a, y: at - WALL / 2, w: b - a, h: WALL }
    : { x: at - WALL / 2, y: a, w: WALL, h: b - a };
}

const overlaps = (p: Rect, q: Rect, gap = 0) =>
  p.x < q.x + q.w + gap && q.x < p.x + p.w + gap && p.y < q.y + q.h + gap && q.y < p.y + p.h + gap;

const inside = (p: Rect, outer: Rect) =>
  p.x >= outer.x && p.y >= outer.y && p.x + p.w <= outer.x + outer.w && p.y + p.h <= outer.y + outer.h;

const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + by * 2, h: r.h + by * 2 });

/** The floor inside a room's walls. */
const interior = (r: Rect): Rect => grow(r, -WALL / 2);

// --- One attempt at a house ----------------------------------------------------------------

function tryHouse(seed: number, opts: HouseOptions): MapDef | null {
  const rng = new Rng(seed);
  const big = !!opts.big;

  // Footprint and yard.
  const L = big ? snap(rng.float(1650, 1850)) : snap(rng.float(1150, 1450)); // house length (west to east)
  const D = big ? snap(rng.float(960, 1080)) : snap(rng.float(740, 900)); // house depth (north to south)
  const yardX = big ? 150 : 440, yardY = big ? 150 : 280;
  const width = L + yardX * 2, height = D + yardY * 2;
  const x0 = yardX, y0 = yardY, x1 = x0 + L, y1 = y0 + D;
  const house: Rect = { x: x0, y: y0, w: L, h: D };

  // Living area in the west, hallway wing in the east.
  const xa = x0 + snap(L * rng.float(0.34, 0.44));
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
  const maxRooms = big ? 4 : 3;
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
  for (const r of rooms) furnish(rng, r, interior(r), furniture, fits);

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

/** Turns room outlines into wall blocks, leaving gaps for openings (doors and windows fill theirs).
 *  Inside walls (not on the house's outline) are drywall: a breaching charge can blow a hole through them. */
function buildWalls(rooms: PlanRoom[], openings: Opening[], blocks: Block[], doors: DoorDef[], house: Rect): void {
  const lines = new Map<string, { axis: 'h' | 'v'; at: number; spans: [number, number][] }>();
  for (const r of rooms) {
    for (const side of ['n', 's', 'w', 'e'] as Side[]) {
      const e = sideEdge(r, side);
      const key = `${e.axis}${e.at}`;
      if (!lines.has(key)) lines.set(key, { axis: e.axis, at: e.at, spans: [] });
      lines.get(key)!.spans.push([e.a, e.b]);
    }
  }
  for (const { axis, at, spans } of lines.values()) {
    const outside = axis === 'h' ? at === house.y || at === house.y + house.h : at === house.x || at === house.x + house.w;
    const wall = (r: Rect): Block => (outside ? { ...r, kind: 'wall' } : { ...r, kind: 'wall', breakable: true });
    // Join overlapping pieces of the same wall line.
    spans.sort((p, q) => p[0] - q[0]);
    const merged: [number, number][] = [];
    for (const s of spans) {
      const last = merged[merged.length - 1];
      if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]);
      else merged.push([s[0], s[1]]);
    }
    const holes = openings.filter((o) => o.axis === axis && o.at === at).sort((p, q) => p.a - q.a);
    for (const [a0, b0] of merged) {
      // Stretch half a wall past each end so corners are filled in.
      let a = a0 - WALL / 2;
      const b = b0 + WALL / 2;
      for (const h of holes) {
        if (h.b <= a || h.a >= b) continue;
        if (h.a > a) blocks.push(wall(edgeRect(axis, at, a, h.a)));
        a = Math.max(a, h.b);
      }
      if (b > a) blocks.push(wall(edgeRect(axis, at, a, b)));
    }
  }
  for (const o of openings) {
    const r = edgeRect(o.axis, o.at, o.a, o.b);
    if (o.kind === 'door') doors.push({ ...r, startsOpen: o.startsOpen });
    else if (o.kind === 'window') blocks.push({ ...r, kind: 'window', name: 'window' });
  }
}

// --- Furniture ---------------------------------------------------------------------------

/** along = length against the wall, depth = how far it sticks out. 'center' items stand free. */
interface Item { name: string; kind: BlockKind; along: number; depth: number; at: 'wall' | 'center'; chance?: number }

const ROOM_ITEMS: Record<RoomType, Item[]> = {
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

function furnish(rng: Rng, room: PlanRoom, floor: Rect, out: Block[], fits: (b: Rect, area: Rect) => boolean): void {
  // Free-standing pieces keep a walkway to the walls.
  const middle = grow(floor, -PASS);
  for (const item of ROOM_ITEMS[room.type]) {
    if (item.chance !== undefined && !rng.chance(item.chance)) continue;
    for (let i = 0; i < 30; i++) {
      let b: Rect;
      if (item.at === 'center') {
        const turn = rng.chance(0.5);
        const w = turn ? item.depth : item.along, h = turn ? item.along : item.depth;
        if (middle.w < w || middle.h < h) break;
        b = { x: snap(rng.float(middle.x, middle.x + middle.w - w)), y: snap(rng.float(middle.y, middle.y + middle.h - h)), w, h };
      } else {
        const side = rng.pick(['n', 's', 'w', 'e'] as Side[]);
        const horizontal = side === 'n' || side === 's';
        const w = horizontal ? item.along : item.depth, h = horizontal ? item.depth : item.along;
        if (floor.w < w || floor.h < h) continue;
        const x = side === 'w' ? floor.x : side === 'e' ? floor.x + floor.w - w : snap(rng.float(floor.x, floor.x + floor.w - w));
        const y = side === 'n' ? floor.y : side === 's' ? floor.y + floor.h - h : snap(rng.float(floor.y, floor.y + floor.h - h));
        b = { x, y, w, h };
      }
      if (fits(b, floor)) { out.push({ ...b, kind: item.kind, name: item.name }); break; }
    }
  }
}

// --- Reachability check ----------------------------------------------------------------------

/** Points that must be reachable: both spawns and both sides of every door and archway
 *  (every room has a door, so that covers every room). */
function reachPoints(map: MapDef, openings: Opening[]): { x: number; y: number }[] {
  const pts = map.spawns.map((s) => ({ x: s.x, y: s.y }));
  for (const o of openings) {
    if (o.kind === 'window') continue;
    const mid = (o.a + o.b) / 2, off = 30;
    if (o.axis === 'h') pts.push({ x: mid, y: o.at - off }, { x: mid, y: o.at + off });
    else pts.push({ x: o.at - off, y: mid }, { x: o.at + off, y: mid });
  }
  return pts;
}

/** Flood fills from the first point over the places a player can stand (doors count as open). */
export function allReachable(map: MapDef, points: { x: number; y: number }[]): boolean {
  const cols = Math.ceil(map.width / GRID), rows = Math.ceil(map.height / GRID);
  const blocked = new Uint8Array(cols * rows);
  const r = PLAYER.radius;
  for (const b of map.blocks) {
    const cx0 = Math.max(0, Math.floor((b.x - r) / GRID)), cx1 = Math.min(cols - 1, Math.floor((b.x + b.w + r) / GRID));
    const cy0 = Math.max(0, Math.floor((b.y - r) / GRID)), cy1 = Math.min(rows - 1, Math.floor((b.y + b.h + r) / GRID));
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const px = cx * GRID + GRID / 2, py = cy * GRID + GRID / 2;
        // Blocked if a player's centre here would overlap the block.
        const dx = px - Math.max(b.x, Math.min(px, b.x + b.w)), dy = py - Math.max(b.y, Math.min(py, b.y + b.h));
        if (dx * dx + dy * dy < r * r) blocked[cy * cols + cx] = 1;
      }
    }
  }
  const cell = (p: { x: number; y: number }) => Math.floor(p.y / GRID) * cols + Math.floor(p.x / GRID);
  const seen = new Uint8Array(cols * rows);
  const start = cell(points[0]);
  if (blocked[start]) return false;
  const queue = [start];
  seen[start] = 1;
  while (queue.length) {
    const c = queue.pop()!;
    const cx = c % cols;
    for (const n of [c - 1, c + 1, c - cols, c + cols]) {
      if (n < 0 || n >= cols * rows || seen[n] || blocked[n]) continue;
      if ((n === c - 1 && cx === 0) || (n === c + 1 && cx === cols - 1)) continue;
      seen[n] = 1;
      queue.push(n);
    }
  }
  return points.every((p) => seen[cell(p)] === 1);
}

// --- Mirroring, so the living room and kitchen end up on any side ------------------------------

function mirror(map: MapDef, flipX: boolean, flipY: boolean): MapDef {
  const fx = <T extends Rect>(r: T): T => ({
    ...r,
    x: flipX ? map.width - r.x - r.w : r.x,
    y: flipY ? map.height - r.y - r.h : r.y,
  });
  return {
    ...map,
    indoor: map.indoor.map(fx),
    rooms: map.rooms?.map(fx),
    blocks: map.blocks.map(fx),
    doors: map.doors.map(fx),
    spawns: map.spawns.map((s) => {
      let angle = s.angle;
      if (flipX) angle = Math.PI - angle;
      if (flipY) angle = -angle;
      return {
        x: flipX ? map.width - s.x : s.x,
        y: flipY ? map.height - s.y : s.y,
        angle: Math.atan2(Math.sin(angle), Math.cos(angle)),
      };
    }),
  };
}

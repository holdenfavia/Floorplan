import type { Block, BlockKind, DoorDef, EnvId, MapDef, Room, RoomType, Spawn } from './map';
import { PLAYER } from './tuning';
import type { Rect } from './types';

/**
 * The building kit every map generator shares: seeded random numbers, rooms drawn on wall centre
 * lines, openings (doors, archways, windows, glass) cut into those lines, walls built around the
 * openings, furniture placed so players still fit, a flood fill that checks everything can be
 * reached, and a random mirror at the end.
 *
 * housegen.ts (houses), bankgen.ts, officegen.ts, warehousegen.ts and apartmentgen.ts all use it.
 */

export const WALL = 16; // wall thickness
export const DOOR = 80; // door width
export const GRID = 10;
export const PASS = PLAYER.radius * 2 + 10; // the narrowest gap we leave between furniture, so players fit
export const BORDER = 24; // thickness of the walls around the whole map

// --- Map size ------------------------------------------------------------------------------

/** How much bigger (or smaller) than normal to build a map, picked in the lobby (Tiny .. Gigantic).
 *  len: the building's length (more rooms along it), depth: north to south, yard: the space around it. */
export interface SizeScale { len: number; depth: number; yard: number }
export const NORMAL_SIZE: SizeScale = { len: 1, depth: 1, yard: 1 };

// --- Random numbers from a seed ------------------------------------------------------

export class Rng {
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

export const snap = (v: number) => Math.round(v / GRID) * GRID;

// --- Rooms and the openings in their walls ----------------------------------------------

/** A room measured on its wall centre lines (neighbouring rooms share an edge exactly). */
export interface PlanRoom extends Rect { type: RoomType }

/** A straight piece of wall line. axis 'h' = horizontal line at y = at, from x = a to b. */
export interface Edge { axis: 'h' | 'v'; at: number; a: number; b: number }
export type OpeningKind = 'door' | 'open' | 'window';
/** name: what a window opening is drawn as ('window' in outside walls, 'glass' for office glass walls). */
export interface Opening extends Edge { kind: OpeningKind; startsOpen: boolean; outside: boolean; name?: string }

/** The wall line two rooms share, if they touch. */
export function sharedEdge(p: Rect, q: Rect): Edge | null {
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

export type Side = 'n' | 's' | 'w' | 'e';
export const SIDES: Side[] = ['n', 's', 'w', 'e'];
export function sideEdge(r: Rect, side: Side): Edge {
  switch (side) {
    case 'n': return { axis: 'h', at: r.y, a: r.x, b: r.x + r.w };
    case 's': return { axis: 'h', at: r.y + r.h, a: r.x, b: r.x + r.w };
    case 'w': return { axis: 'v', at: r.x, a: r.y, b: r.y + r.h };
    case 'e': return { axis: 'v', at: r.x + r.w, a: r.y, b: r.y + r.h };
  }
}

/** Is this side of room r on the outline of the building? */
export function onOutline(r: Rect, side: Side, house: Rect): boolean {
  return side === 'n' ? r.y === house.y : side === 's' ? r.y + r.h === house.y + house.h
    : side === 'w' ? r.x === house.x : r.x + r.w === house.x + house.w;
}

/** The rectangle an opening (or a wall piece) takes up. */
export function edgeRect(axis: 'h' | 'v', at: number, a: number, b: number): Rect {
  return axis === 'h'
    ? { x: a, y: at - WALL / 2, w: b - a, h: WALL }
    : { x: at - WALL / 2, y: a, w: WALL, h: b - a };
}

export const overlaps = (p: Rect, q: Rect, gap = 0) =>
  p.x < q.x + q.w + gap && q.x < p.x + p.w + gap && p.y < q.y + q.h + gap && q.y < p.y + p.h + gap;

export const inside = (p: Rect, outer: Rect) =>
  p.x >= outer.x && p.y >= outer.y && p.x + p.w <= outer.x + outer.w && p.y + p.h <= outer.y + outer.h;

export const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + by * 2, h: r.h + by * 2 });

/** The floor inside a room's walls. */
export const interior = (r: Rect): Rect => grow(r, -WALL / 2);

/** Cuts the strip from a to b into rooms between min and max wide (as evenly random as it can). */
export function splitEven(rng: Rng, a: number, b: number, min: number, max: number): { a: number; b: number }[] {
  const len = b - a;
  const lo = Math.max(1, Math.ceil(len / max)), hi = Math.max(lo, Math.floor(len / min));
  const n = rng.int(lo, hi);
  const weights = Array.from({ length: n }, () => rng.float(0.75, 1.25));
  const total = weights.reduce((s, w) => s + w, 0);
  const out: { a: number; b: number }[] = [];
  let x = a;
  for (let i = 0; i < n; i++) {
    const end = i === n - 1 ? b : snap(x + (len * weights[i]) / total);
    out.push({ a: x, b: end });
    x = end;
  }
  return out;
}

/** Collects the openings of one building and keeps them from overlapping. */
export class Openings {
  list: Opening[] = [];
  constructor(private rng: Rng) {}

  free(e: Edge, gap: number): boolean {
    return !this.list.some((o) => o.axis === e.axis && o.at === e.at && e.a < o.b + gap && o.a < e.b + gap);
  }

  /** Puts an opening of `size` somewhere along edge e, away from the corners and other openings. */
  add(e: Edge, size: number, kind: OpeningKind, opts: { margin?: number; startsOpen?: boolean; outside?: boolean; name?: string; gap?: number } = {}): Opening | null {
    const margin = Math.min(opts.margin ?? WALL + 22, (e.b - e.a - size) / 2);
    const lo = e.a + margin, hi = e.b - margin - size;
    if (hi < lo) return null;
    for (let i = 0; i < 12; i++) {
      const a = Math.round(this.rng.float(lo, hi));
      const o: Opening = { ...e, a, b: a + size, kind, startsOpen: opts.startsOpen ?? false, outside: opts.outside ?? false, name: opts.name };
      if (this.free(o, opts.gap ?? (kind === 'window' ? 40 : 60))) { this.list.push(o); return o; }
    }
    return null;
  }

  /** An opening exactly where you say (no randomness, no overlap check). */
  put(e: Edge, a: number, b: number, kind: OpeningKind, opts: { startsOpen?: boolean; outside?: boolean; name?: string } = {}): Opening {
    const o: Opening = { axis: e.axis, at: e.at, a, b, kind, startsOpen: opts.startsOpen ?? kind === 'open', outside: opts.outside ?? false, name: opts.name };
    this.list.push(o);
    return o;
  }

  /** A door in the wall two rooms share. */
  door(p: Rect, q: Rect, margin?: number): Opening | null {
    const e = sharedEdge(p, q);
    return e ? this.add(e, DOOR, 'door', { margin, startsOpen: this.rng.chance(0.35) }) : null;
  }

  /** A door in a room's outside wall. */
  outsideDoor(r: Rect, side: Side, margin?: number): Opening | null {
    return this.add(sideEdge(r, side), DOOR, 'door', { margin, outside: true });
  }

  /** Fills the free parts of edge e with glass panes (see-through, shoot-through, can't walk through). */
  glass(e: Edge, opts: { endGap?: number; doorGap?: number; name?: string; min?: number } = {}): void {
    const endGap = opts.endGap ?? WALL + 14, doorGap = opts.doorGap ?? 14;
    const taken = this.list.filter((o) => o.axis === e.axis && o.at === e.at && o.b > e.a && o.a < e.b).sort((p, q) => p.a - q.a);
    let a = e.a + endGap;
    const pane = (from: number, to: number) => { if (to - from >= (opts.min ?? 40)) this.put(e, from, to, 'window', { name: opts.name ?? 'glass' }); };
    for (const o of taken) {
      pane(a, o.a - doorGap);
      a = Math.max(a, o.b + doorGap);
    }
    pane(a, e.b - endGap);
  }

  /** Windows along the outside walls of these rooms. */
  windows(rooms: PlanRoom[], house: Rect, opts: { skip?: RoomType[]; every?: number; size?: [number, number] } = {}): void {
    const every = opts.every ?? 300;
    const [s0, s1] = opts.size ?? [70, 110];
    for (const r of rooms) {
      if (r.type === 'hallway' || opts.skip?.includes(r.type)) continue;
      for (const side of SIDES) {
        if (!onOutline(r, side, house)) continue;
        const e = sideEdge(r, side);
        const len = e.b - e.a;
        const count = r.type === 'bathroom' ? 1 : Math.max(len >= 200 ? 1 : 0, Math.floor(len / every));
        for (let i = 0; i < count; i++) {
          this.add(e, r.type === 'bathroom' ? 50 : snap(this.rng.float(s0, s1)), 'window', { margin: WALL + 30, outside: true, name: 'window' });
        }
      }
    }
  }
}

/** Turns room outlines into wall blocks, leaving gaps for openings (doors and windows fill theirs).
 *  Inside walls (not on the building's outline) are drywall: a breaching charge can blow a hole through
 *  them, unless they touch one of the `strong` rooms (a bank vault). Outside walls are `exterior`: only a
 *  shaped charge gets through those. */
export function buildWalls(rooms: PlanRoom[], openings: Opening[], blocks: Block[], doors: DoorDef[], house: Rect, strong: Rect[] = []): void {
  const lines = new Map<string, { axis: 'h' | 'v'; at: number; spans: [number, number][] }>();
  for (const r of rooms) {
    for (const side of SIDES) {
      const e = sideEdge(r, side);
      const key = `${e.axis}${e.at}`;
      if (!lines.has(key)) lines.set(key, { axis: e.axis, at: e.at, spans: [] });
      lines.get(key)!.spans.push([e.a, e.b]);
    }
  }
  for (const { axis, at, spans } of lines.values()) {
    const outside = axis === 'h' ? at === house.y || at === house.y + house.h : at === house.x || at === house.x + house.w;
    // A wall piece from a to b along this line: is it one of a strong room's own walls?
    const hard = (a: number, b: number) => strong.some((s) => {
      const mid = (a + b) / 2;
      return axis === 'h' ? (at === s.y || at === s.y + s.h) && mid > s.x && mid < s.x + s.w
        : (at === s.x || at === s.x + s.w) && mid > s.y && mid < s.y + s.h;
    });
    const wall = (a: number, b: number): Block => {
      const r = edgeRect(axis, at, a, b);
      if (hard(a, b)) return { ...r, kind: 'wall' };
      return outside ? { ...r, kind: 'wall', exterior: true } : { ...r, kind: 'wall', breakable: true };
    };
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
      // Strong rooms: split the wall line where it meets them, so only their own walls are hardened.
      const cuts: number[] = [];
      for (const s of strong) {
        if (axis === 'h') cuts.push(s.x - WALL / 2, s.x + s.w + WALL / 2); else cuts.push(s.y - WALL / 2, s.y + s.h + WALL / 2);
      }
      const pieces: [number, number][] = [];
      for (const h of holes) {
        if (h.b <= a || h.a >= b) continue;
        if (h.a > a) pieces.push([a, h.a]);
        a = Math.max(a, h.b);
      }
      if (b > a) pieces.push([a, b]);
      for (const [p0, p1] of pieces) {
        let s = p0;
        for (const c of cuts.filter((c) => c > p0 + 4 && c < p1 - 4).sort((x, y) => x - y)) {
          blocks.push(wall(s, c));
          s = c;
        }
        blocks.push(wall(s, p1));
      }
    }
  }
  for (const o of openings) {
    const r = edgeRect(o.axis, o.at, o.a, o.b);
    if (o.kind === 'door') doors.push({ ...r, startsOpen: o.startsOpen });
    else if (o.kind === 'window') blocks.push({ ...r, kind: 'window', name: o.name ?? 'window' });
  }
}

// --- Furniture ---------------------------------------------------------------------------

/** along = length against the wall, depth = how far it sticks out. 'center' items stand free. */
export interface Item { name: string; kind: BlockKind; along: number; depth: number; at: 'wall' | 'center'; chance?: number; count?: [number, number] }

export type Fits = (b: Rect, area: Rect) => boolean;

/** Puts each item somewhere in the room that fits. */
export function furnish(rng: Rng, items: Item[], floor: Rect, out: Block[], fits: Fits): void {
  // Free-standing pieces keep a walkway to the walls.
  const middle = grow(floor, -PASS);
  for (const item of items) {
    if (item.chance !== undefined && !rng.chance(item.chance)) continue;
    const n = item.count ? rng.int(item.count[0], item.count[1]) : 1;
    for (let k = 0; k < n; k++) {
      for (let i = 0; i < 30; i++) {
        let b: Rect;
        if (item.at === 'center') {
          const turn = rng.chance(0.5);
          const w = turn ? item.depth : item.along, h = turn ? item.along : item.depth;
          if (middle.w < w || middle.h < h) break;
          b = { x: snap(rng.float(middle.x, middle.x + middle.w - w)), y: snap(rng.float(middle.y, middle.y + middle.h - h)), w, h };
        } else {
          const side = rng.pick(SIDES);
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
}

// --- Putting a building together ------------------------------------------------------------

/** What decorate() gets: ways to add furniture and props that never block doors or spawns. */
export interface Placer {
  rng: Rng;
  /** Would this block fit inside area without touching other furniture, doors or spawns? */
  fits: Fits;
  add(b: Block): void;
  /** Tries random spots for a w x h block inside area. */
  place(name: string, kind: BlockKind, w: number, h: number, area: Rect, tries?: number): boolean;
  /** Furnishes a room from a list of items. */
  furnish(room: PlanRoom, items: Item[]): void;
  /** Outdoors: anywhere in the yard, not hugging the building. */
  placeYard(name: string, kind: BlockKind, w: number, h: number, area: Rect, tries?: number): boolean;
}

export interface BuildingPlan {
  rng: Rng;
  env: EnvId;
  width: number;
  height: number;
  house: Rect; // the building's outline (wall centre lines)
  rooms: PlanRoom[];
  openings: Openings;
  spawns: Spawn[];
  border?: boolean; // walls round the map (default true)
  outdoor?: MapDef['outdoor'];
  strong?: Rect[]; // rooms with walls that can't be breached
  fixed?: Block[]; // structural props that are never taken away (teller counters, railings)
  keepClear?: Rect[]; // more places furniture must not go
  mustReach?: { x: number; y: number }[]; // more places that must be reachable from the spawns
  floors?: PlanRoom[]; // floor areas with no walls round them (a catwalk, stairs), drawn over the rooms
  decorate(p: Placer): void;
  yardMargin?: number; // how far yard props stay from the building (default 30 + a player's width)
  entries?: { x: number; y: number }[]; // where Last Stand bots come in, if not round the edge
}

/** Builds walls, furniture and yard, checks everything is reachable, and mirrors at random.
 *  Returns null if this seed doesn't work out (the caller tries the next one). */
export function finishBuilding(plan: BuildingPlan): MapDef | null {
  const { rng, width, height, house, rooms, spawns } = plan;
  const openings = plan.openings.list;
  const blocks: Block[] = [];
  const doors: DoorDef[] = [];
  buildWalls(rooms, openings, blocks, doors, house, plan.strong);
  if (plan.border !== false) blocks.push(
    { x: 0, y: 0, w: width, h: BORDER, kind: 'wall' }, { x: 0, y: height - BORDER, w: width, h: BORDER, kind: 'wall' },
    { x: 0, y: BORDER, w: BORDER, h: height - BORDER * 2, kind: 'wall' }, { x: width - BORDER, y: BORDER, w: BORDER, h: height - BORDER * 2, kind: 'wall' },
  );
  blocks.push(...(plan.fixed ?? []));
  const structural = blocks.length;

  // Places where nothing may be put: in front of doors and archways, and around spawns.
  const keepClear: Rect[] = [...(plan.keepClear ?? [])];
  for (const o of openings) {
    if (o.kind === 'window') continue;
    const reach = o.outside ? 130 : 64;
    keepClear.push(o.axis === 'h'
      ? { x: o.a - 12, y: o.at - reach, w: o.b - o.a + 24, h: reach * 2 }
      : { x: o.at - reach, y: o.a - 12, w: reach * 2, h: o.b - o.a + 24 });
  }
  for (const s of spawns) keepClear.push({ x: s.x - 90, y: s.y - 110, w: 180, h: 220 });

  const furniture: Block[] = [];
  const solid = plan.fixed ?? [];
  const fits: Fits = (b, area) => inside(b, area) && !keepClear.some((k) => overlaps(b, k))
    && !furniture.some((f) => overlaps(b, f, PASS)) && !solid.some((f) => overlaps(b, f, PASS));
  const yard: Rect = grow({ x: 0, y: 0, w: width, h: height }, -(BORDER + PASS));
  const nearHouse = grow(house, WALL / 2 + (plan.yardMargin ?? PASS + 30));
  const placeIn = (test: (b: Rect) => boolean) => (name: string, kind: BlockKind, w: number, h: number, area: Rect, tries = 40) => {
    for (let i = 0; i < tries; i++) {
      const b: Block = { x: snap(rng.float(area.x, area.x + area.w - w)), y: snap(rng.float(area.y, area.y + area.h - h)), w, h, kind, name };
      if (test(b)) { furniture.push(b); return true; }
    }
    return false;
  };
  const placer: Placer = {
    rng, fits,
    add: (b) => { furniture.push(b); },
    place: (name, kind, w, h, area, tries) => placeIn((b) => fits(b, area))(name, kind, w, h, area, tries),
    furnish: (room, items) => furnish(rng, items, interior(room), furniture, fits),
    placeYard: (name, kind, w, h, area, tries) => placeIn((b) => fits(b, yard) && !overlaps(b, nearHouse))(name, kind, w, h, area, tries),
  };
  plan.decorate(placer);

  const map: MapDef = {
    env: plan.env,
    width, height,
    indoor: [grow(house, WALL / 2)],
    rooms: [...rooms.map((r): Room => ({ type: r.type, ...interior(r) })), ...(plan.floors ?? []).map((r): Room => ({ ...r }))],
    blocks: [...blocks, ...furniture],
    doors, spawns,
    outdoor: plan.outdoor,
    entries: plan.entries,
  };
  const checkPoints = [...reachPoints(map, openings), ...(plan.mustReach ?? [])];
  while (!allReachable(map, checkPoints)) {
    const last = map.blocks.length - 1;
    if (last < structural) return null; // only walls left and still blocked: try another seed
    map.blocks.splice(last, 1);
  }
  return mirror(map, rng.chance(0.5), rng.chance(0.5));
}

/** Tries a generator with this seed, then the next seeds along, until one works. */
export function withRetries(seed: number, attempt: (seed: number) => MapDef | null, what: string): MapDef {
  for (let i = 0; i < 20; i++) {
    const map = attempt((seed + i * 7919) >>> 0);
    if (map) return { ...map, seed };
  }
  throw new Error(`Could not generate a ${what} for seed ${seed}`);
}

// --- Reachability check ----------------------------------------------------------------------

/** Points that must be reachable: both spawns and both sides of every door and archway
 *  (every room has a door, so that covers every room). */
export function reachPoints(map: MapDef, openings: Opening[]): { x: number; y: number }[] {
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

// --- Mirroring, so every layout can end up facing any way ------------------------------

export function mirror(map: MapDef, flipX: boolean, flipY: boolean): MapDef {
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
    entries: map.entries?.map((e) => ({ x: flipX ? map.width - e.x : e.x, y: flipY ? map.height - e.y : e.y })),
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

// --- Extras for the embassy, ship, subway, prison, mansion and safe house ----------------------

export const RAIL = 8;

/** A railed walkway (a balcony, a prison's upper tier) along the north or south wall of a room, with
 *  stairs down at one or both ends. Like the warehouse catwalk: a floor with railings on its open edge,
 *  so you can see and shoot over the railing but only get on or off by the stairs.
 *  f is the floor inside the room's walls. */
export function balcony(f: Rect, side: 'n' | 's', depth: number, stairEnds: ('w' | 'e')[], stairLen = 120, span?: { a: number; b: number }) {
  const a = span?.a ?? f.x, b = span?.b ?? f.x + f.w;
  const walkY = side === 'n' ? f.y : f.y + f.h - depth;
  const walk: PlanRoom = { type: 'catwalk', x: a, y: walkY, w: b - a, h: depth };
  const floors: PlanRoom[] = [walk];
  const rails: Block[] = [];
  const railY = side === 'n' ? walkY + depth - RAIL : walkY;
  const stairY = side === 'n' ? walkY + depth : walkY - stairLen;
  const gaps: [number, number][] = [];
  const reach: { x: number; y: number }[] = [{ x: (a + b) / 2, y: walkY + depth / 2 }];
  for (const end of stairEnds) {
    const sx = end === 'w' ? a : b - depth;
    floors.push({ type: 'stairwell', x: sx, y: stairY, w: depth, h: stairLen });
    gaps.push([sx, sx + depth]);
    // The railing down the open side of the stairs (the other side is the wall, or the walkway's end).
    const rx = end === 'w' ? sx + depth - RAIL : sx;
    rails.push({ x: rx, y: side === 'n' ? stairY : stairY + 10, w: RAIL, h: stairLen - 10, kind: 'low', name: 'rail' });
    reach.push({ x: sx + depth / 2, y: side === 'n' ? stairY + stairLen + 30 : stairY - 30 });
  }
  gaps.sort((p, q) => p[0] - q[0]);
  let x = a;
  for (const [g0, g1] of gaps) { if (g0 - x > 4) rails.push({ x, y: railY, w: g0 - x, h: RAIL, kind: 'low', name: 'rail' }); x = Math.max(x, g1); }
  if (b - x > 4) rails.push({ x, y: railY, w: b - x, h: RAIL, kind: 'low', name: 'rail' });
  // Ends that don't reach a wall get a railing across them too.
  if (a > f.x + 1) rails.push({ x: a, y: walkY, w: RAIL, h: depth, kind: 'low', name: 'rail' });
  if (b < f.x + f.w - 1) rails.push({ x: b - RAIL, y: walkY, w: RAIL, h: depth, kind: 'low', name: 'rail' });
  const zone: Rect = { x: a - PASS, y: Math.min(walkY, stairY) - 4, w: b - a + PASS * 2, h: depth + stairLen + 8 };
  // In front of the foot of each stair.
  const feet: Rect[] = stairEnds.map((end) => {
    const sx = end === 'w' ? a : b - depth;
    return { x: sx - 30, y: side === 'n' ? stairY + stairLen - 10 : stairY - 80, w: depth + 60, h: 90 };
  });
  return { floors, rails, zone, feet, reach };
}

/** The outline round a set of rooms in a finished (maybe mirrored) map, on the wall centre lines. */
export function outlineOf(map: MapDef, keep: (r: Room) => boolean): Rect | null {
  const rs = (map.rooms ?? []).filter(keep);
  if (!rs.length) return null;
  const x0 = Math.min(...rs.map((r) => r.x)), y0 = Math.min(...rs.map((r) => r.y));
  const x1 = Math.max(...rs.map((r) => r.x + r.w)), y1 = Math.max(...rs.map((r) => r.y + r.h));
  return grow({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, WALL / 2);
}

/** Wall blocks that run along the outline of rect r. */
export function wallsOn(map: MapDef, r: Rect): Block[] {
  const near = (a: number, b: number) => Math.abs(a - b) < 1.5;
  return map.blocks.filter((b) => {
    if (b.kind !== 'wall') return false;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    if (b.h > b.w) return (near(cx, r.x) || near(cx, r.x + r.w)) && cy > r.y - 10 && cy < r.y + r.h + 10;
    return (near(cy, r.y) || near(cy, r.y + r.h)) && cx > r.x - 10 && cx < r.x + r.w + 10;
  });
}

/** Makes a building that stands inside a walled yard (embassy, prison) have proper outside walls:
 *  a breaching charge won't go through them, a shaped charge will. */
export function hardenOutline(map: MapDef, r: Rect): void {
  for (const b of wallsOn(map, r)) { if (b.breakable) { delete b.breakable; b.exterior = true; } }
}

/** Counts a separate little building (a guard tower, a pool house) as indoors: dark at night, roofed. */
export function addIndoor(map: MapDef, keep: (r: Room) => boolean): void {
  const o = outlineOf(map, keep);
  if (o) map.indoor.push(grow(o, WALL / 2));
}

/** Tries random spots (either way round) for a w x h prop inside area, away from the avoid rects. */
export function placeFree(p: Placer, name: string, kind: BlockKind, w: number, h: number, area: Rect, avoid: Rect[] = [], tries = 50, turn = true): boolean {
  const { rng } = p;
  for (let i = 0; i < tries; i++) {
    const t = turn && rng.chance(0.5);
    const bw = t ? h : w, bh = t ? w : h;
    if (area.w < bw || area.h < bh) continue;
    const b: Block = { x: snap(rng.float(area.x, area.x + area.w - bw)), y: snap(rng.float(area.y, area.y + area.h - bh)), w: bw, h: bh, kind, name };
    if (!avoid.some((q) => overlaps(b, q)) && p.fits(b, area)) { p.add(b); return true; }
  }
  return false;
}

import type { MapDef, Spawn } from './map';
import type { Rect } from './types';
import { streetAndAlley } from './bankgen';
import {
  DOOR, Rng, Openings, finishBuilding, sharedEdge, snap, splitEven, withRetries,
  type Item, type PlanRoom,
  NORMAL_SIZE, type SizeScale,
} from './genkit';

/**
 * Apartment block generator: a narrow shared hallway with small flats on both sides.
 *
 *   +-------+------+---+------+---+-------+------+---+------+-------+
 *   |       | bed  |wc | bed  |wc | stair | bed  |wc | bed  |       |
 *   | entry +--[]--+[]-+--[]--+[]-+  []   +--[]--+[]-+--[]--+ entry |
 *  [] lobby | living   | living   |       | living   | living  | lobby []
 *   |       +----[]----+----[]----+--  ---+----[]----+---[]---+       |
 *   |      []           narrow shared hallway                 []      |
 *   |       +----[]----+----[]----+-------+----[]----+---[]---+       |
 *   |       | living   | living   | ...                                |
 *   ...
 *
 * Every flat has a front door off the hallway and doors inside to its bedroom and bathroom, so there
 * are a lot of doors to clear. A stairwell in the middle gives a side way in from outside.
 */

const HALL = 110;

export function generateApartment(seed: number, size: SizeScale = NORMAL_SIZE): MapDef {
  return withRetries(seed, (s) => tryApartment(s, size), 'apartment block');
}

const LIVING: Item[] = [
  { name: 'counter', kind: 'low', along: 120, depth: 32, at: 'wall' },
  { name: 'fridge', kind: 'crate', along: 40, depth: 38, at: 'wall', chance: 0.8 },
  { name: 'sofa', kind: 'low', along: 110, depth: 40, at: 'wall', chance: 0.8 },
  { name: 'tv stand', kind: 'low', along: 80, depth: 24, at: 'wall', chance: 0.5 },
  { name: 'dining table', kind: 'low', along: 70, depth: 60, at: 'center', chance: 0.5 },
  { name: 'boxes', kind: 'crate', along: 44, depth: 44, at: 'center', chance: 0.5 },
];
const BEDROOM: Item[] = [
  { name: 'bed', kind: 'low', along: 90, depth: 110, at: 'wall' },
  { name: 'wardrobe', kind: 'crate', along: 80, depth: 30, at: 'wall', chance: 0.8 },
  { name: 'dresser', kind: 'low', along: 60, depth: 28, at: 'wall', chance: 0.4 },
];
const BATHROOM: Item[] = [
  { name: 'bathtub', kind: 'low', along: 100, depth: 46, at: 'wall', chance: 0.6 },
  { name: 'vanity', kind: 'low', along: 54, depth: 28, at: 'wall' },
];
const LOBBY: Item[] = [
  { name: 'mailboxes', kind: 'crate', along: 100, depth: 22, at: 'wall' },
  { name: 'plant', kind: 'crate', along: 30, depth: 30, at: 'wall', count: [1, 2] },
  { name: 'boxes', kind: 'crate', along: 44, depth: 44, at: 'center', chance: 0.5 },
  { name: 'bench', kind: 'low', along: 90, depth: 30, at: 'wall', chance: 0.5 },
  { name: 'bike', kind: 'low', along: 60, depth: 20, at: 'wall', chance: 0.5 },
];
const HALLWAY: Item[] = [
  { name: 'boxes', kind: 'crate', along: 40, depth: 30, at: 'wall', chance: 0.4 },
  { name: 'trash bags', kind: 'low', along: 40, depth: 30, at: 'wall', chance: 0.5 },
  { name: 'bike', kind: 'low', along: 60, depth: 20, at: 'wall', chance: 0.4 },
];

function tryApartment(seed: number, size: SizeScale): MapDef | null {
  const rng = new Rng(seed);
  const L = snap(Math.max(1240, rng.float(1900, 2200) * size.len)), D = snap(Math.max(720, rng.float(880, 980) * size.depth)); // floor: smallest that still lays out
  const yardX = snap(420 * size.yard), yardY = snap(240 * size.yard);
  const width = L + yardX * 2, height = D + yardY * 2;
  const x0 = yardX, y0 = yardY, x1 = x0 + L, y1 = y0 + D;
  const house: Rect = { x: x0, y: y0, w: L, h: D };

  const xw = x0 + snap(rng.float(200, 240)), xe = x1 - snap(rng.float(200, 240));
  const hallMid = snap(y0 + D / 2 + rng.float(-30, 30));
  const yN = hallMid - HALL / 2, yS = hallMid + HALL / 2;

  // Each end of the building: an entry lobby on the hallway, with the stairs behind it to the north or south.
  const ends = [[x0, xw], [xe, x1]].map(([a, b]) => {
    const stairsNorth = rng.chance(0.5);
    const cut = stairsNorth ? yN - snap(rng.float(40, 90)) : yS + snap(rng.float(40, 90));
    const lobby: PlanRoom = stairsNorth ? { type: 'lobby', x: a, y: cut, w: b - a, h: y1 - cut } : { type: 'lobby', x: a, y: y0, w: b - a, h: cut - y0 };
    const stairs: PlanRoom = stairsNorth ? { type: 'stairwell', x: a, y: y0, w: b - a, h: cut - y0 } : { type: 'stairwell', x: a, y: cut, w: b - a, h: y1 - cut };
    return { lobby, stairs };
  });
  const west = ends[0].lobby, east = ends[1].lobby;
  const hall: PlanRoom = { type: 'hallway', x: xw, y: yN, w: xe - xw, h: HALL };
  const rooms: PlanRoom[] = [west, east, ends[0].stairs, ends[1].stairs, hall];
  const open = new Openings(rng);
  const later: (() => boolean)[] = []; // doors inside flats, added after the front doors

  // One slot near the middle on one side is a stairwell with a side door to the street.
  const stairSide = rng.chance(0.5) ? 'n' : 's';
  for (const side of ['n', 's'] as const) {
    const slots = splitEven(rng, xw, xe, 270, 340);
    if (slots.length < 3) return null; // Tiny maps fit three flats a side
    const stairSlot = side === stairSide ? Math.floor(slots.length / 2) - (rng.chance(0.5) ? 1 : 0) : -1;
    slots.forEach((s, i) => {
      const yOut = side === 'n' ? y0 : y1, yIn = side === 'n' ? yN : yS;
      const top = Math.min(yOut, yIn), depth = Math.abs(yIn - yOut);
      if (i === stairSlot) {
        const stair: PlanRoom = { type: 'stairwell', x: s.a, y: top, w: s.b - s.a, h: depth };
        rooms.push(stair);
        open.add(sharedEdge(stair, hall)!, snap(Math.min(150, s.b - s.a - 80)), 'open', { startsOpen: true });
        later.push(() => !!open.outsideDoor(stair, side, 50));
        return;
      }
      // A flat: the living room on the hallway, a bedroom and a bathroom behind it.
      const frontDepth = snap(depth * rng.float(0.45, 0.55));
      const front: PlanRoom = { type: 'living', x: s.a, y: side === 'n' ? yIn - frontDepth : yIn, w: s.b - s.a, h: frontDepth };
      const backY = side === 'n' ? y0 : yIn + frontDepth, backH = depth - frontDepth;
      const bathW = snap(rng.float(110, 140));
      const bathLeft = rng.chance(0.5);
      const bath: PlanRoom = { type: 'bathroom', x: bathLeft ? s.a : s.b - bathW, y: backY, w: bathW, h: backH };
      const bed: PlanRoom = { type: 'bedroom', x: bathLeft ? s.a + bathW : s.a, y: backY, w: s.b - s.a - bathW, h: backH };
      rooms.push(front, bed, bath);
      // Front doors start shut: open, they'd fill most of the narrow hallway.
      if (!open.add(sharedEdge(front, hall)!, DOOR, 'door')) return;
      later.push(() => !!open.door(bed, front, 30));
      later.push(() => !!(rng.chance(0.3) ? open.door(bath, bed, 20) ?? open.door(bath, front, 10) : open.door(bath, front, 10) ?? open.door(bath, bed, 20)));
    });
  }
  // Every flat's front door must be there (one per living room).
  const fronts = rooms.filter((r) => r.type === 'living');
  if (open.list.filter((o) => o.kind === 'door').length < fronts.length) return null;
  for (const f of later) if (!f()) return null;
  // Now and then two neighbouring flats have a connecting door (or a hole someone knocked through).
  for (let i = 0; i + 1 < fronts.length; i++) if (rng.chance(0.15)) open.door(fronts[i], fronts[i + 1]);

  // Lobbies: a door to the hallway, a front door from the street, sometimes a side door too.
  for (const { lobby, stairs } of ends) open.add(sharedEdge(lobby, stairs)!, snap(rng.float(110, 150)), 'open', { startsOpen: true });
  for (const lobby of [west, east]) {
    open.add(sharedEdge(lobby, hall)!, DOOR, 'door', { margin: 14 });
    if (!open.outsideDoor(lobby, lobby === west ? 'w' : 'e', 60)) return null;
    if (rng.chance(0.4)) open.outsideDoor(lobby, lobby.y === y0 ? 'n' : 's', 40);
  }
  open.windows(rooms.filter((r) => r.type !== 'lobby' && r.type !== 'stairwell'), house, { every: 260 });
  open.windows([west, east], house, { every: 260, size: [90, 120] });

  const spawns: Spawn[] = [
    { x: 120, y: snap(rng.float(y0 + 80, y1 - 80)), angle: 0 },
    { x: width - 120, y: snap(rng.float(y0 + 80, y1 - 80)), angle: Math.PI },
  ];

  return finishBuilding({
    rng, env: 'apartment', width, height, house, rooms, openings: open, spawns, outdoor: 'street',
    decorate: (p) => {
      for (const r of rooms) {
        if (r.type === 'living') p.furnish(r, LIVING);
        else if (r.type === 'bedroom') p.furnish(r, BEDROOM);
        else if (r.type === 'bathroom') p.furnish(r, BATHROOM);
        else if (r.type === 'lobby') p.furnish(r, LOBBY);
        else if (r.type === 'hallway') p.furnish(r, HALLWAY);
      }
      streetAndAlley(p, spawns, width, height, house);
    },
  });
}

import type { Block, MapDef, Spawn } from './map';
import type { Rect } from './types';
import {
  DOOR, PASS, Rng, WALL, Openings, finishBuilding, snap, splitEven, withRetries,
  type Item, type Placer, type PlanRoom,
  NORMAL_SIZE, type SizeScale,
} from './genkit';

/**
 * Bank generator. generateBank(seed) always builds the same bank for the same seed.
 *
 *   street (Blue)                                            back alley (Orange)
 *        +------------------+--------+--------+--------+
 *        |  lobby       |   | office | VAULT  | office |
 *       [] pillars   counter+--[]----+--[]----+--[]----+
 *        |  benches     gate[] staff hallway           [] back door
 *        |              |   +--[]----+--[]----+--[]----+
 *        |              |   | office | break  | wc     |
 *        +------------------+--------+--------+--------+
 *
 * The lobby has a long teller counter with a gate in it. Behind the counter a staff door leads into
 * the hallway with offices on both sides. One room near the middle of the wing is the vault: its walls
 * can't be breached, so the only way in is its door. In Bomb Defuse the vault is always a bomb site.
 */

const HALL = 150;

export function generateBank(seed: number, size: SizeScale = NORMAL_SIZE): MapDef {
  return withRetries(seed, (s) => tryBank(s, size), 'bank');
}

const OFFICE: Item[] = [
  { name: 'office desk', kind: 'low', along: 110, depth: 50, at: 'wall' },
  { name: 'filing cabinet', kind: 'crate', along: 40, depth: 30, at: 'wall', count: [1, 2] },
  { name: 'bookshelf', kind: 'crate', along: 90, depth: 26, at: 'wall', chance: 0.5 },
  { name: 'plant', kind: 'crate', along: 30, depth: 30, at: 'wall', chance: 0.5 },
  { name: 'safe', kind: 'crate', along: 40, depth: 40, at: 'wall', chance: 0.25 },
  { name: 'boxes', kind: 'crate', along: 44, depth: 44, at: 'center', chance: 0.4 },
];
const VAULT: Item[] = [
  { name: 'deposit boxes', kind: 'crate', along: 120, depth: 26, at: 'wall', count: [3, 5] },
  { name: 'gold', kind: 'low', along: 60, depth: 40, at: 'center', count: [1, 2] },
  { name: 'cash cart', kind: 'low', along: 50, depth: 34, at: 'center', chance: 0.7 },
  { name: 'safe', kind: 'crate', along: 44, depth: 44, at: 'wall', chance: 0.6 },
];
const BREAKROOM: Item[] = [
  { name: 'counter', kind: 'low', along: 150, depth: 34, at: 'wall' },
  { name: 'fridge', kind: 'crate', along: 44, depth: 40, at: 'wall' },
  { name: 'vending machine', kind: 'crate', along: 50, depth: 40, at: 'wall', chance: 0.7 },
  { name: 'dining table', kind: 'low', along: 90, depth: 60, at: 'center' },
];
const RESTROOM: Item[] = [
  { name: 'vanity', kind: 'low', along: 80, depth: 30, at: 'wall' },
  { name: 'cabinet', kind: 'crate', along: 40, depth: 26, at: 'wall', chance: 0.5 },
];
const LOBBY: Item[] = [
  { name: 'pillar', kind: 'wall', along: 40, depth: 40, at: 'center', count: [2, 3] },
  { name: 'planter', kind: 'crate', along: 40, depth: 40, at: 'wall', count: [1, 3] },
  { name: 'bench', kind: 'low', along: 100, depth: 30, at: 'center', count: [1, 2] },
  { name: 'atm', kind: 'crate', along: 40, depth: 32, at: 'wall', chance: 0.7 },
  { name: 'rope line', kind: 'low', along: 110, depth: 10, at: 'center', chance: 0.6 },
  { name: 'office desk', kind: 'low', along: 100, depth: 50, at: 'center', chance: 0.6 },
];
const HALLWAY: Item[] = [
  { name: 'water cooler', kind: 'crate', along: 28, depth: 28, at: 'wall', chance: 0.4 },
  { name: 'plant', kind: 'crate', along: 30, depth: 30, at: 'wall', chance: 0.4 },
];

function tryBank(seed: number, size: SizeScale): MapDef | null {
  const rng = new Rng(seed);
  const L = snap(rng.float(1400, 1650) * size.len), D = snap(rng.float(820, 960) * size.depth);
  const yardX = snap(420 * size.yard), yardY = snap(260 * size.yard);
  const width = L + yardX * 2, height = D + yardY * 2;
  const x0 = yardX, y0 = yardY, x1 = x0 + L, y1 = y0 + D;
  const house: Rect = { x: x0, y: y0, w: L, h: D };

  const xa = x0 + snap(Math.min(L * rng.float(0.36, 0.42), 700)); // capped: big banks get more offices, not a giant lobby
  const hallMid = snap(y0 + D / 2 + rng.float(-40, 40));
  const yN = hallMid - HALL / 2, yS = hallMid + HALL / 2;

  const lobby: PlanRoom = { type: 'lobby', x: x0, y: y0, w: xa - x0, h: D };
  const hall: PlanRoom = { type: 'hallway', x: xa, y: yN, w: x1 - xa, h: HALL };
  const north = splitEven(rng, xa, x1, 240, 380).map((s): PlanRoom => ({ type: 'office', x: s.a, y: y0, w: s.b - s.a, h: yN - y0 }));
  const south = splitEven(rng, xa, x1, 240, 380).map((s): PlanRoom => ({ type: 'office', x: s.a, y: yS, w: s.b - s.a, h: y1 - yS }));
  const wing = [...north, ...south];
  if (wing.length < 4) return null;

  // The vault: a roomy wing room near the middle, so neither team starts next to it.
  const midX = (xa + x1) / 2;
  const vault = [...wing].filter((r) => r.w >= 260).sort((p, q) => Math.abs(p.x + p.w / 2 - midX) - Math.abs(q.x + q.w / 2 - midX))[0];
  if (!vault) return null;
  vault.type = 'vault';
  const rest = wing.filter((r) => r !== vault).sort((p, q) => p.w * p.h - q.w * q.h);
  rest[0].type = 'bathroom';
  rng.pick(rest.slice(1)).type = 'breakroom';
  const rooms = [lobby, hall, ...wing];

  const open = new Openings(rng);
  // Staff door from behind the teller counter into the hallway.
  open.put({ axis: 'v', at: xa, a: yN, b: yS }, hallMid - DOOR / 2, hallMid + DOOR / 2, 'door');
  for (const r of wing) if (!open.door(r, hall, r === vault ? 30 : undefined)) return null;
  for (const strip of [north, south]) {
    for (let i = 0; i + 1 < strip.length; i++) {
      if (strip[i] !== vault && strip[i + 1] !== vault && rng.chance(0.3)) open.door(strip[i], strip[i + 1]);
    }
  }
  // Front doors on the street, the back door at the end of the hallway.
  if (!open.outsideDoor(lobby, 'w', 120)) return null;
  if (rng.chance(0.6)) open.outsideDoor(lobby, 'w', 60);
  if (!open.add({ axis: 'v', at: x1, a: yN, b: yS }, DOOR, 'door', { margin: 20, outside: true })) return null;
  if (rng.chance(0.45)) open.outsideDoor(lobby, rng.pick(['n', 's']));
  const backOffices = wing.filter((r) => r.x + r.w === x1 && r !== vault && r.type !== 'bathroom');
  if (backOffices.length && rng.chance(0.35)) open.outsideDoor(rng.pick(backOffices), rng.chance(0.5) ? 'e' : backOffices[0].y === y0 ? 'n' : 's');
  open.windows([lobby], house, { every: 220, size: [90, 130] });
  open.windows(wing.filter((r) => r !== vault), house);

  // The teller counter runs across the lobby, a little in front of the staff door, with a gate in it.
  const counterX = xa - snap(rng.float(120, 150));
  const cTop = y0 + WALL / 2, cBottom = y1 - WALL / 2;
  let gateA = snap(rng.float(cTop + 120, cBottom - 200));
  if (Math.abs(gateA + 40 - hallMid) < 90) gateA = gateA < hallMid ? gateA - 120 : gateA + 120; // not right in front of the staff door
  gateA = Math.max(cTop + 60, Math.min(cBottom - 140, gateA));
  const gateB = gateA + 80;
  const fixed: Block[] = [
    { x: counterX - 17, y: cTop, w: 34, h: gateA - cTop, kind: 'low', name: 'teller counter' },
    { x: counterX - 17, y: gateB, w: 34, h: cBottom - gateB, kind: 'low', name: 'teller counter' },
  ];
  const behind: Rect = { x: counterX + 17, y: y0, w: xa - counterX - 17, h: D };
  const front: Rect = { x: counterX - 17 - PASS - 10, y: y0, w: PASS + 10, h: D };

  const spawns: Spawn[] = [
    { x: 120, y: snap(rng.float(y0 + 80, y1 - 80)), angle: 0 },
    { x: width - 120, y: snap(rng.float(y0 + 80, y1 - 80)), angle: Math.PI },
  ];

  return finishBuilding({
    rng, env: 'bank', width, height, house, rooms, openings: open, spawns, outdoor: 'street',
    strong: [vault], fixed,
    keepClear: [behind, front],
    mustReach: [{ x: counterX - 40, y: gateA + 40 }, { x: counterX + 40, y: gateA + 40 }],
    decorate: (p) => {
      p.furnish(lobby, LOBBY);
      p.furnish(vault, VAULT);
      for (const r of wing) {
        if (r.type === 'office') p.furnish(r, OFFICE);
        else if (r.type === 'breakroom') p.furnish(r, BREAKROOM);
        else if (r.type === 'bathroom') p.furnish(r, RESTROOM);
      }
      p.furnish(hall, HALLWAY);
      streetAndAlley(p, spawns, width, height, house);
    },
  });
}

/** Outside: parked cars and planters on the street out front, dumpsters and pallets in the back alley. */
export function streetAndAlley(p: Placer, spawns: Spawn[], width: number, height: number, house: Rect): void {
  const { rng } = p;
  for (const s of spawns) {
    const ahead = s.angle === 0 ? 1 : -1;
    p.placeYard(s.angle === 0 ? 'planter' : 'barrier', s.angle === 0 ? 'crate' : 'low', s.angle === 0 ? 40 : 26, s.angle === 0 ? 120 : 130,
      { x: s.x + ahead * 170 - 20, y: s.y - 200, w: 40, h: 400 });
  }
  const street: Rect = { x: 0, y: 0, w: house.x, h: height };
  const alley: Rect = { x: house.x + house.w, y: 0, w: width - house.x - house.w, h: height };
  const top: Rect = { x: 0, y: 0, w: width, h: house.y };
  const bottom: Rect = { x: 0, y: house.y + house.h, w: width, h: height - house.y - house.h };
  for (let i = rng.int(2, 3); i > 0; i--) p.placeYard('car', 'crate', 60, 130, street);
  for (let i = rng.int(1, 2); i > 0; i--) p.placeYard('planter', 'crate', 40, 40, street);
  p.placeYard('bench', 'low', 30, 90, street);
  for (let i = rng.int(1, 2); i > 0; i--) p.placeYard('dumpster', 'crate', 50, 90, alley);
  for (let i = rng.int(1, 2); i > 0; i--) p.placeYard('pallet', 'low', 60, 50, alley);
  for (let i = rng.int(1, 2); i > 0; i--) p.placeYard('crates', 'crate', 50, 50, alley);
  p.placeYard('barrels', 'crate', 50, 50, alley);
  for (const side of [top, bottom]) {
    if (rng.chance(0.7)) p.placeYard('car', 'crate', 130, 60, side);
    if (rng.chance(0.5)) p.placeYard('planter', 'crate', 40, 40, side);
  }
}


import type { Block, MapDef, Spawn } from './map';
import type { Rect } from './types';
import {
  DOOR, Rng, Openings, finishBuilding, interior, sharedEdge, sideEdge, snap, splitEven, withRetries,
  type Item, type Placer, type PlanRoom,
  NORMAL_SIZE, type SizeScale,
} from './genkit';

/**
 * Office floor generator: one floor of an office tower, so the whole map is indoors.
 *
 *   +--------+----------+----------+--------------+----------+--------+
 *   |        | office   | meeting  |  office      | meeting  |        |
 *   | lift   +---[]-----+=[]=glass=+----[]--------+==[]=====+  lift  |
 *   | lobby  []          long hallway                       [] lobby  |
 *   | (Blue) +-------  -------------------  ------------  ---+(Orange)|
 *   |        []   cubicle rows  |-|-|-|   |-|-|-|   |-|-|-|   []      |
 *   |        |                                                |       |
 *   |        +--[]--+==[]==glass==+---[]---+---[]--+---[]-----+       |
 *   |        | wc   |  meeting    | break  | office| office    |       |
 *   +--------+------+-------------+--------+-------+-----------+-------+
 *
 * Each team starts in a lift lobby at one end. A long hallway runs the whole length along the north
 * rooms, the open-plan floor full of cubicle rows fills the middle, and more rooms line the south side.
 * Meeting rooms have glass walls: you can see and shoot through them but not walk through.
 */

const HALL = 130;
const MARGIN = 90; // the ledge outside the windows (nobody can get out there)

export function generateOffice(seed: number, size: SizeScale = NORMAL_SIZE): MapDef {
  return withRetries(seed, (s) => tryOffice(s, size), 'office');
}

const OFFICE: Item[] = [
  { name: 'office desk', kind: 'low', along: 110, depth: 50, at: 'wall' },
  { name: 'filing cabinet', kind: 'crate', along: 40, depth: 30, at: 'wall', chance: 0.7 },
  { name: 'bookshelf', kind: 'crate', along: 90, depth: 26, at: 'wall', chance: 0.6 },
  { name: 'plant', kind: 'crate', along: 30, depth: 30, at: 'wall', chance: 0.6 },
  { name: 'sofa', kind: 'low', along: 110, depth: 40, at: 'wall', chance: 0.3 },
];
const MEETING: Item[] = [
  { name: 'meeting table', kind: 'low', along: 160, depth: 70, at: 'center' },
  { name: 'whiteboard', kind: 'crate', along: 100, depth: 10, at: 'wall', chance: 0.7 },
  { name: 'plant', kind: 'crate', along: 30, depth: 30, at: 'wall', chance: 0.5 },
];
const BREAKROOM: Item[] = [
  { name: 'counter', kind: 'low', along: 160, depth: 34, at: 'wall' },
  { name: 'fridge', kind: 'crate', along: 44, depth: 40, at: 'wall' },
  { name: 'vending machine', kind: 'crate', along: 50, depth: 40, at: 'wall', chance: 0.7 },
  { name: 'dining table', kind: 'low', along: 90, depth: 60, at: 'center', count: [1, 2] },
];
const RESTROOM: Item[] = [
  { name: 'vanity', kind: 'low', along: 90, depth: 30, at: 'wall' },
  { name: 'stalls', kind: 'crate', along: 120, depth: 50, at: 'wall', chance: 0.8 },
];
const LOBBY: Item[] = [
  { name: 'reception desk', kind: 'low', along: 120, depth: 50, at: 'center', chance: 0.8 },
  { name: 'sofa', kind: 'low', along: 110, depth: 40, at: 'wall', count: [1, 2] },
  { name: 'planter', kind: 'crate', along: 90, depth: 36, at: 'center', chance: 0.7 },
  { name: 'plant', kind: 'crate', along: 34, depth: 34, at: 'wall', count: [2, 3] },
  { name: 'water cooler', kind: 'crate', along: 28, depth: 28, at: 'wall', chance: 0.5 },
];
const HALLWAY: Item[] = [
  { name: 'copier', kind: 'crate', along: 60, depth: 40, at: 'wall', chance: 0.6 },
  { name: 'water cooler', kind: 'crate', along: 28, depth: 28, at: 'wall', chance: 0.5 },
  { name: 'plant', kind: 'crate', along: 30, depth: 30, at: 'wall', count: [1, 2] },
];

function tryOffice(seed: number, size: SizeScale): MapDef | null {
  const rng = new Rng(seed);
  const L = snap(Math.max(1200, rng.float(1800, 2100) * size.len)), D = snap(Math.max(960, rng.float(1200, 1320) * size.depth)); // floor: smallest that still lays out
  const width = L + MARGIN * 2, height = D + MARGIN * 2;
  const x0 = MARGIN, y0 = MARGIN, x1 = x0 + L, y1 = y0 + D;
  const house: Rect = { x: x0, y: y0, w: L, h: D };

  const xw = x0 + snap(rng.float(230, 270)), xe = x1 - snap(rng.float(230, 270));
  const yA = y0 + snap(rng.float(220, 260)); // north rooms | hallway
  const yB = yA + HALL; // hallway | open floor
  const yC = y1 - snap(rng.float(220, 250)); // open floor | south rooms

  const west: PlanRoom = { type: 'lobby', x: x0, y: y0, w: xw - x0, h: D };
  const east: PlanRoom = { type: 'lobby', x: xe, y: y0, w: x1 - xe, h: D };
  const hall: PlanRoom = { type: 'hallway', x: xw, y: yA, w: xe - xw, h: HALL };
  const floor: PlanRoom = { type: 'cubicles', x: xw, y: yB, w: xe - xw, h: yC - yB };
  const north = splitEven(rng, xw, xe, 220, 340).map((s): PlanRoom => ({ type: 'office', x: s.a, y: y0, w: s.b - s.a, h: yA - y0 }));
  const south = splitEven(rng, xw, xe, 220, 360).map((s): PlanRoom => ({ type: 'office', x: s.a, y: yC, w: s.b - s.a, h: y1 - yC }));
  if (north.length < 3 || south.length < 3) return null;

  // Two or three meeting rooms with glass fronts, a break room and a restroom on the south side.
  const pickFrom = (list: PlanRoom[]) => rng.pick(list.filter((r) => r.type === 'office'));
  pickFrom(north).type = 'meeting';
  if (rng.chance(0.6)) pickFrom(north).type = 'meeting';
  pickFrom(south).type = 'meeting';
  const southSmall = [...south].filter((r) => r.type === 'office').sort((p, q) => p.w - q.w);
  southSmall[0].type = 'bathroom';
  if (southSmall[1]) southSmall[1].type = 'breakroom';
  const rooms = [west, east, hall, floor, ...north, ...south];

  const open = new Openings(rng);
  // Doors at both ends of the long hallway and the open floor, so nobody can see spawn to spawn.
  for (const lobby of [west, east]) {
    open.add(sharedEdge(lobby, hall)!, DOOR, 'door', { margin: 20 });
    if (!open.add(sharedEdge(lobby, floor)!, DOOR, 'door', { margin: 60 })) return null;
    if (rng.chance(0.5)) open.add(sharedEdge(lobby, floor)!, DOOR, 'door', { margin: 60 });
  }
  // The hallway opens onto the cubicle floor in a few places.
  const gaps = rng.int(2, 3);
  const hf = sharedEdge(hall, floor)!;
  for (let i = 0; i < gaps; i++) {
    const seg = { ...hf, a: hf.a + ((hf.b - hf.a) * i) / gaps, b: hf.a + ((hf.b - hf.a) * (i + 1)) / gaps };
    open.add(seg, snap(rng.float(110, 150)), 'open', { margin: 40, startsOpen: true });
  }
  // Every north room opens off the hallway, every south room off the cubicle floor.
  for (const r of north) if (!open.door(r, hall)) return null;
  for (const r of south) if (!open.door(r, floor, 50)) return null;
  for (const strip of [north, south]) {
    for (let i = 0; i + 1 < strip.length; i++) if (rng.chance(0.2) && strip[i].type !== 'bathroom' && strip[i + 1].type !== 'bathroom') open.door(strip[i], strip[i + 1]);
  }
  if (rng.chance(0.4)) open.door(north[0], west);
  if (rng.chance(0.4)) open.door(north[north.length - 1], east);
  // Glass: meeting room fronts, and sometimes a corner office.
  for (const r of [...north, ...south]) {
    const front = sharedEdge(r, r.y === y0 ? hall : floor)!;
    if (r.type === 'meeting' || (r.type === 'office' && rng.chance(0.25))) open.glass(front);
  }
  // A glass panel or two between the hallway and the floor.
  if (rng.chance(0.6)) {
    const seg = { ...hf, a: hf.a + 60, b: hf.b - 60 };
    open.add(seg, snap(rng.float(160, 260)), 'window', { name: 'glass', gap: 50 });
  }
  // Big windows all round the outside (not in the lift cores).
  open.windows([...north, ...south], house, { every: 170, size: [100, 140], skip: ['bathroom'] });
  for (const r of [...north, ...south]) if (r.type === 'bathroom') open.add(sideEdge(r, r.y === y0 ? 'n' : 's'), 50, 'window', { outside: true, name: 'window' });

  const spawns: Spawn[] = [
    { x: (x0 + xw) / 2, y: snap(rng.float(y0 + 160, y1 - 160)), angle: 0 },
    { x: (xe + x1) / 2, y: snap(rng.float(y0 + 160, y1 - 160)), angle: Math.PI },
  ];
  // Lifts along the outside wall of each lobby.
  const fixed: Block[] = [];
  for (const [lobby, side] of [[west, 'w'], [east, 'e']] as [PlanRoom, 'w' | 'e'][]) {
    const f = interior(lobby);
    const lx = side === 'w' ? f.x : f.x + f.w - 34;
    const n = rng.int(2, 3);
    const start = snap(f.y + f.h / 2 - (n * 110) / 2);
    for (let i = 0; i < n; i++) fixed.push({ x: lx, y: start + i * 110 + 10, w: 34, h: 90, kind: 'wall', name: 'elevator' });
  }

  return finishBuilding({
    rng, env: 'office', width, height, house, rooms, openings: open, spawns, outdoor: 'ledge', fixed,
    entries: spawns.map((s) => ({ x: s.x, y: s.y })), // Last Stand: bots come up the lifts
    decorate: (p) => {
      for (const lobby of [west, east]) p.furnish(lobby, LOBBY);
      p.furnish(hall, HALLWAY);
      for (const r of [...north, ...south]) {
        if (r.type === 'office') p.furnish(r, OFFICE);
        else if (r.type === 'meeting') p.furnish(r, MEETING);
        else if (r.type === 'breakroom') p.furnish(r, BREAKROOM);
        else if (r.type === 'bathroom') p.furnish(r, RESTROOM);
      }
      cubicleRows(p, interior(floor));
      p.furnish(floor, [
        { name: 'copier', kind: 'crate', along: 60, depth: 40, at: 'wall', chance: 0.6 },
        { name: 'plant', kind: 'crate', along: 34, depth: 34, at: 'wall', count: [1, 3] },
      ]);
    },
  });
}

/**
 * Rows of cubicles across the open floor. A row is a spine partition with short partitions sticking
 * out on both sides every CUBE, and a desk along the spine in each cubicle. Rows come in clusters with
 * aisles between them, and some spines have a gap so you can cut through.
 */
const CUBE = 90, ARM = 74, THIN = 6, DESK = 26;

function cubicleRows(p: Placer, area: Rect): void {
  const { rng } = p;
  const edge = 76, aisle = 64; // walkway round the edges, and between rows
  const inner: Rect = { x: area.x + edge, y: area.y + edge, w: area.w - edge * 2, h: area.h - edge * 2 };
  const rowDepth = ARM * 2 + THIN;
  const rows = Math.max(1, Math.floor((inner.h + aisle) / (rowDepth + aisle)));
  const usedH = rows * rowDepth + (rows - 1) * aisle;
  let y = snap(inner.y + (inner.h - usedH) / 2);
  for (let r = 0; r < rows; r++, y += rowDepth + aisle) {
    // Split the row into clusters of 3 to 5 cubicles with cross aisles between them.
    let x = inner.x + snap(rng.float(0, 40));
    while (x + CUBE * 2 <= inner.x + inner.w) {
      const room = Math.floor((inner.x + inner.w - x) / CUBE);
      // Doorways onto the floor need clear space in front: shrink the cluster (or step past) until it fits.
      let n = Math.min(room, rng.int(3, 5));
      while (n >= 2 && !p.fits({ x, y, w: n * CUBE + THIN, h: rowDepth }, { x: 0, y: 0, w: 1e6, h: 1e6 })) n--;
      if (n < 2) { x += 30; continue; }
      cubicleCluster(p, x, y, n);
      x += n * CUBE + snap(rng.float(100, 140));
    }
  }
}

function cubicleCluster(p: Placer, x: number, y: number, n: number): void {
  const { rng } = p;
  const len = n * CUBE;
  const spineY = y + ARM;
  const parts: Block[] = [];
  // Desks first (drawn under the partitions).
  for (const side of [-1, 1]) {
    const dy = side < 0 ? spineY - DESK : spineY + THIN;
    for (let i = 0; i < n; i++) {
      if (rng.chance(0.15)) continue; // an empty cubicle
      parts.push({ x: x + i * CUBE + THIN, y: dy, w: CUBE - THIN, h: DESK, kind: 'low', name: 'cubicle desk' });
    }
  }
  // The spine, sometimes with a gap to slip through.
  const gapAt = n >= 4 && rng.chance(0.6) ? rng.int(1, n - 2) : -1;
  if (gapAt < 0) parts.push({ x, y: spineY, w: len + THIN, h: THIN, kind: 'crate', name: 'partition' });
  else {
    parts.push({ x, y: spineY, w: gapAt * CUBE + THIN, h: THIN, kind: 'crate', name: 'partition' });
    parts.push({ x: x + (gapAt + 1) * CUBE, y: spineY, w: (n - gapAt - 1) * CUBE + THIN, h: THIN, kind: 'crate', name: 'partition' });
    // No desks in the gap.
    for (let i = parts.length - 3; i >= 0; i--) {
      const d = parts[i];
      if (d.name === 'cubicle desk' && d.x === x + gapAt * CUBE + THIN) parts.splice(i, 1);
    }
  }
  // The arms between cubicles.
  for (let i = 0; i <= n; i++) {
    parts.push({ x: x + i * CUBE, y, w: THIN, h: ARM, kind: 'crate', name: 'partition' });
    parts.push({ x: x + i * CUBE, y: spineY + THIN, w: THIN, h: ARM, kind: 'crate', name: 'partition' });
  }
  for (const b of parts) p.add(b);
}

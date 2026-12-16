import type { Block, MapDef, Spawn } from './map';
import type { Rect } from './types';
import {
  DOOR, PASS, Rng, WALL, Openings, finishBuilding, interior, placeFree, sharedEdge, sideEdge, snap, splitEven, withRetries,
  type Item, type Placer, type PlanRoom,
  NORMAL_SIZE, type SizeScale,
} from './genkit';

/**
 * Subway station generator. Underground: no way out but the stairs (Last Stand bots come down them).
 *
 *   +---------+------+--------+-------+--------+--------+---------+
 *   |         | staff| store  |  wc   | power  | store  |         |
 *   | ticket  +--[]--+--[]----+--[]---+--[]----+--[]----+ ticket  |
 *   | hall   []        maintenance tunnel                [] hall   |
 *   |         +----[]----------------------------[]-----+         |
 *  Blue  turn |  platform   o pillars o    o    o       | turn  Orange
 *   |  stiles=   ==== track =======[ train car ]=======  =stiles   |
 *   |         |  ==== track ===============================         |
 *   |         |  platform   o    o    o    o            |         |
 *   |         +----[]----------------------------[]-----+         |
 *   |        []        maintenance tunnel                []        |
 *   |         +--[]--+--[]----+--[]---+--[]----+--[]----+         |
 *   +---------+------+--------+-------+--------+--------+---------+
 *
 * Each team starts in a ticket hall behind a row of turnstiles. Stairs lead down onto both platforms.
 * Between the platforms run two tracks, with a train car standing on one: walk through its open doors
 * to cross. Behind the platform walls, narrow maintenance tunnels connect the staff rooms.
 */

const TUNNEL = 110;
const MARGIN = 80; // solid rock round the station

export function generateSubway(seed: number, size: SizeScale = NORMAL_SIZE): MapDef {
  return withRetries(seed, (s) => trySubway(s, size), 'subway station');
}

const STAFF: Item[] = [
  { name: 'office desk', kind: 'low', along: 100, depth: 46, at: 'wall' },
  { name: 'lockers', kind: 'crate', along: 90, depth: 28, at: 'wall', chance: 0.7 },
  { name: 'dining table', kind: 'low', along: 80, depth: 50, at: 'center', chance: 0.5 },
];
const STORE: Item[] = [
  { name: 'shelving', kind: 'crate', along: 120, depth: 34, at: 'wall', count: [1, 2] },
  { name: 'crates', kind: 'crate', along: 50, depth: 50, at: 'wall', chance: 0.7 },
  { name: 'barrels', kind: 'crate', along: 50, depth: 50, at: 'wall', chance: 0.4 },
];
const POWER: Item[] = [
  { name: 'switchgear', kind: 'crate', along: 140, depth: 36, at: 'wall' },
  { name: 'cable drum', kind: 'low', along: 50, depth: 50, at: 'center', chance: 0.7 },
];
const RESTROOM: Item[] = [
  { name: 'vanity', kind: 'low', along: 80, depth: 30, at: 'wall' },
  { name: 'stalls', kind: 'crate', along: 100, depth: 46, at: 'wall', chance: 0.6 },
];
const TUNNEL_ITEMS: Item[] = [
  { name: 'pipes', kind: 'low', along: 120, depth: 22, at: 'wall', count: [1, 2] },
  { name: 'cable drum', kind: 'low', along: 46, depth: 46, at: 'wall', chance: 0.5 },
];

function trySubway(seed: number, size: SizeScale): MapDef | null {
  const rng = new Rng(seed);
  const L = snap(Math.max(1400, rng.float(2000, 2250) * size.len));
  const nr = snap(rng.float(170, 200)), sr = snap(rng.float(170, 200));
  const TR = snap(rng.float(110, 120)); // track width
  const plat = snap(rng.float(150, 180) * Math.max(0.9, size.depth)); // platform depth
  const D = nr + sr + TUNNEL * 2 + TR * 2 + plat * 2 + WALL;
  const width = L + MARGIN * 2, height = D + MARGIN * 2;
  const x0 = MARGIN, y0 = MARGIN, x1 = x0 + L, y1 = y0 + D;
  const house: Rect = { x: x0, y: y0, w: L, h: D };

  const xw = x0 + snap(rng.float(250, 290)), xe = x1 - snap(rng.float(250, 290));
  const yA = y0 + nr, yB = yA + TUNNEL, yD = y1 - sr, yC = yD - TUNNEL; // rooms | tunnel | platforms | tunnel | rooms
  const west: PlanRoom = { type: 'lobby', x: x0, y: y0, w: xw - x0, h: D };
  const east: PlanRoom = { type: 'lobby', x: xe, y: y0, w: x1 - xe, h: D };
  const nTun: PlanRoom = { type: 'tunnel', x: xw, y: yA, w: xe - xw, h: TUNNEL };
  const sTun: PlanRoom = { type: 'tunnel', x: xw, y: yC, w: xe - xw, h: TUNNEL };
  const hall: PlanRoom = { type: 'platform', x: xw, y: yB, w: xe - xw, h: yC - yB };
  const north = splitEven(rng, xw, xe, 200, 330).map((s): PlanRoom => ({ type: 'storeroom', x: s.a, y: y0, w: s.b - s.a, h: nr }));
  const south = splitEven(rng, xw, xe, 200, 330).map((s): PlanRoom => ({ type: 'storeroom', x: s.a, y: yD, w: s.b - s.a, h: sr }));
  if (north.length < 3 || south.length < 3) return null;
  const small = [...north, ...south].sort((p, q) => p.w - q.w);
  small[0].type = 'bathroom';
  small[1].type = 'office'; // staff room
  rng.pick(small.slice(2)).type = 'engine'; // power room
  const rooms = [west, east, nTun, sTun, hall, ...north, ...south];

  // Inside the platform hall: north platform | track | track | south platform.
  const hf = interior(hall);
  const t1: PlanRoom = { type: 'track', x: hf.x, y: hf.y + plat, w: hf.w, h: TR };
  const t2: PlanRoom = { type: 'track', x: hf.x, y: t1.y + TR, w: hf.w, h: TR };

  // The train car stands on one of the tracks, away from both ends so you can also go round it.
  const onTrack = rng.chance(0.5) ? t1 : t2;
  const carLen = snap(Math.min(hf.w - 320, rng.float(480, 620) * Math.max(1, size.len * 0.9)));
  if (carLen < 300) return null;
  const carX = snap(hf.x + 160 + rng.float(0, hf.w - 320 - carLen));
  const CAR = 92;
  const car: PlanRoom = { type: 'traincar', x: carX, y: onTrack.y + (TR - CAR) / 2, w: carLen, h: CAR };

  const open = new Openings(rng);
  // Stairs from each ticket hall down to both platforms; doors into both tunnels.
  for (const lobby of [west, east]) {
    const e = sharedEdge(lobby, hall)!;
    open.put(e, snap(hf.y + 10), snap(hf.y + plat - 10), 'open');
    open.put(e, snap(t2.y + TR + 10), snap(hf.y + hf.h - 10), 'open');
    for (const t of [nTun, sTun]) if (!open.add(sharedEdge(lobby, t)!, DOOR, 'door', { margin: 14, gap: 4 })) return null;
  }
  // Tunnel doors onto the platforms.
  for (const t of [nTun, sTun]) {
    const e = sharedEdge(t, hall)!;
    const n = rng.int(1, 2);
    for (let i = 0; i < n; i++) {
      const seg = { ...e, a: e.a + ((e.b - e.a) * i) / n, b: e.a + ((e.b - e.a) * (i + 1)) / n };
      if (!open.add(seg, DOOR, 'door', { margin: 80 })) return null;
    }
  }
  for (const r of north) if (!open.door(r, nTun, 20)) return null;
  for (const r of south) if (!open.door(r, sTun, 20)) return null;
  // The car's doors: open doorways along both sides.
  const doorsPerSide = Math.max(2, Math.floor(carLen / 200));
  for (const side of ['n', 's'] as const) {
    const e = sideEdge(car, side);
    for (let i = 0; i < doorsPerSide; i++) {
      const mid = car.x + (carLen * (i + 0.5)) / doorsPerSide;
      open.put(e, snap(mid - 36), snap(mid + 36), 'open');
    }
  }
  // Windows between the doors.
  for (const side of ['n', 's'] as const) open.glass(sideEdge(car, side), { endGap: WALL + 10, doorGap: 18 });

  const spawns: Spawn[] = [
    { x: (x0 + xw) / 2, y: snap(rng.float(y0 + 160, y1 - 160)), angle: 0 },
    { x: (xe + x1) / 2, y: snap(rng.float(y0 + 160, y1 - 160)), angle: Math.PI },
  ];

  // Turnstiles: a row across each ticket hall in front of the stairs, with gaps to slip through.
  const fixed: Block[] = [];
  for (const [lobby, east_] of [[west, false], [east, true]] as [PlanRoom, boolean][]) {
    const f = interior(lobby);
    const tx = east_ ? f.x + 50 : f.x + f.w - 50 - 16;
    // Only across the stairs down to the platforms: the tunnel doors stay free.
    const top = hf.y + 20, bot = hf.y + hf.h - 20, midY = (top + bot) / 2;
    const gaps = [snap(rng.float(top + 60, midY - 100)), snap(rng.float(midY + 40, bot - 60 - PASS - 30))];
    let y = top;
    for (const g of gaps) {
      if (g - y > 20) fixed.push({ x: tx, y, w: 16, h: g - y, kind: 'low', name: 'turnstiles' });
      y = g + PASS + 30;
    }
    if (bot - y > 20) fixed.push({ x: tx, y, w: 16, h: bot - y, kind: 'low', name: 'turnstiles' });
  }

  const tracksZone: Rect = { x: hf.x, y: t1.y - 6, w: hf.w, h: TR * 2 + 12 };
  const map = finishBuilding({
    rng, env: 'subway', width, height, house, rooms: [...rooms, car], openings: open, spawns, fixed,
    outdoor: 'rock', floors: [t1, t2],
    keepClear: [tracksZone],
    entries: spawns.map((s) => ({ x: s.x, y: s.y })), // Last Stand: bots come down the stairs
    decorate: (p) => {
      for (const r of [...north, ...south]) {
        if (r.type === 'storeroom') p.furnish(r, STORE);
        else if (r.type === 'office') p.furnish(r, STAFF);
        else if (r.type === 'engine') p.furnish(r, POWER);
        else if (r.type === 'bathroom') p.furnish(r, RESTROOM);
      }
      for (const t of [nTun, sTun]) p.furnish(t, TUNNEL_ITEMS);
      for (const lobby of [west, east]) {
        p.furnish(lobby, [
          { name: 'ticket machine', kind: 'crate', along: 50, depth: 34, at: 'wall', count: [1, 2] },
          { name: 'trash can', kind: 'crate', along: 26, depth: 26, at: 'wall', chance: 0.6 },
        ]);
      }
      platformProps(p, { x: hf.x, y: hf.y, w: hf.w, h: plat }, 'n');
      platformProps(p, { x: hf.x, y: t2.y + TR, w: hf.w, h: hf.y + hf.h - t2.y - TR }, 's');
    },
  });
  if (!map) return null;
  // Draw the car's floor over the tracks it stands on.
  const ci = map.rooms!.findIndex((r) => r.type === 'traincar');
  map.rooms!.push(...map.rooms!.splice(ci, 1));
  // The train car is a steel shell: it can't be breached.
  for (const b of map.blocks) {
    if (b.kind === 'wall' && !b.name && wallOfCar(b, map)) { delete b.breakable; delete b.exterior; b.name = 'train'; }
  }
  return map;
}

function wallOfCar(b: Rect, map: MapDef): boolean {
  const car = map.rooms?.find((r) => r.type === 'traincar');
  if (!car) return false;
  const o = { x: car.x - WALL, y: car.y - WALL, w: car.w + WALL * 2, h: car.h + WALL * 2 };
  return b.x >= o.x - 1 && b.y >= o.y - 1 && b.x + b.w <= o.x + o.w + 1 && b.y + b.h <= o.y + o.h + 1;
}

/** A platform: a row of pillars down the middle, benches and bins between them. */
function platformProps(p: Placer, area: Rect, edge: 'n' | 's'): void {
  const { rng } = p;
  // Keep the platform edge (next to the tracks) clear.
  const usable: Rect = edge === 'n' ? { ...area, h: area.h - 30 } : { ...area, y: area.y + 30, h: area.h - 30 };
  const py = snap(usable.y + usable.h / 2 - 20);
  const n = Math.max(3, Math.floor(area.w / 300));
  for (let i = 0; i < n; i++) {
    const px = snap(area.x + ((i + 0.5) * area.w) / n - 20);
    const b: Block = { x: px, y: py, w: 40, h: 40, kind: 'wall', name: 'pillar' };
    if (p.fits(b, usable)) p.add(b);
  }
  for (let i = rng.int(2, 3); i > 0; i--) placeFree(p, 'bench', 'low', 90, 30, usable, [], 40, false);
  for (let i = rng.int(1, 2); i > 0; i--) placeFree(p, 'trash can', 'crate', 26, 26, usable, [], 30, false);
  if (rng.chance(0.6)) placeFree(p, 'vending machine', 'crate', 50, 40, usable, [], 30, false);
}

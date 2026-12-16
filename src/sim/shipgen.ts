import type { MapDef, Spawn } from './map';
import type { Rect } from './types';
import {
  DOOR, PASS, Rng, WALL, Openings, finishBuilding, grow, interior, outlineOf, placeFree, sideEdge, snap, splitEven, withRetries,
  type Item, type Placer, type PlanRoom,
  NORMAL_SIZE, type SizeScale,
} from './genkit';

/**
 * Cargo ship generator. Everything is on the ship: the sea all round can't be reached.
 *
 *        ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
 *       +-------------------------------------------------------------------\
 *       |  stern    +--+--+--+=+   [==] [==]   [==]  [==]     +------+      \
 *  Blue |  deck     |en|  |ca|B|   [==] [==]   [==]  [==]     |store |  bow  > Orange
 *       | (winches) |gi|co|bi|R|   container stacks           +------+ deck /
 *       |           +--+--+--+=+   [==]  [==]  [==]   [==]                 /
 *       +-------------------------------------------------------------------/
 *
 * Blue starts on the stern deck, Orange on the bow. The superstructure at the back has the engine room,
 * the galley and cabins off a tight steel corridor, with the bridge at its front looking out over the
 * containers through glass. The container deck is a maze of steel boxes. Narrow walkways run down both
 * sides of the ship. Steel walls: no charge blows a hole in anything on this map.
 */

export function generateShip(seed: number, size: SizeScale = NORMAL_SIZE): MapDef {
  return withRetries(seed, (s) => tryShip(s, size), 'cargo ship');
}

const CABIN: Item[] = [
  { name: 'bunk', kind: 'low', along: 100, depth: 46, at: 'wall' },
  { name: 'lockers', kind: 'crate', along: 60, depth: 28, at: 'wall', chance: 0.7 },
  { name: 'office desk', kind: 'low', along: 70, depth: 40, at: 'wall', chance: 0.5 },
];
const GALLEY: Item[] = [
  { name: 'counter', kind: 'low', along: 120, depth: 34, at: 'wall' },
  { name: 'stove', kind: 'low', along: 70, depth: 40, at: 'wall' },
  { name: 'fridge', kind: 'crate', along: 44, depth: 40, at: 'wall', chance: 0.7 },
  { name: 'dining table', kind: 'low', along: 90, depth: 50, at: 'center', chance: 0.7 },
];
const ENGINE: Item[] = [
  { name: 'engine', kind: 'crate', along: 110, depth: 60, at: 'center' },
  { name: 'pipes', kind: 'low', along: 100, depth: 26, at: 'wall', count: [1, 2] },
  { name: 'tool chest', kind: 'crate', along: 50, depth: 30, at: 'wall', chance: 0.6 },
];
const BRIDGE: Item[] = [
  { name: 'helm console', kind: 'low', along: 120, depth: 34, at: 'wall' },
  { name: 'chart table', kind: 'low', along: 70, depth: 50, at: 'wall', chance: 0.7 },
];
const STORE: Item[] = [
  { name: 'rope coil', kind: 'low', along: 50, depth: 50, at: 'wall', count: [1, 2] },
  { name: 'crates', kind: 'crate', along: 50, depth: 50, at: 'wall', count: [1, 2] },
  { name: 'barrels', kind: 'crate', along: 50, depth: 50, at: 'wall', chance: 0.6 },
];

function tryShip(seed: number, size: SizeScale): MapDef | null {
  const rng = new Rng(seed);
  const L = snap(Math.max(1500, rng.float(2500, 2750) * size.len)), D = snap(Math.max(600, rng.float(660, 740) * Math.min(1.1, size.depth)));
  const seaX = snap(300 * size.yard), seaY = snap(170 * size.yard);
  const width = L + seaX * 2, height = D + seaY * 2;
  const x0 = seaX, y0 = seaY, x1 = x0 + L, y1 = y0 + D;
  const deck: PlanRoom = { type: 'courtyard', x: x0, y: y0, w: L, h: D };
  const rooms: PlanRoom[] = [deck];
  const open = new Openings(rng);

  // The superstructure: aft rooms | corridor | cabins | bridge, with walkways down both sides.
  const side = snap(rng.float(100, 120));
  const stern = snap(Math.max(240, rng.float(240, 280) * Math.min(1, size.len + 0.2)));
  const sy0 = y0 + side, sy1 = y1 - side;
  const aftW = snap(rng.float(150, 180)), corW = 110, cabW = snap(rng.float(150, 180)), brW = snap(rng.float(120, 140));
  const sx0 = x0 + stern;
  const corridor: PlanRoom = { type: 'hallway', x: sx0 + aftW, y: sy0, w: corW, h: sy1 - sy0 };
  const bridge: PlanRoom = { type: 'bridge', x: sx0 + aftW + corW + cabW, y: sy0, w: brW, h: sy1 - sy0 };
  const aft = splitEven(rng, sy0, sy1, 190, 300).map((s, i): PlanRoom => ({ type: i === 0 ? 'engine' : 'kitchen', x: sx0, y: s.a, w: aftW, h: s.b - s.a }));
  const cabins = splitEven(rng, sy0, sy1, 150, 240).map((s): PlanRoom => ({ type: 'cabin', x: sx0 + aftW + corW, y: s.a, w: cabW, h: s.b - s.a }));
  if (aft.length < 2 || cabins.length < 2) return null;
  if (aft.length > 2) aft[aft.length - 1].type = 'engine';
  const superRooms = [corridor, bridge, ...aft, ...cabins];
  const sup: Rect = { x: sx0, y: sy0, w: aftW + corW + cabW + brW, h: sy1 - sy0 };
  rooms.push(...superRooms);
  // Corridor: hatches out to both side walkways; every room opens off it; the bridge has doors at both ends.
  if (!open.add(sideEdge(corridor, 'n'), DOOR, 'door', { margin: 12, outside: true })) return null;
  if (!open.add(sideEdge(corridor, 's'), DOOR, 'door', { margin: 12, outside: true })) return null;
  for (const r of [...aft, ...cabins]) if (!open.door(r, corridor, 20)) return null;
  for (const end of ['n', 's'] as const) if (!open.add(sideEdge(bridge, end), DOOR, 'door', { margin: 10, outside: true })) return null;
  // From the cabins into the bridge, sometimes.
  if (rng.chance(0.6)) open.door(rng.pick(cabins), bridge, 20);
  // The bridge looks out over the deck: glass all along its front, a door in the middle sometimes.
  const brFront = sideEdge(bridge, 'e');
  if (rng.chance(0.5)) open.add(brFront, DOOR, 'door', { margin: 120, outside: true });
  open.glass(brFront, { endGap: WALL + 16 });
  // Portholes on the aft face of the engine room and galley.
  for (const r of aft) open.add(sideEdge(r, 'w'), 40, 'window', { margin: 50, outside: true, name: 'porthole' });

  // The forecastle near the bow: a couple of store rooms.
  const bow = snap(rng.float(230, 270));
  const fw = snap(rng.float(220, 270));
  const fy0 = y0 + side + snap(rng.float(20, 60)), fy1 = y1 - side - snap(rng.float(20, 60));
  const fx = x1 - bow - fw;
  const fcRooms = splitEven(rng, fy0, fy1, 180, 280).map((s): PlanRoom => ({ type: 'storeroom', x: fx, y: s.a, w: fw, h: s.b - s.a }));
  if (fcRooms.length < 2) return null;
  rooms.push(...fcRooms);
  for (const r of fcRooms) if (!open.add(sideEdge(r, 'w'), DOOR, 'door', { margin: 24, outside: true })) return null;
  open.add(sideEdge(fcRooms[0], 'n'), DOOR, 'door', { margin: 30, outside: true });
  open.add(sideEdge(fcRooms[fcRooms.length - 1], 's'), DOOR, 'door', { margin: 30, outside: true });
  for (let i = 0; i + 1 < fcRooms.length; i++) if (rng.chance(0.5)) open.door(fcRooms[i], fcRooms[i + 1]);
  for (const r of fcRooms) open.add(sideEdge(r, 'e'), 40, 'window', { margin: 40, outside: true, name: 'porthole' });
  const fc: Rect = { x: fx, y: fy0, w: fw, h: fy1 - fy0 };

  const spawns: Spawn[] = [
    { x: x0 + snap(stern / 2), y: snap(rng.float(y0 + 160, y1 - 160)), angle: 0 },
    { x: x1 - snap(bow / 2), y: snap(rng.float(y0 + 160, y1 - 160)), angle: Math.PI },
  ];

  const insideDeck = interior(deck);
  const keepOff = [grow(sup, WALL / 2 + PASS + 20), grow(fc, WALL / 2 + PASS + 20)];
  const map = finishBuilding({
    rng, env: 'ship', width, height, house: deck, rooms, openings: open, spawns, outdoor: 'water',
    entries: spawns.map((s) => ({ x: s.x, y: s.y })), // Last Stand: bots climb aboard at either end
    yardMargin: 0,
    decorate: (p) => {
      for (const r of aft) p.furnish(r, r.type === 'engine' ? ENGINE : GALLEY);
      for (const r of cabins) p.furnish(r, CABIN);
      p.furnish(bridge, BRIDGE);
      for (const r of fcRooms) p.furnish(r, STORE);
      containers(p, { x: sup.x + sup.w + WALL / 2 + 110, y: insideDeck.y + 30, w: fc.x - (sup.x + sup.w) - 220 - WALL, h: insideDeck.h - 60 });
      // Bollards, winches and hatches on the open decks.
      const sternDeck: Rect = { x: insideDeck.x, y: insideDeck.y, w: stern - 30, h: insideDeck.h };
      const bowDeck: Rect = { x: x1 - bow + 30, y: insideDeck.y, w: bow - 40, h: insideDeck.h };
      for (const d of [sternDeck, bowDeck]) {
        placeFree(p, 'winch', 'crate', 60, 60, d, keepOff);
        for (let i = rng.int(2, 3); i > 0; i--) placeFree(p, 'bollard', 'low', 30, 30, d, keepOff, 30, false);
        if (rng.chance(0.6)) placeFree(p, 'rope coil', 'low', 50, 50, d, keepOff, 30, false);
      }
      placeFree(p, 'life raft', 'crate', 40, 80, sternDeck, keepOff);
    },
  });
  if (!map) return null;
  // Steel everywhere: nothing on a ship can be breached.
  const hull = outlineOf(map, (r) => r.type === 'courtyard');
  for (const b of map.blocks) {
    if (b.kind !== 'wall') continue;
    delete b.breakable; delete b.exterior;
    if (b.x <= 0 || b.y <= 0 || b.x + b.w >= map.width || b.y + b.h >= map.height) continue; // the map's edge
    if (b.name) continue;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const onHull = !!hull && ((b.h > b.w && (Math.abs(cx - hull.x) < 2 || Math.abs(cx - hull.x - hull.w) < 2)) || (b.w > b.h && (Math.abs(cy - hull.y) < 2 || Math.abs(cy - hull.y - hull.h) < 2)));
    b.name = onHull ? 'hull' : 'bulkhead';
  }
  return map;
}

/** Container stacks: bays of steel boxes lying along the ship, with lanes between them. */
function containers(p: Placer, area: Rect): void {
  const { rng } = p;
  const CL = 240, CW = 60;
  const lane = () => snap(rng.float(90, 130));
  let x = area.x + snap(rng.float(0, 40));
  while (x + CL <= area.x + area.w) {
    // Each bay is a column of containers with a gap or two to run through.
    let y = area.y + snap(rng.float(0, 30));
    while (y + CW <= area.y + area.h) {
      // A stack of containers side by side (they touch, so check the whole stack fits, then add each).
      let n = Math.min(rng.int(2, 4), Math.floor((area.y + area.h - y) / CW));
      while (n >= 1 && !p.fits({ x, y, w: CL, h: n * CW }, area)) n--;
      if (n < 1) { y += 20; continue; }
      for (let i = 0; i < n; i++) p.add({ x, y: y + i * CW, w: CL, h: CW, kind: 'crate', name: 'container' });
      y += n * CW + lane();
    }
    x += CL + lane();
  }
  // A few loose boxes and hatch covers in the lanes.
  for (let i = rng.int(1, 3); i > 0; i--) placeFree(p, 'crates', 'crate', 50, 50, area);
  for (let i = rng.int(1, 2); i > 0; i--) placeFree(p, 'hatch', 'low', 120, 80, area);
}

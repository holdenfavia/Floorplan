import type { Block, MapDef, Spawn } from './map';
import type { Rect } from './types';
import {
  DOOR, PASS, Rng, SIDES, WALL, Openings, finishBuilding, grow, interior, overlaps, sideEdge, snap, splitEven, withRetries,
  type Item, type Placer, type PlanRoom, type Side,
  NORMAL_SIZE, type SizeScale,
} from './genkit';

/**
 * Walled compound generator (Holden approved the concept in project files visuals/compound/).
 *
 *            desert                                     desert
 *      +==========================================================+
 *      ||  wash  |      main house: majlis, kitchen, bedrooms     ||
 *      ||  house +---[]------[]---------[]-------[]--------+      ||
 *  Blue []                                                  [] Orange
 *  gate []   courtyard: well, palms, pickup, low mud walls      back gate
 *      ||                                                         ||
 *      ||  +--[]---------+                     +----[]-------+    ||
 *      ||  | guest house |                     | storehouse  |    ||
 *      +==========================================================+
 *
 * A high mud-brick wall all round (it can't be breached) with only two ways in: a wide double gate on
 * Blue's side and a small back door on Orange's. Inside, flat-roofed buildings stand against the wall
 * round an open courtyard. Their walls are mud brick: breaching charges blow holes in them.
 * Every round shuffles where the buildings, gates and props go.
 */

const OUTER = 26; // extra thickness on the outside of the perimeter wall

export function generateCompound(seed: number, size: SizeScale = NORMAL_SIZE): MapDef {
  return withRetries(seed, (s) => tryCompound(s, size), 'compound');
}

const MAJLIS: Item[] = [
  { name: 'cushions', kind: 'low', along: 120, depth: 26, at: 'wall', count: [2, 3] },
  { name: 'low table', kind: 'low', along: 60, depth: 40, at: 'center', chance: 0.6 },
  { name: 'chest', kind: 'crate', along: 70, depth: 36, at: 'wall', chance: 0.6 },
];
const KITCHEN: Item[] = [
  { name: 'stove', kind: 'low', along: 90, depth: 40, at: 'wall' },
  { name: 'shelf', kind: 'crate', along: 100, depth: 26, at: 'wall' },
  { name: 'jars', kind: 'low', along: 50, depth: 40, at: 'wall', chance: 0.7 },
  { name: 'sacks', kind: 'low', along: 60, depth: 50, at: 'wall', chance: 0.6 },
];
const BEDROOM: Item[] = [
  { name: 'mattress', kind: 'low', along: 90, depth: 120, at: 'wall' },
  { name: 'chest', kind: 'crate', along: 70, depth: 36, at: 'wall', chance: 0.7 },
  { name: 'wardrobe', kind: 'crate', along: 90, depth: 30, at: 'wall', chance: 0.5 },
];
const STORE: Item[] = [
  { name: 'crates', kind: 'crate', along: 100, depth: 50, at: 'wall', count: [1, 2] },
  { name: 'sacks', kind: 'low', along: 90, depth: 50, at: 'wall', count: [1, 2] },
  { name: 'barrels', kind: 'crate', along: 50, depth: 50, at: 'wall', chance: 0.7 },
  { name: 'motorbike', kind: 'low', along: 90, depth: 34, at: 'center', chance: 0.6 },
  { name: 'crates', kind: 'crate', along: 50, depth: 50, at: 'center', chance: 0.6 },
];
const BATH: Item[] = [
  { name: 'vanity', kind: 'low', along: 60, depth: 30, at: 'wall' },
  { name: 'jars', kind: 'low', along: 40, depth: 40, at: 'wall', chance: 0.5 },
];

function tryCompound(seed: number, size: SizeScale): MapDef | null {
  const rng = new Rng(seed);
  // Never smaller than 1300 x 1100 inside the wall: the gate band and the south buildings need it.
  const L = snap(Math.max(1300, rng.float(1650, 1850) * size.len)), D = snap(Math.max(1100, rng.float(1150, 1300) * size.depth));
  const yardX = snap(400 * size.yard), yardY = snap(240 * size.yard);
  const width = L + yardX * 2, height = D + yardY * 2;
  const x0 = yardX, y0 = yardY, x1 = x0 + L, y1 = y0 + D;
  const yard: PlanRoom = { type: 'courtyard', x: x0, y: y0, w: L, h: D };
  const rooms: PlanRoom[] = [yard];
  const open = new Openings(rng);
  /** Buildings: [outline, rooms, the side that faces the courtyard]. */
  const buildings: { box: Rect; rooms: PlanRoom[]; front: Side }[] = [];

  // The main house stands against the north (or, after mirroring, south) wall.
  const mainW = snap(Math.max(700, L * rng.float(0.5, 0.62))), mainD = snap(rng.float(380, 440));
  const mainX = rng.chance(0.5) ? x1 - mainW : x0 + snap(rng.float(220, L - mainW - 220 > 220 ? L - mainW - 220 : 220));
  const main: Rect = { x: mainX, y: y0, w: mainW, h: mainD };
  const mainRooms: PlanRoom[] = [];
  const slots = splitEven(rng, main.x, main.x + main.w, 220, 380);
  if (slots.length < 3) return null;
  const majlisAt = rng.int(0, slots.length - 1);
  slots.forEach((s, i) => {
    const w = s.b - s.a;
    if (i === majlisAt) { mainRooms.push({ type: 'living', x: s.a, y: y0, w, h: mainD }); return; }
    // Other slots: a front room on the courtyard with a back room behind it (or one deep room).
    if (rng.chance(0.65)) {
      const cut = y0 + snap(mainD * rng.float(0.42, 0.55));
      mainRooms.push({ type: 'kitchen', x: s.a, y: cut, w, h: y0 + mainD - cut });
      mainRooms.push({ type: 'bedroom', x: s.a, y: y0, w, h: cut - y0 });
    } else mainRooms.push({ type: 'bedroom', x: s.a, y: y0, w, h: mainD });
  });
  // Front rooms: one kitchen at most, the rest bedrooms; the smallest back room is a washroom.
  const fronts = mainRooms.filter((r) => r.y + r.h === y0 + mainD && r.type !== 'living');
  fronts.forEach((r, i) => { if (r.type === 'kitchen' && i > 0) r.type = 'bedroom'; });
  const backs = mainRooms.filter((r) => r.y === y0 && r.h < mainD).sort((p, q) => p.w - q.w);
  if (backs.length >= 2) backs[0].type = 'bathroom';
  buildings.push({ box: main, rooms: mainRooms, front: 's' });

  // Guest house and storehouse against the south wall, at opposite ends.
  const grows = Math.max(1, size.len); // Large and Gigantic: bigger outbuildings to fill the bigger courtyard
  const guestW = snap(rng.float(400, 500) * grows), guestD = snap(rng.float(280, 340));
  const storeW = snap(rng.float(360, 460) * grows), storeD = snap(rng.float(280, 330));
  const guestWest = rng.chance(0.5);
  const gx = guestWest ? x0 + snap(rng.float(0, 160)) : x1 - guestW - snap(rng.float(0, 160));
  const sx = guestWest ? x1 - storeW - snap(rng.float(0, 160)) : x0 + snap(rng.float(0, 160));
  const guest: Rect = { x: gx, y: y1 - guestD, w: guestW, h: guestD };
  const store: Rect = { x: sx, y: y1 - storeD, w: storeW, h: storeD };
  const split = guest.x + snap(guestW * rng.float(0.5, 0.62));
  const guestRooms: PlanRoom[] = [
    { type: 'living', x: guest.x, y: guest.y, w: split - guest.x, h: guestD },
    { type: 'bedroom', x: split, y: guest.y, w: guest.x + guestW - split, h: guestD },
  ];
  if (!guestWest) guestRooms.reverse();
  buildings.push({ box: guest, rooms: guestRooms, front: 'n' });
  buildings.push({ box: store, rooms: [{ type: 'storeroom', ...store }], front: 'n' });

  // A little wash house in a free corner on the main house's side, if it fits.
  const washW = snap(rng.float(170, 210));
  const washX = main.x - x0 >= washW + 140 ? x0 : x1 - (main.x + main.w) >= washW + 140 ? x1 - washW : -1;
  if (washX >= 0) {
    const wash: Rect = { x: washX, y: y0, w: washW, h: washW };
    buildings.push({ box: wash, rooms: [{ type: 'bathroom', ...wash }], front: 's' });
  }

  for (const b of buildings) {
    rooms.push(...b.rooms);
    const isFront = (r: PlanRoom) => (b.front === 's' ? r.y + r.h === b.box.y + b.box.h : r.y === b.box.y);
    // Front rooms open onto the courtyard; back rooms open into the room in front of them.
    for (const r of b.rooms) {
      if (isFront(r)) { if (!open.add(sideEdge(r, b.front), DOOR, 'door', { margin: 30, outside: true })) return null; }
      else {
        const f = b.rooms.find((q) => isFront(q) && q.x === r.x);
        if (!f || !open.door(r, f, 20)) return null;
      }
    }
    // Neighbouring front rooms sometimes have a door between them.
    const fr = b.rooms.filter(isFront);
    for (let i = 0; i + 1 < fr.length; i++) if (rng.chance(0.35)) open.door(fr[i], fr[i + 1]);
    // Small shuttered windows with grilles on the courtyard side and the open ends.
    for (const r of b.rooms) {
      for (const side of SIDES) {
        const e = sideEdge(r, side);
        const onBox = side === 'n' ? r.y === b.box.y : side === 's' ? r.y + r.h === b.box.y + b.box.h : side === 'w' ? r.x === b.box.x : r.x + r.w === b.box.x + b.box.w;
        const onPerimeter = side === 'n' ? e.at === y0 : side === 's' ? e.at === y1 : side === 'w' ? e.at === x0 : e.at === x1;
        if (!onBox || onPerimeter || e.b - e.a < 180 || !rng.chance(r.type === 'bathroom' ? 0.4 : 0.7)) continue;
        open.add(e, 60, 'window', { margin: 40, outside: true, name: 'grille' });
      }
    }
  }

  // The gates: a wide double gate on the west wall, a small door on the east, in the free middle band.
  const bandTop = y0 + mainD + 80, bandBottom = y1 - Math.max(guestD, storeD) - 80;
  if (bandBottom - bandTop < 200) return null;
  const ga = snap(rng.float(bandTop, bandBottom - DOOR * 2));
  const westWall = { axis: 'v' as const, at: x0, a: y0, b: y1 };
  open.put(westWall, ga, ga + DOOR, 'door', { outside: true });
  open.put(westWall, ga + DOOR, ga + DOOR * 2, 'door', { outside: true });
  const ba = snap(rng.float(bandTop, bandBottom - DOOR));
  open.put({ axis: 'v', at: x1, a: y0, b: y1 }, ba, ba + DOOR, 'door', { outside: true });

  // The perimeter wall is thick: extra mud brick on its outside, with gaps at the gates, and corner towers.
  const fixed: Block[] = [];
  const thick = (r: Rect) => fixed.push({ ...r, kind: 'wall', name: 'compound wall' });
  const o = WALL / 2;
  thick({ x: x0 - o - OUTER, y: y0 - o - OUTER, w: L + (o + OUTER) * 2, h: OUTER });
  thick({ x: x0 - o - OUTER, y: y1 + o, w: L + (o + OUTER) * 2, h: OUTER });
  // The thick part stops a little short of each gate, so nobody gets wedged in a narrow notch there.
  const FLARE = 70;
  thick({ x: x0 - o - OUTER, y: y0 - o, w: OUTER, h: ga - FLARE - (y0 - o) });
  thick({ x: x0 - o - OUTER, y: ga + DOOR * 2 + FLARE, w: OUTER, h: y1 + o - ga - DOOR * 2 - FLARE });
  thick({ x: x1 + o, y: y0 - o, w: OUTER, h: ba - FLARE - (y0 - o) });
  thick({ x: x1 + o, y: ba + DOOR + FLARE, w: OUTER, h: y1 + o - ba - DOOR - FLARE });
  for (const [cx, cy] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
    fixed.push({ x: cx - 46, y: cy - 46, w: 92, h: 92, kind: 'wall', name: 'tower' });
  }

  const spawns: Spawn[] = [
    { x: 120, y: snap(Math.min(height - 160, Math.max(160, ga + DOOR + rng.float(-120, 120)))), angle: 0 },
    { x: width - 120, y: snap(Math.min(height - 160, Math.max(160, ba + DOOR / 2 + rng.float(-120, 120)))), angle: Math.PI },
  ];

  // Rugs on the floors of the bigger rooms (drawn only, nothing to bump into).
  const rugs: PlanRoom[] = [];
  for (const r of rooms) {
    if (r.type !== 'living' && !(r.type === 'bedroom' && rng.chance(0.5))) continue;
    const f = interior(r);
    const w = snap(Math.min(f.w - 60, rng.float(140, 300))), h = snap(Math.min(f.h - 60, rng.float(120, 220)));
    if (w < 80 || h < 80) continue;
    rugs.push({ type: 'rug', x: snap(f.x + (f.w - w) / 2), y: snap(f.y + (f.h - h) / 2), w, h });
  }

  const insideYard: Rect = interior(yard);
  const map = finishBuilding({
    rng, env: 'compound', width, height, house: yard, rooms, openings: open, spawns, fixed,
    outdoor: 'sand', floors: rugs,
    keepClear: [
      { x: x0 - 40, y: ga - 30, w: 260, h: DOOR * 2 + 60 }, // just inside the main gate
      { x: x1 - 220, y: ba - 30, w: 260, h: DOOR + 60 },
    ],
    yardMargin: OUTER + PASS + 40,
    decorate: (p) => {
      for (const b of buildings) {
        for (const r of b.rooms) {
          if (r.type === 'living') p.furnish(r, MAJLIS);
          else if (r.type === 'kitchen') p.furnish(r, KITCHEN);
          else if (r.type === 'bedroom') p.furnish(r, BEDROOM);
          else if (r.type === 'storeroom') p.furnish(r, STORE);
          else if (r.type === 'bathroom') p.furnish(r, BATH);
        }
      }
      courtyardProps(p, insideYard, buildings.map((b) => grow(b.box, WALL / 2 + PASS + 10)));
      desert(p, spawns, width, height);
    },
  });
  if (!map) return null;
  // Mud brick everywhere: name the walls so they're drawn that way.
  for (const b of map.blocks) {
    if (b.kind === 'wall' && !b.name) b.name = b.breakable ? 'mud brick' : 'compound wall';
  }
  return map;
}

/** Courtyard: a well near the middle, palms, a pickup, a water tank, low mud walls and clutter. */
function courtyardProps(p: Placer, area: Rect, buildings: Rect[]): void {
  const { rng } = p;
  const place = (name: string, kind: 'crate' | 'low', w: number, h: number, where: Rect = area, tries = 50) => {
    for (let i = 0; i < tries; i++) {
      const turn = rng.chance(0.5);
      const bw = turn ? h : w, bh = turn ? w : h;
      const b: Block = { x: snap(rng.float(where.x, where.x + where.w - bw)), y: snap(rng.float(where.y, where.y + where.h - bh)), w: bw, h: bh, kind, name };
      if (!buildings.some((q) => overlaps(b, q)) && p.fits(b, area)) { p.add(b); return true; }
    }
    return false;
  };
  const mid: Rect = { x: area.x + area.w * 0.35, y: area.y + area.h * 0.38, w: area.w * 0.3, h: area.h * 0.24 };
  place('well', 'low', 100, 100, mid);
  for (let i = rng.int(1, 2); i > 0; i--) place('palm', 'crate', 34, 34);
  place('pickup', 'crate', 80, 180);
  if (rng.chance(0.7)) place('water tank', 'crate', 96, 96);
  for (let i = rng.int(2, 3); i > 0; i--) place('mud wall', 'low', 26, snap(rng.float(110, 200)));
  if (rng.chance(0.6)) place('oven', 'crate', 56, 56);
  for (let i = rng.int(1, 2); i > 0; i--) place('sacks', 'low', 90, 50);
  if (rng.chance(0.7)) place('jerrycans', 'low', 60, 34);
  if (rng.chance(0.5)) place('hay', 'low', 60, 44);
}

/** Outside the walls: sandbags ahead of each spawn, a burnt-out car, rubble and scrub. */
function desert(p: Placer, spawns: Spawn[], width: number, height: number): void {
  const { rng } = p;
  for (const s of spawns) {
    const ahead = s.angle === 0 ? 1 : -1;
    p.placeYard('sandbags', 'low', 40, 130, { x: s.x + ahead * 160 - 20, y: s.y - 200, w: 40, h: 400 });
  }
  const whole = { x: 0, y: 0, w: width, h: height };
  p.placeYard('wreck', 'crate', 170, 80, rng.chance(0.5) ? { x: 0, y: 0, w: width, h: 240 } : { x: 0, y: height - 240, w: width, h: 240 });
  for (let i = rng.int(2, 3); i > 0; i--) p.placeYard('rubble', 'low', 90, 60, whole);
  for (let i = rng.int(3, 5); i > 0; i--) p.placeYard('scrub', 'low', 50, 50, whole);
  for (let i = rng.int(1, 2); i > 0; i--) p.placeYard('sandbags', 'low', 130, 40, whole);
  if (rng.chance(0.6)) p.placeYard('jerrycans', 'low', 60, 34, whole);
}

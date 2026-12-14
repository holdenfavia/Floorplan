import { generateHouse } from './housegen';
import type { Block, BlockKind, DoorDef, Ground, Label, MapDef, Room, RoomType, Sign } from './map';
import type { Rect } from './types';

/**
 * The training range map. Everything is outdoors on grass, with gravel paths between three areas:
 *
 *   +----------------------+  +------------------------+
 *   |  FIRING RANGE        |  |  ARMORY (hand made)    |   parking lot
 *   |  targets <- benches  |  +------------------------+
 *   |                      |  plaza
 *   +----------------------+  (spawn,    +---------------------------+
 *   +------------+ INSTRUCTOR terminals) |  BIG RANDOM HOUSE           |
 *   | SHOOT HOUSE| (by the door)           |  (plywood, dirt floor)     |
 *   +------------+                         +---------------------------+
 *   park with trees
 *
 * The armory is drawn by hand below. The house comes from the normal house generator in "big" mode
 * and is dropped into the bottom right corner, so pressing "New house" just swaps that part.
 */

export const TRAINING_W = 4100;
export const TRAINING_H = 2650;
const BORDER = 24;
const T = 16; // wall thickness

/** Where the player starts and comes back to after going down. */
export const TRAINING_SPAWN = { x: 1560, y: 1300, angle: Math.PI };

/** The armory's top-left corner. Everything inside it is measured from here. */
export const ARMORY = { x: 2100, y: 180, w: 1200, h: 820 };
/** The space the random house (with its small yard) is centred in. */
export const HOUSE_AREA: Rect = { x: 1900, y: 1240, w: TRAINING_W - BORDER - 1900, h: TRAINING_H - BORDER - 1240 };

/** The plywood shoot house next to the instructor: rooms with center-fed and corner-fed doors. */
export const SHOOT_HOUSE = { x: 300, y: 1290, w: 800, h: 580 };
/** Where the instructor stands, outside the shoot house's door. */
export const INSTRUCTOR = { x: 1180, y: 1520 };

/** A spot an enemy starts at. patrol: points it walks between, in order, then back to the start. */
export interface Post { x: number; y: number; angle: number; patrol?: { x: number; y: number }[] }

/** Range targets: where they stand, and the moving one's track. */
export interface TargetSpot { x: number; y: number; angle?: number; patrol?: { x: number; y: number }[] }

export interface TrainingStation { x: number; y: number; action: TrainingAction }
export type TrainingAction = 'armory' | 'house' | 'newhouse' | 'clear' | 'mix' | 'difficulty';

export interface TrainingLayout {
  map: MapDef;
  armoryPosts: Post[];
  house: Rect; // the house's own map area (yard included), for "who is inside" checks
  houseRooms: Room[]; // the house's rooms, where its enemies go
  targets: TargetSpot[];
  stations: TrainingStation[];
}

// ------------------------------------------------------------------------------- helpers

const wall = (x0: number, y0: number, x1: number, y1: number, name?: string): Block => ({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, kind: 'wall', name });
const box = (x0: number, y0: number, x1: number, y1: number, kind: BlockKind, name: string): Block => ({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, kind, name });
const ground = (x0: number, y0: number, x1: number, y1: number, kind: Ground['kind']): Ground => ({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, kind });

/** A wall line from a to b, broken by openings. Each opening is [from, to, 'door' | 'open' | 'window' | 'cage', startsOpen?]. */
type Gap = [number, number, 'door' | 'open' | 'window' | 'cage', boolean?];
function line(axis: 'h' | 'v', at: number, a: number, b: number, gaps: Gap[], blocks: Block[], doors: DoorDef[]): void {
  const rect = (p: number, q: number): Rect => axis === 'h' ? { x: p, y: at - T / 2, w: q - p, h: T } : { x: at - T / 2, y: p, w: T, h: q - p };
  let cur = a;
  for (const [p, q, kind, open] of [...gaps].sort((g, h) => g[0] - h[0])) {
    if (p > cur) blocks.push({ ...rect(cur, p), kind: 'wall' });
    if (kind === 'door') doors.push({ ...rect(p, q), startsOpen: !!open });
    else if (kind === 'window') blocks.push({ ...rect(p, q), kind: 'window', name: 'window' });
    else if (kind === 'cage') blocks.push({ ...rect(p, q), kind: 'window', name: 'cage' });
    cur = q;
  }
  if (b > cur) blocks.push({ ...rect(cur, b), kind: 'wall' });
}

// ------------------------------------------------------------------------------- the armory

/**
 *   0              420        760            1200
 *   +--roll-up-------+----------+--------------+ 0
 *   | garage (truck) []gun cage |   vault      |
 *   |                |  (racks) |  (ammo)      |
 *   +----arch--------+=mesh[]===+-----[]-------+ 330
 *   |               main corridor             [] 470   east door
 *   +---arch----+-------[]---------+----[]-----+ 470
 *   | lobby     |   briefing room  [] office   |
 *   | (desk)    |   (tables)       |  (desk)   |
 *   +--[]-------+------------------+-----------+ 820
 *       front door
 */
function buildArmory(blocks: Block[], doors: DoorDef[], rooms: Room[], indoor: Rect[]): Post[] {
  const ox = ARMORY.x, oy = ARMORY.y;
  const b: Block[] = [], d: DoorDef[] = [];
  // Outside walls.
  line('h', 0, -T / 2, 1200 + T / 2, [[120, 280, 'open']], b, d); // garage roll-up door (left open)
  line('h', 820, -T / 2, 1200 + T / 2, [[150, 230, 'door'], [470, 550, 'window'], [660, 740, 'window'], [920, 1000, 'window']], b, d);
  line('v', 0, T / 2, 820 - T / 2, [[110, 190, 'window'], [370, 430, 'window'], [560, 640, 'window']], b, d);
  line('v', 1200, T / 2, 820 - T / 2, [[360, 440, 'door'], [600, 680, 'window']], b, d);
  // Inside walls. The gun cage's front is wire mesh: you can see and shoot through it, not walk.
  line('h', 330, T / 2, 1200 - T / 2, [[150, 270, 'open'], [428, 550, 'cage'], [550, 630, 'door'], [630, 752, 'cage'], [900, 980, 'door']], b, d);
  line('h', 470, T / 2, 1200 - T / 2, [[140, 260, 'open'], [560, 640, 'door', true], [960, 1040, 'door']], b, d);
  line('v', 420, T / 2, 330 - T / 2, [[160, 240, 'door']], b, d);
  line('v', 760, T / 2, 330 - T / 2, [], b, d);
  line('v', 380, 470 + T / 2, 820 - T / 2, [], b, d);
  line('v', 820, 470 + T / 2, 820 - T / 2, [[600, 680, 'door']], b, d);

  // Furniture.
  b.push(
    // Garage: a truck parked inside, a workbench, a tool chest and oil drums.
    box(300, 50, 390, 250, 'crate', 'truck'),
    box(10, 90, 44, 250, 'low', 'workbench'),
    box(12, 16, 52, 56, 'crate', 'tool chest'),
    box(16, 276, 60, 320, 'crate', 'barrels'),
    // Gun cage: racks along the walls, a cleaning table.
    box(440, 10, 740, 34, 'crate', 'gun rack'),
    box(716, 60, 744, 250, 'crate', 'gun rack'),
    box(520, 140, 640, 190, 'low', 'table'),
    box(440, 262, 484, 300, 'crate', 'ammo crate'),
    // Vault: stacks of ammo crates and a pallet.
    box(796, 24, 856, 140, 'crate', 'ammo crate'),
    box(1110, 20, 1184, 130, 'crate', 'ammo crate'),
    box(930, 150, 1030, 226, 'low', 'pallet'),
    box(1126, 222, 1184, 290, 'crate', 'crate'),
    // Corridor: a row of lockers and a bench.
    box(300, 438, 520, 462, 'crate', 'lockers'),
    box(680, 442, 790, 462, 'low', 'bench'),
    // Lobby: an L-shaped front desk and a sofa.
    box(200, 636, 360, 670, 'low', 'front desk'),
    box(326, 556, 360, 636, 'low', 'front desk'),
    box(16, 520, 60, 640, 'low', 'sofa'),
    // Briefing room: two long tables and a lectern.
    box(470, 556, 730, 598, 'low', 'table'),
    box(470, 680, 730, 722, 'low', 'table'),
    box(398, 620, 428, 670, 'low', 'lectern'),
    // Office: desk, filing cabinets, a safe.
    box(1040, 556, 1140, 600, 'low', 'desk'),
    box(1150, 700, 1190, 806, 'crate', 'filing cabinet'),
    box(838, 756, 888, 806, 'crate', 'safe'),
  );
  const shift = <R extends Rect>(r: R): R => ({ ...r, x: r.x + ox, y: r.y + oy });
  blocks.push(...b.map(shift));
  doors.push(...d.map(shift));
  const room = (type: RoomType, x0: number, y0: number, x1: number, y1: number): Room =>
    shift({ type, x: x0 + T / 2, y: y0 + T / 2, w: x1 - x0 - T, h: y1 - y0 - T });
  rooms.push(
    room('concrete', 0, 0, 420, 330), room('concrete', 420, 0, 760, 330), room('concrete', 760, 0, 1200, 330),
    room('hallway', 0, 330, 1200, 470),
    room('kitchen', 0, 470, 380, 820), room('study', 380, 470, 820, 820), room('study', 820, 470, 1200, 820),
  );
  indoor.push({ x: ox - T / 2, y: oy - T / 2, w: 1200 + T, h: 820 + T });

  const at = (x: number, y: number, tx: number, ty: number): Post => ({ x: ox + x, y: oy + y, angle: Math.atan2(ty - y, tx - x) });
  const corridor: Post = { x: ox + 90, y: oy + 400, angle: 0, patrol: [{ x: ox + 1110, y: oy + 400 }] };
  return [
    at(220, 200, 200, 0), // garage, watching the roll-up door
    at(250, 290, 0, 290), // garage, behind the truck's tail
    at(600, 250, 590, 330), // gun cage, watching its door through the mesh
    at(1000, 110, 940, 330), // vault
    at(1070, 292, 760, 200), // vault, by the pallet
    corridor,
    at(280, 590, 190, 820), // lobby, behind the front desk
    at(760, 760, 600, 470), // briefing room
    at(1100, 660, 1000, 470), // office
  ];
}

// ------------------------------------------------------------------------------- the shoot house

/**
 * An army-style shoot house: plywood walls on a dirt floor, no furniture, built to practise entries.
 *
 *   0          300         560        800
 *   +-----------+-----------+-----------+ 0
 *   | A         | B         | C         |
 *   | center-   | corner-   | center-   |
 *   | fed       | fed       | fed       |
 *   +---[]------+-------[]--+----[]-----+ 240
 *   |              hallway              [] entry (east)
 *   +-[]--------------+---------[]------+ 360
 *   | D corner-fed    | E center-fed    |
 *   +-----------------+-----------------+ 580
 *
 * A paper target stands in one hard corner of every room.
 */
function buildShootHouse(blocks: Block[], doors: DoorDef[], indoor: Rect[], plywood: Rect[], labels: Label[]): TargetSpot[] {
  const { x: ox, y: oy, w: W, h: H } = SHOOT_HOUSE;
  const b: Block[] = [], d: DoorDef[] = [];
  line('h', 0, -T / 2, W + T / 2, [], b, d);
  line('h', H, -T / 2, W + T / 2, [], b, d);
  line('v', 0, T / 2, H - T / 2, [], b, d);
  line('v', W, T / 2, H - T / 2, [[260, 340, 'door']], b, d);
  line('h', 240, T / 2, W - T / 2, [[110, 190, 'door'], [462, 542, 'door'], [640, 720, 'door']], b, d);
  line('h', 360, T / 2, W - T / 2, [[20, 100, 'door'], [560, 640, 'door']], b, d);
  line('v', 300, T / 2, 240 - T / 2, [], b, d);
  line('v', 560, T / 2, 240 - T / 2, [], b, d);
  line('v', 400, 360 + T / 2, H - T / 2, [], b, d);
  const shift = <R extends Rect>(r: R): R => ({ ...r, x: r.x + ox, y: r.y + oy });
  blocks.push(...b.map(shift));
  doors.push(...d.map(shift));
  const area = { x: ox - T / 2, y: oy - T / 2, w: W + T, h: H + T };
  indoor.push(area);
  plywood.push(area);
  // Room names painted on the dirt, the way a range crew sprays them.
  const paint = (x: number, y: number, text: string, size = 15) => labels.push({ x: ox + x, y: oy + y, text, size });
  paint(150, 110, 'A', 30); paint(150, 140, 'CENTER-FED');
  paint(430, 110, 'B', 30); paint(430, 140, 'CORNER-FED');
  paint(680, 110, 'C', 30); paint(680, 140, 'CENTER-FED');
  paint(200, 470, 'D', 30); paint(200, 500, 'CORNER-FED');
  paint(600, 470, 'E', 30); paint(600, 500, 'CENTER-FED');
  labels.push({ x: ox + W / 2, y: oy - 34, text: 'SHOOT HOUSE', size: 26 });
  // Paper targets in the hard corners (the corners beside each door that you can't see from outside).
  const target = (x: number, y: number, doorX: number, doorY: number): TargetSpot =>
    ({ x: ox + x, y: oy + y, angle: Math.atan2(doorY - y, doorX - x) });
  return [
    target(34, 206, 150, 240), // A: left of its door
    target(334, 206, 502, 240), // B: the far side of a corner-fed door
    target(766, 206, 680, 240), // C: right of its door
    target(366, 394, 60, 360), // D: the far side of a corner-fed door
    target(434, 394, 600, 360), // E: left of its door
  ];
}

// ------------------------------------------------------------------------------- signposts

/** Signposts at the paths' junctions. Each also gets a thin post block (you can't walk through it). */
const SIGNS: Sign[] = [
  { x: 1700, y: 1250, boards: [
    { text: 'Firing range', dir: 'nw' }, { text: 'Armory', dir: 'ne' }, { text: 'House', dir: 'se' },
    { text: 'Instructor', dir: 'sw' }, { text: 'Park', dir: 's' },
  ] },
  { x: 1310, y: 1380, boards: [
    { text: 'Firing range', dir: 'n' }, { text: 'Shoot house', dir: 'w' }, { text: 'Plaza', dir: 'e' },
  ] },
  { x: 2370, y: 1150, boards: [
    { text: 'Armory', dir: 'n' }, { text: 'Parking lot', dir: 'ne' }, { text: 'House', dir: 's' }, { text: 'Plaza', dir: 'w' },
  ] },
  { x: 1620, y: 1880, boards: [
    { text: 'Plaza', dir: 'n' }, { text: 'Park', dir: 'w' },
  ] },
];

// ------------------------------------------------------------------------------- the whole range

export function buildTrainingRange(houseSeed: number): TrainingLayout {
  const blocks: Block[] = [];
  const doors: DoorDef[] = [];
  const rooms: Room[] = [];
  const indoor: Rect[] = [];
  const labels: Label[] = [];
  const plywood: Rect[] = [];
  const W = TRAINING_W, H = TRAINING_H;

  // Map border: a tall fence.
  blocks.push(
    wall(0, 0, W, BORDER, 'fence'), wall(0, H - BORDER, W, H, 'fence'),
    wall(0, BORDER, BORDER, H - BORDER, 'fence'), wall(W - BORDER, BORDER, W, H - BORDER, 'fence'),
  );

  // --- Ground: grass everywhere, mown lanes on the range, gravel paths, a concrete plaza.
  const g: Ground[] = [];
  const LANE_TOP = 100, LANE_H = 210, LANES = 5;
  for (let i = 0; i < LANES; i++) g.push(ground(110, LANE_TOP + i * LANE_H, 1120, LANE_TOP + (i + 1) * LANE_H, i % 2 ? 'grass' : 'mown'));
  g.push(
    ground(60, 70, 110, LANE_TOP + LANES * LANE_H + 30, 'dirt'), // in front of the berm
    ground(1120, 70, 1310, LANE_TOP + LANES * LANE_H + 30, 'concrete'), // firing line
    ground(1180, 1180, 1260, 1340, 'path'), ground(1180, 1260, 1400, 1340, 'path'), // range to plaza
    ground(1360, 1040, 1800, 1560, 'concrete'), // plaza
    ground(1800, 1100, 2330, 1180, 'path'), ground(2250, 1000, 2330, 1180, 'path'), // plaza to armory front door
    ground(1800, 1400, 1960, 1480, 'path'), // plaza to the house yard
    ground(3300, 30, 4076, 1180, 'gravel'), // parking lot east of the armory
    ground(3300, 360 + ARMORY.y, 3400, 440 + ARMORY.y, 'path'), // armory east door
    ground(1100, 1550, 1360, 1630, 'path'), // plaza to the shoot house door
    ground(1500, 1560, 1580, 2620, 'path'), ground(400, 1900, 1580, 1980, 'path'), // park paths
  );

  // --- Firing range: back berm, shooting benches, distance markers.
  blocks.push(wall(60, 70, 110, LANE_TOP + LANES * LANE_H + 30, 'berm'));
  const BENCH_X = 1150;
  const targets: TargetSpot[] = [];
  const M = 28; // world units per metre (a player is about half a metre across)
  const laneTargets = [[10], [20], [30], [10, 20, 30], []];
  for (let i = 0; i < LANES; i++) {
    const cy = LANE_TOP + i * LANE_H + LANE_H / 2;
    blocks.push(box(BENCH_X, cy - 40, BENCH_X + 36, cy + 40, 'low', 'bench'));
    for (const m of laneTargets[i]) {
      const x = BENCH_X - m * M;
      targets.push({ x, y: cy + (laneTargets[i].length > 1 ? (m - 20) * 2 : 0) });
      labels.push({ x, y: cy + 62, text: `${m} m` });
    }
    // Lane numbers painted on the firing line.
    labels.push({ x: BENCH_X + 100, y: cy + 6, text: String(i + 1), size: 34 });
    if (i > 0) blocks.push(box(BENCH_X - 4, LANE_TOP + i * LANE_H - 4, BENCH_X + 40, LANE_TOP + i * LANE_H + 4, 'low', 'rail'));
  }
  // The last lane has a target that walks side to side at 20 m.
  const movY = LANE_TOP + 4 * LANE_H + LANE_H / 2;
  targets.push({ x: BENCH_X - 20 * M, y: movY - 70, patrol: [{ x: BENCH_X - 20 * M, y: movY + 70 }] });
  labels.push({ x: BENCH_X - 20 * M, y: movY + 98, text: '20 m (moving)' });
  labels.push({ x: 600, y: 60, text: 'FIRING RANGE', size: 30 });
  // A low fence along the bottom of the range, open at the firing line end.
  blocks.push(box(110, 1196, 1100, 1214, 'low', 'fence'));

  // --- Park in the south west: trees, bushes and benches to practise moving between cover.
  const trees: [number, number, number][] = [
    [200, 1400, 46], [230, 1760, 50], [180, 2160, 54], [560, 2120, 46], [900, 2240, 58], [1260, 2120, 44], [380, 2420, 50], [1100, 2460, 48],
    [2000, 140, 40], [1820, 420, 52], [1700, 800, 44], [1880, 980, 36], [1460, 640, 50],
  ];
  for (const [x, y, r] of trees) blocks.push(box(x - r / 2, y - r / 2, x + r / 2, y + r / 2, 'crate', 'tree'));
  const bushes: [number, number, number, number][] = [
    [300, 2000, 140, 30], [760, 2020, 30, 120], [1180, 2300, 130, 30], [700, 2380, 30, 100],
    [1640, 1660, 120, 30], [1700, 2000, 30, 140], [1650, 2380, 140, 30],
  ];
  for (const [x, y, w, h] of bushes) blocks.push(box(x, y, x + w, y + h, 'low', 'bush'));
  blocks.push(box(1330, 1920, 1380, 1960, 'low', 'park bench'), box(560, 1990, 640, 2020, 'low', 'park bench'));

  // --- Between the armory and the house: sandbag positions.
  blocks.push(
    box(2560, 1080, 2700, 1110, 'low', 'sandbags'), box(2900, 1120, 2930, 1200, 'low', 'sandbags'), box(3120, 1060, 3260, 1090, 'low', 'sandbags'),
    box(1960, 1060, 1990, 1160, 'low', 'sandbags'),
  );
  // --- Parking lot: shipping containers and trucks.
  blocks.push(
    box(3460, 120, 3700, 200, 'crate', 'container'), box(3780, 120, 4020, 200, 'crate', 'container'),
    box(3520, 420, 3610, 620, 'crate', 'truck'), box(3760, 470, 3850, 670, 'crate', 'truck'),
    box(3460, 860, 3700, 940, 'crate', 'container'), box(3820, 820, 3900, 1060, 'crate', 'container'),
    box(3650, 1080, 3770, 1110, 'low', 'sandbags'),
  );

  // --- The armory.
  const armoryPosts = buildArmory(blocks, doors, rooms, indoor);
  labels.push({ x: ARMORY.x + 600, y: ARMORY.y + ARMORY.h + 60, text: 'ARMORY', size: 30 });

  // --- The shoot house, with the instructor outside its door and a whiteboard beside him.
  for (const t of buildShootHouse(blocks, doors, indoor, plywood, labels)) targets.push(t);
  blocks.push(
    box(INSTRUCTOR.x - 12, INSTRUCTOR.y - 12, INSTRUCTOR.x + 12, INSTRUCTOR.y + 12, 'low', 'instructor'),
    box(INSTRUCTOR.x + 30, INSTRUCTOR.y - 50, INSTRUCTOR.x + 40, INSTRUCTOR.y + 30, 'low', 'whiteboard'),
  );

  // --- Signposts.
  for (const s of SIGNS) blocks.push(box(s.x - 5, s.y - 5, s.x + 5, s.y + 5, 'low', 'signpost'));

  // --- The big random house: built of plywood too, like a real training shoot house.
  const house = placeHouse(houseSeed, blocks, doors, rooms, indoor, plywood);
  labels.push({ x: 1880, y: 1560, text: 'HOUSE', size: 26 });

  // --- Terminals: walk up and press E (or the door button).
  const stations: TrainingStation[] = [
    { x: 2400, y: 1046, action: 'armory' },
    { x: 1890, y: 1350, action: 'house' },
    { x: 1890, y: 1530, action: 'newhouse' },
    { x: 1430, y: 1080, action: 'mix' },
    { x: 1580, y: 1080, action: 'difficulty' },
    { x: 1730, y: 1080, action: 'clear' },
  ];
  for (const s of stations) blocks.push(box(s.x - 20, s.y - 13, s.x + 20, s.y + 13, 'low', 'terminal'));

  const map: MapDef = {
    seed: houseSeed,
    width: W, height: H,
    indoor, rooms: [...rooms, ...house.rooms], blocks, doors,
    spawns: [TRAINING_SPAWN, { x: 3900, y: 1150, angle: Math.PI }],
    outdoor: 'grass', ground: g, labels, signs: SIGNS, plywood,
  };
  return { map, armoryPosts, house: house.area, houseRooms: house.rooms, targets, stations };
}

/** Generates a big house and moves it into HOUSE_AREA. */
function placeHouse(seed: number, blocks: Block[], doors: DoorDef[], rooms: Room[], indoor: Rect[], plywood: Rect[]): { area: Rect; rooms: Room[] } {
  const h = generateHouse(seed, { big: true });
  const dx = Math.round(HOUSE_AREA.x + (HOUSE_AREA.w - h.width) / 2);
  const dy = Math.round(HOUSE_AREA.y + (HOUSE_AREA.h - h.height) / 2);
  const shift = <R extends Rect>(r: R): R => ({ ...r, x: r.x + dx, y: r.y + dy });
  blocks.push(...h.blocks.map(shift));
  doors.push(...h.doors.map(shift));
  indoor.push(...h.indoor.map(shift));
  plywood.push(...h.indoor.map(shift));
  void rooms;
  return { area: { x: dx, y: dy, w: h.width, h: h.height }, rooms: (h.rooms ?? []).map(shift) };
}

import type { Block, BlockKind, DoorDef, EnvId, MapDef, Room, RoomType } from './map';
import type { Rect } from './types';

/**
 * Custom maps: buildings people draw themselves in the map editor (src/client/editor.ts).
 *
 * A custom map is drawn on a grid of 16-pixel cells (one cell = one wall's thickness). Each cell is empty or
 * holds a piece of wall, thin wall, window, low cover or tall cover. On top of the grid sit room floors,
 * doors, furniture and the two team spawns.
 *
 * A map is shared as a code: the map packed into bytes and written as letters and digits (base64url), with
 * "FP1-" in front. The server turns the code back into a map, checks it, and builds the MapDef the game uses,
 * so the code is all anyone needs to send.
 */

export const CELL = 16; // pixels per grid cell (the thickness of a wall)
export const DOOR_CELLS = 5; // a door is 5 cells (80 px) long
export const CODE_PREFIX = 'FP1-';

/** What a grid cell holds. Walls stop everything (only a shaped charge blows through them). Thin walls are inside
 *  walls a breaching charge can blow through. Windows stop movement only. Low cover: waist high, see and shoot over it.
 *  Tall cover: head-high wooden crates that stop everything until they're shot apart. */
export const Paint = { Empty: 0, Wall: 1, Thin: 2, Window: 3, Low: 4, Tall: 5 } as const;
export type Paint = (typeof Paint)[keyof typeof Paint];
export const PAINT_MAX = 5;

/** Sizes you can pick for a new map (in cells). */
export const SIZES = [
  { id: 'small', name: 'Small', cols: 100, rows: 64 }, // 1600 x 1024 px, like the first test map
  { id: 'medium', name: 'Medium', cols: 128, rows: 84 }, // about a generated house
  { id: 'large', name: 'Large', cols: 168, rows: 110 },
] as const;
export const MIN_CELLS = 40, MAX_CELLS = 250;

/** The look of the map: decides floors (marble, carpet, plaster...) the same way the generated maps do. */
export const STYLES: { id: EnvId; name: string }[] = [
  { id: 'house', name: 'House' }, { id: 'bank', name: 'Bank' }, { id: 'office', name: 'Office' },
  { id: 'warehouse', name: 'Warehouse' }, { id: 'apartment', name: 'Apartments' }, { id: 'compound', name: 'Compound' },
  // Added later: always at the end, so old share codes keep their style.
  { id: 'ship', name: 'Cargo ship' }, { id: 'subway', name: 'Subway' }, { id: 'prison', name: 'Prison' },
  { id: 'mansion', name: 'Mansion' }, { id: 'embassy', name: 'Embassy' }, { id: 'cartel', name: 'Safe house' },
];
export type Outdoor = NonNullable<MapDef['outdoor']>;
export const OUTDOORS: { id: Outdoor; name: string }[] = [
  { id: 'yard', name: 'Concrete yard' }, { id: 'grass', name: 'Grass' }, { id: 'street', name: 'Street' },
  { id: 'sand', name: 'Sand' }, { id: 'ledge', name: 'Rooftop' },
  { id: 'water', name: 'Sea' }, { id: 'rock', name: 'Underground' }, { id: 'jungle', name: 'Jungle' },
];

/** Room floors you can paint. The look of each depends on the map's style. */
export const FLOORS: { id: RoomType; name: string }[] = [
  { id: 'living', name: 'Living room' }, { id: 'bedroom', name: 'Bedroom' }, { id: 'kitchen', name: 'Kitchen' },
  { id: 'bathroom', name: 'Bathroom' }, { id: 'study', name: 'Study' }, { id: 'hallway', name: 'Hallway' },
  { id: 'lobby', name: 'Lobby' }, { id: 'office', name: 'Office' }, { id: 'meeting', name: 'Meeting room' },
  { id: 'cubicles', name: 'Cubicles' }, { id: 'breakroom', name: 'Break room' }, { id: 'vault', name: 'Vault' },
  { id: 'warehouse', name: 'Warehouse floor' }, { id: 'concrete', name: 'Concrete' }, { id: 'stairwell', name: 'Stairs' },
  { id: 'catwalk', name: 'Catwalk' }, { id: 'courtyard', name: 'Courtyard' }, { id: 'storeroom', name: 'Storeroom' },
  { id: 'rug', name: 'Rug' },
];

/** Furniture and other props you can place. Sizes in pixels, lying along x (rotate to stand them up). */
export interface PropInfo { name: string; kind: BlockKind; w: number; h: number; group: string }
export const PROPS: PropInfo[] = [
  // Home
  { name: 'sofa', kind: 'low', w: 128, h: 44, group: 'Home' },
  { name: 'armchair', kind: 'low', w: 44, h: 44, group: 'Home' },
  { name: 'bed', kind: 'low', w: 120, h: 96, group: 'Home' },
  { name: 'dining table', kind: 'low', w: 112, h: 70, group: 'Home' },
  { name: 'coffee table', kind: 'low', w: 70, h: 40, group: 'Home' },
  { name: 'tv stand', kind: 'low', w: 100, h: 26, group: 'Home' },
  { name: 'counter', kind: 'low', w: 176, h: 34, group: 'Home' },
  { name: 'island', kind: 'low', w: 112, h: 54, group: 'Home' },
  { name: 'desk', kind: 'low', w: 96, h: 44, group: 'Home' },
  { name: 'bathtub', kind: 'low', w: 112, h: 50, group: 'Home' },
  { name: 'bookshelf', kind: 'crate', w: 96, h: 26, group: 'Home' },
  { name: 'wardrobe', kind: 'crate', w: 96, h: 32, group: 'Home' },
  { name: 'fridge', kind: 'crate', w: 44, h: 40, group: 'Home' },
  { name: 'boxes', kind: 'crate', w: 48, h: 44, group: 'Home' },
  { name: 'chimney', kind: 'wall', w: 40, h: 40, group: 'Home' },
  // Office and bank
  { name: 'office desk', kind: 'low', w: 110, h: 50, group: 'Office' },
  { name: 'meeting table', kind: 'low', w: 176, h: 80, group: 'Office' },
  { name: 'reception desk', kind: 'low', w: 120, h: 50, group: 'Office' },
  { name: 'teller counter', kind: 'low', w: 160, h: 34, group: 'Office' },
  { name: 'filing cabinet', kind: 'crate', w: 40, h: 30, group: 'Office' },
  { name: 'safe', kind: 'crate', w: 44, h: 44, group: 'Office' },
  { name: 'vending machine', kind: 'crate', w: 50, h: 40, group: 'Office' },
  { name: 'plant', kind: 'crate', w: 30, h: 30, group: 'Office' },
  { name: 'pillar', kind: 'wall', w: 40, h: 40, group: 'Office' },
  // Outside and industrial
  { name: 'car', kind: 'crate', w: 130, h: 60, group: 'Outside' },
  { name: 'dumpster', kind: 'crate', w: 90, h: 50, group: 'Outside' },
  { name: 'container', kind: 'crate', w: 240, h: 80, group: 'Outside' },
  { name: 'shelving', kind: 'crate', w: 220, h: 44, group: 'Outside' },
  { name: 'forklift', kind: 'crate', w: 100, h: 56, group: 'Outside' },
  { name: 'pallet', kind: 'low', w: 60, h: 50, group: 'Outside' },
  { name: 'barrels', kind: 'crate', w: 50, h: 50, group: 'Outside' },
  { name: 'sandbags', kind: 'low', w: 130, h: 40, group: 'Outside' },
  { name: 'tree', kind: 'crate', w: 60, h: 60, group: 'Outside' },
  { name: 'bush', kind: 'low', w: 80, h: 30, group: 'Outside' },
  { name: 'well', kind: 'low', w: 100, h: 100, group: 'Outside' },
  { name: 'pickup', kind: 'crate', w: 180, h: 80, group: 'Outside' },
];

export interface CustomRoom { x: number; y: number; w: number; h: number; type: RoomType } // in cells
export interface CustomDoor { x: number; y: number; vertical: boolean; open: boolean } // top-left cell
export interface CustomProp { prop: number; x: number; y: number; turned: boolean } // index into PROPS, top-left cell
export interface CustomSpawn { x: number; y: number } // centre, in cells

/** Everything the editor draws. All positions are in grid cells. */
export interface CustomMap {
  name: string;
  cols: number;
  rows: number;
  style: EnvId;
  outdoor: Outdoor;
  cells: Uint8Array; // cols * rows, row by row: a Paint value each
  rooms: CustomRoom[];
  doors: CustomDoor[];
  props: CustomProp[];
  spawns: [CustomSpawn, CustomSpawn]; // Blue, Orange
}

/** A blank map: just the outer wall, and the two teams at either end. */
export function blankMap(cols: number = SIZES[0].cols, rows: number = SIZES[0].rows): CustomMap {
  const m: CustomMap = {
    name: 'My map', cols, rows, style: 'house', outdoor: 'yard',
    cells: new Uint8Array(cols * rows), rooms: [], doors: [], props: [],
    spawns: [{ x: 6, y: rows / 2 }, { x: cols - 6, y: rows / 2 }],
  };
  paintBorder(m);
  return m;
}

/** The ring of cells round the edge is always wall, so nobody walks off the map. */
export function paintBorder(m: CustomMap): void {
  for (let x = 0; x < m.cols; x++) { m.cells[x] = Paint.Wall; m.cells[(m.rows - 1) * m.cols + x] = Paint.Wall; }
  for (let y = 0; y < m.rows; y++) { m.cells[y * m.cols] = Paint.Wall; m.cells[y * m.cols + m.cols - 1] = Paint.Wall; }
}

export const onBorder = (m: CustomMap, x: number, y: number) => x <= 0 || y <= 0 || x >= m.cols - 1 || y >= m.rows - 1;

export function cloneMap(m: CustomMap): CustomMap {
  return {
    ...m, cells: m.cells.slice(), rooms: m.rooms.map((r) => ({ ...r })), doors: m.doors.map((d) => ({ ...d })),
    props: m.props.map((p) => ({ ...p })), spawns: [{ ...m.spawns[0] }, { ...m.spawns[1] }],
  };
}

/** A door's cells (it covers 1 x 5 cells). */
export const doorRect = (d: CustomDoor): Rect => d.vertical ? { x: d.x, y: d.y, w: 1, h: DOOR_CELLS } : { x: d.x, y: d.y, w: DOOR_CELLS, h: 1 };
/** A prop's size in cells (rounded up, so it never pokes past its cells). */
export function propCells(p: CustomProp): { w: number; h: number } {
  const info = PROPS[p.prop];
  const w = Math.ceil(info.w / CELL), h = Math.ceil(info.h / CELL);
  return p.turned ? { w: h, h: w } : { w, h };
}
export const propRect = (p: CustomProp): Rect => ({ x: p.x, y: p.y, ...propCells(p) });

// --- Building the playable map -------------------------------------------------------------

/** Merges painted cells into as few rectangles as it can (so a wall is one block, not 50 little ones).
 *  Long thin runs are kept thin, so a 1-cell wall stays one wall a breaching charge can cut. */
export function cellRects(m: CustomMap, cells: Uint8Array = m.cells): { paint: Paint; x: number; y: number; w: number; h: number }[] {
  const { cols, rows } = m;
  const used = new Uint8Array(cols * rows);
  const out: { paint: Paint; x: number; y: number; w: number; h: number }[] = [];
  const at = (x: number, y: number) => cells[y * cols + x];
  const free = (x: number, y: number, p: number) => x < cols && y < rows && !used[y * cols + x] && at(x, y) === p;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const p = at(x, y);
      if (!p || used[y * cols + x]) continue;
      let across = 1; while (free(x + across, y, p)) across++;
      let down = 1; while (free(x, y + down, p)) down++;
      let w: number, h: number;
      if (down > across) {
        // A vertical run: as tall as it goes, then as wide as every row allows.
        h = down; w = 1;
        while (x + w < cols && Array.from({ length: h }, (_, k) => free(x + w, y + k, p)).every(Boolean)) w++;
      } else {
        w = across; h = 1;
        while (y + h < rows && Array.from({ length: w }, (_, k) => free(x + k, y + h, p)).every(Boolean)) h++;
      }
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) used[(y + j) * cols + x + i] = 1;
      out.push({ paint: p as Paint, x, y, w, h });
    }
  }
  return out;
}

const NOT_INDOOR: RoomType[] = ['courtyard', 'rug'];

/** Turns a custom map into the map the game plays on. */
export function buildMap(m: CustomMap): MapDef {
  const px = (r: Rect): Rect => ({ x: r.x * CELL, y: r.y * CELL, w: r.w * CELL, h: r.h * CELL });
  // Doors cut their gap out of whatever wall is under them.
  const cells = m.cells.slice();
  for (const d of m.doors) {
    const r = doorRect(d);
    for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) {
      const x = r.x + i, y = r.y + j;
      if (x > 0 && y > 0 && x < m.cols - 1 && y < m.rows - 1) cells[y * m.cols + x] = Paint.Empty;
    }
  }
  // The border on its own: it never breaks. Walls drawn inside it are a building's outside walls,
  // which only a shaped charge can blow through.
  const blocks: Block[] = [
    { x: 0, y: 0, w: m.cols * CELL, h: CELL, kind: 'wall' }, { x: 0, y: (m.rows - 1) * CELL, w: m.cols * CELL, h: CELL, kind: 'wall' },
    { x: 0, y: CELL, w: CELL, h: (m.rows - 2) * CELL, kind: 'wall' }, { x: (m.cols - 1) * CELL, y: CELL, w: CELL, h: (m.rows - 2) * CELL, kind: 'wall' },
  ];
  for (let y = 0; y < m.rows; y++) for (let x = 0; x < m.cols; x++) if (onBorder(m, x, y)) cells[y * m.cols + x] = Paint.Empty;
  for (const r of cellRects(m, cells)) {
    const rect = px(r);
    if (r.paint === Paint.Wall) blocks.push({ ...rect, kind: 'wall', exterior: true });
    else if (r.paint === Paint.Thin) blocks.push({ ...rect, kind: 'wall', breakable: true });
    else if (r.paint === Paint.Window) blocks.push({ ...rect, kind: 'window', name: 'window' });
    else if (r.paint === Paint.Low) blocks.push({ ...rect, kind: 'low' });
    else if (r.paint === Paint.Tall) blocks.push({ ...rect, kind: 'crate' });
  }
  for (const p of m.props) {
    const info = PROPS[p.prop];
    const w = p.turned ? info.h : info.w, h = p.turned ? info.w : info.h;
    const c = propCells(p);
    // Centred in its cells.
    blocks.push({ x: p.x * CELL + (c.w * CELL - w) / 2, y: p.y * CELL + (c.h * CELL - h) / 2, w, h, kind: info.kind, name: info.name });
  }
  const doors: DoorDef[] = m.doors.map((d) => ({ ...px(doorRect(d)), startsOpen: d.open }));
  const rooms: Room[] = m.rooms.map((r) => ({ ...px(r), type: r.type }));
  const width = m.cols * CELL, height = m.rows * CELL;
  const spawns = m.spawns.map((s) => {
    const x = s.x * CELL, y = s.y * CELL;
    return { x, y, angle: Math.atan2(height / 2 - y, width / 2 - x) }; // facing the middle of the map
  });
  return {
    env: m.style, width, height, outdoor: m.outdoor,
    indoor: rooms.filter((r) => !NOT_INDOOR.includes(r.type)).map(({ x, y, w, h }) => ({ x, y, w, h })),
    rooms, blocks, doors, spawns,
  };
}

// --- Share codes -----------------------------------------------------------------------------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function toB64(bytes: number[]): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = i + 2 < bytes.length ? 4 : i + 1 < bytes.length ? 3 : 2;
    for (let k = 0; k < chars; k++) s += B64[(n >> (18 - 6 * k)) & 63];
  }
  return s;
}

function fromB64(s: string): number[] | null {
  const out: number[] = [];
  for (let i = 0; i < s.length; i += 4) {
    const chunk = s.slice(i, i + 4);
    if (chunk.length < 2) return null;
    let n = 0;
    for (let k = 0; k < 4; k++) {
      const v = k < chunk.length ? B64.indexOf(chunk[k]) : 0;
      if (v < 0) return null;
      n = (n << 6) | v;
    }
    out.push((n >> 16) & 255);
    if (chunk.length > 2) out.push((n >> 8) & 255);
    if (chunk.length > 3) out.push(n & 255);
  }
  return out;
}

const MAX_NAME = 24;
const utf8 = (s: string) => Array.from(new TextEncoder().encode(s));

/** Packs a map into a share code like "FP1-AQBkQA...". */
export function encodeMap(m: CustomMap): string {
  const b: number[] = [];
  const u16 = (n: number) => b.push((n >> 8) & 255, n & 255);
  b.push(1, m.cols, m.rows, Math.max(0, STYLES.findIndex((s) => s.id === m.style)), Math.max(0, OUTDOORS.findIndex((o) => o.id === m.outdoor)));
  let name = utf8(m.name.trim().slice(0, MAX_NAME));
  if (name.length > 60) name = name.slice(0, 60);
  b.push(name.length, ...name);
  // The border is always wall, so it isn't stored.
  const cells = m.cells.slice();
  for (let y = 0; y < m.rows; y++) for (let x = 0; x < m.cols; x++) if (onBorder(m, x, y)) cells[y * m.cols + x] = Paint.Empty;
  const inner = cellRects(m, cells);
  u16(inner.length);
  for (const r of inner) b.push(r.paint, r.x, r.y, r.w, r.h);
  b.push(Math.min(255, m.rooms.length));
  for (const r of m.rooms.slice(0, 255)) b.push(r.x, r.y, r.w, r.h, Math.max(0, FLOORS.findIndex((f) => f.id === r.type)));
  b.push(Math.min(255, m.doors.length));
  for (const d of m.doors.slice(0, 255)) b.push(d.x, d.y, (d.vertical ? 1 : 0) | (d.open ? 2 : 0));
  u16(m.props.length);
  for (const p of m.props) b.push(p.prop, p.x, p.y, p.turned ? 1 : 0);
  for (const s of m.spawns) { u16(Math.round(s.x * 2)); u16(Math.round(s.y * 2)); } // in half cells
  // Note: positions are single bytes, so maps can be at most 250 cells (4000 px) across.
  return CODE_PREFIX + toB64(b);
}

/** Unpacks a share code. Returns an error message instead if the code is broken or not a map. */
export function decodeMap(code: string): CustomMap | string {
  const raw = String(code ?? '').replace(/\s+/g, '');
  if (!raw.startsWith(CODE_PREFIX)) return 'That isn\'t a map code. Map codes start with FP1-';
  if (raw.length > 20000) return 'That map code is too long.';
  const bytes = fromB64(raw.slice(CODE_PREFIX.length));
  if (!bytes) return 'That map code has a typo in it. Copy the whole code again.';
  let i = 0;
  const end = () => i >= bytes.length;
  const u8 = () => { if (end()) throw new Error('short'); return bytes[i++]; };
  const u16 = () => (u8() << 8) | u8();
  try {
    const version = u8();
    if (version !== 1) return version > 1 && version < 8 ? 'That map code is from a newer version of the game.' : 'That map code is damaged.';
    const cols = u8(), rows = u8();
    if (cols < MIN_CELLS || rows < MIN_CELLS || cols > MAX_CELLS || rows > MAX_CELLS) return 'That map is an odd size.';
    const style = STYLES[u8()]?.id ?? 'house', outdoor = OUTDOORS[u8()]?.id ?? 'yard';
    const nameLen = u8();
    const nameBytes = Array.from({ length: nameLen }, u8);
    const name = new TextDecoder().decode(new Uint8Array(nameBytes)).replace(/[\u0000-\u001f]/g, '').slice(0, MAX_NAME) || 'Custom map';
    const m: CustomMap = { ...blankMap(cols, rows), name, style, outdoor };
    const inside = (x: number, y: number, w: number, h: number) => w > 0 && h > 0 && x + w <= cols && y + h <= rows;
    for (let n = u16(); n > 0; n--) {
      const p = u8(), x = u8(), y = u8(), w = u8(), h = u8();
      if (p < 1 || p > PAINT_MAX || !inside(x, y, w, h)) return 'That map code is damaged.';
      for (let j = 0; j < h; j++) for (let k = 0; k < w; k++) m.cells[(y + j) * cols + x + k] = p;
    }
    paintBorder(m);
    for (let n = u8(); n > 0; n--) {
      const x = u8(), y = u8(), w = u8(), h = u8(), t = u8();
      if (!inside(x, y, w, h) || !FLOORS[t]) return 'That map code is damaged.';
      m.rooms.push({ x, y, w, h, type: FLOORS[t].id });
    }
    for (let n = u8(); n > 0; n--) {
      const x = u8(), y = u8(), f = u8();
      const d = { x, y, vertical: !!(f & 1), open: !!(f & 2) };
      const r = doorRect(d);
      if (!inside(r.x, r.y, r.w, r.h)) return 'That map code is damaged.';
      m.doors.push(d);
    }
    for (let n = u16(); n > 0; n--) {
      const prop = u8(), x = u8(), y = u8(), f = u8();
      if (!PROPS[prop]) return 'That map code is damaged.';
      const p = { prop, x, y, turned: !!(f & 1) };
      const r = propRect(p);
      if (!inside(r.x, r.y, r.w, r.h)) return 'That map code is damaged.';
      m.props.push(p);
    }
    for (const s of m.spawns) {
      s.x = u16() / 2; s.y = u16() / 2;
      if (s.x < 1 || s.y < 1 || s.x > cols - 1 || s.y > rows - 1) return 'That map code is damaged.';
    }
    return m;
  } catch {
    return 'That map code is cut short. Copy the whole code again.';
  }
}

/** Server side: a share code straight to a playable map (or an error message). */
export function mapFromCode(code: string): { map: MapDef; name: string } | string {
  const m = decodeMap(code);
  if (typeof m === 'string') return m;
  const problem = mapProblem(m);
  if (problem) return problem;
  return { map: buildMap(m), name: m.name };
}

/** Something that would stop the map being played, or '' if it's fine. */
export function mapProblem(m: CustomMap): string {
  for (const s of m.spawns) {
    const c = m.cells[Math.floor(s.y) * m.cols + Math.floor(s.x)];
    if (c && c !== Paint.Empty) return 'A team spawn is inside a wall. Move it onto open floor.';
  }
  return '';
}

import { drawGunTop } from './gunart';
import { inPaintArea, rectInPaintArea, setPaintArea } from './paintarea';
import { drawEnvGround, drawFloorStyle, drawPalm, drawPropArt, floorStyle } from './propart';
import { key } from './keybinds';
import { DOOR_BLOW } from '../sim/tuning';
import type { Door, GroundKnife, Player, Tracer } from '../sim/game';
import type { Attach } from '../sim/attachments';
import type { Rect } from '../sim/types';
import type { Hole } from '../sim/breach';
import type { Block, Ground, Label, MapDef } from '../sim/map';
import type { StationView } from '../sim/training';
import { PLAYER } from '../sim/tuning';
import { WEAPONS, type WeaponId } from '../sim/weapons';

/** All of the game's art, drawn with code (no image files). The look is "grounded tactical":
 *  a concrete yard, a wooden-floored building, concrete walls with soft shadows, wooden crates,
 *  stone-topped counters, and top-down operators in helmets and plate carriers.
 *
 *  The map never changes during a match, so it is painted once into an offscreen canvas
 *  (bakeMap) and then copied to the screen every frame, which keeps drawing cheap. */

const TEAM_ACCENT = ['#4d8cff', '#ff8c33']; // bright team colours: armbands, rings, names
const LIGHT = { x: 5, y: 7 }; // shadow offset: light comes from the top left
const BAKE_SCALE = 2; // map texture pixels per world unit (sharp on high-DPI screens)
// Big maps (the training range) get a slightly softer texture so they fit in memory on phones,
// and are split into tiles because iPhones refuse canvases over about 16 million pixels.
const BAKE_BUDGET = 26e6; // pixels for the whole map
const BAKE_TILE = 1024; // pixels per tile side (small, so a blown hole or broken table repaints only a little)

// ---------------------------------------------------------------- small helpers

/** A tiny seeded random generator so textures look the same every time and for every player. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Ctx = CanvasRenderingContext2D;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  return [c, c.getContext('2d')!];
}

/** Adds fine grain to a region: random light and dark specks, like concrete or paint.
 *  Uses a pre-made noise tile as a repeating pattern, so it costs almost nothing. */
let noisePattern: CanvasPattern | null = null;
function grain(ctx: Ctx, x: number, y: number, w: number, h: number, amount: number, seed: number) {
  if (!noisePattern) {
    const [c, nctx] = makeCanvas(256, 256);
    const img = nctx.createImageData(256, 256);
    const r = rng(99);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = r();
      if (v > 0.18) continue; // leave most pixels clear: specks, not fog
      const light = v < 0.06;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = light ? 255 : 0;
      img.data[i + 3] = Math.floor((light ? 0.6 : 1) * 255 * (0.4 + r() * 0.6));
    }
    nctx.putImageData(img, 0, 0);
    noisePattern = ctx.createPattern(c, 'repeat')!;
  }
  ctx.save();
  ctx.globalAlpha = Math.min(1, amount * 2.5);
  // Shift the pattern per surface so neighbouring blocks don't line up.
  const r = rng(seed);
  noisePattern.setTransform(new DOMMatrix([0.5, 0, 0, 0.5, r() * 128, r() * 128]));
  ctx.fillStyle = noisePattern;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

/** Soft, large blotches of colour variation so surfaces don't look flat. */
function blotches(ctx: Ctx, x: number, y: number, w: number, h: number, n: number, color: string, maxR: number, seed: number) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const cx = x + r() * w, cy = y + r() * h, rad = maxR * (0.3 + r() * 0.7);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }
}

function crack(ctx: Ctx, x: number, y: number, len: number, r: () => number) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  let a = r() * Math.PI * 2;
  for (let i = 0; i < 6; i++) {
    a += (r() - 0.5) * 1.2;
    x += Math.cos(a) * len / 6;
    y += Math.sin(a) * len / 6;
    ctx.lineTo(x, y);
  }
  ctx.stroke();
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

// ---------------------------------------------------------------- the baked map

interface Tile { x: number; y: number; w: number; h: number; scale: number; canvas: HTMLCanvasElement } // x..h in world units
let baked: { base: MapDef; map: MapDef; holes: Hole[]; smashed: number[]; tiles: Tile[] } | null = null;

/** Draws the floors, walls, crates and counters (everything except doors).
 *  base is the map as it was made; map is the same with breached holes cut out of its walls and broken
 *  wooden cover taken away. `holes` lists the holes, `smashed` the broken tables and crates (by block id).
 *  When one is added, only the tiles around it are redrawn. */
export function drawMapArt(ctx: Ctx, base: MapDef, map: MapDef = base, holes: Hole[] = [], smashed: number[] = []): void {
  const debris = () => smashed.map((id) => ({ b: base.blocks[id], id })).filter((d) => d.b);
  if (!baked || baked.base !== base || holes.length < baked.holes.length || !sameStart(baked.holes, holes)
    || smashed.length < baked.smashed.length || baked.smashed.some((id, i) => smashed[i] !== id)) {
    baked = { base, map, holes: [...holes], smashed: [...smashed], tiles: bakeMap(map, holes, debris()) };
  } else if (holes.length > baked.holes.length || smashed.length > baked.smashed.length || baked.map !== map) {
    const fresh: Hole[] = [...holes.slice(baked.holes.length), ...smashed.slice(baked.smashed.length).map((id) => base.blocks[id]).filter(Boolean)];
    baked.map = map;
    baked.holes = [...holes];
    baked.smashed = [...smashed];
    const d = debris();
    for (const t of baked.tiles) {
      if (!fresh.some((h) => h.x - 60 < t.x + t.w && t.x < h.x + h.w + 60 && h.y - 60 < t.y + t.h && t.y < h.y + h.h + 60)) continue;
      paintTile(t, map, holes, d);
    }
  }
  // Only the tiles on screen: on big maps most of the map is off screen.
  const view = visibleWorld(ctx);
  for (const t of baked.tiles) {
    if (view && (t.x > view.x2 || t.x + t.w < view.x1 || t.y > view.y2 || t.y + t.h < view.y1)) continue;
    ctx.drawImage(t.canvas, t.x, t.y, t.w, t.h);
  }
}

/** The part of the world (in world units) that ctx's canvas shows with its current transform, or null if it can't tell. */
export function visibleWorld(ctx: Ctx): { x1: number; y1: number; x2: number; y2: number } | null {
  const m = ctx.getTransform();
  if (m.b !== 0 || m.c !== 0 || !m.a || !m.d) return null; // rotated or squashed: draw everything
  const w = ctx.canvas.width, h = ctx.canvas.height;
  const xa = -m.e / m.a, xb = (w - m.e) / m.a, ya = -m.f / m.d, yb = (h - m.f) / m.d;
  return { x1: Math.min(xa, xb), x2: Math.max(xa, xb), y1: Math.min(ya, yb), y2: Math.max(ya, yb) };
}

const sameStart = (a: Rect[], b: Rect[]) => a.every((h, i) => b[i] && h.x === b[i].x && h.y === b[i].y && h.w === b[i].w && h.h === b[i].h);

type Debris = { b: Block; id: number }[];

function bakeMap(map: MapDef, holes: Hole[], debris: Debris): Tile[] {
  const scale = Math.min(BAKE_SCALE, Math.sqrt(BAKE_BUDGET / (map.width * map.height)));
  const step = BAKE_TILE / scale; // tile size in world units
  const tiles: Tile[] = [];
  for (let y = 0; y < map.height; y += step) {
    for (let x = 0; x < map.width; x += step) {
      const w = Math.min(step, map.width - x), h = Math.min(step, map.height - y);
      const [canvas] = makeCanvas(w * scale, h * scale);
      const t = { x, y, w, h, scale, canvas };
      paintTile(t, map, holes, debris);
      tiles.push(t);
    }
  }
  return tiles;
}

/** A small picture of a whole map for the lobby's map cards: scaled to fill out, centred, cropped to the canvas. */
export function drawMapPreview(out: HTMLCanvasElement, map: MapDef): void {
  const scale = Math.max(out.width / map.width, out.height / map.height);
  const [canvas] = makeCanvas(map.width * scale, map.height * scale);
  paintTile({ x: 0, y: 0, w: map.width, h: map.height, scale, canvas }, map, [], []);
  const ctx = out.getContext('2d')!;
  ctx.clearRect(0, 0, out.width, out.height);
  ctx.drawImage(canvas, (out.width - canvas.width) / 2, (out.height - canvas.height) / 2);
}

function paintTile(t: Tile, map: MapDef, holes: Hole[], debris: Debris): void {
  const ctx = t.canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, t.canvas.width, t.canvas.height);
  ctx.scale(t.scale, t.scale);
  ctx.translate(-t.x, -t.y);
  ctx.save();
  ctx.beginPath();
  ctx.rect(t.x, t.y, t.w, t.h);
  ctx.clip(); // the tile's own piece of the map: the rest would land off its canvas anyway
  setPaintArea({ x1: t.x, y1: t.y, x2: t.x + t.w, y2: t.y + t.h });
  try { paintMap(ctx, map, holes, debris); } finally { setPaintArea(null); }
  ctx.restore();
}

function paintMap(ctx: Ctx, map: MapDef, holes: Hole[] = [], debris: Debris = []): void {
  if (map.outdoor === 'grass') drawGrassland(ctx, map);
  else if (!drawEnvGround(ctx, map)) drawYard(ctx, map);
  for (const r of map.indoor) {
    if (map.env === 'warehouse') drawConcreteFloor(ctx, r.x, r.y, r.w, r.h, 11);
    else drawWoodFloor(ctx, r.x, r.y, r.w, r.h, 11);
  }
  // Generated maps: kitchens and bathrooms get tiles, other rooms their own boards;
  // banks, offices, warehouses and apartments have their own floors too (propart.ts).
  map.rooms?.forEach((r, i) => {
    if (!rectInPaintArea(r, 20)) return; // off the tile being painted
    const style = floorStyle(map, r);
    if (style) drawFloorStyle(ctx, style, r.x, r.y, r.w, r.h, 20 + i);
    else if (r.type === 'concrete' || r.type === 'warehouse' || r.type === 'storeroom') drawConcreteFloor(ctx, r.x, r.y, r.w, r.h, 60 + i);
    else if (r.type === 'lobby') drawTileFloor(ctx, r.x, r.y, r.w, r.h, 40, 40 + i);
    else if (r.type === 'breakroom') drawTileFloor(ctx, r.x, r.y, r.w, r.h, 30, 40 + i);
    else if (r.type === 'kitchen' || r.type === 'bathroom') drawTileFloor(ctx, r.x, r.y, r.w, r.h, r.type === 'bathroom' ? 22 : 34, 40 + i);
    else drawWoodFloor(ctx, r.x, r.y, r.w, r.h, 20 + i);
  });

  // Shoot houses (training range): a bare dirt floor over whatever the rooms would have had.
  for (const r of map.plywood ?? []) drawDirtFloor(ctx, r.x, r.y, r.w, r.h, Math.round(r.x + r.y));

  // Blown-open walls: scorch and plaster on the floor, under everything that's still standing.
  holes.forEach((h, i) => drawBreachRubble(ctx, h, i));
  // Tables and crates shot to pieces: splinters and planks where they stood.
  for (const d of debris) {
    const mx = d.b.x + d.b.w / 2, my = d.b.y + d.b.h / 2;
    const room = map.rooms?.find((r) => r.type !== 'rug' && mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h);
    drawWoodDebris(ctx, d.b, d.id, room);
  }

  // Shadows first, so every block sits on top of every shadow.
  // Blocks off the tile being painted are skipped (each one's look only depends on its own id).
  const blocks = map.blocks.filter((b) => rectInPaintArea(b, 140));
  for (const b of blocks) if (b.kind !== 'window') drawBlockShadow(ctx, b);
  // Each block's look is seeded by where it was in the map as made (its id), so it doesn't change
  // when another block breaks and the list shifts.
  const plywood = map.plywood ?? [];
  blocks.forEach((b) => {
    const i = b.id ?? map.blocks.indexOf(b);
    if (b.name === 'slit') { drawSlit(ctx, b); return; }
    if (plywood.length && inPlywood(plywood, b)) { drawPlywoodBlock(ctx, b, i); return; }
    if (drawPropArt(ctx, b, i) || drawNamedBlock(ctx, b, i)) return;
    if (b.kind === 'window') drawWindow(ctx, b);
    else if (b.kind === 'crate') drawCrate(ctx, b, i);
    else if (b.kind === 'low') drawCounter(ctx, b, i);
    else drawWall(ctx, b, i);
  });
  // Trees last: their leaves hang over everything around them.
  blocks.forEach((b) => { const i = b.id ?? map.blocks.indexOf(b); if (b.name === 'tree') drawTree(ctx, b, i); else if (b.name === 'palm') drawPalm(ctx, b, i); });
  for (const l of map.labels ?? []) drawGroundLabel(ctx, l);
}

/** True if a block's middle is inside a shoot house. */
function inPlywood(areas: Rect[], b: Rect): boolean {
  const x = b.x + b.w / 2, y = b.y + b.h / 2;
  return areas.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
}

/** Shoot house floor: packed dirt with boot scuffs and a few stones. */
function drawDirtFloor(ctx: Ctx, x: number, y: number, w: number, h: number, seed: number) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.fillStyle = '#6e5a3e';
  ctx.fillRect(x, y, w, h);
  blotches(ctx, x, y, w, h, Math.max(4, Math.floor((w * h) / 12000)), 'rgba(40,28,15,0.18)', 70, seed);
  blotches(ctx, x, y, w, h, Math.max(3, Math.floor((w * h) / 18000)), 'rgba(200,170,120,0.08)', 60, seed + 1);
  const r = rng(seed + 2);
  // Boot scuffs: short worn arcs, thicker by the doors where everyone turns.
  ctx.strokeStyle = 'rgba(35,25,14,0.16)';
  ctx.lineWidth = 3;
  for (let i = 0; i < (w * h) / 3000; i++) {
    const cx = x + r() * w, cy = y + r() * h, a = r() * Math.PI * 2;
    ctx.beginPath(); ctx.arc(cx, cy, 6 + r() * 10, a, a + 0.8 + r()); ctx.stroke();
  }
  for (let i = 0; i < (w * h) / 220; i++) {
    ctx.fillStyle = r() < 0.5 ? 'rgba(255,240,210,0.2)' : 'rgba(25,18,10,0.3)';
    ctx.fillRect(x + r() * w, y + r() * h, 1.5 + r() * 1.5, 1.5 + r() * 1.5);
  }
  grain(ctx, x, y, w, h, 0.16, seed + 3);
  ctx.restore();
}

/** Everything inside a shoot house is plywood: walls are sheets on a 2x4 frame, furniture is
 *  plywood boxes, windows are empty frames. */
function drawPlywoodBlock(ctx: Ctx, b: Block, seed: number) {
  const horizontal = b.w >= b.h;
  if (b.kind === 'window') {
    // An open window frame: two plywood edges with nothing between them.
    ctx.fillStyle = 'rgba(20,14,8,0.35)';
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.fillStyle = '#b58f5c';
    if (horizontal) { ctx.fillRect(b.x, b.y, b.w, 3); ctx.fillRect(b.x, b.y + b.h - 3, b.w, 3); ctx.fillRect(b.x, b.y, 4, b.h); ctx.fillRect(b.x + b.w - 4, b.y, 4, b.h); }
    else { ctx.fillRect(b.x, b.y, 3, b.h); ctx.fillRect(b.x + b.w - 3, b.y, 3, b.h); ctx.fillRect(b.x, b.y, b.w, 4); ctx.fillRect(b.x, b.y + b.h - 4, b.w, 4); }
    return;
  }
  const r = rng(seed * 13 + 5);
  const wall = b.kind === 'wall';
  ctx.save();
  ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip();
  // Fresh sheets are pale; older ones go a little darker and greyer.
  const tone = 0.86 + r() * 0.16;
  ctx.fillStyle = `rgb(${Math.round(196 * tone)},${Math.round(160 * tone)},${Math.round(108 * tone)})`;
  ctx.fillRect(b.x, b.y, b.w, b.h);
  // Wood grain running along the sheet.
  ctx.strokeStyle = 'rgba(110,70,30,0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  const across = horizontal ? b.h : b.w, along = horizontal ? b.w : b.h;
  for (let t = 2; t < across; t += 3 + r() * 3) {
    let p = 0;
    if (horizontal) { ctx.moveTo(b.x, b.y + t); while (p < along) { p += 20 + r() * 30; ctx.lineTo(b.x + p, b.y + t + (r() - 0.5) * 1.4); } }
    else { ctx.moveTo(b.x + t, b.y); while (p < along) { p += 20 + r() * 30; ctx.lineTo(b.x + t + (r() - 0.5) * 1.4, b.y + p); } }
  }
  ctx.stroke();
  grain(ctx, b.x, b.y, b.w, b.h, 0.12, seed * 7);
  // A few knots.
  ctx.fillStyle = 'rgba(100,60,25,0.35)';
  for (let i = 0; i < Math.max(1, (b.w * b.h) / 1800); i++) {
    ctx.beginPath(); ctx.ellipse(b.x + r() * b.w, b.y + r() * b.h, horizontal ? 3 : 1.5, horizontal ? 1.5 : 3, 0, 0, Math.PI * 2); ctx.fill();
  }
  if (wall) {
    // Sheet seams every 4 feet (about 120 units) and a row of nail heads on the studs.
    ctx.fillStyle = 'rgba(50,30,12,0.55)';
    const start = Math.ceil((horizontal ? b.x : b.y) / 120) * 120;
    for (let t = start; t < (horizontal ? b.x + b.w : b.y + b.h); t += 120) {
      if (horizontal) ctx.fillRect(t, b.y, 1.5, b.h); else ctx.fillRect(b.x, t, b.w, 1.5);
    }
    ctx.fillStyle = 'rgba(60,60,60,0.7)';
    for (let t = Math.ceil((horizontal ? b.x : b.y) / 40) * 40; t < (horizontal ? b.x + b.w : b.y + b.h); t += 40) {
      if (horizontal) { ctx.fillRect(t - 1, b.y + 2, 2, 2); ctx.fillRect(t - 1, b.y + b.h - 4, 2, 2); }
      else { ctx.fillRect(b.x + 2, t - 1, 2, 2); ctx.fillRect(b.x + b.w - 4, t - 1, 2, 2); }
    }
  } else {
    // A plywood box: a darker edge band, like the top of a built-up crate.
    ctx.strokeStyle = 'rgba(90,55,22,0.55)';
    ctx.lineWidth = 3;
    ctx.strokeRect(b.x + 1.5, b.y + 1.5, b.w - 3, b.h - 3);
    ctx.fillStyle = 'rgba(60,60,60,0.7)';
    for (const [cx, cy] of [[b.x + 5, b.y + 5], [b.x + b.w - 5, b.y + 5], [b.x + 5, b.y + b.h - 5], [b.x + b.w - 5, b.y + b.h - 5]]) ctx.fillRect(cx - 1, cy - 1, 2, 2);
  }
  ctx.restore();
  // Edges: lit top/left, shaded bottom/right.
  ctx.fillStyle = 'rgba(255,240,210,0.3)';
  ctx.fillRect(b.x, b.y, b.w, 1.5);
  ctx.fillRect(b.x, b.y, 1.5, b.h);
  ctx.fillStyle = 'rgba(40,24,8,0.45)';
  ctx.fillRect(b.x, b.y + b.h - 1.5, b.w, 1.5);
  ctx.fillRect(b.x + b.w - 1.5, b.y, 1.5, b.h);
}

/** Outdoors: a worn concrete yard with slab joints, cracks, oil stains and a pavement apron
 *  around the building. */
function drawYard(ctx: Ctx, map: MapDef) {
  const { width: W, height: H } = map;
  ctx.fillStyle = '#4a4b4a';
  ctx.fillRect(0, 0, W, H);
  blotches(ctx, 0, 0, W, H, 70, 'rgba(0,0,0,0.10)', 160, 1);
  blotches(ctx, 0, 0, W, H, 50, 'rgba(255,250,235,0.05)', 140, 2);

  // Lighter pavement apron hugging the building.
  for (const r of map.indoor) {
    const m = 40;
    ctx.fillStyle = '#5a5a56';
    ctx.fillRect(r.x - m, r.y - m, r.w + m * 2, r.h + m * 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(r.x - m, r.y - m, r.w + m * 2, r.h + m * 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = r.x - m + 40; x < r.x + r.w + m; x += 40) {
      ctx.moveTo(x, r.y - m); ctx.lineTo(x, r.y);
      ctx.moveTo(x, r.y + r.h); ctx.lineTo(x, r.y + r.h + m);
    }
    for (let y = r.y - m + 40; y < r.y + r.h + m; y += 40) {
      ctx.moveTo(r.x - m, y); ctx.lineTo(r.x, y);
      ctx.moveTo(r.x + r.w, y); ctx.lineTo(r.x + r.w + m, y);
    }
    ctx.stroke();
  }

  // Concrete slab joints.
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let x = 200; x < W; x += 200) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  for (let y = 200; y < H; y += 200) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 201.5; x < W; x += 200) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  for (let y = 201.5; y < H; y += 200) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  ctx.stroke();

  const r = rng(7);
  // Oil stains.
  for (let i = 0; i < 14; i++) blotches(ctx, r() * W, r() * H, 1, 1, 1, 'rgba(10,8,6,0.22)', 30 + r() * 40, 100 + i);
  // Cracks.
  ctx.strokeStyle = 'rgba(20,20,20,0.45)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 40; i++) crack(ctx, r() * W, r() * H, 30 + r() * 70, r);
  // Faded yellow paint lines near the spawns, like an old loading yard.
  ctx.strokeStyle = 'rgba(214,180,60,0.28)';
  ctx.lineWidth = 6;
  ctx.setLineDash([30, 18]);
  ctx.beginPath();
  ctx.moveTo(380, 40); ctx.lineTo(380, H - 40);
  ctx.moveTo(W - 380, 40); ctx.lineTo(W - 380, H - 40);
  ctx.stroke();
  ctx.setLineDash([]);

  grain(ctx, 0, 0, W, H, 0.12, 3);
}

/** Training range outdoors: grass with mown stripes, gravel paths, a concrete plaza. */
function drawGrassland(ctx: Ctx, map: MapDef) {
  const { width: W, height: H } = map;
  ctx.fillStyle = '#4a6a31';
  ctx.fillRect(0, 0, W, H);
  blotches(ctx, 0, 0, W, H, 90, 'rgba(20,40,10,0.18)', 220, 11);
  blotches(ctx, 0, 0, W, H, 60, 'rgba(190,200,110,0.07)', 180, 12);
  grassTufts(ctx, 0, 0, W, H, 13);
  for (const g of map.ground ?? []) drawGround(ctx, g);
  // Concrete apron around every building.
  for (const r of map.indoor) {
    const m = 34;
    ctx.fillStyle = '#626360';
    ctx.fillRect(r.x - m, r.y - m, r.w + m * 2, r.h + m * 2);
    grain(ctx, r.x - m, r.y - m, r.w + m * 2, r.h + m * 2, 0.1, 5);
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 2;
    ctx.strokeRect(r.x - m, r.y - m, r.w + m * 2, r.h + m * 2);
  }
  grain(ctx, 0, 0, W, H, 0.1, 14);
}

/** Little blades of grass so it doesn't look like green paint. */
function grassTufts(ctx: Ctx, x: number, y: number, w: number, h: number, seed: number) {
  const r = rng(seed);
  const n = Math.floor((w * h) / 900);
  ctx.lineWidth = 1;
  for (const color of ['rgba(25,45,12,0.45)', 'rgba(150,185,90,0.35)']) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    for (let i = 0; i < n / 2; i++) {
      const gx = x + r() * w, gy = y + r() * h, dx = (r() - 0.5) * 3, dy = 2 + r() * 3;
      if (!inPaintArea(gx, gy, 6)) continue; // off the tile being painted
      ctx.moveTo(gx, gy); ctx.lineTo(gx + dx, gy - dy);
    }
    ctx.stroke();
  }
}

function drawGround(ctx: Ctx, g: Ground) {
  if (!rectInPaintArea(g, 10)) return; // off the tile being painted
  const seed = Math.round(g.x * 3 + g.y * 7);
  ctx.save();
  ctx.beginPath();
  ctx.rect(g.x, g.y, g.w, g.h);
  ctx.clip();
  switch (g.kind) {
    case 'mown':
    case 'grass': {
      // Firing lanes: mown stripes running down range.
      ctx.fillStyle = g.kind === 'mown' ? '#557a37' : '#4c6f31';
      ctx.fillRect(g.x, g.y, g.w, g.h);
      for (let sy = g.y, i = 0; sy < g.y + g.h; sy += 35, i++) {
        ctx.fillStyle = i % 2 ? 'rgba(255,255,220,0.05)' : 'rgba(0,0,0,0.04)';
        ctx.fillRect(g.x, sy, g.w, 35);
      }
      grassTufts(ctx, g.x, g.y, g.w, g.h, seed);
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = 2;
      ctx.strokeRect(g.x, g.y, g.w, g.h);
      break;
    }
    case 'path':
    case 'gravel':
    case 'dirt': {
      ctx.fillStyle = g.kind === 'path' ? '#8a7c62' : g.kind === 'gravel' ? '#6e6b64' : '#6a5437';
      ctx.fillRect(g.x, g.y, g.w, g.h);
      blotches(ctx, g.x, g.y, g.w, g.h, Math.max(3, Math.floor((g.w * g.h) / 20000)), 'rgba(0,0,0,0.12)', 60, seed);
      // Pebbles.
      const r = rng(seed + 1);
      const n = Math.floor((g.w * g.h) / (g.kind === 'gravel' ? 60 : 160));
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = r() < 0.5 ? 'rgba(255,250,235,0.22)' : 'rgba(20,15,10,0.3)';
        ctx.fillRect(g.x + r() * g.w, g.y + r() * g.h, 1.5 + r() * 1.5, 1.5 + r() * 1.5);
      }
      grain(ctx, g.x, g.y, g.w, g.h, 0.15, seed + 2);
      // Soft grassy edge.
      ctx.strokeStyle = 'rgba(60,85,35,0.6)';
      ctx.lineWidth = 4;
      ctx.strokeRect(g.x, g.y, g.w, g.h);
      break;
    }
    case 'asphalt': {
      // A town street: dark tarmac, a pale kerb along each side and a dashed line down the middle.
      ctx.fillStyle = '#3a3c3e';
      ctx.fillRect(g.x, g.y, g.w, g.h);
      blotches(ctx, g.x, g.y, g.w, g.h, Math.max(3, Math.floor((g.w * g.h) / 30000)), 'rgba(0,0,0,0.12)', 60, seed);
      grain(ctx, g.x, g.y, g.w, g.h, 0.12, seed + 2);
      const along = g.h > g.w;
      ctx.strokeStyle = 'rgba(230,225,210,0.5)';
      ctx.lineWidth = 5;
      ctx.setLineDash([40, 30]);
      ctx.beginPath();
      if (along) { ctx.moveTo(g.x + g.w / 2, g.y); ctx.lineTo(g.x + g.w / 2, g.y + g.h); } else { ctx.moveTo(g.x, g.y + g.h / 2); ctx.lineTo(g.x + g.w, g.y + g.h / 2); }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#a9a69e';
      ctx.lineWidth = 6;
      ctx.beginPath();
      if (along) { ctx.moveTo(g.x + 3, g.y); ctx.lineTo(g.x + 3, g.y + g.h); ctx.moveTo(g.x + g.w - 3, g.y); ctx.lineTo(g.x + g.w - 3, g.y + g.h); } else { ctx.moveTo(g.x, g.y + 3); ctx.lineTo(g.x + g.w, g.y + 3); ctx.moveTo(g.x, g.y + g.h - 3); ctx.lineTo(g.x + g.w, g.y + g.h - 3); }
      ctx.stroke();
      break;
    }
    case 'concrete': {
      ctx.fillStyle = '#6b6c69';
      ctx.fillRect(g.x, g.y, g.w, g.h);
      blotches(ctx, g.x, g.y, g.w, g.h, Math.max(3, Math.floor((g.w * g.h) / 15000)), 'rgba(0,0,0,0.08)', 70, seed);
      ctx.strokeStyle = 'rgba(0,0,0,0.22)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let x = g.x + 100; x < g.x + g.w; x += 100) { ctx.moveTo(x, g.y); ctx.lineTo(x, g.y + g.h); }
      for (let y = g.y + 100; y < g.y + g.h; y += 100) { ctx.moveTo(g.x, y); ctx.lineTo(g.x + g.w, y); }
      ctx.stroke();
      grain(ctx, g.x, g.y, g.w, g.h, 0.12, seed + 2);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 2;
      ctx.strokeRect(g.x, g.y, g.w, g.h);
      break;
    }
  }
  ctx.restore();
}

/** Garage, gun cage and vault: smooth sealed concrete with yellow safety lines along the walls. */
function drawConcreteFloor(ctx: Ctx, x: number, y: number, w: number, h: number, seed: number) {
  ctx.fillStyle = '#6c6e6e';
  ctx.fillRect(x, y, w, h);
  blotches(ctx, x, y, w, h, 12, 'rgba(0,0,0,0.1)', 80, seed);
  blotches(ctx, x, y, w, h, 6, 'rgba(10,8,6,0.18)', 30, seed + 1); // oil stains
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = x + 120; gx < x + w; gx += 120) { ctx.moveTo(gx, y); ctx.lineTo(gx, y + h); }
  for (let gy = y + 120; gy < y + h; gy += 120) { ctx.moveTo(x, gy); ctx.lineTo(x + w, gy); }
  ctx.stroke();
  grain(ctx, x, y, w, h, 0.1, seed + 2);
  ctx.strokeStyle = 'rgba(214,176,48,0.55)';
  ctx.lineWidth = 4;
  ctx.setLineDash([18, 10]);
  ctx.strokeRect(x + 14, y + 14, w - 28, h - 28);
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 6;
  ctx.strokeRect(x + 3, y + 3, w - 6, h - 6);
}

/** Words painted on the ground ("10 m", "ARMORY"). */
function drawGroundLabel(ctx: Ctx, l: Label) {
  ctx.save();
  ctx.font = `800 ${l.size ?? 16}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(240,235,220,0.55)';
  ctx.fillText(l.text, l.x, l.y);
  ctx.restore();
}

/** Blocks with a name get their own look (training range props). Returns false to use the default look. */
function drawNamedBlock(ctx: Ctx, b: Block, seed: number): boolean {
  const r = rng(seed * 7 + 3);
  const horizontal = b.w >= b.h;
  switch (b.name) {
    case 'tree': return true; // drawn later, on top
    case 'instructor': return true; // drawn live, facing you (instructor.ts)
    case 'whiteboard': {
      // A whiteboard on legs, seen from above: a thin white edge in an aluminium frame.
      ctx.fillStyle = '#9ea3a8';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = '#f2f2ee';
      ctx.fillRect(b.x + 2, b.y + 2, b.w - 4, b.h - 4);
      ctx.fillStyle = '#3a6fd8';
      ctx.fillRect(b.x + 3, b.y + b.h * 0.3, 2, 8);
      ctx.fillStyle = '#d83a3a';
      ctx.fillRect(b.x + 3, b.y + b.h * 0.5, 2, 8);
      return true;
    }
    case 'bush': {
      const n = Math.max(2, Math.round(Math.max(b.w, b.h) / 22));
      for (const [color, grow, off] of [['rgba(0,0,0,0.25)', 2, 4], ['#2f4f22', 2, 0], ['#3f6a2b', -2, -1]] as [string, number, number][]) {
        ctx.fillStyle = color;
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) / n;
          const cx = horizontal ? b.x + b.w * t : b.x + b.w / 2, cy = horizontal ? b.y + b.h / 2 : b.y + b.h * t;
          const rad = Math.min(b.w, b.h) / 2 + 5 + grow;
          ctx.beginPath(); ctx.arc(cx + off, cy + off, rad, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.fillStyle = 'rgba(160,200,110,0.25)';
      for (let i = 0; i < n * 3; i++) {
        ctx.beginPath(); ctx.arc(b.x + r() * b.w, b.y + r() * b.h, 2 + r() * 3, 0, Math.PI * 2); ctx.fill();
      }
      return true;
    }
    case 'berm': {
      // An earth bank that stops the bullets.
      const g = ctx.createLinearGradient(b.x, 0, b.x + b.w, 0);
      g.addColorStop(0, '#4a3b26'); g.addColorStop(0.5, '#7a6343'); g.addColorStop(1, '#5c4a30');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, 14); ctx.fill();
      grain(ctx, b.x, b.y, b.w, b.h, 0.25, seed);
      ctx.fillStyle = 'rgba(80,110,45,0.5)';
      ctx.fillRect(b.x + 4, b.y + 6, b.w * 0.3, b.h - 12);
      return true;
    }
    case 'fence': {
      if (b.kind === 'wall') {
        // Chain-link fence with posts.
        ctx.fillStyle = 'rgba(40,45,40,0.35)';
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.strokeStyle = 'rgba(200,205,200,0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        const len = Math.max(b.w, b.h);
        for (let t = 0; t < len; t += 8) {
          if (horizontal) { ctx.moveTo(b.x + t, b.y); ctx.lineTo(b.x + t + b.h, b.y + b.h); ctx.moveTo(b.x + t + b.h, b.y); ctx.lineTo(b.x + t, b.y + b.h); }
          else { ctx.moveTo(b.x, b.y + t); ctx.lineTo(b.x + b.w, b.y + t + b.w); ctx.moveTo(b.x + b.w, b.y + t); ctx.lineTo(b.x, b.y + t + b.w); }
        }
        ctx.stroke();
        ctx.fillStyle = '#9a9d9a';
        for (let t = 0; t < len; t += 120) {
          ctx.beginPath(); ctx.arc(horizontal ? b.x + t : b.x + b.w / 2, horizontal ? b.y + b.h / 2 : b.y + t, 5, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        // Wooden post-and-rail fence.
        ctx.fillStyle = '#7a5a36';
        if (horizontal) { ctx.fillRect(b.x, b.y + b.h * 0.2, b.w, 3); ctx.fillRect(b.x, b.y + b.h * 0.7, b.w, 3); }
        else { ctx.fillRect(b.x + b.w * 0.2, b.y, 3, b.h); ctx.fillRect(b.x + b.w * 0.7, b.y, 3, b.h); }
        ctx.fillStyle = '#5a4026';
        for (let t = 0; t <= Math.max(b.w, b.h); t += 90) {
          ctx.fillRect(horizontal ? b.x + t - 4 : b.x + b.w / 2 - 5, horizontal ? b.y + b.h / 2 - 5 : b.y + t - 4, 9, 9);
        }
      }
      return true;
    }
    case 'cage': {
      // Wire mesh: you can see and shoot through it.
      ctx.fillStyle = '#2c2e30';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = 'rgba(190,195,200,0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let t = 0; t < Math.max(b.w, b.h); t += 5) {
        if (horizontal) { ctx.moveTo(b.x + t, b.y); ctx.lineTo(b.x + t + 5, b.y + b.h); } else { ctx.moveTo(b.x, b.y + t); ctx.lineTo(b.x + b.w, b.y + t + 5); }
      }
      ctx.stroke();
      ctx.fillStyle = '#55595d';
      if (horizontal) { ctx.fillRect(b.x, b.y, b.w, 2); ctx.fillRect(b.x, b.y + b.h - 2, b.w, 2); }
      else { ctx.fillRect(b.x, b.y, 2, b.h); ctx.fillRect(b.x + b.w - 2, b.y, 2, b.h); }
      return true;
    }
    case 'terminal': {
      ctx.fillStyle = '#25292d';
      ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, 4); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      const glow = ctx.createRadialGradient(b.x + b.w / 2, b.y + b.h / 2, 2, b.x + b.w / 2, b.y + b.h / 2, 40);
      glow.addColorStop(0, 'rgba(60,255,140,0.25)'); glow.addColorStop(1, 'rgba(60,255,140,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(b.x - 30, b.y - 30, b.w + 60, b.h + 60);
      ctx.fillStyle = '#3cff8a';
      ctx.fillRect(b.x + 5, b.y + 5, b.w - 10, b.h - 12);
      ctx.fillStyle = 'rgba(0,60,20,0.6)';
      for (let i = 0; i < 3; i++) ctx.fillRect(b.x + 8, b.y + 7 + i * 3.5, (b.w - 16) * (0.5 + r() * 0.5), 1.5);
      return true;
    }
    case 'truck': {
      const c = ['#4b5034', '#3d4640', '#5a4b33'][seed % 3];
      ctx.save();
      ctx.translate(b.x + b.w / 2, b.y + b.h / 2);
      if (!horizontal) ctx.rotate(Math.PI / 2);
      const L = Math.max(b.w, b.h), S = Math.min(b.w, b.h);
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.roundRect(-L / 2, -S / 2, L, S, 8); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(-L / 2 + L * 0.3, -S / 2, 3, S); // cab / bed join
      ctx.fillStyle = '#2b3a44';
      ctx.fillRect(-L / 2 + 6, -S / 2 + 8, L * 0.12, S - 16); // windscreen
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = -L / 2 + L * 0.36; x < L / 2 - 6; x += 12) { ctx.moveTo(x, -S / 2 + 6); ctx.lineTo(x, S / 2 - 6); } // canvas cover ribs
      ctx.stroke();
      ctx.restore();
      return true;
    }
    case 'container': {
      const c = ['#8a3a2c', '#2f5a7a', '#5b6b3a', '#8a6a2c'][seed % 4];
      ctx.fillStyle = c;
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let t = 6; t < Math.max(b.w, b.h); t += 7) {
        if (horizontal) { ctx.moveTo(b.x + t, b.y + 3); ctx.lineTo(b.x + t, b.y + b.h - 3); } else { ctx.moveTo(b.x + 3, b.y + t); ctx.lineTo(b.x + b.w - 3, b.y + t); }
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.15)';
      ctx.strokeRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
      return true;
    }
    case 'sandbags': {
      const along = Math.max(b.w, b.h), across = Math.min(b.w, b.h);
      const bag = 22;
      for (let row = 0; row < 2; row++) {
        for (let t = row ? bag / 2 : 0; t < along - 4; t += bag) {
          const len = Math.min(bag - 2, along - t);
          const cx = horizontal ? b.x + t + len / 2 : b.x + across * (row ? 0.72 : 0.28);
          const cy = horizontal ? b.y + across * (row ? 0.72 : 0.28) : b.y + t + len / 2;
          ctx.fillStyle = `rgb(${Math.round(150 + r() * 20)},${Math.round(132 + r() * 15)},${Math.round(95 + r() * 10)})`;
          ctx.beginPath();
          ctx.ellipse(cx, cy, horizontal ? len / 2 : across * 0.3, horizontal ? across * 0.3 : len / 2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(60,50,30,0.5)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
      return true;
    }
    case 'gun rack': {
      ctx.fillStyle = '#2e3134';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = '#121314';
      // Rifles standing in the rack, seen from above.
      for (let t = 8; t < Math.max(b.w, b.h) - 4; t += 13) {
        if (horizontal) { ctx.fillRect(b.x + t, b.y + 3, 3, b.h - 6); ctx.fillStyle = '#4a3a28'; ctx.fillRect(b.x + t - 1, b.y + b.h - 9, 5, 6); ctx.fillStyle = '#121314'; }
        else { ctx.fillRect(b.x + 3, b.y + t, b.w - 6, 3); ctx.fillStyle = '#4a3a28'; ctx.fillRect(b.x + b.w - 9, b.y + t - 1, 6, 5); ctx.fillStyle = '#121314'; }
      }
      ctx.strokeStyle = '#55595d';
      ctx.lineWidth = 2;
      ctx.strokeRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
      return true;
    }
    case 'ammo crate': {
      // Olive drab boxes with yellow stencil stripes.
      const n = Math.max(1, Math.round(Math.max(b.w, b.h) / Math.max(Math.min(b.w, b.h), 36)));
      for (let i = 0; i < n; i++) {
        const cw = horizontal ? b.w / n : b.w, ch = horizontal ? b.h : b.h / n;
        const cx = horizontal ? b.x + i * cw : b.x, cy = horizontal ? b.y : b.y + i * ch;
        ctx.fillStyle = '#4d5532';
        ctx.fillRect(cx + 1, cy + 1, cw - 2, ch - 2);
        ctx.strokeStyle = 'rgba(0,0,0,0.45)';
        ctx.lineWidth = 2;
        ctx.strokeRect(cx + 2, cy + 2, cw - 4, ch - 4);
        ctx.fillStyle = 'rgba(220,190,60,0.75)';
        ctx.fillRect(cx + cw * 0.2, cy + ch / 2 - 2, cw * 0.6, 4);
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(cx + 1, cy + 1, cw - 2, 2);
      }
      return true;
    }
    case 'lockers':
    case 'filing cabinet':
    case 'safe':
    case 'tool chest': {
      const color = b.name === 'tool chest' ? '#8c2b23' : b.name === 'safe' ? '#3b3e42' : '#6f777d';
      ctx.fillStyle = color;
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 1;
      const unit = b.name === 'lockers' ? 30 : Math.max(b.w, b.h);
      ctx.beginPath();
      for (let t = unit; t < Math.max(b.w, b.h); t += unit) {
        if (horizontal) { ctx.moveTo(b.x + t, b.y); ctx.lineTo(b.x + t, b.y + b.h); } else { ctx.moveTo(b.x, b.y + t); ctx.lineTo(b.x + b.w, b.y + t); }
      }
      ctx.stroke();
      ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(b.x, b.y, b.w, 2);
      if (b.name === 'safe') { ctx.fillStyle = '#9a9d9f'; ctx.beginPath(); ctx.arc(b.x + b.w / 2, b.y + b.h / 2, 6, 0, Math.PI * 2); ctx.fill(); }
      return true;
    }
    case 'boxes': {
      // Cardboard moving boxes, a few stacked, each with a strip of tape across the top.
      const cells: [number, number, number, number][] = b.w >= 44 && b.h >= 44
        ? [[0, 0, 0.55, 0.55], [0.5, 0.05, 0.5, 0.5], [0.05, 0.5, 0.5, 0.5], [0.48, 0.48, 0.52, 0.52]]
        : [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]];
      for (const [fx, fy, fw, fh] of cells) {
        const cx = b.x + b.w * fx, cy = b.y + b.h * fy, cw = b.w * fw, ch = b.h * fh;
        const tone = 0.88 + r() * 0.2;
        ctx.fillStyle = `rgb(${Math.round(176 * tone)},${Math.round(136 * tone)},${Math.round(88 * tone)})`;
        ctx.fillRect(cx + 0.5, cy + 0.5, cw - 1, ch - 1);
        ctx.strokeStyle = 'rgba(70,45,20,0.6)';
        ctx.lineWidth = 1;
        ctx.strokeRect(cx + 0.5, cy + 0.5, cw - 1, ch - 1);
        ctx.fillStyle = 'rgba(225,205,160,0.8)'; // tape
        if (cw >= ch) ctx.fillRect(cx + 1, cy + ch / 2 - 2, cw - 2, 4); else ctx.fillRect(cx + cw / 2 - 2, cy + 1, 4, ch - 2);
        ctx.fillStyle = 'rgba(255,255,255,0.15)';
        ctx.fillRect(cx + 1, cy + 1, cw - 2, 1.5);
      }
      return true;
    }
    case 'chimney': {
      // A brick column: rows of bricks with a dark flue in the middle.
      ctx.fillStyle = '#7a3a2c';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = 'rgba(210,190,170,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let y = b.y + 6, row = 0; y < b.y + b.h; y += 6, row++) {
        ctx.moveTo(b.x, y); ctx.lineTo(b.x + b.w, y);
        for (let x = b.x + (row % 2 ? 6 : 12); x < b.x + b.w; x += 12) { ctx.moveTo(x, y - 6); ctx.lineTo(x, y); }
      }
      ctx.stroke();
      ctx.fillStyle = '#1d1714';
      ctx.fillRect(b.x + b.w * 0.3, b.y + b.h * 0.3, b.w * 0.4, b.h * 0.4);
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 2;
      ctx.strokeRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
      return true;
    }
    case 'shelf divider': {
      // A tall open shelf seen from above: a wooden frame with rows of book spines.
      ctx.fillStyle = '#5c4027';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      const along = horizontal ? b.w : b.h;
      const colors = ['#8c2b23', '#2f4f7a', '#c9b27a', '#3e5a38', '#6b3f6b', '#d8d2c4'];
      for (let t = 3; t < along - 3;) {
        const bw = 3 + r() * 4;
        ctx.fillStyle = colors[Math.floor(r() * colors.length)];
        if (horizontal) ctx.fillRect(b.x + t, b.y + 4, Math.min(bw, along - 3 - t), b.h - 8);
        else ctx.fillRect(b.x + 4, b.y + t, b.w - 8, Math.min(bw, along - 3 - t));
        t += bw + 0.6;
      }
      ctx.strokeStyle = '#3a2716';
      ctx.lineWidth = 3;
      ctx.strokeRect(b.x + 1.5, b.y + 1.5, b.w - 3, b.h - 3);
      return true;
    }
    case 'pantry': {
      // A tall kitchen cupboard: two painted doors with handles.
      ctx.fillStyle = '#d6d1c4';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
      ctx.beginPath();
      if (horizontal) { ctx.moveTo(b.x + b.w / 2, b.y); ctx.lineTo(b.x + b.w / 2, b.y + b.h); } else { ctx.moveTo(b.x, b.y + b.h / 2); ctx.lineTo(b.x + b.w, b.y + b.h / 2); }
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(b.x, b.y, b.w, 2);
      return true;
    }
    case 'woodpile': {
      // Split logs stacked in a row: round ends with growth rings.
      ctx.fillStyle = '#4a3420';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      const rad = Math.min(b.w, b.h) / 4;
      for (let t = rad; t < Math.max(b.w, b.h) - rad / 2; t += rad * 1.7) {
        for (const f of [0.27, 0.73]) {
          const cx = horizontal ? b.x + t : b.x + b.w * f, cy = horizontal ? b.y + b.h * f : b.y + t;
          ctx.fillStyle = '#b08a5a';
          ctx.beginPath(); ctx.arc(cx, cy, rad * 0.95, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = 'rgba(80,50,25,0.7)'; ctx.lineWidth = 1;
          ctx.stroke();
          ctx.beginPath(); ctx.arc(cx, cy, rad * 0.45, 0, Math.PI * 2); ctx.stroke();
        }
      }
      return true;
    }
    case 'barrels': {
      const rad = Math.min(b.w, b.h) / 4;
      for (const [fx, fy] of [[0.27, 0.27], [0.73, 0.27], [0.27, 0.73], [0.73, 0.73]]) {
        const cx = b.x + b.w * fx, cy = b.y + b.h * fy;
        ctx.fillStyle = seed % 2 ? '#2f4f7a' : '#7a2f2a';
        ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 1; ctx.stroke();
        ctx.beginPath(); ctx.arc(cx, cy, rad * 0.6, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.beginPath(); ctx.arc(cx + rad * 0.35, cy - rad * 0.3, 1.5, 0, Math.PI * 2); ctx.fill();
      }
      return true;
    }
    case 'bench':
    case 'park bench':
    case 'pallet':
    case 'workbench': {
      ctx.fillStyle = b.name === 'pallet' ? '#a88a5c' : '#7d5a34';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = 'rgba(40,25,10,0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const gap = b.name === 'pallet' ? 12 : 7;
      for (let t = gap; t < Math.min(b.w, b.h); t += gap) {
        if (horizontal) { ctx.moveTo(b.x, b.y + t); ctx.lineTo(b.x + b.w, b.y + t); } else { ctx.moveTo(b.x + t, b.y); ctx.lineTo(b.x + t, b.y + b.h); }
      }
      ctx.stroke();
      ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
      grain(ctx, b.x, b.y, b.w, b.h, 0.15, seed);
      if (b.name === 'workbench') {
        ctx.fillStyle = '#2a2a2a';
        ctx.fillRect(b.x + 6, b.y + 20, b.w - 14, 6); // a wrench
        ctx.fillRect(b.x + 10, b.y + 60, 8, 22); // a tool box
      }
      return true;
    }
    case 'rail': {
      ctx.fillStyle = '#8d9194';
      ctx.fillRect(b.x, b.y + b.h / 2 - 1.5, b.w, 3);
      return true;
    }
  }
  return false;
}

/** A tree seen from above: a big leafy canopy with a soft shadow. */
function drawTree(ctx: Ctx, b: Block, seed: number) {
  const r = rng(seed * 11);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, rad = Math.max(b.w, b.h) * 0.85;
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.arc(cx + 10, cy + 13, rad, 0, Math.PI * 2); ctx.fill();
  const clumps = 7;
  for (const [color, scale] of [['#24401c', 1], ['#2f5424', 0.8], ['#3d6a2c', 0.55]] as [string, number][]) {
    ctx.fillStyle = color;
    for (let i = 0; i < clumps; i++) {
      const a = (i / clumps) * Math.PI * 2 + r();
      const d = rad * 0.45 * scale;
      ctx.beginPath(); ctx.arc(cx + Math.cos(a) * d - 3 * (1 - scale), cy + Math.sin(a) * d - 4 * (1 - scale), rad * 0.55 * scale, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.fillStyle = 'rgba(190,220,120,0.18)';
  for (let i = 0; i < 12; i++) {
    const a = r() * Math.PI * 2, d = r() * rad * 0.7;
    ctx.beginPath(); ctx.arc(cx + Math.cos(a) * d - 4, cy + Math.sin(a) * d - 5, 2 + r() * 4, 0, Math.PI * 2); ctx.fill();
  }
}

/** Training terminal sign, floating above the terminal. near: you're close enough to press E. */
export function drawStationLabel(ctx: Ctx, s: StationView, near: boolean): void {
  ctx.save();
  ctx.font = '700 13px system-ui, sans-serif';
  const sub = near ? `Press ${key('interact')}` : s.sub;
  const w = Math.max(ctx.measureText(s.title).width, 70) + 20;
  const x = s.x - w / 2, y = s.y - 62;
  ctx.fillStyle = near ? 'rgba(20,60,35,0.92)' : 'rgba(10,12,14,0.78)';
  ctx.beginPath(); ctx.roundRect(x, y, w, 38, 6); ctx.fill();
  ctx.strokeStyle = near ? '#3cff8a' : 'rgba(60,255,140,0.35)';
  ctx.lineWidth = near ? 2 : 1;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.fillText(s.title, s.x, y + 13);
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.fillStyle = '#3cff8a';
  ctx.fillText(sub, s.x, y + 28);
  ctx.restore();
}

/** Kitchens and bathrooms: square tiles with grout lines. */
function drawTileFloor(ctx: Ctx, x: number, y: number, w: number, h: number, tile: number, seed: number) {
  const r = rng(seed);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  for (let ty = y; ty < y + h; ty += tile) {
    for (let tx = x; tx < x + w; tx += tile) {
      const tone = 0.92 + r() * 0.1;
      ctx.fillStyle = `rgb(${Math.round(168 * tone)},${Math.round(166 * tone)},${Math.round(156 * tone)})`;
      ctx.fillRect(tx, ty, tile, tile);
    }
  }
  ctx.strokeStyle = 'rgba(40,38,34,0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let tx = x + tile; tx < x + w; tx += tile) { ctx.moveTo(tx, y); ctx.lineTo(tx, y + h); }
  for (let ty = y + tile; ty < y + h; ty += tile) { ctx.moveTo(x, ty); ctx.lineTo(x + w, ty); }
  ctx.stroke();
  blotches(ctx, x, y, w, h, 10, 'rgba(0,0,0,0.08)', 70, seed + 1);
  grain(ctx, x, y, w, h, 0.06, seed + 2);
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 6;
  ctx.strokeRect(x + 3, y + 3, w - 6, h - 6);
  ctx.restore();
}

/** Glass in an outside wall: a frame with a pale pane down the middle. */
function drawWindow(ctx: Ctx, b: Block) {
  ctx.fillStyle = '#3a3c3e';
  ctx.fillRect(b.x, b.y, b.w, b.h);
  const horizontal = b.w > b.h;
  const pane = horizontal ? { x: b.x + 3, y: b.y + b.h / 2 - 3, w: b.w - 6, h: 6 } : { x: b.x + b.w / 2 - 3, y: b.y + 3, w: 6, h: b.h - 6 };
  ctx.fillStyle = 'rgba(170,215,240,0.85)';
  ctx.fillRect(pane.x, pane.y, pane.w, pane.h);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  if (horizontal) ctx.fillRect(pane.x + 4, pane.y + 1, pane.w * 0.3, 1.5);
  else ctx.fillRect(pane.x + 1, pane.y + 4, 1.5, pane.h * 0.3);
}

/** Indoors: wooden floorboards of uneven length and tone, with faint grain. */
function drawWoodFloor(ctx: Ctx, x: number, y: number, w: number, h: number, seed: number) {
  const r = rng(seed);
  const board = 16;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  for (let by = y, row = 0; by < y + h; by += board, row++) {
    let bx = x - r() * 120;
    while (bx < x + w) {
      const len = 90 + r() * 140;
      const tone = 0.85 + r() * 0.25;
      ctx.fillStyle = `rgb(${Math.round(112 * tone)},${Math.round(84 * tone)},${Math.round(58 * tone)})`;
      ctx.fillRect(bx, by, len, board);
      // Grain lines along the board.
      ctx.strokeStyle = 'rgba(40,24,12,0.18)';
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      for (let g = 0; g < 3; g++) {
        const gy = by + 3 + r() * (board - 6);
        ctx.moveTo(bx + 4, gy);
        ctx.bezierCurveTo(bx + len * 0.3, gy + (r() - 0.5) * 3, bx + len * 0.7, gy + (r() - 0.5) * 3, bx + len - 4, gy);
      }
      ctx.stroke();
      // Board ends.
      ctx.fillStyle = 'rgba(20,12,6,0.55)';
      ctx.fillRect(bx + len - 1, by, 1, board);
      bx += len;
    }
    ctx.fillStyle = 'rgba(20,12,6,0.5)';
    ctx.fillRect(x, by + board - 1, w, 1);
  }
  blotches(ctx, x, y, w, h, 25, 'rgba(0,0,0,0.12)', 90, seed + 1);
  // Scuffs where people walk most: the doorways and the middle.
  blotches(ctx, x, y, w, h, 12, 'rgba(255,235,200,0.05)', 70, seed + 2);
  grain(ctx, x, y, w, h, 0.08, seed + 3);
  // Dark gap along the skirting.
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 6;
  ctx.strokeRect(x + 3, y + 3, w - 6, h - 6);
  ctx.restore();
}

function drawBlockShadow(ctx: Ctx, b: Block) {
  if (b.name === 'tree' || b.name === 'bush' || b.name === 'palm' || b.name === 'instructor') return; // drawn with their own soft shadows
  // A soft shadow from a few stacked, growing rectangles (canvas blur filters are slow and patchy).
  const off = b.kind === 'low' ? 0.5 : 1;
  const strength = b.kind === 'low' ? 0.1 : 0.14;
  const sx = b.x + LIGHT.x * off, sy = b.y + LIGHT.y * off;
  for (let i = 4; i >= 0; i--) {
    ctx.fillStyle = `rgba(0,0,0,${strength})`;
    ctx.beginPath();
    ctx.roundRect(sx - i, sy - i, b.w + i * 2, b.h + i * 2, i + 1);
    ctx.fill();
  }
}

/** Walls: poured concrete seen from above, with a bevelled top edge. */
function drawWall(ctx: Ctx, b: Block, seed: number) {
  if (b.breakable) { drawDrywall(ctx, b, seed); return; }
  ctx.fillStyle = '#7d7f80';
  ctx.fillRect(b.x, b.y, b.w, b.h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(b.x, b.y, b.w, b.h);
  ctx.clip();
  blotches(ctx, b.x, b.y, b.w, b.h, Math.max(2, Math.floor((b.w * b.h) / 3000)), 'rgba(0,0,0,0.12)', 40, seed * 31);
  grain(ctx, b.x, b.y, b.w, b.h, 0.2, seed * 17);
  ctx.restore();
  // Bevel: light top/left edge, dark bottom/right edge.
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(b.x, b.y, b.w, 2);
  ctx.fillRect(b.x, b.y, 2, b.h);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(b.x, b.y + b.h - 2, b.w, 2);
  ctx.fillRect(b.x + b.w - 2, b.y, 2, b.h);
  // Thin dark centre line, like the cap of a block wall.
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (b.w > b.h) { ctx.moveTo(b.x, b.y + b.h / 2); ctx.lineTo(b.x + b.w, b.y + b.h / 2); }
  else { ctx.moveTo(b.x + b.w / 2, b.y); ctx.lineTo(b.x + b.w / 2, b.y + b.h); }
  ctx.stroke();
}

/** Inside walls a breaching charge can blow through: paler plaster on studs, no block-wall cap line. */
function drawDrywall(ctx: Ctx, b: Block, seed: number) {
  ctx.fillStyle = '#9b9892';
  ctx.fillRect(b.x, b.y, b.w, b.h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(b.x, b.y, b.w, b.h);
  ctx.clip();
  grain(ctx, b.x, b.y, b.w, b.h, 0.14, seed * 17);
  // Studs every 40 units, seen from above as faint ticks across the wall.
  ctx.strokeStyle = 'rgba(70,60,45,0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (b.w > b.h) for (let x = Math.ceil(b.x / 40) * 40; x < b.x + b.w; x += 40) { ctx.moveTo(x, b.y + 3); ctx.lineTo(x, b.y + b.h - 3); }
  else for (let y = Math.ceil(b.y / 40) * 40; y < b.y + b.h; y += 40) { ctx.moveTo(b.x + 3, y); ctx.lineTo(b.x + b.w - 3, y); }
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(b.x, b.y, b.w, 1.5);
  ctx.fillRect(b.x, b.y, 1.5, b.h);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(b.x, b.y + b.h - 1.5, b.w, 1.5);
  ctx.fillRect(b.x + b.w - 1.5, b.y, 1.5, b.h);
}

/** A wall blown open: scorch on the floor, broken plaster chunks and splintered stud ends on both sides. */
function drawBreachRubble(ctx: Ctx, h: Hole, seed: number) {
  if (h.glass) { drawBrokenWindow(ctx, h, seed); return; }
  if (h.slit) { drawSlitScorch(ctx, h, seed); return; }
  const concrete = !!h.outer; // a shaped charge through an outside wall: grey block chunks, not plaster
  const r = rng(9001 + seed * 131 + Math.round(h.x + h.y));
  const vertical = h.h > h.w; // the hole runs along a vertical wall
  const cx = h.x + h.w / 2, cy = h.y + h.h / 2;
  const along = vertical ? h.h : h.w;
  // Scorch mark.
  const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, along * 0.75);
  g.addColorStop(0, 'rgba(20,16,12,0.55)');
  g.addColorStop(1, 'rgba(20,16,12,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, along * 0.75, 0, Math.PI * 2); ctx.fill();
  // Plaster dust and chunks thrown out both ways.
  for (let i = 0; i < 46; i++) {
    const u = (r() - 0.5) * along * 1.1; // along the wall
    const side = r() < 0.5 ? -1 : 1;
    const v = side * (4 + Math.pow(r(), 1.6) * 46); // away from the wall
    const x = vertical ? cx + v : cx + u, y = vertical ? cy + u : cy + v;
    const s = 1.5 + r() * (i < 14 ? 6 : 3);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(80,72,60,0.8)' : concrete ? (r() < 0.5 ? 'rgba(128,130,131,0.95)' : 'rgba(98,100,101,0.95)')
      : r() < 0.5 ? 'rgba(196,190,178,0.9)' : 'rgba(160,154,144,0.9)';
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(r() * Math.PI);
    ctx.fillRect(-s / 2, -s / 2, s, s * (0.6 + r() * 0.8));
    ctx.restore();
  }
  // Ragged plaster edges where the wall was torn.
  ctx.fillStyle = concrete ? '#6c6e6f' : '#8a867f';
  for (const end of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const u = end * (along / 2 - r() * 7);
      const v = (r() - 0.5) * 14;
      const s = 3 + r() * 4;
      const x = vertical ? cx + v : cx + u, y = vertical ? cy + u : cy + v;
      ctx.fillRect(x - s / 2, y - s / 2, s, s);
    }
  }
}

/** A plasma cutter slot: a dark gap through the wall with its cut faces still glowing a dull orange.
 *  You can see and shoot through it, but it's too narrow to climb through. */
function drawSlit(ctx: Ctx, b: Block) {
  const vertical = b.h > b.w; // a slot in a vertical wall runs along y
  ctx.fillStyle = '#121214';
  ctx.fillRect(b.x, b.y, b.w, b.h);
  // The two cut faces at the ends of the slot: molten orange fading to dark slag.
  ctx.fillStyle = '#d2661f';
  if (vertical) { ctx.fillRect(b.x, b.y, b.w, 2); ctx.fillRect(b.x, b.y + b.h - 2, b.w, 2); }
  else { ctx.fillRect(b.x, b.y, 2, b.h); ctx.fillRect(b.x + b.w - 2, b.y, 2, b.h); }
  ctx.fillStyle = 'rgba(255,200,90,0.8)';
  if (vertical) { ctx.fillRect(b.x + 1, b.y + 0.5, b.w - 2, 0.8); ctx.fillRect(b.x + 1, b.y + b.h - 1.3, b.w - 2, 0.8); }
  else { ctx.fillRect(b.x + 0.5, b.y + 1, 0.8, b.h - 2); ctx.fillRect(b.x + b.w - 1.3, b.y + 1, 0.8, b.h - 2); }
}

/** Under a plasma slot: a scorch on the floor each side and cooled drips of molten wall. */
function drawSlitScorch(ctx: Ctx, h: Hole, seed: number) {
  const r = rng(5150 + seed * 53 + Math.round(h.x + h.y));
  const vertical = h.h > h.w;
  const cx = h.x + h.w / 2, cy = h.y + h.h / 2;
  const along = vertical ? h.h : h.w, thick = vertical ? h.w : h.h;
  const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, along * 1.1);
  g.addColorStop(0, 'rgba(25,18,12,0.5)');
  g.addColorStop(1, 'rgba(25,18,12,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, along * 1.1, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 18; i++) {
    const u = (r() - 0.5) * along * 1.2;
    const v = (r() < 0.5 ? -1 : 1) * (thick / 2 + 1 + Math.pow(r(), 1.5) * 14);
    const x = vertical ? cx + v : cx + u, y = vertical ? cy + u : cy + v;
    ctx.fillStyle = r() < 0.25 ? 'rgba(190,90,30,0.85)' : 'rgba(40,36,34,0.85)';
    ctx.beginPath(); ctx.arc(x, y, 0.8 + r() * 1.6, 0, Math.PI * 2); ctx.fill();
  }
}

/** A punched-out window: an empty frame with jagged glass left in its corners and shards glittering
 *  on the floor on both sides. */
function drawBrokenWindow(ctx: Ctx, h: Hole, seed: number) {
  const r = rng(4242 + seed * 71 + Math.round(h.x + h.y));
  const vertical = h.h > h.w;
  const cx = h.x + h.w / 2, cy = h.y + h.h / 2;
  const along = vertical ? h.h : h.w, thick = vertical ? h.w : h.h;
  const pt = (u: number, v: number): [number, number] => (vertical ? [cx + v, cy + u] : [cx + u, cy + v]);
  // Shards on the floor, mostly close to the frame.
  for (let i = 0; i < 40; i++) {
    const u = (r() - 0.5) * along * 1.05;
    const v = (r() < 0.5 ? -1 : 1) * (thick / 2 + 1 + Math.pow(r(), 1.8) * 26);
    const [x, y] = pt(u, v);
    const s = 1.2 + r() * (i < 10 ? 3.5 : 2);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(r() * Math.PI);
    ctx.fillStyle = r() < 0.3 ? 'rgba(255,255,255,0.85)' : 'rgba(170,215,240,0.75)';
    ctx.beginPath(); ctx.moveTo(-s, 0); ctx.lineTo(0, -s * 0.6); ctx.lineTo(s * 0.8, s * 0.5); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // The frame: a thin dark sill along each side, so you can still tell a window was here.
  ctx.fillStyle = '#3a3c3e';
  if (vertical) { ctx.fillRect(h.x + 1, h.y, 2, h.h); ctx.fillRect(h.x + h.w - 3, h.y, 2, h.h); }
  else { ctx.fillRect(h.x, h.y + 1, h.w, 2); ctx.fillRect(h.x, h.y + h.h - 3, h.w, 2); }
  // Jagged glass still stuck in the ends of the frame.
  ctx.fillStyle = 'rgba(170,215,240,0.85)';
  for (const end of [-1, 1]) {
    const base = end * (along / 2);
    ctx.beginPath();
    const [a0, a1] = pt(base, -3), [b0, b1] = pt(base, 3);
    ctx.moveTo(a0, a1);
    const [t0, t1] = pt(base - end * (6 + r() * 10), (r() - 0.5) * 3);
    ctx.lineTo(t0, t1);
    const [m0, m1] = pt(base - end * (3 + r() * 4), 2);
    ctx.lineTo(m0, m1);
    ctx.lineTo(b0, b1);
    ctx.closePath(); ctx.fill();
  }
}

// ---------------------------------------------------------------- destructible wood (sim/wood.ts)

const WOOD_TONES = ['#8a6840', '#7a5a36', '#9c7a4c', '#6b4c2c', '#b0905e'];

/** A table or crate that got shot to pieces: a scatter of broken planks and splinters on the floor
 *  where it stood, with a little spilling out round it. Walkable, see-through, shoot-through. */
function drawWoodDebris(ctx: Ctx, b: Rect, seed: number, room?: Rect) {
  const r = rng(7717 + seed * 97);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  ctx.save();
  if (room) { ctx.beginPath(); ctx.rect(room.x - 2, room.y - 2, room.w + 4, room.h + 4); ctx.clip(); } // splinters stay in the room
  // Dust left on the floor.
  const reach = Math.max(b.w, b.h) * 0.6 + 8;
  const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, reach);
  g.addColorStop(0, 'rgba(70,52,32,0.35)');
  g.addColorStop(1, 'rgba(70,52,32,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, reach, 0, Math.PI * 2); ctx.fill();
  // Broken planks: lying roughly where the thing stood, at all angles.
  const along = Math.max(b.w, b.h), area = b.w * b.h;
  const planks = Math.max(5, Math.min(18, Math.round(area / 380)));
  for (let i = 0; i < planks; i++) {
    const x = b.x + r() * b.w + (r() - 0.5) * 10, y = b.y + r() * b.h + (r() - 0.5) * 10;
    const len = Math.min(along, 10 + r() * along * 0.45), wid = 3 + r() * 4;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(r() * Math.PI);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(-len / 2 + 1.5, -wid / 2 + 1.5, len, wid);
    ctx.fillStyle = WOOD_TONES[Math.floor(r() * WOOD_TONES.length)];
    // Jagged broken ends.
    ctx.beginPath();
    ctx.moveTo(-len / 2, -wid / 2);
    ctx.lineTo(len / 2 - r() * 4, -wid / 2);
    ctx.lineTo(len / 2, (r() - 0.5) * wid);
    ctx.lineTo(len / 2 - r() * 4, wid / 2);
    ctx.lineTo(-len / 2 + r() * 3, wid / 2);
    ctx.lineTo(-len / 2 - 2, (r() - 0.5) * wid);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(40,24,10,0.45)';
    ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(-len / 2 + 2, 0); ctx.lineTo(len / 2 - 3, 0); ctx.stroke();
    ctx.restore();
  }
  // Splinters and chips, sprayed a bit further.
  for (let i = 0; i < planks * 4; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * reach;
    const x = cx + Math.cos(a) * d * (b.w / along + 0.3), y = cy + Math.sin(a) * d * (b.h / along + 0.3);
    ctx.fillStyle = r() < 0.4 ? '#c9a878' : WOOD_TONES[Math.floor(r() * WOOD_TONES.length)];
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(r() * Math.PI);
    ctx.fillRect(-2.5, -0.7, 2 + r() * 5, 1.4);
    ctx.restore();
  }
  ctx.restore();
}

/** Damage drawn on top of a chipped table or crate, worse as it loses health (`hurt` 0..1):
 *  pale gouges where splinters flew off, then cracks, then dark holes right through. */
export function drawWoodDamage(ctx: Ctx, b: Rect, seed: number, hurt: number) {
  if (hurt <= 0.02) return;
  const r = rng(3301 + seed * 61);
  const pad = 2;
  const px = () => b.x + pad + r() * Math.max(1, b.w - pad * 2), py = () => b.y + pad + r() * Math.max(1, b.h - pad * 2);
  ctx.save();
  ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip();
  // Bullet holes: a dark hole with a streak of raw pale wood torn up along the grain.
  const grain = b.w >= b.h ? 0 : Math.PI / 2;
  const gouges = Math.round(2 + hurt * Math.min(16, (b.w * b.h) / 250));
  for (let i = 0; i < gouges; i++) {
    const x = px(), y = py(), len = 2.5 + r() * 4;
    ctx.fillStyle = 'rgba(206,176,128,0.75)';
    ctx.beginPath(); ctx.ellipse(x + (r() - 0.5) * 2, y, len, 1 + r() * 0.8, grain + (r() - 0.5) * 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(22,13,6,0.92)';
    ctx.beginPath(); ctx.arc(x, y, 1 + r() * 0.7, 0, Math.PI * 2); ctx.fill();
  }
  // Cracks running along the grain.
  if (hurt > 0.35) {
    ctx.strokeStyle = 'rgba(30,18,8,0.8)';
    ctx.lineWidth = 1.1;
    const n = Math.round(1 + (hurt - 0.35) * 8);
    for (let i = 0; i < n; i++) crack(ctx, px(), py(), Math.min(b.w, b.h) * (0.5 + r() * 0.6) + 6, r);
  }
  // Nearly gone: dark holes where chunks are missing.
  if (hurt > 0.65) {
    const n = Math.round(1 + (hurt - 0.65) * 10);
    for (let i = 0; i < n; i++) {
      const x = px(), y = py(), s = 3 + r() * Math.min(10, Math.min(b.w, b.h) * 0.3);
      ctx.fillStyle = 'rgba(18,12,8,0.85)';
      ctx.beginPath();
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2, d = s * (0.55 + r() * 0.6);
        if (k === 0) ctx.moveTo(x + Math.cos(a) * d, y + Math.sin(a) * d); else ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
      }
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Crates: wooden boxes with a frame, planks and a diagonal brace. Long ones become a row of crates. */
function drawCrate(ctx: Ctx, b: Block, seed: number) {
  const long = Math.max(b.w, b.h), short = Math.min(b.w, b.h);
  const n = Math.max(1, Math.round(long / Math.max(short, 40)));
  for (let i = 0; i < n; i++) {
    const cw = b.w > b.h ? b.w / n : b.w, ch = b.w > b.h ? b.h : b.h / n;
    const cx = b.w > b.h ? b.x + i * cw : b.x, cy = b.w > b.h ? b.y : b.y + i * ch;
    oneCrate(ctx, cx, cy, cw, ch, seed * 13 + i);
  }
}

function oneCrate(ctx: Ctx, x: number, y: number, w: number, h: number, seed: number) {
  const r = rng(seed);
  const tone = 0.9 + r() * 0.2;
  const frame = Math.max(4, Math.min(w, h) * 0.13);
  ctx.fillStyle = `rgb(${Math.round(138 * tone)},${Math.round(104 * tone)},${Math.round(64 * tone)})`;
  ctx.fillRect(x, y, w, h);
  // Planks.
  const planks = Math.max(2, Math.round((w > h ? h : w) / 10));
  ctx.strokeStyle = 'rgba(50,30,12,0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < planks; i++) {
    if (w >= h) { const py = y + (h * i) / planks; ctx.moveTo(x, py); ctx.lineTo(x + w, py); }
    else { const px = x + (w * i) / planks; ctx.moveTo(px, y); ctx.lineTo(px, y + h); }
  }
  ctx.stroke();
  grain(ctx, x, y, w, h, 0.12, seed + 5);
  // Frame.
  ctx.strokeStyle = `rgb(${Math.round(96 * tone)},${Math.round(68 * tone)},${Math.round(38 * tone)})`;
  ctx.lineWidth = frame;
  ctx.strokeRect(x + frame / 2, y + frame / 2, w - frame, h - frame);
  // Diagonal brace.
  ctx.lineWidth = frame * 0.9;
  ctx.beginPath();
  ctx.moveTo(x + frame, y + frame);
  ctx.lineTo(x + w - frame, y + h - frame);
  ctx.stroke();
  // Nails at the corners.
  ctx.fillStyle = 'rgba(30,30,30,0.7)';
  for (const [nx, ny] of [[x + frame / 2, y + frame / 2], [x + w - frame / 2, y + frame / 2], [x + frame / 2, y + h - frame / 2], [x + w - frame / 2, y + h - frame / 2]]) {
    ctx.beginPath(); ctx.arc(nx, ny, 1.1, 0, Math.PI * 2); ctx.fill();
  }
  // Edge light and dark.
  ctx.fillStyle = 'rgba(255,240,210,0.18)';
  ctx.fillRect(x, y, w, 1.5);
  ctx.fillRect(x, y, 1.5, h);
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.fillRect(x, y + h - 1.5, w, 1.5);
  ctx.fillRect(x + w - 1.5, y, 1.5, h);
}

/** Low cover: a waist-high counter with a speckled stone top and a few things left on it. */
function drawCounter(ctx: Ctx, b: Block, seed: number) {
  // Cabinet body peeking out below the overhanging top.
  ctx.fillStyle = '#3d3a35';
  ctx.fillRect(b.x + 2, b.y + 2, b.w - 4, b.h - 2);
  roundRect(ctx, b.x, b.y, b.w, b.h - 3, 2);
  ctx.fillStyle = '#a7a59f';
  ctx.fill();
  ctx.save();
  ctx.clip();
  grain(ctx, b.x, b.y, b.w, b.h, 0.25, seed * 7);
  ctx.restore();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.fillRect(b.x + 1, b.y + 1, b.w - 2, 1);
  // Clutter: a sheet of paper and a mug.
  const r = rng(seed * 3);
  ctx.save();
  ctx.translate(b.x + b.w * (0.2 + r() * 0.2), b.y + b.h / 2 - 1);
  ctx.rotate((r() - 0.5) * 0.6);
  ctx.fillStyle = '#e8e4d8';
  ctx.fillRect(-6, -7, 12, 14);
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  for (let i = -4; i <= 4; i += 2.5) { ctx.moveTo(-4, i); ctx.lineTo(4, i); }
  ctx.stroke();
  ctx.restore();
  const mx = b.x + b.w * (0.65 + r() * 0.2), my = b.y + b.h / 2 - 1;
  ctx.fillStyle = '#7a2e26';
  ctx.beginPath(); ctx.arc(mx, my, 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2a1a12';
  ctx.beginPath(); ctx.arc(mx, my, 2.8, 0, Math.PI * 2); ctx.fill();
}

// ---------------------------------------------------------------- doors

/** A door a shotgun blew off its hinges. It tips over away from the shooter (seen from above: the thin top
 *  edge grows into the door's face as it falls) and lands flat just past the doorway, the same way a
 *  kicked-in door looks, but thrown farther and spun, with the shot pattern punched through it by the handle. Just art: you walk over it. */
export function drawFlungDoor(ctx: Ctx, d: Door, plywood: boolean, now: number): void {
  const f = d.flung!;
  const vertical = d.h >= d.w;
  const len = vertical ? d.h : d.w, thick = vertical ? d.w : d.h;
  const r = rng(Math.round(d.x * 13 + d.y * 29));
  const w = len - 6, depth = 30; // same size as a kicked-in door lying on the floor
  const t = Math.max(0, Math.min(1, (now - f.at) / DOOR_BLOW.flightTime));
  const fall = t * t; // speeds up as it topples, like anything falling
  const tip = fall * Math.PI / 2;
  const face = depth * Math.sin(tip), edge = 6 * Math.cos(tip);
  // Unlike a kick (which drops it straight down past the doorway), the blast throws it: out the way the
  // shot leaned, sliding farther into the room and spinning round as it comes down.
  const base = thick / 2 + 2;
  const slide = Math.max(0, Math.min(24, f.room - base - depth - 10)) * (1 - (1 - t) * (1 - t));
  const twist = (0.25 + r() * 0.25) * (r() < 0.5 ? 1 : -1) * (1 - (1 - t) * (1 - t));
  // Lands with a small bounce.
  const bounce = t >= 1 ? Math.max(0, Math.sin(Math.min(1, (now - f.at - DOOR_BLOW.flightTime) / 0.18) * Math.PI)) * 2.5 : 0;

  ctx.save();
  ctx.translate(d.x + d.w / 2, d.y + d.h / 2);
  ctx.rotate(f.a);
  ctx.translate(base + slide, 0);
  ctx.translate(depth / 2, 0); ctx.rotate(twist); ctx.translate(-depth / 2, 0); // spin about its middle
  // Shadow: long while the door is up, tucked underneath once it's down.
  const lift = (1 - fall) * 10 + bounce;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(3 + lift * 0.6, -w / 2 + 2 + lift * 0.4, face + edge + lift * 0.6, w);
  // The face of the door (the side that faced the shooter, now looking up).
  if (face > 0.5) {
    ctx.fillStyle = plywood ? '#b88f58' : '#7c5431';
    ctx.fillRect(0, -w / 2, face, w);
    ctx.fillStyle = `rgba(0,0,0,${0.35 * (1 - fall)})`; // darker while it's still tipping
    ctx.fillRect(0, -w / 2, face, w);
    if (face > 12) {
      const k = face / depth;
      // Two raised panels and the handle, like a kicked-in door.
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = 1;
      ctx.strokeRect(5 * k, -w / 2 + 5, face - 10 * k, w / 2 - 8);
      ctx.strokeRect(5 * k, 3, face - 10 * k, w / 2 - 8);
      ctx.fillStyle = 'rgba(255,230,190,0.15)';
      ctx.fillRect(0, -w / 2, 1.2, w);
      // The shot that did it: pellet holes torn through by the handle.
      const hy = w / 2 - 9, hx = face / 2;
      ctx.fillStyle = 'rgba(30,20,12,0.5)';
      ctx.beginPath(); ctx.ellipse(hx, hy - 2, 6 * k + 1, 7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#140d08';
      for (let i = 0; i < 8; i++) {
        ctx.beginPath(); ctx.arc(hx + (r() - 0.5) * 14 * k, hy - 2 + (r() - 0.5) * 12, 1.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#c9c3b5';
      ctx.beginPath(); ctx.arc(hx + 3, hy + 1, 2.4, 0, Math.PI * 2); ctx.fill(); // handle, hanging loose
    }
  }
  // The top edge of the door, still showing while it's up.
  if (edge > 0.3) {
    ctx.fillStyle = plywood ? '#8d6a3d' : '#5a3b21';
    ctx.fillRect(face, -w / 2, edge, w);
  }
  ctx.restore();
}

/** Closed: a wooden door filling the gap. Open: the door swung on its hinge by d.angle (as far as
 *  someone held E), with a faint arc showing how far it swung, like on an architect's floor plan. */
export function drawDoorArt(ctx: Ctx, d: Door, plywood = false, now = 0): void {
  const vertical = d.h >= d.w;
  const len = vertical ? d.h : d.w;
  const thick = vertical ? d.w : d.h;
  ctx.save();
  // Work in door space: hinge at (0,0), door runs along +x when closed, the wall gap is along x.
  if (vertical) { ctx.translate(d.x + d.w / 2, d.y); ctx.rotate(Math.PI / 2); }
  else ctx.translate(d.x, d.y + d.h / 2);

  // Threshold strip on the floor.
  ctx.fillStyle = '#5b5346';
  ctx.fillRect(0, -thick / 2, len, thick);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(0, -thick / 2, len, 1.5);
  ctx.fillRect(0, thick / 2 - 1.5, len, 1.5);

  if (d.broken && d.flung) {
    // Shotgunned off its hinges: torn splinters in the doorway, the door itself lying in the room.
    const r = rng(Math.round(d.x * 31 + d.y * 17));
    ctx.fillStyle = '#6a4629';
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.translate(r() * len, (r() - 0.5) * thick * 2.5);
      ctx.rotate(r() * Math.PI);
      ctx.fillRect(-3 - r() * 3, -1, 6 + r() * 4, 2);
      ctx.restore();
    }
    // Hinge plates still screwed to the frame.
    ctx.fillStyle = '#9a958a';
    ctx.fillRect(1, -thick / 2 - 1, 5, 2.5);
    ctx.restore();
    drawFlungDoor(ctx, d, plywood, now);
    return;
  }
  if (d.broken && d.angle !== 0) {
    // Kicked in: the door lies flat on the floor on the far side (angle's sign), skewed a little,
    // with the frame splintered where the hinges and lock tore out.
    const s = Math.sign(d.angle);
    const r = rng(Math.round(d.x * 13 + d.y * 29));
    ctx.save();
    ctx.translate(len / 2, s * (thick / 2 + 17));
    ctx.rotate(s * (0.06 + r() * 0.1));
    const w = len - 6, h = 30;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(-w / 2 + 2, -h / 2 + 3, w, h);
    ctx.fillStyle = plywood ? '#b88f58' : '#7c5431';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-w / 2 + 5, -h / 2 + 5, w / 2 - 8, h - 10); // raised panels
    ctx.strokeRect(3, -h / 2 + 5, w / 2 - 8, h - 10);
    ctx.fillStyle = 'rgba(255,230,190,0.15)';
    ctx.fillRect(-w / 2, -h / 2, w, 1.2);
    ctx.fillStyle = '#c9c3b5';
    ctx.beginPath(); ctx.arc(w / 2 - 9, 0, 2.4, 0, Math.PI * 2); ctx.fill(); // handle
    ctx.restore();
    ctx.fillStyle = '#6a4629';
    for (let i = 0; i < 6; i++) {
      ctx.save();
      const end = i % 2 ? len - 2 - r() * 8 : 2 + r() * 8;
      ctx.translate(end, s * r() * thick * 1.5);
      ctx.rotate(r() * Math.PI);
      ctx.fillRect(-3 - r() * 3, -1, 6 + r() * 4, 2);
      ctx.restore();
    }
    ctx.restore();
    return;
  }
  if (d.broken) {
    // Blown off its hinges: a scorch mark and splinters where the door was.
    ctx.fillStyle = 'rgba(15,12,10,0.55)';
    ctx.beginPath(); ctx.ellipse(len / 2, 0, len * 0.55, thick * 1.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#6a4629';
    const r = rng(Math.round(d.x * 31 + d.y * 17));
    for (let i = 0; i < 9; i++) {
      ctx.save();
      ctx.translate(r() * len, (r() - 0.5) * thick * 4);
      ctx.rotate(r() * Math.PI);
      ctx.fillRect(-4 - r() * 4, -1.2, 8 + r() * 6, 2.4);
      ctx.restore();
    }
    ctx.restore();
    return;
  }
  const panel = 6;
  if (d.open && Math.abs(d.angle) > 0.02) {
    // Swing arc: from shut to where the door is now.
    ctx.strokeStyle = 'rgba(230,220,200,0.22)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.arc(0, 0, len - 2, 0, d.angle, d.angle < 0); ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.rotate(d.angle);
  // The door panel.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(3, -panel / 2 + 3, len - 4, panel);
  ctx.fillStyle = plywood ? '#b88f58' : '#7c5431';
  ctx.fillRect(2, -panel / 2, len - 4, panel);
  ctx.fillStyle = 'rgba(255,230,190,0.2)';
  ctx.fillRect(2, -panel / 2, len - 4, 1.2);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(2, panel / 2 - 1.2, len - 4, 1.2);
  // Handle near the free end, hinge knuckle at the fixed end.
  ctx.fillStyle = '#c9c3b5';
  ctx.beginPath(); ctx.arc(len - 10, -panel / 2 - 1.5, 2, 0, Math.PI * 2); ctx.arc(len - 10, panel / 2 + 1.5, 2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2b2b2b';
  ctx.beginPath(); ctx.arc(2, 0, 2.5, 0, Math.PI * 2); ctx.fill();
  if (d.locked) {
    // Barricaded: planks nailed across both sides of the door.
    for (const f of [0.22, 0.5, 0.78]) {
      ctx.save();
      ctx.translate(len * f, 0);
      ctx.rotate(0.5);
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillRect(-4, -13, 9, 27);
      ctx.fillStyle = '#a07a4a';
      ctx.fillRect(-5, -14, 9, 27);
      ctx.fillStyle = '#d8d2c4';
      ctx.fillRect(-2, -11, 2, 2); ctx.fillRect(-2, 8, 2, 2);
      ctx.restore();
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------- players

/** How each team's operators look. Blue is a SWAT entry team (navy uniform, black armour, high-cut
 *  helmet with a face visor, blue shoulder guards). Orange is light recon (ball cap and headset,
 *  chest rig, rolled sleeves with bare forearms, rifle sling). */
interface Kit {
  sleeve: string; skin: string | null; glove: string; vest: string; head: 'swat' | 'cap'; hat: string; outline: number;
}
const KITS: Kit[] = [
  { sleeve: '#26303f', skin: null, glove: '#121314', vest: '#1c1f24', head: 'swat', hat: '#1b1e22', outline: 1 },
  { sleeve: '#5a5f4e', skin: '#b98a68', glove: '#2b2a27', vest: '#6e5f45', head: 'cap', hat: '#6a5a40', outline: 0 },
];
const OUTLINE = '#0b0c0d';

/** Per-player animation memory on this screen: how far they've walked (for the step cycle)
 *  and when they last fired (for the recoil kick). */
const anim = new Map<number, { x: number; y: number; dist: number; shots: number; kickAt: number; now: number; crouch: number; crouchAt: number; crouched: boolean }>();
const CROUCH_TIME = 0.22; // seconds to duck down or stand back up
const STRIDE = 34; // units walked per full step cycle (left + right foot)
const KICK_TIME = 0.13;
const MELEE_TIME = 0.34; // a whole melee strike, wind-up to recovery

function animFor(p: Player, now: number) {
  let a = anim.get(p.id);
  if (!a) { a = { x: p.x, y: p.y, dist: 0, shots: p.shots, kickAt: -9, now, crouch: p.crouch ? 1 : 0, crouchAt: -9, crouched: !!p.crouch }; anim.set(p.id, a); }
  if (now !== a.now) {
    const d = Math.hypot(p.x - a.x, p.y - a.y);
    if (d < 60) a.dist += d; // a bigger jump is a respawn, not a step
    a.x = p.x; a.y = p.y;
    if (p.shots > a.shots) a.kickAt = now;
    a.shots = p.shots;
    // Crouch: ease down / up, and remember when it changed for the little dip.
    if (!!p.crouch !== a.crouched) { a.crouched = !!p.crouch; a.crouchAt = now; }
    const step = Math.max(0, Math.min(0.1, now - a.now)) / CROUCH_TIME;
    a.crouch = p.crouch ? Math.min(1, a.crouch + step) : Math.max(0, a.crouch - step);
    a.now = now;
  }
  if (p.shots < a.shots) a.shots = p.shots; // reset on respawn
  return a;
}

/** Elbow position for an arm from shoulder (sx, sy) to hand (hx, hy); bend = which side the elbow goes. */
function elbow(sx: number, sy: number, hx: number, hy: number, l1: number, l2: number, bend: number): [number, number] {
  const dx = hx - sx, dy = hy - sy;
  const d = Math.max(0.01, Math.min(Math.hypot(dx, dy), l1 + l2 - 0.01));
  const ang = Math.atan2(dy, dx);
  const A = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
  return [sx + Math.cos(ang + bend * A) * l1, sy + Math.sin(ang + bend * A) * l1];
}

/** A two-jointed arm (upper arm, forearm, glove). Player space, facing +x. */
function arm(ctx: Ctx, kit: Kit, sx: number, sy: number, hx: number, hy: number, bend: number) {
  const [ex, ey] = elbow(sx, sy, hx, hy, 7.5, 8.5, bend);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (kit.outline) {
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = 5.2 + kit.outline * 2;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.lineTo(hx, hy); ctx.stroke();
  }
  ctx.strokeStyle = kit.sleeve; ctx.lineWidth = 5.2;
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
  ctx.strokeStyle = kit.skin ?? kit.sleeve; ctx.lineWidth = kit.skin ? 4 : 4.6;
  ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(hx, hy); ctx.stroke();
  if (kit.skin) { // rolled-up sleeve at the elbow
    ctx.strokeStyle = kit.sleeve; ctx.lineWidth = 5.6;
    ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex + (hx - ex) * 0.15, ey + (hy - ey) * 0.15); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.moveTo(sx, sy - 1); ctx.lineTo(ex, ey - 1); ctx.stroke();
  ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  ctx.fillStyle = kit.glove;
  ctx.beginPath(); ctx.arc(hx, hy, 2.6, 0, Math.PI * 2); ctx.fill();
}

/** A top-down operator, animated: shoulders sway while walking, chest breathes,
 *  the gun kicks back on each shot, the support hand swaps the magazine on reloads, the gun
 *  comes up from low on a weapon swap, and the head drops onto the stock when steadying.
 *  `weapon` is the gun in their hands, `now` the game time. */
export function drawPlayerArt(ctx: Ctx, p: Player, weapon: WeaponId, now = 0): void {
  const r = PLAYER.radius;
  const team = p.team % TEAM_ACCENT.length;
  if (p.bot === 'target') { drawPaperTarget(ctx, p); return; }
  if (!p.alive) { drawBody(ctx, p, team, now); return; }
  const kit = KITS[team];
  const a = p.aim + p.recoil;
  const st = animFor(p, now);
  const w = WEAPONS[weapon];
  // Crouch (C): eased 0 standing .. 1 crouched. Ducking down dips a little past the resting size and
  // springs back; standing up pops slightly tall before settling.
  const c = st.crouch * st.crouch * (3 - 2 * st.crouch);
  const since = (now - st.crouchAt) / 0.3;
  const bob = since >= 0 && since < 1 ? Math.sin(since * Math.PI) * (1 - since) * (st.crouched ? -0.08 : 0.05) : 0;
  const size = 1 - 0.2 * c + bob;

  // Team ring on the ground and a soft shadow. Both pull in tight while crouched.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(p.x + 3 - c, p.y + 4 - c, r + 2 - 3 * c, r + 2 - 3 * c, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = TEAM_ACCENT[team];
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 2;
  ctx.setLineDash(c > 0.5 ? [4, 3] : []); // dashed ring = crouched
  ctx.beginPath(); ctx.arc(p.x, p.y, r + 3 - 2 * c, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  // Ducking down kicks up a quick puff ring of dust around you.
  if (st.crouched && since >= 0 && since < 1) {
    ctx.globalAlpha = 0.35 * (1 - since);
    ctx.strokeStyle = 'rgb(220,210,190)';
    ctx.lineWidth = 3 * (1 - since);
    ctx.beginPath(); ctx.arc(p.x, p.y, r + 2 + 12 * since, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Animation inputs.
  const speed = Math.min(1, Math.hypot(p.vx, p.vy) / PLAYER.moveSpeed);
  const phase = (st.dist / STRIDE) * Math.PI * 2;
  const stride = Math.sin(phase) * Math.min(1, speed * 1.6);
  const kick = Math.max(0, 1 - (now - st.kickAt) / KICK_TIME);
  const breath = 0.5 + 0.5 * Math.sin(now * 2.4 + p.id);
  const steady = p.steady;
  const sway = (team === 1 ? 0.08 : 0.045) * stride;
  const reloading = p.reloadLeft > 0 && p.reloadTotal > 0;
  const reloadT = reloading ? 1 - p.reloadLeft / p.reloadTotal : 0;
  const equipT = p.equipLeft > 0 ? 1 - p.equipLeft / Math.max(w.equipTime, 0.01) : 1;
  const raise = 1 - (1 - equipT) * (1 - equipT); // gun comes up fast, then settles
  // Melee (V): wind up, drive the gun forward stock-first, then bring it back to aim.
  const mt = (now - p.knifeAt) / MELEE_TIME;
  const strike = mt < 0 || mt >= 1 ? 0 : mt < 0.22 ? -0.45 * (mt / 0.22) : mt < 0.42 ? -0.45 + 1.45 * ((mt - 0.22) / 0.2) : 1 - (mt - 0.42) / 0.58;

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(a);
  if (c > 0.01) {
    // Crouched: knee down on one side and a boot folded under you, poking out behind.
    ctx.globalAlpha = c;
    ctx.fillStyle = '#23251f';
    ctx.beginPath(); ctx.ellipse(-r * (0.55 + 0.45 * c), -r * 0.45, r * 0.4, r * 0.26, -0.3, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-r * (0.45 + 0.4 * c), r * 0.55, r * 0.36, r * 0.24, 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.scale(size, size); // hunched down: smaller from above

  ctx.save();
  ctx.rotate(sway + (steady ? 0.1 : 0) - strike * 0.32); // shoulders twist into a strike
  ctx.translate(-kick * 1.3, 0);
  ctx.scale(1, 1 + breath * 0.025);

  // Torso and kit.
  if (kit.outline) {
    roundRect(ctx, -7 - kit.outline, -12.5 - kit.outline, 13 + kit.outline * 2, 25 + kit.outline * 2, 6.5 + kit.outline);
    ctx.fillStyle = OUTLINE; ctx.fill();
  }
  roundRect(ctx, -7, -12.5, 13, 25, 6.5);
  ctx.fillStyle = kit.sleeve; ctx.fill();
  if (kit.head === 'swat') {
    roundRect(ctx, -6.5, -10, 12.5, 20, 3);
    ctx.fillStyle = kit.vest; ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fillRect(-2, -9, 6, 18);
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; // mag pouches on the front
    ctx.fillRect(2, -7, 2.8, 3.6); ctx.fillRect(2, -2, 2.8, 3.6); ctx.fillRect(2, 3, 2.8, 3.6);
    ctx.fillStyle = TEAM_ACCENT[team]; // shoulder guards and a back panel
    roundRect(ctx, -4, -13, 8, 4.2, 2); ctx.fill();
    roundRect(ctx, -4, 8.8, 8, 4.2, 2); ctx.fill();
    roundRect(ctx, -7.4, -5, 2.6, 10, 1); ctx.fill();
  } else {
    roundRect(ctx, -3.5, -8.5, 9, 17, 2.5);
    ctx.fillStyle = kit.vest; ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    for (const yy of [-7, -2.5, 2]) ctx.fillRect(1.5, yy, 3.2, 3.6);
    ctx.fillStyle = TEAM_ACCENT[team]; // armbands
    ctx.fillRect(-5.5, -12.5, 4, 2.5); ctx.fillRect(-5.5, 10, 4, 2.5);
    ctx.strokeStyle = '#1e1f1b'; ctx.lineWidth = 1.3; // rifle sling across the chest
    ctx.beginPath(); ctx.moveTo(-6, -10.5); ctx.lineTo(5, 10); ctx.stroke();
  }

  // The gun, with its pose for recoil, reloads and weapon swaps.
  const [grip, front] = HANDS[weapon] ?? HANDS.carbine;
  const pistol = grip === front;
  let gx = steady ? 1 : 0, gr = 0;
  const gy = w.shield ? 8 : 0; // riot shield: the pistol comes round the shield's right edge
  gx -= kick * 2.4;
  if (reloading) {
    const tilt = Math.min(1, reloadT * 6, (1 - reloadT) * 6); // tilt in, hold, tilt back
    gr -= 0.4 * tilt; gx -= 3 * tilt;
  }
  gr += (1 - raise) * 1.0; gx -= (1 - raise) * 7; // swapping: gun swings up from low on the right
  if (strike) { gx += strike * (pistol ? 12 : 9); gr += strike * (pistol ? 0.45 : 0.8); } // the stock (or pistol butt) leads
  ctx.save();
  ctx.translate(gx, gy); ctx.rotate(gr);
  drawGun(ctx, weapon);
  drawAttachments(ctx, weapon, p.attach?.[weapon], grip, front);
  ctx.restore();
  const G = (lx: number, ly: number): [number, number] =>
    [gx + lx * Math.cos(gr) - ly * Math.sin(gr), gy + lx * Math.sin(gr) + ly * Math.cos(gr)];
  const gripHand = G(grip, 2.5);
  let frontHand = G(front, pistol ? 0.5 : -1);
  let mag: [number, number] | null = null;
  if (reloading) {
    // Support hand: to the gun, down to a pouch for a fresh mag (or shell), and back.
    const well = G(pistol ? grip : Math.min(grip + 4, front - 2), -3);
    const pouch: [number, number] = [2, -6.5];
    const shells = w.reloadStyle === 'shells';
    const t = shells ? (reloadT * 2) % 1 : reloadT;
    const lerp = (p0: [number, number], p1: [number, number], k: number): [number, number] =>
      [p0[0] + (p1[0] - p0[0]) * k, p0[1] + (p1[1] - p0[1]) * k];
    if (t < 0.25) frontHand = lerp(frontHand, well, t / 0.25);
    else if (t < 0.5) { frontHand = lerp(well, pouch, (t - 0.25) / 0.25); }
    else if (t < 0.8) { frontHand = lerp(pouch, well, (t - 0.5) / 0.3); mag = frontHand; }
    else frontHand = lerp(well, G(front, -1), (t - 0.8) / 0.2);
  }
  if (raise < 0.6) frontHand = [3, -7]; // off-hand waits at the chest while the gun comes up
  if (w.shield) frontHand = [10 + strike * 6, -6]; // riot shield: the off hand holds the shield's grip
  arm(ctx, kit, 3, 9.5, gripHand[0], gripHand[1], 1);
  arm(ctx, kit, 3, -9.5, frontHand[0], frontHand[1], -1);
  if (w.shield) drawShieldSlab(ctx, strike * 6 - kick * 1.5);
  if (mag) {
    ctx.fillStyle = '#2a2b2e';
    ctx.fillRect(mag[0] - 1.5, mag[1] - 5.5, 3, 5.5);
    ctx.fillStyle = kit.glove;
    ctx.beginPath(); ctx.arc(mag[0], mag[1], 2.6, 0, Math.PI * 2); ctx.fill();
  }

  // Head: drops onto the stock when steadying; recon turns their head into the aim.
  ctx.save();
  ctx.translate(steady ? 2 : 0.5, steady ? 1.5 : 0);
  if (team === 1) ctx.rotate((steady ? 0.2 : 0) - sway);
  if (kit.head === 'swat') {
    ctx.fillStyle = OUTLINE;
    ctx.beginPath(); ctx.arc(0, 0, 6.8 + kit.outline, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = kit.hat;
    ctx.beginPath(); ctx.arc(0, 0, 6.8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.13)';
    ctx.beginPath(); ctx.arc(-1.3, -1.6, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#34373b'; // ear cups
    roundRect(ctx, -2.5, -8.2, 5, 3, 1.2); ctx.fill();
    roundRect(ctx, -2.5, 5.2, 5, 3, 1.2); ctx.fill();
    ctx.fillStyle = TEAM_ACCENT[team]; // team stripe
    roundRect(ctx, -5.5, -1.1, 6, 2.2, 1); ctx.fill();
    ctx.strokeStyle = 'rgba(170,200,230,0.55)'; // face visor
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, 0, 6.6, -0.9, 0.9); ctx.stroke();
  } else {
    ctx.fillStyle = '#4b3a2b'; // hair showing at the back
    ctx.beginPath(); ctx.arc(-0.6, 0, 6.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = kit.hat;
    ctx.beginPath(); ctx.arc(0, 0, 5.9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath(); ctx.arc(-1.5, -1.6, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1f2224'; // brim
    ctx.beginPath(); ctx.ellipse(5.2, 0, 4.4, 4.8, 0, -Math.PI / 2, Math.PI / 2); ctx.fill();
    ctx.fillStyle = '#1a1a1a'; // headset
    roundRect(ctx, -2.5, -8, 4.5, 3, 1.2); ctx.fill();
    roundRect(ctx, -2.5, 5, 4.5, 3, 1.2); ctx.fill();
    ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(-0.3, 0, 6.6, -Math.PI * 0.6, Math.PI * 0.6, true); ctx.stroke();
    ctx.fillStyle = TEAM_ACCENT[team];
    ctx.beginPath(); ctx.arc(-0.5, 0, 1.3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  if (team === 1) { // light catching the side that faces the gun
    ctx.strokeStyle = 'rgba(255,236,200,0.3)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(-0.5, 0, 12.5, -1.1, 1.1); ctx.stroke();
  }
  ctx.restore();

  if (p.hitFlash > 0) {
    ctx.globalAlpha = Math.min(1, p.hitFlash * 6) * 0.7;
    ctx.fillStyle = '#ffe9e6';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/** A paper target on a wooden stand, seen from above, facing the firing line (east).
 *  When it's knocked down it lies flat behind its stand until it pops back up. */
function drawPaperTarget(ctx: Ctx, p: Player) {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(-4, -15, 12, 34);
  ctx.fillStyle = '#5b4a35'; // stand legs
  ctx.fillRect(-7, -17, 14, 4);
  ctx.fillRect(-7, 13, 14, 4);
  if (p.alive) {
    ctx.fillStyle = '#e9e1ca'; // the paper board, seen from above
    ctx.fillRect(-4.5, -PLAYER.radius - 2, 9, PLAYER.radius * 2 + 4);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-4.5, -PLAYER.radius - 2, 9, PLAYER.radius * 2 + 4);
    ctx.fillStyle = '#2d2d2d'; // silhouette
    ctx.beginPath(); ctx.roundRect(-4.5, -9, 9, 18, 3); ctx.fill();
    ctx.fillStyle = '#d8402f'; // bullseye
    ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.fill();
    if (p.hitFlash > 0) {
      ctx.globalAlpha = Math.min(1, p.hitFlash * 6);
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(0, 0, PLAYER.radius + 4, 0, Math.PI * 2); ctx.fill();
    }
  } else {
    ctx.fillStyle = 'rgba(233,225,202,0.8)'; // fallen flat
    ctx.fillRect(-22, -PLAYER.radius, 18, PLAYER.radius * 2);
    ctx.fillStyle = 'rgba(45,45,45,0.8)';
    ctx.beginPath(); ctx.arc(-13, 0, 5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

/** Riot shield seen from above: a curved slab in front of the body, a little to the left of the gun hand.
 *  It covers SHIELD.arcDeg either side of the aim in the game rules; the drawing shows roughly the same. */
function drawShieldSlab(ctx: Ctx, push: number) {
  const R = PLAYER.radius + 4 + push, a0 = -1.15, a1 = 0.55;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = OUTLINE; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(-2, 0, R, a0, a1); ctx.stroke();
  ctx.strokeStyle = '#2f3a44'; ctx.lineWidth = 4.2;
  ctx.beginPath(); ctx.arc(-2, 0, R, a0, a1); ctx.stroke();
  ctx.strokeStyle = 'rgba(190,215,235,0.55)'; ctx.lineWidth = 1; // clear polycarbonate face catching the light
  ctx.beginPath(); ctx.arc(-2, 0, R + 1.4, a0 + 0.08, a1 - 0.08); ctx.stroke();
  ctx.strokeStyle = 'rgba(140,190,230,0.9)'; ctx.lineWidth = 2.2; // viewport
  ctx.beginPath(); ctx.arc(-2, 0, R, -0.42, -0.08); ctx.stroke();
  ctx.restore();
}

/** Where the hands go on each gun: [grip x, front hand x]. Player space, facing +x. */
const HANDS: Record<WeaponId, [number, number]> = {
  carbine: [9, 20], marksman: [9, 19], smg: [8, 18], pdw: [7, 16], rifle: [9, 21], lmg: [9, 22],
  shotgun: [9, 20.5], slug: [9, 21.5], doublebarrel: [9, 19], spas12: [9, 20.5], dmr: [9, 21], pistol: [15, 15], revolver: [16, 16], machinepistol: [15, 15],
  shield: [15, 15], crossbow: [10, 19], knives: [11, 11],
};

/** Guns seen from above, pointing along +x. They end where the game puts the muzzle. */
function drawGun(ctx: Ctx, id: WeaponId) {
  drawGunTop(ctx, id, PLAYER.radius + (WEAPONS[id].barrelLength ?? 16));
}

/** Optic and muzzle attachments on top of the gun (same space as drawGun: facing +x, centre line y = 2). */
function drawAttachments(ctx: Ctx, id: WeaponId, a: Attach | undefined, grip: number, front: number) {
  if (!a) return;
  const muzzle = PLAYER.radius + (WEAPONS[id].barrelLength ?? 16);
  const pistol = grip === front;
  ctx.fillStyle = '#16171a';
  ctx.strokeStyle = '#3a3c40';
  ctx.lineWidth = 0.6;
  if (a[1] === 'suppressor') {
    ctx.beginPath(); ctx.roundRect(muzzle - 1, 2 - 1.9, 9, 3.8, 1.2); ctx.fill(); ctx.stroke();
  } else if (a[1] === 'compensator') {
    ctx.beginPath(); ctx.roundRect(muzzle - 0.5, 2 - 1.5, 4.5, 3, 0.6); ctx.fill(); ctx.stroke();
  }
  if (a[0] === 'scope') {
    const x = (grip + front) / 2 - 5;
    ctx.beginPath(); ctx.roundRect(x, 2 - 1.8, 11, 3.6, 1.6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#5b8fb8'; ctx.fillRect(x + 10.2, 2 - 1.2, 0.8, 2.4); // the front lens
  } else if (a[0] === 'reddot') {
    const x = pistol ? grip + 1 : (grip + front) / 2 - 2;
    ctx.beginPath(); ctx.roundRect(x, 2 - 1.5, 4, 3, 0.8); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e0453a'; ctx.fillRect(x + 1.5, 2 - 0.5, 1, 1);
  }
}

/** A downed player. They topple over away from whatever hit them (p.fallAngle) in about a third
 *  of a second, the gun flies out of their hands, and a pool of blood spreads under them. */
const FALL_TIME = 0.35;
function drawBody(ctx: Ctx, p: Player, team: number, now: number) {
  const r = rng(p.id * 97 + 13);
  const since = Math.max(0, now - (p.diedAt ?? -9));
  const t = Math.min(1, since / FALL_TIME);
  const e = 1 - (1 - t) * (1 - t) * (1 - t); // fast at first, settling at the end
  const fall = p.fallAngle ?? p.aim + Math.PI;
  const twist = (r() - 0.5) * 0.7; // nobody lands perfectly straight
  const slide = 9 * e; // knocked back a little
  ctx.save();
  ctx.translate(p.x + Math.cos(fall) * slide, p.y + Math.sin(fall) * slide);
  // Blood spreads once they're down.
  const pool = Math.min(1, Math.max(0, (since - 0.2) / 1.2));
  if (pool > 0) {
    ctx.fillStyle = 'rgba(95,10,8,0.75)';
    ctx.beginPath();
    ctx.ellipse(Math.cos(fall) * 4, Math.sin(fall) * 4, (8 + r() * 4) * (0.4 + 0.6 * pool) + 9 * pool, (7 + r() * 4) * (0.4 + 0.6 * pool) + 6 * pool, fall, 0, Math.PI * 2);
    ctx.fill();
  }
  // Turn from where they were facing to lying along the fall line, head furthest from the shooter.
  let from = p.aim - fall;
  from = Math.atan2(Math.sin(from), Math.cos(from));
  ctx.rotate(fall + twist * e + from * (1 - e) * 0.3);
  const stretch = 0.75 + 0.25 * e; // upright shoulders flatten out into a body lying down
  roundRect(ctx, -10 * stretch, -12, 20 * stretch, 24, 8);
  ctx.fillStyle = KITS[team].sleeve;
  ctx.fill();
  roundRect(ctx, -7 * stretch, -8, 13 * stretch, 16, 3);
  ctx.fillStyle = KITS[team].vest;
  ctx.fill();
  // Arms flung out to the sides and back.
  arm(ctx, KITS[team], -2, 10, -4 - 9 * e, 12 + 11 * e, 1);
  arm(ctx, KITS[team], -2, -10, 2 - 8 * e, -12 - 12 * e, -1);
  ctx.fillStyle = KITS[team].hat;
  ctx.beginPath(); ctx.arc(10 * e, 2 * e, 6.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // The gun lands a little to one side of the body.
  ctx.save();
  const side = r() < 0.5 ? -1 : 1;
  const gx = Math.cos(fall + side * 1.2) * 22 * e, gy = Math.sin(fall + side * 1.2) * 22 * e;
  ctx.translate(p.x + gx, p.y + gy);
  ctx.rotate(p.aim + (r() - 0.5) * 2 * e + side * 1.5 * e);
  ctx.translate(-14, -2);
  drawGun(ctx, p.loadout?.[p.weaponIndex] ?? p.loadout?.[0] ?? 'carbine');
  ctx.restore();
  if (t < 1) return;
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = '12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('down', p.x, p.y - PLAYER.radius - 10);
}

// ---------------------------------------------------------------- shots

/** Bullet holes and blood that stay on the ground and walls for the rest of the round. */
const decals: { x: number; y: number; blood: boolean; rot: number }[] = [];
const seenShots = new Set<string>();
let decalRound = -1;

export function drawShotDecals(ctx: Ctx, tracers: Tracer[], round: number): void {
  if (round !== decalRound) { decalRound = round; decals.length = 0; seenShots.clear(); }
  for (const t of tracers) {
    if (t.local) continue; // wait for the server to say where it really landed
    const key = `${t.shooter}:${t.shot}:${t.pellet}`;
    if (seenShots.has(key)) continue;
    seenShots.add(key);
    decals.push({ x: t.x2, y: t.y2, blood: t.hitPlayer, rot: (t.x2 * 7 + t.y2 * 13) % 6.28 });
    if (decals.length > 300) decals.shift();
  }
  for (const d of decals) {
    if (d.blood) {
      ctx.fillStyle = 'rgba(110,12,10,0.55)';
      ctx.beginPath(); ctx.ellipse(d.x, d.y, 5, 3, d.rot, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(d.x + Math.cos(d.rot) * 7, d.y + Math.sin(d.rot) * 7, 1.6, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath(); ctx.arc(d.x, d.y, 3.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(10,10,10,0.85)';
      ctx.beginPath(); ctx.arc(d.x, d.y, 1.4, 0, Math.PI * 2); ctx.fill();
    }
  }
}

const PUFF_TIME = 0.9;
const FLIGHT_SPEED = { bolt: 2600, knife: 1100 }; // how fast bolts and knives are drawn flying (the hit itself is instant)

/** A crossbow bolt or throwing knife flying along the shot's path: no flash, no streak. */
function drawProjectile(ctx: Ctx, t: Tracer, age: number, ang: number) {
  const len = Math.hypot(t.x2 - t.x1, t.y2 - t.y1);
  const d = age * FLIGHT_SPEED[t.proj!];
  if (d > len + 2) return;
  const x = t.x1 + Math.cos(ang) * Math.min(d, len), y = t.y1 + Math.sin(ang) * Math.min(d, len);
  ctx.save();
  ctx.translate(x, y);
  if (t.proj === 'bolt') {
    ctx.rotate(ang);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1; // faint whoosh behind it
    ctx.beginPath(); ctx.moveTo(-Math.min(d, 40), 0); ctx.lineTo(-10, 0); ctx.stroke();
    ctx.fillStyle = OUTLINE; ctx.fillRect(-11, -1.1, 13, 2.2);
    ctx.fillStyle = '#9aa0a6'; ctx.fillRect(-10.5, -0.6, 12, 1.2);
    ctx.fillStyle = '#c94a3a'; ctx.fillRect(-11, -1.6, 3, 3.2); // fletching
  } else {
    ctx.rotate(ang + age * 40); // tumbling end over end
    ctx.fillStyle = OUTLINE; ctx.fillRect(-6, -1.4, 12, 2.8);
    ctx.fillStyle = '#2a2b2e'; ctx.fillRect(-5.5, -0.9, 4.5, 1.8);
    ctx.fillStyle = '#c9ccd0'; ctx.fillRect(-1, -0.9, 6.5, 1.8);
  }
  ctx.restore();
}

/** Throwing knives lying on the floor, waiting to be picked up. */
export function drawGroundKnives(ctx: Ctx, knives: GroundKnife[], now: number) {
  for (const k of knives) {
    ctx.save();
    ctx.translate(k.x, k.y);
    ctx.rotate(k.a);
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(-5, -0.5, 12, 3);
    ctx.fillStyle = OUTLINE; ctx.fillRect(-6, -1.6, 13, 3.2);
    ctx.fillStyle = '#2a2b2e'; ctx.fillRect(-5.5, -1.1, 5, 2.2);
    ctx.fillStyle = '#c9ccd0'; ctx.fillRect(-0.5, -1.1, 7, 2.2);
    // A slow glint so they're easy to spot.
    const g = 0.5 + 0.5 * Math.sin(now * 3 + k.id);
    ctx.fillStyle = `rgba(255,255,255,${0.25 + 0.5 * g})`; ctx.fillRect(1, -0.6, 4, 0.8);
    ctx.restore();
  }
}

/** Gunfire you can't see: a little puff of gun smoke where the shooter is, instead of the bullet's path.
 *  Drawn over the fog. One puff per trigger pull (shotgun pellets share one). */
export function drawGunSmokePuffs(ctx: Ctx, tracers: Tracer[], now: number): void {
  const seen = new Set<string>();
  for (const t of tracers) {
    const age = now - t.time;
    if (age < 0 || age > PUFF_TIME) continue;
    const key = `${t.shooter}:${t.shot}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const k = age / PUFF_TIME, fade = 1 - k;
    const ang = Math.atan2(t.y2 - t.y1, t.x2 - t.x1);
    // The smoke drifts a little forward, the way the gun was pointing, and spreads as it fades.
    const cx = t.x1 + Math.cos(ang) * (4 + k * 10), cy = t.y1 + Math.sin(ang) * (4 + k * 10);
    const seed = (t.shot * 7 + t.shooter * 13) % 6.28;
    for (let i = 0; i < 4; i++) {
      const a = seed + i * 1.7, d = 4 + k * 12;
      const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d, r = 9 + k * 16 + (i % 2) * 3;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(225,225,220,${0.75 * fade})`);
      g.addColorStop(1, 'rgba(200,200,195,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
  }
}

const TRACER_TIME = 0.08;
const IMPACT_TIME = 0.4;

/** Muzzle flash, a hot streak along the bullet's path, then dust or blood at the impact. */
export function drawShotEffects(ctx: Ctx, tracers: Tracer[], now: number): void {
  for (const t of tracers) {
    // A shot can arrive stamped a hair ahead of our clock; treat it as just fired
    // (a negative age made the impact circles' radius negative and froze the game).
    const age = Math.max(0, now - t.time);
    const lineA = 1 - age / TRACER_TIME;
    const ang = Math.atan2(t.y2 - t.y1, t.x2 - t.x1);
    if (t.proj) drawProjectile(ctx, t, age, ang);
    else if (lineA > 0) {
      const g = ctx.createLinearGradient(t.x1, t.y1, t.x2, t.y2);
      g.addColorStop(0, `rgba(255,240,190,${lineA * 0.9})`);
      g.addColorStop(1, `rgba(255,190,90,${lineA * 0.35})`);
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(t.x1, t.y1); ctx.lineTo(t.x2, t.y2); ctx.stroke();
      // Muzzle flash: a short star pointing forward.
      ctx.save();
      ctx.translate(t.x1, t.y1);
      ctx.rotate(ang);
      ctx.globalAlpha = lineA;
      const fg = ctx.createRadialGradient(4, 0, 0, 4, 0, 14);
      fg.addColorStop(0, 'rgba(255,250,220,1)');
      fg.addColorStop(0.4, 'rgba(255,190,80,0.8)');
      fg.addColorStop(1, 'rgba(255,120,30,0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.moveTo(-2, 0); ctx.lineTo(4, -6); ctx.lineTo(7, -1.5); ctx.lineTo(18, 0); ctx.lineTo(7, 1.5); ctx.lineTo(4, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    // Bolts and knives land when the drawn one gets there, not the instant they leave.
    const hitAge = t.proj ? age - Math.hypot(t.x2 - t.x1, t.y2 - t.y1) / FLIGHT_SPEED[t.proj] : age;
    if (hitAge < 0) continue;
    const impA = 1 - hitAge / IMPACT_TIME;
    if (impA > 0) {
      const grow = 1 - impA;
      if (t.shield) {
        // Stopped on a riot shield: a bright spray of sparks bouncing back.
        const back = ang + Math.PI;
        ctx.strokeStyle = `rgba(255,235,170,${impA})`;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        for (const s of [-1, -0.45, 0.1, 0.6, 1.1]) {
          const a = back + s, d0 = 2 + grow * 10, d1 = 6 + grow * 22;
          ctx.moveTo(t.x2 + Math.cos(a) * d0, t.y2 + Math.sin(a) * d0);
          ctx.lineTo(t.x2 + Math.cos(a) * d1, t.y2 + Math.sin(a) * d1);
        }
        ctx.stroke();
      } else if (t.hitPlayer) {
        ctx.fillStyle = `rgba(170,20,15,${impA * 0.8})`;
        for (let i = 0; i < 5; i++) {
          const a = ang + (i - 2) * 0.35, d = 4 + grow * (8 + i * 2);
          ctx.beginPath(); ctx.arc(t.x2 + Math.cos(a) * d, t.y2 + Math.sin(a) * d, 2.2 * impA + 0.8, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        // Dust kicks back toward the shooter; a few sparks fly.
        const back = ang + Math.PI;
        ctx.fillStyle = `rgba(200,190,170,${impA * 0.45})`;
        ctx.beginPath(); ctx.arc(t.x2 + Math.cos(back) * grow * 8, t.y2 + Math.sin(back) * grow * 8, 3 + grow * 7, 0, Math.PI * 2); ctx.fill();
        if (age < 0.12) {
          ctx.strokeStyle = `rgba(255,220,140,${1 - age / 0.12})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (const s of [-0.7, 0, 0.6]) {
            const a = back + s;
            ctx.moveTo(t.x2, t.y2);
            ctx.lineTo(t.x2 + Math.cos(a) * (5 + age * 120), t.y2 + Math.sin(a) * (5 + age * 120));
          }
          ctx.stroke();
        }
      }
    }
  }
}

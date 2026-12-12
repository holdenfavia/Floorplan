import type { Door, Player, Tracer } from '../sim/game';
import type { Block, MapDef } from '../sim/map';
import { PLAYER } from '../sim/tuning';
import { WEAPONS, type WeaponId } from '../sim/weapons';

/** All of the game's art, drawn with code (no image files). The look is "grounded tactical":
 *  a concrete yard, a wooden-floored building, concrete walls with soft shadows, wooden crates,
 *  stone-topped counters, and top-down operators in helmets and plate carriers.
 *
 *  The map never changes during a match, so it is painted once into an offscreen canvas
 *  (bakeMap) and then copied to the screen every frame, which keeps drawing cheap. */

const TEAM_ACCENT = ['#4d8cff', '#ff8c33']; // bright team colours: armbands, rings, names
const TEAM_VEST = ['#34465f', '#6b5438']; // plate carrier: navy for Blue, coyote brown for Orange
const TEAM_HELMET = ['#2c3a4c', '#5a4a33'];
const SLEEVE = '#3a3d38';
const GLOVE = '#1d1e1c';
const GUN = '#18191b';
const GUN_LIGHT = '#34363a';
const LIGHT = { x: 5, y: 7 }; // shadow offset: light comes from the top left
const BAKE_SCALE = 2; // map texture pixels per world unit (sharp on high-DPI screens)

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

let baked: { map: MapDef; canvas: HTMLCanvasElement } | null = null;

/** Draws the floors, walls, crates and counters (everything except doors). */
export function drawMapArt(ctx: Ctx, map: MapDef): void {
  if (!baked || baked.map !== map) baked = { map, canvas: bakeMap(map) };
  ctx.drawImage(baked.canvas, 0, 0, map.width, map.height);
}

function bakeMap(map: MapDef): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(map.width * BAKE_SCALE, map.height * BAKE_SCALE);
  ctx.scale(BAKE_SCALE, BAKE_SCALE);

  drawYard(ctx, map);
  for (const r of map.indoor) drawWoodFloor(ctx, r.x, r.y, r.w, r.h, 11);
  // Generated houses: kitchens and bathrooms get tiles, other rooms their own boards.
  map.rooms?.forEach((r, i) => {
    if (r.type === 'kitchen' || r.type === 'bathroom') drawTileFloor(ctx, r.x, r.y, r.w, r.h, r.type === 'bathroom' ? 22 : 34, 40 + i);
    else drawWoodFloor(ctx, r.x, r.y, r.w, r.h, 20 + i);
  });

  // Shadows first, so every block sits on top of every shadow.
  for (const b of map.blocks) if (b.kind !== 'window') drawBlockShadow(ctx, b);
  map.blocks.forEach((b, i) => {
    if (b.kind === 'window') drawWindow(ctx, b);
    else if (b.kind === 'crate') drawCrate(ctx, b, i);
    else if (b.kind === 'low') drawCounter(ctx, b, i);
    else drawWall(ctx, b, i);
  });
  return canvas;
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

/** Closed: a wooden door filling the gap. Open: the door swung 90 degrees on its hinge,
 *  with a faint swing arc, like on an architect's floor plan. An open door never blocks anything. */
export function drawDoorArt(ctx: Ctx, d: Door): void {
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
  if (d.open) {
    // Swing arc.
    ctx.strokeStyle = 'rgba(230,220,200,0.22)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.arc(0, 0, len - 2, 0, -Math.PI / 2, true); ctx.stroke();
    ctx.setLineDash([]);
    ctx.rotate(-Math.PI / 2);
    ctx.globalAlpha = 0.85;
  }
  // The door panel.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(3, -panel / 2 + 3, len - 4, panel);
  ctx.fillStyle = '#7c5431';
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

/** A top-down operator: helmet, shoulders in a plate carrier, arms holding the gun.
 *  `weapon` is the gun in their hands. */
export function drawPlayerArt(ctx: Ctx, p: Player, weapon: WeaponId): void {
  const r = PLAYER.radius;
  const team = p.team % TEAM_ACCENT.length;
  if (!p.alive) { drawBody(ctx, p, team); return; }
  const a = p.aim + p.recoil;

  // Team ring on the ground and a soft shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(p.x + 3, p.y + 4, r + 2, r + 2, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = TEAM_ACCENT[team];
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(p.x, p.y, r + 3, 0, Math.PI * 2); ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(a);
  drawGun(ctx, weapon);
  // Arms: right hand on the grip, left hand forward on the handguard (both on the grip for pistols).
  const [grip, front] = HANDS[weapon] ?? HANDS.carbine;
  limb(ctx, -1, 11, grip, 2.5);
  limb(ctx, -1, -11, front, grip === front ? 0.5 : -1);
  // Torso: shoulders and plate carrier.
  roundRect(ctx, -8, -r + 1, 15, (r - 1) * 2, 7);
  ctx.fillStyle = SLEEVE;
  ctx.fill();
  roundRect(ctx, -6.5, -9, 12, 18, 3);
  ctx.fillStyle = TEAM_VEST[team];
  ctx.fill();
  // Pouches on the carrier.
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(1.5, -7, 3, 4); ctx.fillRect(1.5, -2, 3, 4); ctx.fillRect(1.5, 3, 3, 4);
  // Team armbands on both shoulders.
  ctx.fillStyle = TEAM_ACCENT[team];
  ctx.fillRect(-3, -r + 1, 5, 3);
  ctx.fillRect(-3, r - 4, 5, 3);
  // Helmet with a highlight and a team stripe.
  ctx.fillStyle = TEAM_HELMET[team];
  ctx.beginPath(); ctx.arc(-0.5, 0, 7.2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.arc(-2, -2, 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = TEAM_ACCENT[team];
  ctx.fillRect(-6, -1, 5, 2);
  // Night-vision mount at the front of the helmet.
  ctx.fillStyle = '#111';
  ctx.fillRect(5, -1.5, 2.5, 3);
  if (p.hitFlash > 0) {
    ctx.globalAlpha = Math.min(1, p.hitFlash * 6) * 0.7;
    ctx.fillStyle = '#ffe9e6';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/** One arm from the shoulder to a hand at (hx, hy). Draws in player space (facing +x). */
function limb(ctx: Ctx, sx: number, sy: number, hx: number, hy: number) {
  ctx.lineCap = 'round';
  ctx.strokeStyle = SLEEVE;
  ctx.lineWidth = 5.5;
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(hx, hy); ctx.stroke();
  ctx.lineCap = 'butt';
  ctx.fillStyle = GLOVE;
  ctx.beginPath(); ctx.arc(hx, hy, 2.8, 0, Math.PI * 2); ctx.fill();
}

/** Where the hands go on each gun: [grip x, front hand x]. Player space, facing +x. */
const HANDS: Record<WeaponId, [number, number]> = {
  carbine: [9, 17], marksman: [9, 19], smg: [8, 14], pdw: [8, 15], rifle: [9, 18], lmg: [9, 20],
  shotgun: [9, 19], slug: [9, 19], doublebarrel: [9, 17], spas12: [9, 19], dmr: [9, 19], pistol: [15, 15], revolver: [16, 16], machinepistol: [15, 15],
};

/** Guns seen from above, pointing along +x. They end where the game puts the muzzle. */
function drawGun(ctx: Ctx, id: WeaponId) {
  const muzzle = PLAYER.radius + (WEAPONS[id].barrelLength ?? 16);
  const ridges = (from: number, to: number) => {
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    for (let x = from; x < to; x += 2.5) ctx.fillRect(x, 0.5, 1, 3);
  };
  switch (id) {
    case 'marksman':
      // Long barrel, fixed stock, big scope.
      ctx.fillStyle = GUN;
      ctx.fillRect(-2, 0, muzzle - 6, 4);
      ctx.fillRect(muzzle - 8, 1, 8, 2);
      ctx.fillStyle = GUN_LIGHT;
      ctx.fillRect(6, -0.5, 13, 5);
      ctx.fillStyle = '#0c0c0d';
      ctx.fillRect(8, 0.2, 9, 3.6);
      ctx.fillStyle = 'rgba(120,170,255,0.6)';
      ctx.fillRect(18, 1, 1.2, 2);
      break;
    case 'dmr':
      // Long rifle with a smaller scope and a magazine sticking out.
      ctx.fillStyle = GUN;
      ctx.fillRect(-2, -0.5, muzzle - 5, 5);
      ctx.fillRect(muzzle - 7, 0.8, 7, 2.4);
      ctx.fillStyle = '#2a2b2e';
      ctx.fillRect(9, 4.5, 4, 3);
      ctx.fillStyle = GUN_LIGHT;
      ctx.fillRect(7, 0, 9, 4);
      ctx.fillStyle = 'rgba(120,170,255,0.5)';
      ctx.fillRect(15.5, 1, 1, 2);
      break;
    case 'smg':
      // Short and boxy, with a long straight magazine.
      ctx.fillStyle = GUN;
      ctx.fillRect(0, -1, muzzle - 3, 6);
      ctx.fillRect(muzzle - 4, 0.5, 4, 3);
      ctx.fillStyle = '#2a2b2e';
      ctx.fillRect(10, 5, 3, 6);
      ridges(3, muzzle - 6);
      break;
    case 'pdw':
      // Compact bullpup with a top rail and a red-dot sight.
      ctx.fillStyle = GUN;
      roundRect(ctx, -1, -1.5, muzzle - 2, 7, 2.5);
      ctx.fill();
      ctx.fillRect(muzzle - 4, 0.6, 4, 2.8);
      ctx.fillStyle = GUN_LIGHT;
      ctx.fillRect(9, 0.3, 5, 3.4);
      ctx.fillStyle = 'rgba(255,80,60,0.8)';
      ctx.fillRect(13, 1.5, 1, 1);
      break;
    case 'rifle':
      // Standard rifle: rail, curved magazine.
      ctx.fillStyle = GUN;
      ctx.fillRect(-1, -0.5, muzzle - 6, 5);
      ctx.fillRect(muzzle - 7, 0.7, 7, 2.6);
      ctx.fillStyle = '#2a2b2e';
      ctx.beginPath(); ctx.moveTo(10, 4.5); ctx.lineTo(14, 4.5); ctx.lineTo(16, 10); ctx.lineTo(12.5, 10.5); ctx.closePath(); ctx.fill();
      ridges(4, muzzle - 9);
      break;
    case 'lmg':
      // Heavy: thick body, box magazine on the side, folded bipod near the muzzle.
      ctx.fillStyle = GUN;
      ctx.fillRect(-2, -1.5, muzzle - 8, 7);
      ctx.fillRect(muzzle - 10, 0.5, 10, 3);
      ctx.fillStyle = '#3b3d2f';
      ctx.fillRect(7, -7, 8, 6);
      ctx.fillStyle = GUN_LIGHT;
      ctx.fillRect(muzzle - 9, -1.2, 1.2, 6.4);
      ctx.fillRect(muzzle - 6, -1.2, 1.2, 6.4);
      ridges(3, 7);
      break;
    case 'shotgun':
      // Long tube with a wooden pump.
      ctx.fillStyle = GUN;
      ctx.fillRect(-2, 0, muzzle - 2, 4);
      ctx.fillRect(muzzle - 4, -0.4, 4, 4.8);
      ctx.fillStyle = '#6b4a2b';
      ctx.fillRect(16, -0.5, 7, 5);
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      for (let x = 17; x < 23; x += 2) ctx.fillRect(x, -0.5, 0.8, 5);
      break;
    case 'slug':
      // Pump gun with a rifled barrel and a small scope, green furniture.
      ctx.fillStyle = GUN;
      ctx.fillRect(-2, 0, muzzle - 2, 4);
      ctx.fillStyle = '#4a5238';
      ctx.fillRect(16, -0.5, 7, 5);
      ctx.fillStyle = GUN_LIGHT;
      ctx.fillRect(6, 0.2, 7, 3.6);
      ctx.fillStyle = 'rgba(120,170,255,0.5)';
      ctx.fillRect(12.5, 1.2, 1, 1.6);
      break;
    case 'doublebarrel':
      // Two barrels side by side on a wooden stock.
      ctx.fillStyle = '#6b4a2b';
      ctx.fillRect(-2, -0.5, 14, 6);
      ctx.fillStyle = GUN;
      ctx.fillRect(11, -1, muzzle - 11, 2.8);
      ctx.fillRect(11, 2.2, muzzle - 11, 2.8);
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      ctx.fillRect(11, 1.6, muzzle - 11, 0.8);
      break;
    case 'spas12':
      // Chunky black shotgun: folding stock on top, ribbed pump, tube under the barrel.
      ctx.fillStyle = GUN;
      ctx.fillRect(1, -1, muzzle - 1, 6);
      ctx.fillStyle = GUN_LIGHT;
      ctx.fillRect(-4, -2.5, 8, 1.4);
      ctx.fillRect(15, -1.5, 8, 7);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      for (let x = 16; x < 23; x += 1.6) ctx.fillRect(x, -1.5, 0.6, 7);
      break;
    case 'pistol':
    case 'machinepistol':
      // A handgun held out in front with both hands.
      ctx.fillStyle = GUN;
      ctx.fillRect(12, 0, muzzle - 12, 3.6);
      if (id === 'machinepistol') {
        ctx.fillStyle = '#2a2b2e';
        ctx.fillRect(15, 3.6, 2.5, 6);
      }
      break;
    case 'revolver':
      ctx.fillStyle = GUN;
      ctx.fillRect(13, 0.4, muzzle - 13, 3);
      ctx.fillStyle = GUN_LIGHT;
      ctx.beginPath(); ctx.arc(16.5, 1.9, 2.6, 0, Math.PI * 2); ctx.fill();
      break;
    default:
      // Carbine: short barrel, rail on top, stubby suppressor.
      ctx.fillStyle = GUN;
      ctx.fillRect(-1, -0.5, muzzle - 8, 5);
      ctx.fillStyle = GUN_LIGHT;
      ctx.fillRect(muzzle - 10, 0, 10, 4);
      ridges(4, muzzle - 12);
  }
}

/** A downed player: slumped body and a pool of blood that grows for a moment. */
function drawBody(ctx: Ctx, p: Player, team: number) {
  const r = rng(p.id * 97 + 13);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.fillStyle = 'rgba(95,10,8,0.75)';
  ctx.beginPath();
  ctx.ellipse(r() * 6 - 3, r() * 6 - 3, 17 + r() * 4, 13 + r() * 4, r() * Math.PI, 0, Math.PI * 2);
  ctx.fill();
  ctx.rotate(p.aim + 2.6);
  roundRect(ctx, -10, -12, 20, 24, 8);
  ctx.fillStyle = SLEEVE;
  ctx.fill();
  roundRect(ctx, -7, -8, 13, 16, 3);
  ctx.fillStyle = TEAM_VEST[team];
  ctx.fill();
  ctx.fillStyle = TEAM_HELMET[team];
  ctx.beginPath(); ctx.arc(10, 2, 6.5, 0, Math.PI * 2); ctx.fill();
  limb(ctx, -2, 11, -14, 18);
  ctx.translate(-6, -22);
  ctx.rotate(0.5);
  drawGun(ctx, p.loadout?.[0] ?? 'carbine');
  ctx.restore();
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
    const key = `${t.time}:${t.x2.toFixed(1)}:${t.y2.toFixed(1)}`;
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

const TRACER_TIME = 0.08;
const IMPACT_TIME = 0.4;

/** Muzzle flash, a hot streak along the bullet's path, then dust or blood at the impact. */
export function drawShotEffects(ctx: Ctx, tracers: Tracer[], now: number): void {
  for (const t of tracers) {
    const age = now - t.time;
    const lineA = 1 - age / TRACER_TIME;
    const ang = Math.atan2(t.y2 - t.y1, t.x2 - t.x1);
    if (lineA > 0) {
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
    const impA = 1 - age / IMPACT_TIME;
    if (impA > 0) {
      const grow = 1 - impA;
      if (t.hitPlayer) {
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

import type { Block, MapDef, Room } from '../sim/map';
import { inPaintArea, paintArea } from './paintarea';
import { NEW_ENVS, drawNewFloor, drawNewGround, drawNewProp, newFloorStyle, type NewFloor } from './mapart2';

/**
 * Art for the bank, office, warehouse and apartment maps: their floors (marble, carpet, vault plate,
 * catwalk grating, stairs), the ground outside (street, office ledge) and their props (cubicles,
 * shelving, forklifts, teller counters...). Everything is drawn once into the baked map (see art.ts).
 */

type Ctx = CanvasRenderingContext2D;

function rng(seed: number) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tiny specks of light and dark, for texture. */
export function speckle(ctx: Ctx, x: number, y: number, w: number, h: number, density: number, seed: number, light = 'rgba(255,255,255,0.06)', dark = 'rgba(0,0,0,0.08)') {
  // Scattered in blocks of SPECKLE_CELL units, each with its own seed, so painting one tile of a big
  // map only works through the blocks on that tile instead of the specks for the whole map.
  const C = SPECKLE_CELL;
  const a = paintArea;
  const cx0 = a ? Math.max(0, Math.floor((a.x1 - 4 - x) / C)) : 0, cx1 = a ? Math.min(Math.ceil(w / C), Math.ceil((a.x2 + 4 - x) / C)) : Math.ceil(w / C);
  const cy0 = a ? Math.max(0, Math.floor((a.y1 - 4 - y) / C)) : 0, cy1 = a ? Math.min(Math.ceil(h / C), Math.ceil((a.y2 + 4 - y) / C)) : Math.ceil(h / C);
  for (let cy = cy0; cy < cy1; cy++) {
    for (let cx = cx0; cx < cx1; cx++) {
      const bx = x + cx * C, by = y + cy * C, bw = Math.min(C, x + w - bx), bh = Math.min(C, y + h - by);
      const r = rng(seed * 7919 + cy * 1013 + cx * 31 + 1);
      const n = Math.floor((bw * bh) / density + r()); // the fraction left over rounds up some of the time
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = r() < 0.5 ? light : dark;
        ctx.fillRect(bx + r() * bw, by + r() * bh, 1 + r() * 1.5, 1 + r() * 1.5);
      }
    }
  }
}
const SPECKLE_CELL = 256;

export function skirting(ctx: Ctx, x: number, y: number, w: number, h: number, a = 0.3) {
  ctx.strokeStyle = `rgba(0,0,0,${a})`;
  ctx.lineWidth = 6;
  ctx.strokeRect(x + 3, y + 3, w - 6, h - 6);
}

// ---------------------------------------------------------------- floors

export type FloorStyle =
  | { kind: 'marble'; tone: number }
  | { kind: 'carpet'; color: [number, number, number] }
  | { kind: 'plate' }
  | { kind: 'grate' }
  | { kind: 'steps' }
  | { kind: 'earth'; tone: number }
  | { kind: 'plaster' }
  | { kind: 'rug' }
  | NewFloor; // embassy, ship, subway, prison, mansion, safe house (mapart2.ts)

/** Which new floor a room gets, or null to use the house floors (wood, tiles, concrete). */
export function floorStyle(map: MapDef, r: Room): FloorStyle | null {
  const env = r.env ?? map.env ?? 'house'; // a battle royale town: each room keeps its own building's floors
  if (env === 'house') return null;
  if (NEW_ENVS.has(env)) return newFloorStyle(r.env ? { ...map, env } : map, r);
  if (env === 'compound') {
    if (r.type === 'courtyard') return { kind: 'earth', tone: 1 };
    if (r.type === 'storeroom') return { kind: 'earth', tone: 0.82 };
    if (r.type === 'rug') return { kind: 'rug' };
    if (r.type === 'living' || r.type === 'bedroom') return { kind: 'plaster' };
    return null;
  }
  if (r.type === 'catwalk') return { kind: 'grate' };
  if (r.type === 'stairwell') return { kind: 'steps' };
  if (r.type === 'vault') return { kind: 'plate' };
  if (r.type === 'lobby') return env === 'apartment' ? null : { kind: 'marble', tone: env === 'bank' ? 1 : 0.9 };
  if (env === 'bank') {
    if (r.type === 'hallway') return { kind: 'marble', tone: 0.82 };
    if (r.type === 'office') return { kind: 'carpet', color: [66, 78, 98] };
  }
  if (env === 'office') {
    if (r.type === 'hallway') return { kind: 'carpet', color: [84, 86, 92] };
    if (r.type === 'cubicles') return { kind: 'carpet', color: [70, 82, 94] };
    if (r.type === 'office') return { kind: 'carpet', color: [92, 80, 70] };
    if (r.type === 'meeting') return { kind: 'carpet', color: [58, 70, 90] };
  }
  if (env === 'warehouse' && r.type === 'office') return { kind: 'carpet', color: [80, 82, 86] };
  if (env === 'apartment' && r.type === 'hallway') return { kind: 'carpet', color: [104, 52, 48] };
  return null;
}

export function drawFloorStyle(ctx: Ctx, s: FloorStyle, x: number, y: number, w: number, h: number, seed: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  switch (s.kind) {
    case 'marble': marble(ctx, x, y, w, h, s.tone, seed); break;
    case 'carpet': carpet(ctx, x, y, w, h, s.color, seed); break;
    case 'plate': plate(ctx, x, y, w, h); break;
    case 'grate': grate(ctx, x, y, w, h); break;
    case 'steps': steps(ctx, x, y, w, h, seed); break;
    case 'earth': earth(ctx, x, y, w, h, s.tone, seed); break;
    case 'plaster': plaster(ctx, x, y, w, h, seed); break;
    case 'rug': rug(ctx, x, y, w, h, seed); break;
    default: drawNewFloor(ctx, s, x, y, w, h, seed);
  }
  ctx.restore();
}

/** Polished stone tiles, alternating light and grey, with faint veins. */
function marble(ctx: Ctx, x: number, y: number, w: number, h: number, tone: number, seed: number) {
  const r = rng(seed);
  const T = 60;
  for (let ty = y, j = 0; ty < y + h; ty += T, j++) {
    for (let tx = x, i = 0; tx < x + w; tx += T, i++) {
      const light = (i + j) % 2 === 0;
      const v = (light ? 214 : 168) * tone * (0.96 + r() * 0.06);
      ctx.fillStyle = `rgb(${Math.round(v)},${Math.round(v * 0.98)},${Math.round(v * 0.94)})`;
      ctx.fillRect(tx, ty, T, T);
    }
  }
  ctx.strokeStyle = 'rgba(90,85,80,0.25)';
  ctx.lineWidth = 0.8;
  for (let i = 0; i < (w * h) / 9000; i++) {
    const sx = x + r() * w, sy = y + r() * h;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.bezierCurveTo(sx + (r() - 0.5) * 60, sy + (r() - 0.5) * 60, sx + (r() - 0.5) * 80, sy + (r() - 0.5) * 80, sx + (r() - 0.5) * 100, sy + (r() - 0.5) * 100);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(60,55,50,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let tx = x + T; tx < x + w; tx += T) { ctx.moveTo(tx, y); ctx.lineTo(tx, y + h); }
  for (let ty = y + T; ty < y + h; ty += T) { ctx.moveTo(x, ty); ctx.lineTo(x + w, ty); }
  ctx.stroke();
  // A polished sheen.
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, 'rgba(255,255,255,0.06)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.06)');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  skirting(ctx, x, y, w, h, 0.28);
}

/** Office carpet tiles, each laid at a quarter turn to its neighbours. */
function carpet(ctx: Ctx, x: number, y: number, w: number, h: number, [cr, cg, cb]: [number, number, number], seed: number) {
  const r = rng(seed);
  const T = 50;
  for (let ty = y, j = 0; ty < y + h; ty += T, j++) {
    for (let tx = x, i = 0; tx < x + w; tx += T, i++) {
      const k = ((i + j) % 2 ? 1.04 : 0.97) * (0.98 + r() * 0.04);
      ctx.fillStyle = `rgb(${Math.round(cr * k)},${Math.round(cg * k)},${Math.round(cb * k)})`;
      ctx.fillRect(tx, ty, T, T);
      // Pile direction: faint lines.
      ctx.strokeStyle = 'rgba(0,0,0,0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let t = 5; t < T; t += 5) {
        if ((i + j) % 2) { ctx.moveTo(tx + t, ty); ctx.lineTo(tx + t, ty + T); } else { ctx.moveTo(tx, ty + t); ctx.lineTo(tx + T, ty + t); }
      }
      ctx.stroke();
    }
  }
  speckle(ctx, x, y, w, h, 90, seed + 1);
  // Worn paths and the odd stain.
  for (let i = 0; i < (w * h) / 60000; i++) {
    ctx.fillStyle = 'rgba(0,0,0,0.07)';
    ctx.beginPath(); ctx.arc(x + r() * w, y + r() * h, 20 + r() * 50, 0, Math.PI * 2); ctx.fill();
  }
  skirting(ctx, x, y, w, h, 0.3);
}

/** Vault floor: steel tread plate. */
function plate(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = '#6a6e72';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(210,215,220,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let ty = y + 6, j = 0; ty < y + h; ty += 12, j++) {
    for (let tx = x + 6 + (j % 2) * 6; tx < x + w; tx += 12) {
      const d = (j % 2 ? 1 : -1) * 3;
      ctx.moveTo(tx - 3, ty - d); ctx.lineTo(tx + 3, ty + d);
    }
  }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let tx = x + 160; tx < x + w; tx += 160) { ctx.moveTo(tx, y); ctx.lineTo(tx, y + h); }
  for (let ty = y + 120; ty < y + h; ty += 120) { ctx.moveTo(x, ty); ctx.lineTo(x + w, ty); }
  ctx.stroke();
  // Hazard stripe just inside the door line, all round.
  ctx.strokeStyle = 'rgba(214,176,48,0.5)';
  ctx.lineWidth = 5;
  ctx.setLineDash([14, 10]);
  ctx.strokeRect(x + 12, y + 12, w - 24, h - 24);
  ctx.setLineDash([]);
  skirting(ctx, x, y, w, h, 0.4);
}

/** Catwalk: open steel grating you can see the floor through. */
function grate(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = 'rgba(20,22,24,0.85)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#8a9096';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let tx = x + 4; tx < x + w; tx += 7) { ctx.moveTo(tx, y); ctx.lineTo(tx, y + h); }
  ctx.stroke();
  ctx.strokeStyle = '#6c7278';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let ty = y + 10; ty < y + h; ty += 20) { ctx.moveTo(x, ty); ctx.lineTo(x + w, ty); }
  ctx.stroke();
  ctx.strokeStyle = '#c9a43a';
  ctx.lineWidth = 3;
  ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
}

/** Stairs: treads across the short way, getting darker as they go down. */
function steps(ctx: Ctx, x: number, y: number, w: number, h: number, seed: number) {
  const small = w * h < 40000;
  if (!small) {
    // A stairwell room: a concrete landing with a flight of stairs up the middle.
    ctx.fillStyle = '#77797a';
    ctx.fillRect(x, y, w, h);
    speckle(ctx, x, y, w, h, 120, seed);
    skirting(ctx, x, y, w, h, 0.3);
    const fw = Math.min(110, w * 0.45), fh = h * 0.6;
    steps(ctx, x + (w - fw) / 2, y + (h - fh) / 2, fw, fh, seed + 1);
    ctx.fillStyle = '#4a4c4e';
    if (w < h) ctx.fillRect(x + w / 2 - 2, y + (h - fh) / 2, 4, fh); else ctx.fillRect(x + (w - fw) / 2, y + h / 2 - 2, fw, 4);
    return;
  }
  const along = h >= w; // treads run across the long side
  const n = Math.max(4, Math.round((along ? h : w) / 14));
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const v = Math.round(150 - t * 60);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    if (along) ctx.fillRect(x, y + (h * i) / n, w, h / n);
    else ctx.fillRect(x + (w * i) / n, y, w / n, h);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    if (along) ctx.fillRect(x, y + (h * (i + 1)) / n - 2, w, 2);
    else ctx.fillRect(x + (w * (i + 1)) / n - 2, y, 2, h);
  }
  ctx.fillStyle = '#c9a43a';
  if (along) ctx.fillRect(x, y, w, 3); else ctx.fillRect(x, y, 3, h);
}

/** Packed earth: the compound's courtyard and storeroom. */
function earth(ctx: Ctx, x: number, y: number, w: number, h: number, tone: number, seed: number) {
  const c = (v: number) => Math.round(v * tone);
  ctx.fillStyle = `rgb(${c(214)},${c(192)},${c(150)})`;
  ctx.fillRect(x, y, w, h);
  blobs(ctx, x, y, w, h, (w * h) / 40000, 'rgba(140,105,60,0.06)', 100, seed);
  speckle(ctx, x, y, w, h, 30, seed + 1, 'rgba(255,250,235,0.28)', 'rgba(110,80,45,0.18)');
  skirting(ctx, x, y, w, h, tone < 1 ? 0.3 : 0.15);
}

/** Smooth lime plaster floor. */
function plaster(ctx: Ctx, x: number, y: number, w: number, h: number, seed: number) {
  ctx.fillStyle = '#e0d4ba';
  ctx.fillRect(x, y, w, h);
  blobs(ctx, x, y, w, h, (w * h) / 25000, 'rgba(150,120,80,0.10)', 60, seed);
  speckle(ctx, x, y, w, h, 45, seed + 1, 'rgba(255,255,255,0.2)', 'rgba(120,95,60,0.1)');
  skirting(ctx, x, y, w, h, 0.3);
}

const RUGS: [string, string, string][] = [['#8a2a22', '#2a3a5a', '#d9b44a'], ['#2a4a6a', '#8a2a22', '#e0c070'], ['#7a3a1a', '#2a2a2a', '#d9b44a'], ['#5a2a4a', '#d9c49a', '#c9a43a']];

/** A woven rug: border, inner field, a diamond medallion and a fringe of little marks. */
function rug(ctx: Ctx, x: number, y: number, w: number, h: number, seed: number) {
  const [base, border, motif] = RUGS[seed % RUGS.length];
  ctx.fillStyle = border; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = base; ctx.fillRect(x + 8, y + 8, w - 16, h - 16);
  ctx.strokeStyle = motif; ctx.lineWidth = 2; ctx.strokeRect(x + 12, y + 12, w - 24, h - 24);
  const cx = x + w / 2, cy = y + h / 2;
  const diamond = (sx: number, sy: number, col: string) => {
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(cx, cy - sy); ctx.lineTo(cx + sx, cy); ctx.lineTo(cx, cy + sy); ctx.lineTo(cx - sx, cy); ctx.closePath(); ctx.fill();
  };
  diamond(w * 0.18, h * 0.28, motif);
  diamond(w * 0.1, h * 0.16, base);
  ctx.fillStyle = border;
  for (let t = x + 20; t < x + w - 16; t += 16) { ctx.fillRect(t, y + 3, 5, 3); ctx.fillRect(t, y + h - 6, 5, 3); }
  speckle(ctx, x, y, w, h, 25, seed, 'rgba(255,255,255,0.08)', 'rgba(0,0,0,0.1)');
}

export function blobs(ctx: Ctx, x: number, y: number, w: number, h: number, n: number, color: string, maxR: number, seed: number) {
  const r = rng(seed);
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const bx = x + r() * w, by = y + r() * h, br = maxR * (0.3 + r() * 0.7);
    if (!inPaintArea(bx, by, br)) continue;
    ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
  }
}

/** Mud brick seen from above: courses of bricks, dusty speckle, a bevel. */
function mudBrick(ctx: Ctx, b: Block, seed: number, color: string, cell: number) {
  ctx.fillStyle = color;
  ctx.fillRect(b.x, b.y, b.w, b.h);
  ctx.save();
  ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip();
  ctx.strokeStyle = 'rgba(80,55,30,0.35)'; ctx.lineWidth = 1;
  ctx.beginPath();
  const half = cell / 2;
  if (b.w >= b.h) {
    for (let yy = b.y + half, k = 0; yy < b.y + b.h + half; yy += half, k++) {
      ctx.moveTo(b.x, yy); ctx.lineTo(b.x + b.w, yy);
      for (let xx = b.x + (k % 2) * half; xx < b.x + b.w; xx += cell) { ctx.moveTo(xx, yy - half); ctx.lineTo(xx, yy); }
    }
  } else {
    for (let xx = b.x + half, k = 0; xx < b.x + b.w + half; xx += half, k++) {
      ctx.moveTo(xx, b.y); ctx.lineTo(xx, b.y + b.h);
      for (let yy = b.y + (k % 2) * half; yy < b.y + b.h; yy += cell) { ctx.moveTo(xx - half, yy); ctx.lineTo(xx, yy); }
    }
  }
  ctx.stroke();
  speckle(ctx, b.x, b.y, b.w, b.h, 18, seed, 'rgba(255,235,200,0.25)', 'rgba(60,40,20,0.22)');
  ctx.restore();
  ctx.fillStyle = 'rgba(255,240,215,0.35)'; ctx.fillRect(b.x, b.y, b.w, 2); ctx.fillRect(b.x, b.y, 2, b.h);
  ctx.fillStyle = 'rgba(40,25,10,0.45)'; ctx.fillRect(b.x, b.y + b.h - 2, b.w, 2); ctx.fillRect(b.x + b.w - 2, b.y, 2, b.h);
}

/** A date palm from above, drawn after everything else so its fronds hang over walls. */
export function drawPalm(ctx: Ctx, b: Block, seed: number): void {
  const r = rng(seed);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  ctx.fillStyle = 'rgba(40,30,10,0.18)';
  ctx.beginPath(); ctx.arc(cx + 18, cy + 22, 92, 0, Math.PI * 2); ctx.fill();
  const n = 11, rot = r() * 6;
  for (let i = 0; i < n; i++) {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate((i / n) * Math.PI * 2 + rot);
    const len = 85 + r() * 20;
    ctx.fillStyle = i % 2 ? '#4f6e2c' : '#5f8236';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(len / 2, -18, len, 5); ctx.quadraticCurveTo(len / 2, 7, 0, 0); ctx.fill();
    ctx.strokeStyle = 'rgba(30,45,15,0.6)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(len / 2, -7, len, 5); ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = '#7a5a34'; ctx.beginPath(); ctx.arc(cx, cy, 11, 0, Math.PI * 2); ctx.fill();
}

// ---------------------------------------------------------------- outside

/** The ground round the building for 'street' (asphalt road, kerb, pavement) and 'ledge' (an office floor
 *  seen from inside: a gravel roof ledge far above the city). Returns false for other kinds. */
export function drawEnvGround(ctx: Ctx, map: MapDef): boolean {
  const { width: W, height: H } = map;
  if (drawNewGround(ctx, map)) return true;
  if (map.outdoor === 'ledge') {
    ctx.fillStyle = '#25282c';
    ctx.fillRect(0, 0, W, H);
    speckle(ctx, 0, 0, W, H, 30, 9, 'rgba(255,255,255,0.08)', 'rgba(0,0,0,0.25)');
    for (const r of map.indoor) {
      ctx.strokeStyle = 'rgba(150,160,170,0.25)';
      ctx.lineWidth = 3;
      ctx.strokeRect(r.x - 30, r.y - 30, r.w + 60, r.h + 60);
    }
    return true;
  }
  if (map.outdoor === 'sand') {
    ctx.fillStyle = '#c9ad7c';
    ctx.fillRect(0, 0, W, H);
    blobs(ctx, 0, 0, W, H, 70, 'rgba(120,90,50,0.05)', 140, 3);
    blobs(ctx, 0, 0, W, H, 50, 'rgba(255,240,210,0.06)', 110, 4);
    speckle(ctx, 0, 0, W, H, 25, 5, 'rgba(255,245,220,0.25)', 'rgba(90,65,35,0.22)');
    // Tyre ruts and footpaths up to the walls.
    for (const r of map.indoor) {
      ctx.strokeStyle = 'rgba(95,70,40,0.25)'; ctx.lineWidth = 6;
      for (const off of [-24, 24]) {
        ctx.beginPath(); ctx.moveTo(0, H / 2 + off); ctx.bezierCurveTo(W * 0.1, H / 2 + off + 30, r.x * 0.7, H / 2 + off - 20, r.x, H / 2 + off); ctx.stroke();
      }
    }
    return true;
  }
  if (map.outdoor !== 'street') return false;
  ctx.fillStyle = '#36383a';
  ctx.fillRect(0, 0, W, H);
  speckle(ctx, 0, 0, W, H, 40, 5, 'rgba(255,255,255,0.05)', 'rgba(0,0,0,0.18)');
  // Lane markings down the road on each end.
  ctx.strokeStyle = 'rgba(230,225,210,0.55)';
  ctx.lineWidth = 5;
  ctx.setLineDash([40, 30]);
  ctx.beginPath();
  for (const r of map.indoor) {
    const lx = Math.max(60, r.x / 2 - 20), rx = Math.min(W - 60, (r.x + r.w + W) / 2 + 20);
    ctx.moveTo(lx, 40); ctx.lineTo(lx, H - 40);
    ctx.moveTo(rx, 40); ctx.lineTo(rx, H - 40);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  // Pavement slabs round the building, with a kerb.
  for (const r of map.indoor) {
    const m = 90;
    const px = r.x - m, py = r.y - m, pw = r.w + m * 2, ph = r.h + m * 2;
    ctx.fillStyle = '#8a8883';
    ctx.fillRect(px, py, pw, ph);
    speckle(ctx, px, py, pw, ph, 60, 6);
    ctx.strokeStyle = 'rgba(0,0,0,0.2)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = px + 45; x < px + pw; x += 45) { ctx.moveTo(x, py); ctx.lineTo(x, py + ph); }
    for (let y = py + 45; y < py + ph; y += 45) { ctx.moveTo(px, y); ctx.lineTo(px + pw, y); }
    ctx.stroke();
    ctx.strokeStyle = '#b4b1a9';
    ctx.lineWidth = 5;
    ctx.strokeRect(px, py, pw, ph);
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 2;
    ctx.strokeRect(px - 3, py - 3, pw + 6, ph + 6);
  }
  return true;
}

// ---------------------------------------------------------------- props

/** Draws the new maps' props. Returns false for names it doesn't know. */
export function drawPropArt(ctx: Ctx, b: Block, seed: number): boolean {
  const r = rng(seed * 11 + 7);
  const horizontal = b.w >= b.h;
  const L = Math.max(b.w, b.h), S = Math.min(b.w, b.h);
  /** Draw in a frame where the block runs along +x, centred on the origin. */
  const along = (draw: () => void) => {
    ctx.save();
    ctx.translate(b.x + b.w / 2, b.y + b.h / 2);
    if (!horizontal) ctx.rotate(Math.PI / 2);
    draw();
    ctx.restore();
  };
  const box = (x: number, y: number, w: number, h: number, fill: string, rad = 2, stroke = 'rgba(0,0,0,0.45)') => {
    ctx.fillStyle = fill;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, rad); ctx.fill();
    ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke();
  };
  const topLight = (x: number, y: number, w: number) => { ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(x + 1, y + 1, w - 2, 1.5); };

  if (drawNewProp(ctx, b, seed)) return true;
  switch (b.name) {
    case 'compound wall': mudBrick(ctx, b, seed, '#a5815a', 22); return true;
    case 'mud brick': mudBrick(ctx, b, seed, '#b8966a', 16); return true;
    case 'mud wall': mudBrick(ctx, b, seed, '#b8966a', 14); return true;
    case 'tower': {
      mudBrick(ctx, b, seed, '#a5815a', 22);
      ctx.strokeStyle = 'rgba(60,40,20,0.45)'; ctx.lineWidth = 2; ctx.strokeRect(b.x + 10, b.y + 10, b.w - 20, b.h - 20);
      return true;
    }
    case 'palm': return true; // drawn on top later (drawPalm)
    case 'grille': {
      ctx.fillStyle = '#4a3220'; ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = '#1e1e1e'; ctx.lineWidth = 2; ctx.beginPath();
      if (horizontal) for (let t = b.x + 6; t < b.x + b.w; t += 9) { ctx.moveTo(t, b.y + 2); ctx.lineTo(t, b.y + b.h - 2); }
      else for (let t = b.y + 6; t < b.y + b.h; t += 9) { ctx.moveTo(b.x + 2, t); ctx.lineTo(b.x + b.w - 2, t); }
      ctx.stroke();
      return true;
    }
    case 'well': {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      ctx.fillStyle = '#9b7b55'; ctx.beginPath(); ctx.arc(cx, cy, b.w / 2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#c2a274'; ctx.beginPath(); ctx.arc(cx, cy, b.w / 2 - 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1d2a30'; ctx.beginPath(); ctx.arc(cx, cy, b.w / 2 - 18, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5a3d22'; ctx.fillRect(b.x - 4, cy - 4, b.w + 8, 8);
      return true;
    }
    case 'pickup': {
      along(() => {
        box(-L / 2, -S / 2, L, S, '#d9d4c6', 12);
        ctx.fillStyle = '#2b3138'; ctx.fillRect(L / 2 - 40, -S / 2 + 8, 14, S - 16); // windscreen
        ctx.fillStyle = '#c9c3b2'; ctx.fillRect(L / 2 - 86, -S / 2 + 6, 44, S - 12); // cab roof
        ctx.fillStyle = '#7d6a4c'; ctx.fillRect(-L / 2 + 8, -S / 2 + 6, L - 104, S - 12); // bed
        ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 2; ctx.strokeRect(-L / 2 + 8, -S / 2 + 6, L - 104, S - 12);
        ctx.fillStyle = '#5a4a30'; ctx.fillRect(-L / 2 + 24, -14, 34, 28);
      });
      return true;
    }
    case 'water tank': {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      ctx.fillStyle = '#3d5160'; ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = '#8ea4b2'; ctx.beginPath(); ctx.arc(cx, cy, b.w / 2 - 6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 2;
      for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.arc(cx, cy, ((b.w / 2 - 6) * k) / 4, 0, Math.PI * 2); ctx.stroke(); }
      return true;
    }
    case 'oven': {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      ctx.fillStyle = '#9a6b45'; ctx.beginPath(); ctx.arc(cx, cy, b.w / 2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#3a2618'; ctx.beginPath(); ctx.arc(cx, cy, b.w / 4, 0, Math.PI * 2); ctx.fill();
      return true;
    }
    case 'hay': {
      ctx.fillStyle = '#d9b44a'; ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = 'rgba(120,90,20,0.6)'; ctx.lineWidth = 1;
      ctx.beginPath(); for (let t = 4; t < b.w; t += 5) { ctx.moveTo(b.x + t, b.y); ctx.lineTo(b.x + t + 3, b.y + b.h); } ctx.stroke();
      return true;
    }
    case 'jerrycans': {
      along(() => {
        const n = Math.max(2, Math.floor(L / 20));
        for (let k = 0; k < n; k++) {
          ctx.fillStyle = k % 2 ? '#4d5a2a' : '#8a2a1e';
          ctx.fillRect(-L / 2 + k * (L / n), -S / 2, L / n - 2, S);
          ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(-L / 2 + k * (L / n) + 3, -S / 2 + 4, L / n - 8, 4);
        }
      });
      return true;
    }
    case 'sacks': {
      const nx = Math.max(1, Math.floor(b.w / 30)), ny = Math.max(1, Math.floor(b.h / 25));
      for (let k = 0; k < nx; k++) for (let j = 0; j < ny; j++) {
        ctx.fillStyle = (k + j) % 2 ? '#cbb68a' : '#bba476';
        ctx.beginPath(); ctx.roundRect(b.x + (k * b.w) / nx + 1, b.y + (j * b.h) / ny + 1, b.w / nx - 2, b.h / ny - 2, 8); ctx.fill();
        ctx.strokeStyle = 'rgba(90,70,40,0.5)'; ctx.lineWidth = 1; ctx.stroke();
      }
      return true;
    }
    case 'jars': {
      for (let k = 0; k < 3; k++) {
        ctx.fillStyle = '#a0603a'; ctx.beginPath(); ctx.arc(b.x + b.w * (0.25 + 0.25 * k), b.y + b.h * (0.35 + 0.3 * (k % 2)), Math.min(b.w, b.h) * 0.25, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#3a2214'; ctx.beginPath(); ctx.arc(b.x + b.w * (0.25 + 0.25 * k), b.y + b.h * (0.35 + 0.3 * (k % 2)), 3, 0, Math.PI * 2); ctx.fill();
      }
      return true;
    }
    case 'cushions': {
      along(() => {
        const cols = ['#7b2a26', '#2f4a6e', '#a0702a'];
        const n = Math.max(1, Math.round(L / 56));
        for (let k = 0; k < n; k++) {
          ctx.fillStyle = cols[(k + seed) % 3];
          ctx.beginPath(); ctx.roundRect(-L / 2 + (k * L) / n + 1, -S / 2, L / n - 2, S, 5); ctx.fill();
          ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 1; ctx.stroke();
        }
      });
      return true;
    }
    case 'low table': {
      box(b.x, b.y, b.w, b.h, '#7a5634', 6);
      ctx.fillStyle = '#e8e0c8';
      ctx.beginPath(); ctx.arc(b.x + b.w * 0.35, b.y + b.h / 2, 5, 0, Math.PI * 2); ctx.arc(b.x + b.w * 0.65, b.y + b.h / 2 - 3, 4, 0, Math.PI * 2); ctx.fill();
      return true;
    }
    case 'chest': case 'shelf': {
      box(b.x, b.y, b.w, b.h, '#6b4a2a', 2);
      ctx.strokeStyle = '#c9a43a'; ctx.lineWidth = 2; ctx.strokeRect(b.x + 4, b.y + 4, b.w - 8, b.h - 8);
      return true;
    }
    case 'stove': {
      box(b.x, b.y, b.w, b.h, '#8b8d8f', 2);
      ctx.fillStyle = '#2a2a2a';
      along(() => { ctx.beginPath(); ctx.arc(-L / 4, 0, S * 0.28, 0, Math.PI * 2); ctx.arc(L / 4, 0, S * 0.28, 0, Math.PI * 2); ctx.fill(); });
      return true;
    }
    case 'mattress': {
      box(b.x, b.y, b.w, b.h, '#e6dcc6', 4);
      ctx.fillStyle = ['#7b2a26', '#2f4a6e', '#5a6a3a'][seed % 3];
      if (b.w > b.h) ctx.fillRect(b.x + b.w * 0.3, b.y + 3, b.w * 0.67, b.h - 6); else ctx.fillRect(b.x + 3, b.y + b.h * 0.3, b.w - 6, b.h * 0.67);
      ctx.fillStyle = '#f2ece0';
      if (b.w > b.h) ctx.fillRect(b.x + 6, b.y + b.h * 0.2, b.w * 0.18, b.h * 0.6); else ctx.fillRect(b.x + b.w * 0.2, b.y + 6, b.w * 0.6, b.h * 0.18);
      return true;
    }
    case 'motorbike': {
      along(() => {
        ctx.fillStyle = '#222'; ctx.fillRect(-L / 2, -4, L, 8);
        ctx.fillStyle = '#8a1e1a'; ctx.fillRect(-L * 0.2, -S * 0.3, L * 0.45, S * 0.6);
        ctx.fillStyle = '#555'; ctx.fillRect(L / 2 - 14, -S / 2, 4, S);
      });
      return true;
    }
    case 'wreck': {
      along(() => {
        box(-L / 2, -S / 2, L, S, '#3a3532', 12);
        ctx.fillStyle = 'rgba(120,60,20,0.6)';
        for (let i = 0; i < 9; i++) { ctx.beginPath(); ctx.arc(-L / 2 + r() * L, -S / 2 + r() * S, 5 + r() * 12, 0, Math.PI * 2); ctx.fill(); }
        ctx.fillStyle = '#1a1a1a'; ctx.fillRect(-L * 0.25, -S / 2 + 8, L * 0.3, S - 16);
      });
      return true;
    }
    case 'rubble': {
      for (let k = 0; k < 14; k++) {
        const v = 130 + r() * 60;
        ctx.fillStyle = `rgb(${Math.round(v)},${Math.round(v - 20)},${Math.round(v - 50)})`;
        ctx.beginPath(); ctx.ellipse(b.x + r() * b.w, b.y + r() * b.h, 5 + r() * 12, 4 + r() * 9, r() * 3, 0, Math.PI * 2); ctx.fill();
      }
      return true;
    }
    case 'scrub': {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      for (const [col, rr] of [['#6b6b3a', b.w * 0.55], ['#86864a', b.w * 0.36], ['#9a9a5a', b.w * 0.18]] as [string, number][]) {
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.fill();
      }
      return true;
    }
    case 'glass': {
      // A glass wall: thin aluminium frame, a wide pale pane, mullions every 80.
      ctx.fillStyle = 'rgba(150,200,225,0.35)';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = '#9aa3a8';
      if (horizontal) { ctx.fillRect(b.x, b.y + b.h / 2 - 1.5, b.w, 3); } else { ctx.fillRect(b.x + b.w / 2 - 1.5, b.y, 3, b.h); }
      ctx.fillStyle = '#596166';
      for (let t = 0; t <= L; t += 80) {
        const at = Math.min(t, L - 4);
        if (horizontal) ctx.fillRect(b.x + at, b.y + 2, 4, b.h - 4); else ctx.fillRect(b.x + 2, b.y + at, b.w - 4, 4);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      if (horizontal) ctx.fillRect(b.x + 6, b.y + 3, Math.min(30, b.w * 0.3), 1.5); else ctx.fillRect(b.x + 3, b.y + 6, 1.5, Math.min(30, b.h * 0.3));
      return true;
    }
    case 'car': {
      const colors = ['#7a1f1f', '#2d4a6b', '#c7c7c2', '#2b2d30', '#5d6a3c', '#8a7a52'];
      const c = colors[seed % colors.length];
      along(() => {
        box(-L / 2, -S / 2, L, S, c, 12);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath(); ctx.roundRect(-L / 2 + 4, -S / 2 + 4, L - 8, S - 8, 10); ctx.fill();
        box(-L * 0.2, -S / 2 + 5, L * 0.42, S - 10, c, 6, 'rgba(0,0,0,0.3)'); // roof
        ctx.fillStyle = '#26313a';
        ctx.fillRect(L * 0.22, -S / 2 + 7, L * 0.1, S - 14); // windscreen
        ctx.fillRect(-L * 0.3, -S / 2 + 8, L * 0.08, S - 16); // rear window
        ctx.fillStyle = '#e8e2c8';
        ctx.fillRect(L / 2 - 4, -S / 2 + 6, 3, 8); ctx.fillRect(L / 2 - 4, S / 2 - 14, 3, 8);
        ctx.fillStyle = '#9a2a20';
        ctx.fillRect(-L / 2 + 1, -S / 2 + 6, 3, 8); ctx.fillRect(-L / 2 + 1, S / 2 - 14, 3, 8);
      });
      return true;
    }
    case 'planter': {
      box(b.x, b.y, b.w, b.h, '#8d8a82', 4);
      ctx.fillStyle = '#3d2f22';
      ctx.fillRect(b.x + 4, b.y + 4, b.w - 8, b.h - 8);
      const n = Math.max(1, Math.round(L / 34));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const cx = horizontal ? b.x + b.w * t : b.x + b.w / 2, cy = horizontal ? b.y + b.h / 2 : b.y + b.h * t;
        for (const [col, rad] of [['#2f4f22', S / 2 + 2], ['#3f6a2b', S / 2 - 3], ['#5a8a3a', S / 4]] as [string, number][]) {
          ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx + (r() - 0.5) * 3, cy + (r() - 0.5) * 3, Math.max(3, rad), 0, Math.PI * 2); ctx.fill();
        }
      }
      return true;
    }
    case 'plant': {
      box(b.x + 3, b.y + 3, b.w - 6, b.h - 6, '#6b4a33', b.w / 2);
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + r();
        ctx.fillStyle = i % 2 ? '#3f6a2b' : '#4f7f35';
        ctx.beginPath(); ctx.ellipse(cx + Math.cos(a) * b.w * 0.22, cy + Math.sin(a) * b.h * 0.22, b.w * 0.28, b.w * 0.12, a, 0, Math.PI * 2); ctx.fill();
      }
      return true;
    }
    case 'pillar': {
      const g = ctx.createRadialGradient(b.x + b.w * 0.35, b.y + b.h * 0.35, 2, b.x + b.w / 2, b.y + b.h / 2, b.w * 0.7);
      g.addColorStop(0, '#e6e1d6'); g.addColorStop(1, '#a39d92');
      ctx.fillStyle = '#8d877c';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(b.x + b.w / 2, b.y + b.h / 2, b.w / 2 - 3, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 1; ctx.stroke();
      return true;
    }
    case 'atm': case 'vending machine': case 'copier': case 'water cooler': case 'fridge': {
      const fill = b.name === 'atm' ? '#3c4a5a' : b.name === 'vending machine' ? '#8a2a26' : b.name === 'copier' ? '#c9c7c0' : b.name === 'water cooler' ? '#d9dcdf' : '#d8d8d2';
      box(b.x, b.y, b.w, b.h, fill, 3);
      topLight(b.x, b.y, b.w);
      if (b.name === 'water cooler') {
        ctx.fillStyle = 'rgba(80,150,220,0.8)';
        ctx.beginPath(); ctx.arc(b.x + b.w / 2, b.y + b.h / 2, b.w * 0.32, 0, Math.PI * 2); ctx.fill();
      } else if (b.name === 'copier') {
        ctx.fillStyle = '#4c4f52'; ctx.fillRect(b.x + 5, b.y + 5, b.w - 10, b.h * 0.4);
        ctx.fillStyle = '#7fc27a'; ctx.fillRect(b.x + b.w - 10, b.y + b.h - 8, 4, 3);
      } else if (b.name === 'atm' || b.name === 'vending machine') {
        ctx.fillStyle = b.name === 'atm' ? '#7fd0e8' : '#f0d8a8';
        ctx.fillRect(b.x + 5, b.y + 5, b.w - 10, Math.max(4, b.h * 0.25));
      } else {
        ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(b.x + 3, b.y + b.h * 0.35, b.w - 6, 1.5);
      }
      return true;
    }
    case 'rope line': {
      ctx.strokeStyle = '#7a1e22'; ctx.lineWidth = 3;
      ctx.beginPath();
      if (horizontal) { ctx.moveTo(b.x + 4, b.y + b.h / 2); ctx.quadraticCurveTo(b.x + b.w / 2, b.y + b.h / 2 + 3, b.x + b.w - 4, b.y + b.h / 2); }
      else { ctx.moveTo(b.x + b.w / 2, b.y + 4); ctx.quadraticCurveTo(b.x + b.w / 2 + 3, b.y + b.h / 2, b.x + b.w / 2, b.y + b.h - 4); }
      ctx.stroke();
      ctx.fillStyle = '#c9a43a';
      for (const t of [0, 0.5, 1]) {
        ctx.beginPath(); ctx.arc(horizontal ? b.x + 4 + (b.w - 8) * t : b.x + b.w / 2, horizontal ? b.y + b.h / 2 : b.y + 4 + (b.h - 8) * t, 4.5, 0, Math.PI * 2); ctx.fill();
      }
      return true;
    }
    case 'teller counter': case 'reception desk': {
      along(() => {
        box(-L / 2, -S / 2, L, S, '#5a3d28', 2);
        ctx.fillStyle = '#d8d2c4';
        ctx.fillRect(-L / 2 + 2, -S / 2 + 2, L - 4, S * 0.45); // stone top
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(-L / 2 + 2, -S / 2 + 2 + S * 0.45, L - 4, 1.5);
        if (b.name === 'teller counter') {
          // Teller windows: a glass screen along the top with a gap and a computer at each station.
          ctx.fillStyle = 'rgba(160,210,235,0.75)';
          ctx.fillRect(-L / 2 + 2, -1.5, L - 4, 3);
          for (let x = -L / 2 + 40; x < L / 2 - 20; x += 90) {
            ctx.fillStyle = '#2b2e32'; ctx.fillRect(x - 8, S / 2 - 11, 16, 7);
            ctx.fillStyle = '#5aa0c8'; ctx.fillRect(x - 6, S / 2 - 10, 12, 4);
          }
        } else {
          ctx.fillStyle = '#2b2e32'; ctx.fillRect(-10, S / 2 - 14, 20, 9);
        }
      });
      return true;
    }
    case 'office desk': case 'cubicle desk': case 'meeting table': {
      const wood = b.name === 'meeting table' ? '#5c4433' : b.name === 'office desk' ? '#6e5640' : '#b9b3a6';
      box(b.x, b.y, b.w, b.h, wood, b.name === 'meeting table' ? 10 : 2);
      topLight(b.x, b.y, b.w);
      if (b.name === 'meeting table') {
        // Chairs round the table.
        ctx.fillStyle = '#2d3036';
        const n = Math.max(2, Math.floor(L / 40));
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) / n;
          if (horizontal) { ctx.fillRect(b.x + b.w * t - 7, b.y - 9, 14, 8); ctx.fillRect(b.x + b.w * t - 7, b.y + b.h + 1, 14, 8); }
          else { ctx.fillRect(b.x - 9, b.y + b.h * t - 7, 8, 14); ctx.fillRect(b.x + b.w + 1, b.y + b.h * t - 7, 8, 14); }
        }
      } else {
        // A monitor, keyboard and papers.
        const cx = b.x + b.w * (0.3 + r() * 0.4), cy = b.y + b.h / 2;
        ctx.fillStyle = '#222428';
        if (horizontal) ctx.fillRect(cx - 9, cy - b.h * 0.3, 18, 4); else ctx.fillRect(cx - b.w * 0.3 + b.w * 0.1, b.y + b.h * 0.4, 4, 18);
        ctx.fillStyle = '#e8e4d8';
        ctx.fillRect(b.x + b.w * (0.1 + r() * 0.2), b.y + b.h * 0.3, 8, 10);
      }
      return true;
    }
    case 'partition': {
      // Cubicle walls: fabric panels on an aluminium frame.
      ctx.fillStyle = '#5e6670';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = '#7c8590';
      ctx.fillRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
      ctx.fillStyle = '#b8bcc0';
      if (horizontal) { ctx.fillRect(b.x, b.y, b.w, 1.2); } else { ctx.fillRect(b.x, b.y, 1.2, b.h); }
      return true;
    }
    case 'whiteboard': {
      box(b.x, b.y, b.w, b.h, '#f2f2ee', 1, 'rgba(0,0,0,0.6)');
      return true;
    }
    case 'deposit boxes': {
      box(b.x, b.y, b.w, b.h, '#9a8a5a', 1);
      ctx.strokeStyle = 'rgba(40,30,10,0.6)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let t = 12; t < L; t += 12) { if (horizontal) { ctx.moveTo(b.x + t, b.y); ctx.lineTo(b.x + t, b.y + b.h); } else { ctx.moveTo(b.x, b.y + t); ctx.lineTo(b.x + b.w, b.y + t); } }
      ctx.stroke();
      ctx.fillStyle = 'rgba(30,20,5,0.7)';
      for (let t = 6; t < L; t += 12) ctx.fillRect(horizontal ? b.x + t - 1 : b.x + b.w / 2 - 1, horizontal ? b.y + b.h / 2 - 1 : b.y + t - 1, 2, 2);
      return true;
    }
    case 'gold': {
      box(b.x, b.y, b.w, b.h, '#4d3a22', 2); // pallet
      for (let y = b.y + 4; y + 8 <= b.y + b.h - 2; y += 9) {
        for (let x = b.x + 4; x + 16 <= b.x + b.w - 2; x += 17) {
          ctx.fillStyle = '#d8ad3c'; ctx.fillRect(x, y, 16, 8);
          ctx.fillStyle = '#f2d77a'; ctx.fillRect(x + 2, y + 2, 12, 3);
        }
      }
      return true;
    }
    case 'cash cart': {
      box(b.x, b.y, b.w, b.h, '#6f777d', 3);
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = '#5c8a4a';
        ctx.fillRect(b.x + 5 + r() * (b.w - 20), b.y + 5 + r() * (b.h - 14), 12, 7);
        ctx.fillStyle = 'rgba(230,220,180,0.8)';
        ctx.fillRect(b.x + 5 + r() * (b.w - 20), b.y + 5 + r() * (b.h - 14), 12, 1.5);
      }
      return true;
    }
    case 'elevator': {
      box(b.x, b.y, b.w, b.h, '#8e9296', 2);
      ctx.fillStyle = '#b9bdc0';
      along(() => {
        ctx.fillRect(-L / 2 + 6, -S / 2 + 4, L / 2 - 7, S - 8);
        ctx.fillRect(1, -S / 2 + 4, L / 2 - 7, S - 8);
        ctx.fillStyle = '#e8a03a';
        ctx.fillRect(-2, -S / 2 + 2, 4, 3);
      });
      return true;
    }
    case 'sofa': {
      along(() => {
        box(-L / 2, -S / 2, L, S, '#4a4f5a', 6);
        ctx.fillStyle = '#5b6170';
        ctx.fillRect(-L / 2 + 8, -S / 2 + 10, L - 16, S - 12);
        ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.moveTo(0, -S / 2 + 10); ctx.lineTo(0, S / 2 - 2); ctx.stroke();
      });
      return true;
    }
    case 'stalls': {
      box(b.x, b.y, b.w, b.h, '#b9c2c6', 1);
      ctx.fillStyle = '#7d878c';
      const n = Math.max(2, Math.round(L / 55));
      for (let i = 1; i < n; i++) {
        const t = (L * i) / n;
        if (horizontal) ctx.fillRect(b.x + t - 1.5, b.y, 3, b.h); else ctx.fillRect(b.x, b.y + t - 1.5, b.w, 3);
      }
      ctx.fillStyle = '#eef1f2';
      for (let i = 0; i < n; i++) {
        const t = (L * (i + 0.5)) / n;
        ctx.beginPath(); ctx.ellipse(horizontal ? b.x + t : b.x + b.w / 2, horizontal ? b.y + b.h / 2 : b.y + t, 7, 9, horizontal ? 0 : Math.PI / 2, 0, Math.PI * 2); ctx.fill();
      }
      return true;
    }
    case 'shelving': {
      // Pallet racking: orange uprights, steel beams, loaded with boxes and wrapped pallets.
      ctx.fillStyle = '#2f3235';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      const bay = 70;
      const n = Math.max(1, Math.round(L / bay));
      for (let i = 0; i < n; i++) {
        const a = (L * i) / n, len = L / n;
        const lx = horizontal ? b.x + a + 4 : b.x + 3, ly = horizontal ? b.y + 3 : b.y + a + 4;
        const lw = horizontal ? len - 8 : b.w - 6, lh = horizontal ? b.h - 6 : len - 8;
        const kind = r();
        ctx.fillStyle = kind < 0.45 ? '#9a7a4e' : kind < 0.75 ? '#b8bfc4' : kind < 0.9 ? '#5d6b7a' : '#2f3235';
        ctx.fillRect(lx, ly, lw, lh);
        if (kind < 0.45) {
          ctx.strokeStyle = 'rgba(60,40,15,0.5)'; ctx.lineWidth = 1;
          ctx.beginPath();
          if (horizontal) { ctx.moveTo(lx + lw / 2, ly); ctx.lineTo(lx + lw / 2, ly + lh); } else { ctx.moveTo(lx, ly + lh / 2); ctx.lineTo(lx + lw, ly + lh / 2); }
          ctx.stroke();
        } else if (kind < 0.75) {
          ctx.fillStyle = 'rgba(255,255,255,0.35)';
          ctx.fillRect(lx + 2, ly + 2, lw * 0.4, 2);
        }
      }
      ctx.fillStyle = '#d0702a';
      for (let i = 0; i <= n; i++) {
        const a = Math.min(L - 4, (L * i) / n);
        if (horizontal) { ctx.fillRect(b.x + a, b.y, 4, 4); ctx.fillRect(b.x + a, b.y + b.h - 4, 4, 4); }
        else { ctx.fillRect(b.x, b.y + a, 4, 4); ctx.fillRect(b.x + b.w - 4, b.y + a, 4, 4); }
      }
      ctx.fillStyle = '#3d6fa0';
      if (horizontal) { ctx.fillRect(b.x, b.y + 1, b.w, 2); ctx.fillRect(b.x, b.y + b.h - 3, b.w, 2); }
      else { ctx.fillRect(b.x + 1, b.y, 2, b.h); ctx.fillRect(b.x + b.w - 3, b.y, 2, b.h); }
      return true;
    }
    case 'forklift': {
      along(() => {
        // Forks out front.
        ctx.fillStyle = '#3a3c3e';
        ctx.fillRect(L / 2 - 22, -S / 2 + 6, 26, 5); ctx.fillRect(L / 2 - 22, S / 2 - 11, 26, 5);
        box(-L / 2, -S / 2 + 2, L - 20, S - 4, '#d9a422', 6);
        ctx.fillStyle = '#3b3d40';
        ctx.fillRect(-L / 2 + 2, -S / 2 + 6, 14, S - 12); // counterweight
        ctx.fillStyle = '#222';
        ctx.fillRect(-L * 0.1, -S / 2 + 6, L * 0.3, S - 12); // seat / cage
        ctx.strokeStyle = '#1b1b1b'; ctx.lineWidth = 2;
        ctx.strokeRect(-L * 0.12, -S / 2 + 4, L * 0.34, S - 8);
        ctx.fillStyle = '#111';
        for (const [wx, wy] of [[-L / 2 + 8, -S / 2 - 1], [-L / 2 + 8, S / 2 - 5], [L * 0.2, -S / 2 - 1], [L * 0.2, S / 2 - 5]]) ctx.fillRect(wx, wy, 12, 6);
      });
      return true;
    }
    case 'pallet jack': {
      along(() => {
        ctx.fillStyle = '#c23b2b';
        ctx.fillRect(-L / 2, -S / 2, 12, S);
        ctx.fillStyle = '#555';
        ctx.fillRect(-L / 2 + 10, -S / 2 + 2, L - 12, 6); ctx.fillRect(-L / 2 + 10, S / 2 - 8, L - 12, 6);
      });
      return true;
    }
    case 'dumpster': {
      along(() => {
        box(-L / 2, -S / 2, L, S, '#2f5a3a', 3);
        ctx.fillStyle = '#244a2e';
        ctx.fillRect(-L / 2 + 3, -S / 2 + 3, L / 2 - 4, S - 6); ctx.fillRect(1, -S / 2 + 3, L / 2 - 4, S - 6);
        ctx.fillStyle = 'rgba(255,255,255,0.15)';
        ctx.fillRect(-L / 2 + 3, -S / 2 + 3, L - 6, 1.5);
      });
      return true;
    }
    case 'barrier': {
      along(() => {
        box(-L / 2, -S / 2, L, S, '#b9b6ad', 4);
        ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(-L / 2 + 3, -2, L - 6, 4);
        ctx.fillStyle = '#c23b2b';
        for (let x = -L / 2 + 8; x < L / 2 - 8; x += 24) ctx.fillRect(x, -S / 2 + 2, 10, 3);
      });
      return true;
    }
    case 'mailboxes': {
      box(b.x, b.y, b.w, b.h, '#8a8e92', 1);
      ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let t = 10; t < L; t += 10) { if (horizontal) { ctx.moveTo(b.x + t, b.y + 2); ctx.lineTo(b.x + t, b.y + b.h - 2); } else { ctx.moveTo(b.x + 2, b.y + t); ctx.lineTo(b.x + b.w - 2, b.y + t); } }
      ctx.stroke();
      return true;
    }
    case 'bike': {
      along(() => {
        ctx.strokeStyle = '#222'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(-L / 2 + 4, 0); ctx.lineTo(L / 2 - 4, 0); ctx.stroke();
        ctx.strokeStyle = '#b8402e'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(-L * 0.2, 0); ctx.lineTo(L * 0.25, 0); ctx.stroke();
        ctx.strokeStyle = '#444'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(L * 0.3, -S / 2); ctx.lineTo(L * 0.3, S / 2); ctx.stroke();
      });
      return true;
    }
    case 'trash bags': {
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i % 2 ? '#1c1d1f' : '#26282b';
        ctx.beginPath(); ctx.arc(b.x + b.w * (0.3 + 0.2 * i), b.y + b.h * (0.35 + r() * 0.3), S * 0.42, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.beginPath(); ctx.arc(b.x + b.w * (0.3 + 0.2 * i) - 3, b.y + b.h * 0.35, 3, 0, Math.PI * 2); ctx.fill();
      }
      return true;
    }
  }
  return false;
}

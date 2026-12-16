import type { Block, MapDef, Room } from '../sim/map';
import { blobs, speckle, skirting, type FloorStyle } from './propart';

/**
 * Art for the embassy, cargo ship, subway station, prison block, mansion and cartel safe house:
 * their floors, the ground round them (the sea, bedrock, jungle) and their props. Everything is drawn
 * once into the baked map, like propart.ts.
 */

type Ctx = CanvasRenderingContext2D;

export const NEW_ENVS = new Set(['embassy', 'ship', 'subway', 'prison', 'mansion', 'cartel']);

function rng(seed: number) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- floors

export type NewFloor =
  | { kind: 'lawn' } | { kind: 'deck' } | { kind: 'steel' } | { kind: 'track' } | { kind: 'lino'; color: [number, number, number] }
  | { kind: 'stone' } | { kind: 'pooldeck' } | { kind: 'slab' } | { kind: 'bare' } | { kind: 'runner' } | { kind: 'carfloor' } | { kind: 'smalltile'; color: [number, number, number] };

/** Which floor a room on one of the new maps gets. null: the usual floor for its room type (wood, tiles, concrete). */
export function newFloorStyle(map: MapDef, r: Room): FloorStyle | null {
  const env = map.env;
  if (r.type === 'stairwell') return { kind: 'steps' };
  if (r.type === 'catwalk') return env === 'prison' ? { kind: 'grate' } : env === 'mansion' ? null : { kind: 'marble', tone: 0.86 };
  switch (env) {
    case 'embassy':
      if (r.type === 'courtyard') return { kind: 'lawn' };
      if (r.type === 'lobby') return { kind: 'marble', tone: 1.02 };
      if (r.type === 'rug') return { kind: 'runner' };
      if (r.type === 'hallway') return { kind: 'carpet', color: [96, 40, 40] };
      if (r.type === 'office') return { kind: 'carpet', color: [74, 82, 66] };
      if (r.type === 'meeting') return { kind: 'carpet', color: [52, 64, 92] };
      if (r.type === 'records') return { kind: 'lino', color: [120, 122, 118] };
      return null;
    case 'ship':
      if (r.type === 'courtyard') return { kind: 'deck' };
      if (r.type === 'cabin' || r.type === 'bridge') return { kind: 'lino', color: r.type === 'bridge' ? [70, 78, 84] : [128, 110, 88] };
      if (r.type === 'kitchen') return { kind: 'smalltile', color: [190, 192, 188] };
      return { kind: 'steel' };
    case 'subway':
      if (r.type === 'lobby') return { kind: 'marble', tone: 0.78 };
      if (r.type === 'platform') return { kind: 'smalltile', color: [186, 180, 168] };
      if (r.type === 'track') return { kind: 'track' };
      if (r.type === 'traincar') return { kind: 'carfloor' };
      if (r.type === 'tunnel' || r.type === 'engine') return { kind: 'bare' };
      if (r.type === 'office') return { kind: 'lino', color: [110, 118, 110] };
      return null;
    case 'prison':
      if (r.type === 'dayroom' || r.type === 'guard' || r.type === 'office') return { kind: 'lino', color: r.type === 'dayroom' ? [150, 156, 140] : [120, 128, 136] };
      if (r.type === 'cell') return { kind: 'bare' };
      if (r.type === 'kitchen' || r.type === 'bathroom') return { kind: 'smalltile', color: [176, 184, 182] };
      return null;
    case 'mansion':
      if (r.type === 'lobby') return { kind: 'marble', tone: 1.05 };
      if (r.type === 'rug') return { kind: 'runner' };
      if (r.type === 'library') return { kind: 'carpet', color: [46, 70, 52] };
      if (r.type === 'cellar') return { kind: 'stone' };
      if (r.type === 'pool') return { kind: 'pooldeck' };
      if (r.type === 'cabin') return { kind: 'smalltile', color: [200, 206, 210] };
      if (r.type === 'meeting') return { kind: 'carpet', color: [110, 36, 40] }; // the dining room
      return null;
    case 'cartel':
      if (r.type === 'lab') return { kind: 'slab' };
      if (r.type === 'vault' || r.type === 'storeroom') return { kind: 'bare' };
      if (r.type === 'living' || r.type === 'bedroom') return { kind: 'smalltile', color: [168, 150, 124] };
      return null;
  }
  return null;
}

export function drawNewFloor(ctx: Ctx, s: FloorStyle, x: number, y: number, w: number, h: number, seed: number): void {
  const r = rng(seed);
  switch (s.kind) {
    case 'lawn': {
      ctx.fillStyle = '#4f7a36'; ctx.fillRect(x, y, w, h);
      blobs(ctx, x, y, w, h, (w * h) / 30000, 'rgba(30,60,20,0.08)', 90, seed);
      blobs(ctx, x, y, w, h, (w * h) / 40000, 'rgba(150,190,90,0.07)', 80, seed + 1);
      // Mowing stripes.
      ctx.fillStyle = 'rgba(255,255,255,0.035)';
      for (let t = x; t < x + w; t += 80) ctx.fillRect(t, y, 40, h);
      speckle(ctx, x, y, w, h, 22, seed + 2, 'rgba(180,220,120,0.18)', 'rgba(20,45,15,0.22)');
      break;
    }
    case 'deck': {
      // Painted steel deck: rust red plates, weld seams, worn paths.
      ctx.fillStyle = '#7b3a2c'; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = 'rgba(30,10,5,0.35)'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let t = x + 120; t < x + w; t += 120) { ctx.moveTo(t, y); ctx.lineTo(t, y + h); }
      for (let t = y + 80; t < y + h; t += 80) { ctx.moveTo(x, t); ctx.lineTo(x + w, t); }
      ctx.stroke();
      blobs(ctx, x, y, w, h, (w * h) / 25000, 'rgba(160,90,50,0.07)', 70, seed);
      blobs(ctx, x, y, w, h, (w * h) / 30000, 'rgba(40,20,15,0.07)', 60, seed + 1);
      speckle(ctx, x, y, w, h, 26, seed + 2, 'rgba(230,170,130,0.15)', 'rgba(30,10,5,0.25)');
      // A yellow safety line round the edge.
      ctx.strokeStyle = 'rgba(220,180,40,0.7)'; ctx.lineWidth = 4;
      ctx.strokeRect(x + 14, y + 14, w - 28, h - 28);
      break;
    }
    case 'steel': diamondPlate(ctx, x, y, w, h, '#6d7175'); skirting(ctx, x, y, w, h, 0.35); break;
    case 'carfloor': {
      ctx.fillStyle = '#3d4650'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      for (let t = x; t < x + w; t += 8) ctx.fillRect(t, y, 3, h);
      break;
    }
    case 'track': {
      // Gravel ballast, sleepers, two rails, and a yellow line on the platform edges either side.
      ctx.fillStyle = '#3e3a36'; ctx.fillRect(x, y, w, h);
      speckle(ctx, x, y, w, h, 8, seed, 'rgba(200,190,170,0.25)', 'rgba(0,0,0,0.35)');
      ctx.fillStyle = '#4a3a2c';
      for (let t = x + 10; t < x + w; t += 34) ctx.fillRect(t, y + h * 0.18, 12, h * 0.64);
      ctx.fillStyle = '#9aa0a6';
      for (const f of [0.32, 0.68]) ctx.fillRect(x, y + h * f - 2, w, 4);
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      for (const f of [0.32, 0.68]) ctx.fillRect(x, y + h * f + 2, w, 1.5);
      break;
    }
    case 'lino': {
      const [cr, cg, cb] = s.color;
      ctx.fillStyle = `rgb(${cr},${cg},${cb})`; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let t = x + 50; t < x + w; t += 50) { ctx.moveTo(t, y); ctx.lineTo(t, y + h); }
      for (let t = y + 50; t < y + h; t += 50) { ctx.moveTo(x, t); ctx.lineTo(x + w, t); }
      ctx.stroke();
      speckle(ctx, x, y, w, h, 30, seed, 'rgba(255,255,255,0.12)', 'rgba(0,0,0,0.12)');
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, 'rgba(255,255,255,0.07)'); g.addColorStop(1, 'rgba(0,0,0,0.05)');
      ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
      skirting(ctx, x, y, w, h, 0.3);
      break;
    }
    case 'smalltile': {
      const [cr, cg, cb] = s.color;
      const T = 24;
      for (let ty = y, j = 0; ty < y + h; ty += T, j++) {
        for (let tx = x, i = 0; tx < x + w; tx += T, i++) {
          const v = 0.94 + r() * 0.08;
          ctx.fillStyle = `rgb(${Math.round(cr * v)},${Math.round(cg * v)},${Math.round(cb * v)})`;
          ctx.fillRect(tx, ty, T, T);
        }
      }
      ctx.strokeStyle = 'rgba(40,40,40,0.25)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let t = x + T; t < x + w; t += T) { ctx.moveTo(t, y); ctx.lineTo(t, y + h); }
      for (let t = y + T; t < y + h; t += T) { ctx.moveTo(x, t); ctx.lineTo(x + w, t); }
      ctx.stroke();
      skirting(ctx, x, y, w, h, 0.3);
      break;
    }
    case 'stone': {
      // Flagstones in irregular courses.
      ctx.fillStyle = '#5c5650'; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = 'rgba(20,15,10,0.55)'; ctx.lineWidth = 2;
      for (let ty = y, j = 0; ty < y + h; ty += 46, j++) {
        let tx = x - (j % 2) * 30;
        while (tx < x + w) {
          const sw = 50 + r() * 40;
          ctx.fillStyle = `rgb(${Math.round(92 + r() * 20)},${Math.round(86 + r() * 18)},${Math.round(78 + r() * 16)})`;
          ctx.fillRect(tx, ty, sw, 46);
          ctx.strokeRect(tx, ty, sw, 46);
          tx += sw;
        }
      }
      speckle(ctx, x, y, w, h, 20, seed, 'rgba(255,255,255,0.1)', 'rgba(0,0,0,0.25)');
      skirting(ctx, x, y, w, h, 0.45);
      break;
    }
    case 'pooldeck': {
      ctx.fillStyle = '#d6cdb8'; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = 'rgba(120,105,80,0.35)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let t = x + 40; t < x + w; t += 40) { ctx.moveTo(t, y); ctx.lineTo(t, y + h); }
      for (let t = y + 40; t < y + h; t += 40) { ctx.moveTo(x, t); ctx.lineTo(x + w, t); }
      ctx.stroke();
      speckle(ctx, x, y, w, h, 30, seed, 'rgba(255,255,255,0.2)', 'rgba(100,80,50,0.12)');
      break;
    }
    case 'slab': {
      // A concrete pad under a blue tarp: the tarp's shade is darker towards the middle.
      ctx.fillStyle = '#8d8a80'; ctx.fillRect(x, y, w, h);
      blobs(ctx, x, y, w, h, Math.max(3, (w * h) / 9000), 'rgba(240,240,235,0.18)', 26, seed); // white powder spills
      blobs(ctx, x, y, w, h, Math.max(2, (w * h) / 12000), 'rgba(60,50,30,0.18)', 30, seed + 1); // chemical stains
      speckle(ctx, x, y, w, h, 25, seed + 2, 'rgba(255,255,255,0.12)', 'rgba(0,0,0,0.15)');
      ctx.fillStyle = 'rgba(30,70,140,0.16)'; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = 'rgba(40,90,170,0.65)'; ctx.lineWidth = 5; ctx.setLineDash([14, 8]);
      ctx.strokeRect(x + 3, y + 3, w - 6, h - 6);
      ctx.setLineDash([]);
      break;
    }
    case 'bare': {
      ctx.fillStyle = '#7d7c77'; ctx.fillRect(x, y, w, h);
      blobs(ctx, x, y, w, h, Math.max(2, (w * h) / 15000), 'rgba(0,0,0,0.07)', 60, seed);
      speckle(ctx, x, y, w, h, 25, seed + 1, 'rgba(255,255,255,0.1)', 'rgba(0,0,0,0.16)');
      skirting(ctx, x, y, w, h, 0.4);
      break;
    }
    case 'runner': {
      ctx.fillStyle = '#8e1c22'; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#d4af4a'; ctx.lineWidth = 3; ctx.strokeRect(x + 5, y + 5, w - 10, h - 10);
      speckle(ctx, x, y, w, h, 30, seed, 'rgba(255,255,255,0.05)', 'rgba(0,0,0,0.12)');
      break;
    }
  }
}

function diamondPlate(ctx: Ctx, x: number, y: number, w: number, h: number, base: string) {
  ctx.fillStyle = base; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.13)'; ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let ty = y + 6, j = 0; ty < y + h; ty += 12, j++) {
    for (let tx = x + 6 + (j % 2) * 9; tx < x + w; tx += 18) { ctx.moveTo(tx - 3, ty + 2); ctx.lineTo(tx + 3, ty - 2); }
  }
  ctx.stroke();
}

// ---------------------------------------------------------------- ground outside

/** The sea round the ship, bedrock round the station, jungle round the safe house. False for other kinds. */
export function drawNewGround(ctx: Ctx, map: MapDef): boolean {
  const { width: W, height: H } = map;
  if (map.outdoor === 'water') {
    ctx.fillStyle = '#1d4a5e'; ctx.fillRect(0, 0, W, H);
    blobs(ctx, 0, 0, W, H, (W * H) / 30000, 'rgba(10,30,45,0.12)', 120, 3);
    // Wave crests.
    const r = rng(11);
    ctx.strokeStyle = 'rgba(200,230,240,0.18)'; ctx.lineWidth = 2;
    for (let i = 0; i < (W * H) / 9000; i++) {
      const wx = r() * W, wy = r() * H, len = 20 + r() * 30;
      ctx.beginPath(); ctx.moveTo(wx, wy); ctx.quadraticCurveTo(wx + len / 2, wy - 5, wx + len, wy); ctx.stroke();
    }
    // The hull: a pointed bow at the end away from the bridge, a rounded stern, a wake behind it.
    const deck = map.rooms?.find((q) => q.type === 'courtyard');
    const bridge = map.rooms?.find((q) => q.type === 'bridge');
    if (deck) {
      const x0 = deck.x - 8, y0 = deck.y - 8, x1 = deck.x + deck.w + 8, y1 = deck.y + deck.h + 8, my = (y0 + y1) / 2;
      const bowEast = !bridge || bridge.x + bridge.w / 2 < (x0 + x1) / 2;
      const B = Math.min(220, (y1 - y0) * 0.45, (bowEast ? W - x1 : x0) - 40) * (bowEast ? 1 : -1), S = 50 * (bowEast ? -1 : 1);
      const bowX = bowEast ? x1 : x0, sternX = bowEast ? x0 : x1;
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath(); ctx.moveTo(sternX, y0 + 20); ctx.lineTo(sternX + S * 5, my - 90); ctx.lineTo(sternX + S * 5, my + 90); ctx.lineTo(sternX, y1 - 20); ctx.fill();
      ctx.fillStyle = '#2c2f33';
      ctx.beginPath();
      ctx.moveTo(sternX, y0 - 10);
      ctx.lineTo(bowX, y0 - 10);
      ctx.quadraticCurveTo(bowX + B * 0.7, y0, bowX + B, my);
      ctx.quadraticCurveTo(bowX + B * 0.7, y1, bowX, y1 + 10);
      ctx.lineTo(sternX, y1 + 10);
      ctx.quadraticCurveTo(sternX + S, my, sternX, y0 - 10);
      ctx.fill();
      ctx.strokeStyle = '#8a2c24'; ctx.lineWidth = 6; ctx.stroke();
      // The bow deck out past the hull walls.
      ctx.fillStyle = '#7b3a2c';
      ctx.beginPath(); ctx.moveTo(bowX, y0 + 6); ctx.quadraticCurveTo(bowX + B * 0.6, y0 + 14, bowX + B * 0.86, my); ctx.quadraticCurveTo(bowX + B * 0.6, y1 - 14, bowX, y1 - 6); ctx.fill();
    }
    return true;
  }
  if (map.outdoor === 'rock') {
    ctx.fillStyle = '#2a2826'; ctx.fillRect(0, 0, W, H);
    blobs(ctx, 0, 0, W, H, (W * H) / 20000, 'rgba(90,80,70,0.12)', 80, 3);
    speckle(ctx, 0, 0, W, H, 20, 4, 'rgba(255,240,220,0.08)', 'rgba(0,0,0,0.3)');
    // Tunnel mouths: dark where the tracks run into the rock.
    for (const t of map.rooms?.filter((q) => q.type === 'track') ?? []) {
      ctx.fillStyle = '#0c0c0c';
      ctx.fillRect(t.x - 40, t.y - 6, 40, t.h + 12);
      ctx.fillRect(t.x + t.w, t.y - 6, 40, t.h + 12);
    }
    return true;
  }
  if (map.outdoor === 'jungle') {
    ctx.fillStyle = '#2f4a22'; ctx.fillRect(0, 0, W, H);
    blobs(ctx, 0, 0, W, H, (W * H) / 15000, 'rgba(20,40,10,0.25)', 120, 3);
    blobs(ctx, 0, 0, W, H, (W * H) / 25000, 'rgba(90,120,50,0.15)', 90, 4);
    // The clearing: trampled red earth round the house and sheds.
    const clearing = (x: number, y: number, w: number, h: number, pad: number) => {
      ctx.fillStyle = 'rgba(122,84,52,0.85)';
      ctx.beginPath(); ctx.roundRect(x - pad, y - pad, w + pad * 2, h + pad * 2, pad); ctx.fill();
    };
    for (const r of map.indoor) clearing(r.x, r.y, r.w, r.h, 130);
    for (const l of map.rooms?.filter((q) => q.type === 'lab') ?? []) clearing(l.x, l.y, l.w, l.h, 50);
    // A dirt track from one side of the map to the other.
    const cy = map.indoor[0] ? map.indoor[0].y + map.indoor[0].h / 2 : H / 2;
    ctx.strokeStyle = 'rgba(122,84,52,0.85)'; ctx.lineWidth = 110;
    ctx.beginPath(); ctx.moveTo(0, map.spawns[0]?.y ?? cy); ctx.bezierCurveTo(W * 0.3, cy + 40, W * 0.7, cy - 40, W, map.spawns[1]?.y ?? cy); ctx.stroke();
    speckle(ctx, 0, 0, W, H, 24, 5, 'rgba(200,170,120,0.14)', 'rgba(10,25,5,0.3)');
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- props

/** Props on the new maps. Returns false for names it doesn't know. */
export function drawNewProp(ctx: Ctx, b: Block, seed: number): boolean {
  const r = rng(seed * 17 + 3);
  const horizontal = b.w >= b.h;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const L = Math.max(b.w, b.h), S = Math.min(b.w, b.h);
  const fill = (x: number, y: number, w: number, h: number, c: string, stroke = 'rgba(0,0,0,0.45)', rad = 2) => {
    ctx.fillStyle = c; ctx.beginPath(); ctx.roundRect(x, y, w, h, rad); ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  };
  const circle = (x: number, y: number, rad: number, c: string, stroke?: string) => {
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  };
  /** Draw in a frame where the block runs along +x, centred on the origin. */
  const along = (draw: () => void) => {
    ctx.save(); ctx.translate(cx, cy); if (!horizontal) ctx.rotate(Math.PI / 2); draw(); ctx.restore();
  };
  const bevel = () => {
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(b.x, b.y, b.w, 1.5); ctx.fillRect(b.x, b.y, 1.5, b.h);
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(b.x, b.y + b.h - 1.5, b.w, 1.5); ctx.fillRect(b.x + b.w - 1.5, b.y, 1.5, b.h);
  };

  switch (b.name) {
    // --- walls
    case 'embassy wall': {
      ctx.fillStyle = '#d8cdb4'; ctx.fillRect(b.x, b.y, b.w, b.h);
      speckle(ctx, b.x, b.y, b.w, b.h, 20, seed, 'rgba(255,255,255,0.25)', 'rgba(90,75,50,0.15)');
      // Stone coping and pillars every so often.
      ctx.strokeStyle = 'rgba(110,95,70,0.5)'; ctx.lineWidth = 1;
      ctx.strokeRect(b.x + 2, b.y + 2, b.w - 4, b.h - 4);
      ctx.fillStyle = '#c2b597';
      for (let t = 0; t < L; t += 120) {
        if (horizontal) ctx.fillRect(b.x + t, b.y - 2, 14, b.h + 4); else ctx.fillRect(b.x - 2, b.y + t, b.w + 4, 14);
      }
      bevel();
      return true;
    }
    case 'hull': case 'bulkhead': case 'train': {
      const base = b.name === 'hull' ? '#3a3d41' : b.name === 'train' ? '#a9b2ba' : '#7d8388';
      ctx.fillStyle = base; ctx.fillRect(b.x, b.y, b.w, b.h);
      if (b.name === 'train') {
        ctx.fillStyle = '#2b5aa6';
        if (horizontal) ctx.fillRect(b.x, cy - 2, b.w, 4); else ctx.fillRect(cx - 2, b.y, 4, b.h);
      } else {
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        for (let t = 6; t < L; t += 14) { if (horizontal) circle(b.x + t, cy, 1.4, 'rgba(0,0,0,0.4)'); else circle(cx, b.y + t, 1.4, 'rgba(0,0,0,0.4)'); }
        if (b.name === 'hull') { ctx.fillStyle = 'rgba(180,60,40,0.35)'; if (horizontal) ctx.fillRect(b.x, b.y, b.w, 3); else ctx.fillRect(b.x, b.y, 3, b.h); }
      }
      bevel();
      return true;
    }
    // --- windows and fences
    case 'bars': {
      ctx.fillStyle = 'rgba(20,20,20,0.25)'; ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = '#5b6066';
      if (horizontal) { ctx.fillRect(b.x, cy - 1.5, b.w, 3); for (let t = b.x + 3; t < b.x + b.w; t += 7) ctx.fillRect(t, b.y, 2.5, b.h); }
      else { ctx.fillRect(cx - 1.5, b.y, 3, b.h); for (let t = b.y + 3; t < b.y + b.h; t += 7) ctx.fillRect(b.x, t, b.w, 2.5); }
      return true;
    }
    case 'chain fence': {
      ctx.fillStyle = 'rgba(150,160,160,0.3)'; ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = 'rgba(215,220,220,0.75)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let t = 0; t < L; t += 6) {
        if (horizontal) { ctx.moveTo(b.x + t, b.y); ctx.lineTo(b.x + t + S, b.y + S); ctx.moveTo(b.x + t + S, b.y); ctx.lineTo(b.x + t, b.y + S); }
        else { ctx.moveTo(b.x, b.y + t); ctx.lineTo(b.x + S, b.y + t + S); ctx.moveTo(b.x + S, b.y + t); ctx.lineTo(b.x, b.y + t + S); }
      }
      ctx.stroke();
      ctx.fillStyle = '#6b7175';
      for (let t = 0; t <= L - 6; t += 60) { if (horizontal) circle(b.x + t + 3, cy, 4, '#6b7175'); else circle(cx, b.y + t + 3, 4, '#6b7175'); }
      // Razor wire on top.
      ctx.strokeStyle = 'rgba(210,210,210,0.6)'; ctx.beginPath();
      for (let t = 0; t < L; t += 8) { if (horizontal) ctx.arc(b.x + t + 4, cy, 3.5, 0, Math.PI * 2); else ctx.arc(cx, b.y + t + 4, 3.5, 0, Math.PI * 2); }
      ctx.stroke();
      return true;
    }
    case 'porthole': {
      ctx.fillStyle = '#7d8388'; ctx.fillRect(b.x, b.y, b.w, b.h);
      circle(cx, cy, S * 0.9, '#9ccbe0', '#2c2f33');
      return true;
    }
    // --- embassy
    case 'fountain': {
      const R = S / 2;
      circle(cx, cy, R, '#cfc6b0', 'rgba(0,0,0,0.4)');
      circle(cx, cy, R - 7, '#4f8fb0');
      ctx.strokeStyle = 'rgba(230,245,255,0.5)'; ctx.lineWidth = 1.5;
      for (const k of [0.3, 0.55, 0.8]) { ctx.beginPath(); ctx.arc(cx, cy, (R - 7) * k, 0, Math.PI * 2); ctx.stroke(); }
      circle(cx, cy, R * 0.22, '#cfc6b0', 'rgba(0,0,0,0.4)');
      return true;
    }
    case 'flagpole': case 'flag stand': {
      circle(cx, cy, S / 2, b.name === 'flagpole' ? '#9aa0a6' : '#6a4a2a', 'rgba(0,0,0,0.5)');
      // The flag hangs off to one side.
      ctx.fillStyle = ['#b22234', '#1f4fa0', '#f2f2f2', '#2f8a3a'][seed % 4];
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + 22, cy + 4); ctx.lineTo(cx + 18, cy + 14); ctx.lineTo(cx, cy + 8); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.stroke();
      circle(cx, cy, 3, '#d4af4a');
      return true;
    }
    case 'hedge': {
      fill(b.x, b.y, b.w, b.h, '#2f5a26', 'rgba(10,30,5,0.6)', S / 2);
      const n = Math.max(2, Math.round(L / 18));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        circle(horizontal ? b.x + b.w * t : cx + (r() - 0.5) * 4, horizontal ? cy + (r() - 0.5) * 4 : b.y + b.h * t, S * 0.42, i % 2 ? '#3d7030' : '#36662b');
      }
      return true;
    }
    case 'archive shelves': case 'wine rack': case 'bookshelf': {
      const wine = b.name === 'wine rack', books = b.name === 'bookshelf';
      fill(b.x, b.y, b.w, b.h, wine ? '#4a3020' : books ? '#5a3a22' : '#7d8388');
      along(() => {
        const hl = L / 2, hs = S / 2;
        if (wine) {
          for (let t = -hl + 5; t < hl - 4; t += 7) for (const s of [-hs / 2, hs / 2]) circle(t, s, 2.4, r() < 0.5 ? '#2a5a2a' : '#5a1a20');
        } else if (books) {
          for (let t = -hl + 2; t < hl - 2;) {
            const bw = 3 + r() * 4;
            ctx.fillStyle = ['#7a2a22', '#2a4a6a', '#3a5a2a', '#8a6a2a', '#4a2a4a', '#c0a070'][Math.floor(r() * 6)];
            ctx.fillRect(t, -hs + 2, bw - 0.6, S - 4);
            t += bw;
          }
        } else {
          for (let t = -hl + 4; t < hl - 10; t += 14) { ctx.fillStyle = r() < 0.5 ? '#c9b48a' : '#b9a27a'; ctx.fillRect(t, -hs + 3, 12, S - 6); }
        }
      });
      bevel();
      return true;
    }
    case 'shredder': fill(b.x, b.y, b.w, b.h, '#2f3236'); ctx.fillStyle = '#111'; ctx.fillRect(b.x + 4, cy - 1, b.w - 8, 2); return true;
    // --- ship
    case 'winch': {
      fill(b.x, b.y, b.w, b.h, '#4a6a3a');
      along(() => { fill(-L / 2 + 8, -S / 2 + 10, L - 16, S - 20, '#7a7f84'); ctx.strokeStyle = 'rgba(40,30,20,0.7)'; ctx.lineWidth = 2; for (let t = -L / 2 + 12; t < L / 2 - 10; t += 4) { ctx.beginPath(); ctx.moveTo(t, -S / 2 + 10); ctx.lineTo(t, S / 2 - 10); ctx.stroke(); } });
      return true;
    }
    case 'bollard': circle(cx - S * 0.18, cy, S * 0.3, '#2c2f33', 'rgba(255,255,255,0.2)'); circle(cx + S * 0.18, cy, S * 0.3, '#2c2f33', 'rgba(255,255,255,0.2)'); return true;
    case 'rope coil': {
      ctx.strokeStyle = '#b89a60'; ctx.lineWidth = 3;
      for (let k = S / 2 - 3; k > 4; k -= 4) { ctx.beginPath(); ctx.arc(cx, cy, k, 0, Math.PI * 2); ctx.stroke(); }
      return true;
    }
    case 'life raft': fill(b.x, b.y, b.w, b.h, '#e8e4da', 'rgba(0,0,0,0.5)', S / 2); ctx.fillStyle = '#d04a1a'; ctx.fillRect(b.x + 2, cy - 4, b.w - 4, 8); return true;
    case 'hatch': {
      fill(b.x, b.y, b.w, b.h, '#2f5a7a');
      ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1.5;
      for (let t = 1; t < 4; t++) { ctx.beginPath(); if (horizontal) { ctx.moveTo(b.x + (b.w * t) / 4, b.y); ctx.lineTo(b.x + (b.w * t) / 4, b.y + b.h); } else { ctx.moveTo(b.x, b.y + (b.h * t) / 4); ctx.lineTo(b.x + b.w, b.y + (b.h * t) / 4); } ctx.stroke(); }
      bevel();
      return true;
    }
    case 'engine': {
      fill(b.x, b.y, b.w, b.h, '#4d5a4a');
      along(() => { for (let t = -L / 2 + 12; t < L / 2 - 8; t += 18) { circle(t, -S / 4, 6, '#7a8578', 'rgba(0,0,0,0.5)'); circle(t, S / 4, 6, '#7a8578', 'rgba(0,0,0,0.5)'); } });
      bevel();
      return true;
    }
    case 'pipes': {
      along(() => { for (const [o, c] of [[-S / 4, '#8a6a3a'], [S / 4, '#6a7378']] as [number, string][]) { ctx.fillStyle = c; ctx.fillRect(-L / 2, o - S / 5, L, (S * 2) / 5); ctx.fillStyle = 'rgba(255,255,255,0.2)'; ctx.fillRect(-L / 2, o - S / 5, L, 1.5); } });
      return true;
    }
    case 'helm console': case 'control desk': case 'monitors': case 'switchgear': {
      fill(b.x, b.y, b.w, b.h, '#30353a');
      along(() => {
        for (let t = -L / 2 + 6; t < L / 2 - 10; t += 16) {
          ctx.fillStyle = r() < 0.5 ? '#3b6f8f' : '#2f8f5a';
          ctx.fillRect(t, -S / 2 + 4, 11, Math.min(9, S / 2));
          circle(t + 5, S / 2 - 6, 1.6, r() < 0.5 ? '#e04030' : '#e0c030');
        }
      });
      return true;
    }
    case 'chart table': fill(b.x, b.y, b.w, b.h, '#6a5038'); fill(b.x + 5, b.y + 5, b.w - 10, b.h - 10, '#d9d0b4', 'rgba(0,0,0,0.25)', 1); return true;
    case 'bunk': {
      fill(b.x, b.y, b.w, b.h, '#5c6066');
      fill(b.x + 3, b.y + 3, b.w - 6, b.h - 6, ['#4a5a7a', '#6a6a5a', '#7a4a3a'][seed % 3], 'rgba(0,0,0,0.3)');
      along(() => fill(-L / 2 + 5, -S / 2 + 6, 16, S - 12, '#e6e2d8', 'rgba(0,0,0,0.25)', 3));
      return true;
    }
    // --- subway
    case 'turnstiles': {
      fill(b.x, b.y, b.w, b.h, '#9aa0a6');
      for (let t = 0; t < L; t += 28) { if (horizontal) circle(b.x + t + 14, cy, 5, '#4a5056'); else circle(cx, b.y + t + 14, 5, '#4a5056'); }
      return true;
    }
    case 'ticket machine': case 'vending machine': {
      fill(b.x, b.y, b.w, b.h, b.name === 'ticket machine' ? '#2b5aa6' : '#a62b2b');
      fill(b.x + 5, b.y + 5, b.w - 10, Math.min(b.h - 10, 14), '#9ccbe0', 'rgba(0,0,0,0.3)', 1);
      bevel();
      return true;
    }
    case 'trash can': circle(cx, cy, S / 2, '#3a3f44', 'rgba(0,0,0,0.6)'); circle(cx, cy, S / 2 - 4, '#23272b'); return true;
    case 'cable drum': circle(cx, cy, S / 2, '#7a5a34', 'rgba(0,0,0,0.5)'); circle(cx, cy, S / 2 - 6, '#2b2b2b'); circle(cx, cy, 5, '#7a5a34'); return true;
    // --- prison
    case 'toilet': circle(cx, cy, S / 2, '#c8ccd0', 'rgba(0,0,0,0.5)'); circle(cx, cy, S / 2 - 5, '#8a9aa4'); return true;
    case 'steel table': case 'picnic table': case 'mess table': {
      const steel = b.name !== 'picnic table';
      fill(b.x, b.y, b.w, b.h, steel ? '#9aa1a8' : '#8a6a44');
      // Stools / benches either side.
      ctx.fillStyle = steel ? '#6a7178' : '#6a4a2a';
      if (horizontal) { ctx.fillRect(b.x + 6, b.y - 1, b.w - 12, 7); ctx.fillRect(b.x + 6, b.y + b.h - 6, b.w - 12, 7); }
      else { ctx.fillRect(b.x - 1, b.y + 6, 7, b.h - 12); ctx.fillRect(b.x + b.w - 6, b.y + 6, 7, b.h - 12); }
      bevel();
      return true;
    }
    case 'hoop': circle(cx, cy, S / 2, '#555b60'); ctx.strokeStyle = '#e06020'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(cx + S / 2 + 6, cy, 7, 0, Math.PI * 2); ctx.stroke(); return true;
    case 'weights': {
      fill(b.x, b.y, b.w, b.h, '#2f3236');
      along(() => { ctx.fillStyle = '#b0b4b8'; ctx.fillRect(-L / 2 + 4, -1.5, L - 8, 3); circle(-L / 2 + 8, 0, S / 2 - 3, '#1a1a1a'); circle(L / 2 - 8, 0, S / 2 - 3, '#1a1a1a'); });
      return true;
    }
    case 'prison bus': {
      fill(b.x, b.y, b.w, b.h, '#e8e4da', 'rgba(0,0,0,0.5)', 6);
      along(() => { ctx.fillStyle = '#2a2a2a'; ctx.fillRect(-L / 2 + 6, -S / 2 + 3, 14, S - 6); ctx.fillStyle = '#1f4fa0'; ctx.fillRect(-L / 2 + 24, -2, L - 30, 4); ctx.fillStyle = 'rgba(0,0,0,0.25)'; for (let t = -L / 2 + 30; t < L / 2 - 10; t += 30) ctx.fillRect(t, -S / 2 + 4, 16, S - 8); });
      return true;
    }
    case 'searchlight': circle(cx, cy, S / 2, '#3a3f44', 'rgba(0,0,0,0.6)'); circle(cx, cy, S / 2 - 6, '#f2efd8'); return true;
    case 'shower stalls': {
      fill(b.x, b.y, b.w, b.h, '#b8c4c8');
      const n = Math.max(2, Math.round(L / 40));
      for (let i = 1; i < n; i++) { ctx.fillStyle = '#7a8a90'; if (horizontal) ctx.fillRect(b.x + (b.w * i) / n - 1, b.y, 2, b.h); else ctx.fillRect(b.x, b.y + (b.h * i) / n - 1, b.w, 2); }
      return true;
    }
    case 'laundry cart': fill(b.x, b.y, b.w, b.h, '#6a7178'); fill(b.x + 4, b.y + 4, b.w - 8, b.h - 8, '#e6e2d8', 'rgba(0,0,0,0.2)', 4); return true;
    case 'tv stand': fill(b.x, b.y, b.w, b.h, '#3a2f26'); along(() => fill(-L / 2 + 6, -S / 2 + 3, L - 12, 6, '#111')); return true;
    // --- mansion
    case 'pool': {
      fill(b.x, b.y, b.w, b.h, '#e8e2d2', 'rgba(0,0,0,0.3)', 6);
      fill(b.x + 6, b.y + 6, b.w - 12, b.h - 12, '#3fa6c8', 'rgba(20,60,90,0.6)', 4);
      ctx.strokeStyle = 'rgba(230,250,255,0.35)'; ctx.lineWidth = 2;
      for (let i = 0; i < (b.w * b.h) / 1500; i++) {
        const wx = b.x + 12 + r() * (b.w - 30), wy = b.y + 12 + r() * (b.h - 24);
        ctx.beginPath(); ctx.moveTo(wx, wy); ctx.quadraticCurveTo(wx + 6, wy - 3, wx + 12, wy); ctx.stroke();
      }
      // Lane line and a ladder.
      ctx.fillStyle = 'rgba(20,60,110,0.5)';
      if (horizontal) ctx.fillRect(b.x + 14, cy - 2, b.w - 28, 4); else ctx.fillRect(cx - 2, b.y + 14, 4, b.h - 28);
      return true;
    }
    case 'lounger': fill(b.x, b.y, b.w, b.h, '#f2f2ee'); along(() => { ctx.fillStyle = '#2b7ab0'; for (let t = -L / 2 + 4; t < L / 2 - 4; t += 8) ctx.fillRect(t, -S / 2 + 3, 4, S - 6); }); return true;
    case 'statue': circle(cx, cy, S / 2, '#d8d4cc', 'rgba(0,0,0,0.4)'); circle(cx, cy, S / 4, '#ecebe6'); return true;
    case 'piano': fill(b.x, b.y, b.w, b.h, '#151515', 'rgba(255,255,255,0.2)', 8); along(() => { ctx.fillStyle = '#f2f2ee'; ctx.fillRect(-L / 2 + 8, S / 2 - 10, L - 16, 7); ctx.fillStyle = '#111'; for (let t = -L / 2 + 10; t < L / 2 - 10; t += 5) ctx.fillRect(t, S / 2 - 10, 2, 4); }); return true;
    case 'fireplace': fill(b.x, b.y, b.w, b.h, '#8a7a6a'); along(() => { fill(-L / 4, -S / 2 + 4, L / 2, S - 8, '#1a1210'); circle(0, 0, 4, '#e07a20'); }); return true;
    case 'globe': circle(cx, cy, S / 2, '#6a4a2a'); circle(cx, cy, S / 2 - 4, '#3f7aa6'); circle(cx - 3, cy - 2, 4, '#6a9a4a'); return true;
    case 'wine barrels': case 'drum': case 'mixing vat': {
      const color = b.name === 'drum' ? ['#2b5aa6', '#a62b2b', '#4a6a3a'][seed % 3] : b.name === 'mixing vat' ? '#9aa0a6' : '#7a5232';
      circle(cx, cy, S / 2, color, 'rgba(0,0,0,0.55)');
      ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(cx, cy, S / 2 - 4, 0, Math.PI * 2); ctx.stroke();
      if (b.name === 'mixing vat') circle(cx, cy, S / 2 - 7, '#d8d6cc');
      else circle(cx + S * 0.18, cy - S * 0.18, 2.5, 'rgba(0,0,0,0.5)');
      return true;
    }
    // --- cartel
    case 'post': fill(b.x, b.y, b.w, b.h, '#6a4a2a', 'rgba(0,0,0,0.6)', 1); return true;
    case 'lab table': {
      fill(b.x, b.y, b.w, b.h, '#8a8e92');
      // Trays of white powder and a few tubs.
      along(() => {
        for (let t = -L / 2 + 6; t < L / 2 - 20; t += 26) { fill(t, -S / 2 + 6, 20, S - 12, '#3a3a3a', 'rgba(0,0,0,0.3)', 1); fill(t + 2, -S / 2 + 8, 16, S - 16, '#eeeeea', '', 1); }
      });
      bevel();
      return true;
    }
    case 'drying rack': {
      fill(b.x, b.y, b.w, b.h, '#5a5f64');
      along(() => { for (let t = -L / 2 + 4; t < L / 2 - 8; t += 12) fill(t, -S / 2 + 4, 9, S - 8, '#f2f0ea', 'rgba(0,0,0,0.25)', 1); });
      return true;
    }
    case 'generator': fill(b.x, b.y, b.w, b.h, '#c9a43a'); fill(b.x + 5, b.y + 5, b.w - 10, b.h - 10, '#2a2a2a', 'rgba(0,0,0,0.3)', 1); circle(cx, cy, 5, '#555'); bevel(); return true;
    case 'cash pallet': {
      fill(b.x, b.y, b.w, b.h, '#8a6a44');
      for (let yy = b.y + 4; yy < b.y + b.h - 8; yy += 10) for (let xx = b.x + 4; xx < b.x + b.w - 12; xx += 16) fill(xx, yy, 14, 8, '#5a8a4a', 'rgba(0,0,0,0.3)', 1);
      return true;
    }
    case 'packages': {
      for (let yy = b.y; yy < b.y + b.h - 6; yy += 14) for (let xx = b.x; xx < b.x + b.w - 8; xx += 20) fill(xx + 1, yy + 1, 18, 12, '#d8c49a', 'rgba(60,40,10,0.5)', 2);
      return true;
    }
  }
  return false;
}

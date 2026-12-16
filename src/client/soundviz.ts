import { HEAR_RANGE, type SoundEvent, type SoundKind } from '../sim/sound';
import { SUPPRESSED_RANGE } from '../sim/attachments';

/**
 * Sound on screen: shows which way sounds are coming from, for players who play without sound or
 * without directional (stereo) audio. It only uses the sound events the server already sends you,
 * which are exactly the ones you could hear (sim/sound.ts HEAR_RANGE, suppressed shots only up close),
 * so it never gives away more than your ears would.
 *
 * Three looks (style): 'halo' = a ring around you that lights up, 'edge' = markers on the screen edge,
 * 'ripple' = sonar-like arcs spreading out from you.
 */

export type SoundVizStyle = 'off' | 'halo' | 'edge' | 'ripple';

type Group = 'gun' | 'blast' | 'step' | 'door' | 'gear' | 'break' | 'alarm';
const GROUP: Record<SoundKind, Group> = {
  shot: 'gun', dry: 'gear',
  frag: 'blast', flash: 'blast', breach: 'blast', bomb: 'blast',
  step: 'step',
  dooropen: 'door', doorclose: 'door', doorshut: 'door', barricade: 'door',
  reload: 'gear', magin: 'gear', shell: 'gear', pump: 'gear', swap: 'gear', plant: 'gear', throw: 'gear',
  bounce: 'gear', gadget: 'gear', smoke: 'gear', knife: 'gear',
  impact: 'break', splinter: 'break', glass: 'break', hit: 'break', death: 'break',
  alarm: 'alarm',
};
const COLOR: Record<Group, string> = {
  gun: '#ff5a48', blast: '#ff5a48', step: '#f4f1e8', door: '#f4f1e8', gear: '#ffc24d', break: '#c9cdd4', alarm: '#ffc24d',
};
const LIFE: Record<Group, number> = { gun: 2.2, blast: 2.6, step: 1.3, door: 1.6, gear: 1.4, break: 1.4, alarm: 2.4 };

interface Heard { key: string; group: Group; x: number; y: number; born: number; loud: number; muffled: boolean }

export interface Listener { x: number; y: number }

class SoundViz {
  private heard: Heard[] = [];
  private seen = -1;

  reset(): void { this.heard.length = 0; this.seen = -1; }

  /** Feed the sounds from the latest server update. ignore = you and your teammates (their noise isn't a threat). */
  ingest(events: SoundEvent[], ears: Listener, ignore: (src: number) => boolean, occluded: (x: number, y: number) => boolean): void {
    const now = performance.now() / 1000;
    for (const e of events) {
      if (e.id <= this.seen) continue;
      this.seen = Math.max(this.seen, e.id);
      if (e.src >= 0 && ignore(e.src)) continue;
      const group = GROUP[e.k];
      const range = e.sup ? SUPPRESSED_RANGE : HEAR_RANGE[e.k] === Infinity ? 2400 : HEAR_RANGE[e.k];
      const d = Math.hypot(e.x - ears.x, e.y - ears.y);
      const loud = Math.max(0.15, Math.min(1, 1 - d / range)) * (e.k === 'step' ? 0.5 + 0.5 * (e.q ?? 1) : 1);
      // One marker per noisy thing: a new footstep from the same person moves their marker instead of adding one.
      const key = `${e.src}:${group}`;
      const old = e.src >= 0 ? this.heard.find((h) => h.key === key) : undefined;
      const entry: Heard = { key, group, x: e.x, y: e.y, born: now, loud, muffled: occluded(e.x, e.y) };
      if (old) Object.assign(old, entry); else this.heard.push(entry);
    }
    this.heard = this.heard.filter((h) => now - h.born < LIFE[h.group]);
    if (this.heard.length > 24) this.heard.splice(0, this.heard.length - 24);
  }

  /** Draw in screen space. me = where you are on screen; ears = where you are in the world. */
  draw(ctx: CanvasRenderingContext2D, style: SoundVizStyle, me: { x: number; y: number }, ears: Listener, w: number, h: number, scale: number): void {
    if (style === 'off' || !this.heard.length) return;
    const now = performance.now() / 1000;
    ctx.save();
    if (style === 'halo') drawHalo(ctx, this.heard, me, ears, now, scale);
    else if (style === 'edge') drawEdge(ctx, this.heard, me, ears, now, w, h);
    else drawRipple(ctx, this.heard, me, ears, now, scale);
    ctx.restore();
  }
}

export const soundViz = new SoundViz();

function fade(h: Heard, now: number): number {
  const t = (now - h.born) / LIFE[h.group];
  return t < 0.75 ? 1 : Math.max(0, 1 - (t - 0.75) / 0.25);
}
function angleTo(h: Heard, ears: Listener): number { return Math.atan2(h.y - ears.y, h.x - ears.x); }

/** A: a thin ring around your character; the part facing a sound lights up, with an icon just outside. */
function drawHalo(ctx: CanvasRenderingContext2D, heard: Heard[], me: { x: number; y: number }, ears: Listener, now: number, scale: number): void {
  const R = Math.max(84, 62 * scale);
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(244, 241, 232, 0.16)';
  ctx.lineWidth = 2;
  ctx.setLineDash([3, 9]);
  ctx.beginPath(); ctx.arc(me.x, me.y, R, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  for (const h of heard) {
    const a = angleTo(h, ears), f = fade(h, now), spread = (10 + 26 * h.loud) * Math.PI / 180;
    ctx.globalAlpha = f * (h.muffled ? 0.65 : 1);
    ctx.strokeStyle = COLOR[h.group];
    ctx.shadowColor = COLOR[h.group]; ctx.shadowBlur = 8;
    ctx.lineWidth = 2.5 + 4.5 * h.loud;
    if (h.muffled) ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.arc(me.x, me.y, R, a - spread / 2, a + spread / 2); ctx.stroke();
    ctx.setLineDash([]); ctx.shadowBlur = 0;
    const ix = me.x + Math.cos(a) * (R + 22), iy = me.y + Math.sin(a) * (R + 22);
    chip(ctx, ix, iy, 12, h);
  }
}

/** B: markers pinned to the edge of the screen in the sound's direction, with an icon, an arrow
 *  pointing out, and 1-3 bars for how close it is. */
function drawEdge(ctx: CanvasRenderingContext2D, heard: Heard[], me: { x: number; y: number }, ears: Listener, now: number, w: number, h: number): void {
  const pad = 46, top = 120, bottom = 110; // stay clear of the mode banner and the HUD strip
  for (const s of heard) {
    const a = angleTo(s, ears), dx = Math.cos(a), dy = Math.sin(a);
    // Where the ray from you toward the sound leaves the (inset) screen.
    const tx = dx > 0 ? (w - pad - me.x) / dx : dx < 0 ? (pad - me.x) / dx : Infinity;
    const ty = dy > 0 ? (h - bottom - me.y) / dy : dy < 0 ? (top - me.y) / dy : Infinity;
    const t = Math.min(tx, ty), x = me.x + dx * t, y = me.y + dy * t;
    const f = fade(s, now);
    ctx.globalAlpha = f * (s.muffled ? 0.7 : 1);
    // Plate.
    ctx.fillStyle = 'rgba(14, 16, 20, 0.78)';
    ctx.strokeStyle = COLOR[s.group]; ctx.lineWidth = 2;
    roundRect(ctx, x - 22, y - 22, 44, 44, 9); ctx.fill();
    if (s.muffled) ctx.setLineDash([4, 3]);
    ctx.stroke(); ctx.setLineDash([]);
    icon(ctx, s.group, x, y - 4, 11, COLOR[s.group]);
    // Closeness bars under the icon.
    const bars = s.loud > 0.66 ? 3 : s.loud > 0.33 ? 2 : 1;
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < bars ? COLOR[s.group] : 'rgba(255,255,255,0.18)';
      ctx.fillRect(x - 10 + i * 7.5, y + 12, 5, 3);
    }
    // Arrow out toward the sound.
    const ax = x + dx * 31, ay = y + dy * 31;
    ctx.fillStyle = COLOR[s.group];
    ctx.beginPath();
    ctx.moveTo(ax + dx * 8, ay + dy * 8);
    ctx.lineTo(ax - dy * 7, ay + dx * 7);
    ctx.lineTo(ax + dy * 7, ay - dx * 7);
    ctx.closePath(); ctx.fill();
  }
}

/** C: sonar arcs spreading out from you toward each sound: closer sounds start nearer to you and are
 *  wider and bolder. Gunfire and blasts ring three times, everything else twice. */
function drawRipple(ctx: CanvasRenderingContext2D, heard: Heard[], me: { x: number; y: number }, ears: Listener, now: number, scale: number): void {
  const base = Math.max(70, 55 * scale);
  ctx.lineCap = 'round';
  for (const h of heard) {
    const a = angleTo(h, ears), age = now - h.born, f = fade(h, now);
    const r0 = base + 120 * (1 - h.loud) + 40 * Math.min(1, age / 0.6);
    const spread = (24 + 34 * h.loud) * Math.PI / 180;
    const rings = h.group === 'gun' || h.group === 'blast' ? 3 : 2;
    ctx.strokeStyle = COLOR[h.group];
    for (let i = 0; i < rings; i++) {
      ctx.globalAlpha = f * (1 - i * 0.3) * (h.muffled ? 0.6 : 0.95);
      ctx.lineWidth = (1.5 + 3.5 * h.loud) * (1 - i * 0.2);
      if (h.muffled) ctx.setLineDash([2, 6]);
      const r = r0 + i * 11, s = spread * (1 + i * 0.15);
      ctx.beginPath(); ctx.arc(me.x, me.y, r, a - s / 2, a + s / 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = f * (h.muffled ? 0.7 : 1);
    const ir = r0 + rings * 11 + 14;
    icon(ctx, h.group, me.x + Math.cos(a) * ir, me.y + Math.sin(a) * ir, 8, COLOR[h.group]);
  }
}

function chip(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, h: Heard): void {
  ctx.fillStyle = 'rgba(14, 16, 20, 0.8)';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = COLOR[h.group]; ctx.lineWidth = 1.5;
  if (h.muffled) ctx.setLineDash([3, 3]);
  ctx.stroke(); ctx.setLineDash([]);
  icon(ctx, h.group, x, y, r * 0.62, COLOR[h.group]);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** Tiny glyphs, s = half size. */
function icon(ctx: CanvasRenderingContext2D, g: Group, x: number, y: number, s: number, color: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.4, s * 0.18); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (g === 'gun' || g === 'blast') {
    // Burst: spiky star (bigger, filled for explosions).
    const n = g === 'blast' ? 10 : 8, inner = g === 'blast' ? 0.45 : 0.35;
    ctx.beginPath();
    for (let i = 0; i < n * 2; i++) {
      const r = (i % 2 ? inner : 1) * s, a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
      i ? ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r) : ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    if (g === 'blast') ctx.fill(); else ctx.stroke();
    if (g === 'gun') { ctx.beginPath(); ctx.arc(0, 0, s * 0.18, 0, Math.PI * 2); ctx.fill(); }
  } else if (g === 'step') {
    // Two footprints.
    for (const [fx, fy, rot] of [[-0.35, 0.2, -0.2], [0.35, -0.25, 0.2]] as const) {
      ctx.beginPath(); ctx.ellipse(fx * s, fy * s, s * 0.26, s * 0.5, rot, 0, Math.PI * 2); ctx.fill();
    }
  } else if (g === 'door') {
    // Door leaf and its swing.
    ctx.beginPath(); ctx.moveTo(-s * 0.7, s * 0.7); ctx.lineTo(-s * 0.7, -s * 0.7); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-s * 0.7, s * 0.7); ctx.lineTo(s * 0.7, s * 0.7); ctx.stroke();
    ctx.setLineDash([2, 2]);
    ctx.beginPath(); ctx.arc(-s * 0.7, s * 0.7, s * 1.4, -Math.PI / 2, 0); ctx.stroke();
    ctx.setLineDash([]);
  } else if (g === 'gear') {
    // A magazine.
    ctx.beginPath(); ctx.moveTo(-s * 0.35, -s * 0.8); ctx.lineTo(s * 0.25, -s * 0.8); ctx.lineTo(s * 0.5, s * 0.8); ctx.lineTo(-s * 0.1, s * 0.8); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-s * 0.2, -s * 0.3); ctx.lineTo(s * 0.3, -s * 0.3); ctx.stroke();
  } else if (g === 'break') {
    // Shards.
    for (const [a, b, c, d] of [[-0.8, -0.2, -0.2, -0.8], [0.1, -0.7, 0.8, 0], [-0.5, 0.8, 0.4, 0.4]] as const) {
      ctx.beginPath(); ctx.moveTo(a * s, b * s); ctx.lineTo(c * s, d * s); ctx.stroke();
    }
  } else {
    // Alarm: a dot with sound waves either side.
    ctx.beginPath(); ctx.arc(0, 0, s * 0.25, 0, Math.PI * 2); ctx.fill();
    for (const sgn of [-1, 1]) { ctx.beginPath(); ctx.arc(0, 0, s * 0.7, sgn > 0 ? -0.8 : Math.PI - 0.8, sgn > 0 ? 0.8 : Math.PI + 0.8); ctx.stroke(); }
  }
  ctx.restore();
}

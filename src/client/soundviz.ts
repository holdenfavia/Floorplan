import { HEAR_RANGE, type SoundEvent, type SoundKind } from '../sim/sound';
import { SUPPRESSED_RANGE } from '../sim/attachments';

/**
 * Sound on screen: shows which way sounds are coming from, for players who play without sound or
 * without directional (stereo) audio. It only uses the sound events the server already sends you,
 * which are exactly the ones you could hear (sim/sound.ts HEAR_RANGE, suppressed shots only up close),
 * so it never gives away more than your ears would.
 *
 * The look: a faint ring around you; the part facing a sound lights up, with a small icon just outside.
 * Red = gunfire and explosions, white = footsteps and doors, amber = reloads and gear. Dashed = behind a wall.
 * Everything is kept see-through so it never hides the map. Turned on in Settings > Audio.
 */

type Group = 'gun' | 'blast' | 'step' | 'door' | 'gear' | 'break' | 'alarm';
const GROUP: Record<SoundKind, Group> = {
  shot: 'gun', dry: 'gear',
  frag: 'blast', flash: 'blast', breach: 'blast', bomb: 'blast',
  step: 'step',
  dooropen: 'door', doorclose: 'door', doorshut: 'door', kick: 'door', barricade: 'door',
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
      this.add(e, ears, occluded, now);
    }
    this.heard = this.heard.filter((h) => now - h.born < LIFE[h.group]);
    if (this.heard.length > 24) this.heard.splice(0, this.heard.length - 24);
  }

  /** One sound you heard. */
  add(e: SoundEvent, ears: Listener, occluded: (x: number, y: number) => boolean, now = performance.now() / 1000): void {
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

  /** Draw in screen space. me = where you are on screen; ears = where you are in the world. */
  draw(ctx: CanvasRenderingContext2D, me: { x: number; y: number }, ears: Listener, scale: number): void {
    if (!this.heard.length) return;
    ctx.save();
    drawHalo(ctx, this.heard, me, ears, performance.now() / 1000, scale);
    ctx.restore();
  }

  /** For tests. */
  active(): readonly Heard[] { return this.heard; }
}

export const soundViz = new SoundViz();

function fade(h: Heard, now: number): number {
  const t = (now - h.born) / LIFE[h.group];
  return t < 0.75 ? 1 : Math.max(0, 1 - (t - 0.75) / 0.25);
}
function angleTo(h: Heard, ears: Listener): number { return Math.atan2(h.y - ears.y, h.x - ears.x); }

/** A thin ring around your character; the part facing a sound lights up, with an icon just outside. */
function drawHalo(ctx: CanvasRenderingContext2D, heard: Heard[], me: { x: number; y: number }, ears: Listener, now: number, scale: number): void {
  const R = Math.max(84, 62 * scale);
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(244, 241, 232, 0.08)';
  ctx.lineWidth = 2;
  ctx.setLineDash([3, 9]);
  ctx.beginPath(); ctx.arc(me.x, me.y, R, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  for (const h of heard) {
    const a = angleTo(h, ears), f = fade(h, now), spread = (10 + 26 * h.loud) * Math.PI / 180;
    ctx.globalAlpha = f * (h.muffled ? 0.35 : 0.55); // see-through: never blocks the view
    ctx.strokeStyle = COLOR[h.group];
        ctx.lineWidth = 2 + 3.5 * h.loud;
    if (h.muffled) ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.arc(me.x, me.y, R, a - spread / 2, a + spread / 2); ctx.stroke();
    ctx.setLineDash([]);
    const ix = me.x + Math.cos(a) * (R + 22), iy = me.y + Math.sin(a) * (R + 22);
    chip(ctx, ix, iy, 12, h);
  }
}

function chip(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, h: Heard): void {
  ctx.fillStyle = 'rgba(14, 16, 20, 0.35)';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = COLOR[h.group]; ctx.lineWidth = 1.5;
  if (h.muffled) ctx.setLineDash([3, 3]);
  ctx.stroke(); ctx.setLineDash([]);
  icon(ctx, h.group, x, y, r * 0.62, COLOR[h.group]);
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

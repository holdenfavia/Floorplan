import type { Player } from '../sim/game';
import { PLAYER } from '../sim/tuning';
import type { View } from './render';

/**
 * Range tools on the training range: times how fast you react.
 *
 * Reaction time = from the moment a range-tool bot shows up on your screen (it pops up, steps out
 * from behind a wall, or walks into view) to the moment your first bullet hits it. Both moments are
 * measured right here in your browser, so your ping doesn't count against you: the clock starts on
 * the frame the bot is first drawn, and stops on the frame you pull the trigger for the shot that
 * hits (your own shots are drawn the instant you fire, before the server answers).
 *
 * If your browser's guess says you missed but the server says you hit (or the other way round), the
 * server wins, still timed from when you fired.
 *
 * Only the first hit on each appearance counts. If a bot leaves your screen and comes back, or a
 * paper target pops back up, that's a fresh appearance.
 */

const BEST_KEY = 'floorplan-reaction-best';
const RECENT = 10; // how many recent times the panel lists

interface Seen { since: number; done: boolean; goneAt: number | null }
interface Popup { x: number; y: number; ms: number; at: number }
interface Shot { x2: number; y2: number; shot: number; pellet: number; local?: boolean }

const GRACE = 600; // ms a bot is still "being timed" after it drops or leaves your screen (the server's word on a hit can lag behind)

export class ReactionTimer {
  /** Your recent reaction times, newest last, in milliseconds. */
  readonly times: number[] = [];
  /** Best ever in this browser (ms), or 0 if none yet. */
  bestEver = Number(localStorage.getItem(BEST_KEY)) || 0;
  private readonly seen = new Map<number, Seen>();
  private readonly popups: Popup[] = [];
  private readonly fired = new Map<number, number>(); // your shot number -> when you pulled the trigger
  private readonly checked = new Set<string>(); // shots already looked at (again once the server confirms them)
  private lastShot = 0;
  private total = 0;
  private count = 0;
  private sessionBest = 0;

  get last(): number { return this.times[this.times.length - 1] ?? 0; }
  get average(): number { return this.count ? this.total / this.count : 0; }
  get best(): number { return this.sessionBest; }
  get hits(): number { return this.count; }

  reset(): void {
    this.times.length = 0;
    this.total = this.count = this.sessionBest = 0;
    this.lastShot = 0;
    this.seen.clear();
    this.popups.length = 0;
    this.fired.clear();
    this.checked.clear();
  }

  /** Right after each of your inputs: note when each new shot of yours was fired. */
  fire(now: number, shots: Shot[]): void {
    for (const s of shots) {
      if (s.shot <= this.lastShot) continue;
      this.fired.set(s.shot, now);
    }
    for (const s of shots) this.lastShot = Math.max(this.lastShot, s.shot);
    // Forget old shots.
    for (const [n, at] of this.fired) if (now - at > 3000) { this.fired.delete(n); for (let i = 0; i < 20; i++) { this.checked.delete(`${n}:${i}:l`); this.checked.delete(`${n}:${i}:s`); } }
  }

  /** Every frame: note which range-tool bots are on your screen, and which of your shots hit one.
   *  A shot is looked at twice: when your browser fires it, and again when the server says where it really went. */
  frame(now: number, players: Player[], tools: number[], v: View, shots: Shot[]): void {
    const halfW = v.w / 2 / v.scale, halfH = v.h / 2 / v.scale;
    const ids = new Set(tools);
    for (const s of shots) {
      const at = this.fired.get(s.shot);
      const key = `${s.shot}:${s.pellet}:${s.local ? 'l' : 's'}`;
      if (at === undefined || this.checked.has(key)) continue;
      this.checked.add(key);
      for (const [id, seen] of this.seen) {
        if (seen.done || at < seen.since || (seen.goneAt !== null && at > seen.goneAt)) continue;
        const p = players.find((o) => o.id === id);
        if (!p || Math.hypot(p.x - s.x2, p.y - s.y2) > PLAYER.radius + 6) continue;
        seen.done = true;
        this.record(at - seen.since, p.x, p.y, now);
        break;
      }
    }
    for (const id of [...this.seen.keys()]) if (!ids.has(id)) this.seen.delete(id);
    for (const id of ids) {
      const p = players.find((o) => o.id === id);
      const onScreen = !!p && p.alive && Math.abs(p.x - v.camX) < halfW && Math.abs(p.y - v.camY) < halfH;
      const seen = this.seen.get(id);
      if (onScreen) {
        if (!seen || seen.goneAt !== null) this.seen.set(id, { since: now, done: false, goneAt: null }); // a fresh appearance
      } else if (seen) {
        if (seen.goneAt === null) seen.goneAt = now;
        else if (now - seen.goneAt > GRACE) this.seen.delete(id);
      }
    }
  }

  private record(ms: number, x: number, y: number, now: number): void {
    ms = Math.round(ms);
    this.times.push(ms);
    if (this.times.length > RECENT) this.times.shift();
    this.total += ms;
    this.count++;
    if (!this.sessionBest || ms < this.sessionBest) this.sessionBest = ms;
    if (!this.bestEver || ms < this.bestEver) {
      this.bestEver = ms;
      try { localStorage.setItem(BEST_KEY, String(ms)); } catch { /* private mode */ }
    }
    this.popups.push({ x, y, ms, at: now });
  }

  /** The reaction box (top centre, under the training line) and a time floating over each hit bot. */
  draw(ctx: CanvasRenderingContext2D, v: View, now: number, below: number, active: boolean): void {
    // Floating "0.41 s" over bots you just hit.
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      const age = (now - p.at) / 1000;
      if (age > 1.2) { this.popups.splice(i, 1); continue; }
      const sx = v.x + v.w / 2 + (p.x - v.camX) * v.scale;
      const sy = v.y + v.h / 2 + (p.y - v.camY) * v.scale - 34 - age * 30;
      ctx.save();
      ctx.globalAlpha = Math.min(1, (1.2 - age) * 3);
      ctx.font = '700 18px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      const text = seconds(p.ms);
      ctx.strokeText(text, sx, sy);
      ctx.fillStyle = p.ms === this.sessionBest ? '#7dff9a' : '#fff';
      ctx.fillText(text, sx, sy);
      ctx.restore();
    }
    if (!this.count && !active) return;
    const line = this.count
      ? `Reaction  ${seconds(this.last)}     avg ${seconds(this.average)}     best ${seconds(this.sessionBest)}     ${this.count} ${this.count === 1 ? 'hit' : 'hits'}`
      : 'Reaction  shoot a range bot to time yourself';
    ctx.save();
    ctx.font = '600 15px system-ui, sans-serif';
    const w = ctx.measureText(line).width + 28;
    const y = v.y + below;
    ctx.fillStyle = 'rgba(12,14,18,0.55)';
    ctx.beginPath(); ctx.roundRect(v.x + v.w / 2 - w / 2, y, w, 28, 6); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(line, v.x + v.w / 2, y + 14);
    ctx.restore();
  }
}

export function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(2)} s`;
}

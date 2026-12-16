import { CALLOUTS, markLife, MARKS_PER_PLAYER, wheelSlot, type Mark } from '../sim/marks';

/**
 * Pings and quick callouts on your screen.
 * - Your team's marks: a pin on the floor with a short label ("Door", "Enemy", "Stack up"...) and who
 *   placed it. Marks off the edge of the screen sit on the edge with an arrow pointing to them.
 *   Gold = yours, cyan = a teammate's, red = an enemy mark (anyone's).
 * - The callout wheel: hold the callout key, point at a slice, let go. Let go in the middle to cancel.
 */

interface Shown extends Mark { born: number }

const MINE = '255,210,77', MATE = '95,212,255', ENEMY = '255,90,72';
const LABEL: Record<Mark['kind'], string> = { spot: 'Here', enemy: 'Enemy', door: 'Door' };

export const WHEEL_RADIUS = 118;
const WHEEL_DEAD = 26;

class Marks {
  private list: Shown[] = [];

  reset(): void { this.list.length = 0; }

  add(m: Mark, now = performance.now() / 1000): void {
    // One mark of a kind per spot: re-pinging the same door just refreshes it.
    this.list = this.list.filter((o) => !(o.by === m.by && Math.hypot(o.x - m.x, o.y - m.y) < 20));
    const mine = this.list.filter((o) => o.by === m.by);
    if (mine.length >= MARKS_PER_PLAYER) this.list.splice(this.list.indexOf(mine[0]), 1);
    this.list.push({ ...m, born: now });
  }

  /** Marks still up, for tests. */
  active(now = performance.now() / 1000): readonly Shown[] {
    this.list = this.list.filter((m) => now - m.born < markLife(m));
    return this.list;
  }

  /** Draw every mark. toScreen: world to screen. me: your player id. w/h: screen size. */
  draw(ctx: CanvasRenderingContext2D, toScreen: (x: number, y: number) => { x: number; y: number }, me: number, w: number, h: number, scale: number): void {
    const now = performance.now() / 1000;
    const list = this.active(now);
    if (!list.length) return;
    ctx.save();
    for (const m of list) {
      const age = now - m.born, life = markLife(m);
      const fade = Math.min(1, (life - age) / 0.8, age / 0.08);
      const rgb = m.kind === 'enemy' ? ENEMY : m.by === me ? MINE : MATE;
      const label = m.call >= 0 ? CALLOUTS[m.call].text : LABEL[m.kind];
      const s = toScreen(m.x, m.y);
      const pad = 30;
      const on = s.x >= pad && s.x <= w - pad && s.y >= pad + 20 && s.y <= h - pad;
      if (on) drawPin(ctx, s.x, s.y, rgb, label, m.by === me ? '' : m.name, age, fade, scale, m.kind);
      else drawEdge(ctx, s.x, s.y, w, h, rgb, label, fade);
    }
    ctx.restore();
  }
}

export const marks = new Marks();

function pill(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, sub: string, rgb: string, a: number): void {
  ctx.font = '700 12px system-ui, sans-serif';
  const tw = ctx.measureText(text.toUpperCase()).width;
  ctx.font = '500 10px system-ui, sans-serif';
  const sw = sub ? ctx.measureText(sub).width + 8 : 0;
  const bw = tw + sw + 14, bh = 18;
  ctx.fillStyle = `rgba(14,16,20,${0.72 * a})`;
  ctx.strokeStyle = `rgba(${rgb},${0.9 * a})`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x - bw / 2, y - bh / 2, bw, bh, 9);
  ctx.fill();
  ctx.stroke();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.fillStyle = `rgba(${rgb},${a})`;
  ctx.fillText(text.toUpperCase(), x - bw / 2 + 7, y + 0.5);
  if (sub) {
    ctx.font = '500 10px system-ui, sans-serif';
    ctx.fillStyle = `rgba(230,232,236,${0.75 * a})`;
    ctx.fillText(sub, x - bw / 2 + 7 + tw + 8, y + 0.5);
  }
}

function drawPin(ctx: CanvasRenderingContext2D, x: number, y: number, rgb: string, label: string, who: string, age: number, a: number, scale: number, kind: Mark['kind']): void {
  // A pulse when it lands, so you notice it.
  if (age < 0.7) {
    const t = age / 0.7;
    ctx.strokeStyle = `rgba(${rgb},${(1 - t) * 0.8 * a})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, (10 + 40 * t) * Math.max(0.7, scale), 0, Math.PI * 2);
    ctx.stroke();
  }
  // A ring on the floor where it is.
  const r = (kind === 'door' ? 14 : 10) * Math.max(0.7, scale);
  ctx.strokeStyle = `rgba(${rgb},${0.85 * a})`;
  ctx.fillStyle = `rgba(${rgb},${0.18 * a})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // A pin standing up from it, with the label on top.
  const top = y - r - 16;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x, top);
  ctx.stroke();
  ctx.fillStyle = `rgba(${rgb},${a})`;
  ctx.beginPath();
  ctx.moveTo(x, top - 7); ctx.lineTo(x + 6, top); ctx.lineTo(x, top + 7); ctx.lineTo(x - 6, top);
  ctx.closePath();
  ctx.fill();
  pill(ctx, x, top - 19, label, who, rgb, a);
}

function pillWidth(ctx: CanvasRenderingContext2D, text: string): number {
  ctx.font = '700 12px system-ui, sans-serif';
  return ctx.measureText(text.toUpperCase()).width + 14;
}

function drawEdge(ctx: CanvasRenderingContext2D, sx: number, sy: number, w: number, h: number, rgb: string, label: string, a: number): void {
  // Slide it along the line from the screen's middle until it touches the edge (kept above the HUD strip).
  const left = 30, right = w - 30, top = 44, bottom = h - 92;
  const cx = w / 2, cy = (top + bottom) / 2, dx = sx - cx, dy = sy - cy;
  const k = Math.min((dx > 0 ? right - cx : cx - left) / Math.abs(dx || 1e-6), (dy > 0 ? bottom - cy : cy - top) / Math.abs(dy || 1e-6));
  const x = cx + dx * k, y = cy + dy * k, ang = Math.atan2(dy, dx);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.fillStyle = `rgba(${rgb},${a})`;
  ctx.beginPath();
  ctx.moveTo(16, 0); ctx.lineTo(4, -8); ctx.lineTo(4, 8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = `rgba(${rgb},${0.22 * a})`;
  ctx.strokeStyle = `rgba(${rgb},${0.9 * a})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Label beside it, on the side facing the middle of the screen, so it never runs off the edge.
  const bw = pillWidth(ctx, label);
  const side = Math.abs(dx) * (bottom - top) > Math.abs(dy) * (right - left); // on the left or right edge
  const lx = side ? x - Math.sign(dx) * (bw / 2 + 14) : Math.min(Math.max(x, bw / 2 + 6), w - bw / 2 - 6);
  const ly = side ? y : y - Math.sign(dy) * 22;
  pill(ctx, lx, ly, label, '', rgb, a);
}

/** The callout wheel, centred on (cx, cy), with the slice under the pointer lit up. */
export function drawWheel(ctx: CanvasRenderingContext2D, cx: number, cy: number, px: number, py: number): void {
  const n = CALLOUTS.length, pick = wheelSlot(px - cx, py - cy, WHEEL_DEAD), R = WHEEL_RADIUS, r = WHEEL_DEAD;
  const step = (2 * Math.PI) / n;
  ctx.save();
  for (let i = 0; i < n; i++) {
    const mid = -Math.PI / 2 + i * step, a0 = mid - step / 2 + 0.02, a1 = mid + step / 2 - 0.02;
    const on = i === pick, rgb = CALLOUTS[i].kind === 'enemy' ? ENEMY : MINE;
    ctx.beginPath();
    ctx.arc(cx, cy, R, a0, a1);
    ctx.arc(cx, cy, r + 4, a1, a0, true);
    ctx.closePath();
    ctx.fillStyle = on ? `rgba(${rgb},0.35)` : 'rgba(14,16,20,0.62)';
    ctx.strokeStyle = on ? `rgba(${rgb},0.95)` : 'rgba(255,255,255,0.18)';
    ctx.lineWidth = on ? 2 : 1;
    ctx.fill();
    ctx.stroke();
    const tr = (R + r) / 2 + 6;
    ctx.font = `${on ? 700 : 600} 12px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = on ? '#fff' : 'rgba(235,237,240,0.85)';
    const words = CALLOUTS[i].text.split(' ');
    const tx = cx + Math.cos(mid) * tr, ty = cy + Math.sin(mid) * tr;
    if (words.length > 1) { ctx.fillText(words[0], tx, ty - 7); ctx.fillText(words.slice(1).join(' '), tx, ty + 7); }
    else ctx.fillText(words[0], tx, ty);
  }
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = pick < 0 ? 'rgba(255,255,255,0.22)' : 'rgba(14,16,20,0.6)';
  ctx.fill();
  ctx.font = '600 10px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(235,237,240,0.8)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(pick < 0 ? 'Cancel' : '', cx, cy);
  ctx.restore();
}

export const WHEEL_DEAD_ZONE = WHEEL_DEAD;

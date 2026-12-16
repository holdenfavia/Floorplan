import type { KillcamFrame } from '../sim/killcam';
import { weaponName } from './modehud';

const RED = '#ff5a4d';
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/** Thin horizontal lines laid over the replay, like an old monitor. Made once, then tiled. */
let scanlines: CanvasPattern | null = null;
function scanlinePattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (scanlines) return scanlines;
  const c = document.createElement('canvas');
  c.width = 4; c.height = 3;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(0,0,0,0.16)';
  g.fillRect(0, 2, 4, 1);
  scanlines = ctx.createPattern(c, 'repeat');
  return scanlines;
}

/** Faint red hazard stripes for the frame around the replay. Made once, then tiled. */
let stripes: CanvasPattern | null = null;
function stripePattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (stripes) return stripes;
  const c = document.createElement('canvas');
  c.width = 16; c.height = 16;
  const g = c.getContext('2d')!;
  g.strokeStyle = 'rgba(255,90,77,0.07)';
  g.lineWidth = 4;
  for (const o of [-16, 0, 16]) { g.beginPath(); g.moveTo(o, 16); g.lineTo(o + 16, 0); g.stroke(); }
  stripes = ctx.createPattern(c, 'repeat');
  return stripes;
}

/** "-00:01.4" before the kill, "+00:00.3" after. */
function timecode(t: number): string {
  const sign = t < 0 ? '-' : '+';
  const a = Math.abs(t);
  const s = Math.floor(a), tenth = Math.floor((a - s) * 10);
  return `${sign}00:${String(s).padStart(2, '0')}.${tenth}`;
}

/** The killcam's frame around the replay: a dark striped border with red corner brackets, a REC
 *  header with a countdown to the kill, who got you and with what along the bottom, a progress bar
 *  with the moment of the kill marked, scanlines over the picture, and a marker over the killer.
 *  fade: 0..1 of black still over the picture as the replay comes in out of the blackout. */
export function drawKillcam(ctx: CanvasRenderingContext2D, k: KillcamFrame, killerAt: { x: number; y: number }, w: number, h: number, fade = 0): void {
  const touch = matchMedia('(pointer: coarse)').matches;
  const now = performance.now() / 1000;
  const sinceKill = k.time - k.killTime;
  ctx.save();

  // Marker over the killer (their name is already drawn under it).
  ctx.fillStyle = RED;
  ctx.beginPath();
  ctx.moveTo(killerAt.x, killerAt.y - 36);
  ctx.lineTo(killerAt.x - 7, killerAt.y - 47);
  ctx.lineTo(killerAt.x + 7, killerAt.y - 47);
  ctx.closePath();
  ctx.fill();

  // The picture: scanlines, darker edges, and a red pulse the moment you go down.
  const lines = scanlinePattern(ctx);
  if (lines) { ctx.fillStyle = lines; ctx.fillRect(0, 0, w, h); }
  const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.7);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.5)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);
  const hit = sinceKill >= 0 && sinceKill < 0.45 ? 1 - sinceKill / 0.45 : 0;
  if (hit > 0) { ctx.fillStyle = `rgba(255,40,30,${0.22 * hit})`; ctx.fillRect(0, 0, w, h); }

  // The window the replay shows through, inside a striped border.
  const side = Math.round(Math.min(Math.max(Math.min(w, h) * 0.035, 10), 28));
  const top = touch ? 44 : 52, bottom = touch ? 58 : 68;
  const x0 = side, y0 = top, x1 = w - side, y1 = h - bottom;
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.rect(x0, y0, x1 - x0, y1 - y0);
  ctx.fillStyle = 'rgba(9,10,13,0.97)';
  ctx.fill('evenodd');
  const st = stripePattern(ctx);
  if (st) { ctx.fillStyle = st; ctx.fill('evenodd'); }

  // Thin red edge, heavier corner brackets, and centre ticks.
  ctx.strokeStyle = hit > 0 ? `rgba(255,90,77,${0.45 + 0.55 * hit})` : 'rgba(255,90,77,0.45)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1);
  ctx.strokeStyle = RED;
  ctx.lineWidth = 4;
  ctx.lineCap = 'square';
  const arm = Math.min(28, (x1 - x0) / 6);
  for (const [cx, cy, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * arm, cy + dy * 2);
    ctx.lineTo(cx + dx * 2, cy + dy * 2);
    ctx.lineTo(cx + dx * 2, cy + dy * arm);
    ctx.stroke();
  }
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,90,77,0.7)';
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  ctx.beginPath();
  ctx.moveTo(mx, y0); ctx.lineTo(mx, y0 + 8);
  ctx.moveTo(mx, y1); ctx.lineTo(mx, y1 - 8);
  ctx.moveTo(x0, my); ctx.lineTo(x0 + 8, my);
  ctx.moveTo(x1, my); ctx.lineTo(x1 - 8, my);
  ctx.stroke();

  // Header: blinking REC dot + KILLCAM on the left, countdown to the kill on the right.
  ctx.textBaseline = 'middle';
  const hy = y0 / 2 + 1;
  if (Math.floor(now * 1.6) % 2 === 0) {
    ctx.fillStyle = RED;
    ctx.beginPath(); ctx.arc(x0 + 8, hy, 5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fff';
  ctx.font = `800 15px system-ui, sans-serif`;
  ctx.letterSpacing = '4px';
  ctx.fillText('KILLCAM', x0 + 22, hy);
  const kw = ctx.measureText('KILLCAM').width;
  ctx.letterSpacing = '2px';
  ctx.font = `600 11px ${MONO}`;
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.fillText('REPLAY', x0 + 22 + kw + 10, hy + 1);
  ctx.textAlign = 'right';
  ctx.font = `700 15px ${MONO}`;
  ctx.letterSpacing = '1px';
  ctx.fillStyle = sinceKill >= 0 ? RED : 'rgba(255,255,255,0.85)';
  ctx.fillText(timecode(sinceKill), x1, hy);

  // Progress along the bottom edge of the window, with the kill marked.
  const pw = x1 - x0;
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(x0, y1 + 4, pw, 3);
  ctx.fillStyle = RED;
  ctx.fillRect(x0, y1 + 4, pw * Math.min(Math.max(k.progress, 0), 1), 3);
  const killX = x0 + pw * k.killAt;
  ctx.fillStyle = '#fff';
  ctx.fillRect(killX - 1, y1 + 1, 2, 9);

  // Footer: who got you and with what, and how to skip.
  const fy = y1 + 4 + (bottom - 4) / 2 + 2;
  const gun = weaponName(k.weapon);
  ctx.textAlign = 'left';
  ctx.letterSpacing = '3px';
  ctx.font = `700 11px system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  const label = 'ELIMINATED BY';
  ctx.fillText(label, x0, fy);
  let x = x0 + ctx.measureText(label).width + 10;
  ctx.letterSpacing = '0px';
  ctx.font = `800 ${touch ? 17 : 20}px system-ui, sans-serif`;
  ctx.fillStyle = RED;
  ctx.fillText(k.killerName.toUpperCase(), x, fy);
  x += ctx.measureText(k.killerName.toUpperCase()).width + 12;
  if (gun) {
    ctx.font = `600 ${touch ? 13 : 15}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText(`/  ${gun}`, x, fy);
  }
  ctx.textAlign = 'right';
  ctx.font = `600 12px system-ui, sans-serif`;
  ctx.letterSpacing = '1px';
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillText(`${touch ? 'TAP' : 'CLICK'} TO SKIP`, x1, fy);
  ctx.letterSpacing = '0px';

  // Coming in out of the blackout.
  if (fade > 0) { ctx.fillStyle = `rgba(0,0,0,${Math.min(fade, 1)})`; ctx.fillRect(0, 0, w, h); }
  ctx.restore();
}

/** The screen right after you go down: a quick bright pop that falls to black, then black. */
export function drawBlackout(ctx: CanvasRenderingContext2D, since: number, w: number, h: number): void {
  ctx.save();
  ctx.fillStyle = '#000';
  ctx.globalAlpha = Math.min(since / 0.12, 1);
  ctx.fillRect(0, 0, w, h);
  if (since < 0.18) {
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(255,235,230,${0.55 * (1 - since / 0.18)})`;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}

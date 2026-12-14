import type { KillcamFrame } from '../sim/killcam';
import { weaponName } from './modehud';

/** The killcam's frame around the replay: darkened edges, a marker over the killer, a card with
 *  who got you and with what, how far through the replay is, and how to skip it. */
export function drawKillcam(ctx: CanvasRenderingContext2D, k: KillcamFrame, killerAt: { x: number; y: number }, w: number, h: number): void {
  const touch = matchMedia('(pointer: coarse)').matches;
  ctx.save();

  // Darker edges, like an old camera, so it's clear this isn't live.
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Marker over the killer (their name is already drawn under it).
  ctx.fillStyle = '#ff5a4d';
  ctx.beginPath();
  ctx.moveTo(killerAt.x, killerAt.y - 36);
  ctx.lineTo(killerAt.x - 7, killerAt.y - 47);
  ctx.lineTo(killerAt.x + 7, killerAt.y - 47);
  ctx.closePath();
  ctx.fill();

  // Card under the mode strip: KILLCAM chip, who and what, progress, skip.
  const gun = weaponName(k.weapon);
  const line = `${k.killerName} got you${gun ? ` with the ${gun}` : ''}`;
  ctx.font = '700 12px system-ui, sans-serif';
  const chipW = ctx.measureText('KILLCAM').width + 16;
  ctx.font = '600 16px system-ui, sans-serif';
  const lineW = ctx.measureText(line).width;
  const cw = Math.max(chipW + 10 + lineW, 220) + 32, ch = 62;
  const cx = w / 2 - cw / 2, cy = 98;
  ctx.fillStyle = 'rgba(12,14,18,0.72)';
  ctx.beginPath(); ctx.roundRect(cx, cy, cw, ch, 6); ctx.fill();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  let x = w / 2 - (chipW + 10 + lineW) / 2;
  ctx.fillStyle = '#d93a2f';
  ctx.beginPath(); ctx.roundRect(x, cy + 9, chipW, 20, 3); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.fillText('KILLCAM', x + 8, cy + 19.5);
  x += chipW + 10;
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillText(line, x, cy + 19.5);
  const pw = cw - 32, px = cx + 16, py = cy + 38;
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(px, py, pw, 2);
  ctx.fillStyle = '#ff5a4d';
  ctx.fillRect(px, py, pw * Math.min(Math.max(k.progress, 0), 1), 2);
  ctx.textAlign = 'center';
  ctx.font = '11px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.fillText(`${touch ? 'Tap' : 'Click'} to skip`, w / 2, py + 12);
  ctx.restore();
}

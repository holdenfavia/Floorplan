import { drawMapPreview } from './art';
import type { Game, Player } from '../sim/game';
import type { MapDef } from '../sim/map';
import { clock, outsideZone, type Zone } from '../sim/royale';
import { ROYALE } from '../sim/modes';
import { key } from './keybinds';

/**
 * Battle royale on screen: the police cordon over the town (with the next circle it's closing to),
 * a small map in the corner, the big town map while you hold M, an arrow to safety when you're outside,
 * and where your squad placed.
 */

type Ctx = CanvasRenderingContext2D;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const CORDON = '#ff5a3c';
const MINE = '#4d8cff';
const TAU = Math.PI * 2;

/** In the world, over the fog: everything outside the cordon tinted red, its edge, and the next circle. */
export function drawZoneWorld(ctx: Ctx, game: Game): void {
  const z = game.objective.zone;
  if (!z) return;
  const { width: W, height: H } = game.map;
  ctx.save();
  // Outside: a red haze (a big rectangle with the circle cut out).
  ctx.beginPath();
  ctx.rect(-2000, -2000, W + 4000, H + 4000);
  ctx.arc(z.x, z.y, Math.max(1, z.r), 0, TAU, true);
  ctx.fillStyle = 'rgba(255, 60, 40, 0.16)';
  ctx.fill('evenodd');
  // The cordon line: police tape yellow and red, moving a little.
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(255, 70, 45, 0.75)';
  ctx.beginPath(); ctx.arc(z.x, z.y, Math.max(1, z.r), 0, TAU); ctx.stroke();
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(255, 220, 80, 0.9)';
  ctx.setLineDash([28, 22]);
  ctx.lineDashOffset = -(game.time * 30) % 50;
  ctx.beginPath(); ctx.arc(z.x, z.y, Math.max(1, z.r), 0, TAU); ctx.stroke();
  // Where it's closing to.
  if (z.nr < z.r - 1) {
    ctx.setLineDash([18, 16]);
    ctx.lineDashOffset = 0;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath(); ctx.arc(z.nx, z.ny, Math.max(1, z.nr), 0, TAU); ctx.stroke();
  }
  ctx.restore();
}

/** "CORDON CLOSES 0:45" or "CLOSING 0:20": what the cordon is doing, for the top panel. */
export function zoneClock(z: Zone, now: number): { text: string; urgent: boolean } {
  const last = z.phase >= ROYALE.phases.length - 1 && now >= z.doneAt;
  if (last) return { text: 'FINAL CIRCLE', urgent: true };
  if (now < z.shrinkAt) return { text: `CLOSES IN ${clock(z.shrinkAt - now)}`, urgent: z.shrinkAt - now < 15 };
  return { text: `CLOSING ${clock(z.doneAt - now)}`, urgent: true };
}

/** The goal line under the top panel. */
export function zoneGoal(game: Game, me: Player): string {
  const z = game.objective.zone;
  if (!z) return '';
  const solo = (game.rules.squad ?? 1) <= 1;
  const left = solo ? `${z.alive} left` : `${z.squads} squads left  ·  ${z.alive} players`;
  const outside = me.alive && outsideZone(z, me.x, me.y);
  return outside ? `Outside the cordon! Get inside (-${z.dps} health a second)` : left;
}

/** Your squad's place once it's out (or won), else 0. */
export function myPlace(z: Zone, team: number): number {
  for (let i = 0; i + 1 < z.places.length; i += 2) if (z.places[i] === team) return z.places[i + 1];
  return 0;
}

// ---------------------------------------------------------------- maps

let picture: { map: MapDef; canvas: HTMLCanvasElement } | null = null;

/** The whole town drawn small, once per map. */
function townPicture(map: MapDef): HTMLCanvasElement {
  if (picture?.map !== map) {
    const canvas = document.createElement('canvas');
    const long = 900;
    canvas.width = map.width >= map.height ? long : Math.round((long * map.width) / map.height);
    canvas.height = map.width >= map.height ? Math.round((long * map.height) / map.width) : long;
    drawMapPreview(canvas, map);
    picture = { map, canvas };
  }
  return picture.canvas;
}

interface Mate { x: number; y: number; aim: number; you: boolean }

/** The town map in a box at (x, y), w x h: the town, the cordon, the next circle, you and your squad. */
function drawTownMap(ctx: Ctx, game: Game, mates: Mate[], x: number, y: number, w: number, h: number, big: boolean): void {
  const map = game.baseMap;
  const z = game.objective.zone;
  const s = Math.min(w / map.width, h / map.height);
  const ox = x + (w - map.width * s) / 2, oy = y + (h - map.height * s) / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(10, 12, 16, 0.75)';
  ctx.beginPath(); ctx.roundRect(x - 6, y - 6, w + 12, h + 12, 8); ctx.fill();
  ctx.globalAlpha = 0.85;
  ctx.drawImage(townPicture(map), ox, oy, map.width * s, map.height * s);
  ctx.globalAlpha = 1;
  ctx.beginPath(); ctx.rect(ox, oy, map.width * s, map.height * s); ctx.clip();
  if (z) {
    ctx.beginPath();
    ctx.rect(ox, oy, map.width * s, map.height * s);
    ctx.arc(ox + z.x * s, oy + z.y * s, Math.max(1, z.r * s), 0, TAU, true);
    ctx.fillStyle = 'rgba(255, 50, 30, 0.28)';
    ctx.fill('evenodd');
    ctx.lineWidth = big ? 3 : 2;
    ctx.strokeStyle = CORDON;
    ctx.beginPath(); ctx.arc(ox + z.x * s, oy + z.y * s, Math.max(1, z.r * s), 0, TAU); ctx.stroke();
    if (z.nr < z.r - 1) {
      ctx.setLineDash(big ? [8, 6] : [4, 4]);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = big ? 2 : 1.5;
      ctx.beginPath(); ctx.arc(ox + z.nx * s, oy + z.ny * s, Math.max(1, z.nr * s), 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  for (const m of [...mates].sort((a, b) => Number(a.you) - Number(b.you))) {
    const px = ox + m.x * s, py = oy + m.y * s, r = big ? 7 : 4.5;
    ctx.fillStyle = m.you ? '#fff' : MINE;
    ctx.strokeStyle = m.you ? MINE : '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px + Math.cos(m.aim) * r * 1.8, py + Math.sin(m.aim) * r * 1.8);
    ctx.lineTo(px + Math.cos(m.aim + 2.4) * r, py + Math.sin(m.aim + 2.4) * r);
    ctx.lineTo(px + Math.cos(m.aim - 2.4) * r, py + Math.sin(m.aim - 2.4) * r);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

/** Small map in the top left corner. Returns its bottom edge. */
export function drawMiniMap(ctx: Ctx, game: Game, mates: Mate[], x: number, y: number): number {
  const map = game.baseMap;
  const w = 190, h = Math.round((w * map.height) / map.width);
  drawTownMap(ctx, game, mates, x, y, w, h, false);
  ctx.save();
  ctx.font = `600 11px ${FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.shadowColor = 'black';
  ctx.shadowBlur = 3;
  ctx.fillText(`Hold ${key('map')}: big map`, x, y + h + 8);
  ctx.restore();
  return y + h + 24;
}

/** The big town map while you hold M. */
export function drawBigMap(ctx: Ctx, game: Game, mates: Mate[], vw: number, vh: number): void {
  const map = game.baseMap;
  const w = Math.min(vw - 80, ((vh - 150) * map.width) / map.height), h = (w * map.height) / map.width;
  const x = (vw - w) / 2, y = (vh - h) / 2 + 20;
  ctx.save();
  ctx.fillStyle = 'rgba(8, 10, 14, 0.6)'; // dim the game behind
  ctx.fillRect(0, 0, vw, vh);
  ctx.restore();
  drawTownMap(ctx, game, mates, x, y, w, h, true);
  ctx.save();
  ctx.font = `700 16px ${FONT}`;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  const z = game.objective.zone;
  const title = `TOWN MAP${z ? `  ·  ${zoneClock(z, game.time).text}` : ''}`;
  const tw = ctx.measureText(title).width + 32;
  ctx.fillStyle = 'rgba(10, 12, 16, 0.95)';
  ctx.beginPath(); ctx.roundRect(vw / 2 - tw / 2, y - 44, tw, 30, 6); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillText(title, vw / 2, y - 20);
  ctx.restore();
}

/** Outside the cordon: a red arrow at the edge of the screen pointing the shortest way back in, with the distance. */
export function drawSafeArrow(ctx: Ctx, game: Game, me: Player, sx: number, sy: number, vw: number, vh: number, scale: number): void {
  const z = game.objective.zone;
  if (!z || !me.alive || !outsideZone(z, me.x, me.y)) return;
  const a = Math.atan2(z.y - me.y, z.x - me.x);
  const dist = Math.hypot(z.x - me.x, z.y - me.y) - z.r;
  const r = Math.min(vw, vh) * 0.32;
  const ax = Math.min(vw - 40, Math.max(40, sx + Math.cos(a) * r)), ay = Math.min(vh - 40, Math.max(40, sy + Math.sin(a) * r));
  const pulse = 0.75 + 0.25 * Math.sin(game.time * 8);
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(a);
  ctx.fillStyle = `rgba(255, 80, 50, ${pulse})`;
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(22, 0); ctx.lineTo(-12, -16); ctx.lineTo(-4, 0); ctx.lineTo(-12, 16); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.font = `700 13px ${FONT}`;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.shadowColor = 'black';
  ctx.shadowBlur = 4;
  ctx.fillText(`${Math.max(1, Math.round(dist / 40))} m`, ax - Math.cos(a) * 34, ay - Math.sin(a) * 34 + 4);
  ctx.restore();
  void scale;
}

/** Your squad is out (or won): a card with your place and kills. */
export function drawPlacement(ctx: Ctx, game: Game, team: number, kills: number, vw: number, vh: number): void {
  const z = game.objective.zone;
  if (!z) return;
  const place = myPlace(z, team);
  if (!place) return;
  const won = place === 1;
  const W = 300, H = 92, x = vw / 2 - W / 2, y = vh * 0.38;
  ctx.save();
  ctx.fillStyle = won ? 'rgba(40, 32, 8, 0.88)' : 'rgba(10, 12, 16, 0.85)';
  ctx.strokeStyle = won ? 'rgba(255, 210, 90, 0.8)' : 'rgba(255,255,255,0.15)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.roundRect(x, y, W, H, 10); ctx.fill(); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 34px ${FONT}`;
  ctx.fillStyle = won ? '#ffd35a' : '#fff';
  ctx.fillText(won ? 'WINNER  #1' : `#${place}`, vw / 2, y + 34);
  ctx.font = `600 13px ${FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  const solo = (game.rules.squad ?? 1) <= 1;
  const line = won ? (solo ? 'Last one standing' : 'Last squad standing') : `out of ${z.squadsTotal}${solo ? ' players' : ' squads'}`;
  ctx.fillText(`${line}  ·  ${kills} kill${kills === 1 ? '' : 's'}`, vw / 2, y + 68);
  ctx.restore();
}

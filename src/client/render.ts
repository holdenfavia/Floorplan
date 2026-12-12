import type { Game, Player } from '../sim/game';
import type { RosterEntry } from '../sim/protocol';
import { PLAYER, TEAM_NAMES } from '../sim/tuning';
import { drawWeaponHud } from './hud';
import { drawDoorArt, drawMapArt, drawPlayerArt, drawShotDecals, drawShotEffects } from './art';
import { drawBlasts, drawBlindness, drawPings, drawSmoke, drawThrownItems } from './gearart';

export interface View { x: number; y: number; w: number; h: number; scale: number; camX: number; camY: number }

const TEAM_COLORS = ['#4d8cff', '#ff8c33'];
// Fog over what you can't see: light enough to read the map, dark enough that someone could be hiding there.
const FOG = 'rgba(8, 12, 20, 0.5)';

/** World position to screen position inside a view. */
export function worldToScreen(v: View, x: number, y: number) {
  return { x: v.x + v.w / 2 + (x - v.camX) * v.scale, y: v.y + v.h / 2 + (y - v.camY) * v.scale };
}

export function screenToWorld(v: View, sx: number, sy: number) {
  return { x: (sx - v.x - v.w / 2) / v.scale + v.camX, y: (sy - v.y - v.h / 2) / v.scale + v.camY };
}

/** Draws what one player sees into their part of the screen. */
export function drawView(ctx: CanvasRenderingContext2D, game: Game, viewer: Player, v: View, hint: string): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(v.x, v.y, v.w, v.h);
  ctx.clip();
  ctx.fillStyle = '#141416';
  ctx.fillRect(v.x, v.y, v.w, v.h);

  // From here on, draw in world units.
  ctx.save();
  ctx.translate(v.x + v.w / 2, v.y + v.h / 2);
  ctx.scale(v.scale, v.scale);
  ctx.translate(-v.camX, -v.camY);
  drawMap(ctx, game);
  drawTracers(ctx, game);
  // The server only sends players this viewer can see, so draw them all.
  for (const p of game.players) drawPlayer(ctx, game, p);
  drawThrownItems(ctx, game, viewer);
  if (viewer.alive) drawFog(ctx, game, viewer, v);
  // Smoke, explosions and sensor pings show through the fog.
  drawSmoke(ctx, game);
  drawBlasts(ctx, game.blasts, game.time);
  drawPings(ctx, game.pings, game.time);
  if (viewer.alive) drawAim(ctx, game, viewer);
  ctx.restore();

  drawBlindness(ctx, viewer, v.w, v.h);
  drawHud(ctx, game, viewer, v, hint);
  ctx.restore();
}

function drawMap(ctx: CanvasRenderingContext2D, game: Game): void {
  drawMapArt(ctx, game.map);
  drawShotDecals(ctx, game.tracers, game.round);
  for (const d of game.doors) drawDoorArt(ctx, d);
}

function drawTracers(ctx: CanvasRenderingContext2D, game: Game): void {
  drawShotEffects(ctx, game.tracers, game.time);
}

function drawPlayer(ctx: CanvasRenderingContext2D, game: Game, p: Player): void {
  const r = PLAYER.radius;
  drawPlayerArt(ctx, p, game.weapon(p).id);
  if (!p.alive) return;

  // Reload / weapon switch progress ring.
  const w = game.weapon(p);
  const progress = p.reloadLeft > 0 ? 1 - p.reloadLeft / Math.max(p.reloadTotal, 0.01) : p.equipLeft > 0 ? 1 - p.equipLeft / w.equipTime : -1;
  if (progress >= 0) {
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(p.x, p.y, r + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = '13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.shadowColor = 'black';
  ctx.shadowBlur = 3;
  ctx.fillText(p.name, p.x, p.y - r - 11);
  ctx.shadowBlur = 0;
}

// The fog is drawn on a small canvas (1/FOG_SCALE size) and blurred, which feathers its edge cheaply.
const FOG_SCALE = 4;
const FOG_FEATHER = 4; // blur radius in small-canvas pixels (about 16 screen pixels)
let fogCanvas: HTMLCanvasElement | null = null;

/** Darkens everything outside the vision polygon, with a soft feathered edge. */
function drawFog(ctx: CanvasRenderingContext2D, game: Game, viewer: Player, v: View): void {
  const poly = game.visionPolygon(viewer);
  const w = Math.ceil(ctx.canvas.width / FOG_SCALE), h = Math.ceil(ctx.canvas.height / FOG_SCALE);
  if (!fogCanvas) fogCanvas = document.createElement('canvas');
  if (fogCanvas.width !== w || fogCanvas.height !== h) { fogCanvas.width = w; fogCanvas.height = h; }
  const f = fogCanvas.getContext('2d')!;
  f.setTransform(1, 0, 0, 1, 0, 0);
  f.globalCompositeOperation = 'source-over';
  f.filter = 'none';
  f.clearRect(0, 0, w, h);
  f.fillStyle = FOG;
  f.fillRect(0, 0, w, h);
  // Same world-to-pixel mapping as the main canvas, shrunk to the small canvas.
  const m = ctx.getTransform();
  f.setTransform(m.a / FOG_SCALE, m.b / FOG_SCALE, m.c / FOG_SCALE, m.d / FOG_SCALE, m.e / FOG_SCALE, m.f / FOG_SCALE);
  // Cut the vision polygon out, blurred so the edge fades.
  f.globalCompositeOperation = 'destination-out';
  f.filter = `blur(${FOG_FEATHER}px)`;
  f.beginPath();
  f.moveTo(poly[0].x, poly[0].y);
  for (const pt of poly) f.lineTo(pt.x, pt.y);
  f.closePath();
  f.fillStyle = '#000';
  f.fill();

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(fogCanvas, 0, 0, w * FOG_SCALE, h * FOG_SCALE);
  ctx.restore();
}

/** Two faint lines show the cone of fire; the circle at the crosshair is where bullets can land. */
function drawAim(ctx: CanvasRenderingContext2D, game: Game, p: Player): void {
  const spread = game.spread(p);
  const base = p.aim + p.recoil;
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const side of [-0.5, 0.5]) {
    const a = base + spread * side;
    ctx.moveTo(p.x + Math.cos(a) * 24, p.y + Math.sin(a) * 24);
    ctx.lineTo(p.x + Math.cos(a) * 180, p.y + Math.sin(a) * 180);
  }
  ctx.stroke();
  const dist = Math.max(p.aimDistance, 40);
  const cx = p.x + Math.cos(base) * dist, cy = p.y + Math.sin(base) * dist;
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(cx, cy, Math.max(3, dist * Math.tan(spread / 2)), 0, Math.PI * 2); ctx.stroke();
  circle(ctx, cx, cy, 1.5, 'rgba(255,255,255,0.9)');
}

function drawHud(ctx: CanvasRenderingContext2D, game: Game, p: Player, v: View, hint: string): void {
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.shadowColor = 'black';
  ctx.shadowBlur = 4;
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.font = '13px system-ui, sans-serif';
  hint.split('\n').forEach((line, i) => ctx.fillText(line, v.x + 14, v.y + 10 + i * 18));

  const lines = [
    `${p.name}  ·  ${TEAM_NAMES[p.team]} team`,
    ...(p.alive ? [] : ['DOWN - wait for the next round']),
    `Score   Blue ${game.scores[0]} : ${game.scores[1]} Orange   ·   Round ${game.round}`,
  ];
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = '14px system-ui, sans-serif';
  ctx.textBaseline = 'bottom';
  lines.forEach((line, i) => ctx.fillText(line, v.x + 14, v.y + v.h - 14 - (lines.length - 1 - i) * 20));
  ctx.shadowBlur = 0;
  ctx.textBaseline = 'alphabetic';

  drawWeaponHud(ctx, game, p, v.w, v.h);
}

/** Top-right list of everyone in the match, grouped by team. */
export function drawRoster(ctx: CanvasRenderingContext2D, roster: RosterEntry[], you: number, x: number, y: number): void {
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.font = '14px system-ui, sans-serif';
  ctx.shadowColor = 'black';
  ctx.shadowBlur = 4;
  let row = 0;
  for (const team of [0, 1]) {
    for (const r of roster.filter((e) => e.team === team)) {
      ctx.fillStyle = r.alive ? TEAM_COLORS[team] : 'rgba(255,255,255,0.35)';
      ctx.fillText(`${r.id === you ? '> ' : ''}${r.name}${r.alive ? '' : '  (down)'}`, x, y + row++ * 20);
    }
  }
  if (roster.length < 2) {
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText('Waiting for an opponent...', x, y + row * 20 + 6);
  }
  ctx.shadowBlur = 0;
  ctx.textBaseline = 'alphabetic';
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

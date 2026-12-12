import type { Game, Player } from '../sim/game';
import type { RosterEntry } from '../sim/protocol';
import { PLAYER, TEAM_NAMES } from '../sim/tuning';
import { drawDoorArt, drawMapArt, drawPlayerArt, drawShotDecals, drawShotEffects } from './art';

export interface View { x: number; y: number; w: number; h: number; scale: number; camX: number; camY: number }

const TEAM_COLORS = ['#4d8cff', '#ff8c33'];
const FOG = 'rgba(6, 8, 12, 0.78)';

/** World position to screen position inside a view. */
export function worldToScreen(v: View, x: number, y: number) {
  return { x: v.x + v.w / 2 + (x - v.camX) * v.scale, y: v.y + v.h / 2 + (y - v.camY) * v.scale };
}

export function screenToWorld(v: View, sx: number, sy: number) {
  return { x: (sx - v.x - v.w / 2) / v.scale + v.camX, y: (sy - v.y - v.h / 2) / v.scale + v.camY };
}

/** Draws what one player sees into their part of the screen. */
/** hudTop: on touch screens the HUD goes at the top centre (the corners hold buttons, the bottom holds sticks). */
export function drawView(ctx: CanvasRenderingContext2D, game: Game, viewer: Player, v: View, hint: string, hudTop = false): void {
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
  if (viewer.alive) {
    drawFog(ctx, game, viewer, v);
    drawAim(ctx, game, viewer);
  }
  ctx.restore();

  drawHud(ctx, game, viewer, v, hint, hudTop);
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
  drawPlayerArt(ctx, p, p.weaponIndex);
  if (!p.alive) return;

  // Reload / weapon switch progress ring.
  const w = game.weapon(p);
  const progress = p.reloadLeft > 0 ? 1 - p.reloadLeft / w.reloadTime : p.equipLeft > 0 ? 1 - p.equipLeft / w.equipTime : -1;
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

/** Darkens everything outside the vision polygon: a huge rectangle with the polygon cut out of it. */
function drawFog(ctx: CanvasRenderingContext2D, game: Game, viewer: Player, v: View): void {
  const poly = game.visionPolygon(viewer);
  const big = Math.max(v.w, v.h) / v.scale + 2000;
  ctx.beginPath();
  ctx.rect(v.camX - big, v.camY - big, big * 2, big * 2);
  ctx.moveTo(poly[0].x, poly[0].y);
  for (const pt of poly) ctx.lineTo(pt.x, pt.y);
  ctx.closePath();
  ctx.fillStyle = FOG;
  ctx.fill('evenodd');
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

function drawHud(ctx: CanvasRenderingContext2D, game: Game, p: Player, v: View, hint: string, top: boolean): void {
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.shadowColor = 'black';
  ctx.shadowBlur = 4;
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.font = '13px system-ui, sans-serif';
  hint.split('\n').forEach((line, i) => ctx.fillText(line, v.x + 14, v.y + 10 + i * 18));

  const w = game.weapon(p);
  let status = '';
  if (p.reloadLeft > 0) status = `   reloading ${Math.floor(100 * (1 - p.reloadLeft / w.reloadTime))}%`;
  else if (p.equipLeft > 0) status = '   switching';
  const lines = [
    `${p.name}  ·  ${TEAM_NAMES[p.team]} team`,
    p.alive ? `Health ${Math.ceil(p.health)}` : 'DOWN - wait for the next round',
    `${w.name}   ${p.ammo[p.weaponIndex]} / ${w.magazineSize}${status}`,
    `Score   Blue ${game.scores[0]} : ${game.scores[1]} Orange   ·   Round ${game.round}`,
  ];
  ctx.fillStyle = '#fff';
  if (top) {
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    lines.slice(1).forEach((line, i) => ctx.fillText(line, v.x + v.w / 2, v.y + 56 + i * 17));
    ctx.shadowBlur = 0;
    ctx.textBaseline = 'alphabetic';
    return;
  }
  ctx.font = '17px system-ui, sans-serif';
  ctx.textBaseline = 'bottom';
  lines.forEach((line, i) => ctx.fillText(line, v.x + 14, v.y + v.h - 14 - (lines.length - 1 - i) * 24));
  ctx.shadowBlur = 0;
  ctx.textBaseline = 'alphabetic';
}

/** Top-right list of everyone in the match, grouped by team. */
export function drawRoster(ctx: CanvasRenderingContext2D, roster: RosterEntry[], you: number, x: number, y: number, align: CanvasTextAlign = 'right'): void {
  ctx.textAlign = align;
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

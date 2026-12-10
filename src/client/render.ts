import type { Game, Player } from '../sim/game';
import type { RosterEntry } from '../sim/protocol';
import { PLAYER, TEAM_NAMES } from '../sim/tuning';

export interface View { x: number; y: number; w: number; h: number; scale: number; camX: number; camY: number }

const TEAM_COLORS = ['#4d8cff', '#ff8c33'];
const FLOOR = '#33363a';
const INDOOR = '#403a33';
const ROOM_FLOORS: Record<string, string> = {
  living: '#463d33', kitchen: '#3c4246', bedroom: '#433a3e', bathroom: '#3a4548', study: '#403f33', hallway: '#3d3a35',
};
const FOG = 'rgba(5, 5, 9, 0.8)';
const TRACER_TIME = 0.08;
const IMPACT_TIME = 0.4;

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
  if (viewer.alive) {
    drawFog(ctx, game, viewer, v);
    drawAim(ctx, game, viewer);
  }
  ctx.restore();

  drawHud(ctx, game, viewer, v, hint);
  ctx.restore();
}

function drawMap(ctx: CanvasRenderingContext2D, game: Game): void {
  const m = game.map;
  ctx.fillStyle = FLOOR;
  ctx.fillRect(0, 0, m.width, m.height);
  ctx.fillStyle = INDOOR;
  for (const r of m.indoor) ctx.fillRect(r.x, r.y, r.w, r.h);
  for (const r of m.rooms ?? []) {
    ctx.fillStyle = ROOM_FLOORS[r.type] ?? INDOOR;
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.04)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 50; x < m.width; x += 50) { ctx.moveTo(x, 0); ctx.lineTo(x, m.height); }
  for (let y = 50; y < m.height; y += 50) { ctx.moveTo(0, y); ctx.lineTo(m.width, y); }
  ctx.stroke();

  for (const b of m.blocks) {
    if (b.kind === 'window') {
      // Glass: you can see and shoot through it, but not walk through.
      ctx.fillStyle = 'rgba(150,205,255,0.55)';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = 'rgba(220,240,255,0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (b.w > b.h) { ctx.moveTo(b.x, b.y + b.h / 2); ctx.lineTo(b.x + b.w, b.y + b.h / 2); }
      else { ctx.moveTo(b.x + b.w / 2, b.y); ctx.lineTo(b.x + b.w / 2, b.y + b.h); }
      ctx.stroke();
      continue;
    }
    const fill = b.kind === 'crate' ? '#806647' : b.kind === 'low' ? '#5a665a' : '#8c9199';
    ctx.fillStyle = fill;
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    if (b.kind === 'low') {
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.strokeRect(b.x + 4, b.y + 4, b.w - 8, b.h - 8);
    } else ctx.strokeRect(b.x, b.y, b.w, b.h);
  }
  for (const d of game.doors) {
    if (d.open) {
      ctx.strokeStyle = 'rgba(160,115,70,0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(d.x, d.y, d.w, d.h);
    } else {
      ctx.fillStyle = '#8c6138';
      ctx.fillRect(d.x, d.y, d.w, d.h);
      ctx.strokeStyle = '#4d331a';
      ctx.lineWidth = 2;
      ctx.strokeRect(d.x, d.y, d.w, d.h);
    }
  }
}

function drawTracers(ctx: CanvasRenderingContext2D, game: Game): void {
  for (const t of game.tracers) {
    const age = game.time - t.time;
    const lineA = 1 - age / TRACER_TIME;
    if (lineA > 0) {
      ctx.strokeStyle = `rgba(255,235,150,${lineA})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(t.x1, t.y1); ctx.lineTo(t.x2, t.y2); ctx.stroke();
      circle(ctx, t.x1, t.y1, 6, `rgba(255,200,100,${lineA})`);
    }
    const impA = 1 - age / IMPACT_TIME;
    if (impA > 0) circle(ctx, t.x2, t.y2, t.hitPlayer ? 5 : 3, t.hitPlayer ? `rgba(255,64,50,${impA})` : `rgba(230,215,180,${impA})`);
  }
}

function drawPlayer(ctx: CanvasRenderingContext2D, game: Game, p: Player): void {
  const r = PLAYER.radius;
  const color = TEAM_COLORS[p.team % TEAM_COLORS.length];
  if (!p.alive) {
    circle(ctx, p.x, p.y, r, '#222');
    ctx.strokeStyle = '#c33';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(p.x - 8, p.y - 8); ctx.lineTo(p.x + 8, p.y + 8);
    ctx.moveTo(p.x - 8, p.y + 8); ctx.lineTo(p.x + 8, p.y - 8);
    ctx.stroke();
    return;
  }
  const a = p.aim + p.recoil;
  ctx.strokeStyle = '#1f1f1f';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(p.x + Math.cos(a) * 4, p.y + Math.sin(a) * 4);
  ctx.lineTo(p.x + Math.cos(a) * (r + 16), p.y + Math.sin(a) * (r + 16));
  ctx.stroke();
  circle(ctx, p.x, p.y, r, p.hitFlash > 0 ? '#fff' : color);
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();

  // Reload / weapon switch progress ring.
  const w = game.weapon(p);
  const progress = p.reloadLeft > 0 ? 1 - p.reloadLeft / w.reloadTime : p.equipLeft > 0 ? 1 - p.equipLeft / w.equipTime : -1;
  if (progress >= 0) {
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.beginPath(); ctx.arc(p.x, p.y, r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = '13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(p.name, p.x, p.y - r - 9);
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

function drawHud(ctx: CanvasRenderingContext2D, game: Game, p: Player, v: View, hint: string): void {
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
  ctx.font = '17px system-ui, sans-serif';
  ctx.textBaseline = 'bottom';
  lines.forEach((line, i) => ctx.fillText(line, v.x + 14, v.y + v.h - 14 - (lines.length - 1 - i) * 24));
  ctx.shadowBlur = 0;
  ctx.textBaseline = 'alphabetic';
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

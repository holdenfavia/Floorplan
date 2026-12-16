import type { Door, Game, Player, Tracer } from '../sim/game';
import type { RosterEntry } from '../sim/protocol';
import type { TrainingView } from '../sim/training';
import { DOOR, PLAYER, TEAM_NAMES } from '../sim/tuning';
import { drawWeaponHud } from './hud';
import { drawDoorArt, drawMapArt, drawPlayerArt, drawGunSmokePuffs, drawGroundKnives, drawShotDecals, drawShotEffects, drawStationLabel, drawWoodDamage, visibleWorld } from './art';
import { drawBeams, drawNight } from './nightart';
import { drawInstructor, drawLessonPanel } from './instructor';
import { drawBlasts, drawBlindness, drawDaze, drawFire, drawJammedNotice, drawPings, drawSmoke, drawThrownItems, drawPlasmaCuts } from './gearart';
import { drawModeHud, drawObjectiveFloor, drawObjectiveOverFog } from './modehud';
import { GUN_GAME_ORDER, MODES, shownTeam } from '../sim/modes';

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
export function drawView(ctx: CanvasRenderingContext2D, game: Game, viewer: Player, v: View, hint: string, training?: TrainingView, lockedId = -1, hud = true): void {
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
  // What this viewer can see. Gunfire only shows inside it; shots fired from out of sight
  // show as a small puff of smoke where the shooter is (drawn over the fog, below).
  const sight = viewer.alive ? game.visionPolygon(viewer) : null;
  const camSight = viewer.alive ? game.camPolygon(viewer) : null; // looking through a door camera
  drawGroundKnives(ctx, game.knives, game.time);
  drawTracers(ctx, game, sight);
  // The server only sends players this viewer can see, so draw them all.
  // Free-for-all: you wear Blue and everyone else Orange.
  const ffa = MODES[game.mode].ffa;
  for (const p of game.players) drawPlayer(ctx, game, ffa ? { ...p, team: shownTeam(p.team, viewer.team, true) } : p);
  drawThrownItems(ctx, game, viewer);
  drawPlasmaCuts(ctx, game);
  if (game.night) { drawNight(ctx, game, viewer); drawBeams(ctx, game, viewer); }
  if (sight) {
    drawFog(ctx, sight, v, camSight);
    drawGunSmokePuffs(ctx, game.tracers.filter((t) => t.shooter !== viewer.id && !t.silent && !insidePolygon(sight, t.x1, t.y1)
      && !(camSight && insidePolygon(camSight, t.x1, t.y1))), game.time);
  }
  // Fire, smoke, explosions and sensor pings show through the fog.
  drawFire(ctx, game);
  drawSmoke(ctx, game);
  drawObjectiveOverFog(ctx, game);
  drawBlasts(ctx, game.blasts, game.time);
  drawPings(ctx, game.pings, game.time);
  // Terminal labels stay readable through the fog.
  for (const s of training?.stations ?? []) drawStationLabel(ctx, s, Math.hypot(s.x - viewer.x, s.y - viewer.y) < 70);
  if (training?.instructor) drawInstructor(ctx, training.instructor, viewer, game.time);
  const locked = game.players.find((p) => p.id === lockedId && p.alive);
  if (viewer.alive && locked) drawLock(ctx, locked);
  if (viewer.alive) drawAim(ctx, game, viewer);
  ctx.restore();

  drawDaze(ctx, viewer, game.time);
  drawBlindness(ctx, viewer, v.w, v.h);
  drawJammedNotice(ctx, viewer, v.w);
  if (hud) drawHud(ctx, game, viewer, v, hint, training);
  if (training?.instructor && viewer.alive) drawLessonPanel(ctx, training.instructor, viewer, v);
  ctx.restore();
}

function drawMap(ctx: CanvasRenderingContext2D, game: Game): void {
  drawMapArt(ctx, game.baseMap, game.map, game.breaches, game.smashed);
  // Chipped tables and crates: gouges, cracks and holes, worse the closer they are to breaking.
  const view = visibleWorld(ctx);
  for (const b of game.map.blocks) {
    if (b.id === undefined) continue;
    if (view && (b.x > view.x2 || b.x + b.w < view.x1 || b.y > view.y2 || b.y + b.h < view.y1)) continue; // off screen
    const max = game.woodMax[b.id], hp = game.woodHp[b.id];
    if (max > 0 && hp < max) drawWoodDamage(ctx, b, b.id, 1 - hp / max);
  }
  drawShotDecals(ctx, game.tracers, game.round);
  const now = performance.now(), dt = Math.min((now - lastDoorFrame) / 1000, 0.1);
  lastDoorFrame = now;
  const plywood = game.map.plywood ?? [];
  for (const [i, d] of game.doors.entries()) {
    const a = shownDoorAngle(d, dt, i, now);
    const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
    const ply = plywood.some((r) => cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h);
    drawDoorArt(ctx, a === d.angle ? d : { ...d, angle: a, open: a !== 0 }, ply, game.time);
  }
  drawObjectiveFloor(ctx, game);
}

/** Doors arrive from the server in steps (30 updates a second). Draw them swinging smoothly
 *  toward where the server says they are, a little faster than they really swing so they keep up.
 *  The door you just tapped E on starts swinging right away, toward where your browser guessed. */
const shownDoors = new WeakMap<Door, number>();
let lastDoorFrame = 0;
let doorGuess: { index: number; target: number; until: number } | null = null;
/** Your browser guessed you tapped E on this door: swing it now instead of waiting for the server. */
export function guessDoor(index: number, target: number): void {
  doorGuess = { index, target, until: performance.now() + 800 };
}
function shownDoorAngle(d: Door, dt: number, i: number, now: number): number {
  let goal = d.angle;
  const g = doorGuess;
  if (g && g.index === i) {
    // Until the server's door gets there (or it never does: someone was in the way), show the guess.
    if (now > g.until || d.broken || d.angle === g.target) doorGuess = null;
    else goal = g.target;
  }
  const prev = shownDoors.get(d);
  const step = ((DOOR.swingDegPerSec * 1.3) * Math.PI / 180) * dt;
  const diff = prev === undefined || d.broken ? 0 : goal - prev;
  const a = Math.abs(diff) <= step ? goal : prev! + Math.sign(diff) * step;
  shownDoors.set(d, a);
  return a;
}

/** Bullet streaks, muzzle flashes and impacts, clipped to what you can see so gunfire never shows through walls. */
function drawTracers(ctx: CanvasRenderingContext2D, game: Game, sight: { x: number; y: number }[] | null): void {
  if (!sight) { drawShotEffects(ctx, game.tracers, game.time); return; }
  ctx.save();
  ctx.beginPath();
  sight.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
  ctx.closePath();
  ctx.clip();
  drawShotEffects(ctx, game.tracers, game.time);
  ctx.restore();
}

/** Is (x, y) inside the polygon? (even-odd ray test) */
export function insidePolygon(poly: { x: number; y: number }[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function drawPlayer(ctx: CanvasRenderingContext2D, game: Game, p: Player): void {
  const r = PLAYER.radius;
  drawPlayerArt(ctx, p, game.weapon(p).id, game.time);
  if (!p.alive || p.bot === 'target') return;
  // One in the Chamber knife swing: a quick white arc in front.
  const swing = game.time - p.knifeAt;
  if (swing >= 0 && swing < 0.2) {
    ctx.strokeStyle = `rgba(255,255,255,${0.8 * (1 - swing / 0.2)})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(p.x, p.y, r + 22, p.aim - 1, p.aim + 1); ctx.stroke();
  }
  // Just respawned: can't be hurt yet.
  if (game.time < p.protectedUntil) {
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 4]);
    ctx.beginPath(); ctx.arc(p.x, p.y, r + 10, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }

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

/** Darkens everything outside the vision polygon: a huge rectangle with the polygon cut out of it. */
function drawFog(ctx: CanvasRenderingContext2D, poly: { x: number; y: number }[], v: View, cam: { x: number; y: number }[] | null = null): void {
  const big = Math.max(v.w, v.h) / v.scale + 2000;
  ctx.save();
  if (cam) {
    // Looking through a door camera: keep the fog off its slice too (clip to everything outside it).
    ctx.beginPath();
    ctx.rect(v.camX - big, v.camY - big, big * 2, big * 2);
    ctx.moveTo(cam[0].x, cam[0].y);
    for (const pt of cam) ctx.lineTo(pt.x, pt.y);
    ctx.closePath();
    ctx.clip('evenodd');
  }
  ctx.beginPath();
  ctx.rect(v.camX - big, v.camY - big, big * 2, big * 2);
  ctx.moveTo(poly[0].x, poly[0].y);
  for (const pt of poly) ctx.lineTo(pt.x, pt.y);
  ctx.closePath();
  ctx.fillStyle = FOG;
  ctx.fill('evenodd');
  ctx.restore();
}

/** Four small corner brackets around the enemy your aim assist is locked onto. */
function drawLock(ctx: CanvasRenderingContext2D, p: Player): void {
  const r = 22, l = 7;
  ctx.strokeStyle = 'rgba(255,90,80,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const cx = p.x + sx * r, cy = p.y + sy * r;
    ctx.moveTo(cx - sx * l, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy - sy * l);
  }
  ctx.stroke();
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
  drawHitMarker(ctx, game, p, cx, cy);
}

const HIT_MARKER_TIME = 0.25;
const KILL_MARKER_TIME = 0.6;

/** A small X at the crosshair the moment one of your bullets hits someone. It shows straight away
 *  in yellow (your browser's guess), then turns white once the server confirms the hit, or red for a kill.
 *  If the server says the shot missed after all, it disappears. */
function drawHitMarker(ctx: CanvasRenderingContext2D, game: Game, p: Player, cx: number, cy: number): void {
  let hit: Tracer | null = null, kill: Tracer | null = null;
  for (const t of game.tracers) {
    if (t.shooter !== p.id || !t.hitPlayer) continue;
    if (!hit || t.time > hit.time) hit = t;
    if (t.kill && (!kill || t.time > kill.time)) kill = t;
  }
  // A kill: a bigger X that stays up longer.
  const killed = !!kill && game.time - kill.time <= KILL_MARKER_TIME;
  const shown = killed ? kill : hit;
  const life = killed ? KILL_MARKER_TIME : HIT_MARKER_TIME;
  if (!shown) return;
  const age = game.time - shown.time;
  if (age > life) return;
  const a = 1 - Math.max(0, age) / life;
  const inner = killed ? 6 : 5, outer = (killed ? 16 : 11) + (1 - a) * 3;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur = 3;
  // Yellow: your browser's guess, waiting on the server. Then white for a hit, red for a kill.
  ctx.strokeStyle = shown.local ? `rgba(255,214,40,${a})` : killed ? `rgba(235,40,35,${a})` : `rgba(255,255,255,${a})`;
  ctx.lineWidth = killed ? 3 : 2;
  ctx.beginPath();
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ctx.moveTo(cx + sx * inner, cy + sy * inner);
    ctx.lineTo(cx + sx * outer, cy + sy * outer);
  }
  ctx.stroke();
  ctx.restore();
}

function drawHud(ctx: CanvasRenderingContext2D, game: Game, p: Player, v: View, hint: string, training?: TrainingView): void {
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.shadowColor = 'black';
  ctx.shadowBlur = 4;
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.font = '13px system-ui, sans-serif';
  hint.split('\n').forEach((line, i) => ctx.fillText(line, v.x + 14, v.y + 10 + i * 18));

  const mode = MODES[game.mode];
  const lines = training ? [p.name] : [
    `${p.name}  ·  ${mode.coop ? 'Co-op' : mode.squad ? (mode.squad > 1 ? 'Duos' : 'Solo') : mode.ffa ? 'Free-for-all' : `${TEAM_NAMES[p.team]} team`}`,
    mode.rounds ? `Round ${game.round}` : `Kills ${p.kills}  ·  Deaths ${p.deaths}`,
  ];
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = '14px system-ui, sans-serif';
  ctx.textBaseline = 'bottom';
  lines.forEach((line, i) => ctx.fillText(line, v.x + 14, v.y + v.h - 14 - (lines.length - 1 - i) * 20));
  ctx.shadowBlur = 0;
  ctx.textBaseline = 'alphabetic';

  drawWeaponHud(ctx, game, p, v.w, v.h);
  if (!training) drawModeHud(ctx, game, p, v.w, v.h);

  // Training: enemies left and the clock, top centre.
  if (training?.info) {
    ctx.font = '600 16px system-ui, sans-serif';
    const w = ctx.measureText(training.info).width + 28;
    ctx.fillStyle = 'rgba(12,14,18,0.55)';
    ctx.beginPath(); ctx.roundRect(v.x + v.w / 2 - w / 2, v.y + 52, w, 30, 6); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(training.info, v.x + v.w / 2, v.y + 67);
    ctx.textBaseline = 'alphabetic';
  }
}

/** Top-right list of everyone in the match, grouped by team, with what matters in this mode
 *  (Gun Game level, lives, money). Returns how many rows it used. */
export function drawRoster(ctx: CanvasRenderingContext2D, game: Game, roster: RosterEntry[], you: number, x: number, y: number): number {
  const extra = (r: RosterEntry): string => {
    if (game.mode === 'gungame') return `  ${r.level + 1}/${GUN_GAME_ORDER.length}`;
    if (game.mode === 'chamber') return `  ${'●'.repeat(Math.max(0, r.lives))}`;
    if (r.money >= 0) return `  $${r.money}`;
    return '';
  };
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.font = '14px system-ui, sans-serif';
  ctx.shadowColor = 'black';
  ctx.shadowBlur = 4;
  let row = 0;
  const z = game.objective.zone;
  if (z) {
    // Battle royale: 16 names is too many for a corner. Just your squad, and how many are left.
    const myTeam = roster.find((r) => r.id === you)?.team;
    for (const r of roster.filter((e) => e.team === myTeam)) {
      ctx.fillStyle = r.alive ? TEAM_COLORS[0] : 'rgba(255,255,255,0.35)';
      ctx.fillText(`${r.id === you ? '> ' : ''}${r.name}${r.alive ? '' : '  (down)'}  ${r.kills} kill${r.kills === 1 ? '' : 's'}`, x, y + row++ * 20);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    const solo = (MODES[game.mode].squad ?? 1) <= 1;
    ctx.fillText(solo ? `${z.alive} of ${z.squadsTotal} left` : `${z.squads} of ${z.squadsTotal} squads left`, x, y + row++ * 20);
  } else if (MODES[game.mode].ffa) {
    // Free-for-all: one list, leader first. You in Blue, everyone else in Orange.
    const sorted = [...roster].sort((a, b) => b.level - a.level || b.kills - a.kills);
    for (const r of sorted) {
      ctx.fillStyle = r.alive ? TEAM_COLORS[r.id === you ? 0 : 1] : 'rgba(255,255,255,0.35)';
      ctx.fillText(`${r.id === you ? '> ' : ''}${r.name}${r.alive ? '' : '  (down)'}${extra(r)}`, x, y + row++ * 20);
    }
  } else for (const team of [0, 1]) {
    for (const r of roster.filter((e) => e.team === team)) {
      ctx.fillStyle = r.alive ? TEAM_COLORS[team] : 'rgba(255,255,255,0.35)';
      ctx.fillText(`${r.id === you ? '> ' : ''}${r.name}${r.alive ? '' : '  (down)'}${extra(r)}`, x, y + row++ * 20);
    }
  }
  if (roster.length < 2 && !MODES[game.mode].coop && !z) {
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText('Waiting for an opponent...', x, y + row++ * 20 + 6);
  }
  ctx.shadowBlur = 0;
  ctx.textBaseline = 'alphabetic';
  return row;
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** Dead and spectating: a pill above the weapon strip saying whose eyes you're seeing through,
 *  or that you're a ghost. mates = living teammates you could watch. */
export function drawSpectating(ctx: CanvasRenderingContext2D, watched: Player | null, mates: number, seesAll: boolean, w: number, h: number): void {
  const touch = matchMedia('(pointer: coarse)').matches;
  const click = touch ? 'Tap' : 'Click';
  const title = watched ? `SPECTATING  ${watched.name}` : `GHOST  ·  ${seesAll ? 'seeing everything' : 'seeing what your team sees'}`;
  const sub = watched
    ? `${click}: ${mates > 1 ? 'next teammate' : 'ghost'}${touch ? '' : '  ·  Right click: back'}`
    : `${touch ? 'Drag' : 'WASD'} to float through walls${mates ? `  ·  ${click}: watch a teammate` : ''}`;
  ctx.save();
  ctx.font = '600 16px system-ui, sans-serif';
  const tw = ctx.measureText(title).width;
  ctx.font = '12px system-ui, sans-serif';
  const bw = Math.max(tw, ctx.measureText(sub).width) + 36, bh = 50;
  const x = w / 2 - bw / 2, y = h - 90 - bh;
  ctx.fillStyle = 'rgba(12,14,18,0.6)';
  ctx.beginPath(); ctx.roundRect(x, y, bw, bh, 6); ctx.fill();
  ctx.fillStyle = watched ? TEAM_COLORS[watched.team] ?? '#fff' : 'rgba(220,230,255,0.8)';
  ctx.fillRect(x, y + 6, 3, bh - 12);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillText(title, w / 2, y + 16);
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText(sub, w / 2, y + 36);
  ctx.restore();
}

/** The ghost: a faint glowing wisp at the middle of the screen. Only you can see it. */
export function drawGhost(ctx: CanvasRenderingContext2D, at: { x: number; y: number }): void {
  ctx.save();
  const g = ctx.createRadialGradient(at.x, at.y, 2, at.x, at.y, 22);
  g.addColorStop(0, 'rgba(230,240,255,0.55)');
  g.addColorStop(1, 'rgba(230,240,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(at.x, at.y, 22, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(230,240,255,0.5)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.arc(at.x, at.y, 14, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

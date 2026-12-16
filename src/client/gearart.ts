import type { Blast, Game, Ping, Player } from '../sim/game';
import { DOOR_BLOW, PLAYER } from '../sim/tuning';
import { wallSpot } from '../sim/breach';
import { ALARM, BREACH, DOORCAM, GAS, SHAPED, FLASH, FRAG, MOLOTOV, SENSOR, SMOKE, STICKY, STINGER, type GearId } from '../sim/gear';
import { castRay } from '../sim/geometry';
import { hash, SMOKE_CELL } from '../sim/smokefill';

/** Drawing for grenades and gadgets: the things on the ground, smoke clouds, explosions,
 *  motion-sensor pings, and the white-out when you're flashed. */

type Ctx = CanvasRenderingContext2D;
const TEAM_ACCENT = ['#4d8cff', '#ff8c33'];

/** Someone burning a slot with a plasma cutter: a white-hot line creeping across the wall as the cut goes,
 *  with orange sparks spraying back off it. Drawn under the fog, so you only see it where you can see. */
export function drawPlasmaCuts(ctx: Ctx, game: Game): void {
  for (const p of game.players) {
    if (!p.alive || p.action !== 'cut') continue;
    const spot = wallSpot(game.map.blocks, p.x, p.y, PLAYER.radius, false, { width: game.map.width, height: game.map.height });
    if (!spot) continue;
    const h = spot.hole;
    const f = Math.min(1, Math.max(0, 1 - p.actionLeft / Math.max(p.actionTotal, 0.01)));
    const vertical = h.h > h.w;
    // The slot outline the torch is tracing: across the wall's thickness, then along it.
    const len = (vertical ? h.h : h.w) * f;
    const x0 = vertical ? spot.cx : h.x, y0 = vertical ? h.y : spot.cy;
    const tx = vertical ? x0 : x0 + len, ty = vertical ? y0 + len : y0; // where the torch is now
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255,140,40,0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,245,220,1)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(tx, ty); ctx.stroke();
    // Glow at the tip.
    const flick = 0.7 + 0.3 * Math.sin(game.time * 53 + p.id);
    const g = ctx.createRadialGradient(tx, ty, 0, tx, ty, 18 * flick);
    g.addColorStop(0, 'rgba(255,255,240,0.95)');
    g.addColorStop(0.3, 'rgba(120,180,255,0.6)');
    g.addColorStop(1, 'rgba(255,120,30,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(tx, ty, 18 * flick, 0, Math.PI * 2); ctx.fill();
    // Sparks spraying back toward the cutter.
    const away = Math.atan2(p.y - ty, p.x - tx);
    for (let i = 0; i < 14; i++) {
      const seed = hash(Math.floor(game.time * 20) + i * 7, p.id);
      const a = away + (seed - 0.5) * 2.2, d = 6 + hash(i, Math.floor(game.time * 20)) * 26;
      const sx = tx + Math.cos(a) * d, sy = ty + Math.sin(a) * d;
      ctx.strokeStyle = `rgba(255,${160 + Math.round(seed * 80)},60,${0.9 - d / 40})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - Math.cos(a) * 4, sy - Math.sin(a) * 4); ctx.stroke();
    }
    ctx.restore();
  }
}

/** Grenades and gadgets lying on (or sliding across) the floor. Drawn under the fog. */
export function drawThrownItems(ctx: Ctx, game: Game, viewer: Player): void {
  for (const t of game.thrown) {
    if ((t.kind === 'smoke' || t.kind === 'molotov' || t.kind === 'gas') && t.active) continue; // the cloud / fire is drawn separately
    const blink = Math.floor(game.time * (t.active ? 2 : 6)) % 2 === 0;
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(2, 3, 6, 5, 0, 0, Math.PI * 2); ctx.fill();
    drawItemShape(ctx, t.kind, game.time * 6 * Math.min(1, Math.hypot(t.vx, t.vy) / 200));
    // Little status light in the team's colour (red for enemies) so you can tell whose it is.
    const light = t.team === viewer.team ? TEAM_ACCENT[t.team % 2] : '#ff3b30';
    const dead = (t.jam ?? 0) > 0;
    if (blink && !dead && t.kind !== 'smoke' && t.kind !== 'molotov' && t.kind !== 'gas') { ctx.fillStyle = light; ctx.beginPath(); ctx.arc(0, 0, 1.8, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
    if (dead) drawJammed(ctx, t.x, t.y, game.time, t.id);
    if (t.kind === 'sticky' && t.active && t.owner === viewer.id && !dead) {
      // Your own sticky charge, ready: a soft pulsing ring so you know it's live and waiting for you.
      const k = 0.5 + 0.5 * Math.sin(game.time * 5);
      ctx.strokeStyle = `rgba(255,90,70,${0.35 + 0.4 * k})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(t.x, t.y, 10 + 2 * k, 0, Math.PI * 2); ctx.stroke();
    }
    if (t.kind === 'sensor' && t.active && t.team === viewer.team) {
      // Show your own team's sensor range as a faint ring.
      ctx.strokeStyle = 'rgba(120,255,170,0.18)';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(t.x, t.y, SENSOR.radius, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      const sweep = 1 - (t.next / SENSOR.scanEvery);
      ctx.strokeStyle = `rgba(120,255,170,${0.35 * (1 - sweep)})`;
      ctx.beginPath(); ctx.arc(t.x, t.y, SENSOR.radius * sweep, 0, Math.PI * 2); ctx.stroke();
    }
    if (t.kind === 'alarm' && t.team === viewer.team) {
      // Your own trip alarm: its trigger range, red while it's going off.
      ctx.strokeStyle = t.radius > 0 ? 'rgba(255,80,60,0.6)' : 'rgba(255,200,120,0.15)';
      ctx.setLineDash([4, 6]);
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(t.x, t.y, ALARM.radius, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    if (t.kind === 'doorcam' && t.active && t.team === viewer.team) {
      // Your team's door camera: a small wedge showing the slice it sees. Aim at it to look through it.
      ctx.fillStyle = 'rgba(127,178,255,0.18)';
      const half = DOORCAM.viewHalfDeg * Math.PI / 180;
      ctx.beginPath(); ctx.moveTo(t.x, t.y); ctx.arc(t.x, t.y, 40, t.dir - half, t.dir + half); ctx.closePath(); ctx.fill();
    }
    if ((t.kind === 'breach' || t.kind === 'shaped') && t.team === viewer.team) {
      // Fuse ring counting down on your own charges.
      const fuse = t.kind === 'shaped' ? SHAPED.fuse : BREACH.fuse;
      ctx.strokeStyle = 'rgba(255,90,70,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(t.x, t.y, t.kind === 'shaped' ? 13 : 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (t.timer / fuse)); ctx.stroke();
    }
  }
}

function drawItemShape(ctx: Ctx, kind: GearId, spin: number): void {
  ctx.rotate(spin);
  if (kind === 'frag') {
    ctx.fillStyle = '#4b5538';
    ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9a9a92';
    ctx.fillRect(-1.5, -7, 3, 3);
  } else if (kind === 'molotov') {
    // A glass bottle with a burning rag in the neck.
    ctx.fillStyle = 'rgba(70,110,60,0.95)';
    ctx.beginPath(); ctx.ellipse(-1, 0, 6, 3.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(4, -1.5, 4, 3);
    ctx.fillStyle = '#d8cfb8';
    ctx.fillRect(7.5, -1.2, 2.5, 2.4);
    ctx.fillStyle = '#ffb040';
    ctx.beginPath(); ctx.arc(11, 0, 2.2 + Math.random() * 0.8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff2c0';
    ctx.beginPath(); ctx.arc(10.8, 0, 1, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'stinger') {
    // A black rubber ball studded with pellets.
    ctx.fillStyle = '#2a2b2d';
    ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#5b5e62';
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; ctx.beginPath(); ctx.arc(Math.cos(a) * 3.2, Math.sin(a) * 3.2, 1, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#9a9a92';
    ctx.fillRect(-1.5, -7, 3, 2.5);
  } else if (kind === 'gas') {
    // A canister with a yellow band.
    ctx.fillStyle = '#4d5446';
    ctx.fillRect(-6, -3.5, 12, 7);
    ctx.fillStyle = '#d8c23a';
    ctx.fillRect(-1.5, -3.5, 3, 7);
    ctx.fillStyle = '#9a9a92';
    ctx.fillRect(5, -2, 2, 4);
  } else if (kind === 'sticky') {
    // A lump of putty explosive with a detonator on top.
    ctx.fillStyle = '#b9ad86';
    ctx.beginPath(); ctx.ellipse(0, 0, 6, 4.5, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#26282a';
    ctx.fillRect(-2.5, -2, 5, 4);
    ctx.fillStyle = '#e04a3a';
    ctx.fillRect(-1, -1, 2, 2);
  } else if (kind === 'emp') {
    // A short cylinder with blue coils.
    ctx.fillStyle = '#33373c';
    ctx.fillRect(-5.5, -4, 11, 8);
    ctx.fillStyle = '#5aa8ff';
    ctx.fillRect(-3.5, -4, 1.3, 8);
    ctx.fillRect(-0.6, -4, 1.3, 8);
    ctx.fillRect(2.3, -4, 1.3, 8);
  } else if (kind === 'flash' || kind === 'smoke') {
    ctx.fillStyle = kind === 'flash' ? '#5c6166' : '#7a7f6a';
    ctx.fillRect(-6, -3.5, 12, 7);
    ctx.fillStyle = kind === 'flash' ? '#c9ccd0' : '#d8d6c8';
    ctx.fillRect(-6, -3.5, 2, 7);
    ctx.fillRect(4, -3.5, 2, 7);
  } else if (kind === 'breach') {
    ctx.fillStyle = '#3d3a33';
    ctx.fillRect(-4, -9, 8, 18);
    ctx.fillStyle = '#c7b98f';
    ctx.fillRect(-3, -7, 6, 4);
  } else if (kind === 'shaped') {
    // A long strip of charge along the wall, with a detonator box in the middle.
    ctx.fillStyle = '#4a4436';
    ctx.fillRect(-3, -14, 6, 28);
    ctx.fillStyle = '#d7c79a';
    ctx.fillRect(-2, -12, 4, 2); ctx.fillRect(-2, 10, 4, 2);
    ctx.fillStyle = '#26282a';
    ctx.fillRect(-5, -4, 10, 8);
    ctx.fillStyle = '#e04a3a';
    ctx.fillRect(-1.5, -1.5, 3, 3); // armed light
  } else if (kind === 'sensor') {
    ctx.fillStyle = '#2f3330';
    ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#6f7a72';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.stroke();
  } else if (kind === 'doorcam') {
    ctx.fillStyle = '#26292b';
    ctx.fillRect(-4, -4, 8, 8);
    ctx.fillStyle = '#7fb2ff';
    ctx.beginPath(); ctx.arc(0, 0, 2.2, 0, Math.PI * 2); ctx.fill(); // lens
  } else if (kind === 'alarm') {
    ctx.fillStyle = '#3a3330';
    ctx.fillRect(-5, -3, 10, 6);
    ctx.strokeStyle = 'rgba(255,80,60,0.5)';
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(14, 0); ctx.stroke(); // trip wire
  } else {
    ctx.fillStyle = '#4a4235';
    ctx.fillRect(-5, -4, 10, 8);
    ctx.fillStyle = '#1e1e1e';
    ctx.fillRect(3, -1, 6, 2); // little fake barrel
  }
}

/** Where the flames of each molotov can reach: spots on the floor within its radius that walls don't cut off.
 *  Worked out once per fire (walls don't move while it burns). */
const flameSpots = new Map<string, { x: number; y: number; d: number; s: number }[]>();
function spotsFor(game: Game, x: number, y: number, radius = MOLOTOV.radius): { x: number; y: number; d: number; s: number }[] {
  const key = `${Math.round(x)},${Math.round(y)},${radius}`;
  let spots = flameSpots.get(key);
  if (spots) return spots;
  if (flameSpots.size > 40) flameSpots.clear();
  const rects = game.sightBlockers();
  spots = [{ x, y, d: 0, s: 0 }];
  const step = 13;
  for (let gx = -radius; gx <= radius; gx += step) {
    for (let gy = -radius; gy <= radius; gy += step) {
      const s = ((gx * 73856093) ^ (gy * 19349663)) >>> 0;
      const jx = gx + ((s % 7) - 3), jy = gy + (((s >> 3) % 7) - 3); // a little jitter so it's not a grid
      const d = Math.hypot(jx, jy);
      if (d < 1 || d > radius) continue;
      if (castRay(x, y, Math.atan2(jy, jx), d, rects) < d - 0.01) continue; // a wall in the way
      spots.push({ x: x + jx, y: y + jy, d, s: (s % 1000) / 1000 });
    }
  }
  flameSpots.set(key, spots);
  return spots;
}

/** Molotov fires: a scorched, glowing pool with flickering tongues of flame. Over the fog: everyone sees fire. */
export function drawFire(ctx: Ctx, game: Game): void {
  for (const t of game.thrown) {
    if (t.kind !== 'molotov' || !t.active || t.radius <= 0) continue;
    const fade = Math.min(1, t.life / MOLOTOV.fadeTime);
    const spots = spotsFor(game, t.x, t.y).filter((p) => p.d <= t.radius);
    ctx.save();
    // Scorched floor and a warm glow under everything.
    ctx.globalAlpha = 0.55 * fade;
    for (const p of spots) {
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 14);
      g.addColorStop(0, 'rgba(40,22,10,0.8)');
      g.addColorStop(1, 'rgba(40,22,10,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, p.y, 14, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalCompositeOperation = 'lighter';
    // A soft, even glow first, so the flames read as one burning pool rather than separate blobs.
    ctx.globalAlpha = 0.35 * fade;
    for (const p of spots) {
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 20);
      g.addColorStop(0, 'rgba(255,110,30,0.35)');
      g.addColorStop(1, 'rgba(255,110,30,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, p.y, 20, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = fade;
    for (const p of spots) {
      const flick = 0.6 + 0.4 * Math.sin(game.time * (9 + p.s * 7) + p.s * 40);
      const r = (9 + 6 * flick) * (1 - 0.35 * p.d / MOLOTOV.radius);
      // Flames lean and lick upward (screen up) a little.
      const fy = p.y - 3 * flick;
      const g = ctx.createRadialGradient(p.x, fy, 0, p.x, fy, r);
      g.addColorStop(0, `rgba(255,235,160,${0.55 * flick})`);
      g.addColorStop(0.4, `rgba(255,140,40,${0.45 * flick})`);
      g.addColorStop(1, 'rgba(200,50,10,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, fy, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}

/** Blue sparks crackling over a grenade or gadget an EMP knocked out. */
function drawJammed(ctx: Ctx, x: number, y: number, now: number, seed: number): void {
  const tick = Math.floor(now * 12) + seed * 7;
  let s = (tick * 2654435761) >>> 0;
  const r = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  ctx.save();
  ctx.strokeStyle = 'rgba(140,200,255,0.85)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 2; i++) {
    if (r() < 0.35) continue;
    let px = x + (r() - 0.5) * 6, py = y + (r() - 0.5) * 6;
    ctx.beginPath(); ctx.moveTo(px, py);
    for (let k = 0; k < 3; k++) { px += (r() - 0.5) * 12; py += (r() - 0.5) * 12; ctx.lineTo(px, py); }
    ctx.stroke();
  }
  ctx.restore();
}

/** A soft round puff, drawn once and stamped many times (far cheaper than a gradient per puff). */
const puffs = new Map<string, HTMLCanvasElement>();
function puff(rgb: string): HTMLCanvasElement {
  let c = puffs.get(rgb);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 64;
  const g2 = c.getContext('2d')!;
  const g = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, `rgba(${rgb},1)`);
  g.addColorStop(0.45, `rgba(${rgb},0.75)`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  g2.fillStyle = g;
  g2.fillRect(0, 0, 64, 64);
  puffs.set(rgb, c);
  return c;
}

/** Smoke and gas clouds: puffs on every floor cell the cloud has flowed into, slowly churning.
 *  Smoke is thick grey; gas is a thin, see-through yellow-green. Drawn over the fog: everyone sees them. */
export function drawSmoke(ctx: Ctx, game: Game): void {
  // Only what's on screen: a moderator's hotbox puts dozens of clouds on the map at once.
  const inv = ctx.getTransform().invertSelf();
  const c1 = inv.transformPoint({ x: 0, y: 0 }), c2 = inv.transformPoint({ x: ctx.canvas.width, y: ctx.canvas.height });
  const pad = SMOKE_CELL * 2;
  const drawn = new Set<number>(); // a spot two clouds both reached is drawn once
  // Lots of clouds (a moderator's hotbox): one puff twice the size on every other cell each way, a quarter of the work.
  const dense = game.thrown.filter((t) => t.kind === 'smoke' && t.active).length > 8;
  const x0 = Math.min(c1.x, c2.x) - pad, x1 = Math.max(c1.x, c2.x) + pad, y0 = Math.min(c1.y, c2.y) - pad, y1 = Math.max(c1.y, c2.y) + pad;
  for (const t of game.thrown) {
    if ((t.kind !== 'smoke' && t.kind !== 'gas') || !t.active || t.radius <= 0) continue;
    const gas = t.kind === 'gas';
    const fill = game.fillFor(t), filled = game.filledCells(t);
    if (t.x + fill.reach < x0 || t.x - fill.reach > x1 || t.y + fill.reach < y0 || t.y - fill.reach > y1) continue;
    const img = puff(gas ? '186,200,92' : '188,190,193');
    const fade = Math.min(1, t.life / (gas ? GAS.fadeTime : SMOKE.fadeTime) + 0.4);
    const front = Math.max(6, filled * 0.15); // the newest cells, at the edge of the spreading cloud, are thinner
    ctx.save();
    const now = game.time;
    for (let n = 0; n < filled; n++) {
      const x = fill.pts[n * 2], y = fill.pts[n * 2 + 1];
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      const spot = Math.round(x) * 65536 + Math.round(y);
      if (drawn.has(spot)) continue;
      drawn.add(spot);
      if (dense && ((Math.round(x / SMOKE_CELL) & 1) || (Math.round(y / SMOKE_CELL) & 1))) continue;
      const h = hashXY(x, y);
      const edge = Math.min(1, (filled - n) / front);
      const drift = now * (0.35 + h * 0.4) + h * 40;
      const px = x + Math.cos(drift) * 3, py = y + Math.sin(drift * 1.3) * 3;
      const r = SMOKE_CELL * (1.45 + 0.3 * Math.sin(drift * 0.7)) * (dense ? 2 : 1);
      ctx.globalAlpha = (gas ? 0.18 : 0.42) * edge * fade;
      ctx.drawImage(img, px - r, py - r, r * 2, r * 2);
    }
    ctx.restore();
  }
}
const hashXY = (x: number, y: number) => hash(Math.round(x), Math.round(y));

/** A shotgun tearing a door off its hinges: a spray of wood splinters and hinge screws flying into the
 *  room the way the shot went, a puff of dust and paint from the doorway, then another where the door slaps down. */
function drawDoorBlow(ctx: Ctx, b: Blast, age: number): void {
  const a = b.a ?? 0;
  let s = (Math.round(b.time * 1000) * 31 + Math.round(b.x) * 7 + Math.round(b.y)) >>> 0;
  const r = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  const fade = Math.max(0, 1 - age / 1.1);
  // Dust from the doorway, rolling into the room.
  const dust = Math.max(0, 1 - age / 1.5);
  if (dust > 0) {
    const R = 22 + 50 * Math.min(1, age / 0.6);
    const x = b.x + Math.cos(a) * 20 * Math.min(1, age * 2), y = b.y + Math.sin(a) * 20 * Math.min(1, age * 2);
    const g = ctx.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, `rgba(170,155,130,${0.45 * dust})`);
    g.addColorStop(1, 'rgba(170,155,130,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
  }
  // Where the door lands: a flatter puff spreading out sideways.
  const land = age - DOOR_BLOW.flightTime;
  if (land > 0 && land < 1.2) {
    const k = 1 - land / 1.2, R = 30 + 40 * Math.min(1, land / 0.4);
    const x = b.x + Math.cos(a) * 45, y = b.y + Math.sin(a) * 45;
    const g = ctx.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, `rgba(150,138,118,${0.35 * k})`);
    g.addColorStop(1, 'rgba(150,138,118,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
  }
  if (fade <= 0) return;
  // A sharp crack of light the instant the shell hits.
  if (age < 0.08) {
    ctx.fillStyle = `rgba(255,240,200,${0.7 * (1 - age / 0.08)})`;
    ctx.beginPath(); ctx.arc(b.x, b.y, 16, 0, Math.PI * 2); ctx.fill();
  }
  // Splinters and screws: fast, slowing down as they skid along the floor.
  for (let i = 0; i < 22; i++) {
    const dir = a + (r() - 0.5) * 1.5, v = 180 + r() * 320, spin = (r() - 0.5) * 20;
    const go = (v * (1 - Math.exp(-5 * age))) / 5;
    const x = b.x + Math.cos(dir) * go, y = b.y + Math.sin(dir) * go;
    const screw = i % 7 === 0;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(dir + spin * (1 - Math.exp(-3 * age)));
    ctx.globalAlpha = fade;
    ctx.fillStyle = screw ? '#b9b4aa' : i % 3 === 0 ? '#c7a274' : '#6a4629';
    if (screw) ctx.fillRect(-1.5, -1, 3, 2);
    else ctx.fillRect(-3 - (i % 4), -1, 6 + (i % 4) * 2, 2);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

/** Explosions (fireball, shock ring, scorch) and flashbang pops. Over the fog: you'd hear these anywhere. */
export function drawBlasts(ctx: Ctx, blasts: Blast[], now: number): void {
  for (const b of blasts) {
    const age = now - b.time;
    if (age < 0 || age > 2) continue;
    if (b.kind === 'flash') {
      const a = Math.max(0, 1 - age / 0.35);
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, 160);
      g.addColorStop(0, `rgba(255,255,255,${a})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(b.x, b.y, 160, 0, Math.PI * 2); ctx.fill();
      continue;
    }
    if (b.kind === 'doorblow') { drawDoorBlow(ctx, b, age); continue; }
    if (b.kind === 'stinger') { drawStinger(ctx, b, age); continue; }
    if (b.kind === 'emp') { drawEmp(ctx, b, age); continue; }
    const R = b.kind === 'frag' ? FRAG.radius : b.kind === 'sticky' ? STICKY.radius : b.kind === 'shaped' ? SHAPED.radius : BREACH.radius;
    // Scorch that lingers.
    ctx.fillStyle = `rgba(20,16,12,${0.45 * Math.min(1, (2 - age) / 0.6)})`;
    ctx.beginPath(); ctx.arc(b.x, b.y, R * 0.28, 0, Math.PI * 2); ctx.fill();
    const fire = Math.max(0, 1 - age / 0.4);
    if (fire > 0) {
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, R * 0.55);
      g.addColorStop(0, `rgba(255,245,210,${fire})`);
      g.addColorStop(0.35, `rgba(255,170,60,${fire * 0.85})`);
      g.addColorStop(1, 'rgba(120,60,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(b.x, b.y, R * 0.55, 0, Math.PI * 2); ctx.fill();
    }
    const ring = Math.min(1, age / 0.3);
    if (ring < 1) {
      ctx.strokeStyle = `rgba(255,240,220,${0.5 * (1 - ring)})`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(b.x, b.y, R * ring, 0, Math.PI * 2); ctx.stroke();
    }
    // Dust hanging in the air for a bit.
    const dust = Math.max(0, 1 - age / 1.6);
    if (dust > 0) {
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, R * 0.7);
      g.addColorStop(0, `rgba(120,112,100,${0.35 * dust})`);
      g.addColorStop(1, 'rgba(120,112,100,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(b.x, b.y, R * 0.7, 0, Math.PI * 2); ctx.fill();
    }
  }
}

/** Stinger: a small pop and a spray of rubber pellets skidding out in every direction. */
function drawStinger(ctx: Ctx, b: Blast, age: number): void {
  if (age < 0.12) {
    const a = 1 - age / 0.12;
    const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, 40);
    g.addColorStop(0, `rgba(255,250,230,${0.8 * a})`);
    g.addColorStop(1, 'rgba(255,250,230,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(b.x, b.y, 40, 0, Math.PI * 2); ctx.fill();
  }
  const fade = Math.max(0, 1 - age / 1.2);
  if (fade <= 0) return;
  let s = (Math.round(b.time * 1000) * 31 + Math.round(b.x) * 7 + Math.round(b.y)) >>> 0;
  const r = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  ctx.fillStyle = `rgba(30,30,32,${fade})`;
  for (let i = 0; i < 40; i++) {
    const dir = r() * Math.PI * 2, reach = STINGER.radius * (0.4 + r() * 0.6);
    const go = reach * (1 - Math.exp(-7 * age));
    ctx.beginPath(); ctx.arc(b.x + Math.cos(dir) * go, b.y + Math.sin(dir) * go, 1.4, 0, Math.PI * 2); ctx.fill();
  }
  const ring = Math.min(1, age / 0.25);
  if (ring < 1) {
    ctx.strokeStyle = `rgba(255,255,255,${0.35 * (1 - ring)})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(b.x, b.y, STINGER.radius * ring, 0, Math.PI * 2); ctx.stroke();
  }
}

/** EMP: a blue pulse rolling out to its full reach, with crackles of static. */
function drawEmp(ctx: Ctx, b: Blast, age: number): void {
  const k = Math.min(1, age / 0.45);
  const fade = Math.max(0, 1 - age / 0.9);
  if (fade <= 0) return;
  const R = 900 * k; // the pulse rolls out from the phone (it really reaches the whole map)
  const g = ctx.createRadialGradient(b.x, b.y, R * 0.6, b.x, b.y, R + 1);
  g.addColorStop(0, 'rgba(90,168,255,0)');
  g.addColorStop(0.85, `rgba(90,168,255,${0.22 * fade})`);
  g.addColorStop(1, 'rgba(90,168,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(b.x, b.y, R + 1, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = `rgba(160,210,255,${0.75 * fade})`;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(b.x, b.y, R, 0, Math.PI * 2); ctx.stroke();
  if (age < 0.5) for (let i = 0; i < 3; i++) drawJammed(ctx, b.x, b.y, age + i * 0.3, i + 1);
}

/** Hit by an enemy EMP: a small notice at the top of your view, counting down. */
export function drawJammedNotice(ctx: Ctx, p: Player, w: number): void {
  if (p.jammed <= 0 || !p.alive) return;
  const flicker = Math.random() < 0.08 ? 0.4 : 1;
  ctx.save();
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  const text = `EMP · gadgets and flashlight dead · ${Math.ceil(p.jammed)}s`;
  const tw = ctx.measureText(text).width + 24;
  ctx.globalAlpha = Math.min(1, p.jammed / 0.5) * flicker;
  ctx.fillStyle = 'rgba(12,20,34,0.75)';
  ctx.fillRect(w / 2 - tw / 2, 58, tw, 24);
  ctx.fillStyle = '#8cc8ff';
  ctx.fillText(text, w / 2, 75);
  ctx.restore();
}

/** Stung by a stinger: everything doubles up and swims a little, worse the more you got hit.
 *  Done by copying the finished frame over itself, slightly shifted (works in every browser). */
export function drawDaze(ctx: Ctx, p: Player, now: number): void {
  if (p.daze <= 0 || !p.alive) return;
  const k = Math.min(1, p.daze / 1.5);
  const canvas = ctx.canvas;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const amp = 6 * k * (canvas.width / 1200 + 0.5);
  for (const [i, a] of [[0, 0.32], [1, 0.22]] as const) {
    const t = now * (2.1 + i * 0.7) + i * 2;
    ctx.globalAlpha = a * k;
    ctx.drawImage(canvas, Math.cos(t) * amp, Math.sin(t * 1.3) * amp * 0.7);
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = `rgba(30,30,34,${0.18 * k})`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
}

/** A motion sensor zone with someone in it: the whole circle flashes red twice, then fades. No position given. */
function drawZoneFlash(ctx: Ctx, p: Ping, age: number, a: number): void {
  const pulse = age < 0.5 ? 0.6 + 0.4 * Math.cos(age * Math.PI * 4) : 1; // two quick blinks, then a fade
  ctx.save();
  ctx.fillStyle = `rgba(255,50,40,${0.22 * a * pulse})`;
  ctx.strokeStyle = `rgba(255,70,60,${0.85 * a * pulse})`;
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(p.x, p.y, p.r!, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.restore();
}

/** Where your team's gadgets spotted enemies: a red diamond that fades (sensor zones flash the whole circle). */
export function drawPings(ctx: Ctx, pings: Ping[], now: number): void {
  for (const p of pings) {
    const a = Math.max(0, 1 - (now - p.time) / SENSOR.pingTime);
    if (a <= 0) continue;
    if (p.r) { drawZoneFlash(ctx, p, now - p.time, a); continue; }
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.strokeStyle = `rgba(255,70,60,${a})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(12, 0); ctx.lineTo(0, 12); ctx.lineTo(-12, 0); ctx.closePath(); ctx.stroke();
    ctx.fillStyle = `rgba(255,70,60,${a * 0.35})`;
    ctx.fill();
    const grow = 1 - a;
    ctx.strokeStyle = `rgba(255,70,60,${a * 0.6})`;
    ctx.beginPath(); ctx.arc(0, 0, 14 + grow * 26, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
}

/** Screen-space white-out while you're flashed (or stunned by a breaching charge). */
export function drawBlindness(ctx: Ctx, p: Player, w: number, h: number): void {
  if (p.blind <= 0 || !p.alive) return;
  const a = Math.min(1, p.blind / 0.8) * (p.blind > FLASH.maxBlind * 0.6 ? 1 : 0.97);
  ctx.fillStyle = `rgba(255,255,250,${a})`;
  ctx.fillRect(0, 0, w, h);
}


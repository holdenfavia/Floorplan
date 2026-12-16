import type { Blast, Game, Ping, Player } from '../sim/game';
import { DOOR_BLOW } from '../sim/tuning';
import { ALARM, BREACH, CLAYMORE, DOORCAM, SHAPED, FLASH, FRAG, MOLOTOV, SENSOR, SMOKE, type GearId } from '../sim/gear';
import { castRay } from '../sim/geometry';

/** Drawing for grenades and gadgets: the things on the ground, smoke clouds, explosions,
 *  motion-sensor pings, and the white-out when you're flashed. */

type Ctx = CanvasRenderingContext2D;
const TEAM_ACCENT = ['#4d8cff', '#ff8c33'];

/** Grenades and gadgets lying on (or sliding across) the floor. Drawn under the fog. */
export function drawThrownItems(ctx: Ctx, game: Game, viewer: Player): void {
  for (const t of game.thrown) {
    if ((t.kind === 'smoke' || t.kind === 'molotov') && t.active) continue; // the cloud / fire is drawn separately
    const blink = Math.floor(game.time * (t.active ? 2 : 6)) % 2 === 0;
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(2, 3, 6, 5, 0, 0, Math.PI * 2); ctx.fill();
    drawItemShape(ctx, t.kind, t.kind === 'claymore' ? t.dir : game.time * 6 * Math.min(1, Math.hypot(t.vx, t.vy) / 200));
    // Little status light in the team's colour (red for enemies) so you can tell whose it is.
    const light = t.team === viewer.team ? TEAM_ACCENT[t.team % 2] : '#ff3b30';
    if (blink && t.kind !== 'smoke' && t.kind !== 'molotov') { ctx.fillStyle = light; ctx.beginPath(); ctx.arc(0, 0, 1.8, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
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
    if (t.kind === 'claymore' && t.wire) {
      // Trip wire across a doorway or hole: red to your team, a bright shimmering line to an enemy who can see it.
      const [x1, y1, x2, y2] = t.wire;
      const mine = t.team === viewer.team;
      if (!mine) {
        // Enemy wire: a bright, slowly shimmering line with a soft glow so it reads at a glance.
        const shimmer = 0.75 + 0.25 * Math.sin(game.time * 5 + t.id);
        ctx.strokeStyle = `rgba(255,240,200,${0.25 * shimmer})`;
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      }
      ctx.strokeStyle = mine ? (t.active ? 'rgba(255,70,50,0.75)' : 'rgba(255,200,120,0.4)') : 'rgba(255,250,230,0.95)';
      ctx.lineWidth = mine ? 1.2 : 1.8;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      // The wire runs back to the claymore along the floor.
      const near = Math.hypot(x1 - t.x, y1 - t.y) < Math.hypot(x2 - t.x, y2 - t.y) ? [x1, y1] : [x2, y2];
      ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(t.x, t.y); ctx.lineTo(near[0], near[1]); ctx.stroke();
      ctx.setLineDash([]);
    } else if (t.kind === 'claymore' && t.team === viewer.team) {
      // Your team's claymore: the wedge that sets it off, faint while arming, then two thin red sight lines.
      const half = CLAYMORE.triggerHalfDeg * Math.PI / 180;
      ctx.fillStyle = t.active ? 'rgba(255,70,50,0.07)' : 'rgba(255,200,120,0.05)';
      ctx.beginPath(); ctx.moveTo(t.x, t.y); ctx.arc(t.x, t.y, CLAYMORE.triggerRange, t.dir - half, t.dir + half); ctx.closePath(); ctx.fill();
      if (t.active) {
        ctx.strokeStyle = 'rgba(255,60,40,0.35)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (const s of [-half, half]) {
          ctx.moveTo(t.x, t.y);
          ctx.lineTo(t.x + Math.cos(t.dir + s) * CLAYMORE.triggerRange, t.y + Math.sin(t.dir + s) * CLAYMORE.triggerRange);
        }
        ctx.stroke();
      }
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
  } else if (kind === 'claymore') {
    // Seen from above: a curved olive slab, convex side facing out (+x), on two pairs of little legs.
    ctx.fillStyle = '#2a2c22';
    ctx.fillRect(-5, -8, 2, 2.5); ctx.fillRect(-5, 5.5, 2, 2.5);
    ctx.fillStyle = '#5a5f3e';
    ctx.beginPath();
    ctx.moveTo(-3, -9); ctx.quadraticCurveTo(4, 0, -3, 9); ctx.lineTo(-6, 9); ctx.quadraticCurveTo(1, 0, -6, -9); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2b2d22';
    ctx.fillRect(-4.5, -1, 2, 2); // detonator plug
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
function spotsFor(game: Game, x: number, y: number): { x: number; y: number; d: number; s: number }[] {
  const key = `${Math.round(x)},${Math.round(y)}`;
  let spots = flameSpots.get(key);
  if (spots) return spots;
  if (flameSpots.size > 40) flameSpots.clear();
  const rects = game.sightBlockers();
  spots = [{ x, y, d: 0, s: 0 }];
  const step = 13;
  for (let gx = -MOLOTOV.radius; gx <= MOLOTOV.radius; gx += step) {
    for (let gy = -MOLOTOV.radius; gy <= MOLOTOV.radius; gy += step) {
      const s = ((gx * 73856093) ^ (gy * 19349663)) >>> 0;
      const jx = gx + ((s % 7) - 3), jy = gy + (((s >> 3) % 7) - 3); // a little jitter so it's not a grid
      const d = Math.hypot(jx, jy);
      if (d < 1 || d > MOLOTOV.radius) continue;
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

/** Smoke clouds: soft, slowly churning puffs. Drawn over the fog, because everyone can see smoke. */
export function drawSmoke(ctx: Ctx, game: Game): void {
  for (const t of game.thrown) {
    if (t.kind !== 'smoke' || !t.active || t.radius <= 0) continue;
    const fade = Math.min(1, t.life / SMOKE.fadeTime);
    ctx.save();
    ctx.globalAlpha = 0.9 * fade;
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + game.time * 0.08 * (i % 2 ? 1 : -1) + t.id;
      const off = i === 0 ? 0 : t.radius * 0.5;
      const x = t.x + Math.cos(a) * off, y = t.y + Math.sin(a) * off;
      const r = t.radius * (i === 0 ? 0.85 : 0.62);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(196,198,200,0.85)');
      g.addColorStop(0.6, 'rgba(170,173,176,0.6)');
      g.addColorStop(1, 'rgba(150,153,156,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}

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
    if (b.kind === 'claymore') { drawClaymoreBlast(ctx, b, age); continue; }
    const R = b.kind === 'frag' ? FRAG.radius : b.kind === 'shaped' ? SHAPED.radius : BREACH.radius;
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

/** A claymore going off: a fan of fire and steel streaks out the front, a small puff behind, dust after. */
function drawClaymoreBlast(ctx: Ctx, b: Blast, age: number): void {
  const a = b.a ?? 0, half = CLAYMORE.halfDeg * Math.PI / 180, R = CLAYMORE.radius;
  // Scorch fan on the floor.
  ctx.fillStyle = `rgba(20,16,12,${0.35 * Math.min(1, (2 - age) / 0.6)})`;
  ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.arc(b.x, b.y, R * 0.35, a - half * 0.8, a + half * 0.8); ctx.closePath(); ctx.fill();
  const fire = Math.max(0, 1 - age / 0.3);
  if (fire > 0) {
    const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, R * 0.6);
    g.addColorStop(0, `rgba(255,245,210,${fire})`);
    g.addColorStop(0.4, `rgba(255,170,60,${fire * 0.8})`);
    g.addColorStop(1, 'rgba(120,60,20,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.arc(b.x, b.y, R * 0.6, a - half, a + half); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(b.x, b.y, CLAYMORE.backRadius * 0.6, 0, Math.PI * 2); ctx.fill();
  }
  // Steel balls: streaks flying out across the fan.
  const fly = Math.min(1, age / 0.18);
  const streak = Math.max(0, 1 - age / 0.35);
  if (streak > 0) {
    let s = (Math.round(b.time * 1000) * 31 + Math.round(b.x) * 7 + Math.round(b.y)) >>> 0;
    const r = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
    ctx.strokeStyle = `rgba(255,230,180,${0.8 * streak})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 28; i++) {
      const d = a + (r() * 2 - 1) * half, far = R * (0.6 + 0.4 * r()) * fly;
      const near = Math.max(0, far - 26);
      ctx.moveTo(b.x + Math.cos(d) * near, b.y + Math.sin(d) * near);
      ctx.lineTo(b.x + Math.cos(d) * far, b.y + Math.sin(d) * far);
    }
    ctx.stroke();
  }
  const dust = Math.max(0, 1 - age / 1.6);
  if (dust > 0) {
    const x = b.x + Math.cos(a) * R * 0.3, y = b.y + Math.sin(a) * R * 0.3;
    const g = ctx.createRadialGradient(x, y, 0, x, y, R * 0.5);
    g.addColorStop(0, `rgba(120,112,100,${0.35 * dust})`);
    g.addColorStop(1, 'rgba(120,112,100,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, R * 0.5, 0, Math.PI * 2); ctx.fill();
  }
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


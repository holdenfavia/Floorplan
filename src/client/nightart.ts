import type { Beam, Game, Player } from '../sim/game';
import { NIGHT, windowLights, windowPool } from '../sim/night';

/**
 * Night maps: a layer of darkness over the map and players, with light cut out of it where there is
 * some: moonlight outside, window light, flashlight beams, muzzle flashes and explosions. It's drawn
 * on its own canvas (so the lights can erase the dark) and then laid over the game, under the fog.
 */

// How dark it is, 0 = not at all, 1 = black.
const DARK_INDOORS = 0.86;
const DARK_OUTSIDE = 0.5; // moonlit
const NIGHT_RGB = '4, 8, 20'; // a deep blue-black

let layer: HTMLCanvasElement | null = null;

/** ctx must be set up to draw in world units (as drawView does). */
export function drawNight(ctx: CanvasRenderingContext2D, game: Game, viewer: Player | null): void {
  const canvas = ctx.canvas;
  layer ??= document.createElement('canvas');
  if (layer.width !== canvas.width || layer.height !== canvas.height) { layer.width = canvas.width; layer.height = canvas.height; }
  const n = layer.getContext('2d')!;
  n.setTransform(1, 0, 0, 1, 0, 0);
  n.globalCompositeOperation = 'source-over';
  n.clearRect(0, 0, layer.width, layer.height);
  n.setTransform(ctx.getTransform());
  const map = game.map;

  // The dark: dim everywhere (moonlight), much darker under a roof. Courtyards are open to the sky.
  const big = 5000;
  n.fillStyle = `rgba(${NIGHT_RGB}, ${DARK_OUTSIDE})`;
  n.fillRect(-big, -big, map.width + big * 2, map.height + big * 2);
  n.beginPath();
  for (const r of map.indoor) n.rect(r.x, r.y, r.w, r.h);
  for (const r of map.rooms ?? []) if (r.type === 'courtyard') n.rect(r.x, r.y, r.w, r.h);
  // Layered over the moonlit dark, this makes the inside exactly DARK_INDOORS.
  n.fillStyle = `rgba(${NIGHT_RGB}, ${(DARK_INDOORS - DARK_OUTSIDE) / (1 - DARK_OUTSIDE)})`;
  n.fill('evenodd');
  // Buildings standing in a courtyard (the compound) are roofed again.
  const yards = (map.rooms ?? []).filter((r) => r.type === 'courtyard');
  if (yards.length) {
    n.beginPath();
    for (const r of map.rooms ?? []) {
      if (r.type === 'courtyard' || r.type === 'rug') continue;
      const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      if (yards.some((y) => cx >= y.x && cx <= y.x + y.w && cy >= y.y && cy <= y.y + y.h)) n.rect(r.x - 8, r.y - 8, r.w + 16, r.h + 16);
    }
    n.fill();
  }

  // Light erases the dark.
  n.globalCompositeOperation = 'destination-out';

  // Moonlight through the windows: a pale patch on the floor, fading into the room.
  for (const l of windowLights(map)) {
    const pool = windowPool(l);
    const mx = (l.x1 + l.x2) / 2, my = (l.y1 + l.y2) / 2;
    const g = n.createLinearGradient(mx, my, mx + l.nx * NIGHT.poolDepth, my + l.ny * NIGHT.poolDepth);
    g.addColorStop(0, 'rgba(0,0,0,0.8)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.45)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    n.fillStyle = g;
    n.beginPath();
    pool.forEach((p, i) => (i ? n.lineTo(p.x, p.y) : n.moveTo(p.x, p.y)));
    n.closePath();
    n.fill();
  }

  const glow = (x: number, y: number, r: number, a: number) => {
    const g = n.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(0,0,0,${a})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    n.fillStyle = g;
    n.beginPath(); n.arc(x, y, r, 0, Math.PI * 2); n.fill();
  };

  // Your eyes get used to the dark: you can just make out what's right around you.
  if (viewer?.alive) glow(viewer.x, viewer.y, NIGHT.closeSight * 1.4, 0.55);

  // Flashlight beams: bright near the gun, fading out at the end of their reach, stopped by walls.
  for (const { beam: p, clip } of beamsToDraw(game, viewer)) {
    n.save();
    if (clip) clipTo(n, clip);
    const beam = game.beamPolygon(p);
    const g = n.createRadialGradient(p.x, p.y, 0, p.x, p.y, NIGHT.beamRange);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.45, 'rgba(0,0,0,0.85)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    n.fillStyle = g;
    n.beginPath();
    beam.forEach((pt, i) => (i ? n.lineTo(pt.x, pt.y) : n.moveTo(pt.x, pt.y)));
    n.closePath();
    n.fill();
    if (!clip) glow(p.x, p.y, 34, 0.7); // spill around whoever holds it
    n.restore();
  }

  // Muzzle flashes light up the room for a moment. Explosions even more.
  const seen = new Set<string>();
  for (const t of game.tracers) {
    const age = game.time - t.time;
    if (age < 0 || age > NIGHT.flashTime) continue;
    const k = `${t.shooter}:${t.shot}`;
    if (seen.has(k)) continue; // shotgun pellets: one flash
    seen.add(k);
    glow(t.x1, t.y1, 170, 0.9 * (1 - age / NIGHT.flashTime));
  }
  for (const b of game.blasts) {
    const age = game.time - b.time;
    if (age < 0 || age > 0.6 || b.kind === 'doorblow') continue;
    glow(b.x, b.y, b.kind === 'flash' ? 420 : 300, 1 - age / 0.6);
  }

  n.globalCompositeOperation = 'source-over';
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(layer, 0, 0);
  ctx.restore();
}

/** Night: the beam itself, a faint warm haze in the air in front of each flashlight. Drawn over the dark. */
export function drawBeams(ctx: CanvasRenderingContext2D, game: Game, viewer: Player | null): void {
  for (const { beam: p, clip } of beamsToDraw(game, viewer)) {
    ctx.save();
    if (clip) clipTo(ctx, clip);
    const beam = game.beamPolygon(p);
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, NIGHT.beamRange);
    g.addColorStop(0, 'rgba(255,240,200,0.16)');
    g.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    beam.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

type Pt = { x: number; y: number };

/** Every flashlight to draw: the players you can see, plus enemies you can't see whose light shines
 *  into your view. Those are clipped to what you can see, so the light gives away only itself. */
function beamsToDraw(game: Game, viewer: Player | null): { beam: Beam; clip: Pt[] | null }[] {
  const list: { beam: Beam; clip: Pt[] | null }[] = [];
  for (const p of game.players) if (p.alive && p.light && p.bot !== 'target') list.push({ beam: p, clip: null });
  if (game.strayBeams.length) {
    const view = viewer?.alive ? game.visionPolygon(viewer) : null;
    for (const b of game.strayBeams) list.push({ beam: b, clip: view });
  }
  return list;
}

function clipTo(c: CanvasRenderingContext2D, poly: Pt[]): void {
  c.beginPath();
  poly.forEach((pt, i) => (i ? c.lineTo(pt.x, pt.y) : c.moveTo(pt.x, pt.y)));
  c.closePath();
  c.clip();
}

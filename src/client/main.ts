import { Game, type Player } from '../sim/game';
import { angleDiff } from '../sim/geometry';
import { LocalController, RawInput } from './input';
import { Connection, type ReceivedSnapshot } from './net';
import { drawRoster, drawView, screenToWorld, type View } from './render';

/** Online client: joins the server, sends your input 60 times a second, and draws what the
 *  server says you can see. Other players are shown slightly in the past (INTERP_DELAY) so they
 *  move smoothly between the server's 30 updates per second. */

const TICK = 1 / 60;
const INTERP_DELAY = 100; // ms
const WORLD_HEIGHT_ON_SCREEN = 900;
const CAMERA_LOOKAHEAD = 110;
const HINT = 'WASD move · Mouse aim · Left click fire · Right click steady aim · R reload · Q swap gun · E door   (gamepad works too)';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const joinPanel = document.getElementById('join') as HTMLFormElement;
const nameInput = document.getElementById('name') as HTMLInputElement;
const statusText = document.getElementById('status') as HTMLParagraphElement;

const raw = new RawInput(canvas);
const controller = new LocalController(raw, 0);
const game = new Game(); // a local copy, filled from the server's snapshots, used for drawing
let conn: Connection | null = null;
let view: View = { x: 0, y: 0, w: 1, h: 1, scale: 1, camX: 0, camY: 0 };
const camera = { x: 800, y: 500 };
let lastRound = -1;
let accumulator = 0;
let lastTime = performance.now();

nameInput.value = localStorage.getItem('floorplan-name') ?? '';
joinPanel.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = nameInput.value.trim() || 'Player';
  try { localStorage.setItem('floorplan-name', name); } catch { /* private mode */ }
  statusText.textContent = 'Connecting...';
  conn = new Connection(name);
  conn.onStatus = (status) => {
    if (status === 'connected') { joinPanel.hidden = true; canvas.focus(); }
    else {
      joinPanel.hidden = false;
      statusText.textContent = status === 'full'
        ? 'The match is full (2 vs 2). Try again later.'
        : 'Disconnected from the server. Is it running? (npm run dev)';
      conn = null;
    }
  };
});

function layout(): void {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  view = { ...view, w: window.innerWidth, h: window.innerHeight, scale: window.innerHeight / WORLD_HEIGHT_ON_SCREEN };
}

/** Copies the server's view of the world into our local Game, smoothing movement. */
function applySnapshots(snaps: ReceivedSnapshot[], myId: number, now: number): Player | undefined {
  const latest = snaps[snaps.length - 1];
  const renderAt = now - INTERP_DELAY;
  let older = snaps[0], newer = latest;
  for (let i = snaps.length - 1; i > 0; i--) {
    if (snaps[i - 1].at <= renderAt) { older = snaps[i - 1]; newer = snaps[i]; break; }
  }
  const f = newer.at > older.at ? Math.min(Math.max((renderAt - older.at) / (newer.at - older.at), 0), 1) : 1;

  const players: Player[] = [];
  for (const p of newer.s.players) {
    if (p.id === myId) continue;
    const a = older.s.players.find((o) => o.id === p.id);
    if (!a) { players.push(p); continue; }
    players.push({ ...p, x: a.x + (p.x - a.x) * f, y: a.y + (p.y - a.y) * f, aim: a.aim + angleDiff(a.aim, p.aim) * f });
  }
  // You: the newest data, nudged forward by your velocity so it feels responsive.
  const meNow = latest.s.players.find((p) => p.id === myId);
  if (meNow) {
    const ahead = Math.min(now - latest.at, 100) / 1000;
    // Your aim is drawn from your own mouse/stick right away instead of waiting for the server.
    players.push({
      ...meNow, x: meNow.x + meNow.vx * ahead, y: meNow.y + meNow.vy * ahead,
      aim: controller.aim, aimDistance: controller.lastAimDistance,
    });
  }

  const s = latest.s;
  game.players.length = 0;
  game.players.push(...players);
  game.tracers.length = 0;
  game.tracers.push(...s.tracers);
  s.doors.forEach((open, i) => { if (game.doors[i]) game.doors[i].open = open; });
  game.scores = s.scores;
  game.round = s.round;
  game.banner = s.banner;
  game.bannerUntil = s.bannerUntil;
  game.time = s.time + (now - latest.at) / 1000;
  return players.find((p) => p.id === myId);
}

function frame(now: number): void {
  const dt = Math.min((now - lastTime) / 1000, 0.25);
  lastTime = now;
  ctx.fillStyle = '#141416';
  ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);

  const snaps = conn?.snapshots ?? [];
  const me = conn && snaps.length ? applySnapshots(snaps, conn.myId, now) : undefined;

  if (conn && me) {
    // Send input at a steady 60 per second.
    controller.mouseWorld = screenToWorld(view, raw.mouseX, raw.mouseY);
    controller.playerPos = { x: me.x, y: me.y };
    accumulator += dt;
    while (accumulator >= TICK) {
      conn.sendInput(controller.sample(TICK));
      accumulator -= TICK;
    }

    // Camera follows you, looking a little ahead. Snap on a new round.
    const tx = me.x + Math.cos(me.aim) * CAMERA_LOOKAHEAD, ty = me.y + Math.sin(me.aim) * CAMERA_LOOKAHEAD;
    if (game.round !== lastRound) {
      lastRound = game.round;
      camera.x = tx; camera.y = ty;
      controller.resetAim(me.aim);
    }
    const follow = 1 - Math.exp(-6 * dt);
    camera.x += (tx - camera.x) * follow;
    camera.y += (ty - camera.y) * follow;
    view.camX = camera.x;
    view.camY = camera.y;

    drawView(ctx, game, me, view, HINT);
    drawRoster(ctx, snaps[snaps.length - 1].s.roster, conn.myId, view.w - 14, 12);
    if (game.time < game.bannerUntil) {
      ctx.font = '600 36px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'black';
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#fff';
      ctx.fillText(game.banner, view.w / 2, view.h * 0.28);
      ctx.shadowBlur = 0;
    }
  }
  requestAnimationFrame(frame);
}

window.addEventListener('resize', layout);
layout();
requestAnimationFrame(frame);

// Handy for poking at things from the browser console.
(window as unknown as { floorplan: unknown }).floorplan = { game, get conn() { return conn; } };

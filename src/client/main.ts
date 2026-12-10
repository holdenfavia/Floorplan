import { Game } from '../sim/game';
import type { InputState } from '../sim/types';
import { GamepadOrKeysController, KeyboardMouseController, RawInput, type PlayerController } from './input';
import { drawView, screenToWorld, type View } from './render';

/** Local split-screen match: left half is Player 1, right half is Player 2. */

const TICK = 1 / 60; // the simulation always advances in fixed 1/60 s steps
const WORLD_HEIGHT_ON_SCREEN = 900; // how many world units fit vertically in a view
const CAMERA_LOOKAHEAD = 110;
const HINTS = [
  'P1  WASD move · Mouse aim · Left click fire · Right click steady aim · R reload · Q swap gun · E door',
  'P2  Gamepad: L-stick move · R-stick aim · RT fire · LT steady · X reload · Y swap · A door\n' +
    'Keys: IJKL move · Left/Right arrows turn · Up arrow fire · U steady · Down arrow reload · P swap · O door',
];

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const raw = new RawInput(canvas);

const game = new Game([
  { name: 'P1', team: 0 },
  { name: 'P2', team: 1 },
]);
const p1 = new KeyboardMouseController(raw, game.players[0].aim);
const controllers: PlayerController[] = [p1, new GamepadOrKeysController(raw, game.players[1].aim)];
const cameras = game.players.map((p) => ({ x: p.x, y: p.y }));

let views: View[] = [];
let lastRound = game.round;
let accumulator = 0;
let lastTime = performance.now();

function layout(): void {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const w = window.innerWidth, h = window.innerHeight, gap = 4;
  const half = (w - gap) / 2;
  const scale = h / WORLD_HEIGHT_ON_SCREEN;
  views = [0, 1].map((i) => ({ x: i * (half + gap), y: 0, w: half, h, scale, camX: 0, camY: 0 }));
}

function frame(now: number): void {
  const dt = Math.min((now - lastTime) / 1000, 0.25);
  lastTime = now;

  if (raw.key('Backspace')) { game.resetMatch(); raw.keys.delete('Backspace'); }

  // Mouse aim is measured in Player 1's half of the screen.
  const v1 = views[0];
  p1.mouseWorld = screenToWorld(v1, raw.mouseX, raw.mouseY);
  p1.playerPos = { x: game.players[0].x, y: game.players[0].y };

  accumulator += dt;
  while (accumulator >= TICK) {
    const inputs: InputState[] = controllers.map((c) => c.sample(TICK));
    game.step(inputs, TICK);
    accumulator -= TICK;
  }

  // New round: snap cameras and aim to the spawn points.
  if (game.round !== lastRound) {
    lastRound = game.round;
    game.players.forEach((p, i) => { cameras[i].x = p.x; cameras[i].y = p.y; controllers[i].resetAim(p.aim); });
  }

  // Cameras follow their player, looking a little ahead of where they aim.
  const follow = 1 - Math.exp(-6 * dt);
  views.forEach((v, i) => {
    const p = game.players[i];
    const tx = p.x + Math.cos(p.aim) * CAMERA_LOOKAHEAD, ty = p.y + Math.sin(p.aim) * CAMERA_LOOKAHEAD;
    cameras[i].x += (tx - cameras[i].x) * follow;
    cameras[i].y += (ty - cameras[i].y) * follow;
    v.camX = cameras[i].x;
    v.camY = cameras[i].y;
  });

  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
  views.forEach((v, i) => drawView(ctx, game, game.players[i], v, HINTS[i]));

  if (game.time < game.bannerUntil) {
    ctx.font = '600 36px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.shadowColor = 'black';
    ctx.shadowBlur = 8;
    ctx.fillStyle = '#fff';
    ctx.fillText(game.banner, window.innerWidth / 2, window.innerHeight * 0.28);
    ctx.shadowBlur = 0;
  }
  requestAnimationFrame(frame);
}

window.addEventListener('resize', layout);
layout();
canvas.focus();
requestAnimationFrame(frame);

// Handy for testing from the browser console.
(window as unknown as { floorplan: unknown }).floorplan = { game, controllers };

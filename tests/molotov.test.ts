/** Molotov checks, run with: npm test */
import { Game, snapshotFor } from '../src/sim/game';
import { emptyInput } from '../src/sim/types';
import { MOLOTOV } from '../src/sim/gear';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function run(g: Game, secs: number, inputs = new Map()) { for (let i = 0; i < secs * 60; i++) { g.step(inputs, 1 / 60); inputs = new Map(); } }
function place(p: any, x: number, y: number, aim: number) { p.x = x; p.y = y; p.aim = aim; p.vx = p.vy = 0; }
const nade = (p: any, dist: number) => { const i = emptyInput(p.aim); i.aimDistance = dist; i.grenadePressed = true; return new Map([[p.id, i]]); };
function setup() {
  const g = new Game();
  const a = g.addPlayer('A', 2, 0, ['carbine', 'pistol'], ['molotov', 'sensor', 'decoy'])!;
  const b = g.addPlayer('B', 2, 1)!;
  return { g, a, b };
}
// Lands, catches fire, burns whoever stands in it, then goes out.
{
  const { g, a, b } = setup();
  place(a, 150, 150, 0); place(b, 350, 150, Math.PI);
  run(g, 0.02, nade(a, 200));
  ok(g.thrown.length === 1 && a.gearLeft[0] === 1, 'molotov thrown, one of two used up');
  run(g, 1.2);
  const fire = g.thrown.find((t) => t.kind === 'molotov');
  ok(!!fire && fire.active, 'it smashed and caught fire where it landed');
  ok(Math.abs(fire!.x - 350) < 20, `landed near the crosshair (x=${fire!.x.toFixed(0)})`);
  ok(b.health < 100, `enemy in the fire is burning (${b.health.toFixed(0)} hp)`);
  ok(a.alive && a.health === 100, 'thrower 200 away is fine');
  ok(snapshotFor(g, b.id).thrown.some((t) => t.kind === 'molotov'), 'everyone is sent the fire');
  run(g, 3);
  ok(!b.alive, 'standing in it kills you within a few seconds');
  run(g, MOLOTOV.duration);
  ok(!g.thrown.some((t) => t.kind === 'molotov'), 'the fire burns out');
}
// Someone just outside the fire is not hurt.
{
  const { g, a, b } = setup();
  place(a, 150, 150, 0); place(b, 350, 150 + MOLOTOV.radius + 40, Math.PI);
  run(g, 0.02, nade(a, 200));
  run(g, 4);
  ok(b.health === 100, 'just outside the flames: no damage');
}
// Smashes on the first wall instead of bouncing, and the flames don't go through the wall.
{
  const { g, a, b } = setup();
  const wall = g.map.blocks.find((w) => (w.kind ?? 'wall') === 'wall' && w.h > 200 && w.w < 40 && w.x > 300)!;
  ok(!!wall, `found a wall to test against (${wall?.x},${wall?.y} ${wall?.w}x${wall?.h})`);
  const y = wall.y + wall.h / 2;
  place(a, wall.x - 150, y, 0); place(b, wall.x + wall.w + 25, y, Math.PI);
  run(g, 0.02, nade(a, 400));
  run(g, 0.6);
  const fire = g.thrown.find((t) => t.kind === 'molotov');
  ok(!!fire && fire.active && fire.x < wall.x, 'it broke against the wall on the thrower\'s side');
  run(g, 3);
  ok(b.health === 100, 'enemy on the other side of the wall is not burned');
}

/** Claymore checks, run with: npm test */
import { Game, snapshotFor } from '../src/sim/game';
import { CLAYMORE, cleanGear, cleanRoleGadgets } from '../src/sim/gear';
import { emptyInput } from '../src/sim/types';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function run(g: Game, secs: number, inputs = new Map()) { for (let i = 0; i < secs * 60; i++) { g.step(inputs, 1 / 60); inputs = new Map(); } }
function place(p: any, x: number, y: number, aim: number) { p.x = x; p.y = y; p.aim = aim; p.vx = p.vy = 0; }
const plant = (p: any) => { const i = emptyInput(p.aim); i.gadgetPressed = true; return new Map([[p.id, i]]); };
function setup() {
  const g = new Game();
  const a = g.addPlayer('A', 2, 0, ['carbine', 'pistol'], ['frag', 'claymore', 'alarm'])!;
  const b = g.addPlayer('B', 2, 1, ['carbine', 'pistol'], ['flash', 'decoy', 'alarm'])!;
  return { g, a, b };
}
ok(cleanGear(['frag', 'claymore', 'sensor'])[1] === 'claymore', 'claymore can go in a gadget slot');
ok(cleanRoleGadgets(['breach', 'doorcam', 'claymore', 'alarm'])[2] === 'claymore', 'defenders can take it');
ok(cleanRoleGadgets(['claymore', 'doorcam', 'barricade', 'alarm'])[0] !== 'claymore', 'attackers cannot');
// Planted in front of you, facing your aim; arms; enemy walks in front -> dies.
{
  const { g, a, b } = setup();
  place(a, 150, 150, 0); place(b, 700, 150, Math.PI);
  run(g, 0.02, plant(a));
  const c = g.thrown.find((t) => t.kind === 'claymore')!;
  ok(!!c && Math.abs(c.x - (150 + CLAYMORE.setDown)) < 1 && c.dir === 0 && a.gearLeft[1] === 1, 'set down in front, facing aim, one of two used');
  place(a, 100, 150, 0); // step back behind it
  run(g, 0.5);
  place(b, 230, 150, Math.PI); // walks in before it arms: nothing
  run(g, 0.3);
  ok(b.alive && g.thrown.includes(c) && !c.active, 'does not go off before it arms');
  place(b, 700, 150, Math.PI);
  run(g, 1.2);
  ok(c.active, 'armed after 1.5s');
  place(b, 260, 160, Math.PI);
  run(g, 0.5);
  ok(!b.alive && b.killedWith === 'claymore', 'enemy who walks in front is killed by it');
  ok(a.alive && a.health === 100, 'owner standing behind it is fine');
  ok(g.blasts.some((x) => x.kind === 'claymore' && x.a === 0), 'directional blast recorded');
  ok(!g.thrown.includes(c), 'one use');
}
// Enemy walking past BEHIND it doesn't set it off; teammates never do.
{
  const { g, a, b } = setup();
  const m = g.addPlayer('M', 2, 0)!;
  place(a, 150, 150, 0); place(b, 700, 400, Math.PI); place(m, 600, 400, 0);
  run(g, 0.02, plant(a));
  place(a, 150, 400, 0);
  run(g, 2);
  place(b, 100, 150, 0);
  run(g, 0.5);
  ok(b.alive && g.thrown.some((t) => t.kind === 'claymore'), 'enemy behind it: no trigger');
  place(b, 700, 400, Math.PI);
  place(m, 250, 150, 0);
  run(g, 0.5);
  ok(m.alive && g.thrown.some((t) => t.kind === 'claymore'), 'teammate in front: no trigger');
  // Enemy can't see it from across the map; can see it in the open nearby. No "hearing" it.
  place(m, 600, 400, 0); place(b, 600, 150, Math.PI);
  const snap = snapshotFor(g, b.id);
  ok(snap.thrown.some((t) => t.kind === 'claymore'), 'enemy who can see it gets it in the snapshot');
  // Shoot it: gone.
  const c = g.thrown.find((t) => t.kind === 'claymore')!;
  place(b, c.x + 200, c.y, Math.PI);
  const fire = emptyInput(Math.PI); fire.fireHeld = true; fire.firePressed = true;
  run(g, 0.05, new Map([[b.id, fire]]));
  ok(!g.thrown.includes(c), 'enemies can shoot it to pieces');
}

/** Morphine syringe and saline bag, run with: npm test */
import { Game } from '../src/sim/game';
import { emptyInput } from '../src/sim/types';
import { MORPHINE, SALINE } from '../src/sim/gear';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function setup() {
  const g = new Game();
  const a = g.addPlayer('A', 2, 0, ['carbine', 'pistol'], ['flash', 'morphine', 'saline'])!;
  const m = g.addPlayer('M', 2, 0, ['carbine', 'pistol'], ['flash', 'breach', 'doorcam'])!;
  const e = g.addPlayer('E', 2, 1, ['carbine', 'pistol'], ['flash', 'breach', 'doorcam'])!;
  place(e, 900, 900, 0);
  return { g, a, m, e };
}
function run(g: Game, secs: number, inputs = new Map()) { for (let i = 0; i < secs * 60; i++) { g.step(inputs, 1 / 60); } }
function place(p: any, x: number, y: number, aim: number) { p.x = x; p.y = y; p.aim = aim; p.vx = p.vy = 0; }
const press = (p: any, which: 'gadgetPressed' | 'gadget2Pressed') => { const i = emptyInput(p.aim); (i as any)[which] = true; return new Map([[p.id, i]]); };
const idle = (p: any) => new Map([[p.id, emptyInput(p.aim)]]);

// Morphine on yourself when nobody is next to you
{
  const { g, a } = setup();
  place(a, 150, 150, 0);
  a.health = 30;
  run(g, 1 / 60, press(a, 'gadgetPressed'));
  ok(a.action === 'heal' && a.actionTarget === a.id, 'morphine with nobody close starts a self-injection');
  run(g, MORPHINE.time + 0.1, idle(a));
  ok(a.health === 30 + MORPHINE.heal && a.gearLeft[1] === 1, `self-injection heals ${MORPHINE.heal} and uses one syringe (${a.health})`);
}
// Morphine on a hurt teammate you're facing
{
  const { g, a, m } = setup();
  place(a, 150, 150, 0); place(m, 190, 150, 0);
  m.health = 20; a.health = 60;
  run(g, 1 / 60, press(a, 'gadgetPressed'));
  ok(a.actionTarget === m.id, 'facing a hurt teammate: they get the needle');
  run(g, MORPHINE.time + 0.1, idle(a));
  ok(m.health === 70 && a.health === 60, 'teammate healed, medic not');
}
// Moving stops it and nothing is used up; full health with nobody hurt: nothing happens
{
  const { g, a } = setup();
  place(a, 150, 150, 0);
  run(g, 1 / 60, press(a, 'gadgetPressed'));
  ok(a.action === '', 'full health and nobody hurt nearby: morphine not used');
  a.health = 50;
  run(g, 1 / 60, press(a, 'gadgetPressed'));
  const mv = emptyInput(a.aim); mv.moveX = 1;
  run(g, 0.3, new Map([[a.id, mv]]));
  ok(a.action === '' && a.gearLeft[1] === 2 && a.health === 50, 'moving cancels the injection without using the syringe');
}
// Saline brings a downed teammate back, only once
{
  const { g, a, m } = setup();
  place(a, 150, 150, 0); place(m, 185, 150, 0);
  (g as any).damage(m, 200, null, 'test');
  ok(!m.alive, 'teammate down');
  run(g, 1 / 60, press(a, 'gadget2Pressed'));
  ok(a.action === 'revive' && a.actionTarget === m.id, 'saline over the body starts a revive');
  run(g, SALINE.time + 0.1, idle(a));
  ok(m.alive && m.health === SALINE.health, `teammate back up with ${SALINE.health} health`);
  ok(a.gearLeft[2] === 0, 'the one saline bag is used up');
  (g as any).damage(m, 200, null, 'test');
  run(g, 1 / 60, press(a, 'gadget2Pressed'));
  ok(a.action === '', 'no second revive');
}
// Getting shot knocks the revive out
{
  const { g, a, m } = setup();
  place(a, 150, 150, 0); place(m, 185, 150, 0);
  (g as any).damage(m, 200, null, 'test');
  run(g, 1 / 60, press(a, 'gadget2Pressed'));
  (g as any).damage(a, 10, null, 'test');
  run(g, SALINE.time + 0.1, idle(a));
  ok(!m.alive && a.gearLeft[2] === 1, 'hit while reviving: stopped, bag kept');
}

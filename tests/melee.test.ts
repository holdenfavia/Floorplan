/** Checks for melee (V): reach, damage, hits from behind, walls, teammates, cooldown. Run with: npm test */
import { Game, type Player } from '../src/sim/game';
import { BotSquad } from '../src/sim/bots';
import { MELEE, PLAYER } from '../src/sim/tuning';
import { emptyInput } from '../src/sim/types';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function place(p: Player, x: number, y: number, aim: number) { p.x = x; p.y = y; p.vx = p.vy = 0; p.aim = aim; }
/** One tick where `p` presses V (aiming at `aim`), then `secs` of nothing. */
function strike(g: Game, p: Player, aim = 0, secs = 0) {
  const i = emptyInput(aim); i.meleePressed = true;
  g.step(new Map([[p.id, i]]), 1 / 60);
  for (let n = 0; n < secs * 60; n++) g.step(new Map([[p.id, emptyInput(aim)]]), 1 / 60);
}
function fresh() {
  const g = new Game();
  const a = g.addPlayer('A', 2, 0)!;
  const b = g.addPlayer('B', 2, 1)!;
  for (const p of g.players) p.protectedUntil = 0;
  return { g, a, b };
}
const close = PLAYER.radius * 2 + MELEE.reach - 4;

{
  const { g, a, b } = fresh();
  place(a, 1000, 300, 0); place(b, 1000 + close, 300, Math.PI); // face to face
  strike(g, a);
  ok(b.health === 100 - MELEE.damage, `a strike from the front does ${MELEE.damage} (health ${b.health})`);
  ok(a.knifeAt > 0 && a.throwLeft > 0, 'the strike is drawn and your hands are busy for a moment');
  strike(g, a, 0, 0.1);
  ok(b.health === 100 - MELEE.damage, 'you can\'t strike again straight away');
  strike(g, a, 0, 0.1); // the 0.8s cooldown has passed by now
  for (let n = 0; n < 50; n++) g.step(new Map(), 1 / 60);
  strike(g, a);
  ok(!b.alive, 'a second strike after the cooldown takes them down');
  ok(g.kills.some((k) => k.weapon === 'melee'), 'the kill feed says melee');
}
{
  const { g, a, b } = fresh();
  place(a, 1000, 300, 0); place(b, 1000 + close, 300, 0); // b faces away from a
  strike(g, a);
  ok(!b.alive, 'a strike from behind is a takedown');
}
{
  const { g, a, b } = fresh();
  place(a, 1000, 300, 0); place(b, 1000 + close + 12, 300, Math.PI);
  strike(g, a);
  ok(b.health === 100, 'out of reach: no hit');
  place(b, 1000, 300 + close, Math.PI);
  strike(g, a, 0, 1);
  ok(b.health === 100, 'off to the side: no hit');
}
{
  // The test map's middle door is shut at x 792-808, y 460-540.
  const { g, a, b } = fresh();
  place(a, 776, 500, 0); place(b, 824, 500, Math.PI);
  strike(g, a);
  ok(b.health === 100, 'no hitting through a shut door');
}
{
  const g = new Game();
  const a = g.addPlayer('A', 3, 0)!;
  const c = g.addPlayer('C', 3, 0)!;
  a.protectedUntil = c.protectedUntil = 0;
  place(a, 1000, 300, 0); place(c, 1000 + close, 300, Math.PI);
  strike(g, a);
  ok(c.health === 100, 'teammates don\'t get hit');
}
{
  // Prediction: your browser shows the strike but never does damage.
  const { g, a, b } = fresh();
  place(a, 1000, 300, 0); place(b, 1000 + close, 300, Math.PI);
  const i = emptyInput(0); i.meleePressed = true;
  g.predict(a, i, 1 / 60, true);
  ok(b.health === 100 && a.knifeAt === g.time && a.meleeLeft > 0, 'a predicted strike is drawn but hurts nobody');
}
{
  // Bots right next to you hit you with their gun instead of shooting.
  const g = new Game();
  const h = g.addPlayer('H', 1, 0)!;
  h.protectedUntil = 0;
  const squad = new BotSquad(g, g.map);
  const bot = squad.spawn('guard', 'test', { x: 1000, y: 300, angle: 0 }, ['carbine', 'pistol']);
  place(h, 1000 + close - 4, 300, Math.PI);
  let struck = false;
  for (let n = 0; n < 120 && !struck; n++) {
    const inputs = squad.inputs(g, 1 / 60, [h]);
    struck = !!inputs.get(bot.id)?.meleePressed;
    inputs.set(h.id, emptyInput(Math.PI));
    g.step(inputs, 1 / 60);
    place(h, 1000 + close - 4, 300, Math.PI);
  }
  ok(struck && h.health < 100, `a bot up close uses melee (your health ${Math.round(h.health)})`);
}

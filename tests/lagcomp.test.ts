/** Checks hit prediction and lag compensation: your screen shows a hit right away, and the server
 *  checks your shot against where the enemy was on your screen, not where they are now. Run with: npm test */
import { Game, LAG_COMP, snapshotFor, type Player } from '../src/sim/game';
import { emptyInput, type InputState } from '../src/sim/types';
import { Predictor } from '../src/client/predict';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

const TICK = 1 / 60;

/** A and B face each other across open floor; B then runs sideways for `ticks` ticks. */
function setup(): { g: Game; a: Player; b: Player; seenAt: number; aimAt: number } {
  const g = new Game();
  const a = g.addPlayer('A', 2, 0)!;
  const b = g.addPlayer('B', 2, 1)!;
  // Find a spot with a clear line both ways and room to run.
  let found = false;
  for (let y = 60; y < g.map.height - 60 && !found; y += 20) {
    for (let x = 60; x < g.map.width - 260 && !found; x += 20) {
      if (g.clearLine(x, y, x + 200, y, false) && g.clearLine(x + 200, y, x + 200, y + 80, false) && g.clearLine(x, y, x + 200, y + 80, false)) {
        a.x = x; a.y = y; b.x = x + 200; b.y = y; found = true;
      }
    }
  }
  if (!found) throw new Error('no open floor in the test map');
  a.vx = a.vy = b.vx = b.vy = 0;
  for (let i = 0; i < 30; i++) g.step(new Map(), TICK); // everyone settles
  a.x = b.x - 200; a.y = b.y;
  a.instability = 0; a.recoil = 0;
  g.step(new Map(), TICK);
  const seenAt = g.time, aimAt = Math.atan2(b.y - a.y, b.x - a.x);
  // B runs south for about 0.2 s: well clear of where A is aiming.
  const run: InputState = { ...emptyInput(0), moveY: 1 };
  for (let i = 0; i < 13; i++) g.step(new Map([[b.id, run]]), TICK);
  return { g, a, b, seenAt, aimAt };
}

function shoot(g: Game, a: Player, aim: number, viewTime?: number): void {
  const i: InputState = { ...emptyInput(aim), fireHeld: true, firePressed: true, steady: true };
  if (viewTime !== undefined) i.viewTime = viewTime;
  a.instability = 0; a.recoil = 0; a.aim = aim; a.cooldown = 0;
  g.step(new Map([[a.id, i]]), TICK);
}

{
  const { g, a, b, aimAt } = setup();
  const hp = b.health;
  shoot(g, a, aimAt);
  ok(b.health === hp, `no lag compensation: shooting where B was misses (B ran clear)`);
}
{
  const { g, a, b, seenAt, aimAt } = setup();
  const hp = b.health;
  shoot(g, a, aimAt, seenAt);
  ok(b.health < hp, `lag compensation: shooting where B was on your screen hits (${hp} -> ${b.health})`);
  ok(!!g.tracers.find((t) => t.shooter === a.id && t.hitPlayer), 'the server\'s tracer says it hit (blood)');
}
{
  const { g, a, b, seenAt, aimAt } = setup();
  const hp = b.health;
  // A screen "from the future" or nonsense is ignored.
  shoot(g, a, aimAt, Number.NaN);
  ok(b.health === hp, 'a bad view time is ignored (no rewind)');
  void seenAt;
}
{
  const { g, a, b, seenAt, aimAt } = setup();
  // Someone claiming a very old screen only gets rewound LAG_COMP.maxRewind.
  for (let i = 0; i < Math.ceil(LAG_COMP.maxRewind / TICK) + 6; i++) g.step(new Map([[b.id, { ...emptyInput(0), moveY: 1 }]]), TICK);
  const hp = b.health;
  shoot(g, a, aimAt, seenAt);
  ok(b.health === hp, `can't rewind more than ${LAG_COMP.maxRewind * 1000} ms`);
}
{
  // Your browser's guess: a predicted shot that hits says so right away (blood splash + hit marker).
  const { g, a, b, aimAt } = setup();
  const client = new Game();
  client.setMap(g.map);
  const me = structuredClone(a), enemy = structuredClone(b);
  enemy.x = a.x + 200; enemy.y = a.y; // where the enemy is drawn on your screen
  client.players.push(enemy);
  me.instability = 0; me.recoil = 0; me.cooldown = 0;
  client.predict(me, { ...emptyInput(aimAt), fireHeld: true, firePressed: true, steady: true }, TICK, true);
  const guess = client.predictedShots[0];
  ok(!!guess && guess.local === true && guess.hitPlayer, 'your predicted shot shows the hit before the server answers');
  ok(enemy.health === b.health, '...but deals no damage until the server says so');
}
{
  // Damage prediction: enough predicted hits take the enemy down on your screen at once.
  const { g, a, b, aimAt } = setup();
  const client = new Game();
  client.setMap(g.map);
  const predictor = new Predictor();
  const me = structuredClone(a), enemy = structuredClone(b);
  enemy.x = a.x + 200; enemy.y = a.y;
  client.players.push(enemy);
  predictor.reconcile(client, { ...snapshotFor(g, a.id), players: [me], ack: 0 } as never, a.id, TICK);
  const start = enemy.health;
  let shown: Player | undefined;
  for (let i = 0; i < 40 && !(shown && !shown.alive); i++) {
    const pm = predictor.me!;
    pm.x = a.x; pm.y = a.y; pm.instability = 0; pm.recoil = 0; pm.cooldown = 0; pm.ammo[pm.weaponIndex] = 30;
    predictor.step(client, { ...emptyInput(aimAt), fireHeld: true, firePressed: true, steady: true }, TICK);
    client.time += TICK;
    shown = { ...enemy }; // a fresh copy of the server's (unchanged) enemy each frame
    predictor.mergeTracers([], a.id, client.time);
    predictor.applyHits([shown], pm, client.time);
    if (i === 0) ok(shown.health < start, `your first hit takes health off right away (${start} -> ${shown.health})`);
  }
  ok(!!shown && !shown.alive, 'enough hits and they go down on your screen before the server answers');
  ok(enemy.alive && enemy.health === start, '...while the real enemy is untouched until the server says so');
  ok(predictor.shots.some((t) => t.kill), 'the finishing shot is marked as a kill (red hit marker)');
  // The server never confirms: after a moment they're back up.
  client.time += 1;
  const later = { ...enemy };
  predictor.mergeTracers([], a.id, client.time);
  predictor.applyHits([later], a, client.time);
  ok(later.alive, 'if the server never confirms the kill, they get back up');
  const again = { ...enemy };
  predictor.applyHits([again], a, client.time + TICK);
  ok(again.alive && again.health === start, '...and stay up, at the health the server says');
}

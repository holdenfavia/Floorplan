/** Checks the sound events the match sends, run with: npm test */
import { Game, snapshotFor } from '../src/sim/game';
import { emptyInput } from '../src/sim/types';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function place(p: any, x: number, y: number) { p.x = x; p.y = y; p.vx = p.vy = 0; }
function run(g: Game, inputs: Map<number, any>, secs: number) { for (let i = 0; i < Math.round(secs * 60); i++) g.step(inputs, 1 / 60); }

const g = new Game();
const a = g.addPlayer('A', 2, 0)!;
const b = g.addPlayer('B', 2, 1)!;
place(a, 200, 500); place(b, 260, 300); // outside the house, west side, close together

// Walking makes footsteps; standing still makes none.
const walk = emptyInput(0); walk.moveY = 1;
run(g, new Map([[a.id, walk]]), 1);
const steps = g.sounds.filter((e) => e.k === 'step' && e.src === a.id);
ok(steps.length >= 2 && steps.length <= 4, `walking for a second makes a few footsteps (${steps.length})`);
ok(steps.every((e) => (e.q ?? 0) > 0.8), 'full-speed steps are loud');
run(g, new Map(), 1.5);
ok(!g.sounds.some((e) => e.k === 'step'), 'standing still: no footsteps');

// Steadying (slow walk) is quieter.
const sneak = emptyInput(0); sneak.moveY = -1; sneak.steady = true;
run(g, new Map([[a.id, sneak]]), 1.5);
const quiet = g.sounds.filter((e) => e.k === 'step' && e.src === a.id);
ok(quiet.length >= 1 && quiet.every((e) => (e.q ?? 1) < 0.5), `steady-aim walking makes quiet steps (${quiet.map((e) => e.q).join(', ')})`);

// Shooting: one shot event per trigger pull, with the gun.
const fire = emptyInput(0); fire.firePressed = true; fire.fireHeld = true;
g.step(new Map([[a.id, fire]]), 1 / 60);
const shots = g.sounds.filter((e) => e.k === 'shot' && e.src === a.id);
ok(shots.length === 1 && shots[0].w === a.loadout[0], 'a trigger pull makes one shot sound, tagged with the gun');

// Hearing: B close by hears A's steps; far away B hears the gunshot but not the steps.
run(g, new Map([[a.id, walk]]), 0.4);
let snap = snapshotFor(g, b.id);
ok(snap.sounds.some((e) => e.k === 'step' && e.src === a.id), 'a nearby enemy hears your footsteps');
place(b, 1490, 500);
g.step(new Map([[a.id, fire]]), 1 / 60);
run(g, new Map([[a.id, walk]]), 0.4);
const fireAgain = emptyInput(0); fireAgain.firePressed = true;
run(g, new Map(), 0.3);
g.step(new Map([[a.id, fireAgain]]), 1 / 60);
run(g, new Map([[a.id, walk]]), 0.3);
snap = snapshotFor(g, b.id);
ok(!snap.sounds.some((e) => e.k === 'step' && e.src === a.id), 'an enemy across the map does not get your footsteps');
ok(snap.sounds.some((e) => e.k === 'shot' && e.src === a.id), 'but everyone hears gunfire');
ok(snapshotFor(g, a.id).sounds.some((e) => e.k === 'step' && e.src === a.id), 'you always get your own sounds');
const ids = g.sounds.map((e) => e.id);
ok(ids.every((id, i) => i === 0 || id > ids[i - 1]), 'sound ids count up');

// Prediction: the live pass records sounds to play right away; replays don't repeat them.
const p = structuredClone(a);
g.predict(p, fire, 1 / 60, false);
ok(g.predictedSounds.length === 0, 'replaying inputs makes no sounds');
p.cooldown = 0;
g.predict(p, fire, 1 / 60, true);
ok(g.predictedSounds.some((e) => e.k === 'shot'), 'a live predicted shot makes a sound in your browser');

// Doors creak and click.
const g2 = new Game();
const c = g2.addPlayer('C', 2, 0)!;
place(c, 760, 500);
const e = emptyInput(0); e.interactHeld = true; e.interactPressed = true;
g2.step(new Map([[c.id, e]]), 1 / 60);
ok(g2.sounds.some((s) => s.k === 'dooropen'), 'grabbing a shut door makes an opening sound');

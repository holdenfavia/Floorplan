/** Killcam after an enemy takes you down, run with: npm test */
import { Game } from '../src/sim/game';
import { KILLCAM, KillcamRecorder, killcamFrame, newKillcamState, updateKillcam } from '../src/sim/killcam';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

const g = new Game();
const a1 = g.addPlayer('A1', 2, 0)!, a2 = g.addPlayer('A2', 2, 0)!;
const b1 = g.addPlayer('B1', 2, 1)!, b2 = g.addPlayer('B2', 2, 1)!;
const rec = new KillcamRecorder();
const s = newKillcamState();
const TICK = 1 / 60;
const step = (n: number) => { for (let i = 0; i < n; i++) { g.step(new Map(), TICK); if (i % 2) rec.record(g); } };

step(240); // 4 seconds of history
ok(!updateKillcam(g, a1, s, rec, false), 'alive: no killcam');
const b1Then = { x: b1.x, y: b1.y };
(g as any).damage(a1, 999, b1, 'carbine');
ok(!a1.alive && a1.killedBy === b1.id && a1.killedWith === 'carbine', 'death remembers who did it and with what');
ok(updateKillcam(g, a1, s, rec, false) && s.killer === b1.id, 'killed by an enemy: killcam starts');
ok(killcamFrame(g, a1, s, rec) === undefined, 'first a short pause on your own body');
step(Math.ceil(KILLCAM.delay / TICK) + 2);
updateKillcam(g, a1, s, rec, false);
const f = killcamFrame(g, a1, s, rec)!;
ok(!!f && f.killer === b1.id && f.weapon === 'carbine', 'then the replay plays');
ok(f.time < a1.diedAt - KILLCAM.before + 0.2, 'it starts a few seconds before the kill');
ok(f.players.length === 2 && f.players.some((p) => p.id === a1.id && p.alive) && f.players.some((p) => p.id === b1.id), 'only you (still alive then) and the killer are in it');
ok(!f.players.some((p) => p.id === b2.id || p.id === a2.id), "nobody else's position leaks");
const k = f.players.find((p) => p.id === b1.id)!;
ok(Math.hypot(k.x - b1Then.x, k.y - b1Then.y) < 1, 'the killer is where they were then');
// Plays to the end, then stops.
for (let i = 0; i < (KILLCAM.before + KILLCAM.after) / TICK + 10 && s.killer >= 0; i++) { g.step(new Map(), TICK); rec.record(g); updateKillcam(g, a1, s, rec, false); }
ok(s.killer === -1, 'ends after the replay');
ok(!updateKillcam(g, a1, s, rec, false), 'and does not start again for the same death');

// Skipping with a click.
const s2 = newKillcamState();
(g as any).damage(a2, 999, b2, 'pistol');
updateKillcam(g, a2, s2, rec, false);
ok(s2.killer === b2.id, 'second death: new killcam');
ok(updateKillcam(g, a2, s2, rec, true) && s2.killer === -1, 'click skips it (and that click is used up)');

// No killer, no killcam.
const g2 = new Game();
const c1 = g2.addPlayer('C1', 2, 0)!;
const s3 = newKillcamState();
(g2 as any).damage(c1, 999, c1, 'frag');
ok(!updateKillcam(g2, c1, s3, new KillcamRecorder(), false), 'your own grenade: no killcam');

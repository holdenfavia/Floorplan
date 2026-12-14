/** Spectating after you die, run with: npm test */
import { Game, snapshotFor } from '../src/sim/game';
import { DEATH_LINGER, GHOST, GHOST_SEES_ALL, newSpectateState, updateSpectate } from '../src/sim/spectate';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function place(p: any, x: number, y: number, aim: number) { p.x = x; p.y = y; p.aim = aim; p.vx = p.vy = 0; }
function kill(p: any) { p.alive = false; p.respawnAt = -1; }

const g = new Game();
const a1 = g.addPlayer('A1', 2, 0)!, a2 = g.addPlayer('A2', 2, 0)!, a3 = g.addPlayer('A3', 3, 0)!;
const b1 = g.addPlayer('B1', 3, 1)!, b2 = g.addPlayer('B2', 3, 1)!;
ok(a1.team === 0 && a2.team === 0 && a3.team === 0 && b1.team === 1 && b2.team === 1, 'teams set up');
place(a2, 150, 150, 0); place(b1, 350, 150, Math.PI); place(b2, 3000, 3000, 0);
const s = newSpectateState();

updateSpectate(g, a1, s, 0);
ok(s.watching === -1, 'alive: not spectating');
kill(a1);
updateSpectate(g, a1, s, 0);
ok(s.watching === -1, 'just died: still looking at your own body');
g.time += DEATH_LINGER + 0.1;
updateSpectate(g, a1, s, 0);
ok(s.watching === a2.id, 'after a moment: watching the first living teammate');
updateSpectate(g, a1, s, 1);
ok(s.watching === a3.id, 'click: next teammate');
updateSpectate(g, a1, s, 1);
ok(s.watching === GHOST, 'click again: ghost');
updateSpectate(g, a1, s, 1);
ok(s.watching === a2.id, 'click again: wraps around');
updateSpectate(g, a1, s, -1);
ok(s.watching === GHOST, 'right click: back to the ghost');
updateSpectate(g, a1, s, -1);
ok(s.watching === a3.id, 'right click: previous teammate');
kill(a3);
updateSpectate(g, a1, s, 0);
ok(s.watching === a2.id, 'watched teammate dies: switch to one still alive');

// Fog: you see what your teammate sees, not the whole map.
ok(g.canSee(a2, b1) && !g.canSee(a2, b2), 'test setup: A2 sees B1, not B2');
const snap = snapshotFor(g, a1.id, s.watching);
ok(snap.watching === a2.id, 'snapshot says who you are watching');
ok(snap.players.some((p) => p.id === b1.id), 'enemy your teammate sees is sent');
ok(!snap.players.some((p) => p.id === b2.id), 'enemy your teammate cannot see is left out');
ok(snap.players.some((p) => p.id === a1.id), 'your own body is still sent');
ok(snapshotFor(g, a1.id, b1.id).watching === -1, 'asking to watch an enemy is ignored');


// Ghost while a teammate is alive: everything if GHOST_SEES_ALL, else only what your living team sees.
const gs = snapshotFor(g, a1.id, GHOST);
ok(gs.watching === GHOST, 'snapshot says you are a ghost');
ok(gs.players.some((p) => p.id === b1.id) && gs.players.some((p) => p.id === b2.id) === GHOST_SEES_ALL, 'ghost sees the right enemies');
// Just died, not watching anyone yet: still no peeking at the whole map.
ok(!snapshotFor(g, a1.id, -1).players.some((p) => p.id === b2.id), 'just died: B2 still hidden');

kill(a2);
updateSpectate(g, a1, s, 0);
ok(s.watching === GHOST, 'whole team down: become a ghost');
ok(snapshotFor(g, a1.id, GHOST).players.some((p) => p.id === b2.id), 'whole team down: ghost sees everyone');

// Respawn modes: you're back in a few seconds, so the camera stays on you.
const g2 = new Game();
const c1 = g2.addPlayer('C1', 2, 0)!; g2.addPlayer('C2', 2, 0);
const s2 = newSpectateState();
c1.alive = false; c1.respawnAt = g2.time + 3; g2.time += 2;
updateSpectate(g2, c1, s2, 1);
ok(s2.watching === -1, 'waiting to respawn: no spectating');

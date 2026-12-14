/** Quick checks for the game modes, run with: npm test */
import { KILLCAM_LENGTH } from '../src/sim/killcam';
import { Game, type Player } from '../src/sim/game';
import { generateHouse } from '../src/sim/housegen';
import { GUN_GAME_ORDER, MONEY, type ModeId } from '../src/sim/modes';
import { snapshotFor } from '../src/sim/game';
import { LastStand } from '../src/sim/laststand';
import { emptyInput } from '../src/sim/types';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function run(g: Game, secs: number, inputs = new Map()) { for (let i = 0; i < secs * 60; i++) g.step(inputs, 1 / 60); }
function setup(mode: ModeId, seed = 12345) {
  const g = new Game(generateHouse(seed), mode);
  const a = g.addPlayer('A', 2, 0, ['carbine', 'pistol'], ['frag', 'sensor', 'alarm'], ['doorcam', 'decoy', 'alarm', 'sensor'])!;
  const b = g.addPlayer('B', 2, 1, ['marksman', 'revolver'], ['flash', 'decoy', 'alarm'], ['breach', 'doorcam', 'barricade', 'alarm'])!;
  return { g, a, b };
}
/** Puts a right next to b, aiming at them, and pulls the trigger once. */
function shoot(g: Game, a: Player, b: Player) {
  a.x = b.x - 60; a.y = b.y; a.aim = 0; a.vx = a.vy = 0; a.instability = 0; a.cooldown = 0; a.equipLeft = 0;
  const i = emptyInput(0); i.firePressed = i.fireHeld = true; i.aimDistance = 60;
  g.step(new Map([[a.id, i]]), 1 / 60);
}
const kill = (g: Game, a: Player, b: Player) => { for (let n = 0; n < 6 && b.alive; n++) { shoot(g, a, b); run(g, 1.2); } };

// Gun Game
{
  const { g, a, b } = setup('gungame');
  ok(a.loadout.length === 1 && a.loadout[0] === GUN_GAME_ORDER[0], 'gun game starts on the first gun');
  ok(a.gearLeft.every((n) => n === 0), 'no grenades in gun game');
  kill(g, a, b);
  ok(!b.alive && a.level === 1 && a.loadout[0] === GUN_GAME_ORDER[1], 'a kill moves you to the next gun');
  run(g, 3.2);
  ok(b.alive && b.level === 0, 'victim respawns after 3s on the same gun');
  a.level = GUN_GAME_ORDER.length - 1; a.loadout = [GUN_GAME_ORDER[a.level]]; a.ammo = [12];
  b.protectedUntil = 0;
  kill(g, a, b);
  ok(g.objective.matchOver && g.banner.includes('wins Gun Game'), 'a kill with the last gun wins the match');
  run(g, 7.5);
  ok(!g.objective.matchOver && a.level === 0, 'a new match starts afterwards');
}
// Gun Game is free-for-all
{
  const g = new Game(generateHouse(777), 'gungame');
  const ps = ['A', 'B', 'C', 'D', 'E', 'F'].map((n) => g.addPlayer(n, 2, 0, ['carbine', 'pistol'])!);
  ok(ps.every((p) => p) && new Set(ps.map((p) => p.team)).size === ps.length, 'gun game: six players, everyone on a team of their own (no 2-per-team cap)');
  const [a, b, c] = ps;
  for (const p of ps) p.protectedUntil = 0;
  kill(g, a, b);
  ok(!b.alive && a.level === 1 && a.kills === 1, 'gun game: shooting someone who would have been a teammate counts as a kill');
  const snap = snapshotFor(g, b.id);
  ok(snap.watching === -1, 'gun game: dead players have nobody to spectate (they just wait to respawn)');
  c.x = a.x; c.y = a.y + 2000; // far away and out of sight
  ok(!snapshotFor(g, b.id).players.some((p) => p.id === c.id && !g.canSee(b, c)), 'gun game: while dead you do not see through anyone else\'s eyes');
  run(g, 3.2);
  const others = ps.filter((p) => p !== b && p.alive);
  const nearest = Math.min(...others.map((o) => Math.hypot(o.x - b.x, o.y - b.y)));
  ok(b.alive && nearest > 120, `gun game: respawn lands away from everyone (nearest ${Math.round(nearest)})`);
}
// Team modes still cap at 2 a side unless allowed more, and big teams don't stack on one spot
{
  const g = new Game(generateHouse(778), 'elimination');
  ok(!!g.addPlayer('A', 2, 0) && !!g.addPlayer('B', 2, 0) && !g.addPlayer('C', 2, 0), '2 vs 2: a third player on one team is refused');
  const big = new Game(generateHouse(779), 'elimination');
  const team = [0, 1, 2, 3, 4, 5, 6].map((i) => big.addPlayer(`P${i}`, 16, 0)!);
  big.addPlayer('X', 16, 1);
  big.startRound();
  const spots = new Set(team.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`));
  ok(spots.size === team.length, 'unlimited: seven teammates all start in different spots');
}
// One in the Chamber
{
  const { g, a, b } = setup('chamber');
  ok(a.loadout[0] === 'pistol' && a.ammo[0] === 1, 'one bullet in a pistol');
  shoot(g, a, b);
  ok(!b.alive && b.lives === 2, 'one bullet kills, victim loses a life');
  ok(a.ammo[0] === 1, 'kill refunds the bullet');
  const r = emptyInput(0); r.reloadPressed = true; a.ammo[0] = 0;
  g.step(new Map([[a.id, r]]), 1 / 60);
  ok(a.reloadLeft === 0, 'no reloading');
  run(g, 3.2);
  b.protectedUntil = 0;
  // Knife: right next to them with an empty gun.
  a.x = b.x - 30; a.y = b.y; a.aim = 0;
  const k = emptyInput(0); k.firePressed = k.fireHeld = true;
  a.cooldown = 0;
  g.step(new Map([[a.id, k]]), 1 / 60);
  ok(!b.alive && b.lives === 1, 'knife kills up close when out of bullets');
  for (let i = 0; i < 2; i++) { run(g, 3.2); b.protectedUntil = 0; a.ammo[0] = 1; shoot(g, a, b); }
  ok(g.scores[0] === 1, `team wins the round when the other team is out of lives (${g.scores})`);
}
// Search and Destroy money
{
  const { g, a, b } = setup('snd');
  ok(a.loadout.length === 1 && a.loadout[0] === 'pistol', `start money ${MONEY.start} can't buy a carbine: pistol only (${a.loadout})`);
  ok(a.money === MONEY.start - 800, `paid for a frag, a sensor and an alarm, not twice (${a.money})`);
  kill(g, a, b);
  ok(g.scores[0] === 1, 'elimination wins the round');
  ok(a.money === 200 + MONEY.win + MONEY.kill, `winner paid (${a.money})`);
  ok(b.money === 100 + MONEY.loss, `loser paid (revolver, flash, decoy bought; can't afford the alarm) (${b.money})`);
  ok(b.gearLeft[2] === 0, 'unaffordable second gadget left out');
  run(g, KILLCAM_LENGTH + 0.5); // the next round waits for the killcam
  ok(a.loadout[0] === 'carbine', `winner can afford the carbine next round (${a.loadout})`);
}
// Bomb Defuse
{
  const { g, a, b } = setup('bomb');
  const o = g.objective;
  ok(o.sites.length === 2 && o.attackers === 0, 'two bomb sites, Blue attacks round 1');
  ok(b.gear[1] === 'barricade' && b.gear[2] === 'alarm' && a.gear[1] === 'doorcam' && a.gear[2] === 'decoy', 'attacker and defender get their own two gadgets');
  ok(a.gearLeft[1] === 4 && a.gearLeft[2] === 2, `double gadget counts (${a.gearLeft})`);
  const s = o.sites[0];
  a.x = s.x + s.w / 2; a.y = s.y + s.h / 2;
  const e = emptyInput(0); e.interactPressed = e.interactHeld = true;
  g.step(new Map([[a.id, e]]), 1 / 60);
  ok(a.action === 'plant', 'E in a site starts planting');
  const hold = emptyInput(0); hold.interactHeld = true;
  for (let i = 0; i < 3.2 * 60; i++) g.step(new Map([[a.id, hold]]), 1 / 60);
  ok(!!o.bomb || !!g.objective.bomb, 'bomb planted after 3s');
  const bomb = g.objective.bomb!;
  b.x = bomb.x + 20; b.y = bomb.y;
  g.step(new Map([[b.id, e]]), 1 / 60);
  ok(b.action === 'defuse', 'defender starts defusing');
  for (let i = 0; i < 5.2 * 60; i++) g.step(new Map([[b.id, hold]]), 1 / 60);
  ok(g.scores[1] === 1 && g.banner.includes('defused'), `defuse wins for defenders (${g.scores}, ${g.banner})`);
  run(g, 3.2);
  ok(g.objective.attackers === 1, 'sides swap next round');
}
// Bomb goes off
{
  const { g, a } = setup('bomb');
  const s = g.objective.sites[1];
  a.x = s.x + s.w / 2; a.y = s.y + s.h / 2;
  const e = emptyInput(0); e.interactPressed = e.interactHeld = true;
  g.step(new Map([[a.id, e]]), 1 / 60);
  const hold = emptyInput(0); hold.interactHeld = true;
  for (let i = 0; i < 3.2 * 60; i++) g.step(new Map([[a.id, hold]]), 1 / 60);
  run(g, 41);
  ok(g.scores[0] === 1, `bomb explodes, attackers win (${g.banner})`);
}
// Hostage Rescue
{
  const { g, a } = setup('hostage');
  const h = g.objective.hostage!;
  ok(!!h && !!g.objective.extract, 'hostage and extraction zone set up');
  a.x = h.x + 20; a.y = h.y;
  const e = emptyInput(0); e.interactPressed = true;
  g.step(new Map([[a.id, e]]), 1 / 60);
  ok(h.escort === a.id && a.escorting, 'attacker picks up the hostage');
  // Walk the attacker along a path; the hostage follows.
  const ex = g.objective.extract!;
  // Teleport them both near the way out; the hostage walks the last bit after the escort.
  h.x = ex.x + 230; h.y = ex.y; a.x = ex.x + 200; a.y = ex.y; (g as any).hostageTrail = [];
  run(g, 0.2);
  a.x = ex.x + 100; run(g, 0.2); a.x = ex.x; run(g, 0.2);
  for (let i = 0; i < 300 && g.scores[0] === 0; i++) g.step(new Map(), 1 / 60);
  ok(g.scores[0] === 1 && g.banner.includes('rescued'), `walking the hostage out wins (${g.banner})`);
}
// Barricade
{
  const { g, b } = setup('elimination');
  const d = g.doors[0];
  b.gear = ['flash', 'barricade', 'alarm']; b.gearLeft = [1, 2, 2];
  b.x = d.x + d.w / 2 + (d.h >= d.w ? 40 : 0); b.y = d.y + d.h / 2 + (d.h >= d.w ? 0 : 40);
  d.open = true;
  const f = emptyInput(0); f.gadgetPressed = true;
  g.step(new Map([[b.id, f]]), 1 / 60);
  ok(d.locked && !d.open, 'barricade closes and locks the door');
  const e = emptyInput(0); e.interactPressed = true;
  run(g, 1.1);
  g.step(new Map([[b.id, e]]), 1 / 60);
  ok(!d.open, 'a barricaded door will not open');
}
// Search and Destroy: starting a match doesn't charge twice
{
  const g = new Game(generateHouse(7), 'snd');
  const a = g.addPlayer('A', 2, 0, ['carbine', 'pistol'], ['frag', 'sensor'])!;
  g.addPlayer('B', 2, 1)!;
  g.resetMatch();
  ok(a.money === MONEY.start - 600, `new match charges once (${a.money})`);
}
// Last Stand
{
  const g = new Game(generateHouse(4242), 'laststand');
  const a = g.addPlayer('A', 4, 0)!;
  const c = g.addPlayer('C', 4, 0)!;
  g.resetMatch();
  const ls = new LastStand(g);
  ok(g.map.indoor.some((r) => a.x > r.x && a.x < r.x + r.w && a.y > r.y && a.y < r.y + r.h), 'players start inside the house');
  run(g, 9);
  ok(ls.wave === 1 && g.players.some((p) => p.bot), `wave 1 starts with bots (${g.players.filter((p) => p.bot).length})`);
  run(g, 6);
  const bots = g.players.filter((p) => p.bot);
  ok(bots.length === 3 && bots.every((b) => Math.hypot(b.x - a.x, b.y - a.y) > 200), 'all 3 wave-1 bots came in, away from the players');
  // Bots head for the players.
  const total = () => g.players.filter((p) => p.bot).reduce((sum, b) => sum + Math.hypot(b.x - a.x, b.y - a.y), 0);
  const before = total();
  a.health = c.health = 1e9; // keep the players up for this check
  run(g, 8);
  const after = total();
  ok(after < before, `bots close in (${before.toFixed(0)} -> ${after.toFixed(0)})`);
  c.alive = false; c.health = 0;
  for (const b of g.players.filter((p) => p.bot)) { b.alive = false; b.health = 0; }
  run(g, 0.1);
  ok(g.objective.roundEndsAt > 0 && g.banner.includes('cleared'), 'wave cleared, break starts');
  ok(c.alive, 'downed teammate is back up after the wave');
  run(g, 13);
  ok(ls.wave === 2, 'wave 2 starts after the break');
  a.health = c.health = 100;
  a.alive = false; c.alive = false;
  run(g, 0.1);
  ok(g.objective.matchOver && g.banner.includes('Overrun'), 'everyone down: overrun');
  run(g, 8.2);
  ok(ls.wave === 1 && a.alive && c.alive && !g.objective.matchOver, 'starts again from wave 1');
}

// Bodies fall away from the shooter
{
  const { g, a, b } = setup('elimination');
  run(g, 0.1);
  kill(g, a, b); // a stands to the west of b and shoots east
  ok(!b.alive && Math.abs(b.fallAngle) < 0.01 && b.diedAt > 0, 'shot from the west, the body falls east');
}

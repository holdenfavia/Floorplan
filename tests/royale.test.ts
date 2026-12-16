/** Battle royale: the town map, squads, the police cordon, placements and the winner. Run with: npm test */
import { Game, snapshotFor } from '../src/sim/game';
import { generateTown, TOWN_KINDS } from '../src/sim/towngen';
import { BORDER } from '../src/sim/genkit';
import { FFA_TEAM_BASE, ROYALE } from '../src/sim/modes';
import { outsideZone } from '../src/sim/royale';
import { TeamBots } from '../src/sim/teambots';
import { NavGrid } from '../src/sim/bots';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function run(g: Game, secs: number) { for (let i = 0; i < secs * 60; i++) g.step(new Map(), 1 / 60); }

// The town: the same seed makes the same town; a grid of different buildings with streets between.
{
  const a = generateTown(42), b = generateTown(42);
  ok(JSON.stringify(a) === JSON.stringify(b), 'the same seed makes the same town');
  ok(a.width > 5000 && a.height > 3500, `the town is big (${a.width} x ${a.height})`);
  const envs = new Set(a.rooms!.map((r) => r.env));
  ok(envs.size === TOWN_KINDS.length, `every lot is a different kind of building (${envs.size})`);
  ok(a.spawns.length >= ROYALE.players, `there are enough places to start (${a.spawns.length})`);
  const edge = a.blocks.filter((q) => q.kind === 'wall' && q.w === a.width && q.h === BORDER);
  ok(edge.length === 2, 'only the town has a wall round its edge (the buildings\' old map walls are gone)');
  ok((a.ground ?? []).some((g) => g.kind === 'asphalt'), 'streets run between the lots');
  // Everyone can walk to everyone else from where they start.
  const nav = new NavGrid(a);
  const from = a.spawns[0];
  const lost = a.spawns.filter((s) => s !== from && nav.path(from, s).length === 0);
  ok(lost.length === 0, `every start can reach every other start (${lost.length} cut off)`);
}

// Duos: people pair up with people first, bots fill the rest, 8 squads of 2.
{
  const g = new Game(generateTown(7), 'royale');
  const a = g.addPlayer('A', 16, 0)!, b = g.addPlayer('B', 16, 1)!, c = g.addPlayer('C', 16, 0)!;
  new TeamBots(g, ROYALE.players - 3, 'normal');
  g.resetMatch();
  const squads = new Map<number, number>();
  for (const p of g.players) squads.set(p.team, (squads.get(p.team) ?? 0) + 1);
  ok(g.players.length === 16, '16 players');
  ok(squads.size === 8 && [...squads.values()].every((n) => n === 2), '8 squads of two');
  ok(a.team === b.team && c.team !== a.team, 'the first two people are a squad, the third gets a bot');
  ok([...squads.keys()].every((t) => t >= FFA_TEAM_BASE), 'squads are free-for-all teams (not Blue or Orange)');
  const mate = g.players.find((p) => p.team === a.team && p !== a)!;
  ok(Math.hypot(mate.x - a.x, mate.y - a.y) < 200, 'squadmates start side by side');
  const starts = [...squads.keys()].map((t) => g.players.find((p) => p.team === t)!);
  let closest = Infinity;
  for (const p of starts) for (const q of starts) if (p !== q) closest = Math.min(closest, Math.hypot(p.x - q.x, p.y - q.y));
  ok(closest > 700, `squads start far apart (closest ${Math.round(closest)})`);
  const snap = snapshotFor(g, a.id);
  ok(!!snap.objective.zone && snap.objective.zone.squads === 8, 'browsers get the cordon and the squads left');
}

// Solo: everyone on their own.
{
  const g = new Game(generateTown(8), 'royalesolo');
  g.addPlayer('A', 16, 0); g.addPlayer('B', 16, 0);
  new TeamBots(g, 14, 'normal');
  g.resetMatch();
  ok(new Set(g.players.map((p) => p.team)).size === 16, 'solo: 16 players, 16 squads');
}

// The cordon closes in phases and hurts anyone outside it.
{
  const g = new Game(generateTown(9), 'royalesolo');
  const a = g.addPlayer('A', 16, 0)!, b = g.addPlayer('B', 16, 0)!;
  g.resetMatch();
  const z = g.objective.zone!;
  const first = z.r;
  ok(!outsideZone(z, 0, 0) && !outsideZone(z, g.map.width, g.map.height), 'the first circle covers the whole town');
  ok(z.nr < z.r && Math.hypot(z.nx - z.x, z.ny - z.y) + z.nr <= z.r + 1, 'the next circle fits inside the current one');
  run(g, ROYALE.phases[0].wait + ROYALE.phases[0].shrink + 1);
  ok(z.phase === 1 && z.r < first * 0.7, `after the first phase it has closed in (phase ${z.phase}, r ${Math.round(z.r)})`);
  // Put A well outside, B in the middle.
  a.x = z.x + z.r + 300 > g.map.width ? z.x - z.r - 300 : z.x + z.r + 300; a.y = z.y;
  a.x = Math.max(40, Math.min(g.map.width - 40, a.x));
  if (!outsideZone(z, a.x, a.y)) { a.y = z.y + z.r + 300 > g.map.height ? z.y - z.r - 300 : z.y + z.r + 300; a.x = z.x; }
  b.x = z.nx; b.y = z.ny;
  a.health = b.health = 100;
  const before = a.health;
  run(g, 3);
  ok(a.health < before, `outside the cordon you lose health (${before} -> ${a.health})`);
  ok(b.health === before, 'inside it you don\'t');
}

// Placements and the winner.
{
  const g = new Game(generateTown(10), 'royale');
  const ps = ['A', 'B', 'C', 'D', 'E', 'F'].map((n) => g.addPlayer(n, 16, 0)!);
  g.resetMatch();
  for (const p of g.players) p.protectedUntil = 0;
  const teams = [...new Set(ps.map((p) => p.team))];
  ok(teams.length === 3, '6 people make 3 squads');
  const squad = (t: number) => ps.filter((p) => p.team === t);
  const kill = (p: typeof ps[number]) => { p.health = 1; (g as unknown as { damage(p: unknown, n: number): void }).damage(p, 50); };
  kill(squad(teams[0])[0]);
  ok(g.objective.zone!.squads === 3, 'a squad with someone still up is still in');
  kill(squad(teams[0])[1]);
  const z = g.objective.zone!;
  ok(z.squads === 2 && z.places.join() === `${teams[0]},3`, 'the first squad out places 3rd');
  for (const p of squad(teams[1])) kill(p);
  ok(g.objective.matchOver, 'one squad left: the match is over');
  ok(z.places.join() === `${teams[0]},3,${teams[1]},2,${teams[2]},1`, 'second place, and the winners are 1st');
  ok(g.banner.includes('win the battle royale'), `the winners are named: "${g.banner}"`);
  // A new match starts on its own, in a new town.
  g.nextMap = () => generateTown(11);
  run(g, 8);
  ok(!g.objective.matchOver && g.players.every((p) => p.alive) && g.objective.zone!.places.length === 0, 'then a new match starts with everyone back');
  ok(g.map.seed === 11, 'in a new town');
}

// Joining halfway through: you watch until the next match.
{
  const g = new Game(generateTown(12), 'royalesolo');
  g.addPlayer('A', 16, 0); g.addPlayer('B', 16, 0);
  g.resetMatch();
  run(g, 5);
  const late = g.addPlayer('Late', 16, 0)!;
  ok(!late.alive, 'a player joining a battle royale already under way waits for the next one');
}

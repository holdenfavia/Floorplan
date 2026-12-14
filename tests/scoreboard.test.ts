/** Checks for player names and the Tab scoreboard, run with: npm test */
import { Game, snapshotFor, type Player } from '../src/sim/game';
import { generateHouse } from '../src/sim/housegen';
import { uniqueName } from '../src/sim/names';
import { emptyInput } from '../src/sim/types';
import { rankRoster, scoreColumns } from '../src/client/scoreboard';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function run(g: Game, secs: number) { for (let i = 0; i < secs * 60; i++) g.step(new Map(), 1 / 60); }
function shoot(g: Game, a: Player, b: Player) {
  a.x = b.x - 60; a.y = b.y; a.aim = 0; a.vx = a.vy = 0; a.instability = 0; a.cooldown = 0; a.equipLeft = 0;
  const i = emptyInput(0); i.firePressed = i.fireHeld = true; i.aimDistance = 60;
  g.step(new Map([[a.id, i]]), 1 / 60);
}
const kill = (g: Game, a: Player, b: Player) => { for (let n = 0; n < 6 && b.alive; n++) { shoot(g, a, b); run(g, 1.2); } };

// Names
ok(uniqueName([], 'Holden') === 'Holden', 'a free name is kept');
ok(uniqueName([{ name: 'Player' }], 'Player') === 'Player 2', 'a second "Player" becomes "Player 2"');
ok(uniqueName([{ name: 'player' }, { name: 'Player 2' }], 'Player') === 'Player 3', 'names compare without caring about capitals');
const long = uniqueName([{ name: 'ABCDEFGHIJKLMNOP' }], 'ABCDEFGHIJKLMNOP');
ok(long.length <= 16 && long.endsWith(' 2') && long !== 'ABCDEFGHIJKLMNOP', `long names stay 16 characters (${long})`);

// Kills, deaths and round wins
{
  const g = new Game(generateHouse(4242), 'elimination');
  const a = g.addPlayer('A', 2, 0, ['carbine', 'pistol'])!;
  const b = g.addPlayer('B', 2, 1, ['carbine', 'pistol'])!;
  const c = g.addPlayer('C', 2, 0, ['carbine', 'pistol'])!;
  for (const p of g.players) p.protectedUntil = 0;
  kill(g, a, b);
  ok(a.kills === 1 && b.deaths === 1 && c.kills === 0, 'kills and deaths are counted');
  ok(a.wins === 1 && c.wins === 1 && b.wins === 0, 'everyone on the winning team gets a round win');
  run(g, 6);
  ok(b.alive && a.wins === 1 && a.kills === 1 && b.deaths === 1, 'stats carry over into the next round');
  const roster = snapshotFor(g, b.id).roster;
  ok(roster.find((r) => r.id === a.id)?.wins === 1, 'round wins are sent to every player');
  g.resetMatch();
  ok(a.wins === 0 && a.kills === 0 && b.deaths === 0, 'a new match starts the scoreboard over');
  ok(scoreColumns(g).map((c) => c.title).join() === 'KILLS,DEATHS,ROUNDS', 'elimination shows kills, deaths, rounds');
}
{
  const g = new Game(generateHouse(4243), 'gungame');
  ok(scoreColumns(g).map((c) => c.title).join() === 'KILLS,DEATHS,GUN', 'gun game shows the gun instead of rounds');
  const base = { team: 0, alive: true, lives: 0, money: -1, wins: 0 };
  const ranked = rankRoster(g, [
    { ...base, id: 1, name: 'low', kills: 9, deaths: 0, level: 1 },
    { ...base, id: 2, name: 'high', kills: 2, deaths: 5, level: 4 },
  ]);
  ok(ranked[0].name === 'high', 'gun game ranks by gun level first');
  const e = new Game(generateHouse(4244), 'elimination');
  const r2 = rankRoster(e, [
    { ...base, id: 1, name: 'b', kills: 3, deaths: 4, level: 0 },
    { ...base, id: 2, name: 'a', kills: 3, deaths: 1, level: 0 },
    { ...base, id: 3, name: 'c', kills: 5, deaths: 9, level: 0 },
  ]);
  ok(r2.map((r) => r.name).join() === 'c,a,b', 'team modes rank by kills, then fewest deaths');
}

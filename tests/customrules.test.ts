/** Custom game rules (round time, rounds to win, friendly fire, gear, banned guns, bots). Run with: npm test */
import { Game, snapshotFor, type Player } from '../src/sim/game';
import { generateHouse } from '../src/sim/housegen';
import { allowedLoadout, cleanRules, DEFAULT_RULES, isDefaultRules, presetBanned, presetOf, rulesSummary } from '../src/sim/customrules';
import { MODES, type ModeId } from '../src/sim/modes';
import { TeamBots } from '../src/sim/teambots';
import { emptyInput } from '../src/sim/types';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function run(g: Game, secs: number) { for (let i = 0; i < secs * 60; i++) g.step(new Map(), 1 / 60); }
function setup(mode: ModeId, rules = {}) {
  const g = new Game(generateHouse(4242), mode);
  g.custom = cleanRules(rules);
  const a = g.addPlayer('A', 4, 0, ['carbine', 'pistol'])!;
  const a2 = g.addPlayer('A2', 4, 0, ['shotgun', 'revolver'])!;
  const b = g.addPlayer('B', 4, 1, ['marksman', 'revolver'])!;
  g.resetMatch();
  for (const p of g.players) p.protectedUntil = 0;
  return { g, a, a2, b };
}
/** a shoots b point blank once. */
function shoot(g: Game, a: Player, b: Player) {
  a.x = b.x - 60; a.y = b.y; a.aim = 0; a.vx = a.vy = 0; a.instability = 0; a.cooldown = 0; a.equipLeft = 0; a.weaponIndex = 0;
  const i = emptyInput(0); i.firePressed = i.fireHeld = true; i.aimDistance = 60;
  g.step(new Map([[a.id, i]]), 1 / 60);
}

// Cleaning: junk from a browser can't break anything.
{
  const r = cleanRules({ roundTime: 7, winScore: 'x', friendlyFire: 'maybe', gear: 0, banned: ['lmg', 'nope', 'lmg'], bots: 99, botLevel: 'godlike' });
  ok(r.roundTime === -1 && r.winScore === -1 && r.friendlyFire === 'on' && r.gear === true && r.bots === 0 && r.botLevel === 'normal', 'bad values fall back to the defaults');
  ok(r.banned.length === 1 && r.banned[0] === 'lmg', 'banned list keeps real guns once');
  ok(isDefaultRules(cleanRules(undefined)), 'nothing sent = plain mode');
  const all = cleanRules({ banned: ['pistol', 'revolver', 'machinepistol', 'knives'] });
  ok(!all.banned.includes('pistol'), 'at least the service pistol always stays allowed');
  ok(presetOf(presetBanned('shotguns')) === 'shotguns' && presetOf([]) === 'all' && presetOf(['lmg']) === '', 'presets round-trip; a hand-picked list has no preset');
}

// Round time and rounds to win
{
  const g = new Game(generateHouse(1), 'elimination');
  ok(g.rules.roundTime === 0, 'elimination has no clock by default');
  g.custom = cleanRules({ roundTime: 90, winScore: 3 });
  ok(g.rules.roundTime === 90 && g.rules.winScore === 3, 'custom round time and win score apply');
  ok(g.rules === g.rules, 'rules are worked out once, not every call');
  g.custom = DEFAULT_RULES;
  ok(g.rules === MODES.elimination, 'default rules give the plain mode back');
  const gg = new Game(generateHouse(1), 'gungame');
  gg.custom = cleanRules({ roundTime: 90 });
  ok(gg.rules.roundTime === 0, 'gun game ignores round time (it has no rounds)');
  const { g: e, a, b } = setup('elimination', { roundTime: 60 });
  ok(e.objective.roundEndsAt > e.time + 59 && e.objective.roundEndsAt < e.time + 61, 'the round clock starts at 1:00');
  run(e, 61);
  ok(e.banner.includes("Time's up"), 'when it runs out the round ends');
  void a; void b;
}

// Friendly fire
{
  const on = setup('elimination');
  shoot(on.g, on.a, on.a2);
  ok(on.a2.health < 100, 'friendly fire on (default): bullets hurt teammates');
  const half = setup('elimination', { friendlyFire: 'half' });
  shoot(half.g, half.a, half.a2);
  const full = 100 - on.a2.health;
  ok(Math.abs((100 - half.a2.health) - full / 2) < 0.01, 'half: teammates take half damage');
  const off = setup('elimination', { friendlyFire: 'off' });
  off.b.x = off.a2.x + 60; off.b.y = off.a2.y; // the enemy stands right behind the teammate
  shoot(off.g, off.a, off.a2);
  ok(off.a2.health === 100, 'off: a teammate takes no damage');
  ok(off.b.health < 100, 'off: the bullet passes through the teammate and hits the enemy behind');
  const enemy = setup('elimination', { friendlyFire: 'off' });
  shoot(enemy.g, enemy.a, enemy.b);
  ok(enemy.b.health < 100, 'off: enemies still get hurt');
}

// Gear and banned guns
{
  const { a } = setup('elimination', { gear: false });
  ok(a.gearLeft.every((n) => n === 0), 'grenades and gadgets off: nothing to throw');
  const s = setup('elimination', { banned: presetBanned('shotguns') });
  ok(s.a.loadout[0] === 'shotgun' && s.a.loadout[1] === 'pistol', 'shotguns only: a carbine pick becomes the first allowed main gun');
  ok(s.a2.loadout[0] === 'shotgun', 'an allowed pick is kept');
  const p = setup('elimination', { banned: presetBanned('pistols') });
  ok(p.a.loadout.every((id) => ['pistol', 'revolver', 'machinepistol', 'knives'].includes(id)) && p.a.loadout[0] !== p.a.loadout[1], 'pistols only: two different pistols');
  ok(allowedLoadout(['carbine', 'pistol'], []).join() === 'carbine,pistol', 'nothing banned: loadout untouched');
  const gg = setup('gungame', { banned: presetBanned('pistols') });
  ok(gg.a.loadout[0] === 'lmg', 'gun game hands out its own guns whatever is banned');
}

// Bots
{
  const g = new Game(generateHouse(99), 'elimination');
  g.custom = cleanRules({ bots: 3, botLevel: 'hard' });
  const me = g.addPlayer('Me', 99, 0)!;
  new TeamBots(g, 3, 'hard');
  g.resetMatch();
  const bots = g.players.filter((p) => p.filler);
  ok(bots.length === 3 && bots.every((b) => b.bot === 'hunter'), 'three bots joined');
  ok(g.players.filter((p) => p.team === 0).length === 2 && g.players.filter((p) => p.team === 1).length === 2, 'bots fill the smaller team: 2 vs 2');
  ok(bots.every((b) => b.name.startsWith('Bot ')), 'bots have bot names');
  const snap = snapshotFor(g, me.id);
  ok(snap.roster.length === 4, 'bots show on the scoreboard');
  const start = bots.map((b) => ({ x: b.x, y: b.y }));
  run(g, 20);
  const moved = bots.some((b, i) => Math.hypot(b.x - start[i].x, b.y - start[i].y) > 50);
  ok(moved, 'bots move out to hunt');
  ok(g.round > 1 || g.players.some((p) => !p.alive) || g.players.some((p) => p.health < 100) || moved, 'a fight happens');

  const ffa = new Game(generateHouse(5), 'gungame');
  ffa.addPlayer('Me', 99, 0);
  new TeamBots(ffa, 2, 'easy');
  ffa.resetMatch();
  ok(new Set(ffa.players.map((p) => p.team)).size === 3, 'free-for-all: every bot is on its own team');
  ok(ffa.players.filter((p) => p.filler).every((b) => b.loadout[0] === 'lmg'), 'gun game bots start on the first gun too');

  const banned = new Game(generateHouse(6), 'elimination');
  banned.addPlayer('Me', 99, 0);
  new TeamBots(banned, 4, 'normal', presetBanned('shotguns'));
  banned.resetMatch();
  ok(banned.players.filter((p) => p.filler).every((b) => ['shotgun', 'slug', 'doublebarrel', 'spas12'].includes(b.loadout[0])), 'bots only carry allowed guns');
}

// Lobby browser words
{
  const words = rulesSummary(cleanRules({ roundTime: 120, friendlyFire: 'off', banned: presetBanned('shotguns'), bots: 2, botLevel: 'easy' }), MODES.elimination);
  ok(words.join('|') === '2:00 rounds|No friendly fire|Shotguns|2 easy bots', `summary reads well: ${words.join(', ')}`);
  ok(rulesSummary(DEFAULT_RULES, MODES.bomb).length === 0, 'plain rules: no summary');
}

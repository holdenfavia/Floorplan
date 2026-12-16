/** Checks for daily missions, run with: npm test */
import { Game, type Player } from '../src/sim/game';
import { generateMap } from '../src/sim/environments';
import { addStars, dailyMissions, dayKey, missionFor, msUntilNextDay, type MissionPlan } from '../src/sim/missionplan';
import { MISSION, MissionDirector } from '../src/sim/missions';
import { emptyInput } from '../src/sim/types';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function run(g: Game, secs: number, inputs = new Map()) { for (let i = 0; i < secs * 60; i++) g.step(inputs, 1 / 60); }

function start(plan: MissionPlan, players = 1) {
  const map = generateMap(plan.env, plan.seed, plan.size);
  if (plan.twists.includes('night')) map.night = true;
  const g = new Game(map, 'missions');
  const humans: Player[] = [];
  for (let i = 0; i < players; i++) humans.push(g.addPlayer(`P${i}`, 8, 0, ['carbine', 'pistol'], ['frag', 'sensor', 'alarm'])!);
  g.resetMatch();
  const d = new MissionDirector(g, plan);
  return { g, d, humans };
}
/** Holds E at a spot until the action finishes. */
function holdE(g: Game, p: Player, x: number, y: number, secs: number) {
  p.x = x + 20; p.y = y; p.vx = p.vy = 0;
  const press = emptyInput(p.aim); press.interactPressed = press.interactHeld = true;
  g.step(new Map([[p.id, press]]), 1 / 60);
  const hold = emptyInput(p.aim); hold.interactHeld = true;
  for (let i = 0; i < secs * 60 + 5; i++) g.step(new Map([[p.id, hold]]), 1 / 60);
}

// Plans: the same every time for a day, three different ones, and different the next day.
{
  const a = dailyMissions('2026-12-16'), b = dailyMissions('2026-12-16'), c = dailyMissions('2026-12-17');
  ok(JSON.stringify(a) === JSON.stringify(b), 'the same day always gives the same missions');
  ok(JSON.stringify(a) !== JSON.stringify(c), 'the next day gives new missions');
  ok(a.length === 3 && new Set(a.map((m) => m.env)).size === 3, 'three missions in three different places');
  ok(a.every((m, i) => m.tasks.length === i + 1 && m.goals.length === 2), 'easy, normal and hard have 1, 2 and 3 objectives and 2 side goals');
  ok(missionFor('2026-12-16', 9).id === a[0].id, 'a bad mission number gives the first');
  ok(/^\d{4}-\d\d-\d\d$/.test(dayKey()) && msUntilNextDay() > 0 && msUntilNextDay() <= 86400_000, 'day key and countdown look right');
  ok(dayKey(Date.UTC(2026, 11, 16, 5, 59)) === '2026-12-15' && dayKey(Date.UTC(2026, 11, 16, 6, 0)) === '2026-12-16', 'missions change at midnight Central time');
  const book = addStars({ '2026-12-01/0': 3, '2026-12-16/1': 2 }, '2026-12-16/1', 1, ['2026-12-16']);
  ok(book['2026-12-16/1'] === 2 && !('2026-12-01/0' in book), 'best stars kept, old days dropped');
}

// Every mission of a month sets up: tasks placed, guards in, nobody starts in a guard's face.
{
  let bad = 0, total = 0;
  for (let d = 1; d <= 20; d++) {
    for (const plan of dailyMissions(`2027-01-${String(d).padStart(2, '0')}`)) {
      total++;
      const { g, d: dir, humans } = start(plan);
      const v = g.objective.mission!;
      const bots = g.players.filter((p) => p.bot);
      const placed = v.tasks.every((t) => t.kind === 'clear' || t.room);
      const closest = Math.min(...bots.map((b) => Math.hypot(b.x - humans[0].x, b.y - humans[0].y)));
      if (!placed || bots.length < 3 || closest < 300 || v.tasks.length !== plan.tasks.length) {
        bad++;
        console.log(`  ${plan.id} ${plan.env}: ${bots.length} bots, closest ${Math.round(closest)}, tasks ${v.tasks.map((t) => t.kind)}`);
      }
      run(g, 2);
      void dir;
    }
  }
  ok(bad === 0, `all ${total} missions set up properly`);
}

// Playing one through: intel, then exfil, stars.
{
  const plan: MissionPlan = { ...dailyMissions('2026-12-16')[0], tasks: ['intel'], twists: [], goals: ['nodown', 'fast'] };
  const { g, humans } = start(plan);
  const p = humans[0];
  const v = g.objective.mission!;
  for (const b of g.players.filter((q) => q.bot)) { b.x = 5; b.y = 5; b.alive = false; } // guards out of the way
  const t = v.tasks[0];
  holdE(g, p, t.x, t.y, MISSION.downloadTime);
  ok(t.done, 'holding E on the laptop downloads the intel');
  run(g, 0.1);
  ok(v.phase === 'exfil', 'all objectives done: get to the exfil');
  const ex = g.objective.extract!;
  p.x = ex.x; p.y = ex.y;
  run(g, 0.2);
  ok(v.phase === 'done' && v.stars === 3, `back at the exfil: mission complete with 3 stars (got ${v.stars})`);
  ok(g.objective.matchOver, 'the match is over');
}

// The bomb going off fails it; defusing it in time completes the job.
{
  const plan: MissionPlan = { ...dailyMissions('2026-12-16')[1], tasks: ['bomb', 'cache'], twists: [], bombFuse: 30 };
  const { g, d, humans } = start(plan);
  const p = humans[0];
  for (const b of g.players.filter((q) => q.bot)) { b.alive = false; }
  const v = g.objective.mission!;
  const cache = v.tasks.find((t) => t.kind === 'cache')!;
  holdE(g, p, cache.x, cache.y, MISSION.chargeTime);
  ok(cache.blowAt !== undefined && !cache.done, 'charge set on the cache');
  p.x = g.objective.extract!.x; p.y = g.objective.extract!.y;
  run(g, MISSION.cacheFuse + 0.2);
  ok(cache.done, 'the cache blows up');
  run(g, 30);
  ok(v.phase === 'failed' && v.why.includes('bomb'), 'the bomb went off: mission failed');
  run(g, MISSION.endDelay);
  ok(d.over(g), 'after the result, the mission is over (back to the lobby)');
}
{
  const plan: MissionPlan = { ...dailyMissions('2026-12-16')[1], tasks: ['bomb'], twists: [], bombFuse: 60 };
  const { g, humans } = start(plan);
  for (const b of g.players.filter((q) => q.bot)) { b.alive = false; }
  const bomb = g.objective.mission!.tasks[0];
  holdE(g, humans[0], bomb.x, bomb.y, MISSION.defuseTime);
  ok(bomb.done && !g.objective.bomb, 'holding E on the bomb defuses it');
}

// Hostage: lead them out.
{
  const plan: MissionPlan = { ...dailyMissions('2026-12-16')[0], tasks: ['hostage'], twists: [] };
  const { g, humans } = start(plan);
  const p = humans[0];
  for (const b of g.players.filter((q) => q.bot)) { b.alive = false; }
  const h = g.objective.hostage!;
  p.x = h.x + 25; p.y = h.y;
  const press = emptyInput(0); press.interactPressed = press.interactHeld = true;
  g.step(new Map([[p.id, press]]), 1 / 60);
  ok(h.escort === p.id, 'E leads the hostage');
  // Walked out (the following itself is Hostage Rescue's, tested there).
  const ex = g.objective.extract!;
  p.x = ex.x + 20; p.y = ex.y; h.x = ex.x; h.y = ex.y;
  run(g, 0.2);
  ok(g.objective.mission!.tasks[0].done, 'hostage walked to the exfil');
}

// Target and alarm.
{
  const plan: MissionPlan = { ...dailyMissions('2026-12-16')[2], tasks: ['target'], twists: ['alarm'], goals: ['quiet', 'nodown'] };
  const { g, humans } = start(plan);
  const v = g.objective.mission!;
  ok(v.alarm === 'off', 'alarm mission starts quiet');
  const target = g.players.find((p) => p.name === 'Target');
  ok(!!target, 'there is a target');
  // Stand in front of a guard: it spots you and raises the alarm.
  const guard = g.players.find((p) => p.bot && p.name !== 'Target')!;
  humans[0].health = 100000; // survive the test
  humans[0].x = guard.x + Math.cos(guard.aim) * 120; humans[0].y = guard.y + Math.sin(guard.aim) * 120;
  run(g, 2);
  ok(v.alarm === 'raised' && v.backupAt > 0, 'a guard that sees you raises the alarm');
  ok(!v.goals.find((x) => x.kind === 'quiet')!.ok, 'the quiet star is lost');
  const before = g.players.filter((p) => p.bot).length;
  humans[0].health = 100000;
  run(g, MISSION.backupDelay + 0.5);
  ok(g.players.filter((p) => p.bot).length > before, 'backup arrives');
  target!.alive = false;
  run(g, 0.2);
  ok(v.tasks[0].done, 'target down completes the job');
}

// The whole squad going down fails it.
{
  const { g } = start(dailyMissions('2026-12-16')[0]);
  for (const p of g.players.filter((q) => !q.bot)) p.alive = false;
  run(g, 0.1);
  ok(g.objective.mission!.phase === 'failed', 'squad down: mission failed');
}

// No gear twist.
{
  const plan: MissionPlan = { ...dailyMissions('2026-12-16')[0], twists: ['nogear'] };
  const { humans } = start(plan, 2);
  ok(humans.every((h) => h.gearLeft.every((n) => n === 0)), 'no gear twist takes grenades and gadgets away');
}

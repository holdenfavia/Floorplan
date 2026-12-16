/** Quick checks for the training range, run with: npm test */
import { Game, snapshotFor } from '../src/sim/game';
import { allReachable } from '../src/sim/housegen';
import { Training } from '../src/sim/training';
import { ARMORY, buildTrainingRange } from '../src/sim/trainingmap';
import { emptyInput } from '../src/sim/types';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

// Every enemy spot, target and terminal can be walked to from the plaza, for many random houses.
{
  let bad = 0, rooms = 0;
  for (let s = 1; s <= 30; s++) {
    const L = buildTrainingRange(s * 1013);
    rooms += L.houseRooms.length;
    const pts = [L.map.spawns[0], ...L.armoryPosts, ...L.armoryPosts.flatMap((p) => p.patrol ?? []), ...L.targets, ...L.stations.map((t) => ({ x: t.x, y: t.y + 30 }))];
    if (!allReachable(L.map, pts)) bad++;
  }
  ok(bad === 0, 'armory, targets and terminals reachable (30 maps)');
  ok(rooms / 30 >= 9, `big house has plenty of rooms (average ${(rooms / 30).toFixed(1)})`);
}

function setup() {
  const g = new Game();
  const tr = new Training(g);
  const me = g.addPlayer('Me', 1, 0, ['carbine', 'pistol'])!;
  return { g, tr, me };
}
const run = (g: Game, secs: number, id: number, each?: (i: number) => any) => {
  for (let i = 0; i < secs * 60; i++) g.step(new Map([[id, each?.(i) ?? emptyInput()]]), 1 / 60);
};

// Enemy mix decides who moves.
{
  const { g, tr } = setup();
  const kinds = () => g.players.filter((p) => p.bot && p.bot !== 'target').map((p) => p.bot);
  tr.mix = 'still'; tr.action('armory');
  ok(kinds().every((k) => k === 'guard'), 'still only: all guards');
  tr.mix = 'moving'; tr.action('armory');
  ok(kinds().every((k) => k === 'hunter' || k === 'patrol'), 'moving only: hunters and patrols');
  tr.mix = 'mixed'; tr.action('armory');
  ok(new Set(kinds()).size === 3, 'mixed: guards, patrols and hunters');
  ok(kinds().length === 9, 'armory has 9 enemies');
}

// Guards shoot you when they see you; you get back up at the plaza.
{
  const { g, tr, me } = setup();
  tr.mix = 'still'; tr.action('armory');
  me.x = ARMORY.x + 600; me.y = ARMORY.y + 400;
  run(g, 6, me.id);
  ok(me.alive === false || me.health < 100 || g.banner.includes('down'), 'enemies shoot back');
  run(g, 4, me.id);
  ok(me.alive && Math.hypot(me.x - 1560, me.y - 1300) < 40, 'you get back up at the plaza');
}

// Paper targets pop back up, enemies you see are in your snapshot, ones you don't aren't.
{
  const { g, me } = setup();
  const target = g.players.find((p) => p.bot === 'target')!;
  (g as any).damage(target, 200, me);
  ok(!target.alive, 'target drops');
  run(g, 2.2, me.id);
  ok(target.alive, 'target pops back up');
  ok(snapshotFor(g, me.id).roster.length === 1, 'bots are left out of the scoreboard');
}

// Clearing a building shows the time.
{
  const { g, tr, me } = setup();
  tr.action('armory');
  for (const p of g.players) if (p.bot && p.bot !== 'target') (g as any).damage(p, 200, me);
  run(g, 0.1, me.id);
  ok(g.banner.startsWith('Armory cleared in'), `clear banner: "${g.banner}"`);
}

// New house swaps the house and removes its enemies.
{
  const { g, tr } = setup();
  tr.action('house');
  const before = g.map;
  tr.action('newhouse');
  ok(g.map !== before && !g.players.some((p) => p.bot && p.bot !== 'target'), 'new house, no leftover enemies');
}

// Bots only engage inside a screen-shaped box: wider east-west than north-south.
{
  const { inBotRange, BOT_RANGE_X, BOT_RANGE_Y } = await import('../src/sim/bots');
  const b = { x: 0, y: 0 };
  ok(BOT_RANGE_X > BOT_RANGE_Y, 'bot range is wider than it is tall');
  ok(inBotRange(b, { x: 600, y: 0 }), 'bot engages 600 east');
  ok(!inBotRange(b, { x: 0, y: 600 }), 'bot does not engage 600 south (off screen)');
  ok(!inBotRange(b, { x: 800, y: 0 }), 'bot does not engage 800 east (off screen)');
}

// The instructor: walk up, press E, he moves through his lessons and wraps around.
{
  const { g, tr, me } = setup();
  const { INSTRUCTOR } = await import('../src/sim/trainingmap');
  const { LESSONS } = await import('../src/sim/lessons');
  me.x = INSTRUCTOR.x - 50; me.y = INSTRUCTOR.y + 10;
  const press = () => { run(g, 0.05, me.id, (i) => ({ ...emptyInput(), interactPressed: i === 0, interactHeld: i === 0 })); run(g, 0.05, me.id); };
  ok(tr.view().instructor?.lesson === -1, 'instructor waits until you talk to him');
  press();
  ok(tr.view().instructor?.lesson === 0, 'E at the instructor starts lesson 1');
  for (let i = 1; i < LESSONS.length; i++) press();
  ok(tr.view().instructor?.lesson === LESSONS.length - 1, `goes through all ${LESSONS.length} lessons`);
  press();
  ok(tr.view().instructor?.lesson === 0, 'starts over after the last lesson');
  const L = buildTrainingRange(77);
  ok(allReachable(L.map, [L.map.spawns[0], { x: INSTRUCTOR.x - 50, y: INSTRUCTOR.y + 10 }]), 'instructor can be walked to');
  ok((L.map.plywood ?? []).length >= 2, 'shoot house and big house are plywood');
}

// Range tools: spawn bots around you, in plain sight; pop-ups come back somewhere else; clear removes them.
{
  const { g, tr, me } = setup();
  me.x = 1700; me.y = 1300; me.aim = 0; // the plaza, facing east toward the open ground
  const tools = () => (tr.view().tools ?? []).map((id) => g.players.find((p) => p.id === id)!);
  tr.spawnTools('still', 5);
  ok(tools().length === 5, 'spawns 5 still targets');
  ok(tools().every((p) => p.bot === 'target' && p.x > me.x && Math.hypot(p.x - me.x, p.y - me.y) <= 560), 'they are in front of you');
  ok(tools().every((p) => g.canSee(me, p)), 'inside your vision cone');
  ok(tools().every((p) => g.clearLine(me.x, me.y, p.x, p.y, false)), 'and in plain sight');
  tr.spawnTools('rush', 3);
  ok(tools().filter((p) => p.bot === 'hunter').length === 3, 'rushers are hunters');
  tr.spawnTools('shoot', 20);
  ok(tools().length === 12, 'capped at 12 at once');
  tr.clearTools();
  ok(tools().length === 0, 'clear removes them all');

  tr.spawnTools('popup', 1);
  ok(tools().length === 0, 'pop-up waits before appearing');
  run(g, 2, me.id);
  const first = tools();
  ok(first.length === 1 && first[0].bot === 'target', 'a pop-up target appears');
  (g as any).damage(first[0], 999, me);
  run(g, 0.5, me.id);
  ok(tools().length === 0, 'dropped pop-up disappears');
  run(g, 3, me.id);
  const next = tools();
  ok(next.length === 1 && next[0].id !== first[0].id, 'and a new one appears');

  tr.clearTools();
  tr.spawnTools('strafe', 1);
  const s = tools()[0];
  const x0 = s.x, y0 = s.y;
  run(g, 2, me.id);
  ok(Math.hypot(s.x - x0, s.y - y0) > 20, 'strafing target moves');
  tr.action('clear');
  ok(tools().length === 0, '"Clear enemies" clears range bots too');
}

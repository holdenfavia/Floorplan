/** Checks for the map generators (house, bank, office, warehouse, apartments), run with: npm test */
import { ENV_LIST, SIZE_LIST, cleanSize, generateMap, nextEnv } from '../src/sim/environments';
import { Game } from '../src/sim/game';
import { allReachable } from '../src/sim/genkit';
import { objectiveRooms, type MapDef } from '../src/sim/map';
import type { ModeId } from '../src/sim/modes';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

const SEEDS = 25;
const doorSides = (m: MapDef) => m.doors.flatMap((d) => d.w < d.h
  ? [{ x: d.x - 26, y: d.y + d.h / 2 }, { x: d.x + d.w + 26, y: d.y + d.h / 2 }]
  : [{ x: d.x + d.w / 2, y: d.y - 26 }, { x: d.x + d.w / 2, y: d.y + d.h + 26 }]);

for (const { id } of ENV_LIST) {
  let reach = true, spawnsApart = true, objectives = true, envTag = true, inside = true;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const m = generateMap(id, seed);
    envTag &&= m.env === id;
    reach &&= allReachable(m, [...m.spawns, ...doorSides(m)]);
    spawnsApart &&= Math.hypot(m.spawns[0].x - m.spawns[1].x, m.spawns[0].y - m.spawns[1].y) > 1000;
    const rooms = objectiveRooms(m);
    objectives &&= rooms.length >= 3;
    inside &&= m.spawns.every((s) => s.x > 0 && s.y > 0 && s.x < m.width && s.y < m.height);
  }
  ok(envTag, `${id}: maps say what kind they are`);
  ok(reach, `${id}: both spawns and both sides of every door can be reached (${SEEDS} seeds)`);
  ok(spawnsApart, `${id}: teams start far apart`);
  ok(objectives, `${id}: at least 3 rooms for bomb sites and the hostage`);
  ok(inside, `${id}: spawns are on the map`);
  const a = JSON.stringify(generateMap(id, 777)), b = JSON.stringify(generateMap(id, 777));
  ok(a === b, `${id}: the same seed always makes the same map`);
}

// Bank: a vault whose walls can't be breached.
{
  let vaults = true, hard = true, counter = true;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const m = generateMap('bank', seed);
    const v = m.rooms!.find((r) => r.type === 'vault');
    vaults &&= !!v;
    if (!v) continue;
    // Wall pieces running along the vault's own sides (wall centre lines are 8 outside its floor).
    const sides = m.blocks.filter((b) => b.kind === 'wall' && (b.h > b.w
      ? [v.x - 8, v.x + v.w + 8].some((cx) => Math.abs(b.x + b.w / 2 - cx) < 1) && b.y + 10 < v.y + v.h && b.y + b.h - 10 > v.y
      : [v.y - 8, v.y + v.h + 8].some((cy) => Math.abs(b.y + b.h / 2 - cy) < 1) && b.x + 10 < v.x + v.w && b.x + b.w - 10 > v.x));
    hard &&= sides.length >= 3 && sides.every((b) => !b.breakable);
    counter &&= m.blocks.filter((b) => b.name === 'teller counter').length === 2;
    if (seed === 1) ok(m.blocks.some((b) => b.breakable), 'bank: other inside walls can still be breached');
  }
  ok(vaults, 'bank: every bank has a vault');
  ok(hard, 'bank: vault walls cannot be breached');
  ok(counter, 'bank: the teller counter has a gate in it (two pieces)');
  const g = new Game(generateMap('bank', 3), 'bomb');
  g.addPlayer('A', 2, 0); g.addPlayer('B', 2, 1);
  g.resetMatch();
  const v = g.map.rooms!.find((r) => r.type === 'vault')!;
  ok(g.objective.sites.some((s) => s.x === v.x && s.y === v.y), 'bank: in Bomb Defuse the vault is a bomb site');
}

// Office: indoors only, glass meeting rooms, cubicles.
{
  let glass = true, cubes = true, meeting = true;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const m = generateMap('office', seed);
    glass &&= m.blocks.some((b) => b.name === 'glass' && b.kind === 'window');
    cubes &&= m.blocks.filter((b) => b.name === 'partition').length >= 10;
    meeting &&= m.rooms!.filter((r) => r.type === 'meeting').length >= 2;
  }
  ok(glass, 'office: has see-through glass walls');
  ok(cubes, 'office: has cubicle rows');
  ok(meeting, 'office: has meeting rooms');
  const m = generateMap('office', 5);
  ok(!!m.entries?.length, 'office: Last Stand bots come in by the lifts (no way in from outside)');
}

// Warehouse: shelving, forklifts, a catwalk office reached by stairs.
{
  let shelves = true, catwalk = true, forklift = true;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const m = generateMap('warehouse', seed);
    shelves &&= m.blocks.filter((b) => b.name === 'shelving').length >= 6;
    forklift &&= m.blocks.some((b) => b.name === 'forklift');
    const cw = m.rooms!.find((r) => r.type === 'catwalk');
    catwalk &&= !!cw && allReachable(m, [m.spawns[0], { x: cw.x + cw.w / 2, y: cw.y + cw.h / 2 }]);
  }
  ok(shelves, 'warehouse: has shelving rows');
  ok(forklift, 'warehouse: has forklifts');
  ok(catwalk, 'warehouse: the catwalk can be reached (by the stairs)');
}

// Apartments: lots of doors.
{
  let doors = true, flats = true;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const m = generateMap('apartment', seed);
    doors &&= m.doors.length >= 25;
    flats &&= m.rooms!.filter((r) => r.type === 'living').length >= 8;
  }
  ok(doors, 'apartments: at least 25 doors');
  ok(flats, 'apartments: at least 8 flats');
}

// Walled compound: an unbreachable outer wall with only the gates through it; breachable mud-brick buildings.
{
  let outer = true, inner = true, gates = true, palms = true;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const m = generateMap('compound', seed);
    outer &&= m.blocks.filter((b) => b.name === 'compound wall' || b.name === 'tower').every((b) => !b.breakable);
    inner &&= m.blocks.some((b) => b.name === 'mud brick' && b.breakable);
    const yard = m.rooms!.find((r) => r.type === 'courtyard')!;
    const onPerimeter = m.doors.filter((d) => d.h > d.w && (Math.abs(d.x + d.w / 2 - (yard.x - 8)) < 1 || Math.abs(d.x + d.w / 2 - (yard.x + yard.w + 8)) < 1));
    gates &&= onPerimeter.length === 3; // a double gate and a back door
    palms &&= m.blocks.some((b) => b.name === 'well');
  }
  ok(outer, 'compound: the outer wall and towers cannot be breached');
  ok(inner, 'compound: building walls are mud brick you can breach');
  ok(gates, 'compound: the only ways in are a double gate and a back door');
  ok(palms, 'compound: the courtyard has a well');
}

// Every mode starts in every kind of map.
for (const { id } of ENV_LIST) {
  let fine = true;
  for (const mode of ['elimination', 'bomb', 'hostage', 'snd'] as ModeId[]) {
    try {
      const g = new Game(generateMap(id, 9), mode);
      g.addPlayer('A', 2, 0); g.addPlayer('B', 2, 1);
      g.resetMatch();
      for (let i = 0; i < 120; i++) g.step(new Map(), 1 / 60);
      if (mode === 'bomb') fine &&= g.objective.sites.length === 2;
      if (mode === 'hostage') fine &&= !!g.objective.hostage;
    } catch (e) { fine = false; console.log(e); }
  }
  ok(fine, `${id}: elimination, bomb, hostage and S&D all start`);
}

// Random rotation never plays the same kind of place twice in a row.
{
  let last = nextEnv('random', null), same = false;
  const seen = new Set([last]);
  for (let i = 0; i < 200; i++) { const n = nextEnv('random', last); same ||= n === last; seen.add(n); last = n; }
  ok(!same && seen.size === ENV_LIST.length, 'random rotation: every kind comes up, never twice in a row');
  ok(nextEnv('bank', 'bank') === 'bank', 'a picked kind is played every round');
}

// Map sizes (lobby: Tiny .. Gigantic): every kind builds at every size, and bigger really is bigger.
for (const { id } of ENV_LIST) {
  let reach = true, objectives = true, widths: number[] = [], rooms: number[] = [];
  for (const size of SIZE_LIST) {
    let w = 0, r = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const m = generateMap(id, seed, size.id);
      reach &&= allReachable(m, [...m.spawns, ...doorSides(m)]);
      objectives &&= objectiveRooms(m).length >= 3;
      w += m.width; r += m.rooms!.length;
    }
    widths.push(w); rooms.push(r);
  }
  ok(reach, `${id}: every map size can be walked everywhere`);
  ok(objectives, `${id}: every map size has rooms for objectives`);
  ok(widths.every((w, i) => i === 0 || w > widths[i - 1]), `${id}: Tiny < Small < Average < Large < Gigantic`);
  ok(rooms[4] > rooms[2] && rooms[2] >= rooms[0], `${id}: Gigantic has more rooms than Average`);
}
ok(cleanSize('huge') === 'average' && cleanSize('tiny') === 'tiny', 'unknown map sizes fall back to Average');

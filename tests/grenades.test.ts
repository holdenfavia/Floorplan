/** Stinger, gas, sticky charge and EMP checks, run with: npm test */
import { Game, snapshotFor } from '../src/sim/game';
import { emptyInput } from '../src/sim/types';
import { EMP, GAS, GEAR, SMOKE, STINGER, type Gear } from '../src/sim/gear';
import { smokeFill } from '../src/sim/smokefill';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function run(g: Game, secs: number, inputs = new Map()) { for (let i = 0; i < secs * 60; i++) { g.step(inputs, 1 / 60); inputs = new Map(); } }
function place(p: any, x: number, y: number, aim: number) { p.x = x; p.y = y; p.aim = aim; p.vx = p.vy = 0; }
const nade = (p: any, dist: number) => { const i = emptyInput(p.aim); i.aimDistance = dist; i.grenadePressed = true; return new Map([[p.id, i]]); };
function setup(grenade: Gear[0], bGear: Gear = ['flash', 'sensor', 'decoy']) {
  const g = new Game();
  const a = g.addPlayer('A', 2, 0, ['carbine', 'pistol'], [grenade, 'sensor', 'decoy'])!;
  const b = g.addPlayer('B', 2, 1, ['carbine', 'pistol'], bGear)!;
  return { g, a, b };
}
// An open spot: walk along a row until nothing blocks a 300-wide strip.
function openRow(g: Game): { x: number; y: number } {
  for (let y = 120; y < 900; y += 20) for (let x = 100; x < 700; x += 20) {
    if (g.clearLine(x, y, x + 320, y, false) && g.clearLine(x, y + 30, x + 320, y + 30, false)) return { x, y };
  }
  return { x: 150, y: 150 };
}

// Stinger: slows, shakes and blurs whoever is caught, barely hurts.
{
  const { g, a, b } = setup('stinger');
  const o = openRow(g);
  place(a, o.x, o.y, 0); place(b, o.x + 260, o.y, Math.PI);
  run(g, 0.02, nade(a, 230));
  run(g, STINGER.fuse + 0.3);
  ok(b.daze > STINGER.minDaze * 0.8, `enemy near the stinger is dazed (${b.daze.toFixed(2)}s)`);
  ok(b.health > 85 && b.health < 100, `stung but barely hurt (${b.health.toFixed(0)} hp)`);
  ok(snapshotFor(g, b.id).players.find((p) => p.id === b.id)!.daze > 0, 'the dazed player is told (for the blur)');
  // Slowed: walk right for a second, compare with walking undazed.
  const walk = (p: any) => { const i = emptyInput(p.aim); i.moveX = 1; return new Map([[p.id, i]]); };
  const x0 = b.x;
  for (let i = 0; i < 30; i++) g.step(walk(b), 1 / 60);
  const dazed = b.x - x0;
  run(g, STINGER.daze + 1);
  ok(b.daze === 0, 'the daze wears off');
  place(b, o.x + 100, o.y + 30, 0);
  const x1 = b.x;
  for (let i = 0; i < 30; i++) g.step(walk(b), 1 / 60);
  ok(dazed < (b.x - x1) * 0.75, `dazed walking is slower (${dazed.toFixed(0)} vs ${(b.x - x1).toFixed(0)})`);
}

// Gas: blocks sight like smoke and hurts whoever stands in it.
{
  const { g, a, b } = setup('gas');
  const o = openRow(g);
  place(a, o.x, o.y, 0); place(b, o.x + 200, o.y, Math.PI);
  run(g, 0.02, nade(a, 200));
  run(g, GAS.fuse + 2.5);
  const gas = g.thrown.find((t) => t.kind === 'gas');
  ok(!!gas && gas.active, 'the gas cloud is out');
  ok(b.health < 100 && b.alive, `enemy inside the gas is losing health (${b.health.toFixed(0)} hp)`);
  ok(a.health === 100, 'thrower outside the cloud is fine');
  ok(g.canSee(a, b), 'you can see through the gas');
  ok(snapshotFor(g, b.id).thrown.some((t) => t.kind === 'gas'), 'everyone is sent the cloud');
  run(g, GAS.duration);
  ok(!g.thrown.some((t) => t.kind === 'gas'), 'the gas clears');
}

// Sticky charge: sticks to a wall, waits, goes off on the second press.
{
  const { g, a, b } = setup('sticky');
  const wall = g.map.blocks.find((w) => (w.kind ?? 'wall') === 'wall' && w.h > 200 && w.w < 40 && w.x > 300)!;
  const y = wall.y + wall.h / 2;
  place(a, wall.x - 220, y, 0); place(b, wall.x - 60, y + 40, Math.PI);
  run(g, 0.02, nade(a, 450));
  run(g, 1.5);
  const s = g.thrown.find((t) => t.kind === 'sticky');
  ok(!!s && s.active && Math.abs(s.x - wall.x) < 12, `stuck on the wall (x=${s?.x.toFixed(0)}, wall at ${wall.x})`);
  run(g, 3);
  ok(g.thrown.includes(s!) && b.health === 100, 'it waits for you: no fuse');
  run(g, 0.02, nade(a, 450));
  ok(!g.thrown.includes(s!), 'pressing the grenade key again sets it off');
  ok(b.health < 100, `enemy close to it is hurt (${b.health.toFixed(0)} hp)`);
  ok(a.gearLeft[0] === 1, 'setting it off does not use up the second one');
}

// Sticky charge on a door blows it off its hinges.
{
  const { g, a } = setup('sticky');
  const di = g.doors.findIndex((d) => d.h > d.w && !d.locked);
  const d = g.doors[di];
  const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
  place(a, cx - 120, cy, 0);
  run(g, 0.02, nade(a, 300));
  run(g, 1.5);
  const s = g.thrown.find((t) => t.kind === 'sticky');
  ok(!!s && s.door === di, `stuck to the door (door ${s?.door}, wanted ${di})`);
  place(a, cx - 300, cy, 0);
  run(g, 0.02, nade(a, 300));
  ok(g.doors[di].broken, 'the door is blown off');
}

// Gas doesn't go through walls.
{
  const { g, a, b } = setup('gas');
  const wall = g.map.blocks.find((w) => (w.kind ?? 'wall') === 'wall' && w.h > 200 && w.w < 40 && w.x > 300)!;
  const y = wall.y + wall.h / 2;
  place(a, wall.x - 200, y + 60, 0); place(b, wall.x + wall.w + 20, y, Math.PI);
  const i = emptyInput(0); i.aimDistance = 175; i.grenadePressed = true;
  run(g, 0.02, new Map([[a.id, i]]));
  run(g, GAS.fuse + 3);
  const gas = g.thrown.find((t) => t.kind === 'gas')!;
  ok(!!gas && gas.active && gas.x < wall.x && Math.hypot(gas.x - b.x, gas.y - b.y) < GAS.radius, 'cloud right against the wall, enemy within reach behind it');
  ok(b.health === 100, 'enemy behind the wall breathes fine');
}

// EMP: one use, map-wide like a phone call. Enemy gadgets go dead and their flashlights go out; yours keep working.
{
  ok(GEAR.emp.count === 1, 'you only get one EMP');
  const { g, a, b } = setup('emp', ['flash', 'sensor', 'decoy']);
  const o = openRow(g);
  place(a, o.x, o.y, 0); place(b, o.x + 300, o.y, Math.PI);
  // B throws a decoy next to themselves; A throws their own decoy too.
  const gi = emptyInput(b.aim); gi.aimDistance = 70; gi.gadget2Pressed = true;
  const ai = emptyInput(a.aim); ai.aimDistance = 70; ai.gadget2Pressed = true;
  run(g, 0.02, new Map([[b.id, gi], [a.id, ai]]));
  run(g, 1.5);
  const decoy = g.thrown.find((t) => t.kind === 'decoy' && t.team === b.team)!;
  const mine = g.thrown.find((t) => t.kind === 'decoy' && t.team === a.team)!;
  ok(!!decoy && decoy.active, 'enemy decoy is running');
  place(a, o.x - 2000, o.y - 2000, 0); // far away: it doesn't matter where you are
  run(g, 0.02, nade(a, 250));
  ok(a.gearLeft[0] === 0 && !g.thrown.some((t) => t.kind === 'emp'), 'set off at once, nothing thrown');
  ok((decoy.jam ?? 0) > 0, 'the EMP killed the enemy decoy from across the map');
  ok(!(mine.jam ?? 0), 'your own decoy keeps going');
  ok(a.jammed === 0, 'your own flashlight is fine');
  const since = g.time;
  run(g, 2);
  ok(!g.tracers.some((t) => t.shooter === -1 && t.time > since && Math.hypot(t.x1 - decoy.x, t.y1 - decoy.y) < 30), 'a dead decoy fires nothing');
  ok(b.jammed > 0, 'the enemy is jammed');
  const li = emptyInput(b.aim); li.light = true;
  g.step(new Map([[b.id, li]]), 1 / 60);
  ok(!b.light, 'their flashlight will not come on');
  run(g, EMP.jam);
  g.step(new Map([[b.id, li]]), 1 / 60);
  ok(b.light && b.jammed === 0, 'it wears off: flashlight back');
}

// Smoke stays in its room: it blocks sight on its side of a wall, but not on the other side.
{
  const { g, a, b } = setup('smoke');
  const wall = g.map.blocks.find((w) => (w.kind ?? 'wall') === 'wall' && w.h > 300 && w.w < 40 && w.x > 300)!;
  const y = wall.y + wall.h / 2;
  // A cloud right against the wall's left side.
  g.thrown.push({ id: 999, kind: 'smoke', owner: a.id, team: a.team, x: wall.x - 30, y, vx: 0, vy: 0, timer: 0, active: true, life: 10, radius: 115, door: -1, next: 0, burst: 0, dir: 0 });
  // Two players on the right side, inside the circle's reach but past the wall.
  place(a, wall.x + wall.w + 20, y - 90, Math.PI / 2); place(b, wall.x + wall.w + 20, y + 60, -Math.PI / 2);
  ok(g.canSee(a, b), 'smoke does not leak through the wall: the next room is clear');
  // And on the smoke's side it still blocks.
  place(a, wall.x - 160, y - 70, 0.35); place(b, wall.x - 20, y + 30, Math.PI);
  ok(!g.canSee(a, b), 'on its own side the smoke still hides people');
}

// Flowing smoke: same amount everywhere, spreads round in the open, flattens against walls without crossing them.
{
  const { g } = setup('smoke');
  const o = openRow(g);
  const f = smokeFill(g.sightBlockers(), o.x + 160, o.y + 15, SMOKE.cells);
  ok(f.pts.length / 2 === SMOKE.cells, `in the open it covers all ${SMOKE.cells} cells`);
  const wall = g.map.blocks.find((w) => (w.kind ?? 'wall') === 'wall' && w.h > 300 && w.w < 40 && w.x > 300)!;
  const y = wall.y + wall.h / 2;
  const w = smokeFill(g.sightBlockers(), wall.x - 10, y, SMOKE.cells);
  let crossed = 0;
  for (let i = 0; i < w.pts.length; i += 2) {
    const px = w.pts[i], py = w.pts[i + 1];
    if (px > wall.x && py > wall.y + 60 && py < wall.y + wall.h - 60) crossed++; // the far side, away from the wall's ends
  }
  ok(crossed === 0, 'against a wall, none of it ends up on the other side');
  ok(w.reach > f.reach, `squashed against the wall it spreads further along it (${w.reach.toFixed(0)} vs ${f.reach.toFixed(0)})`);
}

/** Quick checks for grenades and gadgets, run with: npm test */
import { Game, snapshotFor } from '../src/sim/game';
import { emptyInput } from '../src/sim/types';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function setup() {
  const g = new Game();
  const a = g.addPlayer('A', 2, 0, ['carbine', 'pistol'], ['frag', 'sensor', 'decoy'])!;
  const b = g.addPlayer('B', 2, 1, ['carbine', 'pistol'], ['flash', 'decoy', 'alarm'])!;
  return { g, a, b };
}
function run(g: Game, secs: number, inputs = new Map()) { for (let i = 0; i < secs * 60; i++) { g.step(inputs, 1 / 60); inputs = new Map(); } }
function place(p: any, x: number, y: number, aim: number) { p.x = x; p.y = y; p.aim = aim; p.vx = p.vy = 0; }
const throwInput = (p: any, which: 'grenadePressed' | 'gadgetPressed' | 'gadget2Pressed', dist: number) => {
  const i = emptyInput(p.aim); i.aimDistance = dist; (i as any)[which] = true; return new Map([[p.id, i]]);
};
// Frag: A in open yard throws at B 200 away -> B dies
{
  const { g, a, b } = setup();
  place(a, 150, 150, 0); place(b, 350, 150, Math.PI);
  run(g, 0.02, throwInput(a, 'grenadePressed', 200));
  ok(g.thrown.length === 1 && a.gearLeft[0] === 1, 'frag thrown, one of two used up');
  run(g, 2.6);
  ok(!b.alive, 'frag kills target at landing spot');
  ok(a.alive, 'thrower 200 away survives');
  ok(g.blasts.some((x) => x.kind === 'frag'), 'blast recorded');
}
// Flash: B faces A; A gets flashed
{
  const { g, a, b } = setup();
  place(a, 150, 150, 0); place(b, 450, 150, Math.PI);
  run(g, 0.02, throwInput(b, 'grenadePressed', 250));
  run(g, 1.6);
  ok(a.blind > 1.5, `facing player blinded (${a.blind.toFixed(2)}s)`);
  ok(b.blind > 0, 'a thrower who watches their own flashbang gets flashed too');
  ok(!g.canSee(a, b), 'blinded player cannot see enemy');
  const snap = snapshotFor(g, a.id);
  ok(!snap.players.some((p) => p.id === b.id), 'server leaves enemy out of blinded snapshot');
}
// Smoke blocks vision
{
  const g = new Game();
  const a = g.addPlayer('A', 2, 0, ['carbine', 'pistol'], ['smoke', 'breach'])!;
  const b = g.addPlayer('B', 2, 1)!;
  place(a, 150, 150, 0); place(b, 650, 150, Math.PI);
  ok(g.canSee(a, b), 'can see before smoke');
  run(g, 0.02, throwInput(a, 'grenadePressed', 250));
  run(g, 3);
  ok(g.smokes().length === 1, 'smoke cloud out');
  ok(!g.canSee(a, b) && !g.canSee(b, a), 'smoke blocks sight both ways');
  run(g, 14);
  ok(g.smokes().length === 0 && g.canSee(a, b), 'smoke clears after its duration');
}
// Sensor flashes its zone for the owner's team, and for the enemy who set it off (it goes both ways)
{
  const { g, a, b } = setup();
  place(a, 150, 150, 0); place(b, 400, 260, Math.PI);
  run(g, 0.02, throwInput(a, 'gadgetPressed', 250));
  run(g, 2.5);
  ok(g.thrown.some((t) => t.kind === 'sensor' && t.active), 'sensor active');
  run(g, 1.6);
  const pings = snapshotFor(g, a.id).pings;
  ok(pings.length > 0, 'owner team gets pings');
  const sensor = g.thrown.find((t) => t.kind === 'sensor')!;
  ok(pings.every((p) => p.r && p.x === sensor.x && p.y === sensor.y), 'sensor ping is the zone, not the enemy position');
  const theirs = snapshotFor(g, b.id).pings;
  ok(theirs.length > 0 && theirs.every((p) => p.r && p.x === sensor.x && p.y === sensor.y), 'the enemy inside sees the same zone flash');
}
// Decoy makes tracers
{
  const { g, a, b } = setup();
  place(a, 150, 150, 0); place(b, 450, 150, Math.PI);
  run(g, 0.02, throwInput(b, 'gadgetPressed', 150));
  run(g, 3);

  let shots = 0; for (let i = 0; i < 300; i++) { g.step(new Map(), 1 / 60); shots = Math.max(shots, g.tracers.length); }
  ok(shots > 0, `decoy fires fake shots (${shots} recent tracers)`);
}
// Breach charge on the test map's middle door (800,500)
{
  const g = new Game();
  const a = g.addPlayer('A', 2, 0, ['carbine', 'pistol'], ['flash', 'breach'])!;
  const b = g.addPlayer('B', 2, 1)!;
  place(a, 760, 500, 0); place(b, 860, 500, Math.PI);
  const door = g.doors.findIndex((d) => d.x < 800 && d.x + d.w > 800 && d.y < 500 && d.y + d.h > 500);
  ok(door >= 0 && !g.doors[door].open, 'middle door starts closed');
  run(g, 0.02, throwInput(a, 'gadgetPressed', 100));
  ok(g.thrown[0]?.kind === 'breach', 'charge planted');
  place(a, 620, 500, 0);
  run(g, 2.6);
  ok(g.doors[door].open && g.doors[door].broken, 'door blown open');
  ok(b.health < 100 && b.blind > 0, `enemy behind door hurt (${b.health.toFixed(0)}hp) and stunned (${b.blind.toFixed(2)}s)`);
  ok(a.health === 100, 'planter who stepped back unhurt');
}
// Can't plant away from doors
{
  const g = new Game();
  const a = g.addPlayer('A', 2, 0, ['carbine', 'pistol'], ['flash', 'breach'])!;
  g.addPlayer('B', 2, 1);
  place(a, 150, 150, 0);
  run(g, 0.02, throwInput(a, 'gadgetPressed', 100));
  ok(g.thrown.length === 0 && a.gearLeft[1] === 2, 'no charge without a door, not used up');
}

// Two gadgets: the second one is used with its own button, and the two are always different.
{
  const { cleanGear, cleanRoleGadgets } = await import('../src/sim/gear');
  const { g, a } = setup();
  ok(a.gearLeft.join() === '2,4,2', `double counts: 2 frags, 4 sensors, 2 decoys (${a.gearLeft})`);
  run(g, 0.02, throwInput(a, 'gadget2Pressed', 150));
  ok(g.thrown.length === 1 && g.thrown[0].kind === 'decoy' && a.gearLeft[2] === 1 && a.gearLeft[1] === 4, 'second gadget button uses the second gadget');
  ok(cleanGear(['frag', 'breach', 'breach'])[2] !== 'breach', 'the two gadgets are never the same');
  ok(cleanGear(['flash', 'sensor']).length === 3, 'an old save with one gadget gets a second one');
  const r = cleanRoleGadgets(['decoy', 'alarm']);
  ok(r[0] === 'decoy' && r[2] === 'alarm' && r[1] !== 'decoy' && r[3] !== 'alarm', `old role saves upgrade to two per side (${r})`);
}

// Door camera: no marks; you see through it only while you aim at it, in a narrow fixed cone straight in.
{
  const g = new Game();
  const a = g.addPlayer('A', 2, 0, ['carbine', 'pistol'], ['flash', 'doorcam', 'decoy'])!;
  const b = g.addPlayer('B', 2, 1, ['carbine', 'pistol'], ['flash', 'decoy', 'alarm'])!;
  // The test map's middle door: vertical at x 792-808, y 460-540. A west of it, B east and a bit north.
  place(a, 760, 500, 0); place(b, 1000, 480, Math.PI);
  run(g, 0.02, throwInput(a, 'gadgetPressed', 100));
  run(g, 1);
  const cam = g.thrown.find((t) => t.kind === 'doorcam' && t.active)!;
  ok(!!cam && cam.x > 800, 'camera slid under to the far side');
  ok(g.pings.length === 0, 'it marks nobody');
  const toB = Math.atan2(b.y - cam.y, b.x - cam.x);
  place(a, 700, 500, toB); // aimed at the camera (it is nearly straight ahead) and on through toward B
  ok(g.activeCam(a) === cam, 'aiming at it looks through it');
  ok(g.canSee(a, b), 'sees the enemy in the cone through the shut door');
  ok(snapshotFor(g, a.id).players.some((p) => p.id === b.id), 'the server sends that enemy');
  a.aim = Math.atan2(cam.y - a.y, cam.x - a.x) + 0.25; // still on the camera, aimed off to one side
  ok(g.activeCam(a) === cam && g.canSee(a, b), 'the cone stays fixed: aiming to the side does not swing it');
  a.aim = Math.atan2(cam.y - a.y, cam.x - a.x);
  b.y = 380; // off to the side of the cone
  ok(g.activeCam(a) === cam && !g.canSee(a, b), 'enemies off to the side of the slice stay hidden');
  b.y = 480;
  a.aim = Math.PI / 2; // looking away
  ok(g.activeCam(a) === null && !g.canSee(a, b), 'look away and the view is gone');
  ok(g.activeCam(b) === null, 'enemies cannot use it');
}

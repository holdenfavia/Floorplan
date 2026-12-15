/** Checks for hard breaching (blowing holes through inside walls), run with: npm test */
import { Game, snapshotFor } from '../src/sim/game';
import { cutHole, HOLE } from '../src/sim/breach';
import { generateHouse } from '../src/sim/housegen';
import type { Block } from '../src/sim/map';
import { PLAYER } from '../src/sim/tuning';
import { emptyInput } from '../src/sim/types';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function run(g: Game, secs: number, inputs = new Map()) { for (let i = 0; i < secs * 60; i++) { g.step(inputs, 1 / 60); inputs = new Map(); } }
function place(p: any, x: number, y: number, aim = 0) { p.x = x; p.y = y; p.aim = aim; p.vx = p.vy = 0; }
const press = (p: any, which: 'gadgetPressed') => { const i = emptyInput(p.aim); (i as any)[which] = true; return new Map([[p.id, i]]); };

const map = generateHouse(12345);
const walls = map.blocks.filter((b) => b.kind === 'wall');
ok(walls.some((b) => b.breakable), 'generated houses have breakable inside walls');
const house = map.indoor[0];
const onOutline = (b: Block) => b.h > b.w
  ? b.x <= house.x + 1 || b.x + b.w >= house.x + house.w - 1
  : b.y <= house.y + 1 || b.y + b.h >= house.y + house.h - 1;
ok(walls.filter(onOutline).every((b) => !b.breakable), 'outside walls are not breakable');

// A spot on an inside wall with nothing in the way on either side (no furniture, no door close by).
const near = (x: number, y: number, r: number) => (q: { x: number; y: number; w: number; h: number }) =>
  x > q.x - r && x < q.x + q.w + r && y > q.y - r && y < q.y + q.h + r;
let target!: Block, vertical = false, mid = { x: 0, y: 0 };
search: for (const w of map.blocks) {
  if (!w.breakable || Math.max(w.w, w.h) < 150) continue;
  vertical = w.h > w.w;
  for (let u = 50; u < Math.max(w.w, w.h) - 50; u += 10) {
    const m = vertical ? { x: w.x + w.w / 2, y: w.y + u } : { x: w.x + u, y: w.y + w.h / 2 };
    if (map.doors.some(near(m.x, m.y, 60))) continue;
    if (map.blocks.some((b) => b !== w && near(m.x, m.y, 75)(b))) continue;
    target = w; mid = m; break search;
  }
}
const off = (vertical ? target.w : target.h) / 2 + PLAYER.radius + 6; // standing right against the wall
const me = vertical ? { x: mid.x - off, y: mid.y } : { x: mid.x, y: mid.y - off };
const them = vertical ? { x: mid.x + 60, y: mid.y } : { x: mid.x, y: mid.y + 60 };

const g = new Game(map, 'elimination');
const a = g.addPlayer('A', 2, 0, ['carbine', 'pistol'], ['flash', 'breach'])!;
const b = g.addPlayer('B', 2, 1, ['carbine', 'pistol'], ['flash', 'decoy'])!;
place(a, me.x, me.y); place(b, them.x, them.y);
ok(!g.clearLine(me.x, me.y, them.x, them.y, false), 'before: the wall blocks sight and bullets');

// A browser copy of the match, kept in sync from snapshots only.
const client = new Game(map, 'elimination');

run(g, 0.02, press(a, 'gadgetPressed'));
const charge = g.thrown.find((t) => t.kind === 'breach');
ok(!!charge && !!charge.hole && charge.door === -1, 'pressing F against an inside wall plants the charge on the wall');
place(a, vertical ? me.x - 200 : me.x, vertical ? me.y : me.y - 200); // step back
run(g, 2.6);
ok(g.breaches.length === 1, 'the charge blew a hole');
ok(g.clearLine(me.x, me.y, them.x, them.y, false), 'after: you can see and shoot through the hole');
ok(b.blind > 0 && b.health < 100, `whoever is behind the wall gets stunned and hurt (blind ${b.blind.toFixed(2)}s, health ${Math.round(b.health)})`);
ok(g.map.blocks.length >= map.blocks.length, 'the wall was split in two around the hole');
ok(map.blocks.includes(target) && g.baseMap === map, 'the original map is untouched');

// Walk through the hole.
b.alive = false;
place(a, me.x, me.y);
for (let i = 0; i < 120; i++) { const inp = emptyInput(0); if (vertical) inp.moveX = 1; else inp.moveY = 1; g.step(new Map([[a.id, inp]]), 1 / 60); snapshotFor(g, a.id); } // the server sends one every tick
ok(vertical ? a.x > mid.x + 20 : a.y > mid.y + 20, 'you can walk through the hole');

// Browsers: the snapshot carries the holes; applying them gives the same walls (and again changes nothing).
const snap = snapshotFor(g, a.id);
client.syncBreaches(snap.breaches);
client.syncBreaches(snap.breaches);
ok(JSON.stringify(client.map.blocks) === JSON.stringify(g.map.blocks), 'a browser rebuilds exactly the same walls from the snapshot');
ok(!cutHole(g.map.blocks, g.breaches[0]), 'cutting the same hole twice does nothing');

// Outside walls can't be breached: standing against one, the charge isn't used.
const outside = walls.find((w) => onOutline(w) && !w.breakable && w.h > 200 && w.x <= house.x + 1)!;
const g2 = new Game(map, 'elimination');
const c = g2.addPlayer('C', 2, 0, ['carbine', 'pistol'], ['flash', 'breach'])!;
g2.addPlayer('D', 2, 1);
const ny = outside.y + outside.h / 2;
const nearDoor = map.doors.some((d) => Math.abs(d.y + d.h / 2 - ny) < 120 && Math.abs(d.x - outside.x) < 40);
place(c, outside.x - PLAYER.radius - 6, nearDoor ? outside.y + 60 : ny);
run(g2, 0.02, press(c, 'gadgetPressed'));
ok(!g2.thrown.some((t) => t.kind === 'breach') && c.gearLeft[1] === 2, 'outside brick walls can\'t be breached');

// Next round in the same house: walls are patched up again.
g.startRound();
ok(g.breaches.length === 0 && JSON.stringify(g.map.blocks) === JSON.stringify(map.blocks.map((b, i) => ({ ...b, id: i }))), 'a new round repairs the walls');
client.syncBreaches(snapshotFor(g, a.id).breaches);
ok(client.breaches.length === 0 && client.map.blocks.length === map.blocks.length, 'and browsers repair them too');
ok(HOLE.width > PLAYER.radius * 2 + 10, 'holes are wide enough to walk through');

// Shaped charge: you get one, and it cuts through a building's outside wall from the yard.
{
  const onHouse = (b: Block) => b.x < house.x + house.w + 10 && b.x + b.w > house.x - 10 && b.y < house.y + house.h + 10 && b.y + b.h > house.y - 10;
  ok(walls.filter((b) => onOutline(b) && onHouse(b) && !b.name).every((b) => b.exterior), 'outside walls are marked exterior');
  let wall!: Block, spot = { x: 0, y: 0 }, out = { x: 0, y: 0 }, inn = { x: 0, y: 0 };
  search: for (const w of walls) {
    if (!w.exterior || Math.max(w.w, w.h) < 150) continue;
    const v = w.h > w.w;
    // Which way is outside: away from the house's middle.
    const sx = v ? Math.sign(w.x + w.w / 2 - (house.x + house.w / 2)) : 0, sy = v ? 0 : Math.sign(w.y + w.h / 2 - (house.y + house.h / 2));
    for (let u = 50; u < Math.max(w.w, w.h) - 50; u += 10) {
      const m = v ? { x: w.x + w.w / 2, y: w.y + u } : { x: w.x + u, y: w.y + w.h / 2 };
      if (map.doors.some(near(m.x, m.y, 60))) continue;
      if (map.blocks.some((b) => b !== w && b.kind !== 'wall' && near(m.x, m.y, 75)(b))) continue;
      if (map.blocks.some((b) => b !== w && b.kind === 'wall' && near(m.x, m.y, 45)(b))) continue;
      const off = (v ? w.w : w.h) / 2 + PLAYER.radius + 6;
      wall = w; spot = m;
      out = { x: m.x + sx * off, y: m.y + sy * off };
      inn = { x: m.x - sx * 60, y: m.y - sy * 60 };
      break search;
    }
  }
  ok(!!wall, 'found a clear stretch of outside wall');
  const g3 = new Game(map, 'elimination');
  const s = g3.addPlayer('S', 2, 0, ['carbine', 'pistol'], ['flash', 'shaped', 'breach'])!;
  const t = g3.addPlayer('T', 2, 1, ['carbine', 'pistol'], ['flash', 'decoy'])!;
  place(s, out.x, out.y); place(t, inn.x, inn.y);
  ok(s.gearLeft[1] === 1, 'you only get one shaped charge');
  // The ordinary breaching charge (gadget 2) still can't stick to it.
  const g2pressed = new Map([[s.id, Object.assign(emptyInput(0), { gadget2Pressed: true })]]);
  run(g3, 0.02, g2pressed);
  ok(!g3.thrown.some((q) => q.kind === 'breach') && s.gearLeft[2] === 2, 'a breaching charge still can\'t get through an outside wall');
  ok(!g3.clearLine(out.x, out.y, inn.x, inn.y, false), 'before: the outside wall blocks the shot');
  run(g3, 0.6);
  run(g3, 0.02, press(s, 'gadgetPressed'));
  const sc = g3.thrown.find((q) => q.kind === 'shaped');
  ok(!!sc && !!sc.hole?.outer && s.gearLeft[1] === 0, 'the shaped charge sticks to the outside wall (and that was your only one)');
  place(s, out.x - (spot.x - out.x) * 8, out.y - (spot.y - out.y) * 8); // step well back
  run(g3, 3.2);
  ok(g3.breaches.length === 1 && g3.breaches[0].outer === true, 'it blew a hole through the outside wall');
  ok(g3.clearLine(out.x, out.y, inn.x, inn.y, false), 'after: you can see and shoot through it');
  ok(t.blind > 0 && t.health < 100, 'whoever was inside got stunned and hurt');
  t.alive = false;
  place(s, out.x, out.y);
  const dx = Math.sign(inn.x - out.x), dy = Math.sign(inn.y - out.y);
  for (let i = 0; i < 120; i++) { const inp = emptyInput(0); inp.moveX = dx; inp.moveY = dy; g3.step(new Map([[s.id, inp]]), 1 / 60); snapshotFor(g3, s.id); }
  ok((s.x - spot.x) * dx + (s.y - spot.y) * dy > 20, 'you can walk in through the hole');
  run(g3, 0.6);
  run(g3, 0.02, press(s, 'gadgetPressed'));
  ok(!g3.thrown.some((q) => q.kind === 'shaped'), 'no second shaped charge');
  const c3 = new Game(map, 'elimination');
  c3.syncBreaches(snapshotFor(g3, s.id).breaches);
  ok(JSON.stringify(c3.map.blocks) === JSON.stringify(g3.map.blocks), 'browsers cut the same hole in the outside wall');
  const plain = map.blocks.map((b) => ({ ...b }));
  ok(!cutHole(plain, { ...g3.breaches[0], outer: undefined }), 'a hole without the shaped flag leaves outside walls alone');
}

/** Checks for the plasma cutter (burn a shoot-through slot in any wall), run with: npm test */
import { Game, snapshotFor } from '../src/sim/game';
import { blocksSight, type MapDef } from '../src/sim/map';
import { cleanGear, cleanRoleGadgets, PLASMA } from '../src/sim/gear';
import { cutHole, punchable, wallSpot } from '../src/sim/breach';
import { PLAYER } from '../src/sim/tuning';
import { emptyInput } from '../src/sim/types';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const press = (p: any) => { const i = emptyInput(p.aim); i.gadgetPressed = true; return new Map([[p.id, i]]); };
const still = (p: any) => new Map([[p.id, emptyInput(p.aim)]]);

ok(JSON.stringify(cleanGear(['frag', 'plasma', 'doorcam'])) === '["frag","plasma","doorcam"]', 'it goes in one gadget slot');
ok(JSON.stringify(cleanRoleGadgets(['plasma', 'breach', 'plasma', 'alarm'])) === '["plasma","breach","plasma","alarm"]', 'both attackers and defenders can take it');

// A plain room split by a thick wall that no charge can break (not breakable, not exterior).
const map: MapDef = {
  width: 800, height: 600, indoor: [],
  blocks: [
    { x: 0, y: 0, w: 800, h: 24, kind: 'wall' }, { x: 0, y: 576, w: 800, h: 24, kind: 'wall' },
    { x: 0, y: 24, w: 24, h: 552, kind: 'wall' }, { x: 776, y: 24, w: 24, h: 552, kind: 'wall' },
    { x: 385, y: 24, w: 30, h: 552, kind: 'wall', name: 'vault' },
  ],
  doors: [], spawns: [{ x: 100, y: 300, angle: 0 }, { x: 700, y: 300, angle: Math.PI }],
};
const g = new Game(map, 'elimination');
const a = g.addPlayer('A', 2, 0, ['carbine', 'pistol'], ['flash', 'plasma', 'doorcam'])!;
const b = g.addPlayer('B', 2, 1)!;
g.step(new Map(), 1 / 60);
const put = (p: any, x: number, y: number) => { p.x = x; p.y = y; p.vx = p.vy = 0; };
put(a, 385 - PLAYER.radius - 4, 300); a.aim = 0;
put(b, 600, 300);
for (let i = 0; i < 30; i++) g.step(new Map(), 1 / 60);

// Breaching charges can't touch this wall, the plasma cutter can.
ok(!wallSpot(g.map.blocks, a.x, a.y, PLAYER.radius, true), 'not even a shaped charge sticks to this wall');

// Moving stops the cut.
g.step(press(a), 1 / 60);
ok(a.action === 'cut', 'pressing it next to the wall starts cutting');
{ const i = emptyInput(0); i.moveY = 1; g.step(new Map([[a.id, i]]), 1 / 60); }
ok(a.action === '' && g.breaches.length === 0, 'walking away stops the cut, no hole');

// Stand still for the whole cut.
put(a, 385 - PLAYER.radius - 4, 300);
g.step(press(a), 1 / 60);
for (let t = 0; t < PLASMA.time - 0.1; t += 1 / 60) g.step(still(a), 1 / 60);
ok(g.breaches.length === 0, 'nothing is cut before the time is up');
for (let i = 0; i < 12; i++) g.step(still(a), 1 / 60);
ok(g.breaches.length === 1 && !!g.breaches[0].slit, `after ${PLASMA.time}s there is a slot in the wall`);
ok(a.gearLeft[1] === 1, 'it never runs out');
const slot = g.map.blocks.find((q) => q.name === 'slit');
ok(!!slot && !blocksSight(slot.kind), 'the slot is filled with something you can see and shoot through');
ok(!!slot && !punchable(slot), 'window punch can\'t knock the slot out');
ok(!g.map.blocks.some((q) => q.kind === 'wall' && q.x < 415 && q.x + q.w > 385 && q.y < 300 && q.y + q.h > 300), 'no wall left in front of you');

// You can shoot through it...
const hp = b.health;
for (let i = 0; i < 30; i++) { const inp = emptyInput(0); inp.fireHeld = true; inp.firePressed = i === 0; g.step(new Map([[a.id, inp]]), 1 / 60); }
ok(b.health < hp || !b.alive, `shots go through the slot (${hp} -> ${b.health})`);

// ...but you can't walk through it.
for (let i = 0; i < 120; i++) { const inp = emptyInput(0); inp.moveX = 1; g.step(new Map([[a.id, inp]]), 1 / 60); }
ok(a.x < 385, 'nobody fits through the slot');

// The map's edge can't be cut.
put(a, 24 + PLAYER.radius + 4, 150);
for (let i = 0; i < 30; i++) g.step(new Map(), 1 / 60);
ok(!wallSpot(g.map.blocks, a.x, a.y, PLAYER.radius, false, { width: map.width, height: map.height }), 'the edge of the map can\'t be cut');

// Browsers rebuild the same map from the snapshot.
const client = new Game(map, 'elimination');
client.syncBreaches(snapshotFor(g, a.id).breaches);
ok(JSON.stringify(client.map.blocks) === JSON.stringify(g.map.blocks), 'a browser rebuilds the slot from the snapshot');
ok(!cutHole(client.map.blocks, g.breaches[0]), 'cutting the same slot again changes nothing');

// A breaching charge on a breakable wall later blows the slot away with the wall.
const thin: any[] = [{ x: 0, y: 290, w: 400, h: 12, kind: 'wall', breakable: true }];
cutHole(thin, { x: 190, y: 289, w: 22, h: 14, slit: true });
ok(thin.some((q) => q.name === 'slit' && q.breakable), 'a slot in a breakable wall stays breakable');
cutHole(thin, { x: 170, y: 289, w: 64, h: 14 });
ok(!thin.some((q) => q.name === 'slit'), 'a breach over the slot clears it into a walk-through hole');

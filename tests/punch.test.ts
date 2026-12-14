/** Checks for the window punch gadget (knock out a window, climb through, get cut a little), run with: npm test */
import { Game, snapshotFor } from '../src/sim/game';
import { cleanGear, cleanRoleGadgets, GADGETS, partnerAfterPick, PUNCH } from '../src/sim/gear';
import { windowSpot } from '../src/sim/breach';
import { generateHouse } from '../src/sim/housegen';
import { PLAYER } from '../src/sim/tuning';
import { emptyInput } from '../src/sim/types';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function place(p: any, x: number, y: number) { p.x = x; p.y = y; p.vx = p.vy = 0; }
const press = (p: any) => { const i = emptyInput(p.aim); i.gadgetPressed = true; return new Map([[p.id, i]]); };

// Loadout rules: it takes both gadget slots.
ok(JSON.stringify(cleanGear(['frag', 'punch', 'doorcam'])) === '["frag","punch","punch"]', 'picking it in slot 1 fills slot 2 too');
ok(JSON.stringify(cleanGear(['frag', 'breach', 'punch'])) === '["frag","punch","punch"]', 'picking it in slot 2 fills slot 1 too');
ok(JSON.stringify(cleanRoleGadgets(['punch', 'breach', 'barricade', 'alarm']).slice(0, 2)) === '["punch","punch"]', 'attack side can take it');
ok(partnerAfterPick(GADGETS, 'breach', 'punch', 'punch') !== 'punch', 'picking another gadget over it frees the other slot');
ok(partnerAfterPick(GADGETS, 'punch', 'breach', 'doorcam') === 'punch', 'picking it puts it in the other slot');

// Find a house window with room to stand on both sides.
const map = generateHouse(12345);
const windows = map.blocks.filter((b) => b.kind === 'window');
ok(windows.length > 0, 'houses have windows');

// Room for a player on this spot and 60 further out (nothing solid in the way).
const free = (x: number, y: number) => map.blocks.every((b) => x < b.x - 16 || x > b.x + b.w + 16 || y < b.y - 16 || y > b.y + b.h + 16)
  && x > 20 && y > 20 && x < map.width - 20 && y < map.height - 20;
let win = windows[0], inside = { x: 0, y: 0 }, outside = { x: 0, y: 0 }, vertical = false;
for (const w of windows) {
  vertical = w.h > w.w;
  const cx = w.x + w.w / 2, cy = w.y + w.h / 2, off = (vertical ? w.w : w.h) / 2 + PLAYER.radius + 4;
  const s1 = vertical ? { x: cx - off, y: cy } : { x: cx, y: cy - off };
  const s2 = vertical ? { x: cx + off, y: cy } : { x: cx, y: cy + off };
  const far = (s: { x: number; y: number }, d: number) => (vertical ? { x: s.x + d, y: s.y } : { x: s.x, y: s.y + d });
  const f1 = far(s1, -40), f2 = far(s2, 40);
  if (free(s1.x, s1.y) && free(s2.x, s2.y) && free(f1.x, f1.y) && free(f2.x, f2.y)) { win = w; inside = s1; outside = s2; break; }
}

ok(inside.x > 0, 'found a window to test on');
const g = new Game(map, 'elimination');
const a = g.addPlayer('A', 2, 0, ['carbine', 'pistol'], ['flash', 'punch', 'punch'])!;
g.addPlayer('B', 2, 1);
g.step(new Map(), 1 / 60);
place(a, inside.x, inside.y);
ok(JSON.stringify(a.gear) === '["flash","punch","punch"]', 'player carries it in both gadget slots');

// Walking into the window does nothing before it's broken.
for (let i = 0; i < 60; i++) { const inp = emptyInput(0); if (vertical) inp.moveX = 1; else inp.moveY = 1; g.step(new Map([[a.id, inp]]), 1 / 60); }
ok(vertical ? a.x < win.x : a.y < win.y, 'the window stops you before it\'s broken');

g.step(press(a), 1 / 60);
ok(!g.map.blocks.some((b) => b.kind === 'window' && b.x === win.x && b.y === win.y), 'pressing the gadget next to it knocks the glass out');
ok(g.breaches.length === 1 && !!g.breaches[0].glass, 'the broken window is sent to browsers like a breach');
ok(a.gearLeft[1] === 1, 'it never runs out');
for (let i = 0; i < 40; i++) g.step(new Map(), 1 / 60);

// Climb through: a small cut, once.
const before = a.health;
for (let i = 0; i < 90; i++) { const inp = emptyInput(0); if (vertical) inp.moveX = 1; else inp.moveY = 1; g.step(new Map([[a.id, inp]]), 1 / 60); }
ok(vertical ? a.x > win.x + win.w : a.y > win.y + win.h, 'you can climb out through the broken window');
ok(before - a.health === PUNCH.cut, `the glass cuts you a little, once (${before} -> ${a.health})`);
// And back in again: another cut.
for (let i = 0; i < 90; i++) { const inp = emptyInput(0); if (vertical) inp.moveX = -1; else inp.moveY = -1; g.step(new Map([[a.id, inp]]), 1 / 60); }
ok(before - a.health === PUNCH.cut * 2, 'climbing back in cuts you again');

// The glass can't finish you off.
a.health = 3;
place(a, outside.x, outside.y); a.inGlass = false;
for (let i = 0; i < 90; i++) { const inp = emptyInput(0); if (vertical) inp.moveX = -1; else inp.moveY = -1; g.step(new Map([[a.id, inp]]), 1 / 60); }
ok(a.alive && a.health === 1, 'broken glass never kills');

// Nothing in reach: nothing happens. (Stand 50 back from the window we know about, away from any other.)
const back = vertical ? { x: inside.x - 50, y: inside.y } : { x: inside.x, y: inside.y - 50 };
place(a, back.x, back.y);
const n = g.breaches.length;
const none = !windowSpot(g.map.blocks, back.x, back.y, PLAYER.radius, PUNCH.reach);
for (let i = 0; i < 40; i++) g.step(new Map(), 1 / 60);
g.step(press(a), 1 / 60);
ok(none && g.breaches.length === n, 'punching does nothing away from windows');

// Browsers rebuild the same map from the snapshot.
const client = new Game(map, 'elimination');
client.syncBreaches(snapshotFor(g, a.id).breaches);
ok(JSON.stringify(client.map.blocks) === JSON.stringify(g.map.blocks), 'a browser rebuilds the broken window from the snapshot');

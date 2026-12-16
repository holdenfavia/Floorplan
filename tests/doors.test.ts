/** Checks for doors: tap E to open (swings away from you) or close, run with: npm test */
import { doorShape, Game, pickDoor } from '../src/sim/game';
import { generateHouse } from '../src/sim/housegen';
import { pointInRect, pushCircleOutOfRect } from '../src/sim/geometry';
import { PLAYER } from '../src/sim/tuning';
import { emptyInput } from '../src/sim/types';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const deg = (r: number) => Math.round((Math.abs(r) * 180) / Math.PI);
function place(p: any, x: number, y: number) { p.x = x; p.y = y; p.vx = p.vy = 0; }
/** Runs the game for `secs`. Taps E on the first tick if `tap`. Optionally walks too. */
function run(g: Game, p: any, secs: number, tap = false, move = { x: 0, y: 0 }) {
  for (let i = 0; i < Math.round(secs * 60); i++) {
    const inp = emptyInput(0);
    inp.interactPressed = inp.interactHeld = tap && i === 0;
    inp.moveX = move.x; inp.moveY = move.y;
    g.step(new Map([[p.id, inp]]), 1 / 60);
  }
}
// The test map's middle door: a vertical door at x 792-808, y 460-540, hinge at the top.
const g = new Game();
const a = g.addPlayer('A', 2, 0)!;
const b = g.addPlayer('B', 2, 1)!;
place(b, 1000, 300);
const d = g.doors.find((x) => x.x < 800 && x.x + x.w > 800 && x.y < 500 && x.y + x.h > 500)!;
place(a, 760, 500);
ok(!d.open && d.angle === 0, 'door starts shut');
run(g, a, 0.1, true);
ok(d.open && deg(d.angle) > 10 && deg(d.angle) < 90, `one tap starts it swinging (${deg(d.angle)} degrees after 0.1s)`);
run(g, a, 0.5);
ok(deg(d.angle) === 90, `and it swings all the way open by itself (${deg(d.angle)} degrees)`);
ok(doorShape(d).slab!.x2 > 800, 'it swung away from the player who opened it');
ok(g.moveBlockers().includes(d) === false && g.moveBlockers().some((r) => r.slab), 'the open door is still solid (its slab)');
// Tap again: it closes.
run(g, a, 0.5, true);
ok(d.angle === 0 && !d.open, 'the next tap swings it shut');
// From the other side it opens the other way.
place(a, 840, 500);
run(g, a, 0.5, true);
ok(deg(d.angle) === 90 && doorShape(d).slab!.x2 < 800, 'opened from the east side, it swings west');
// Tap while it's still swinging: it turns around.
run(g, a, 0.5, true);
place(a, 760, 500);
run(g, a, 0.1, true);
run(g, a, 0.05, true);
run(g, a, 0.5);
ok(d.angle === 0, 'tapping again mid-swing sends it back');
// Walk through the open doorway.
run(g, a, 0.5, true);
place(a, 760, 515);
run(g, a, 1.5, false, { x: 1, y: 0 });
ok(a.x > 820, `you can walk through the open doorway (x ${a.x.toFixed(0)})`);
// Walking into the slab itself: blocked.
place(a, 830, 600);
const slab = doorShape(d).slab!;
run(g, a, 1.5, false, { x: 0, y: -1 });
ok(a.y > slab.y1 + PLAYER.radius, `you can't walk through the door slab itself (y ${a.y.toFixed(0)})`);
// A door won't swing through someone: B stands where it would close. It waits, then shuts once B moves.
place(a, 760, 500);
place(b, 790, 500);
run(g, a, 0.6, true);
ok(d.open && deg(d.angle) > 0, `closing stops against a player in the doorway (${deg(d.angle)} degrees)`);
ok(!pushCircleOutOfRect({ x: b.x, y: b.y }, PLAYER.radius - 1, doorShape(d)), 'and doesn\'t push into them');
place(b, 1000, 300);
run(g, a, 0.6);
ok(d.angle === 0, 'once they step away it finishes closing');

// Easier to reach: an open door can be closed from out by its tip, not just from the doorway.
place(a, 760, 500);
run(g, a, 0.6, true);
ok(deg(d.angle) === 90 && doorShape(d).slab!.x2 > 860, 'door open to the east again');
place(a, 860, 436); // beside the open slab, out of its way, about 75 from the doorway's middle
run(g, a, 0.6, true);
ok(d.angle === 0, 'tapping E next to the open door\'s far end closes it');
// Out of reach: nothing happens.
place(a, 700, 500);
run(g, a, 0.6, true);
ok(d.angle === 0, 'too far away, E does nothing');
// Not through a wall: open it west, then stand east of the wall beside where its slab is.
place(a, 840, 500);
run(g, a, 0.6, true);
ok(doorShape(d).slab!.x2 < 760, 'door open to the west');
place(a, 830, 440);
run(g, a, 0.6, true);
ok(deg(d.angle) === 90, 'E doesn\'t reach the door through the wall');
place(a, 840, 500);
run(g, a, 0.6, true);
// Two doors in reach: E uses the one you're facing.
const twin = { ...d, y: d.y + 100 };
const pair = [d, twin];
const between = { x: 770, y: d.y + d.h + 10, aim: -Math.PI / 2 };
ok(pickDoor(pair, between, []) === 0, 'facing up, E picks the door above');
ok(pickDoor(pair, { ...between, aim: Math.PI / 2 }, []) === 1, 'facing down, E picks the door below');
// Your browser guesses the swing right away (for drawing) without moving the real door.
place(a, 760, 500);
const tapE = emptyInput(0); tapE.interactPressed = true;
g.predict(structuredClone(a), tapE, 1 / 60, true);
ok(g.predictedDoor?.index === g.doors.indexOf(d) && deg(g.predictedDoor.target) === 90 && d.angle === 0, 'the browser guesses which door and which way, the real door waits for the server');
g.predictedDoor = null;

// Kick: hold E and walk into the door. A quick tap while walking at it still just opens it.
function walkE(g: Game, p: any, secs: number, move: { x: number; y: number }, holdFor = secs) {
  for (let i = 0; i < Math.round(secs * 60); i++) {
    const inp = emptyInput(0);
    inp.interactHeld = i < Math.round(holdFor * 60);
    inp.interactPressed = i === 0;
    inp.moveX = move.x; inp.moveY = move.y; inp.aimAngle = Math.atan2(move.y, move.x);
    g.step(new Map([[p.id, inp]]), 1 / 60);
  }
}
{
  const k = new Game();
  const ka = k.addPlayer('A', 2, 0)!;
  const kb = k.addPlayer('B', 2, 1)!;
  const kd = k.doors.find((x) => x.x < 800 && x.x + x.w > 800 && x.y < 500 && x.y + x.h > 500)!;
  place(kb, 1000, 300);
  place(ka, 740, 500); ka.aim = 0;
  walkE(k, ka, 0.3, { x: 1, y: 0 }, 0.05);
  ok(kd.target !== 0 && !kd.broken, 'tapping E while walking at a door just opens it');
  run(k, ka, 0.6, true); place(ka, 740, 500);
  run(k, ka, 0.1);
  ok(kd.angle === 0 || kd.target === 0, 'door closed again');
  run(k, ka, 0.6);
  // Someone right behind it.
  place(kb, 830, 505); kb.health = 100;
  const sounds = k.sounds.length;
  walkE(k, ka, 0.8, { x: 1, y: 0 });
  ok(kd.broken && doorShape(kd, kd.angle).slab!.x2 > 800, 'holding E and walking into the door kicks it off its hinges, falling away from you');
  ok(!k.moveBlockers().some((r) => r === kd || (r.slab && Math.abs(r.slab.x1 - 800) < 4)), 'the kicked door no longer blocks anything');
  ok(kb.health < 100 && kb.blind > 0 && kb.x > 840, `whoever was behind it gets knocked back, hurt and dazed (health ${kb.health}, x ${kb.x.toFixed(0)})`);
  ok(k.sounds.slice(sounds).some((e) => e.k === 'kick'), 'it makes a loud kick sound');
  // A barricaded door can be kicked in too.
  const k2 = new Game();
  const a2 = k2.addPlayer('A', 2, 0)!;
  const d2 = k2.doors.find((x) => x.x < 800 && x.x + x.w > 800 && x.y < 500 && x.y + x.h > 500)!;
  d2.locked = true;
  place(a2, 760, 500); a2.aim = 0;
  run(k2, a2, 0.3, true);
  ok(d2.angle === 0 && !d2.broken, 'a barricaded door won\'t open with a tap');
  walkE(k2, a2, 0.8, { x: 1, y: 0 });
  ok(d2.broken && !d2.locked, 'but it can be kicked in');
}

// Random houses: no door ever swings into a wall or furniture.
let bad = 0, doors = 0;
for (let seed = 1; seed <= 60; seed++) {
  const h = new Game(generateHouse(seed));
  for (const door of h.doors) {
    for (const angle of [door.room[0], -door.room[1]]) {
      doors++;
      const s = doorShape(door, angle).slab;
      if (!s) continue;
      const tip = { x: s.x1 + (s.x2 - s.x1) * 0.9, y: s.y1 + (s.y2 - s.y1) * 0.9 };
      if (h.map.blocks.some((r) => pointInRect(tip.x, tip.y, r))) bad++;
    }
  }
}
ok(bad === 0, `doors stop before walls and furniture (${bad} of ${doors} swings hit something)`);

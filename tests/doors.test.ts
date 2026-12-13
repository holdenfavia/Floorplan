/** Checks for doors that swing gradually while E is held, run with: npm test */
import { doorShape, Game } from '../src/sim/game';
import { pushCircleOutOfRect } from '../src/sim/geometry';
import { PLAYER } from '../src/sim/tuning';
import { emptyInput } from '../src/sim/types';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const deg = (r: number) => Math.round((Math.abs(r) * 180) / Math.PI);
function place(p: any, x: number, y: number) { p.x = x; p.y = y; p.vx = p.vy = 0; }
/** Holds E for `secs` (pressing it on the first tick). Optionally walks too. */
function hold(g: Game, p: any, secs: number, move = { x: 0, y: 0 }, held = true) {
  for (let i = 0; i < Math.round(secs * 60); i++) {
    const inp = emptyInput(0);
    inp.interactHeld = held; inp.interactPressed = held && i === 0;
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
hold(g, a, 0.3);
const part = Math.abs(d.angle);
ok(d.open && deg(part) > 15 && deg(part) < 50, `holding E for 0.3s opens it part way (${deg(part)} degrees)`);
hold(g, a, 1, undefined, false);
ok(Math.abs(d.angle) === part, 'letting go leaves it where it is');
// It swung away from A (A is on the west side, so the free end moved east).
const s = doorShape(d).slab!;
ok(s.x2 > 800, 'it swung away from the player who opened it');
// Still a door: a ray straight through its middle gets stopped.
ok(!g.clearLine(760, 500, 860, 500, false) || !g.clearLine(760, 530, 860, 530, false), 'a half open door still blocks bullets and sight');
// Hold again: goes the other way (closes).
hold(g, a, 1.2);
ok(d.angle === 0 && !d.open, 'the next hold of E swings it shut again');
// Hold again: opens all the way and stops at 90 degrees.
hold(g, a, 1.5);
ok(deg(d.angle) === 90, `a long hold opens it all the way (${deg(d.angle)} degrees)`);
ok(g.moveBlockers().includes(d) === false && g.moveBlockers().some((r) => r.slab), 'the open door is still solid (its slab)');
// Walk through the gap.
place(a, 760, 515);
for (let i = 0; i < 90; i++) { const inp = emptyInput(0); inp.moveX = 1; g.step(new Map([[a.id, inp]]), 1 / 60); }
ok(a.x > 820, `you can walk through the open doorway (x ${a.x.toFixed(0)})`);
// Walking into the slab itself: blocked.
place(a, 830, 600);
const slab = doorShape(d).slab!;
for (let i = 0; i < 90; i++) { const inp = emptyInput(0); inp.moveY = -1; g.step(new Map([[a.id, inp]]), 1 / 60); }
ok(a.y > slab.y1 + PLAYER.radius, `you can't walk through the door slab itself (y ${a.y.toFixed(0)})`);
// A door won't swing through someone: B stands where it would close.
place(a, 760, 500);
place(b, 790, 500);
hold(g, a, 1.5);
ok(d.open && deg(d.angle) > 0, `closing stops against a player in the doorway (${deg(d.angle)} degrees)`);
ok(!pushCircleOutOfRect({ x: b.x, y: b.y }, PLAYER.radius - 1, doorShape(d)), 'and doesn\'t push into them');

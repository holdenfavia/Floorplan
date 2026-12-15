/** Checks that doors, blown holes and explosions out of your sight aren't sent to you. Run with: npm test */
import { Game, snapshotFor } from '../src/sim/game';
import { emptyInput } from '../src/sim/types';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function place(p: any, x: number, y: number, aim: number) { p.x = x; p.y = y; p.vx = p.vy = 0; p.aim = aim; }
function run(g: Game, p: any, secs: number, tap = false) {
  for (let i = 0; i < Math.round(secs * 60); i++) {
    const inp = emptyInput(0);
    inp.interactPressed = inp.interactHeld = tap && i === 0;
    inp.aimX = p.x + Math.cos(p.aim) * 200; inp.aimY = p.y + Math.sin(p.aim) * 200;
    g.step(new Map([[p.id, inp]]), 1 / 60);
  }
}
const g = new Game();
const a = g.addPlayer('A', 2, 0)!;
const b = g.addPlayer('B', 2, 1)!;
const di = g.doors.findIndex((x) => x.x < 800 && x.x + x.w > 800 && x.y < 500 && x.y + x.h > 500); // middle door
// A waits outside the east wall, looking away. B opens the middle door.
place(a, 1300, 600, 0);
place(b, 840, 500, Math.PI);
snapshotFor(g, a.id); snapshotFor(g, b.id);
run(g, b, 0.6, true);
ok(g.doors[di].angle !== 0, 'B opened the middle door');
ok(snapshotFor(g, b.id).doors[di] !== 0, 'B (right next to it) sees it open');
ok(snapshotFor(g, a.id).doors[di] === 0, 'A, behind walls, still sees it shut');
// A walks into the west room, facing the door: now A sees it open.
place(a, 650, 500, 0);
ok(snapshotFor(g, a.id).doors[di] !== 0, 'once A can see the door, it shows open');
// A steps back out; B shuts it. A keeps the open door they last saw.
place(a, 1300, 600, 0);
run(g, b, 0.6, true);
ok(g.doors[di].angle === 0 && snapshotFor(g, a.id).doors[di] !== 0, 'shut out of sight: A still remembers it open');

// Explosions: one in the west room (B is east, behind the middle wall, door now shut).
place(a, 650, 500, 0);
place(b, 950, 500, 0);
g.blasts.push({ kind: 'frag', x: 740, y: 420, time: g.time });
ok(snapshotFor(g, a.id).blasts.length === 1, 'A, in the room, sees the grenade go off');
ok(snapshotFor(g, b.id).blasts.length === 0, 'B, behind the wall, does not');
place(b, 300, 500, 0);
ok(snapshotFor(g, b.id).blasts.length === 0, "B outside the west wall looking away: still doesn't");

// Blown holes: a hole in the north wall, seen only from where you can see it.
place(a, 1300, 600, 0); // outside, east, looking away
place(b, 750, 320, -Math.PI / 2); // inside, looking at the north wall
for (const w of g.map.blocks) if (w.y === 220 && w.h === 16) w.breakable = true; // the test map's walls aren't drywall
g.breach({ x: 720, y: 220, w: 64, h: 16 } as any);
ok(snapshotFor(g, b.id).breaches.length === 1, 'B sees the hole in the wall they face');
ok(snapshotFor(g, a.id).breaches.length === 0, 'A, outside and away, has no idea');

// New round: everything is back to how the map starts, and memories reset with it.
g.startRound();
ok(snapshotFor(g, a.id).doors.every((x, i) => x === Math.round(g.doors[i].angle * 1000) / 1000), 'new round: doors back to the start for everyone');

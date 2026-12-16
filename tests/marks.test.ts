/** Checks for pings and quick callouts, run with: npm test */
import { CALLOUTS, cleanMark, MarkLimiter, markLife, pickTarget, wheelSlot } from '../src/sim/marks';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

const door = { x: 100, y: 200, w: 40, h: 8 };
ok(pickTarget({ x: 300, y: 300 }, [{ x: 310, y: 305 }], [door]).kind === 'enemy', 'pointing near an enemy marks the enemy');
const e = pickTarget({ x: 300, y: 300 }, [{ x: 310, y: 305 }], []);
ok(e.x === 310 && e.y === 305, 'enemy mark sits on the enemy, not the cursor');
const d = pickTarget({ x: 105, y: 215 }, [], [door]);
ok(d.kind === 'door' && d.x === 120 && d.y === 204, 'pointing near a door marks the door centre');
ok(pickTarget({ x: 600, y: 600 }, [{ x: 10, y: 10 }], [door]).kind === 'spot', 'far from everything: a spot');
ok(pickTarget({ x: 120, y: 204 }, [{ x: 125, y: 210 }], [door]).kind === 'enemy', 'an enemy in a doorway wins over the door');

ok(cleanMark({ x: 'a', y: 1 }, 100, 100) === null, 'junk position is dropped');
const c = cleanMark({ x: -50, y: 900, kind: 'nope' }, 100, 100)!;
ok(c.x === 0 && c.y === 100 && c.kind === 'spot' && c.call === -1, 'kept on the map, unknown kind = spot');
const call = cleanMark({ x: 5, y: 5, kind: 'spot', call: 0 }, 100, 100)!;
ok(call.call === 0 && call.kind === CALLOUTS[0].kind, 'a callout takes its own kind');
ok(cleanMark({ x: 5, y: 5, call: 99 }, 100, 100)!.call === -1 && cleanMark({ x: 5, y: 5, call: 1.5 }, 100, 100)!.call === -1, 'bad callout number = plain ping');

const lim = new MarkLimiter();
let n = 0;
for (let i = 0; i < 10; i++) if (lim.take(50)) n++;
ok(n === 4, `spamming lets 4 through (${n})`);
ok(!lim.take(50.5) && lim.take(51.1), 'then one per second');

ok(wheelSlot(0, 0) === -1 && wheelSlot(5, 5) === -1, 'middle of the wheel = cancel');
ok(wheelSlot(0, -80) === 0, 'up = first slice');
ok(wheelSlot(80, 0) === 2 && wheelSlot(0, 80) === 4 && wheelSlot(-80, 0) === 6, 'clockwise: right, down, left');
ok(wheelSlot(60, -60) === 1, 'up-right = second slice');
ok(CALLOUTS.length === 8, 'eight callouts on the wheel');
ok(markLife({ kind: 'enemy', call: -1 }) < markLife({ kind: 'door', call: -1 }), 'enemy marks fade faster than door marks');

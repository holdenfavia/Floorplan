/** Armor plate gadget, run with: npm test */
import { Game } from '../src/sim/game';
import { emptyInput } from '../src/sim/types';
import { PLATE, soakPlate } from '../src/sim/gear';
import { PLAYER } from '../src/sim/tuning';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

const g = new Game();
const a = g.addPlayer('A', 2, 0, ['carbine', 'pistol'], ['flash', 'plate', 'breach'])!;
const e = g.addPlayer('E', 2, 1, ['carbine', 'pistol'], ['flash', 'breach', 'doorcam'])!;
const hit = (p: any, n: number) => (g as any).damage(p, n, e, 'carbine');
a.protectedUntil = e.protectedUntil = 0;
ok(a.gearLeft[1] === PLATE.armor, `you start with a ${PLATE.armor} point plate`);
hit(a, 30);
ok(a.health === PLAYER.maxHealth && a.gearLeft[1] === PLATE.armor - 30, 'a 30 hit comes off the plate, not health');
hit(a, 30);
ok(a.health === PLAYER.maxHealth - 20 && a.gearLeft[1] === 0, 'the next 30: 10 more on the plate, 20 through to health');
hit(a, 30);
ok(a.health === PLAYER.maxHealth - 50, 'once broken, hits go straight to health');
hit(e, 30);
ok(e.health === PLAYER.maxHealth - 30, 'no plate: normal damage');
// Pressing the gadget key does nothing to it.
const fresh = new Game();
const b = fresh.addPlayer('B', 2, 0, ['carbine', 'pistol'], ['flash', 'plate', 'breach'])!;
const i = emptyInput(b.aim); i.gadgetPressed = true;
fresh.step(new Map([[b.id, i]]), 1 / 60);
ok(b.gearLeft[1] === PLATE.armor && fresh.thrown.length === 0, 'the gadget key does nothing (it is worn)');
// Client prediction helper
const left = [2, PLATE.armor, 1];
ok(soakPlate(['frag', 'plate', 'breach'], left, 100) === 100 - PLATE.armor && left[1] === 0, 'soakPlate takes what the plate has left');

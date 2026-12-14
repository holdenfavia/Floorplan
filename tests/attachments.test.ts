/** Checks weapon attachments (optic, muzzle, magazine), run with: npm test */
import { Game, snapshotFor } from '../src/sim/game';
import { generateHouse } from '../src/sim/housegen';
import { emptyInput } from '../src/sim/types';
import { WEAPONS, WEAPON_LIST } from '../src/sim/weapons';
import { attachmentsFor, cleanAttach, withAttach, ATTACH_SLOTS } from '../src/sim/attachments';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function place(p: any, x: number, y: number) { p.x = x; p.y = y; p.vx = p.vy = 0; }
function run(g: Game, inputs: Map<number, any>, secs: number) { for (let i = 0; i < Math.round(secs * 60); i++) g.step(inputs, 1 / 60); }

// The numbers.
const c = WEAPONS.carbine;
ok(withAttach(c, ['', '', 'extmag']).magazineSize === 12, 'extended mag: carbine 8 -> 12 rounds');
ok(withAttach(c, ['', '', 'extmag']).reloadTime > c.reloadTime, 'extended mag reloads slower');
ok(withAttach(c, ['', '', 'fastmag']).reloadTime < c.reloadTime, 'fast mag reloads faster');
ok(withAttach(c, ['scope', '', '']).baseSpreadDeg < withAttach(c, ['reddot', '', '']).baseSpreadDeg, 'a scope is tighter than a red dot');
ok(withAttach(c, ['', 'suppressor', '']).suppressed === true, 'suppressor marks the gun as suppressed');
ok(withAttach(c, ['', 'compensator', '']).recoilKickDeg < c.recoilKickDeg, 'compensator cuts recoil');
ok(withAttach(c, ['', '', '']) === c && withAttach(c, ['reddot', '', '']) === withAttach(c, ['reddot', '', '']), 'no attachments = the plain gun; same set = same object');
ok(withAttach(WEAPONS.shotgun, ['', '', 'extmag']).magazineSize === WEAPONS.shotgun.magazineSize + 2, 'shotgun extended tube: +2 shells');
ok(attachmentsFor(WEAPONS.doublebarrel, 'mag').length === 0, 'nothing fits a double barrel magazine');
ok(attachmentsFor(WEAPONS.pistol, 'optic').every((a) => a.id !== 'scope'), 'no scope on pistols');
ok(cleanAttach('pistol', ['scope', 'suppressor', 'bogus']).join() === ',suppressor,', 'cleanAttach drops what does not fit');
for (const w of WEAPON_LIST) for (const { slot } of ATTACH_SLOTS) for (const a of attachmentsFor(w, slot)) {
  const m = a.apply(w);
  if (!(m.magazineSize >= 1 && m.reloadTime > 0 && m.maxRange > 0 && m.baseSpreadDeg > 0)) ok(false, `${a.id} on ${w.id} gives sane numbers`);
}

// In a match: the server-side gun has them on.
const g = new Game();
const a = g.addPlayer('A', 2, 0, ['carbine', 'pistol'], undefined, undefined, [['reddot', 'suppressor', 'extmag'], ['', '', '']])!;
const b = g.addPlayer('B', 2, 1)!;
run(g, new Map(), 0.1);
ok(g.weapon(a).magazineSize === 12 && a.ammo[0] === 12, `spawns with a full extended mag (${a.ammo[0]})`);
ok(g.weapon(b).magazineSize === 8, 'the other player has a plain carbine');

// Suppressed shots: an enemy across the map neither hears nor sees them; one close by does.
place(a, 200, 500); place(b, 1490, 500);
const fire = emptyInput(0); fire.firePressed = true; fire.fireHeld = true;
g.step(new Map([[a.id, fire]]), 1 / 60);
let snap = snapshotFor(g, b.id);
ok(g.sounds.some((e) => e.k === 'shot' && e.src === a.id && e.sup === 1), 'the shot sound is marked suppressed');
ok(!snap.sounds.some((e) => e.k === 'shot' && e.src === a.id), 'a far enemy does not hear a suppressed shot');
ok(!snap.tracers.some((t) => t.shooter === a.id), 'a far enemy does not see a suppressed tracer');
ok(snapshotFor(g, a.id).tracers.some((t) => t.shooter === a.id), 'you still see your own tracer');
run(g, new Map(), 0.5);
place(b, 400, 560);
g.step(new Map([[a.id, fire]]), 1 / 60);
snap = snapshotFor(g, b.id);
ok(snap.sounds.some((e) => e.k === 'shot' && e.src === a.id), 'a nearby enemy hears a suppressed shot');

// Changing attachments mid-match applies from the next spawn.
g.setLoadout(a.id, ['carbine', 'pistol'], undefined, undefined, [['', '', 'fastmag'], ['', '', '']]);
ok(g.weapon(a).magazineSize === 12, 'still the old attachments until you respawn');

// Gun Game hands out plain guns.
const gg = new Game(generateHouse(5), 'gungame');
const ga = gg.addPlayer('A', 2, 0, ['carbine', 'pistol'], undefined, undefined, [['scope', 'suppressor', 'extmag'], ['', '', '']])!;
gg.addPlayer('B', 2, 1);
run(gg, new Map(), 0.1);
ok(!gg.weapon(ga).suppressed && gg.weapon(ga) === WEAPONS[gg.weapon(ga).id], 'Gun Game guns have no attachments');

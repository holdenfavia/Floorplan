/** Checks for the riot shield, crossbow and throwing knives. Run with: npm test */
import { Game, snapshotFor, type Player } from '../src/sim/game';
import { KNIFE_PICKUP, MELEE, PLAYER } from '../src/sim/tuning';
import { emptyInput } from '../src/sim/types';
import { WEAPONS, type WeaponId } from '../src/sim/weapons';
import { SILENT_RANGE } from '../src/sim/sound';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function place(p: Player, x: number, y: number, aim: number) { p.x = x; p.y = y; p.vx = p.vy = 0; p.aim = aim; }
function arm(g: Game, p: Player, guns: [WeaponId, WeaponId], index = 0) {
  p.loadout = [...guns]; p.weaponIndex = index; p.ammo = guns.map((id) => WEAPONS[id].magazineSize);
  p.equipLeft = 0; p.cooldown = 0; p.reloadLeft = 0; p.instability = 0; p.recoil = 0;
}
/** One tick where `p` pulls the trigger aiming at `aim`, then `secs` of standing still. */
function fire(g: Game, p: Player, aim: number, secs = 0, extra: Partial<ReturnType<typeof emptyInput>> = {}) {
  const i = { ...emptyInput(aim), firePressed: true, fireHeld: true, ...extra };
  g.step(new Map([[p.id, i]]), 1 / 60);
  for (let n = 0; n < secs * 60; n++) g.step(new Map([[p.id, emptyInput(aim)]]), 1 / 60);
}
function fresh() {
  const g = new Game();
  const a = g.addPlayer('A', 2, 0)!;
  const b = g.addPlayer('B', 2, 1)!;
  for (const p of g.players) p.protectedUntil = 0;
  return { g, a, b };
}

// ---------------------------------------------------------------- riot shield
{
  const { g, a, b } = fresh();
  place(a, 1000, 60, 0); place(b, 1200, 60, Math.PI); // b faces a with the shield up
  arm(g, a, ['carbine', 'pistol']); arm(g, b, ['shield', 'pistol']);
  fire(g, a, 0, 0.3);
  ok(b.health === 100, `a bullet into the front of the shield does nothing (health ${b.health})`);
  ok(g.tracers.some((t) => t.shield), 'the shot is marked as stopped on the shield (sparks)');
  b.aim = 0; // now b faces away
  arm(g, a, ['carbine', 'pistol']);
  fire(g, a, 0, 0.3);
  ok(b.health < 100, `a bullet in the back gets through (health ${b.health})`);
}
{
  const { g, a, b } = fresh();
  place(a, 1000, 60, 0); place(b, 1200, 60, Math.PI);
  arm(g, a, ['carbine', 'pistol']); arm(g, b, ['shield', 'pistol'], 1); // shield swapped away: pistol out
  fire(g, a, 0, 0.3);
  ok(b.health < 100, 'with the pistol out instead, the shield doesn\'t block');
}
{
  const { g, a, b } = fresh();
  place(a, 1000, 60, 0); place(b, 1200, 60, Math.PI);
  arm(g, a, ['shotgun', 'pistol']); arm(g, b, ['shield', 'pistol']);
  fire(g, a, 0, 0.3);
  ok(b.health === 100, `shotgun pellets stop on the shield too (health ${b.health})`);
}
{
  const { g, a, b } = fresh();
  const close = PLAYER.radius * 2 + MELEE.reach - 4;
  place(a, 1000, 60, 0); place(b, 1000 + close, 60, Math.PI);
  arm(g, a, ['carbine', 'pistol']); arm(g, b, ['shield', 'pistol']);
  g.step(new Map([[a.id, { ...emptyInput(0), meleePressed: true }]]), 1 / 60);
  ok(b.health === 100, 'a melee strike into the shield bounces off');
}
{
  const { g, a } = fresh();
  arm(g, a, ['shield', 'pistol']);
  place(a, 1000, 60, 0);
  const i = { ...emptyInput(0), moveX: 1 };
  for (let n = 0; n < 60; n++) g.step(new Map([[a.id, i]]), 1 / 60);
  const shieldSpeed = a.x - 1000;
  arm(g, a, ['carbine', 'pistol']); place(a, 1000, 60, 0);
  for (let n = 0; n < 60; n++) g.step(new Map([[a.id, i]]), 1 / 60);
  ok(shieldSpeed < (a.x - 1000) * 0.8, `walking with the shield is slow (${shieldSpeed.toFixed(0)} vs ${(a.x - 1000).toFixed(0)})`);
}

// ---------------------------------------------------------------- crossbow
{
  const { g, a, b } = fresh();
  place(a, 1000, 60, 0); place(b, 1450, 60, Math.PI);
  arm(g, a, ['crossbow', 'pistol']);
  fire(g, a, 0);
  ok(!b.alive, 'a crossbow bolt kills in one hit');
  const t = g.tracers.find((x) => x.shooter === a.id)!;
  ok(!!t && t.silent === true && t.proj === 'bolt', 'the shot is silent and drawn as a bolt');
  const shot = g.sounds.find((e) => e.k === 'shot' && e.src === a.id);
  ok(!!shot && shot.sil === 1, 'the shot sound is marked silent');
  ok(a.ammo[0] === 0, 'one bolt per load');
}
{
  // A third player far away who can't see the shooter neither hears nor sees the bolt.
  const g = new Game();
  const a = g.addPlayer('A', 3, 0)!;
  const b = g.addPlayer('B', 3, 1)!;
  const c = g.addPlayer('C', 3, 1)!;
  for (const p of g.players) p.protectedUntil = 0;
  place(a, 1000, 60, 0); place(b, 1400, 60, 0); place(c, 1000, 60 + SILENT_RANGE + 200, Math.PI / 2); // c looks away
  arm(g, a, ['crossbow', 'pistol']);
  fire(g, a, 0);
  const snap = snapshotFor(g, c.id);
  ok(!snap.sounds.some((e) => e.k === 'shot' && e.src === a.id), 'an enemy out of earshot doesn\'t hear the crossbow');
  ok(!snap.tracers.some((t) => t.shooter === a.id), 'and doesn\'t see the shot (no smoke puff)');
}

// ---------------------------------------------------------------- throwing knives
{
  const { g, a, b } = fresh();
  place(a, 1000, 60, 0); place(b, 1200, 60, Math.PI);
  arm(g, a, ['carbine', 'knives'], 1);
  fire(g, a, 0, 0.6);
  ok(b.health === 100 - WEAPONS.knives.damage, `a knife does ${WEAPONS.knives.damage} (health ${b.health})`);
  ok(a.ammo[1] === WEAPONS.knives.magazineSize - 1, 'one knife used');
  ok(g.knives.length === 1, 'the knife lands on the floor');
  const k = g.knives[0];
  ok(Math.hypot(k.x - b.x, k.y - b.y) < PLAYER.radius + 2, 'under the person it hit');
  // Reload does nothing.
  g.step(new Map([[a.id, { ...emptyInput(0), reloadPressed: true }]]), 1 / 60);
  ok(a.reloadLeft === 0, 'knives can\'t be reloaded');
  // Walk over it to pick it up.
  b.alive = false; // out of the way
  place(a, k.x - KNIFE_PICKUP.reach + 4, k.y, 0);
  g.step(new Map([[a.id, emptyInput(0)]]), 1 / 60);
  ok(g.knives.length === 0 && a.ammo[1] === WEAPONS.knives.magazineSize, 'walking over it picks it back up');
}
{
  const { g, a, b } = fresh();
  place(a, 600, 60, 0); place(b, 1500, 60, Math.PI);
  arm(g, a, ['carbine', 'knives'], 1);
  for (let n = 0; n < 5; n++) fire(g, a, 0, 0.6);
  ok(a.ammo[1] === 0 && g.knives.length === 4, 'four throws empty your hand, four knives on the floor');
  ok(b.health === 100, `out of range, the knives fall short (health ${b.health})`);
  ok(g.knives.every((k) => k.x - 600 <= WEAPONS.knives.maxRange + 1), 'they drop where their range runs out');
  g.startRound();
  ok(g.knives.length === 0, 'a new round clears the knives off the floor');
}

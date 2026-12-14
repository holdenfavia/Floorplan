/** Checks for destructible wooden cover: shots chip tables and crates until they break. Run with: npm test */
import { Game, snapshotFor, type Player } from '../src/sim/game';
import { WOOD, woodHealth } from '../src/sim/wood';
import { emptyInput, type InputState } from '../src/sim/types';
import type { Block } from '../src/sim/map';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function place(p: Player, x: number, y: number, aim: number) { p.x = x; p.y = y; p.vx = p.vy = 0; p.aim = aim; }
const inp = (o: Partial<InputState>) => ({ ...emptyInput(o.aimAngle ?? 0), ...o });
function tick(g: Game, ins: Map<number, InputState>, n = 1) { for (let i = 0; i < n; i++) g.step(ins, 1 / 60); }
function fresh(blocks: Block[]) {
  const g = new Game();
  const a = g.addPlayer('A', 2, 0)!;
  const b = g.addPlayer('B', 2, 1)!;
  for (const p of g.players) p.protectedUntil = 0;
  g.setMap({ ...g.map, blocks, doors: [] });
  return { g, a, b };
}
/** a fires one aimed shot down the screen, then waits for the gun to be ready (reloading if needed). */
function shoot(g: Game, a: Player, others: Map<number, InputState> = new Map()) {
  tick(g, new Map([...others, [a.id, inp({ aimAngle: Math.PI / 2, fireHeld: true, firePressed: true, steady: true })]]));
  tick(g, new Map([...others, [a.id, inp({ aimAngle: Math.PI / 2, steady: true })]]), 40);
  if (a.ammo[a.weaponIndex] <= 0) tick(g, new Map([...others, [a.id, inp({ aimAngle: Math.PI / 2, reloadPressed: true })]]), 200);
}

ok(woodHealth({ x: 0, y: 0, w: 10, h: 10, kind: 'low', name: 'dining table' }) === WOOD.medium, 'a dining table is wood');
ok(woodHealth({ x: 0, y: 0, w: 10, h: 10, kind: 'crate' }) === WOOD.heavy, 'a plain crate is wood');
ok(woodHealth({ x: 0, y: 0, w: 10, h: 10, kind: 'low', name: 'counter' }) === 0, 'a counter is not wood');
ok(woodHealth({ x: 0, y: 0, w: 10, h: 10, kind: 'crate', name: 'fridge' }) === 0, 'a fridge is not wood');
ok(woodHealth({ x: 0, y: 0, w: 10, h: 10, kind: 'wall' }) === 0, 'walls are not wood');

{ // A crate in the way gets chewed through, then you can see and shoot through where it was.
  const { g, a, b } = fresh([{ x: 970, y: 380, w: 60, h: 40, kind: 'crate', name: 'crate' }]);
  place(a, 1000, 150, Math.PI / 2);
  place(b, 1000, 600, -Math.PI / 2);
  ok(!g.canSee(a, b), 'the crate hides them');
  const id = g.map.blocks[0].id!;
  shoot(g, a);
  ok(g.woodHp[id] < WOOD.heavy && g.woodHp[id] > 0, `one shot chips the crate (${g.woodHp[id].toFixed(0)} left)`);
  ok(b.health === 100, 'the crate stopped the bullet');
  const snap = snapshotFor(g, a.id);
  ok(snap.wood?.[0] === id && snap.wood[1] === Math.ceil(g.woodHp[id]), 'browsers are told how chipped it is');
  let shots = 1;
  while (g.woodHp[id] > 0 && shots < 60) { shoot(g, a); shots++; }
  ok(g.woodHp[id] === 0 && shots > 8, `it breaks after ${shots} shots`);
  ok(g.map.blocks.length === 0 && g.smashed[0] === id, 'the broken crate is gone from the map');
  ok(g.sounds.some((e) => e.k === 'splinter'), 'it makes a splintering sound');
  ok(g.canSee(a, b), 'now you can see through where it was');
  shoot(g, a);
  ok(b.health < 100, 'and shoot through it');
  // Browsers follow along.
  const c = new Game();
  c.setMap(g.baseMap);
  c.syncWood([], snapshotFor(g, a.id).smashed ?? []);
  ok(c.map.blocks.length === 0 && c.mapVersion > 1, 'a browser removes the broken crate too');
  // New round: everything is whole again.
  g.repairWalls();
  ok(g.map.blocks.length === 1 && g.woodHp[id] === WOOD.heavy && g.smashed.length === 0, 'repairing the map puts the crate back');
  c.syncWood([], []);
  ok(c.map.blocks.length === 1, 'and browsers put it back too');
}
{ // A table only gets hit while someone is crouched behind it (otherwise shots fly over).
  const { g, a, b } = fresh([{ x: 940, y: 388, w: 120, h: 24, kind: 'low', name: 'dining table' }]);
  const id = g.map.blocks[0].id!;
  place(a, 1000, 100, Math.PI / 2);
  place(b, 1000, 430, -Math.PI / 2);
  shoot(g, a);
  ok(g.woodHp[id] === WOOD.medium && b.health < 100, 'standing behind it, the bullet goes over the table and hits you');
  b.health = 100;
  const crouched = new Map([[b.id, inp({ crouch: true, aimAngle: -Math.PI / 2 })]]);
  tick(g, crouched);
  let shots = 0;
  while (g.woodHp[id] > 0 && shots < 60) { shoot(g, a, crouched); shots++; }
  ok(b.health === 100 && shots > 4, `crouched behind it, the table soaks ${shots} shots and breaks`);
  ok(!g.hiddenByCover(a.x, a.y, b), 'with the table gone you are no longer hidden');
  shoot(g, a, crouched);
  ok(b.health < 100, 'and you get hit');
}
{ // Breaking a table next to a breached wall: both stay right in a browser that syncs late.
  const { g } = fresh([{ x: 100, y: 100, w: 60, h: 40, kind: 'crate' }, { x: 300, y: 100, w: 80, h: 30, kind: 'low', name: 'desk' }]);
  g.damageWood(1, 100);
  g.damageWood(0, 9999);
  ok(g.map.blocks.length === 1 && g.map.blocks[0].id === 1, 'breaking one block leaves the other');
  const snap = snapshotFor(g, -1);
  const c = new Game();
  c.setMap(g.baseMap);
  c.syncWood(snap.wood ?? [], snap.smashed ?? []);
  ok(c.woodHp[1] === g.woodHp[1] && c.map.blocks.length === 1, 'a browser gets the same damage and breaks');
}

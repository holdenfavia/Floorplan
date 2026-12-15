/** Checks for the shotgun buff: shells shred wooden cover and blow doors off their hinges up close. Run with: npm test */
import { Game, snapshotFor, type Player } from '../src/sim/game';
import { WOOD } from '../src/sim/wood';
import { DOOR_BLOW } from '../src/sim/tuning';
import { emptyInput, type InputState } from '../src/sim/types';
import type { Block, DoorDef } from '../src/sim/map';
import type { WeaponId } from '../src/sim/weapons';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function place(p: Player, x: number, y: number, aim: number) { p.x = x; p.y = y; p.vx = p.vy = 0; p.aim = aim; }
const inp = (o: Partial<InputState>) => ({ ...emptyInput(o.aimAngle ?? 0), ...o });
function tick(g: Game, ins: Map<number, InputState>, n = 1) { for (let i = 0; i < n; i++) g.step(ins, 1 / 60); }
function fresh(gun: WeaponId, blocks: Block[], doors: DoorDef[] = []) {
  const g = new Game();
  const a = g.addPlayer('A', 2, 0, [gun, 'pistol'])!;
  const b = g.addPlayer('B', 2, 1)!;
  for (const p of g.players) p.protectedUntil = 0;
  g.setMap({ ...g.map, blocks, doors });
  place(b, 100, 100, 0);
  return { g, a };
}
function shoot(g: Game, a: Player) {
  tick(g, new Map([[a.id, inp({ aimAngle: Math.PI / 2, fireHeld: true, firePressed: true, steady: true })]]));
  tick(g, new Map([[a.id, inp({ aimAngle: Math.PI / 2, steady: true })]]), 70);
}
// A wall across the screen at y 400 with a 48-wide door gap in it.
const wall = (): Block[] => [{ x: 600, y: 396, w: 376, h: 8, kind: 'wall' }, { x: 1024, y: 396, w: 376, h: 8, kind: 'wall' }];
const door: DoorDef = { x: 976, y: 396, w: 48, h: 8, startsOpen: false };

{ // A crate goes in a couple of pump shells; a rifle takes many more.
  const { g, a } = fresh('shotgun', [{ x: 970, y: 380, w: 60, h: 40, kind: 'crate', name: 'crate' }]);
  place(a, 1000, 250, Math.PI / 2);
  const id = g.map.blocks[0].id!;
  let shots = 0;
  while (g.woodHp[id] > 0 && shots < 20) { shoot(g, a); shots++; }
  ok(g.woodHp[id] === 0 && shots <= 2, `a heavy crate breaks after ${shots} pump shells`);
}
{ // A desk goes in one shell.
  const { g, a } = fresh('shotgun', [{ x: 970, y: 380, w: 60, h: 40, kind: 'crate', name: 'crate' }]);
  place(a, 1000, 250, Math.PI / 2);
  const id = g.map.blocks[0].id!;
  g.damageWood(id, WOOD.heavy - WOOD.medium);
  shoot(g, a);
  ok(g.woodHp[id] === 0, 'a table-sized amount of wood goes in one shell');
}
{ // Close shotgun blast: the door comes off its hinges and is thrown into the room.
  const { g, a } = fresh('shotgun', wall(), [door]);
  place(a, 1000, 260, Math.PI / 2);
  tick(g, new Map([[a.id, inp({ aimAngle: Math.PI / 2, fireHeld: true, firePressed: true, steady: true })]]));
  const crash = g.sounds.some((e) => e.k === 'splinter');
  const d = g.doors[0];
  ok(d.broken && !!d.flung, 'a close pump shell blows the door off');
  ok(!!d.flung && Math.abs(d.flung.a - Math.PI / 2) < 0.01, 'it falls into the room, away from the shooter');
  ok(g.blasts.some((b) => b.kind === 'doorblow'), 'there is a door-blow effect');
  ok(crash, 'with a splintering crash');
  const s = snapshotFor(g, a.id);
  ok(s.broken[0] && s.flung?.[0] === 0 && s.flung.length === 4, 'browsers are told how it fell');
}
{ // Too far away: the pellets just thud into it.
  const { g, a } = fresh('shotgun', wall(), [door]);
  place(a, 1000, 400 - 4 - DOOR_BLOW.range - 60, Math.PI / 2);
  shoot(g, a);
  ok(!g.doors[0].broken, 'from across the room the door holds');
}
{ // Rifles can't do it.
  const { g, a } = fresh('carbine', wall(), [door]);
  place(a, 1000, 300, Math.PI / 2);
  for (let i = 0; i < 5; i++) shoot(g, a);
  ok(!g.doors[0].broken, 'a carbine does not blow doors off');
}
{ // The slug and an open door's slab work too.
  const { g, a } = fresh('slug', wall(), [door]);
  place(a, 1000, 280, Math.PI / 2);
  shoot(g, a);
  ok(g.doors[0].broken, 'a slug blows a door off up close');
}

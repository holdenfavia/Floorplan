/** Checks for crouching (C) behind low cover: slower, hidden, bullets hit the cover. Run with: npm test */
import { Game, type Player } from '../src/sim/game';
import { PLAYER } from '../src/sim/tuning';
import { emptyInput, type InputState } from '../src/sim/types';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function place(p: Player, x: number, y: number, aim: number) { p.x = x; p.y = y; p.vx = p.vy = 0; p.aim = aim; }
function fresh() {
  const g = new Game();
  const a = g.addPlayer('A', 2, 0)!;
  const b = g.addPlayer('B', 2, 1)!;
  for (const p of g.players) p.protectedUntil = 0;
  // A clear test floor with one counter (low cover) in the middle, 120 wide and 24 deep.
  g.setMap({ ...g.map, blocks: [{ x: 940, y: 388, w: 120, h: 24, kind: 'low', name: 'counter' }], doors: [] });
  return { g, a, b };
}
const inp = (o: Partial<InputState>) => ({ ...emptyInput(o.aimAngle ?? 0), ...o });
function tick(g: Game, ins: Map<number, InputState>, n = 1) { for (let i = 0; i < n; i++) g.step(ins, 1 / 60); }

{ // Speed
  const { g, a } = fresh();
  place(a, 300, 300, 0);
  tick(g, new Map([[a.id, inp({ moveX: 1, crouch: true })]]), 60);
  ok(a.crouch, 'C sets you crouched');
  ok(Math.abs(Math.hypot(a.vx, a.vy) - PLAYER.moveSpeed * PLAYER.crouchMoveMultiplier) < 2, `crouched you walk at half speed (${Math.hypot(a.vx, a.vy).toFixed(0)})`);
}
{ // Hidden and safe behind the counter
  const { g, a, b } = fresh();
  place(b, 1000, 430, -Math.PI / 2); // just below the counter
  place(a, 1000, 100, Math.PI / 2); // well above it, aiming down at b
  const hold = (bc: boolean, fire = false) => new Map([[b.id, inp({ crouch: bc, aimAngle: -Math.PI / 2 })], [a.id, inp({ aimAngle: Math.PI / 2, fireHeld: fire, firePressed: fire })]]);
  tick(g, hold(false));
  ok(g.canSee(a, b), 'standing behind a counter, you can be seen over it');
  tick(g, hold(true));
  ok(!g.canSee(a, b), 'crouched behind it, you are hidden');
  const hp = b.health;
  for (let i = 0; i < 20; i++) { tick(g, hold(true, true)); tick(g, hold(true), 20); }
  ok(b.health === hp, `bullets hit the counter, not you (health ${b.health})`);
  place(a, 1000, 372, Math.PI / 2); // walk right up to the counter: you look straight over it
  ok(g.canSee(a, b), 'right up at the counter, you see them anyway');
  place(a, 1000, 100, Math.PI / 2);
  // b's own shots hit the counter while crouched
  const ahp = a.health;
  for (let i = 0; i < 10; i++) { tick(g, new Map([[b.id, inp({ crouch: true, aimAngle: -Math.PI / 2, fireHeld: true, firePressed: true })]])); tick(g, hold(true), 20); }
  ok(a.health === ahp, 'your own shots hit the cover while you are crouched');
  for (let i = 0; i < 10; i++) { tick(g, new Map([[b.id, inp({ crouch: false, aimAngle: -Math.PI / 2, fireHeld: true, firePressed: true })]])); tick(g, new Map([[b.id, inp({ aimAngle: -Math.PI / 2 })]]), 20); }
  ok(a.health < ahp, 'stand up and you can shoot over it');
}
{ // Standing behind the counter, bullets go over it and hit you
  const { g, a, b } = fresh();
  place(b, 1000, 430, -Math.PI / 2);
  place(a, 1000, 100, Math.PI / 2);
  for (let i = 0; i < 5; i++) { tick(g, new Map([[a.id, inp({ aimAngle: Math.PI / 2, fireHeld: true, firePressed: true })]])); tick(g, new Map([[a.id, inp({ aimAngle: Math.PI / 2 })]]), 20); }
  ok(b.health < 100, 'standing behind it, you still get shot');
}
{ // Not near cover: crouching hides nothing
  const { g, a, b } = fresh();
  place(b, 1000, 600, -Math.PI / 2); // far below the counter
  place(a, 1000, 100, Math.PI / 2);
  tick(g, new Map([[b.id, inp({ crouch: true })]]));
  ok(g.canSee(a, b), 'crouched far from the cover, you are still seen');
}
{ // Out past the end of the counter
  const { g, a, b } = fresh();
  place(b, 1080, 430, 0);
  place(a, 1000, 100, Math.PI / 2);
  tick(g, new Map([[b.id, inp({ crouch: true })]]));
  ok(g.canSee(a, b), 'sticking out past the end of the cover gives you away');
}
{ // Dead players stand back up
  const { g, b } = fresh();
  tick(g, new Map([[b.id, inp({ crouch: true })]]));
  b.alive = false; tick(g, new Map([[b.id, inp({ crouch: true })]]));
  ok(!b.crouch, 'going down clears crouch');
}

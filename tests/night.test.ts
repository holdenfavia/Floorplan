/** Checks for night maps: dark indoors, flashlights, window light, muzzle flashes. Run with: npm test */
import { Game, snapshotFor, type Player } from '../src/sim/game';
import { generateMap, ENV_LIST } from '../src/sim/environments';
import { NIGHT, nightRound, outdoorsAt, windowLights, windowPool, inConvex } from '../src/sim/night';
import { emptyInput, type InputState } from '../src/sim/types';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function place(p: Player, x: number, y: number, aim: number) { p.x = x; p.y = y; p.vx = p.vy = 0; p.aim = aim; }
/** An empty room (all indoors) with one window in its north wall at x 900-1000. */
function fresh(night = true) {
  const g = new Game();
  const a = g.addPlayer('A', 2, 0)!;
  const b = g.addPlayer('B', 2, 1)!;
  for (const p of g.players) p.protectedUntil = 0;
  g.setMap({
    ...g.map, night, doors: [], rooms: [],
    indoor: [{ x: 0, y: 100, w: 2000, h: 1000 }],
    blocks: [
      { x: 0, y: 84, w: 900, h: 16, kind: 'wall' }, { x: 1000, y: 84, w: 1000, h: 16, kind: 'wall' },
      { x: 900, y: 84, w: 100, h: 16, kind: 'window', name: 'window' },
    ],
  });
  return { g, a, b };
}
const inp = (o: Partial<InputState>) => ({ ...emptyInput(o.aimAngle ?? 0), ...o });

{ // Day: nothing changes
  const { g, a, b } = fresh(false);
  place(a, 300, 600, 0); place(b, 800, 600, Math.PI); b.light = false;
  ok(g.canSee(a, b), 'day: you see an enemy across the room');
}
{ // Night, both lights off: across a dark room you can't see them
  const { g, a, b } = fresh();
  a.light = false; b.light = false;
  place(a, 300, 600, 0); place(b, 800, 600, Math.PI);
  ok(!g.canSee(a, b), 'night: lights off, an enemy across a dark room is hidden');
  ok(!snapshotFor(g, a.id).players.some((p) => p.id === b.id), 'night: and the server does not send them');
  place(b, 300 + NIGHT.closeSight - 10, 600, Math.PI);
  ok(g.canSee(a, b), 'night: right up close you make them out');
}
{ // Your flashlight shows them; theirs gives them away
  const { g, a, b } = fresh();
  place(a, 300, 600, 0); place(b, 800, 600, Math.PI / 2); // b looks away
  a.light = true; b.light = false;
  ok(g.canSee(a, b), 'night: they are in your flashlight beam');
  a.aim = 0.8; // a looks off to the side: beam misses b, but b is still in a's view cone
  ok(!g.canSee(a, b), 'night: point your light away and they fade into the dark');
  b.light = true;
  ok(g.canSee(a, b), "night: their own flashlight gives them away");
  ok(g.canSee(b, a) === false || g.inBeam(b, a.x, a.y) || a.light, 'night: (sanity) b sees a only if lit');
}
{ // Window light and muzzle flash
  const { g, a, b } = fresh();
  a.light = false; b.light = false;
  place(a, 950, 700, -Math.PI / 2); place(b, 950, 160, Math.PI / 2); // b stands in the light under the window
  ok(windowLights(g.map).length === 1, 'the window lets light in');
  ok(g.canSee(a, b), 'night: someone standing in window light can be seen');
  place(b, 1300, 400, Math.PI); a.aim = Math.atan2(400 - 700, 1300 - 950);
  ok(!g.canSee(a, b), 'night: step out of it and they are gone');
  // b fires: the muzzle flash shows them for a moment
  const ins = new Map([[b.id, inp({ aimAngle: Math.PI, fireHeld: true, firePressed: true, light: false })], [a.id, inp({ aimAngle: a.aim, light: false })]]);
  g.step(ins, 1 / 60);
  ok(g.canSee(a, b), 'night: a muzzle flash lights up the shooter');
  for (let i = 0; i < 40; i++) g.step(new Map([[a.id, inp({ aimAngle: a.aim, light: false })], [b.id, inp({ aimAngle: Math.PI, light: false })]]), 1 / 60);
  ok(!g.canSee(a, b), 'night: and then they are dark again');
}
{ // L toggles the light through input; bots keep theirs on
  const { g, a } = fresh();
  g.step(new Map([[a.id, inp({ light: false })]]), 1 / 60);
  ok(!a.light, 'input light:false turns your flashlight off');
  g.step(new Map([[a.id, inp({})]]), 1 / 60);
  ok(a.light, 'leaving it out (bots) keeps the light on');
}
{ // Generated maps: windows light rooms, outside is moonlit
  let lit = 0;
  for (const e of ENV_LIST) {
    const m = generateMap(e.id, 777);
    const ls = windowLights(m);
    lit += ls.length;
    const inside = ls.every((l) => { const p = windowPool(l); const c = { x: (p[0].x + p[2].x) / 2, y: (p[0].y + p[2].y) / 2 }; return !outdoorsAt(m, c.x, c.y) && inConvex(p, c.x, c.y); });
    ok(inside, `${e.name}: ${ls.length} windows shine into rooms, not outside`);
  }
  ok(lit > 20, `window light on the generated maps (${lit} windows)`);
  ok(outdoorsAt(generateMap('house', 1), 5, 5), 'the yard is outdoors (moonlit)');
}
ok(nightRound('night') && !nightRound('day'), 'Night is always night, Day never');
let n = 0; for (let i = 0; i < 400; i++) if (nightRound('mixed')) n++;
ok(n > 120 && n < 280, `Mixed is night about half the time (${n}/400)`);
{ // An enemy you can't see whose flashlight shines into your view: you get the beam, not them
  const { g, a, b } = fresh();
  // A wall between them, with a gap further along that b's beam shines through
  g.setMap({ ...g.map, blocks: [...g.map.blocks, { x: 600, y: 300, w: 20, h: 400, kind: 'wall' }] });
  a.light = false; b.light = true;
  place(a, 400, 500, -Math.PI / 4); // looking up and right, past the wall's top end
  place(b, 800, 500, -Math.PI * 0.75); // behind the wall, shining up and left over it
  ok(!g.canSee(a, b), 'beam: the enemy behind the wall is hidden');
  const snap = snapshotFor(g, a.id);
  ok(!snap.players.some((p) => p.id === b.id), 'beam: the server does not send them');
  ok((snap.beams ?? []).length === 1, 'beam: but it sends their beam, which shines into your view');
  b.aim = Math.PI / 4; // pointing away, down and right
  ok((snapshotFor(g, a.id).beams ?? []).length === 0, 'beam: shining away from your view, you get nothing');
  b.light = false; b.aim = -Math.PI * 0.75;
  ok((snapshotFor(g, a.id).beams ?? []).length === 0, 'beam: light off, nothing');
}

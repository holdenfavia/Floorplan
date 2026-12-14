/** Checks for custom maps from the map editor (share codes and building the playable map), run with: npm test */
import { blankMap, buildMap, decodeMap, encodeMap, mapFromCode, Paint, PROPS, type CustomMap } from '../src/sim/custommap';
import { Game } from '../src/sim/game';
import { allReachable } from '../src/sim/genkit';
import { MODE_LIST } from '../src/sim/modes';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

/** A little two-room building in the middle of a small map. */
function sample(): CustomMap {
  const m = blankMap();
  m.name = 'Test house';
  m.style = 'office';
  m.outdoor = 'grass';
  const set = (x: number, y: number, p: number) => { m.cells[y * m.cols + x] = p; };
  // Outside walls of a building x 30..70, y 16..48, with a thin wall down the middle at x 50.
  for (let x = 30; x <= 70; x++) { set(x, 16, Paint.Wall); set(x, 48, Paint.Wall); }
  for (let y = 16; y <= 48; y++) { set(30, y, Paint.Wall); set(70, y, Paint.Wall); set(50, y, Paint.Thin); }
  for (let x = 36; x < 44; x++) set(x, 48, Paint.Window);
  for (let x = 40; x < 46; x++) for (let y = 30; y < 32; y++) set(x, y, Paint.Low);
  set(60, 25, Paint.Tall); set(61, 25, Paint.Tall);
  m.rooms.push({ x: 30, y: 16, w: 21, h: 33, type: 'office' }, { x: 50, y: 16, w: 21, h: 33, type: 'meeting' });
  m.doors.push({ x: 30, y: 30, vertical: true, open: false }, { x: 70, y: 22, vertical: true, open: true }, { x: 50, y: 36, vertical: true, open: false });
  m.props.push({ prop: PROPS.findIndex((p) => p.name === 'sofa'), x: 34, y: 20, turned: false });
  m.props.push({ prop: PROPS.findIndex((p) => p.name === 'car'), x: 10, y: 10, turned: true });
  return m;
}

{
  const m = sample();
  const code = encodeMap(m);
  const back = decodeMap(code);
  ok(typeof back !== 'string', 'a share code turns back into a map');
  if (typeof back !== 'string') {
    ok(back.name === m.name && back.style === m.style && back.outdoor === m.outdoor && back.cols === m.cols, 'name, size and look survive the code');
    ok(back.cells.every((c, i) => c === m.cells[i]), 'every painted cell survives the code');
    ok(JSON.stringify([back.rooms, back.doors, back.props, back.spawns]) === JSON.stringify([m.rooms, m.doors, m.props, m.spawns]), 'rooms, doors, furniture and spawns survive the code');
    ok(encodeMap(back) === code, 'the same map always gives the same code');
  }
  ok(code.length < 600, `the code is short enough to paste (${code.length} characters)`);
  ok(typeof decodeMap('hello') === 'string' && typeof decodeMap(code.slice(0, 30)) === 'string' && typeof decodeMap(code.slice(0, -9) + '!!!!!!!!!') === 'string', 'broken codes give an error, not a crash');
}

{
  const map = buildMap(sample());
  ok(map.width === 1600 && map.height === 1024, 'the map is 16 px a cell');
  const thin = map.blocks.filter((b) => b.breakable);
  ok(thin.length >= 1 && thin.every((b) => b.w === 16), 'thin walls are breakable, one cell thick');
  ok(map.blocks.some((b) => b.kind === 'window') && map.blocks.some((b) => b.kind === 'low') && map.blocks.some((b) => b.name === 'sofa'), 'windows, low cover and furniture are built');
  const door = map.doors[0];
  ok(!map.blocks.some((b) => b.kind === 'wall' && b.x < door.x + door.w && door.x < b.x + b.w && b.y < door.y + door.h && door.y < b.y + b.h), 'doors cut their gap out of the wall');
  ok(map.blocks.filter((b) => b.kind === 'wall' && !b.breakable).length < 20, 'walls are merged into a few long blocks');
  const border = map.blocks.filter((b) => b.kind === 'wall' && (b.x === 0 || b.y === 0 || b.x + b.w === map.width || b.y + b.h === map.height));
  ok(border.length === 4 && border.every((b) => !b.exterior && !b.breakable), 'the map border can never be blown through');
  ok(map.blocks.some((b) => b.exterior && !b.breakable), 'drawn walls are outside walls (shaped charges only)');
  const sides = map.doors.map((d) => ({ x: d.x - 26, y: d.y + d.h / 2 }));
  ok(allReachable(map, [...map.spawns, ...sides]), 'both spawns and the doors can be reached');
  ok(Math.abs(map.spawns[0].angle) < 0.01, 'Blue starts facing the middle of the map');
}

{
  let fine = true;
  for (const m of [sample(), blankMap()]) {
    for (const mode of MODE_LIST.map((x) => x.id)) {
      try {
        const g = new Game(buildMap(m), mode);
        g.addPlayer('A', 2, 0); g.addPlayer('B', 2, 1);
        g.resetMatch();
        for (let i = 0; i < 60; i++) g.step(new Map(), 1 / 60);
      } catch (e) { fine = false; console.log(mode, e); }
    }
  }
  ok(fine, 'every mode starts on a custom map, even one with no rooms drawn');
}

{
  const m = sample();
  m.spawns[0] = { x: 30.5, y: 20.5 }; // inside the wall
  ok(typeof mapFromCode(encodeMap(m)) === 'string', 'the server refuses a map with a spawn inside a wall');
  ok(typeof mapFromCode(encodeMap(sample())) !== 'string', 'the server accepts a good map');
}

/** Checks for moderator tools (key check, commands, whole-map chaos), run with: npm test */
import { isModKey, matchName, parseModCommand } from '../src/sim/mod';
import { Game } from '../src/sim/game';
import { generateMap } from '../src/sim/environments';
import { punchable } from '../src/sim/breach';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

ok(isModKey('s3cret-key', 's3cret-key'), 'the right key works');
ok(!isModKey('s3cret-kez', 's3cret-key') && !isModKey('', 's3cret-key') && !isModKey(42, 's3cret-key'), 'wrong, empty or odd keys fail');
ok(!isModKey('anything', undefined) && !isModKey('', ''), 'no key on the server: nobody is a moderator');

ok(parseModCommand('hello') === null, 'plain chat is not a command');
const k = parseModCommand('/KICK  Sam Two');
ok(k?.cmd === 'kick' && 'who' in k && k.who === 'Sam Two', '/kick reads the whole name');
const g = parseModCommand('/goto 4x7');
ok(g?.cmd === 'goto' && 'code' in g && g.code === '47', '/goto keeps the digits');
ok(parseModCommand('/hotbox')?.cmd === 'hotbox' && parseModCommand('/chaos')?.cmd === 'chaos', 'fun commands');
ok(parseModCommand('/dance')?.cmd === 'unknown', 'unknown command');

const people = [{ name: 'Sam' }, { name: 'Sam 2' }, { name: 'Alex' }];
ok(matchName(people, 'sam') === people[0], 'exact name wins over a longer one');
ok(matchName(people, 'al') === people[2], 'unique start of a name');
ok(typeof matchName(people, 'Bo') === 'string' && typeof matchName([{ name: 'Sammy' }, { name: 'Samuel' }], 'sam') === 'string', 'no match or two matches: a reason');

const game = new Game(generateMap('house', 7));
const p = game.addPlayer('A')!;
ok(!!p, 'a player in the match');
const doors = game.doors.length;
ok(game.modBreakDoors() === doors && game.doors.every((d) => d.broken), `every door blown off (${doors})`);
const panes = game.modBreakWindows();
ok(panes > 0 && !game.map.blocks.some(punchable), `every window smashed (${panes})`);
const walls = game.modBreakWalls();
ok(walls > 0 && !game.map.blocks.some((b) => b.kind === 'wall' && (b.breakable || b.exterior)), `every breakable and outside wall gone (${walls} walls, ${game.breaches.length} holes)`);
ok(game.map.blocks.some((b) => b.kind === 'wall'), 'the map edge is still there');
const clouds = game.modHotbox();
for (let i = 0; i < 120; i++) game.step(new Map(), 1 / 60);
ok(clouds > 20 && game.smokes().length === clouds, `hotbox smoke everywhere (${clouds} clouds)`);
// The server has to keep up with all that smoke: a second of 60 ticks plus sight checks stays quick.
const t0 = performance.now();
for (let i = 0; i < 60; i++) { game.step(new Map(), 1 / 60); game.canSeePoint(p, game.map.width / 2, game.map.height / 2); }
const ms = performance.now() - t0;
ok(ms < 500, `a second of hotbox takes ${ms.toFixed(0)} ms to simulate`);

/** Stress test: runs the server's per-tick work for one lobby and times each part. */
import { Game, snapshotFor } from '../src/sim/game';
import { generateMap, type MapSize } from '../src/sim/environments';
import { LastStand } from '../src/sim/laststand';
import { KillcamRecorder, killcamFrame, newKillcamState, updateKillcam } from '../src/sim/killcam';
import { emptyInput, type InputState } from '../src/sim/types';
import type { EnvId } from '../src/sim/map';
import type { ModeId } from '../src/sim/modes';

const TICK = 1 / 60;
function run(env: EnvId, size: MapSize, night: boolean, humans: number, mode: ModeId, seconds = 20) {
  const map = generateMap(env, 12345, size);
  map.night = night;
  const game = new Game(map, mode);
  const per = mode === 'laststand' ? 32 : Math.ceil(humans / 2);
  const ids: number[] = [];
  for (let i = 0; i < humans; i++) { const p = game.addPlayer('P' + i, per, mode === 'laststand' ? 0 : i % 2)!; ids.push(p.id); }
  game.resetMatch();
  if (mode === 'laststand') new LastStand(game);
  const rec = new KillcamRecorder();
  const kc = ids.map(() => newKillcamState());
  let rng = 1;
  const rand = () => ((rng = (rng * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const dir = ids.map(() => ({ mx: 0, my: 0, a: 0 }));
  const t = { step: 0, snap: 0, json: 0, rec: 0, kc: 0 };
  let bytes = 0, sends = 0, maxTick = 0, ticks = 0, maxBytes = 0;
  const N = seconds * 60;
  for (let k = 0; k < N; k++) {
    const t0 = performance.now();
    const inputs = new Map<number, InputState>();
    ids.forEach((id, i) => {
      if (k % 30 === 0) dir[i] = { mx: rand() * 2 - 1, my: rand() * 2 - 1, a: rand() * Math.PI * 2 };
      inputs.set(id, { ...emptyInput(dir[i].a), moveX: dir[i].mx, moveY: dir[i].my, fireHeld: rand() < 0.3, firePressed: rand() < 0.05, light: true, reloadPressed: rand() < 0.01 });
    });
    let a = performance.now();
    game.step(inputs, TICK);
    t.step += performance.now() - a;
    a = performance.now();
    ids.forEach((id, i) => { const p = game.players.find((q) => q.id === id); if (p) updateKillcam(game, p, kc[i], rec, false); });
    t.kc += performance.now() - a;
    if (k % 2 === 0) {
      a = performance.now(); rec.record(game); t.rec += performance.now() - a;
      for (let i = 0; i < ids.length; i++) {
        const p = game.players.find((q) => q.id === ids[i]);
        a = performance.now();
        const killcam = p ? killcamFrame(game, p, kc[i], rec) : undefined;
        const s = { ...snapshotFor(game, ids[i]), killcam };
        const b = performance.now(); t.snap += b - a;
        const str = JSON.stringify(s); t.json += performance.now() - b;
        bytes += str.length; sends++; maxBytes = Math.max(maxBytes, str.length);
      }
    }
    const dt = performance.now() - t0; maxTick = Math.max(maxTick, dt); ticks++;
  }
  const ms = (v: number) => (v / ticks).toFixed(2);
  const total = t.step + t.snap + t.json + t.rec + t.kc;
  console.log(`${env.padEnd(9)} ${size.padEnd(8)} ${night ? 'night' : 'day  '} ${mode.padEnd(10)} humans=${String(humans).padStart(2)} players=${String(game.players.length).padStart(2)} blocks=${String(map.blocks.length).padStart(4)} | per tick ms: total ${ms(total)} (step ${ms(t.step)}, snapshots ${ms(t.snap)}, json ${ms(t.json)}, killcam rec ${ms(t.rec)}) worst ${maxTick.toFixed(1)} | budget used ${(total / ticks / 16.67 * 100).toFixed(0)}% | snapshot avg ${(bytes / sends / 1024).toFixed(1)} KB max ${(maxBytes / 1024).toFixed(1)} KB | per player ${(bytes / sends * 30 / 1024).toFixed(0)} KB/s`);
}

const args = process.argv.slice(2);
if (args[0] === 'one') run(args[1] as EnvId, args[2] as MapSize, args[3] === 'night', Number(args[4]), args[5] as ModeId);
else {
  for (const [env, size, night, n, mode] of [
    ['house', 'average', false, 4, 'elimination'],
    ['house', 'average', true, 4, 'elimination'],
    ['house', 'gigantic', false, 4, 'elimination'],
    ['house', 'gigantic', true, 4, 'elimination'],
    ['compound', 'gigantic', true, 4, 'elimination'],
    ['warehouse', 'gigantic', true, 4, 'elimination'],
    ['office', 'gigantic', true, 4, 'elimination'],
    ['house', 'gigantic', true, 16, 'elimination'],
    ['compound', 'gigantic', true, 16, 'gungame'],
    ['house', 'average', false, 4, 'laststand'],
    ['house', 'gigantic', true, 4, 'laststand'],
  ] as const) run(env, size, night, n, mode);
}

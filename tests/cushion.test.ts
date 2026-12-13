/** Checks the Movement cushion setting (snappy vs fluid starts and stops), run with: npm test */
import { Game } from '../src/sim/game';
import { CUSHION, cushionAcceleration, PLAYER } from '../src/sim/tuning';
import { emptyInput } from '../src/sim/types';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

/** Seconds of walking east until the player reaches 95% of full speed, then seconds to stop again. */
function timing(cushion: number): { start: number; stop: number } {
  const g = new Game();
  const p = g.addPlayer('A', 2, 0)!;
  g.addPlayer('B', 2, 1);
  g.setCushion(p.id, cushion);
  for (let i = 0; i < 30; i++) g.step(new Map([[p.id, emptyInput(0)]]), 1 / 60); // settle at the spawn
  const step = (moveX: number) => { const i = emptyInput(0); i.moveX = moveX; g.step(new Map([[p.id, i]]), 1 / 60); };
  let start = 0, stop = 0;
  while (Math.hypot(p.vx, p.vy) < PLAYER.moveSpeed * 0.95 && start < 3) { step(1); start += 1 / 60; }
  while (Math.hypot(p.vx, p.vy) > 1 && stop < 3) { step(0); stop += 1 / 60; }
  return { start, stop };
}

const snappy = timing(0), middle = timing(CUSHION.default), fluid = timing(100);
ok(snappy.start <= 0.05 && snappy.stop <= 0.05, `snappy (0) starts and stops almost at once (${snappy.start.toFixed(2)}s / ${snappy.stop.toFixed(2)}s)`);
ok(fluid.start > 0.4 && fluid.stop > 0.4, `fluid (100) takes about half a second (${fluid.start.toFixed(2)}s / ${fluid.stop.toFixed(2)}s)`);
ok(snappy.start < middle.start && middle.start < fluid.start, 'more cushion = slower to reach full speed');
ok(Math.abs(cushionAcceleration(CUSHION.default) - PLAYER.acceleration) < 60, `the default feels like before (${Math.round(cushionAcceleration(CUSHION.default))} vs ${PLAYER.acceleration})`);
const g = new Game();
const p = g.addPlayer('A', 2, 0)!;
g.setCushion(p.id, 999);
ok(p.cushion === 100, 'out-of-range values are clamped to 0-100');

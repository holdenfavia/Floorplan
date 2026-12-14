/** Checks that a bumpy connection doesn't rubber-band you: inputs that arrive late or bunched up must
 *  still each be used exactly once, so the server ends up where your screen already shows you.
 *  Run with: npm test */
import { Game, snapshotFor } from '../src/sim/game';
import { InputQueue } from '../src/sim/inputqueue';
import type { Snapshot } from '../src/sim/protocol';
import { emptyInput, type InputState } from '../src/sim/types';
import { Predictor } from '../src/client/predict';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

const TICK = 1 / 60;

/** Same every run: a tiny seeded random. */
function rng(seed: number): () => number {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
}

/** Walks a figure around the house for `ticks`, on a connection that sometimes stalls (like Wi-Fi or a
 *  busy phone network). Returns how much your screen had to be corrected. */
function play(spikeChance: number, spikeTicks: number, seed: number) {
  const server = new Game();
  const me = server.addPlayer('A', 2, 0)!;
  server.addPlayer('B', 2, 1);
  const client = new Game();
  client.setMap(server.map);
  const predictor = new Predictor();
  const queue = new InputQueue();
  const rand = rng(seed);
  const toServer: { at: number; input: InputState }[] = [];
  const toClient: { at: number; s: Snapshot }[] = [];
  let lastUp = 0, lastDown = 0; // TCP keeps order: a stalled message holds up the ones behind it
  const lag = () => 4 + (rand() < spikeChance ? Math.round(rand() * spikeTicks) : 0);

  let worst = 0, total = 0, snaps = 0, bumps = 0;
  for (let t = 0; t < 1200; t++) {
    while (toClient.length && toClient[0].at <= t) {
      const s = toClient.shift()!.s;
      const before = predictor.me ? { x: predictor.me.x, y: predictor.me.y } : null;
      predictor.reconcile(client, s, me.id, TICK);
      if (before && predictor.me) {
        const jump = Math.hypot(before.x - predictor.me.x, before.y - predictor.me.y);
        worst = Math.max(worst, jump); total += jump; snaps++;
        if (jump > 1) bumps++;
      }
    }
    client.time = server.time;
    if (predictor.me) {
      // Walk in a slowly turning circle, so every lost or doubled step shows up as an error.
      const i = emptyInput(0);
      const a = t / 90;
      i.moveX = Math.cos(a); i.moveY = Math.sin(a);
      const sent = predictor.step(client, i, TICK);
      lastUp = Math.max(lastUp, t + lag());
      toServer.push({ at: lastUp, input: JSON.parse(JSON.stringify(sent)) });
    }
    while (toServer.length && toServer[0].at <= t) queue.push(toServer.shift()!.input);
    const use = queue.take();
    if (use.length === 2) server.catchUp(me, use[0], TICK);
    server.step(new Map(use.length ? [[me.id, use[use.length - 1]]] : []), TICK, use.length ? undefined : new Set([me.id]));
    if (t % 2 === 0) {
      lastDown = Math.max(lastDown, t + lag());
      toClient.push({ at: lastDown, s: JSON.parse(JSON.stringify({ ...snapshotFor(server, me.id), ack: queue.ack })) });
    }
  }
  return { worst, avg: total / Math.max(snaps, 1), bumps, snaps };
}

const smooth = play(0, 0, 1);
ok(smooth.worst < 0.5, `steady connection: no corrections (largest ${smooth.worst.toFixed(2)} units)`);

const bumpy = play(0.08, 12, 7);
ok(bumpy.worst < 0.5, `bumpy connection (8% of messages up to 200 ms late): no snap backs (largest ${bumpy.worst.toFixed(2)} units, ${bumpy.bumps} of ${bumpy.snaps} updates)`);

const awful = play(0.25, 25, 3);
ok(awful.worst < 0.5, `awful connection (25% of messages up to 400 ms late): still no snap backs (largest ${awful.worst.toFixed(2)} units)`);

// Nobody can move faster than normal by flooding the server with inputs.
{
  const q = new InputQueue();
  for (let i = 1; i <= 200; i++) q.push({ ...emptyInput(0), seq: i });
  let used = 0;
  for (let t = 0; t < 60; t++) used += q.take().length;
  ok(used <= 60 + 1, `sending extra inputs doesn't speed you up (${used} used in 60 ticks)`);
}
// After a stall, the late inputs are used up quickly instead of adding delay for good.
{
  const q = new InputQueue();
  let seq = 0, t = 0;
  for (; t < 30; t++) q.take(); // 30 ticks with nothing (stalled), then it all arrives at once
  for (let i = 0; i < 20; i++) q.push({ ...emptyInput(0), seq: ++seq });
  for (; t < 60; t++) { q.push({ ...emptyInput(0), seq: ++seq }); q.take(); }
  ok(q.length <= 2, `a burst after a stall is caught up within half a second (${q.length} still waiting)`);
}

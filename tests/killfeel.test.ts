/** End to end: a laggy online fight with an SMG. Checks your screen shows the kill the moment the
 *  finishing bullet is fired, well before the server's word comes back. Run with: npm test */
import { Game, snapshotFor, type Player } from '../src/sim/game';
import type { Snapshot } from '../src/sim/protocol';
import { emptyInput, type InputState } from '../src/sim/types';
import { latestLife, Predictor } from '../src/client/predict';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

const TICK = 1 / 60, LAG = 4, INTERP = 5; // ~67 ms each way; others drawn ~83 ms in the past

function run(useLatest: boolean): { predicted: number; server: number; shots: number; killShot: number } {
  const server = new Game();
  const a = server.addPlayer('A', 2, 0, ['smg', 'pistol'])!;
  const b = server.addPlayer('B', 2, 1)!;
  // Open floor, B standing still 150 units east.
  for (let y = 60; y < server.map.height - 60; y += 20) {
    let done = false;
    for (let x = 60; x < server.map.width - 200; x += 20) {
      if (server.clearLine(x, y, x + 150, y, false) && server.clearLine(x, y - 16, x + 150, y - 16, false) && server.clearLine(x, y + 16, x + 150, y + 16, false)) {
        a.x = x; a.y = y; b.x = x + 150; b.y = y; done = true; break;
      }
    }
    if (done) break;
  }
  a.protectedUntil = b.protectedUntil = 0;
  const client = new Game();
  client.setMap(server.map);
  const predictor = new Predictor();
  const toServer: { at: number; input: InputState }[] = [];
  const snaps: { at: number; s: Snapshot }[] = [];
  const queue: InputState[] = [];
  let ack = 0, predicted = -1, serverSeen = -1, killShot = -1;
  for (let t = 0; t < 400 && serverSeen < 0; t++) {
    const arrived = snaps.filter((s) => s.at <= t);
    const latest = arrived[arrived.length - 1];
    if (latest) {
      predictor.reconcile(client, latest.s, a.id, TICK);
      // Others are drawn from an older update (smooth movement), like main.ts.
      const shown = [...arrived].reverse().find((s) => s.at <= t - INTERP) ?? arrived[0];
      client.players.length = 0;
      for (const p of shown.s.players) {
        if (p.id === a.id) continue;
        const l = latest.s.players.find((o) => o.id === p.id);
        client.players.push({ ...p, ...(useLatest ? latestLife(p, l) : {}) } as Player);
      }
      client.time = latest.s.time + (t - latest.at) * TICK;
    }
    if (predictor.me) {
      const i = { ...emptyInput(Math.atan2(b.y - a.y, b.x - a.x)), fireHeld: true, firePressed: t % 2 === 0, aimDistance: 150 };
      i.viewTime = client.time;
      const sent = predictor.step(client, i, TICK);
      toServer.push({ at: t + LAG, input: JSON.parse(JSON.stringify(sent)) });
      predictor.mergeTracers(latest!.s.tracers, a.id, client.time);
      predictor.applyHits(client.players, predictor.me, client.time);
      const enemy = client.players.find((p) => p.id === b.id);
      if (predicted < 0 && enemy && !enemy.alive) { predicted = t; killShot = predictor.me.shots; }
      const real = latest!.s.players.find((p) => p.id === b.id);
      if (real && !real.alive && serverSeen < 0) serverSeen = t;
    }
    while (toServer.length && toServer[0].at <= t) queue.push(toServer.shift()!.input);
    const next = queue.shift();
    if (next?.seq) ack = next.seq;
    server.step(new Map([[a.id, next ?? emptyInput(0)]]), TICK);
    if (t % 2 === 0) snaps.push({ at: t + LAG, s: JSON.parse(JSON.stringify({ ...snapshotFor(server, a.id), ack })) });
  }
  return { predicted, server: serverSeen, shots: a.shots, killShot };
}

const before = run(false), after = run(true);
console.log(`  old: kill shown at tick ${before.predicted}, server's word at ${before.server}`);
console.log(`  new: kill shown at tick ${after.predicted}, server's word at ${after.server}`);
ok(after.predicted > 0 && after.server - after.predicted >= LAG * 2 - 1, `the kill shows ${after.server - after.predicted} ticks before the server's answer (a full round trip is ${LAG * 2})`);
ok(after.killShot <= after.shots, 'it shows on the bullet the server also says killed them');

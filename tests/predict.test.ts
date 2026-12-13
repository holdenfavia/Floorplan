/** Checks client-side prediction: your own moves and shots show up at once and agree with the server. Run with: npm test */
import { Game, snapshotFor, type Tracer } from '../src/sim/game';
import type { Snapshot } from '../src/sim/protocol';
import { emptyInput, type InputState } from '../src/sim/types';
import { Predictor } from '../src/client/predict';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

const TICK = 1 / 60, LAG = 4; // ticks each way (~67 ms): a slow connection
const server = new Game();
const me = server.addPlayer('A', 2, 0)!;
server.addPlayer('B', 2, 1);
const client = new Game();
client.setMap(server.map);
const predictor = new Predictor();

const toServer: { at: number; input: InputState }[] = [];
const toClient: { at: number; s: Snapshot }[] = [];
const queue: InputState[] = [];
let ack = 0;

/** Scripted player: walk east, then north, stop, then fire once. */
function script(t: number): InputState {
  const i = emptyInput(0);
  if (t >= 10 && t < 70) i.moveX = 1; else if (t >= 70 && t < 120) i.moveY = -1;
  if (t === 150) { i.fireHeld = true; i.firePressed = true; }
  return i;
}

let firstClientMove = -1, firstServerSeen = -1, startX = 0;
let guess: Tracer | undefined, real: Tracer | undefined;
let maxError = 0, finalError = Infinity, shotSeenAt = -1;
for (let t = 0; t < 220; t++) {
  // Client: updates that have arrived, then this tick's input.
  while (toClient.length && toClient[0].at <= t) {
    const s = toClient.shift()!.s;
    predictor.reconcile(client, s, me.id, TICK);
    predictor.mergeTracers(s.tracers, me.id, s.time);
  }
  client.time = server.time; // the client's clock, near enough for this test
  if (t === 10) startX = me.x;
  if (predictor.me) {
    const sent = predictor.step(client, script(t), TICK);
    toServer.push({ at: t + LAG, input: JSON.parse(JSON.stringify(sent)) });
    if (t >= 10 && firstClientMove < 0 && predictor.me.x > startX + 0.01) firstClientMove = t;
    if (shotSeenAt < 0 && predictor.shots.length) { shotSeenAt = t; guess = { ...predictor.shots[0] }; }
  }
  // Server.
  while (toServer.length && toServer[0].at <= t) queue.push(toServer.shift()!.input);
  const next = queue.shift();
  if (next?.seq) ack = next.seq;
  server.step(new Map([[me.id, next ?? emptyInput(0)]]), TICK);
  real ??= server.tracers.find((tr) => tr.shooter === me.id);
  if (t % 2 === 0) toClient.push({ at: t + LAG, s: JSON.parse(JSON.stringify({ ...snapshotFor(server, me.id), ack })) });
  // The server's update about you takes LAG ticks to arrive: that's what you saw before.
  if (t >= 10 && firstServerSeen < 0 && me.x > startX + 0.01) firstServerSeen = t + LAG;
  // Compare our prediction at the input the server just used.
  if (predictor.me && t > 10 && t < 200 && queue.length === 0) {
    maxError = Math.max(maxError, Math.hypot(predictor.offsetX, predictor.offsetY));
  }
}
predictor.reconcile(client, toClient[toClient.length - 1].s, me.id, TICK);
finalError = Math.hypot(predictor.me!.x - me.x, predictor.me!.y - me.y);

ok(firstClientMove === 10, `you move on screen right after pressing a key (tick ${firstClientMove})`);
ok(firstServerSeen - firstClientMove >= LAG * 2 - 1, `...instead of waiting for the server's answer (${firstServerSeen - firstClientMove} ticks sooner)`);
ok(maxError < 1, `prediction agrees with the server while walking (largest correction ${maxError.toFixed(3)} units)`);
ok(finalError < 0.5, `ends up exactly where the server says (${finalError.toFixed(3)} units off)`);
ok(shotSeenAt === 150, `your shot is drawn the same tick you pull the trigger (tick ${shotSeenAt})`);
const local = predictor.shots[0];
ok(!!guess && !!real && Math.hypot(guess.x2 - real.x2, guess.y2 - real.y2) < 1 && Math.hypot(guess.x1 - real.x1, guess.y1 - real.y1) < 1, 'the predicted shot lands where the server\'s shot does');
ok(!!local && !local.local, 'the server confirmed the predicted shot');
ok(predictor.me!.ammo[0] === me.ammo[0], `ammo count agrees (${predictor.me!.ammo[0]} / ${me.ammo[0]})`);

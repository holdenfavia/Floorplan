import type { Game, Player, Tracer } from '../sim/game';
import type { Snapshot } from '../sim/protocol';
import type { InputState } from '../sim/types';

/** If the server's answer puts you further than this from where we guessed (respawn, new round,
 *  shoved by a door), jump straight there instead of gliding. */
const SNAP_DISTANCE = 60;
/** How quickly small guessing errors are smoothed away (bigger = faster). */
const CORRECTION_RATE = 15;

/**
 * Client-side prediction for your own player.
 *
 * Without it, pressing W goes: your browser -> server -> back to your browser, and only then do
 * you move. That round trip is the lag you feel. Instead we run the same movement and gun rules
 * the server runs, on your own player, the moment you press a key. Every input gets a number
 * (seq). When the server's update arrives it says which input it used last (ack); we start from
 * the server's position, replay the inputs it hasn't seen yet, and smooth out any small difference.
 * The server still decides everything that matters: hits, damage, kills, doors, grenades.
 * Your shots are guessed too, hits included: blood splash and a hit marker show right away, and
 * the server (which checks the shot against where enemies were on your screen) confirms or overrules.
 */
export class Predictor {
  /** Your player as we predict them right now (null until the first update). */
  me: Player | null = null;
  /** Leftover difference between our old guess and the corrected one, faded out over a few frames. */
  offsetX = 0;
  offsetY = 0;
  /** Shots you fired that we're drawing before the server confirms them. */
  readonly shots: Tracer[] = [];
  private pending: InputState[] = [];
  private seq = 0;
  private reconciled: Snapshot | null = null;
  private maxShot = 0;

  reset(): void {
    this.me = null;
    this.pending = [];
    this.reconciled = null;
    this.offsetX = this.offsetY = 0;
    this.shots.length = 0;
    this.maxShot = 0;
    this.downed.clear();
  }

  /** A new update from the server: start from what it says, then replay what it hasn't used yet. */
  reconcile(game: Game, s: Snapshot, myId: number, tick: number): void {
    if (s === this.reconciled) return;
    this.reconciled = s;
    const server = s.players.find((p) => p.id === myId);
    if (!server) { this.me = null; return; }
    const ack = s.ack ?? this.seq;
    while (this.pending.length && (this.pending[0].seq ?? 0) <= ack) this.pending.shift();
    const p = structuredClone(server);
    for (const inp of this.pending) game.predict(p, inp, tick, false);

    const before = this.me;
    // A strike you just made is drawn from when you pressed V, not restarted when the server catches up.
    if (before && before.id === p.id && before.knifeAt > p.knifeAt) p.knifeAt = before.knifeAt;
    if (before && before.id === p.id && before.alive && p.alive) {
      this.offsetX += before.x - p.x;
      this.offsetY += before.y - p.y;
      if (Math.hypot(this.offsetX, this.offsetY) > SNAP_DISTANCE) this.offsetX = this.offsetY = 0;
    } else {
      this.offsetX = this.offsetY = 0;
    }
    this.me = p;
  }

  /** One tick of your input: number it (so the server can ack it) and move/fire right away. */
  step(game: Game, inp: InputState, tick: number): InputState {
    inp.seq = ++this.seq;
    this.pending.push(inp);
    if (this.pending.length > 120) this.pending.shift(); // server not answering: don't pile up forever
    if (this.me) {
      game.predict(this.me, inp, tick, true);
      for (const t of game.predictedShots) {
        // Same shot number seen again (we guessed a shot the server never fired): replace it.
        const old = this.shots.findIndex((o) => o.shot === t.shot && o.pellet === t.pellet);
        if (old >= 0) this.shots.splice(old, 1);
        this.shots.push(t);
        this.maxShot = Math.max(this.maxShot, t.shot);
      }
      game.predictedShots.length = 0;
    }
    return inp;
  }

  /** Enemies we guess you just took down: when it happened and which way they fall. Kept until they're
   *  alive again, so the fall isn't restarted when the server's (slightly later) copy arrives. */
  private downed = new Map<number, { at: number; fall: number; until: number; confirmed: boolean }>();

  /** Damage prediction: takes your unconfirmed hits off the players you hit, so health drops and
   *  kills show the moment you fire. The server's next update confirms them (or puts them back up). */
  applyHits(players: Player[], shooter: { x: number; y: number }, now: number): void {
    const dmg = new Map<number, { total: number; first: Tracer }>();
    for (const t of this.shots) {
      if (!t.local || !t.hitPlayer || t.victim === undefined || !t.damage) continue;
      const d = dmg.get(t.victim);
      if (d) d.total += t.damage; else dmg.set(t.victim, { total: t.damage, first: t });
    }
    for (const p of players) {
      const down = this.downed.get(p.id);
      const hit = dmg.get(p.id);
      if (hit && p.alive) {
        p.health = Math.max(0, p.health - hit.total);
        p.hitFlash = Math.max(p.hitFlash, 0.12);
        if (p.health <= 0 && !down) {
          // The shot that finished them: the newest one of ours that hit them.
          let last = hit.first;
          for (const t of this.shots) if (t.local && t.victim === p.id && t.time >= last.time) last = t;
          last.kill = true;
          this.downed.set(p.id, { at: last.time, fall: Math.atan2(p.y - shooter.y, p.x - shooter.x), until: now + 0.6, confirmed: false });
        }
      }
      const d = this.downed.get(p.id);
      if (!d) continue;
      if (!p.alive) { d.confirmed = true; p.diedAt = d.at; p.fallAngle = d.fall; continue; } // keep our fall going
      if (d.confirmed || now > d.until) {
        // Up again, or the server never agreed: stop counting our guessed hits on them.
        if (!d.confirmed) for (const t of this.shots) if (t.local && t.victim === p.id) { t.damage = 0; t.kill = false; }
        this.downed.delete(p.id);
        continue;
      }
      p.alive = false; p.health = 0; p.diedAt = d.at; p.fallAngle = d.fall;
    }
    // Forget people who went out of sight.
    for (const id of this.downed.keys()) if (!players.some((p) => p.id === id) && now > this.downed.get(id)!.until) this.downed.delete(id);
  }

  /** Fades out the correction. Call once per frame. */
  settle(dt: number): void {
    const k = Math.exp(-CORRECTION_RATE * dt);
    this.offsetX *= k;
    this.offsetY *= k;
  }

  /** The server's tracers plus our predicted ones. When the server's copy of one of our shots arrives,
   *  it fills in where the bullet really landed and whether it hit someone, and the guess is dropped. */
  mergeTracers(server: Tracer[], myId: number, now: number): Tracer[] {
    for (let i = this.shots.length - 1; i >= 0; i--) if (now - this.shots[i].time > 1.2) this.shots.splice(i, 1);
    const out: Tracer[] = [];
    for (const t of server) {
      if (t.shooter === myId) {
        const mine = this.shots.find((l) => l.shot === t.shot && l.pellet === t.pellet);
        if (mine) {
          mine.x2 = t.x2; mine.y2 = t.y2; mine.hitPlayer = t.hitPlayer; mine.local = false;
          if (!t.hitPlayer) mine.kill = false; // the server says it missed after all
          continue;
        }
        if (t.shot <= this.maxShot) continue; // we drew it already and it has faded
      }
      out.push(t);
    }
    out.push(...this.shots);
    return out;
  }
}

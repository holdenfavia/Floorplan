import type { Blast, Game, Player, Thrown, Tracer } from './game';
import type { SoundEvent } from './sound';

/** Killcam: after an enemy takes you down, a short replay shows the last few seconds through
 *  their eyes, then you move on to spectating (or respawn). The server records the match as it
 *  goes (KillcamRecorder) and streams the replay back one frame per update (killcamFrame). */

export const KILLCAM = {
  /** Seconds the screen stays black after you go down, before the replay starts (every death
   *  gets this blackout, killcam or not; spectating starts after it too). */
  delay: 2.5,
  /** How much of the fight before the kill the replay shows, in seconds. */
  before: 3.2,
  /** And how long after, so you see yourself go down. */
  after: 0.8,
  /** Modes where you come back (Gun Game, One in the Chamber) get a shorter one, so it ends before
   *  you respawn (3 s). */
  respawnDelay: 0.7,
  respawnBefore: 1.6,
  respawnAfter: 0.5,
  /** How much history the server keeps, in seconds (enough to reach back past the blackout). */
  keep: 7,
};

/** Start to finish, waiting included, for an ordinary killcam (the round waits this long after a
 *  round-ending kill, so it plays out before the next round). */
export const KILLCAM_LENGTH = KILLCAM.delay + KILLCAM.before + KILLCAM.after;

/** One moment of the match, as recorded on the server. */
interface Recorded {
  time: number;
  players: Player[];
  tracers: Tracer[];
  thrown: Thrown[];
  blasts: Blast[];
  doors: number[];
  sounds: SoundEvent[];
}

/** What a dead player is sent while their killcam plays: the killer and you, as you were then. */
export interface KillcamFrame {
  killer: number; // whose eyes the replay is through
  killerName: string;
  weapon: string; // gun or gear id that did it
  progress: number; // 0..1 through the replay
  killTime: number; // game time you went down, so the replay can count down to it
  killAt: number; // 0..1: where in the replay that is
  time: number; // game time this frame was recorded at
  players: Player[]; // the killer and you, nobody else (so it gives away nothing about live enemies)
  tracers: Tracer[];
  thrown: Thrown[];
  blasts: Blast[];
  doors: number[];
  sounds: SoundEvent[];
}

/** Keeps the last few seconds of a lobby's match. One per lobby on the server. */
export class KillcamRecorder {
  private frames: Recorded[] = [];
  private round = -1;
  private map: unknown = null;

  record(game: Game): void {
    if (game.round !== this.round || game.baseMap !== this.map) {
      // New round, new house: the old replay doesn't fit any more.
      this.frames.length = 0;
      this.round = game.round;
      this.map = game.baseMap;
    }
    this.frames.push({
      time: game.time,
      players: game.players.map((p) => structuredClone(p)),
      tracers: [...game.tracers],
      thrown: game.thrown.map((t) => ({ ...t })),
      blasts: [...game.blasts],
      doors: game.doors.map((d) => Math.round(d.angle * 1000) / 1000),
      sounds: game.sounds.filter((e) => game.time - e.time < 0.5),
    });
    while (this.frames.length && this.frames[0].time < game.time - KILLCAM.keep) this.frames.shift();
  }

  /** The latest frame recorded at or before `time`. */
  at(time: number): Recorded | undefined {
    let found: Recorded | undefined;
    for (const f of this.frames) { if (f.time <= time + 1e-6) found = f; else break; }
    return found ?? this.frames[0];
  }

  earliest(): number { return this.frames.length ? this.frames[0].time : Infinity; }

  clear(): void { this.frames.length = 0; }
}

/** How long the screen stays black after `p` goes down. */
export function blackoutFor(p: Player): number {
  return p.respawnAt >= 0 ? KILLCAM.respawnDelay : KILLCAM.delay;
}

/** A dead player's killcam, as kept between ticks by the server. */
export interface KillcamState {
  seenDeath: number; // diedAt of the last death we looked at, so each death starts at most one replay
  killer: number; // -1: no replay running
  weapon: string;
  from: number; // replay covers game time from..to
  to: number;
  startAt: number; // game time the replay starts playing
}

export function newKillcamState(): KillcamState {
  return { seenDeath: -9, killer: -1, weapon: '', from: 0, to: 0, startAt: 0 };
}

/** Starts, moves on or ends `viewer`'s killcam. skip: they clicked to skip it.
 *  Returns true while it's running (waiting to start counts), and true on the tick it was skipped,
 *  so that click doesn't also change who you spectate. */
export function updateKillcam(game: Game, viewer: Player, s: KillcamState, rec: KillcamRecorder, skip: boolean): boolean {
  if (viewer.alive) { s.killer = -1; return false; }
  if (viewer.diedAt !== s.seenDeath) {
    s.seenDeath = viewer.diedAt;
    const killer = game.players.find((p) => p.id === viewer.killedBy);
    s.killer = -1;
    if (killer && killer !== viewer) {
      const back = viewer.respawnAt >= 0;
      s.killer = killer.id;
      s.weapon = viewer.killedWith;
      s.from = Math.max(viewer.diedAt - (back ? KILLCAM.respawnBefore : KILLCAM.before), rec.earliest());
      s.to = viewer.diedAt + (back ? KILLCAM.respawnAfter : KILLCAM.after);
      s.startAt = game.time + (back ? KILLCAM.respawnDelay : KILLCAM.delay);
    }
  }
  if (s.killer < 0) return false;
  if (skip || game.time - s.startAt > s.to - s.from) { s.killer = -1; return true; }
  return true;
}

/** The frame `viewer` should be shown now, or undefined while waiting for it to start (or with no replay). */
export function killcamFrame(game: Game, viewer: Player, s: KillcamState, rec: KillcamRecorder): KillcamFrame | undefined {
  if (s.killer < 0 || game.time < s.startAt) return undefined;
  const length = Math.max(s.to - s.from, 0.01);
  const elapsed = Math.min(game.time - s.startAt, length);
  const f = rec.at(s.from + elapsed);
  if (!f) return undefined;
  const killer = f.players.find((p) => p.id === s.killer);
  if (!killer) return undefined;
  const who = new Set([s.killer, viewer.id]);
  return {
    killer: s.killer,
    killerName: killer.name,
    weapon: s.weapon,
    progress: elapsed / length,
    killTime: viewer.diedAt,
    killAt: Math.min(Math.max((viewer.diedAt - s.from) / length, 0), 1),
    time: f.time,
    players: f.players.filter((p) => who.has(p.id)),
    tracers: f.tracers,
    thrown: f.thrown.filter((t) => who.has(t.owner) || ((t.kind === 'smoke' || t.kind === 'molotov' || t.kind === 'gas') && t.active)),
    blasts: f.blasts,
    doors: f.doors,
    sounds: f.sounds.filter((e) => e.src === undefined || who.has(e.src)),
  };
}

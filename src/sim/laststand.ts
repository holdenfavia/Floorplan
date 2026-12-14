import { BotSquad, type Difficulty } from './bots';
import { pointInRect } from './geometry';
import { respawn, type Director, type Game, type Player } from './game';
import { GEAR } from './gear';
import { LAST_STAND } from './modes';
import { PLAYER } from './tuning';
import { objectiveRooms } from './map';
import type { InputState, Rect } from './types';
import type { WeaponId } from './weapons';

/**
 * Last Stand: everyone is on one team, holding a house against waves of bots (the same bots as the
 * training range). Bots come in from the edges of the yard and head for the nearest player.
 *
 * Clear a wave and you get a short break: everyone who went down gets back up, health and grenades
 * are topped up. Each wave has more bots, better guns and sharper aim. If everyone is down at once,
 * the house is overrun: the game shows how far you got and starts again from wave 1.
 */

interface Point { x: number; y: number }
type Phase = 'break' | 'fight' | 'overrun';

export class LastStand implements Director {
  readonly squad: BotSquad;
  wave = 0;
  best = 0;
  private phase: Phase = 'break';
  private phaseEndsAt: number;
  private toSpawn = 0; // bots still to come this wave
  private nextSpawnAt = 0;
  private readonly homeSpots: Point[]; // where players start and get back up: inside the house
  private readonly deadSince = new Map<number, number>(); // bot id -> when it went down
  private readonly known = new Set<number>(); // players already placed in the house

  constructor(private readonly game: Game) {
    this.squad = new BotSquad(game, game.map);
    game.director = this;
    this.homeSpots = this.findHomeSpots();
    for (const p of this.humans()) { this.revive(p); this.known.add(p.id); }
    this.phaseEndsAt = game.time + LAST_STAND.firstBreak;
    this.publish();
    game.showBanner('Last Stand: hold the house!', 3);
  }

  private humans(): Player[] {
    return this.game.players.filter((p) => !p.bot);
  }

  private bots(): Player[] {
    return this.game.players.filter((p) => p.bot);
  }

  /** Spots in the biggest room of the house where players can stand. */
  private findHomeSpots(): Point[] {
    const g = this.game;
    const rooms = objectiveRooms(g.map);
    const room: Rect = rooms.length ? rooms.reduce((a, b) => (a.w * a.h >= b.w * b.h ? a : b)) : g.map.indoor[0] ?? { x: 0, y: 0, w: g.map.width, h: g.map.height };
    const blockers = g.moveBlockers();
    const spots: Point[] = [];
    for (let i = 0; i < 400 && spots.length < 4; i++) {
      const p = { x: room.x + 30 + Math.random() * (room.w - 60), y: room.y + 30 + Math.random() * (room.h - 60) };
      if (!free(p, blockers) || spots.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 45)) continue;
      spots.push(p);
    }
    if (!spots.length) spots.push({ x: room.x + room.w / 2, y: room.y + room.h / 2 });
    return spots;
  }

  /** Back on your feet at the house with full health, ammo and gear. */
  private revive(p: Player): void {
    const i = this.humans().indexOf(p);
    const s = this.homeSpots[Math.max(0, i) % this.homeSpots.length];
    respawn(p, s.x, s.y, Math.random() * Math.PI * 2);
    p.gearLeft = p.gear.map((g) => GEAR[g].count);
  }

  /** Where a bot comes in: a random free spot near the edge of the yard, away from every player. */
  private entryPoint(): Point | null {
    const g = this.game;
    const m = 70;
    const blockers = g.moveBlockers();
    const humans = this.humans().filter((h) => h.alive);
    const entries = g.map.entries ?? [];
    for (let i = 0; i < 60; i++) {
      if (entries.length) {
        // Maps with no way in from the edge (an office floor): bots come in at the entries (the lifts).
        const e = entries[Math.floor(Math.random() * entries.length)];
        const p = { x: e.x + (Math.random() - 0.5) * 120, y: e.y + (Math.random() - 0.5) * 120 };
        if (!free(p, blockers) || !this.squad.nav.open(p)) continue;
        if (humans.some((h) => Math.hypot(h.x - p.x, h.y - p.y) < LAST_STAND.minSpawnDistance * 0.5)) continue;
        return p;
      }
      const side = Math.floor(Math.random() * 4);
      const t = Math.random();
      const p = side === 0 ? { x: m, y: m + t * (g.map.height - 2 * m) }
        : side === 1 ? { x: g.map.width - m, y: m + t * (g.map.height - 2 * m) }
        : side === 2 ? { x: m + t * (g.map.width - 2 * m), y: m }
        : { x: m + t * (g.map.width - 2 * m), y: g.map.height - m };
      if (!free(p, blockers) || !this.squad.nav.open(p)) continue;
      if (humans.some((h) => Math.hypot(h.x - p.x, h.y - p.y) < LAST_STAND.minSpawnDistance)) continue;
      return p;
    }
    return null;
  }

  private startWave(): void {
    this.wave++;
    this.phase = 'fight';
    this.toSpawn = LAST_STAND.baseBots + LAST_STAND.botsPerWave * (this.wave - 1);
    this.nextSpawnAt = this.game.time;
    this.squad.difficulty = difficultyFor(this.wave);
    this.game.showBanner(`Wave ${this.wave}: ${this.toSpawn} enemies`, 2.5);
  }

  private spawnBot(): void {
    const at = this.entryPoint();
    if (!at) return;
    const guns = gunsFor(this.wave);
    const gun = guns[Math.floor(Math.random() * guns.length)];
    const center = { x: this.game.map.width / 2, y: this.game.map.height / 2 };
    this.squad.spawn('hunter', 'wave', { x: at.x, y: at.y, angle: Math.atan2(center.y - at.y, center.x - at.x) }, [gun, 'pistol'], true);
    this.toSpawn--;
  }

  /** What the HUD shows: the wave, enemies left, and the break clock. */
  private publish(): void {
    const o = this.game.objective;
    o.wave = this.wave;
    o.enemiesLeft = this.toSpawn + this.bots().filter((b) => b.alive).length;
    o.roundEndsAt = this.phase === 'fight' ? -1 : this.phaseEndsAt;
  }

  // --- Director hooks ---------------------------------------------------------------

  inputs(game: Game, dt: number): Map<number, InputState> {
    return this.squad.inputs(game, dt, this.humans().filter((h) => h.alive));
  }

  update(game: Game, dt: number): void {
    void dt;
    // Bodies of downed bots are cleared away after a few seconds.
    for (const b of this.bots()) {
      if (b.alive) continue;
      const since = this.deadSince.get(b.id) ?? game.time;
      this.deadSince.set(b.id, since);
      if (game.time - since > LAST_STAND.bodyTime) { this.deadSince.delete(b.id); this.squad.remove(b.id); }
    }
    const humans = this.humans();
    // Someone joined mid-game: they start in the house with everyone else.
    for (const h of humans) if (!this.known.has(h.id)) { this.known.add(h.id); this.revive(h); }
    if (this.phase === 'fight') {
      if (humans.length && humans.every((h) => !h.alive)) {
        this.best = Math.max(this.best, this.wave);
        this.phase = 'overrun';
        this.phaseEndsAt = game.time + LAST_STAND.overrunTime;
        game.objective.matchOver = true;
        game.showBanner(`Overrun on wave ${this.wave}. Best: wave ${this.best}`, LAST_STAND.overrunTime);
      } else {
        const alive = this.bots().filter((b) => b.alive).length;
        if (this.toSpawn > 0 && game.time >= this.nextSpawnAt && alive < LAST_STAND.maxAtOnce) {
          this.spawnBot();
          this.nextSpawnAt = game.time + LAST_STAND.spawnEvery;
        }
        if (this.toSpawn <= 0 && alive === 0) {
          this.phase = 'break';
          this.phaseEndsAt = game.time + LAST_STAND.breakTime;
          for (const h of humans) {
            if (!h.alive) this.revive(h);
            else { h.health = PLAYER.maxHealth; h.gearLeft = h.gear.map((g) => GEAR[g].count); }
          }
          game.showBanner(`Wave ${this.wave} cleared! Everyone's back up`, 3);
        }
      }
    } else if (game.time >= this.phaseEndsAt) {
      if (this.phase === 'overrun') {
        for (const b of this.bots()) this.squad.remove(b.id);
        this.deadSince.clear();
        this.wave = 0;
        game.objective.matchOver = false;
        for (const h of humans) this.revive(h);
      }
      this.startWave();
    }
    this.publish();
  }

  interact(): boolean {
    return false;
  }

  shot(game: Game, shooter: Player): void {
    if (!shooter.bot) this.squad.shot(game, shooter);
  }

  hurt(game: Game, victim: Player, from: Player | null): void {
    this.squad.hurt(game, victim, from);
  }
}

function difficultyFor(wave: number): Difficulty {
  return wave <= 2 ? 'easy' : wave <= 5 ? 'normal' : 'hard';
}

/** Bots carry better guns as the waves go on. */
function gunsFor(wave: number): WeaponId[] {
  if (wave <= 2) return ['smg', 'shotgun', 'machinepistol'];
  if (wave <= 5) return ['carbine', 'pdw', 'smg', 'shotgun'];
  return ['rifle', 'spas12', 'dmr', 'lmg', 'carbine'];
}

/** True if a player could stand here without touching anything. */
function free(p: Point, blockers: Rect[]): boolean {
  const r = PLAYER.radius + 6;
  return !blockers.some((b) => pointInRect(p.x, p.y, b, r));
}

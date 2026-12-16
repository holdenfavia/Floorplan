import { BotSquad, type Difficulty, type Point } from './bots';
import { Rng } from './genkit';
import { pointInRect } from './geometry';
import { GEAR } from './gear';
import type { Director, Game, Player } from './game';
import { objectiveRooms, type Room } from './map';
import { GOALS, TASKS, type MissionPlan, type MissionTaskView, type MissionView, type TaskKind } from './missionplan';
import { HOSTAGE } from './modes';
import { cornerSpot } from './training';
import { PLAYER } from './tuning';
import type { InputState, Rect } from './types';
import type { WeaponId } from './weapons';

/**
 * Missions: the squad (everyone, on one team) goes into a building full of bots to do one to three
 * jobs, then gets back out to the exfil where they started. The plan (missionplan.ts) says what the
 * jobs are, the twists and the side goals; this sets it all up in the building and runs it.
 *
 *   hostage - walk them out to the exfil (E to lead, E again to let go). Uses the Hostage Rescue hostage.
 *   intel   - hold E on the laptop to download the files.
 *   target  - one marked bot, with a bodyguard, somewhere in an outlined room. Take him out.
 *   cache   - hold E on the crates to set a charge, then get clear before it blows.
 *   bomb    - ticking from the start. Hold E on it to defuse. If it goes off, the mission fails.
 *   clear   - take out every enemy.
 *
 * Nobody gets back up during a mission. If the whole squad goes down, the mission fails. When it's
 * over, the result shows for a few seconds and then the server sends everyone back to the lobby.
 */

export const MISSION = {
  reach: 55, // how close you have to be to the laptop, the crates or the bomb
  downloadTime: 3, // seconds holding E on the laptop
  chargeTime: 3, // seconds holding E to set a charge on the cache
  defuseTime: 5, // seconds holding E on the bomb
  cacheFuse: 6, // seconds from setting the charge to the cache blowing up
  cacheRadius: 240, // the cache explosion hurts anyone this close, in the open
  bombRadius: 320,
  exfilRadius: 130,
  spotTime: 0.6, // Alarm twist: a guard that has seen you this long raises the alarm
  backupDelay: 20, // seconds from the alarm to the backup arriving
  backupBots: [0, 3, 4, 5], // by tier
  endDelay: 9, // seconds the result shows before everyone goes back to the lobby
  keepClearOfExfil: 520, // no guard starts this close to where the squad comes in
};

type Phase = MissionView['phase'];

export class MissionDirector implements Director {
  readonly squad: BotSquad;
  readonly view: MissionView;
  private readonly rng: Rng;
  private readonly exfil: Point;
  private readonly known = new Set<number>(); // players already set up for the mission
  private readonly gearSeen = new Map<number, number>(); // player id -> grenades and gadgets they had last tick
  private targetId = -1;
  private someoneDown = false;
  private gearUsed = false;
  private backupSent = false;
  private readonly used: Point[] = []; // where things and guards have been put, so they don't pile up

  constructor(private readonly game: Game, readonly plan: MissionPlan) {
    this.rng = new Rng(plan.seed ^ 0x5bd1e995);
    this.squad = new BotSquad(game, game.map);
    const levels: Difficulty[] = ['easy', 'normal', 'hard'];
    this.squad.difficulty = levels[Math.min(2, (plan.tier === 1 ? 0 : 1) + (plan.twists.includes('heavy') ? 1 : 0))];
    game.director = this;
    const spawn = game.map.spawns[0] ?? { x: 80, y: 80 };
    this.exfil = { x: spawn.x, y: spawn.y };
    const o = game.objective;
    o.extract = { x: this.exfil.x, y: this.exfil.y, r: MISSION.exfilRadius };
    this.view = {
      id: plan.id, name: plan.name, tier: plan.tier, tasks: [], twists: [...plan.twists], phase: 'go', why: '',
      startedAt: game.time, endedAt: -1, par: plan.par,
      alarm: plan.twists.includes('alarm') ? 'off' : 'none', backupAt: -1,
      goals: plan.goals.map((kind) => ({ kind, label: GOALS[kind], ok: true })), stars: 0,
    };
    o.mission = this.view;
    this.setUp();
    for (const h of this.humans()) this.welcome(h);
    if (plan.timeLimit > 0) o.roundEndsAt = game.time + plan.timeLimit;
    game.showBanner(plan.name, 3);
    this.update(game);
  }

  private humans(): Player[] {
    return this.game.players.filter((p) => !p.bot);
  }

  private bots(): Player[] {
    return this.game.players.filter((p) => !!p.bot);
  }

  /** A player arrives (at the start, or joining mid-mission). No gear on a No gear mission. */
  private welcome(p: Player): void {
    this.known.add(p.id);
    if (this.plan.twists.includes('nogear')) p.gearLeft = p.gearLeft.map(() => 0);
    this.gearSeen.set(p.id, gearCount(p));
  }

  // --- Setting up the building --------------------------------------------------------------

  private setUp(): void {
    const g = this.game;
    let rooms: Room[] = objectiveRooms(g.map);
    if (!rooms.length) rooms = g.map.indoor.map((r) => ({ ...r, type: 'living' as const }));
    if (!rooms.length) rooms = [{ x: 0, y: 0, w: g.map.width, h: g.map.height, type: 'living' }];
    // Jobs go in the rooms furthest from where the squad comes in (a few random picks among the far half).
    const dist = (r: Rect) => Math.hypot(r.x + r.w / 2 - this.exfil.x, r.y + r.h / 2 - this.exfil.y);
    const far = [...rooms].sort((a, b) => dist(b) - dist(a));
    const farHalf = this.rng.shuffle(far.slice(0, Math.max(1, Math.ceil(far.length / 2))));
    const rest = this.rng.shuffle(far.slice(farHalf.length));
    const order = [...farHalf, ...rest];
    const taskRooms: Room[] = [];
    let next = 0;
    for (const kind of this.plan.tasks) {
      if (kind === 'clear') { this.view.tasks.push(this.task(kind, null, { x: 0, y: 0 })); continue; }
      const room = order[next++ % order.length];
      taskRooms.push(room);
      this.placeTask(kind, room);
    }
    // Guards: one in every job room first, then one per other room (holding a corner on the door),
    // a patrol in long hallways, and any left over wander about.
    let budget = this.plan.guards - (this.targetId >= 0 ? 1 : 0);
    const guns = this.guns();
    const put = (room: Room, kind: 'guard' | 'hunter') => {
      if (budget <= 0) return;
      const post = this.guardPost(room);
      if (!post) return;
      this.squad.spawn(kind, 'mission', post, [this.rng.pick(guns), 'pistol']);
      budget--;
    };
    for (const room of taskRooms) put(room, 'guard');
    for (const room of order) if (!taskRooms.includes(room)) put(room, 'guard');
    for (const hall of (g.map.rooms ?? []).filter((r) => r.type === 'hallway' && Math.max(r.w, r.h) > 300)) {
      if (budget <= 0) break;
      const horizontal = hall.w >= hall.h;
      const a = horizontal ? { x: hall.x + 50, y: hall.y + hall.h / 2 } : { x: hall.x + hall.w / 2, y: hall.y + 50 };
      const b = horizontal ? { x: hall.x + hall.w - 50, y: hall.y + hall.h / 2 } : { x: hall.x + hall.w / 2, y: hall.y + hall.h - 50 };
      if (!this.free(a) || !this.free(b) || this.nearExfil(a)) continue;
      this.squad.spawn('patrol', 'mission', { ...a, angle: 0, patrol: [b] }, [this.rng.pick(guns), 'pistol']);
      budget--;
    }
    for (let i = 0; budget > 0 && i < 40; i++) put(this.rng.pick(order), 'hunter');
  }

  private task(kind: TaskKind, room: Rect | null, at: Point): MissionTaskView {
    return { kind, label: TASKS[kind].name, done: false, x: at.x, y: at.y, room: room ? { x: room.x, y: room.y, w: room.w, h: room.h } : null };
  }

  private placeTask(kind: TaskKind, room: Room): void {
    const g = this.game, o = g.objective;
    const at = this.spot(room, 22) ?? { x: room.x + room.w / 2, y: room.y + room.h / 2 };
    this.used.push(at);
    if (kind === 'hostage') {
      o.hostage = { x: at.x, y: at.y, escort: -1, home: { x: room.x, y: room.y, w: room.w, h: room.h }, seen: true };
    } else if (kind === 'bomb') {
      o.bomb = { x: at.x, y: at.y, site: '', explodeAt: g.time + this.plan.bombFuse };
    } else if (kind === 'target') {
      const post = this.guardPost(room) ?? { ...at, angle: 0 };
      const t = this.squad.spawn('guard', 'mission', post, [this.plan.tier >= 3 ? 'lmg' : 'rifle', 'revolver']);
      t.name = 'Target';
      this.targetId = t.id;
      this.view.tasks.push(this.task(kind, room, { x: room.x + room.w / 2, y: room.y + room.h / 2 }));
      return;
    }
    this.view.tasks.push(this.task(kind, room, at));
  }

  /** Where a guard stands in a room: holding a corner on a door if it can, otherwise anywhere free. */
  private guardPost(room: Room): { x: number; y: number; angle: number } | null {
    const g = this.game;
    const doors = g.map.doors.filter((d) => pointInRect(d.x + d.w / 2, d.y + d.h / 2, grow(room, 24)));
    const look = doors.length ? this.rng.pick(doors) : null;
    let p: Point | null = null;
    if (look && this.rng.chance(0.75)) {
      const c = cornerSpot(g.map, room, look, g.moveBlockers());
      if (c && !this.crowded(c) && !this.nearExfil(c)) p = c;
    }
    p ??= this.spot(room, PLAYER.radius);
    if (!p || this.nearExfil(p)) return null;
    this.used.push(p);
    const lx = look ? look.x + look.w / 2 : room.x + room.w / 2, ly = look ? look.y + look.h / 2 : room.y + room.h / 2;
    return { x: p.x, y: p.y, angle: Math.hypot(lx - p.x, ly - p.y) > 1 ? Math.atan2(ly - p.y, lx - p.x) : this.rng.float(0, Math.PI * 2) };
  }

  /** A free spot in the room, away from doors and from things already placed. */
  private spot(room: Rect, r: number): Point | null {
    const doors = this.game.map.doors;
    const pad = Math.max(r, PLAYER.radius) + 10;
    for (let i = 0; i < 80; i++) {
      const p = { x: room.x + pad + this.rng.next() * Math.max(1, room.w - pad * 2), y: room.y + pad + this.rng.next() * Math.max(1, room.h - pad * 2) };
      if (!this.free(p, r)) continue;
      if (i < 60 && doors.some((d) => Math.hypot(d.x + d.w / 2 - p.x, d.y + d.h / 2 - p.y) < 80)) continue;
      if (this.crowded(p)) continue;
      return p;
    }
    return null;
  }

  private free(p: Point, r = PLAYER.radius): boolean {
    return !this.game.moveBlockers().some((b) => pointInRect(p.x, p.y, b, r + 6)) && this.squad.nav.open(p);
  }

  private crowded(p: Point): boolean {
    return this.used.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 50);
  }

  private nearExfil(p: Point): boolean {
    return Math.hypot(p.x - this.exfil.x, p.y - this.exfil.y) < MISSION.keepClearOfExfil;
  }

  private guns(): WeaponId[] {
    const heavy = this.plan.twists.includes('heavy') ? 1 : 0;
    const level = this.plan.tier - 1 + heavy;
    if (level <= 0) return ['smg', 'shotgun', 'machinepistol', 'pdw'];
    if (level === 1) return ['carbine', 'pdw', 'smg', 'shotgun', 'rifle'];
    return ['rifle', 'spas12', 'dmr', 'lmg', 'carbine'];
  }

  // --- Running it -----------------------------------------------------------------------------

  inputs(game: Game, dt: number): Map<number, InputState> {
    return this.squad.inputs(game, dt, this.humans().filter((h) => h.alive));
  }

  update(game: Game): void {
    const v = this.view, o = game.objective;
    o.mission = v;
    const humans = this.humans();
    for (const h of humans) if (!this.known.has(h.id)) this.welcome(h);
    if (v.phase === 'done' || v.phase === 'failed') { this.scoreGoals(); return; }

    // Side goals that can be lost along the way.
    if (humans.some((h) => !h.alive)) this.someoneDown = true;
    for (const h of humans) {
      const n = gearCount(h), was = this.gearSeen.get(h.id) ?? n;
      if (n < was) this.gearUsed = true;
      this.gearSeen.set(h.id, n);
    }

    // The jobs.
    const alive = this.bots().filter((b) => b.alive);
    for (const t of v.tasks) {
      if (t.done) continue;
      if (t.kind === 'hostage') {
        const h = o.hostage;
        if (h && Math.hypot(h.x - this.exfil.x, h.y - this.exfil.y) < MISSION.exfilRadius) {
          game.dropHostage();
          this.complete(t, 'Hostage safe');
        }
      } else if (t.kind === 'target') {
        if (!game.players.some((p) => p.id === this.targetId && p.alive)) this.complete(t, 'Target down');
      } else if (t.kind === 'cache') {
        if (t.blowAt !== undefined && game.time >= t.blowAt) {
          game.explode(t.x, t.y, MISSION.cacheRadius);
          t.blowAt = undefined;
          this.complete(t, 'Weapons cache destroyed');
        }
      } else if (t.kind === 'bomb') {
        if (o.bomb && game.time >= o.bomb.explodeAt) {
          const b = o.bomb;
          o.bomb = null;
          game.explode(b.x, b.y, MISSION.bombRadius);
          this.end(game, 'failed', 'The bomb went off');
          return;
        }
      } else if (t.kind === 'clear') {
        t.label = alive.length ? `${TASKS.clear.name} (${alive.length} left)` : TASKS.clear.name;
        if (!alive.length && (v.alarm !== 'raised' || this.backupSent)) this.complete(t, 'Building clear');
      }
    }
    o.enemiesLeft = alive.length;

    // Alarm twist: a guard that gets a good look at you calls for backup.
    if (v.alarm === 'off') {
      for (const [id, brain] of this.squad.brains) {
        if (brain.seenFor >= MISSION.spotTime && alive.some((b) => b.id === id)) { this.raiseAlarm(game); break; }
      }
    }
    if (v.backupAt >= 0 && game.time >= v.backupAt) this.sendBackup(game);

    // Losing.
    if (humans.length && humans.every((h) => !h.alive)) { this.end(game, 'failed', 'The whole squad is down'); return; }
    if (this.plan.timeLimit > 0 && game.time >= v.startedAt + this.plan.timeLimit) { this.end(game, 'failed', 'Out of time'); return; }

    // Everything done: back to the exfil. Everyone still standing has to be in it.
    if (v.phase === 'go' && v.tasks.every((t) => t.done)) {
      this.setPhase('exfil');
      game.showBanner('All objectives done. Get back to the exfil!', 3);
    }
    if (v.phase === 'exfil') {
      const up = humans.filter((h) => h.alive);
      if (up.length && up.every((h) => Math.hypot(h.x - this.exfil.x, h.y - this.exfil.y) < MISSION.exfilRadius)) {
        this.end(game, 'done', '');
        return;
      }
    }
    this.scoreGoals();
  }

  private setPhase(p: Phase): void {
    this.view.phase = p;
  }

  private complete(t: MissionTaskView, text: string): void {
    t.done = true;
    const left = this.view.tasks.filter((x) => !x.done).length;
    this.game.showBanner(left ? `${text}. ${left} to go` : `${text}`, 2.5);
  }

  private raiseAlarm(game: Game): void {
    const v = this.view;
    if (v.alarm !== 'off') return;
    v.alarm = 'raised';
    v.backupAt = game.time + MISSION.backupDelay;
    game.sound('alarm', this.exfil.x, this.exfil.y, -1);
    game.showBanner(`Alarm! Backup arrives in ${MISSION.backupDelay} seconds`, 3);
  }

  /** The alarm's backup: hunters that come in from the edge of the map and go after the squad. */
  private sendBackup(game: Game): void {
    this.view.backupAt = -1;
    this.backupSent = true;
    const n = MISSION.backupBots[this.plan.tier];
    const guns = this.guns();
    let sent = 0;
    for (let i = 0; i < 80 && sent < n; i++) {
      const at = this.entryPoint();
      if (!at) continue;
      this.squad.spawn('hunter', 'backup', { ...at, angle: Math.atan2(game.map.height / 2 - at.y, game.map.width / 2 - at.x) }, [this.rng.pick(guns), 'pistol'], true);
      sent++;
    }
    if (sent) game.showBanner(`Enemy backup has arrived (${sent})`, 2.5);
  }

  /** Somewhere near the edge of the map (or at its entries, for an office floor), away from the squad. */
  private entryPoint(): Point | null {
    const g = this.game, m = 70;
    const humans = this.humans().filter((h) => h.alive);
    const entries = g.map.entries ?? [];
    for (let i = 0; i < 40; i++) {
      let p: Point;
      if (entries.length) {
        const e = entries[Math.floor(Math.random() * entries.length)];
        p = { x: e.x + (Math.random() - 0.5) * 120, y: e.y + (Math.random() - 0.5) * 120 };
      } else {
        const side = Math.floor(Math.random() * 4), t = Math.random();
        p = side === 0 ? { x: m, y: m + t * (g.map.height - 2 * m) }
          : side === 1 ? { x: g.map.width - m, y: m + t * (g.map.height - 2 * m) }
          : side === 2 ? { x: m + t * (g.map.width - 2 * m), y: m }
          : { x: m + t * (g.map.width - 2 * m), y: g.map.height - m };
      }
      if (!this.free(p)) continue;
      if (humans.some((h) => Math.hypot(h.x - p.x, h.y - p.y) < 450)) continue;
      return p;
    }
    return null;
  }

  /** The side goals as they stand right now (final once the mission is over). */
  private scoreGoals(): void {
    const v = this.view, g = this.game;
    const now = v.endedAt >= 0 ? v.endedAt : g.time;
    for (const goal of v.goals) {
      goal.ok = goal.kind === 'nodown' ? !this.someoneDown
        : goal.kind === 'fast' ? now - v.startedAt <= v.par
        : goal.kind === 'quiet' ? v.alarm !== 'raised'
        : goal.kind === 'nogear' ? !this.gearUsed
        : !this.bots().some((b) => b.alive);
    }
  }

  private end(game: Game, phase: 'done' | 'failed', why: string): void {
    const v = this.view;
    this.scoreGoals(); // before the bots are cleared away ("take out every enemy" counts what's left)
    v.phase = phase;
    v.why = why;
    v.endedAt = game.time;
    v.backupAt = -1;
    v.stars = phase === 'done' ? 1 + v.goals.filter((g) => g.ok).length : 0;
    game.objective.matchOver = true;
    game.objective.bomb = null;
    game.dropHostage();
    for (const p of game.players) p.action = '';
    // Whoever is left stops fighting.
    for (const b of this.bots()) if (b.alive) this.squad.remove(b.id);
    game.showBanner(phase === 'done' ? 'Mission complete' : `Mission failed: ${why}`, 2);
  }

  /** True once the result has been on screen long enough: the server sends everyone back to the lobby. */
  over(game: Game): boolean {
    return this.view.endedAt >= 0 && game.time - this.view.endedAt >= MISSION.endDelay;
  }

  // --- Holding E on things ----------------------------------------------------------------------

  /** The job p is standing at that E would start (laptop, crates, bomb), if any. */
  private taskAt(p: Player): MissionTaskView | null {
    for (const t of this.view.tasks) {
      if (t.done || (t.kind !== 'intel' && t.kind !== 'cache' && t.kind !== 'bomb')) continue;
      if (t.kind === 'cache' && t.blowAt !== undefined) continue;
      if (Math.hypot(p.x - t.x, p.y - t.y) < MISSION.reach) return t;
    }
    return null;
  }

  interact(game: Game, p: Player): boolean {
    const v = this.view;
    if (p.bot || !p.alive || (v.phase !== 'go' && v.phase !== 'exfil')) return false;
    const h = game.objective.hostage;
    const hostageTask = v.tasks.find((t) => t.kind === 'hostage' && !t.done);
    if (h && hostageTask) {
      if (h.escort === p.id) { game.dropHostage(); return true; }
      if (h.escort < 0 && Math.hypot(p.x - h.x, p.y - h.y) < HOSTAGE.reach) { game.escortHostage(p); return true; }
    }
    const t = this.taskAt(p);
    if (!t) return false;
    const [action, time] = t.kind === 'intel' ? ['download', MISSION.downloadTime] as const
      : t.kind === 'cache' ? ['charge', MISSION.chargeTime] as const
      : ['defuse', MISSION.defuseTime] as const;
    p.action = action;
    p.actionLeft = p.actionTotal = time;
    return true;
  }

  keepActing(_game: Game, p: Player): boolean {
    const t = this.taskAt(p);
    return !!t && (p.action === 'download' ? t.kind === 'intel' : p.action === 'charge' ? t.kind === 'cache' : p.action === 'defuse' && t.kind === 'bomb');
  }

  finishAction(game: Game, p: Player): void {
    const t = this.taskAt(p);
    if (!t) return;
    if (t.kind === 'intel') this.complete(t, 'Intel downloaded');
    else if (t.kind === 'cache') {
      t.blowAt = game.time + MISSION.cacheFuse;
      game.sound('plant', t.x, t.y, p.id);
      game.showBanner(`Charge set! Get clear: ${MISSION.cacheFuse} seconds`, 2.5);
    } else if (t.kind === 'bomb') {
      game.objective.bomb = null;
      this.complete(t, 'Bomb defused');
    }
  }

  shot(game: Game, shooter: Player): void {
    if (!shooter.bot) this.squad.shot(game, shooter);
  }

  hurt(game: Game, victim: Player, from: Player | null): void {
    this.squad.hurt(game, victim, from);
    if (victim.bot && from && !from.bot && this.view.alarm === 'off' && victim.alive) this.raiseAlarm(game); // wounded, it shouts
  }
}

function gearCount(p: Player): number {
  // An armor plate taking hits isn't gear being used.
  return p.gearLeft.reduce((a, b, i) => a + (GEAR[p.gear[i]]?.armor ? 0 : b), 0);
}

function grow(r: Rect, by: number): Rect {
  return { x: r.x - by, y: r.y - by, w: r.w + by * 2, h: r.h + by * 2 };
}

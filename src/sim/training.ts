import { resetDoor, respawn, type BotKind, type Director, type Game, type Player } from './game';
import { castRay, clamp, pointInRect } from './geometry';
import { randomSeed } from './housegen';
import { blocksSight, type MapDef, type Room } from './map';
import { PLAYER } from './tuning';
import { GEAR } from './gear';
import type { InputState, Rect } from './types';
import type { WeaponId } from './weapons';
import { BotSquad, type Difficulty, type Point } from './bots';
export type { Difficulty } from './bots';
export { BOT_LEVELS } from './bots';
import { LESSONS } from './lessons';
import { buildTrainingRange, INSTRUCTOR, TRAINING_SPAWN, type Post, type TrainingAction, type TrainingLayout } from './trainingmap';

/**
 * Training mode: one player, the outdoor range, the armory and a big random house.
 * Walk up to a terminal and press E (or use the Esc menu) to fill a building with enemies.
 *
 * Enemy types:
 *   target  - paper target on the range. Never moves or shoots, pops back up after 2 seconds.
 *   guard   - stands still holding an angle (usually on a door), scanning a little. Shoots when it sees you.
 *   patrol  - walks a route. Stops and shoots when it sees you.
 *   hunter  - wanders near its spot, and when it hears a gunshot it walks over to look (opening doors).
 *
 * "Enemy mix" picks which types fill the buildings; "Difficulty" sets how fast and accurate they are.
 */

export type EnemyMix = 'still' | 'mixed' | 'moving';
export type Group = 'range' | 'armory' | 'house';

const MIXES: EnemyMix[] = ['still', 'mixed', 'moving'];
const MIX_NAMES: Record<EnemyMix, string> = { still: 'Still only', mixed: 'Mixed', moving: 'Moving only' };
const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];
const DIFFICULTY_NAMES: Record<Difficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };


const CORNER_SHARE = 0.8; // share of house rooms whose enemy holds a corner instead of a random spot
const TARGET_RESPAWN = 2; // seconds before a paper target pops back up
const PLAYER_RESPAWN = 3;
const STATION_REACH = 70;
const INSTRUCTOR_REACH = 80;

const GUNS: Record<Exclude<BotKind, 'target'>, WeaponId[]> = {
  guard: ['carbine', 'rifle', 'shotgun', 'smg'],
  patrol: ['smg', 'carbine', 'pdw'],
  hunter: ['shotgun', 'smg', 'pdw'],
};



export interface StationView { x: number; y: number; title: string; sub: string }
/** The instructor: where he stands and which lesson he's on (-1 = hasn't started). See lessons.ts. */
export interface InstructorView { x: number; y: number; lesson: number }
export interface TrainingView { info: string; stations: StationView[]; instructor?: InstructorView }

export class Training implements Director {
  layout: TrainingLayout;
  mix: EnemyMix = 'mixed';
  readonly squad: BotSquad;
  private readonly runs: Partial<Record<Group, { start: number; total: number }>> = {};
  private readonly best: Partial<Record<Group, number>> = {};
  /** The instructor's current lesson (an index into LESSONS), -1 before you first talk to him. */
  lesson = -1;
  private readonly downAt = new Map<number, number>(); // human player id -> when they went down

  constructor(private readonly game: Game) {
    this.layout = buildTrainingRange(randomSeed());
    game.setMap(this.layout.map);
    game.director = this;
    game.round = 1;
    this.squad = new BotSquad(game, this.layout.map);
    for (const t of this.layout.targets) {
      this.squad.spawn('target', 'range', { x: t.x, y: t.y, angle: t.angle ?? 0, patrol: t.patrol }, ['pistol', 'pistol']);
    }
  }

  get map(): MapDef { return this.layout.map; }
  get difficulty(): Difficulty { return this.squad.difficulty; }
  set difficulty(d: Difficulty) { this.squad.difficulty = d; }
  private get brains() { return this.squad.brains; }

  // --- Terminals and menu buttons ------------------------------------------------

  action(a: TrainingAction): void {
    const g = this.game;
    switch (a) {
      case 'armory': this.fill('armory'); break;
      case 'house': this.fill('house'); break;
      case 'clear':
        this.removeGroup('armory');
        this.removeGroup('house');
        g.showBanner('Enemies cleared', 1.5);
        break;
      case 'newhouse': {
        this.removeGroup('house');
        this.layout = buildTrainingRange(randomSeed());
        g.setMap(this.layout.map);
        this.squad.setMap(this.layout.map);
        // Anyone standing where the new house's walls are goes back to the plaza.
        for (const p of this.humans()) if (inside(p, this.layout.house)) placeAt(p, TRAINING_SPAWN);
        g.showBanner('New house built', 1.5);
        break;
      }
      case 'mix':
        this.mix = MIXES[(MIXES.indexOf(this.mix) + 1) % MIXES.length];
        g.showBanner(`Enemy mix: ${MIX_NAMES[this.mix]}`, 1.5);
        break;
      case 'difficulty':
        this.difficulty = DIFFICULTIES[(DIFFICULTIES.indexOf(this.difficulty) + 1) % DIFFICULTIES.length];
        g.showBanner(`Difficulty: ${DIFFICULTY_NAMES[this.difficulty]}`, 1.5);
        break;
    }
  }

  /** Sets the mix or difficulty directly (from the Esc menu). */
  setSettings(mix: unknown, difficulty: unknown): void {
    if (MIXES.includes(mix as EnemyMix)) this.mix = mix as EnemyMix;
    if (DIFFICULTIES.includes(difficulty as Difficulty)) this.difficulty = difficulty as Difficulty;
  }

  private fill(group: 'armory' | 'house'): void {
    const g = this.game;
    this.removeGroup(group);
    const area = group === 'armory' ? this.armoryArea() : this.layout.house;
    if (group === 'house') g.repairWalls(); // patch up any walls you blew open
    // Close the building's doors again (the way the map starts).
    g.doors.forEach((d) => { if (inside({ x: d.x + d.w / 2, y: d.y + d.h / 2 }, area)) resetDoor(d); });
    const posts = group === 'armory' ? this.layout.armoryPosts : this.housePosts();
    const kinds = posts.map((p) => (p.patrol ? 'patrol' : 'guard') as BotKind);
    // Enemy mix: still = everyone holds a spot; moving = everyone moves; mixed = a few guards become hunters.
    const guards = kinds.map((k, i) => (k === 'guard' ? i : -1)).filter((i) => i >= 0);
    if (this.mix === 'still') kinds.fill('guard');
    else if (this.mix === 'moving') for (const i of guards) kinds[i] = 'hunter';
    else for (const i of shuffle(guards).slice(0, Math.max(1, Math.round(guards.length / 4)))) kinds[i] = 'hunter';
    posts.forEach((post, i) => {
      const kind = kinds[i];
      const guns = GUNS[kind as Exclude<BotKind, 'target'>];
      this.squad.spawn(kind, group, post, [guns[Math.floor(Math.random() * guns.length)], 'pistol']);
    });
    this.runs[group] = { start: g.time, total: posts.length };
    // A fresh run: your grenades and gadgets are topped up.
    for (const h of this.humans()) h.gearLeft = h.gear.map((id) => GEAR[id].count);
    g.showBanner(`${group === 'armory' ? 'Armory' : 'House'}: ${posts.length} enemies. Go!`, 2);
  }

  private armoryArea(): Rect {
    const r = this.layout.map.indoor[0];
    return { x: r.x - 10, y: r.y - 10, w: r.w + 20, h: r.h + 20 };
  }

  /** One enemy per room of the random house, guarding a door. Hallways get a patroller.
   *  Most hold a corner or crouch behind something, so you have to clear the room properly. */
  private housePosts(): Post[] {
    const posts: Post[] = [];
    const blockers = this.game.moveBlockers();
    for (const room of this.layout.houseRooms) {
      if (room.type === 'hallway') {
        const horizontal = room.w >= room.h;
        const a = horizontal ? { x: room.x + 50, y: room.y + room.h / 2 } : { x: room.x + room.w / 2, y: room.y + 50 };
        const b = horizontal ? { x: room.x + room.w - 50, y: room.y + room.h / 2 } : { x: room.x + room.w / 2, y: room.y + room.h - 50 };
        if (free(a, blockers) && free(b, blockers)) { posts.push({ ...a, angle: 0, patrol: [b] }); continue; }
      }
      const doors = this.game.map.doors.filter((d) => inside({ x: d.x + d.w / 2, y: d.y + d.h / 2 }, grow(room, 24)));
      const look = doors.length ? doors[Math.floor(Math.random() * doors.length)] : { x: room.x + room.w / 2 - 1, y: room.y + room.h / 2, w: 2, h: 0 };
      const corner = doors.length && Math.random() < CORNER_SHARE ? this.cornerSpot(room, look, blockers) : null;
      const spot = corner ?? this.freeSpot(room, blockers);
      if (!spot) continue;
      posts.push({ ...spot, angle: Math.atan2(look.y + look.h / 2 - spot.y, look.x + look.w / 2 - spot.x) });
    }
    return posts;
  }

  private cornerSpot(room: Room, door: Rect, blockers: Rect[]): Point | null {
    return cornerSpot(this.game.map, room, door, blockers);
  }

  private freeSpot(room: Room, blockers: Rect[]): Point | null {
    const doors = this.game.map.doors;
    for (let i = 0; i < 40; i++) {
      const p = { x: room.x + 30 + Math.random() * (room.w - 60), y: room.y + 30 + Math.random() * (room.h - 60) };
      if (!free(p, blockers)) continue;
      if (doors.some((d) => Math.hypot(d.x + d.w / 2 - p.x, d.y + d.h / 2 - p.y) < 90)) continue;
      return p;
    }
    return null;
  }


  private removeGroup(group: Group): void {
    for (const [id, b] of [...this.brains]) {
      if (b.group !== group) continue;
      this.squad.remove(id);
    }
    delete this.runs[group];
  }

  private humans(): Player[] {
    return this.game.players.filter((p) => !p.bot);
  }

  // --- Director hooks ------------------------------------------------------------------

  interact(game: Game, p: Player): boolean {
    if (p.bot) return false;
    if (Math.hypot(INSTRUCTOR.x - p.x, INSTRUCTOR.y - p.y) <= INSTRUCTOR_REACH) {
      this.lesson = (this.lesson + 1) % LESSONS.length;
      return true;
    }
    for (const s of this.layout.stations) {
      if (Math.hypot(s.x - p.x, s.y - p.y) <= STATION_REACH) { this.action(s.action); return true; }
    }
    return false;
  }



  inputs(game: Game, dt: number): Map<number, InputState> {
    return this.squad.inputs(game, dt, this.humans().filter((h) => h.alive));
  }

  shot(game: Game, shooter: Player): void {
    if (!shooter.bot) this.squad.shot(game, shooter);
  }

  hurt(game: Game, victim: Player, from: Player | null): void {
    this.squad.hurt(game, victim, from);
  }

  update(game: Game, dt: number): void {
    void dt;
    // Paper targets pop back up. Players get back up at the plaza.
    for (const p of game.players) {
      const b = this.brains.get(p.id);
      if (p.alive) { if (b) b.diedAt = -1; this.downAt.delete(p.id); continue; }
      if (b) {
        if (b.diedAt < 0) b.diedAt = game.time;
        if (b.kind === 'target' && game.time - b.diedAt >= TARGET_RESPAWN) {
          respawn(p, b.home.x, b.home.y, b.facing);
          b.routeIndex = 1;
        }
      } else {
        const at = this.downAt.get(p.id) ?? game.time;
        this.downAt.set(p.id, at);
        if (at === game.time) game.showBanner('You went down. Back to the plaza in 3...', PLAYER_RESPAWN);
        if (game.time - at >= PLAYER_RESPAWN) respawn(p, TRAINING_SPAWN.x, TRAINING_SPAWN.y, TRAINING_SPAWN.angle);
      }
    }
    // Building cleared?
    for (const group of ['armory', 'house'] as const) {
      const run = this.runs[group];
      if (!run) continue;
      const left = this.enemiesLeft(group);
      if (left > 0) continue;
      const time = game.time - run.start;
      const best = this.best[group];
      const record = best === undefined || time < best;
      if (record) this.best[group] = time;
      game.showBanner(`${group === 'armory' ? 'Armory' : 'House'} cleared in ${clock(time)}${record && best !== undefined ? '  New best!' : ''}`, 4);
      delete this.runs[group];
    }
  }

  private enemiesLeft(group: Group): number {
    let n = 0;
    for (const [id, b] of this.brains) {
      if (b.group === group && this.game.players.find((p) => p.id === id)?.alive) n++;
    }
    return n;
  }

  /** What the HUD shows: enemies left and the clock, plus the terminals' labels. */
  view(): TrainingView {
    const g = this.game;
    const parts: string[] = [];
    for (const group of ['armory', 'house'] as const) {
      const run = this.runs[group];
      if (run) parts.push(`${group === 'armory' ? 'Armory' : 'House'}: ${this.enemiesLeft(group)} of ${run.total} left  ${clock(g.time - run.start)}`);
    }
    const best = (['armory', 'house'] as const).filter((k) => this.best[k] !== undefined)
      .map((k) => `${k === 'armory' ? 'Armory' : 'House'} best ${clock(this.best[k]!)}`);
    const info = [...parts, ...(parts.length ? [] : best)].join('     ');
    const label = (a: TrainingAction): [string, string] => {
      switch (a) {
        case 'armory': return [this.runs.armory ? 'Restart armory' : 'Fill armory', `${this.layout.armoryPosts.length} enemies`];
        case 'house': return [this.runs.house ? 'Restart house' : 'Fill house', `about ${this.layout.houseRooms.length} enemies`];
        case 'newhouse': return ['New random house', 'builds a different one'];
        case 'clear': return ['Clear enemies', 'empties both buildings'];
        case 'mix': return [`Enemy mix: ${MIX_NAMES[this.mix]}`, 'still / mixed / moving'];
        case 'difficulty': return [`Difficulty: ${DIFFICULTY_NAMES[this.difficulty]}`, 'easy / normal / hard'];
      }
    };
    return {
      info,
      stations: this.layout.stations.map((s) => { const [title, sub] = label(s.action); return { x: s.x, y: s.y, title, sub }; }),
      instructor: { x: INSTRUCTOR.x, y: INSTRUCTOR.y, lesson: this.lesson },
    };
  }

  // --- Bot brains --------------------------------------------------------------------



}

// --- Small helpers -------------------------------------------------------------------



/** A spot off to the side of the door, tucked into a corner or against furniture, that still sees
 *  just inside the door. Someone walking in has to turn to find the bot (a "corner hold"). */
export function cornerSpot(map: MapDef, room: Room, door: Rect, blockers: Rect[]): Point | null {
  const sight = map.blocks.filter((b) => blocksSight(b.kind));
  const dc = { x: door.x + door.w / 2, y: door.y + door.h / 2 };
  // Which way is "into the room" from the door: across the door's thin side, towards the room's middle.
  const across = door.w < door.h ? { x: Math.sign(room.x + room.w / 2 - dc.x) || 1, y: 0 } : { x: 0, y: Math.sign(room.y + room.h / 2 - dc.y) || 1 };
  const entry = { x: dc.x + across.x * 34, y: dc.y + across.y * 34 };
  let best: Point | null = null, bestScore = Infinity;
  for (let y = room.y + 24; y <= room.y + room.h - 24; y += 12) {
    for (let x = room.x + 24; x <= room.x + room.w - 24; x += 12) {
      const p = { x, y };
      if (!free(p, blockers)) continue;
      const vx = x - dc.x, vy = y - dc.y, dist = Math.hypot(vx, vy);
      if (dist < 90 || dist > 420) continue;
      const d = Math.hypot(entry.x - x, entry.y - y);
      if (castRay(x, y, Math.atan2(entry.y - y, entry.x - x), d, sight) < d - 1) continue; // must see the doorway
      // Angle away from straight in through the door: about 65 degrees is a good corner hold.
      const angle = Math.acos(clamp((vx * across.x + vy * across.y) / dist, -1, 1));
      // Snug against a wall or a piece of furniture is better than standing in the open.
      const snug = blockers.some((b) => pointInRect(x, y, b, PLAYER.radius + 22));
      const score = Math.abs(angle - 1.13) * 200 + (snug ? 0 : 60) + Math.abs(dist - 200) * 0.15 + Math.random() * 30;
      if (score < bestScore) { bestScore = score; best = p; }
    }
  }
  return best;
}

function placeAt(p: Player, s: { x: number; y: number; angle: number }): void {
  p.x = s.x; p.y = s.y; p.vx = p.vy = 0; p.aim = s.angle;
}

function inside(p: Point, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

function grow(r: Rect, by: number): Rect {
  return { x: r.x - by, y: r.y - by, w: r.w + by * 2, h: r.h + by * 2 };
}

/** True if a player could stand here without touching anything. */
function free(p: Point, blockers: Rect[]): boolean {
  const r = PLAYER.radius + 6;
  return !blockers.some((b) => pointInRect(p.x, p.y, b, r));
}

function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function clock(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

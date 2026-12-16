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
export type Group = 'range' | 'armory' | 'house' | 'tools';

/** Range tools (Esc menu): bots you spawn around yourself, and how they act.
 *   still  - paper target that stands still. Pops back up 2 seconds after you drop it.
 *   strafe - paper target that walks side to side. Pops back up too.
 *   popup  - reaction drill: targets appear one at a time at random spots on your screen, after a
 *            random wait. Drop one and it vanishes, and another appears somewhere else.
 *   shoot  - a soldier who holds its spot and shoots back.
 *   rush   - a soldier who runs straight at you, shooting. */
export type RangeBehavior = 'still' | 'strafe' | 'popup' | 'shoot' | 'rush';
export const RANGE_BEHAVIORS: RangeBehavior[] = ['still', 'strafe', 'popup', 'shoot', 'rush'];
export const RANGE_MAX = 12; // most range-tool bots at once
const POPUP_WAIT = [0.8, 2.5]; // seconds before the next pop-up target appears (random in between)
const TOOL_REACH = 560; // range-tool bots appear at most this far in front of you
const TOOL_BODY_TIME = 3; // seconds a downed soldier stays on the floor before it's cleared away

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
export interface TrainingView {
  info: string; stations: StationView[]; instructor?: InstructorView;
  tools?: number[]; // ids of the range-tool bots, so your screen can time your reactions to them
}

export class Training implements Director {
  layout: TrainingLayout;
  mix: EnemyMix = 'mixed';
  readonly squad: BotSquad;
  private readonly runs: Partial<Record<Group, { start: number; total: number }>> = {};
  private readonly best: Partial<Record<Group, number>> = {};
  /** The instructor's current lesson (an index into LESSONS), -1 before you first talk to him. */
  lesson = -1;
  private readonly downAt = new Map<number, number>(); // human player id -> when they went down
  /** Reaction drill: when each waiting pop-up target appears (game time). */
  private popups: number[] = [];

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
        this.clearTools();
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

  // --- Range tools ---------------------------------------------------------------------

  /** Spawns `count` bots of one behavior in front of you, on your screen and in plain sight. */
  spawnTools(behavior: RangeBehavior, count: number): void {
    const g = this.game;
    const me = this.humans().find((h) => h.alive);
    if (!me || !RANGE_BEHAVIORS.includes(behavior)) return;
    const room = RANGE_MAX - this.toolCount() - this.popups.length;
    const n = Math.max(0, Math.min(Math.floor(count) || 1, room));
    if (n === 0) { g.showBanner(`That's the most at once (${RANGE_MAX}). Clear some first.`, 2); return; }
    if (behavior === 'popup') {
      // The first one shows up quickly, the rest are staggered.
      for (let i = 0; i < n; i++) this.popups.push(g.time + 0.6 + i * 0.7 + Math.random() * 0.6);
      g.showBanner(`Reaction drill: shoot each target as soon as it appears`, 2.5);
      return;
    }
    let made = 0;
    for (let i = 0; i < n; i++) if (this.spawnTool(behavior, me)) made++;
    if (!made) g.showBanner('No open space around you. Step somewhere clearer.', 2);
  }

  /** Removes every range-tool bot and stops the reaction drill. */
  clearTools(): void {
    this.removeGroup('tools');
    this.popups = [];
  }

  private toolCount(): number {
    let n = 0;
    for (const b of this.brains.values()) if (b.group === 'tools') n++;
    return n;
  }

  private spawnTool(behavior: RangeBehavior, me: Player): boolean {
    const spot = this.toolSpot(me, behavior === 'rush' ? 320 : 200);
    if (!spot) return false;
    const face = Math.atan2(me.y - spot.y, me.x - spot.x);
    const post: Post = { ...spot, angle: face };
    if (behavior === 'strafe') {
      // Walk side to side, across your line of fire, as far as there's room (up to 150 each way).
      const side = face + Math.PI / 2;
      const blockers = this.game.moveBlockers();
      const reach = (dir: number) => {
        let d = 150;
        while (d > 30 && !(this.game.clearLine(spot.x, spot.y, spot.x + Math.cos(dir) * d, spot.y + Math.sin(dir) * d, false)
          && free({ x: spot.x + Math.cos(dir) * d, y: spot.y + Math.sin(dir) * d }, blockers))) d -= 20;
        return d;
      };
      const a = reach(side), b = reach(side + Math.PI);
      post.x = spot.x + Math.cos(side) * a; post.y = spot.y + Math.sin(side) * a;
      post.patrol = [{ x: spot.x - Math.cos(side) * b, y: spot.y - Math.sin(side) * b }];
    }
    let bot: Player;
    if (behavior === 'still' || behavior === 'strafe' || behavior === 'popup') {
      bot = this.squad.spawn('target', 'tools', post, ['pistol', 'pistol']);
    } else {
      const kind = behavior === 'shoot' ? 'guard' : 'hunter';
      const guns = GUNS[kind];
      bot = this.squad.spawn(kind, 'tools', post, [guns[Math.floor(Math.random() * guns.length)], 'pistol'], behavior === 'rush');
    }
    const brain = this.brains.get(bot.id);
    if (brain) brain.tool = behavior;
    return true;
  }

  /** A random free spot in front of you (inside your vision cone, on your screen) that you can see, at least `min` away. */
  private toolSpot(me: Player, min: number): Point | null {
    const g = this.game;
    const blockers = g.moveBlockers();
    const taken = g.players.filter((p) => p.alive && p !== me);
    for (let i = 0; i < 120; i++) {
      // Wide misses first, then closer to straight ahead if the room is tight.
      const spread = (i < 60 ? 0.75 : 0.45) * (Math.random() * 2 - 1);
      const d = min + Math.random() * (TOOL_REACH - min);
      const p = { x: me.x + Math.cos(me.aim + spread) * d, y: me.y + Math.sin(me.aim + spread) * d };
      if (Math.abs(p.y - me.y) > 380 || p.x < 60 || p.y < 60 || p.x > g.map.width - 60 || p.y > g.map.height - 60) continue;
      if (!free(p, blockers) || taken.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < 60)) continue;
      if (!g.clearLine(me.x, me.y, p.x, p.y, false) || !g.canSeePoint(me, p.x, p.y)) continue;
      return p;
    }
    return null;
  }

  /** Range tools each tick: pop-up targets appear on time, downed ones go away. */
  private updateTools(game: Game): void {
    const me = this.humans().find((h) => h.alive);
    for (const [id, b] of [...this.brains]) {
      if (b.group !== 'tools' || b.diedAt < 0) continue;
      const gone = b.tool === 'popup' ? 0.35 : b.tool === 'shoot' || b.tool === 'rush' ? TOOL_BODY_TIME : Infinity;
      if (game.time - b.diedAt < gone) continue;
      this.squad.remove(id);
      if (b.tool === 'popup') this.popups.push(game.time + POPUP_WAIT[0] + Math.random() * (POPUP_WAIT[1] - POPUP_WAIT[0]));
    }
    if (!me) return; // wait for you to get back up
    const due = this.popups.filter((t) => t <= game.time);
    if (!due.length) return;
    this.popups = this.popups.filter((t) => t > game.time);
    // No room right now (say you're in a closet): try again shortly.
    for (let i = 0; i < due.length; i++) if (!this.spawnTool('popup', me)) this.popups.push(game.time + 0.3);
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
        if (b.kind === 'target' && b.tool !== 'popup' && game.time - b.diedAt >= TARGET_RESPAWN) {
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
    this.updateTools(game);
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
      tools: [...this.brains].filter(([, b]) => b.group === 'tools').map(([id]) => id),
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

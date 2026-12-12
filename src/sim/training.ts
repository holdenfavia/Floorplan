import { respawn, type BotKind, type Director, type Game, type Player } from './game';
import { angleDiff, clamp, TAU } from './geometry';
import { randomSeed } from './housegen';
import type { MapDef, Room } from './map';
import { PLAYER } from './tuning';
import { GEAR } from './gear';
import { emptyInput, type InputState, type Rect } from './types';
import { WEAPONS, type Loadout, type WeaponId } from './weapons';
import { buildTrainingRange, TRAINING_SPAWN, type Post, type TrainingAction, type TrainingLayout } from './trainingmap';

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
export type Difficulty = 'easy' | 'normal' | 'hard';
export type Group = 'range' | 'armory' | 'house';

const MIXES: EnemyMix[] = ['still', 'mixed', 'moving'];
const MIX_NAMES: Record<EnemyMix, string> = { still: 'Still only', mixed: 'Mixed', moving: 'Moving only' };
const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];
const DIFFICULTY_NAMES: Record<Difficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

/** How good the enemies are. reaction: seconds after first seeing you before they shoot.
 *  turnSpeed: radians per second they can swing their aim. aimError: how far off their first shots are (radians).
 *  pause: extra seconds between their trigger pulls. */
export const BOT_LEVELS: Record<Difficulty, { reaction: number; turnSpeed: number; aimError: number; pause: number }> = {
  easy: { reaction: 0.8, turnSpeed: 2.5, aimError: 0.14, pause: 0.45 },
  normal: { reaction: 0.5, turnSpeed: 4.5, aimError: 0.08, pause: 0.25 },
  hard: { reaction: 0.3, turnSpeed: 7, aimError: 0.04, pause: 0.1 },
};

const TARGET_RESPAWN = 2; // seconds before a paper target pops back up
const PLAYER_RESPAWN = 3;
const HEARING = 900; // hunters hear gunshots this far away
const WALK = 0.5; // bots walk at half speed (a careful pace)
const STATION_REACH = 70;

const NAMES: Record<BotKind, string> = { target: '', guard: 'Guard', patrol: 'Patrol', hunter: 'Hunter' };
const GUNS: Record<Exclude<BotKind, 'target'>, WeaponId[]> = {
  guard: ['carbine', 'rifle', 'shotgun', 'smg'],
  patrol: ['smg', 'carbine', 'pdw'],
  hunter: ['shotgun', 'smg', 'pdw'],
};

interface Point { x: number; y: number }

/** What one bot is thinking. */
interface Brain {
  kind: BotKind;
  group: Group;
  home: Point;
  facing: number; // the angle it holds when nothing is going on
  route: Point[]; // patrol / moving target: walk these in a loop
  routeIndex: number;
  aim: number;
  seenFor: number; // seconds it has had you in sight
  lastSeen: Point | null;
  lastSeenAt: number;
  alertAngle: number | null; // got shot from here: turn to look
  alertUntil: number;
  goal: Point | null; // hunters: where they're walking to
  path: Point[];
  nextWander: number;
  trigger: number; // seconds until it may pull the trigger again
  errorSign: number;
  scanPhase: number;
  stuck: number;
  lastPos: Point;
  doorWait: number;
  diedAt: number;
}

export interface StationView { x: number; y: number; title: string; sub: string }
export interface TrainingView { info: string; stations: StationView[] }

export class Training implements Director {
  layout: TrainingLayout;
  mix: EnemyMix = 'mixed';
  difficulty: Difficulty = 'normal';
  private readonly brains = new Map<number, Brain>();
  private readonly runs: Partial<Record<Group, { start: number; total: number }>> = {};
  private readonly best: Partial<Record<Group, number>> = {};
  private readonly downAt = new Map<number, number>(); // human player id -> when they went down
  private nav: NavGrid;

  constructor(private readonly game: Game) {
    this.layout = buildTrainingRange(randomSeed());
    game.setMap(this.layout.map);
    game.director = this;
    game.round = 1;
    this.nav = new NavGrid(this.layout.map);
    for (const t of this.layout.targets) {
      this.spawn('target', 'range', { x: t.x, y: t.y, angle: 0, patrol: t.patrol }, ['pistol', 'pistol']);
    }
  }

  get map(): MapDef { return this.layout.map; }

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
        this.nav = new NavGrid(this.layout.map);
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
    // Close the building's doors again (the way the map starts).
    g.doors.forEach((d, i) => { if (inside({ x: d.x + d.w / 2, y: d.y + d.h / 2 }, area)) d.open = g.map.doors[i].startsOpen; });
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
      this.spawn(kind, group, post, [guns[Math.floor(Math.random() * guns.length)], 'pistol']);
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

  /** One enemy per room of the random house, guarding a door. Hallways get a patroller. */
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
      const spot = this.freeSpot(room, blockers);
      if (!spot) continue;
      const doors = this.game.map.doors.filter((d) => inside({ x: d.x + d.w / 2, y: d.y + d.h / 2 }, grow(room, 24)));
      const look = doors.length ? doors[Math.floor(Math.random() * doors.length)] : { x: room.x + room.w / 2 - 1, y: room.y + room.h / 2, w: 2, h: 0 };
      posts.push({ ...spot, angle: Math.atan2(look.y + look.h / 2 - spot.y, look.x + look.w / 2 - spot.x) });
    }
    return posts;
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

  private spawn(kind: BotKind, group: Group, post: Post, loadout: Loadout): void {
    const p = this.game.addBot(NAMES[kind], 1, loadout, post.x, post.y, post.angle, kind);
    this.brains.set(p.id, {
      kind, group, home: { x: post.x, y: post.y }, facing: post.angle,
      route: post.patrol ? [{ x: post.x, y: post.y }, ...post.patrol] : [], routeIndex: 1,
      aim: post.angle, seenFor: 0, lastSeen: null, lastSeenAt: -99, alertAngle: null, alertUntil: 0,
      goal: null, path: [], nextWander: this.game.time + 2 + Math.random() * 3,
      trigger: 0, errorSign: Math.random() < 0.5 ? -1 : 1, scanPhase: Math.random() * TAU,
      stuck: 0, lastPos: { x: post.x, y: post.y }, doorWait: 0, diedAt: -1,
    });
  }

  private removeGroup(group: Group): void {
    for (const [id, b] of [...this.brains]) {
      if (b.group !== group) continue;
      this.brains.delete(id);
      this.game.removePlayer(id);
    }
    delete this.runs[group];
  }

  private humans(): Player[] {
    return this.game.players.filter((p) => !p.bot);
  }

  // --- Director hooks ------------------------------------------------------------------

  interact(game: Game, p: Player): boolean {
    if (p.bot) return false;
    for (const s of this.layout.stations) {
      if (Math.hypot(s.x - p.x, s.y - p.y) <= STATION_REACH) { this.action(s.action); return true; }
    }
    return false;
  }

  shot(game: Game, shooter: Player): void {
    if (shooter.bot) return;
    for (const [id, b] of this.brains) {
      if (b.kind !== 'hunter') continue;
      const bot = game.players.find((o) => o.id === id);
      if (!bot?.alive || Math.hypot(bot.x - shooter.x, bot.y - shooter.y) > HEARING) continue;
      if (game.time - b.lastSeenAt < 1) continue; // already fighting
      b.goal = { x: shooter.x, y: shooter.y };
      b.path = this.nav.path(bot, b.goal);
    }
  }

  hurt(game: Game, victim: Player, from: Player | null): void {
    const b = this.brains.get(victim.id);
    if (!b || !from) return;
    // Shot by someone it can't see: spin round to look.
    b.alertAngle = Math.atan2(from.y - victim.y, from.x - victim.x);
    b.alertUntil = game.time + 3;
    if (b.kind === 'hunter') { b.goal = { x: from.x, y: from.y }; b.path = this.nav.path(victim, b.goal); }
  }

  inputs(game: Game, dt: number): Map<number, InputState> {
    const out = new Map<number, InputState>();
    const humans = this.humans().filter((h) => h.alive);
    for (const p of game.players) {
      const b = this.brains.get(p.id);
      if (!b || !p.alive) continue;
      out.set(p.id, b.kind === 'target' ? this.targetInput(p, b) : this.enemyInput(game, p, b, humans, dt));
    }
    return out;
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
    };
  }

  // --- Bot brains --------------------------------------------------------------------

  private targetInput(p: Player, b: Brain): InputState {
    const inp = emptyInput(b.facing);
    if (b.route.length) {
      const goal = b.route[b.routeIndex % b.route.length];
      if (Math.hypot(goal.x - p.x, goal.y - p.y) < 8) b.routeIndex++;
      walkToward(inp, p, goal, 0.45);
    }
    return inp;
  }

  private enemyInput(game: Game, p: Player, b: Brain, humans: Player[], dt: number): InputState {
    const lvl = BOT_LEVELS[this.difficulty];
    const inp = emptyInput(b.aim);
    b.trigger = Math.max(0, b.trigger - dt);
    b.doorWait = Math.max(0, b.doorWait - dt);

    // Who can it see right now? (Uses the same vision cone and walls as players.)
    let target: Player | null = null;
    let best = Infinity;
    for (const h of humans) {
      const d = Math.hypot(h.x - p.x, h.y - p.y);
      if (d < best && game.canSee(p, h)) { best = d; target = h; }
    }

    let want = b.facing;
    if (target) {
      b.seenFor += dt;
      b.lastSeen = { x: target.x, y: target.y };
      b.lastSeenAt = game.time;
      b.goal = null;
      b.path = [];
      const exact = Math.atan2(target.y - p.y, target.x - p.x);
      // Early shots are a bit off; they get sharper the longer they watch you.
      const error = lvl.aimError * b.errorSign * Math.max(0, 1 - b.seenFor / 1.5);
      want = exact + error;
      b.aim = turnToward(b.aim, want, lvl.turnSpeed * dt);
      const w = WEAPONS[p.loadout[p.weaponIndex]];
      if (b.seenFor >= lvl.reaction && Math.abs(angleDiff(b.aim, want)) < 0.1 && b.trigger <= 0) {
        inp.firePressed = true;
        inp.fireHeld = true;
        b.trigger = (w.burstCount ?? 1) > 1 ? w.fireInterval + lvl.pause : Math.max(w.fireInterval, 0.12) + lvl.pause;
      }
      inp.aimAngle = b.aim;
      inp.aimDistance = best;
      return inp;
    }
    b.seenFor = Math.max(0, b.seenFor - dt * 2);

    const w = WEAPONS[p.loadout[p.weaponIndex]];
    if (p.ammo[p.weaponIndex] < w.magazineSize / 2 && p.reloadLeft <= 0) inp.reloadPressed = true;

    // Just lost sight of you: keep the gun on where you were for a moment.
    if (b.lastSeen && game.time - b.lastSeenAt < 2.5) {
      want = Math.atan2(b.lastSeen.y - p.y, b.lastSeen.x - p.x);
      if (b.kind === 'hunter' && game.time - b.lastSeenAt > 0.8 && !b.goal) {
        b.goal = { ...b.lastSeen };
        b.path = this.nav.path(p, b.goal);
      }
    } else if (b.alertAngle !== null && game.time < b.alertUntil) {
      want = b.alertAngle; // got shot: look that way
    } else {
      b.alertAngle = null;
      if (b.kind === 'patrol' && b.route.length) {
        const goal = b.route[b.routeIndex % b.route.length];
        if (Math.hypot(goal.x - p.x, goal.y - p.y) < 12) b.routeIndex++;
        if (!b.path.length || b.goal !== goal) { b.goal = goal; b.path = this.nav.path(p, goal); }
      } else if (b.kind === 'hunter' && !b.goal && game.time >= b.nextWander) {
        // Wander a little around its spot so it's never quite where you expect.
        const a = Math.random() * TAU, r = 60 + Math.random() * 160;
        const spot = { x: b.home.x + Math.cos(a) * r, y: b.home.y + Math.sin(a) * r };
        b.nextWander = game.time + 3 + Math.random() * 4;
        if (this.nav.open(spot)) { b.goal = spot; b.path = this.nav.path(p, spot); }
      }
      // Guards scan slowly back and forth around the angle they hold.
      want = b.facing + Math.sin(game.time * 0.6 + b.scanPhase) * 0.35;
    }

    // Walk along the path, facing where it's going.
    if (b.goal) {
      while (b.path.length && Math.hypot(b.path[0].x - p.x, b.path[0].y - p.y) < 14) b.path.shift();
      if (!b.path.length) {
        if (b.kind !== 'patrol') { b.facing = b.aim; }
        b.goal = null;
      } else {
        const next = b.path[0];
        walkToward(inp, p, next, b.kind === 'hunter' && game.time - b.lastSeenAt < 6 ? 0.7 : WALK);
        want = Math.atan2(next.y - p.y, next.x - p.x);
        this.openDoorsAhead(game, p, b, inp);
        // Stuck on something (a closed door, another bot)? Try a fresh path soon.
        const moved = Math.hypot(p.x - b.lastPos.x, p.y - b.lastPos.y);
        b.stuck = moved < 0.3 ? b.stuck + dt : 0;
        if (b.stuck > 1.2) { b.stuck = 0; b.path = this.nav.path(p, b.goal); if (b.path.length === 0) b.goal = null; }
      }
    }
    b.lastPos = { x: p.x, y: p.y };
    b.aim = turnToward(b.aim, want, lvl.turnSpeed * 0.6 * dt);
    inp.aimAngle = b.aim;
    return inp;
  }

  /** Bots open closed doors in their way (pressing E like a player). */
  private openDoorsAhead(game: Game, p: Player, b: Brain, inp: InputState): void {
    if (b.doorWait > 0) return;
    for (const d of game.doors) {
      if (d.open) continue;
      const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
      if (Math.hypot(cx - p.x, cy - p.y) > 55) continue;
      const toward = b.path.slice(0, 4).some((q) => Math.hypot(q.x - cx, q.y - cy) < 50);
      if (!toward) continue;
      inp.interactPressed = true;
      b.doorWait = 1;
      return;
    }
  }
}

// --- Small helpers -------------------------------------------------------------------

function walkToward(inp: InputState, p: Point, goal: Point, speed: number): void {
  const dx = goal.x - p.x, dy = goal.y - p.y, d = Math.hypot(dx, dy);
  if (d < 1) return;
  const s = Math.min(speed, d / 30); // slow down when arriving
  inp.moveX = (dx / d) * s;
  inp.moveY = (dy / d) * s;
}

function turnToward(from: number, to: number, maxStep: number): number {
  return from + clamp(angleDiff(from, to), -maxStep, maxStep);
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
  return !blockers.some((b) => p.x > b.x - r && p.x < b.x + b.w + r && p.y > b.y - r && p.y < b.y + b.h + r);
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

// --- Path finding for bots ----------------------------------------------------------------

/** A grid over the map that says where a bot can stand (doors count as open, since bots open them).
 *  path() finds the shortest way with a breadth-first search, then straightens it out. */
class NavGrid {
  private readonly cell = 20;
  private readonly cols: number;
  private readonly rows: number;
  private readonly blocked: Uint8Array;

  constructor(map: MapDef) {
    this.cols = Math.ceil(map.width / this.cell);
    this.rows = Math.ceil(map.height / this.cell);
    this.blocked = new Uint8Array(this.cols * this.rows);
    const r = PLAYER.radius + 2;
    for (const b of map.blocks) {
      const cx0 = Math.max(0, Math.floor((b.x - r) / this.cell)), cx1 = Math.min(this.cols - 1, Math.floor((b.x + b.w + r) / this.cell));
      const cy0 = Math.max(0, Math.floor((b.y - r) / this.cell)), cy1 = Math.min(this.rows - 1, Math.floor((b.y + b.h + r) / this.cell));
      for (let cy = cy0; cy <= cy1; cy++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          const px = (cx + 0.5) * this.cell, py = (cy + 0.5) * this.cell;
          const dx = px - clamp(px, b.x, b.x + b.w), dy = py - clamp(py, b.y, b.y + b.h);
          if (dx * dx + dy * dy < r * r) this.blocked[cy * this.cols + cx] = 1;
        }
      }
    }
  }

  private index(p: Point): number {
    const cx = clamp(Math.floor(p.x / this.cell), 0, this.cols - 1), cy = clamp(Math.floor(p.y / this.cell), 0, this.rows - 1);
    return cy * this.cols + cx;
  }

  open(p: Point): boolean {
    return !this.blocked[this.index(p)];
  }

  /** The nearest open cell to i (bots standing right against a wall can be in a "blocked" cell). */
  private nearestOpen(i: number): number {
    if (!this.blocked[i]) return i;
    const cx = i % this.cols, cy = Math.floor(i / this.cols);
    for (let r = 1; r < 4; r++) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) continue;
        if (!this.blocked[y * this.cols + x]) return y * this.cols + x;
      }
    }
    return -1;
  }

  path(from: Point, to: Point): Point[] {
    const start = this.nearestOpen(this.index(from)), goal = this.nearestOpen(this.index(to));
    if (start < 0 || goal < 0) return [];
    const came = new Int32Array(this.cols * this.rows).fill(-1);
    came[start] = start;
    const queue = new Int32Array(this.cols * this.rows);
    let head = 0, tail = 0;
    queue[tail++] = start;
    const steps = [1, -1, this.cols, -this.cols];
    while (head < tail) {
      const c = queue[head++];
      if (c === goal) break;
      const cx = c % this.cols;
      for (const s of steps) {
        const n = c + s;
        if (n < 0 || n >= came.length || came[n] >= 0 || this.blocked[n]) continue;
        if ((s === 1 && cx === this.cols - 1) || (s === -1 && cx === 0)) continue;
        came[n] = c;
        queue[tail++] = n;
      }
    }
    if (came[goal] < 0) return [];
    const cells: Point[] = [];
    for (let c = goal; c !== start; c = came[c]) cells.push({ x: (c % this.cols + 0.5) * this.cell, y: (Math.floor(c / this.cols) + 0.5) * this.cell });
    cells.reverse();
    // Straighten: skip ahead to the furthest point that can be walked to in a straight line.
    const out: Point[] = [];
    let at: Point = from;
    let i = 0;
    while (i < cells.length) {
      let j = cells.length - 1;
      while (j > i && !this.straight(at, cells[j])) j--;
      out.push(cells[j]);
      at = cells[j];
      i = j + 1;
    }
    return out;
  }

  /** Can a bot walk straight from a to b? Checks the grid every half cell. */
  private straight(a: Point, b: Point): boolean {
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.ceil(d / (this.cell / 2));
    for (let k = 1; k < n; k++) {
      if (this.blocked[this.index({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n })]) return false;
    }
    return true;
  }
}

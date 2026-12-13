import { type BotKind, type Game, type Player } from './game';
import { angleDiff, clamp, TAU } from './geometry';
import type { MapDef } from './map';
import { PLAYER } from './tuning';
import { emptyInput, type InputState } from './types';
import { WEAPONS, type Loadout } from './weapons';
import type { Post } from './trainingmap';

/**
 * Computer-controlled enemies: what they see, how they aim, how they walk (with path finding)
 * and open doors. Used by the training range and by Last Stand.
 *
 *   guard   - stands still holding an angle, scanning a little. Shoots when it sees you.
 *   patrol  - walks a route. Stops and shoots when it sees you.
 *   hunter  - wanders near its spot, and when it hears a gunshot it walks over to look (opening doors).
 *             With seek on (Last Stand) it heads straight for the nearest player instead of wandering.
 */

export type Difficulty = 'easy' | 'normal' | 'hard';

/** How good the enemies are. reaction: seconds after first seeing you before they shoot.
 *  turnSpeed: radians per second they can swing their aim. aimError: how far off their first shots are (radians).
 *  pause: extra seconds between their trigger pulls. */
export const BOT_LEVELS: Record<Difficulty, { reaction: number; turnSpeed: number; aimError: number; pause: number }> = {
  easy: { reaction: 0.8, turnSpeed: 2.5, aimError: 0.14, pause: 0.45 },
  normal: { reaction: 0.5, turnSpeed: 4.5, aimError: 0.08, pause: 0.25 },
  hard: { reaction: 0.3, turnSpeed: 7, aimError: 0.04, pause: 0.1 },
};

const HEARING = 900; // hunters hear gunshots this far away

/** Bots only shoot at players inside this box around themselves, so they never fire from off your screen.
 *  Your screen shows 900 world units top to bottom (WORLD_HEIGHT_ON_SCREEN in client/main.ts) and about
 *  1600 side to side on a usual widescreen, centred near you. The box is a bit smaller than that,
 *  and wider east-west than north-south to match the screen's shape. Numbers are half widths. */
export const BOT_RANGE_X = 640;
export const BOT_RANGE_Y = 360;

/** Is `other` close enough for a bot at `p` to engage (inside the screen-shaped box)? */
export function inBotRange(p: { x: number; y: number }, other: { x: number; y: number }): boolean {
  return Math.abs(other.x - p.x) <= BOT_RANGE_X && Math.abs(other.y - p.y) <= BOT_RANGE_Y;
}
const WALK = 0.5; // bots walk at half speed (a careful pace)

export const NAMES: Record<BotKind, string> = { target: '', guard: 'Guard', patrol: 'Patrol', hunter: 'Hunter' };

export interface Point { x: number; y: number }

/** What one bot is thinking. */
interface Brain {
  kind: BotKind;
  group: string; // which set of bots it belongs to (training: range/armory/house)
  seek?: boolean; // Last Stand: always heads for the nearest player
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
  doorHold: number; // seconds left holding E on a door it is swinging open
  diedAt: number;
}

/** A set of bots and their brains, on one map. */
export class BotSquad {
  readonly brains = new Map<number, Brain>();
  difficulty: Difficulty = 'normal';
  nav: NavGrid;

  constructor(private readonly game: Game, map: MapDef) {
    this.nav = new NavGrid(map);
  }

  /** Call when the map changes, so paths follow the new walls. */
  setMap(map: MapDef): void {
    this.nav = new NavGrid(map);
  }

  spawn(kind: BotKind, group: string, post: Post, loadout: Loadout, seek = false): Player {
    const p = this.game.addBot(NAMES[kind], 1, loadout, post.x, post.y, post.angle, kind);
    this.brains.set(p.id, {
      kind, group, home: { x: post.x, y: post.y }, facing: post.angle,
      route: post.patrol ? [{ x: post.x, y: post.y }, ...post.patrol] : [], routeIndex: 1,
      aim: post.angle, seenFor: 0, lastSeen: null, lastSeenAt: -99, alertAngle: null, alertUntil: 0,
      goal: null, path: [], nextWander: this.game.time + 2 + Math.random() * 3,
      trigger: 0, errorSign: Math.random() < 0.5 ? -1 : 1, scanPhase: Math.random() * TAU,
      stuck: 0, lastPos: { x: post.x, y: post.y }, doorWait: 0, doorHold: 0, diedAt: -1, seek,
    });
    return p;
  }

  /** Takes a bot out of the game. */
  remove(id: number): void {
    this.brains.delete(id);
    this.game.removePlayer(id);
  }

  /** Inputs for every living bot this tick. `humans` are the players they hunt. */
  inputs(game: Game, dt: number, humans: Player[]): Map<number, InputState> {
    const out = new Map<number, InputState>();
    for (const p of game.players) {
      const b = this.brains.get(p.id);
      if (!b || !p.alive) continue;
      out.set(p.id, b.kind === 'target' ? this.targetInput(p, b) : this.enemyInput(game, p, b, humans, dt));
    }
    return out;
  }

  /** Hunters who hear a player's gunshot walk over to look. */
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

  targetInput(p: Player, b: Brain): InputState {
    const inp = emptyInput(b.facing);
    if (b.route.length) {
      const goal = b.route[b.routeIndex % b.route.length];
      if (Math.hypot(goal.x - p.x, goal.y - p.y) < 8) b.routeIndex++;
      walkToward(inp, p, goal, 0.45);
    }
    return inp;
  }

  enemyInput(game: Game, p: Player, b: Brain, humans: Player[], dt: number): InputState {
    const lvl = BOT_LEVELS[this.difficulty];
    const inp = emptyInput(b.aim);
    b.trigger = Math.max(0, b.trigger - dt);
    b.doorWait = Math.max(0, b.doorWait - dt);
    b.doorHold = Math.max(0, b.doorHold - dt);
    if (b.doorHold > 0) inp.interactHeld = true;

    // Who can it see right now? (Uses the same vision cone and walls as players.)
    let target: Player | null = null;
    let best = Infinity;
    for (const h of humans) {
      const d = Math.hypot(h.x - p.x, h.y - p.y);
      if (d < best && inBotRange(p, h) && game.canSee(p, h)) { best = d; target = h; }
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
      } else if (b.seek && !b.goal && game.time >= b.nextWander && humans.length) {
        // Last Stand: go after the nearest player, checking again every couple of seconds.
        const near = humans.reduce((m, h) => (Math.hypot(h.x - p.x, h.y - p.y) < Math.hypot(m.x - p.x, m.y - p.y) ? h : m));
        b.nextWander = game.time + 2 + Math.random() * 2;
        b.goal = { x: near.x, y: near.y };
        b.path = this.nav.path(p, b.goal);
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
        walkToward(inp, p, next, b.kind === 'hunter' && (b.seek || game.time - b.lastSeenAt < 6) ? 0.7 : WALK);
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

  /** Bots open closed doors in their way (holding E like a player until it swings wide open). */
  private openDoorsAhead(game: Game, p: Player, b: Brain, inp: InputState): void {
    if (b.doorWait > 0) return;
    for (const d of game.doors) {
      if (d.open) continue;
      const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
      if (Math.hypot(cx - p.x, cy - p.y) > 55) continue;
      const toward = b.path.slice(0, 4).some((q) => Math.hypot(q.x - cx, q.y - cy) < 50);
      if (!toward) continue;
      inp.interactPressed = true;
      inp.interactHeld = true;
      b.doorHold = 0.95;
      b.doorWait = 1.4;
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

// --- Path finding for bots ----------------------------------------------------------------

/** A grid over the map that says where a bot can stand (doors count as open, since bots open them).
 *  path() finds the shortest way with a breadth-first search, then straightens it out. */
export class NavGrid {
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

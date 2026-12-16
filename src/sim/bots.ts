import { doorHinge, doorShape, touchingDoor, type BotKind, type Door, type Game, type Player } from './game';
import { angleDiff, castRay, clamp, TAU } from './geometry';
import type { MapDef } from './map';
import { MELEE, PLAYER } from './tuning';
import { CHAMBER } from './modes';
import { emptyInput, type InputState, type Rect, type Slab } from './types';
import { type Loadout } from './weapons';
import type { Post } from './trainingmap';

/**
 * Computer-controlled enemies: what they see, how they aim, how they walk (with path finding)
 * and open doors. Used by the training range and by Last Stand.
 *
 *   guard   - stands still holding an angle, scanning a little. Shoots when it sees you.
 *   patrol  - walks a route. Stops and shoots when it sees you.
 *   hunter  - wanders near its spot, and when it hears a gunshot it walks over to look (opening doors).
 *             With seek on (Last Stand) it heads straight for the nearest player instead of wandering.
 *
 * In a fight, most bots (the "careful" ones) use cover like a person would: they move to the edge of a
 * wall, doorway or crate where one side-step hides them, shoot from there, and step back out of sight
 * to reload or after taking a hit. A few stay bold and just stand and shoot.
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
const CAREFUL = 0.8; // share of bots that use cover in a fight
const COVER_RANGE = { guard: 140, other: 240 }; // how far a bot will move to reach cover
const MIN_FIGHT_DISTANCE = 140; // cover closer than this to you doesn't count

export const NAMES: Record<BotKind, string> = { target: '', guard: 'Guard', patrol: 'Patrol', hunter: 'Hunter' };

export interface Point { x: number; y: number }

/** What one bot is thinking. */
export interface Brain {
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
  diedAt: number;
  tool?: string; // training range tools: the behavior you picked when you spawned it
  careful: boolean; // uses cover in a fight
  cover: Point | null; // the spot it's heading for / holding in a fight
  coverMode: 'peek' | 'hide' | null; // peek: shoot from the edge of cover. hide: fully out of sight
  coverPath: Point[];
  nextCover: number; // when to look for better cover again
  hideUntil: number; // got hurt: stay hidden until then
  stuckRef?: { x: number; y: number; at: number; togo: number }; // the path point it's heading for, and how far off it was a second ago
  backOff?: { door: Door; until: number; to?: Point };
  doorTries?: { door: Door; n: number; since: number }; // how often it had to step back from this door lately
  avoid?: { door: Door; until: number }; // a door it gave up on: route round it for now // a door is swinging into where it stands: get out of the way
}

/** A set of bots and their brains, on one map. */
export class BotSquad {
  readonly brains = new Map<number, Brain>();
  difficulty: Difficulty = 'normal';
  nav: NavGrid;

  private navVersion: number;

  constructor(private readonly game: Game, map: MapDef) {
    this.nav = new NavGrid(map);
    this.navVersion = game.mapVersion;
  }

  /** Call when the map changes, so paths follow the new walls. */
  setMap(map: MapDef): void {
    this.nav = new NavGrid(map);
    this.navVersion = this.game.mapVersion;
  }

  spawn(kind: BotKind, group: string, post: Post, loadout: Loadout, seek = false, team = 1): Player {
    const p = this.game.addBot(NAMES[kind], team, loadout, post.x, post.y, post.angle, kind);
    this.brains.set(p.id, {
      kind, group, home: { x: post.x, y: post.y }, facing: post.angle,
      route: post.patrol ? [{ x: post.x, y: post.y }, ...post.patrol] : [], routeIndex: 1,
      aim: post.angle, seenFor: 0, lastSeen: null, lastSeenAt: -99, alertAngle: null, alertUntil: 0,
      goal: null, path: [], nextWander: this.game.time + 2 + Math.random() * 3,
      trigger: 0, errorSign: Math.random() < 0.5 ? -1 : 1, scanPhase: Math.random() * TAU,
      stuck: 0, lastPos: { x: post.x, y: post.y }, doorWait: 0, diedAt: -1, seek,
      careful: Math.random() < CAREFUL, cover: null, coverMode: null, coverPath: [], nextCover: 0, hideUntil: 0,
    });
    return p;
  }

  /** A new round put this bot somewhere else: forget the last fight and any walk it was on. */
  forget(id: number, p: Player): void {
    const b = this.brains.get(id);
    if (!b) return;
    Object.assign(b, {
      home: { x: p.x, y: p.y }, facing: p.aim, aim: p.aim, seenFor: 0, lastSeen: null, lastSeenAt: -99, alertAngle: null, alertUntil: 0,
      goal: null, path: [], nextWander: this.game.time + 1 + Math.random() * 2, trigger: 0, stuck: 0, lastPos: { x: p.x, y: p.y },
      doorWait: 0, cover: null, coverMode: null, coverPath: [], nextCover: 0, hideUntil: 0,
    });
  }

  /** Takes a bot out of the game. */
  remove(id: number): void {
    this.brains.delete(id);
    this.game.removePlayer(id);
  }

  /** Inputs for every living bot this tick. `humans` are the players they hunt. */
  inputs(game: Game, dt: number, humans: Player[]): Map<number, InputState> {
    // A wall got blown open (or the house changed): find paths through the new holes.
    if (game.mapVersion !== this.navVersion) { this.nav = new NavGrid(game.map); this.navVersion = game.mapVersion; }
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
    // Hurt and not badly outmatched: duck out of sight for a moment before peeking again.
    if (b.careful && victim.health < 70 && Math.random() < 0.6) { b.hideUntil = game.time + 1 + Math.random(); b.nextCover = 0; }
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
      if (!dryGun(game, p) && game.clearLine(p.x, p.y, target.x, target.y, false)) { b.goal = null; b.path = []; }
      const exact = Math.atan2(target.y - p.y, target.x - p.x);
      // Early shots are a bit off; they get sharper the longer they watch you.
      const error = lvl.aimError * b.errorSign * Math.max(0, 1 - b.seenFor / 1.5);
      want = exact + error;
      b.aim = turnToward(b.aim, want, lvl.turnSpeed * dt);
      const w = this.game.weapon(p);
      let blocker: Player | null = null;
      let lane = true;
      // One in the Chamber with no bullet left: run at them and knife them.
      if (dryGun(game, p)) {
        if (this.nav.straight(p, target)) walkToward(inp, p, target, 1);
        else {
          // Seen through a window or past a corner: take the way round.
          if (!b.path.length || !b.goal || Math.hypot(b.goal.x - target.x, b.goal.y - target.y) > 60) {
            b.goal = { x: target.x, y: target.y };
            b.path = this.nav.path(p, b.goal, openSlabs(game, p));
          }
          while (b.path.length && Math.hypot(b.path[0].x - p.x, b.path[0].y - p.y) < 14) b.path.shift();
          if (b.path.length) { walkToward(inp, p, b.path[0], 1); this.openDoorsAhead(game, p, b, inp); }
        }
        if (best < CHAMBER.knifeRange + PLAYER.radius - 6 && Math.abs(angleDiff(b.aim, exact)) < 0.6 && p.cooldown <= 0) inp.firePressed = true;
        b.cover = null; b.coverMode = null; b.coverPath = [];
        b.lastPos = { x: p.x, y: p.y };
        inp.aimAngle = b.aim;
        inp.aimDistance = best;
        return inp;
      }
      // Right up close: hit you with the gun instead (as long as it's facing you).
      if (best < PLAYER.radius * 2 + MELEE.reach - 4 && b.seenFor >= lvl.reaction && Math.abs(angleDiff(b.aim, exact)) < 0.6 && p.meleeLeft <= 0) {
        inp.meleePressed = true;
      } else if (!(lane = game.clearLine(p.x, p.y, target.x, target.y, false))) {
        // It can see a sliver of them round a corner, but the gun can't: don't empty the mag into the wall.
      } else if (b.seenFor >= lvl.reaction && Math.abs(angleDiff(b.aim, want)) < 0.1 && b.trigger <= 0 && !(blocker = teammateInLine(game, p, b.aim, best))) {
        inp.firePressed = true;
        inp.fireHeld = true;
        b.trigger = (w.burstCount ?? 1) > 1 ? w.fireInterval + lvl.pause : Math.max(w.fireInterval, 0.12) + lvl.pause;
      }
      // Careful bots shoot from the edge of cover, and step back out of sight to reload.
      if (b.careful) {
        this.takeCover(game, p, b, target);
        this.follow(game, p, b, b.coverPath, inp, dt, 0.6);
      }
      // No clear shot past the corner: close in round it.
      if (!lane && !inp.moveX && !inp.moveY) {
        if (!b.path.length || !b.goal || Math.hypot(b.goal.x - target.x, b.goal.y - target.y) > 60) {
          b.goal = { x: target.x, y: target.y };
          b.path = this.nav.path(p, b.goal, openSlabs(game, p));
        }
        while (b.path.length && Math.hypot(b.path[0].x - p.x, b.path[0].y - p.y) < 14) b.path.shift();
        if (b.path.length) walkToward(inp, p, b.path[0], 0.6);
      }
      // A teammate is in the way: step sideways to get a clear shot instead of standing there.
      if (blocker && !inp.moveX && !inp.moveY) {
        const side = Math.sign((blocker.x - p.x) * Math.sin(b.aim) - (blocker.y - p.y) * Math.cos(b.aim)) || 1;
        inp.moveX = -Math.sin(b.aim) * side * 0.6;
        inp.moveY = Math.cos(b.aim) * side * 0.6;
      }
      b.lastPos = { x: p.x, y: p.y };
      inp.aimAngle = b.aim;
      inp.aimDistance = best;
      return inp;
    }
    b.seenFor = Math.max(0, b.seenFor - dt * 2);

    const w = this.game.weapon(p);
    if (p.ammo[p.weaponIndex] < w.magazineSize / 2 && p.reloadLeft <= 0 && game.mode !== 'chamber') inp.reloadPressed = true;
    const reloading = p.reloadLeft > 0 || inp.reloadPressed;

    // Just lost sight of you: keep the gun on where you were for a moment.
    let coverMove = false;
    if (b.lastSeen && game.time - b.lastSeenAt < 2.5) {
      want = Math.atan2(b.lastSeen.y - p.y, b.lastSeen.x - p.x);
      if (b.careful && !dryGun(game, p)) {
        // Reload out of sight, then go back to the edge of cover to peek where you were.
        this.takeCover(game, p, b, b.lastSeen, reloading);
        coverMove = b.coverPath.length > 0;
        if (coverMove) this.follow(game, p, b, b.coverPath, inp, dt, 0.6);
      }
      if (!coverMove && !reloading && b.kind === 'hunter' && game.time - b.lastSeenAt > 0.8 && !b.goal) {
        b.goal = { ...b.lastSeen };
        b.path = this.nav.path(p, b.goal);
      }
    } else if (b.alertAngle !== null && game.time < b.alertUntil) {
      want = b.alertAngle; // got shot: look that way
    } else {
      if (b.coverMode) {
        // The fight's over: keep watching the way you were last seen from wherever it took cover.
        if (b.lastSeen) b.facing = Math.atan2(b.lastSeen.y - p.y, b.lastSeen.x - p.x);
        b.cover = null; b.coverMode = null; b.coverPath = [];
      }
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

    // Stepping out of the way of a door that's swinging (or being shut) into where it stands.
    if (b.backOff && game.time < b.backOff.until) {
      const d = b.backOff.door;
      if (d.angle === d.target || d.broken || !inSweep(d, p)) { b.backOff.until = game.time; } else {
        // Somewhere close by and open that's out of the door's way (straight back may be a wall,
        // and the way out can be past the hinge, through the doorway).
        const slabs = openSlabs(game, p);
        let best: Point | null = null;
        for (const r of [30, 60]) {
          for (let k = 0; k < 8 && !best; k++) {
            const a = (k * TAU) / 8, q = { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r };
            if (inSweep(d, q) || !this.nav.open(q) || !this.nav.straight(p, q)) continue;
            // ...and not through another open door's slab on the way (the grid doesn't know about those).
            if (slabs.some((sl) => [0.25, 0.5, 0.75, 1].some((t) => segmentDistance(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t, sl) < PLAYER.radius + sl.r - 1))) continue;
            best = q;
          }
          if (best) break;
        }
        if (best) b.backOff.to = best;
        else best = b.backOff.to ?? null; // keep going the way it picked a moment ago
        if (!best && b.doorWait > 0) {
          // Already sent the door back and still in its way: just back off from the hinge as far as it can.
          const h = doorHinge(d);
          best = { x: p.x + (p.x - h.x), y: p.y + (p.y - h.y) };
        }
        if (best) walkToward(inp, p, { x: p.x + (best.x - p.x) * 4, y: p.y + (best.y - p.y) * 4 }, 0.7);
        else if (b.doorWait <= 0) {
          // Pinned with nowhere to step to: send the door back the other way instead.
          inp.interactPressed = true;
          b.doorWait = 1.5;
          b.backOff.until = game.time;
        }
        b.lastPos = { x: p.x, y: p.y };
        b.aim = turnToward(b.aim, want, lvl.turnSpeed * 0.6 * dt);
        inp.aimAngle = b.aim;
        return inp;
      }
    }
    b.backOff = undefined;

    // Walk along the path, facing where it's going.
    if (b.goal && !coverMove) {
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
        // Pushed back and forth against a door or another bot, it can jiggle without getting anywhere,
        // so it also counts as stuck if it got no closer to where it's heading over the last second.
        const togo = Math.hypot(next.x - p.x, next.y - p.y);
        const ref = b.stuckRef;
        if (!ref || ref.x !== next.x || ref.y !== next.y) b.stuckRef = { x: next.x, y: next.y, at: game.time, togo };
        else if (game.time - ref.at >= 1) {
          if (ref.togo - togo < 10) b.stuck = Math.max(b.stuck, 1.25);
          b.stuckRef = { x: next.x, y: next.y, at: game.time, togo };
        }
        b.stuck = moved < 0.3 ? b.stuck + dt : b.stuck > 1.2 ? b.stuck : 0;
        // The fresh path goes round any door standing open in the way (the grid alone thinks doors aren't there).
        if (b.stuck > 1.2) {
          b.stuck = 0;
          const slabs = openSlabs(game, p);
          b.path = this.nav.path(p, b.goal, slabs);
          if (b.path.length === 0) {
            // Boxed in by a door standing open (against a crate or wall): swing it shut, then go.
            const d = slabs.length ? nearestOpenDoor(game, p) : null;
            if (d && b.doorWait <= 0) {
              inp.interactPressed = true;
              b.doorWait = 2;
              // Then step out of its way so it can swing shut.
              b.backOff = { door: d, until: game.time + 2 };
            }
            b.path = this.nav.path(p, b.goal);
          }
          if (b.path.length === 0) b.goal = null;
        }
      }
    }
    b.lastPos = { x: p.x, y: p.y };
    b.aim = turnToward(b.aim, want, lvl.turnSpeed * 0.6 * dt);
    inp.aimAngle = b.aim;
    return inp;
  }

  // --- Cover -------------------------------------------------------------------------

  /** Picks (or keeps) a spot to fight from. `threat` is the player, or where they were last seen. */
  private takeCover(game: Game, p: Player, b: Brain, threat: Point, reloading = p.reloadLeft > 0): void {
    const mode = reloading || p.ammo[p.weaponIndex] <= 0 || game.time < b.hideUntil ? 'hide' : 'peek';
    if (mode === b.coverMode && game.time < b.nextCover) return;
    const changed = mode !== b.coverMode;
    b.coverMode = mode;
    b.nextCover = game.time + 1.2 + Math.random() * 0.6;
    const blockers = game.sightBlockers();
    if (!changed && b.cover && this.coverWorks(b.cover, threat, mode, blockers)) return;
    // Already standing somewhere that works: stay put.
    if (this.coverWorks(p, threat, mode, blockers) && (mode === 'hide' || this.sideStepHides(p, threat, blockers))) {
      b.cover = null; b.coverPath = [];
      return;
    }
    const spot = this.findCover(p, threat, mode, b.kind === 'guard' ? COVER_RANGE.guard : COVER_RANGE.other, blockers);
    b.cover = spot?.at ?? null;
    b.coverPath = spot?.path ?? [];
  }

  /** peek: can see the threat from here. hide: the threat can't see any part of you here. */
  private coverWorks(q: Point, threat: Point, mode: 'peek' | 'hide', blockers: Rect[]): boolean {
    if (mode === 'peek') return Math.hypot(q.x - threat.x, q.y - threat.y) >= MIN_FIGHT_DISTANCE && sees(threat, q, blockers);
    const d = Math.hypot(q.x - threat.x, q.y - threat.y) || 1;
    const sx = (-(q.y - threat.y) / d) * PLAYER.radius, sy = ((q.x - threat.x) / d) * PLAYER.radius;
    return !sees(threat, q, blockers) && !sees(threat, { x: q.x + sx, y: q.y + sy }, blockers) && !sees(threat, { x: q.x - sx, y: q.y - sy }, blockers);
  }

  /** Is there a hidden spot one side-step away? That's what makes a spot "the edge of cover". */
  private sideStepHides(q: Point, threat: Point, blockers: Rect[]): boolean {
    const d = Math.hypot(q.x - threat.x, q.y - threat.y) || 1;
    const ux = -(q.y - threat.y) / d, uy = (q.x - threat.x) / d;
    for (const s of [1, -1]) {
      const h = { x: q.x + ux * s * 36, y: q.y + uy * s * 36 };
      if (this.nav.open(h) && this.nav.straight(q, h) && !sees(threat, h, blockers)) return true;
    }
    return false;
  }

  /** The best nearby spot of the wanted kind that the bot can walk to, or null. */
  private findCover(from: Point, threat: Point, mode: 'peek' | 'hide', range: number, blockers: Rect[]): { at: Point; path: Point[] } | null {
    const step = 30;
    // Only walls and crates near enough to matter (keeps the many sight checks below cheap).
    const reach = range + Math.hypot(from.x - threat.x, from.y - threat.y) + 40;
    const near = blockers.filter((r) => r.x < from.x + reach && r.x + r.w > from.x - reach && r.y < from.y + reach && r.y + r.h > from.y - reach);
    blockers = near;
    const found: { at: Point; score: number }[] = [];
    for (let dy = -range; dy <= range; dy += step) {
      for (let dx = -range; dx <= range; dx += step) {
        const dist = Math.hypot(dx, dy);
        if (dist > range) continue;
        const q = this.nav.center({ x: from.x + dx, y: from.y + dy });
        if (!this.nav.roomy(q) || !this.coverWorks(q, threat, mode, blockers)) continue;
        if (mode === 'peek' && !this.sideStepHides(q, threat, blockers)) continue;
        const toThreat = Math.hypot(q.x - threat.x, q.y - threat.y);
        // Close by is best. Peeking: not too close to you either. Hiding: not right in your face.
        const score = dist + (mode === 'peek' ? Math.max(0, 260 - toThreat) * 0.6 : Math.max(0, 200 - toThreat)) + Math.random() * 25;
        found.push({ at: q, score });
      }
    }
    found.sort((a, b) => a.score - b.score);
    for (const f of found.slice(0, 6)) {
      const path = this.nav.path(from, f.at);
      if (!path.length && Math.hypot(f.at.x - from.x, f.at.y - from.y) > 14) continue;
      let len = 0, at = from;
      for (const q of path) { len += Math.hypot(q.x - at.x, q.y - at.y); at = q; }
      if (len <= range * 1.6) return { at: f.at, path };
    }
    return null;
  }

  /** Walks along `path` (removing points as they're reached), opening doors and giving up if stuck. */
  private follow(game: Game, p: Player, b: Brain, path: Point[], inp: InputState, dt: number, speed: number): void {
    while (path.length && Math.hypot(path[0].x - p.x, path[0].y - p.y) < 12) path.shift();
    if (!path.length) return;
    walkToward(inp, p, path[0], speed);
    this.openDoorsAhead(game, p, b, inp, path);
    const moved = Math.hypot(p.x - b.lastPos.x, p.y - b.lastPos.y);
    b.stuck = moved < 0.3 ? b.stuck + dt : 0;
    if (b.stuck > 1.2) { b.stuck = 0; path.length = 0; b.nextCover = 0; }
  }

  /** Bots open closed doors in their way (tapping E like a player). */
  private openDoorsAhead(game: Game, p: Player, b: Brain, inp: InputState, path = b.path): void {
    for (const d of game.doors) {
      if (d.locked || d.broken) continue;
      // A door swinging into where this bot stands (it opens toward it): step back out of its way
      // and let it finish swinging, like a person would.
      if (b.avoid && b.avoid.door === d && game.time < b.avoid.until) continue;
      if (d.angle !== d.target && touchingDoor(d, p) && inSweep(d, p)) {
        // The third time in a few seconds (someone on the far side keeps it from swinging, or keeps
        // pushing it back): give up on this door for a while and go another way.
        const tries = b.doorTries && b.doorTries.door === d && game.time - b.doorTries.since < 10 ? b.doorTries : (b.doorTries = { door: d, n: 0, since: game.time });
        if (++tries.n >= 3) {
          b.doorTries = undefined;
          b.avoid = { door: d, until: game.time + 8 };
          if (b.goal) b.path = this.nav.path(p, b.goal, [...openSlabs(game, p), doorLine(d)]);
          if (!b.path.length) b.goal = null;
          return;
        }
        b.backOff = { door: d, until: game.time + 1.5 };
        b.stuck = 0;
        return;
      }
    }
    if (b.doorWait > 0) return;
    for (const d of game.doors) {
      if (d.locked || d.broken) continue;
      if (b.avoid && b.avoid.door === d && game.time < b.avoid.until) continue;
      if (d.open || d.target !== 0) continue;
      const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
      if (Math.hypot(cx - p.x, cy - p.y) > 55) continue;
      // Paths are straightened, so the next point can be far past the door: check the legs, not just the points.
      const legs = [p, ...path.slice(0, 4)];
      const toward = legs.some((q, i) => i > 0 && segmentDistance(cx, cy, { x1: legs[i - 1].x, y1: legs[i - 1].y, x2: q.x, y2: q.y, r: 0 }) < 40);
      if (!toward) continue;
      inp.interactPressed = true;
      b.doorWait = 1;
      return;
    }
  }
}

// --- Small helpers -------------------------------------------------------------------

/** Doors standing open near a bot: their slabs are solid, so a bot that got stuck on one paths round it. */
export function openSlabs(game: Game, p: Point): Slab[] {
  const out: Slab[] = [];
  for (const d of game.doors) {
    if (d.angle === 0 || d.broken) continue;
    if (Math.hypot(d.x + d.w / 2 - p.x, d.y + d.h / 2 - p.y) > 300) continue;
    const slab = doorShape(d).slab;
    if (slab) out.push(slab);
  }
  return out;
}

/** A door as a wall along its gap, for routing round it. */
function doorLine(d: Door): Slab {
  const h = doorHinge(d);
  return { x1: h.x, y1: h.y, x2: h.x + Math.cos(h.base) * h.len, y2: h.y + Math.sin(h.base) * h.len, r: Math.min(d.w, d.h) / 2 };
}

/** Is p (a bot, with its body) in the way of where this door is swinging, from its angle now to its target? */
function inSweep(d: Door, p: Point): boolean {
  const h = doorHinge(d);
  const r = Math.hypot(p.x - h.x, p.y - h.y);
  if (r > h.len + PLAYER.radius + 4) return false;
  if (r < 1) return true;
  const margin = Math.asin(Math.min(1, (PLAYER.radius + 4) / r));
  const lo = Math.min(d.angle, d.target) - margin, hi = Math.max(d.angle, d.target) + margin;
  const rel = angleDiff(h.base, Math.atan2(p.y - h.y, p.x - h.x));
  return rel >= lo && rel <= hi;
}

/** The open door whose slab is closest to p. */
function nearestOpenDoor(game: Game, p: Point): Door | null {
  let best: Door | null = null, bestD = Infinity;
  for (const d of game.doors) {
    if (d.angle === 0 || d.broken || d.locked) continue;
    const s = doorShape(d).slab;
    if (!s) continue;
    const dist = segmentDistance(p.x, p.y, s);
    if (dist < bestD) { bestD = dist; best = d; }
  }
  return bestD < PLAYER.radius + 40 ? best : null;
}

function segmentDistance(x: number, y: number, s: Slab): number {
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1, l2 = dx * dx + dy * dy || 1;
  const t = clamp(((x - s.x1) * dx + (y - s.y1) * dy) / l2, 0, 1);
  return Math.hypot(x - (s.x1 + dx * t), y - (s.y1 + dy * t));
}

/** One in the Chamber: out of bullets, and the only way to get one back is a kill (so the knife it is). */
function dryGun(game: Game, p: Player): boolean {
  return game.mode === 'chamber' && p.ammo[p.weaponIndex] <= 0;
}

/** Would a shot along `aim` (out to `range`) go through a teammate first? Bots hold fire rather than
 *  shoot their own side in the back. The lane widens a little with distance for spread and pellets. */
export function teammateInLine(game: Game, p: Player, aim: number, range: number): Player | null {
  const cx = Math.cos(aim), cy = Math.sin(aim);
  const spread = (game.weapon(p).pellets ?? 1) > 1 ? 0.06 : 0.025;
  for (const o of game.players) {
    if (o === p || !o.alive || o.team !== p.team) continue;
    const dx = o.x - p.x, dy = o.y - p.y;
    const along = dx * cx + dy * cy;
    if (along <= 0 || along > range) continue;
    if (Math.abs(dx * cy - dy * cx) < PLAYER.radius + 4 + along * spread) return o;
  }
  return null;
}

function walkToward(inp: InputState, p: Point, goal: Point, speed: number): void {
  const dx = goal.x - p.x, dy = goal.y - p.y, d = Math.hypot(dx, dy);
  if (d < 1) return;
  const s = Math.min(speed, d / 30); // slow down when arriving
  inp.moveX = (dx / d) * s;
  inp.moveY = (dy / d) * s;
}

/** Could someone standing at `a` see point `q` (walls, crates and doors in the way; ignores vision cones)? */
function sees(a: Point, q: Point, blockers: Rect[]): boolean {
  const d = Math.hypot(q.x - a.x, q.y - a.y);
  return castRay(a.x, a.y, Math.atan2(q.y - a.y, q.x - a.x), d, blockers) >= d - 0.5;
}

function turnToward(from: number, to: number, maxStep: number): number {
  return from + clamp(angleDiff(from, to), -maxStep, maxStep);
}

// --- Path finding for bots ----------------------------------------------------------------

/** A grid over the map that says where a bot can stand (doors count as open, since bots open them).
 *  path() finds the shortest way with a breadth-first search, then straightens it out. */
export class NavGrid {
  private readonly cell = 10;
  private readonly cols: number;
  private readonly rows: number;
  private blocked: Uint8Array;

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

  /** The middle of the grid cell p is in. */
  center(p: Point): Point {
    const i = this.index(p);
    return { x: (i % this.cols + 0.5) * this.cell, y: (Math.floor(i / this.cols) + 0.5) * this.cell };
  }

  /** Open, and so are the cells around it, so a bot can stand here without scraping a wall. */
  roomy(p: Point): boolean {
    const i = this.index(p), cx = i % this.cols;
    if (this.blocked[i] || cx === 0 || cx === this.cols - 1) return false;
    return !this.blocked[i - 1] && !this.blocked[i + 1] && !this.blocked[i - this.cols] && !this.blocked[i + this.cols];
  }

  /** The nearest open cell to i (bots standing right against a wall can be in a "blocked" cell). */
  private nearestOpen(i: number): number {
    if (!this.blocked[i]) return i;
    const cx = i % this.cols, cy = Math.floor(i / this.cols);
    for (let r = 1; r < 8; r++) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) continue;
        if (!this.blocked[y * this.cols + x]) return y * this.cols + x;
      }
    }
    return -1;
  }

  /** The shortest way from one point to another. `avoid`: door slabs standing open, treated as walls for this one search. */
  path(from: Point, to: Point, avoid: Slab[] = []): Point[] {
    if (!avoid.length) return this.search(from, to);
    const base = this.blocked;
    const grid = base.slice();
    const r = PLAYER.radius + 2;
    for (const s of avoid) {
      const x0 = Math.min(s.x1, s.x2) - s.r - r, x1 = Math.max(s.x1, s.x2) + s.r + r;
      const y0 = Math.min(s.y1, s.y2) - s.r - r, y1 = Math.max(s.y1, s.y2) + s.r + r;
      for (let cy = Math.max(0, Math.floor(y0 / this.cell)); cy <= Math.min(this.rows - 1, Math.floor(y1 / this.cell)); cy++) {
        for (let cx = Math.max(0, Math.floor(x0 / this.cell)); cx <= Math.min(this.cols - 1, Math.floor(x1 / this.cell)); cx++) {
          const px = (cx + 0.5) * this.cell, py = (cy + 0.5) * this.cell;
          if (segmentDistance(px, py, s) < s.r + r) grid[cy * this.cols + cx] = 1;
        }
      }
    }
    // The bot is usually right up against the slab: keep its own cell (and the goal's) as they were,
    // or the search would start from a cell on the far side of the door.
    for (const q of [from, to]) grid[this.index(q)] = base[this.index(q)];
    this.blocked = grid;
    try { return this.search(from, to); } finally { this.blocked = base; }
  }

  private search(from: Point, to: Point): Point[] {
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
  straight(a: Point, b: Point): boolean {
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.ceil(d / (this.cell / 2));
    for (let k = 1; k < n; k++) {
      if (this.blocked[this.index({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n })]) return false;
    }
    return true;
  }
}

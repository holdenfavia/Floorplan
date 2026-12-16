import { GHOST, GHOST_SEES_ALL } from './spectate';
import { KILLCAM_LENGTH } from './killcam';
import { angleDiff, castRay, clamp, deg, pointInRect, pushCircleOutOfRect, rayCircle, slabRect, TAU } from './geometry';
import { cutHole, punchable, wallSpot, windowSpot, type Hole } from './breach';
import { WOOD, woodHealth, distToRect } from './wood';
import { blocksSight, objectiveRooms, TEST_MAP, type Block, type DoorDef, type MapDef } from './map';
import { inConvex, NIGHT, outdoorsAt, windowLights, windowPool } from './night';
import { COVER, CUSHION, cushionAcceleration, DOOR, DOOR_BLOW, KNIFE_PICKUP, MELEE, PLAYER, ROUND_RESTART_DELAY, SHIELD, TEAM_NAMES } from './tuning';
import { emptyInput, type InputState, type Rect, type Slab } from './types';
import { damageAt, DEFAULT_LOADOUT, WEAPONS, type Loadout, type Weapon, type WeaponId } from './weapons';
import {
  ALARM, BARRICADE, BLIND_THRESHOLD, BREACH, DECOY, EMP, GAS, SHAPED, STICKY, STINGER, DEFAULT_GEAR, DEFAULT_ROLE_GADGETS, DOORCAM, FLASH, FRAG, GEAR, MOLOTOV, MORPHINE, PLASMA, PUNCH, SALINE, SENSOR, SMOKE, THROW, soakPlate,
  type Gear, type GearId, type RoleGadgets,
} from './gear';
import {
  BOMB, CHAMBER, DEFAULT_MODE, FFA_TEAM_BASE, GUN_GAME_ORDER, HOSTAGE, isRoyale, MATCH_OVER_DELAY, MODES, MONEY, PRICES, RESPAWN_DELAY, SPAWN_PROTECTION,
  type ModeId, type ModeInfo,
} from './modes';
import { newZone, outsideZone, stepZone, type Zone } from './royale';
import type { KillEvent, Snapshot } from './protocol';
import { allowedLoadout, applyRules, DEFAULT_RULES, friendlyFactor, type CustomRules } from './customrules';
import type { MissionView } from './missionplan';
import { NO_ATTACH, SUPPRESSED_RANGE, withAttach, type Attach } from './attachments';
import { inFill, SMOKE_CELL, smokeFill, type Fill } from './smokefill';
import { HEAR_RANGE, SILENT_RANGE, SILENT_SPEED, STRIDE, type SoundEvent, type SoundKind } from './sound';

/** One soldier's full state. Plain data, so it can be sent over the network as JSON later. */
export interface Player {
  id: number;
  name: string;
  team: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  aim: number; // where the gun actually points (turn-speed limited)
  aimDistance: number;
  health: number;
  alive: boolean;
  steady: boolean;
  crouch: boolean; // ducked down (C): slower, hidden behind low cover
  light: boolean; // gun flashlight on (L). Only matters on night maps
  /** Movement cushion, 0 snappy .. 100 fluid (Settings > Gameplay). Sets how fast you speed up and stop. */
  cushion: number;
  loadout: WeaponId[]; // usually [main gun, pistol]; some modes hand out just one gun
  nextLoadout: Loadout; // what you picked; you get it the next time you spawn
  attach: Partial<Record<WeaponId, Attach>>; // attachments on the guns you carry, by gun
  nextAttach: Partial<Record<WeaponId, Attach>>; // what you picked; you get it the next time you spawn
  weaponIndex: number; // 0 = main gun, 1 = pistol
  ammo: number[];
  burstLeft: number; // rounds still to come in the current burst
  reloadLeft: number; // seconds until the reload (or, for shell-by-shell guns, the next shell) finishes
  reloadTotal: number; // how long that step takes, for progress bars
  equipLeft: number;
  cooldown: number;
  shots: number; // trigger pulls so far; picks this shot's spread so your screen and the server agree on it
  instability: number; // 0 = settled, 1 = wildly inaccurate
  recoil: number; // extra sideways angle from recoil
  hitFlash: number;
  fallAngle: number; // which way you fell when you went down: away from whatever got you
  diedAt: number; // game time you went down, for the falling animation
  killedBy: number; // id of the enemy who last took you down (-1: nobody, e.g. your own grenade), for the killcam
  killedWith: string; // the gun or gear that did it
  gear: Gear; // [grenade, gadget 1, gadget 2]
  nextGear: Gear; // what you picked; you get it the next time you spawn
  gearLeft: number[]; // how many of each you still have this round
  throwLeft: number; // seconds until you can shoot again after throwing or planting
  blind: number; // seconds of flashbang blindness left
  daze: number; // seconds left of a stinger hit: slowed, shaky aim, blurred vision
  jammed: number; // seconds left of an EMP: your flashlight won't come on
  nextRoles: RoleGadgets; // attack/defend modes: [2 gadgets when attacking, 2 when defending]
  // Game modes
  kills: number;
  deaths: number;
  wins: number; // rounds your team won while you were on it, for the scoreboard
  level: number; // Gun Game: which gun on the ladder you're on (0 = first)
  lives: number; // One in the Chamber: lives left this round
  money: number; // Search and Destroy: money to buy your loadout with
  spent: number; // Search and Destroy: what you paid at the start of this round
  owned: WeaponId[]; // Search and Destroy: guns you survived the last round with (free to keep)
  respawnAt: number; // game time you come back at, or -1
  protectedUntil: number; // can't be hurt until this game time (just respawned)
  action: '' | 'plant' | 'defuse' | 'download' | 'charge' | 'heal' | 'revive' | 'cut'; // holding E on an objective (download, charge: Missions); heal/revive: morphine and saline
  actionTarget: number; // heal/revive: the player being treated (yourself for self-injected morphine)
  actionLeft: number;
  actionTotal: number;
  knifeAt: number; // game time of your last melee strike (V, or the One in the Chamber knife), for drawing it
  meleeLeft: number; // seconds until you can melee again
  escorting: boolean; // Hostage Rescue: the hostage is following you
  inGlass: boolean; // standing in a punched-out window (the broken glass cuts you once each time you climb in)
  bot?: BotKind; // training range enemies and targets; real players leave this out
  filler?: boolean; // a bot the host added to a normal match (custom games): shown on the scoreboard
  lobbyTeam?: number; // battle royale duos: the lobby team (Blue/Orange) you picked, so friends end up in a squad together
}

/** Training range: paper targets, guards (stand still), patrollers (walk a route), hunters (come after you). */
export type BotKind = 'target' | 'guard' | 'patrol' | 'hunter';

/** Training mode plugs into the match through this. Matches between players don't have one. */
/** Drives bots in an ordinary match (the lobby's Bots setting), without turning it into training. */
export interface BotDriver {
  inputs(game: Game, dt: number): Map<number, InputState>;
  shot(game: Game, shooter: Player): void;
  hurt(game: Game, victim: Player, from: Player | null): void;
}

export interface Director {
  /** Inputs for the bots this tick (player id -> input). */
  inputs(game: Game, dt: number): Map<number, InputState>;
  /** Runs after every tick: respawns, timers. */
  update(game: Game, dt: number): void;
  /** A player pressed E. Return true if the director used it (so no door opens). */
  interact(game: Game, p: Player): boolean;
  /** Someone fired a shot. */
  shot(game: Game, shooter: Player): void;
  /** Someone got hit. */
  hurt(game: Game, victim: Player, from: Player | null): void;
  /** Optional: someone is holding E on something the director started (p.action). Keep going? */
  keepActing?(game: Game, p: Player): boolean;
  /** Optional: they held E long enough. */
  finishAction?(game: Game, p: Player): void;
}

/** A bomb site in Bomb Defuse: a room. */
export interface Site extends Rect { name: string }

/** Everything about the current mode's objective that players need to see. */
export interface Objective {
  attackers: number; // the attacking team this round, or -1 in modes without sides
  sites: Site[]; // Bomb Defuse: the two rooms the bomb can be planted in
  bomb: { x: number; y: number; site: string; explodeAt: number } | null; // planted bomb
  hostage: { x: number; y: number; escort: number; home: Rect; seen: boolean } | null;
  extract: { x: number; y: number; r: number } | null; // Hostage Rescue: walk the hostage here
  roundEndsAt: number; // game time the round clock runs out, or -1
  matchOver: boolean;
  wave: number; // Last Stand
  enemiesLeft: number; // Last Stand
  mission: MissionView | null; // Missions: the objectives, twists and side goals
  zone: Zone | null; // Battle royale: the police cordon, squads left and where the knocked-out squads placed
}

function emptyObjective(): Objective {
  return { attackers: -1, sites: [], bomb: null, hostage: null, extract: null, roundEndsAt: -1, matchOver: false, wave: 0, enemiesLeft: 0, mission: null, zone: null };
}

/** A door in a wall gap. `angle` is how far it has swung on its hinge, in radians: 0 is shut,
 *  up to DOOR.maxSwingDeg either way (the sign says which side of the wall it swung into).
 *  Tap E and it swings by itself toward `target` (shut, or wide open away from you).
 *  `open` is just angle !== 0. An open door is still there: its slab blocks movement, bullets and sight. */
export interface Door extends Rect {
  open: boolean; startsOpen: boolean; broken: boolean; locked: boolean;
  angle: number;
  target: number; // where it is swinging to (0 = shut)
  /** How far it can open on each side before it would hit a wall or furniture: [+ side, - side]. */
  room: [number, number];
  /** Blown off its hinges by a shotgun: which way it fell (radians), how much floor it had to land on, and when (game time). */
  flung?: { a: number; room: number; at: number };
}

/** A fresh door, the way the map starts it. Doors that start open stand fully open. */
export function newDoor(d: DoorDef, blocks: Rect[] = []): Door {
  const door: Door = { ...d, open: false, broken: false, locked: false, angle: 0, target: 0, room: [0, 0] };
  // Only what's within a door's length can stop it swinging (big maps have hundreds of blocks).
  const reach = Math.max(d.w, d.h) + 30;
  blocks = blocks.filter((b) => b.x < d.x + d.w + reach && d.x - reach < b.x + b.w && b.y < d.y + d.h + reach && d.y - reach < b.y + b.h);
  door.room = [swingRoom(door, 1, blocks), swingRoom(door, -1, blocks)];
  resetDoor(door);
  return door;
}

/** How a door stands at the start of a round. Doors that start open stand open on whichever side has more room. */
export function startAngle(d: Door): number {
  return d.startsOpen ? (d.room[0] >= d.room[1] ? d.room[0] : -d.room[1]) : 0;
}

export function resetDoor(d: Door): void {
  d.angle = startAngle(d);
  d.target = d.angle;
  d.open = d.angle !== 0;
  d.broken = false;
  d.locked = false;
  delete d.flung;
}

/** How far (radians) a door can swing to one side before it hits a wall, crate or prop. */
function swingRoom(d: Door, sign: number, blocks: Rect[]): number {
  const max = deg(DOOR.maxSwingDeg);
  const steps = 30;
  for (let i = 1; i <= steps; i++) {
    const a = sign * (max * i) / steps;
    const s = doorShape(d, a).slab!;
    // Skip the bit by the hinge: it always touches the wall the door sits in.
    for (let t = 0.2; t <= 1.001; t += 0.1) {
      const x = s.x1 + (s.x2 - s.x1) * t, y = s.y1 + (s.y2 - s.y1) * t;
      if (blocks.some((b) => pointInRect(x, y, b, s.r))) return (max * (i - 1)) / steps;
    }
  }
  return max;
}

/** True if two door slabs overlap (checked at a few points along each). */
function slabsTouch(a: Slab, b: Slab): boolean {
  for (let t = 0; t <= 1.001; t += 0.125) {
    if (pointInRect(a.x1 + (a.x2 - a.x1) * t, a.y1 + (a.y2 - a.y1) * t, { x: 0, y: 0, w: 0, h: 0, slab: b }, a.r)) return true;
  }
  return false;
}

/** Where the door's hinge is, and which way the door points when shut. */
export function doorHinge(d: Rect): { x: number; y: number; base: number; len: number } {
  return d.h >= d.w ? { x: d.x + d.w / 2, y: d.y, base: Math.PI / 2, len: d.h } : { x: d.x, y: d.y + d.h / 2, base: 0, len: d.w };
}

/** The solid part of a door at a given swing angle: the whole gap when shut, otherwise the swung slab. */
export function doorShape(d: Door, angle = d.angle): Rect {
  if (angle === 0) return d;
  const h = doorHinge(d);
  const a = h.base + angle, cx = Math.cos(a), cy = Math.sin(a);
  return slabRect({ x1: h.x + cx * 2, y1: h.y + cy * 2, x2: h.x + cx * (h.len - 3), y2: h.y + cy * (h.len - 3), r: DOOR.thickness / 2 });
}

/** The nearest point of a door to (x, y): along its shut gap, or along the slab when it's swung open. */
export function doorNearestPoint(d: Door, x: number, y: number): { x: number; y: number; dist: number } {
  const h = doorHinge(d);
  const a = h.base + d.angle, ex = Math.cos(a) * h.len, ey = Math.sin(a) * h.len;
  const t = clamp(((x - h.x) * ex + (y - h.y) * ey) / (h.len * h.len), 0, 1);
  const qx = h.x + ex * t, qy = h.y + ey * t;
  return { x: qx, y: qy, dist: Math.hypot(x - qx, y - qy) };
}

/** The door tapping E would use: any door within reach of the edge of your body, preferring the one
 *  you're facing. -1 if there's none. Shared by the server and your browser (for the highlight). */
export function pickDoor(doors: readonly Door[], p: { x: number; y: number; aim: number }, walls: readonly Block[], reach = DOOR.reach): number {
  let best = -1, bestScore = Infinity;
  doors.forEach((d, i) => {
    if (d.broken) return;
    const q = doorNearestPoint(d, p.x, p.y);
    const gap = q.dist - PLAYER.radius;
    if (gap > reach) return;
    // No reaching through a wall (or a window) for a door on the other side of it.
    for (let t = 0.1; t < 0.86; t += 0.15) {
      const x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t;
      if (walls.some((b) => (b.kind === 'wall' || b.kind === 'window' || b.kind === 'crate') && pointInRect(x, y, b))) return;
    }
    const off = q.dist < 1 ? 0 : angleDiff(p.aim, Math.atan2(q.y - p.y, q.x - p.x));
    const score = Math.max(0, gap) + DOOR.facingBias * (1 - Math.cos(off));
    if (score < bestScore) { best = i; bestScore = score; }
  });
  return best;
}

/** True if you're facing this door squarely (or standing in it): then E is for the door before anything else. */
export function doorFirst(d: Door, p: { x: number; y: number; aim: number }): boolean {
  const q = doorNearestPoint(d, p.x, p.y);
  if (q.dist < PLAYER.radius + 4) return true;
  return Math.abs(angleDiff(p.aim, Math.atan2(q.y - p.y, q.x - p.x))) < deg(DOOR.facingDeg);
}

/** True if you're pushing the move keys toward this door (not just standing near it). */
export function walkingInto(d: Door, p: { x: number; y: number }, inp: { moveX: number; moveY: number }): boolean {
  const ml = Math.hypot(inp.moveX, inp.moveY);
  if (ml < 0.5) return false;
  const q = doorNearestPoint(d, p.x, p.y);
  if (q.dist < 1) return true;
  return Math.abs(angleDiff(Math.atan2(inp.moveY, inp.moveX), Math.atan2(q.y - p.y, q.x - p.x))) < deg(60);
}

/** True if you're right up against this door (its shut gap or its open slab). */
export function touchingDoor(d: Door, p: { x: number; y: number }): boolean {
  const half = d.angle === 0 ? Math.min(d.w, d.h) / 2 : DOOR.thickness / 2;
  return doorNearestPoint(d, p.x, p.y).dist <= PLAYER.radius + half + 4;
}

/** Where a door will swing to when someone at `p` taps E on it: shut if it's open or opening,
 *  otherwise open away from them (or the other way if that side is cramped). */
export function doorSwingTarget(d: Door, p: { x: number; y: number; aim: number }): number {
  if (d.target !== 0) return 0;
  // Which side of the wall are you on? The door swings to the other side.
  const h = doorHinge(d);
  let side = -Math.sin(h.base) * (p.x - h.x) + Math.cos(h.base) * (p.y - h.y);
  if (Math.abs(side) < 2) side = -(-Math.sin(h.base) * Math.cos(p.aim) + Math.cos(h.base) * Math.sin(p.aim)); // in the doorway: the way you face
  let sign = side > 0 ? -1 : 1;
  // Something right behind it on that side (a wardrobe, a corner)? Swing it the other way instead.
  const roomOf = (s: number) => d.room[s > 0 ? 0 : 1];
  if (roomOf(sign) < deg(45) && roomOf(-sign) > roomOf(sign)) sign = -sign;
  // Already part way open on one side: keep that side.
  if (d.angle !== 0) sign = Math.sign(d.angle);
  return sign * roomOf(sign);
}

/** A grenade or gadget in the world: flying, sliding, waiting to go off, or running (smoke, sensor, decoy). */
export interface Thrown {
  id: number;
  kind: GearId;
  owner: number; // player id of whoever threw it
  team: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  timer: number; // seconds until it goes off (grenades, charges) or switches on (smoke, sensor, decoy)
  active: boolean; // smoke cloud out, sensor scanning, decoy firing
  life: number; // seconds left once active
  radius: number; // smoke: how big the cloud is right now
  door: number; // breaching charge, door camera: which door it is stuck to (-1 otherwise)
  hole?: Hole; // breaching or shaped charge on a wall: the hole it will blow
  next: number; // sensor: seconds to the next scan. decoy: seconds to the next fake shot
  burst: number; // decoy: fake shots left in this burst
  dir: number; // decoy: which way the fake gun points
  jam?: number; // seconds an EMP has left it dead (gadgets do nothing, charge fuses pause)
}

/** An explosion or flash going off, shown for a moment to everyone (they're loud). */
/** doorblow: a door blown off its hinges by a shotgun; `a` is the way it flew. */
export interface Blast { kind: 'frag' | 'flash' | 'breach' | 'shaped' | 'doorblow' | 'sticky' | 'stinger' | 'emp'; x: number; y: number; time: number; a?: number }

/** What one viewer last saw of things that change where they may not be looking. */
export interface SightMemory { epoch: number; doors: number[]; broken: boolean[]; holes: Hole[]; blasts: Set<Blast> }

/** A gadget spotted an enemy here. Only the owner's team gets these.
 *  With r set it's a motion sensor zone: it only says someone is inside that circle, not where. */
/** Where a flashlight is and which way it points. */
export interface Beam { x: number; y: number; aim: number }

export interface Ping { team: number; x: number; y: number; time: number; until?: number; r?: number }

/** A smoke cloud: a circle around everything it could cover, and the floor cells it actually covers right now. */
interface Circle { x: number; y: number; r: number; fill?: Fill; filled?: number }

export interface Tracer {
  x1: number; y1: number; x2: number; y2: number; hitPlayer: boolean; time: number;
  quiet?: boolean; // suppressed: enemies far away don't see it
  silent?: boolean; // crossbow, throwing knife: enemies only see it right next to it, and there's no smoke puff
  proj?: 'bolt' | 'knife'; // drawn as a crossbow bolt or a spinning knife instead of a bullet streak
  shield?: boolean; // stopped on someone's riot shield (sparks instead of dust or blood)
  shooter: number; shot: number; pellet: number; // who fired it, their shot number and which pellet: matches your own predicted shots to the server's
  local?: boolean; // drawn on your screen before the server confirmed it
  victim?: number; damage?: number; // your browser's guess: who this shot hurt and by how much (until the server answers)
  kill?: boolean; // your browser's guess: this shot took them down (red hit marker)
}

/** A throwing knife lying on the floor, waiting to be picked up. */
export interface GroundKnife { id: number; x: number; y: number; a: number; owner: number; team: number }

/** Lag compensation: the server checks your shot against where enemies were on YOUR screen. */
export const LAG_COMP = {
  /** Never rewinds further back than this (seconds), so a very laggy player can't shoot into the past. */
  maxRewind: 0.4,
  /** Someone who moved further than this since then teleported (respawned): use where they are now. */
  maxShift: 120,
};


/** A tiny repeatable random number maker: the same seed always gives the same numbers. */
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The whole match. step() advances it by one tick using each player's input.
 *  It has no idea about screens, keyboards or the network, so a server can run the exact same code. */
export class Game {
  /** The map being played, with any breached holes cut out of its walls. */
  map!: MapDef;
  /** The map as it was made, before any holes: what the server sends to browsers. */
  baseMap!: MapDef;
  /** Holes blown through walls this round, in order. Browsers get the list in every snapshot. */
  breaches: Hole[] = [];
  /** Plasma cutter: the slot each player is burning right now (by player id), while their action is 'cut'. */
  cuts = new Map<number, Hole>();
  /** Wooden cover's health, by block id (0 for blocks that aren't wood). See wood.ts. */
  woodHp: number[] = [];
  /** Health each wooden block started with, by block id. */
  woodMax: number[] = [];
  /** Wooden blocks shot or blown to pieces this round, by block id, in the order they broke. */
  smashed: number[] = [];
  /** Goes up whenever walls change (new map, new hole), so drawings and bot paths know to update. */
  mapVersion = 0;
  /** Goes up when doors and walls go back to how the map starts (new map, new round). */
  layoutEpoch = 0;
  /** Server: what each viewer last saw of the doors and blown holes (see snapshotFor). Doors that
   *  move and walls that get blown out where you can't see keep looking the way you last saw them. */
  readonly sightMemory = new Map<number, SightMemory>();
  readonly players: Player[] = [];
  doors!: Door[];
  /** If set, called at the start of every round to get a fresh map (the server uses this for random houses). */
  nextMap: ((round: number) => MapDef) | null = null;
  /** Training mode: bots, terminals, no rounds. */
  director: Director | null = null;
  readonly tracers: Tracer[] = [];
  readonly thrown: Thrown[] = [];
  /** Throwing knives lying where they landed this round. */
  readonly knives: GroundKnife[] = [];
  private nextKnifeId = 1;
  readonly blasts: Blast[] = [];
  /** Noises from the last second: gunshots, footsteps, doors... (see sound.ts). */
  readonly sounds: SoundEvent[] = [];
  /** Noises your own predicted player made in the browser ('live' prediction only), to play right away. */
  readonly predictedSounds: SoundEvent[] = [];
  private nextSoundId = 1;
  private eHeld = new Map<number, number>(); // player id -> seconds E has been held
  private pendingDoor = new Map<number, number>(); // player id -> door they pressed E at while walking into it (tap or kick?)
  private strideLeft = new Map<number, number>(); // player id -> distance to walk before the next footstep
  readonly pings: Ping[] = [];
  /** Browsers, night maps: flashlight beams from enemies you can't see, but whose light reaches into your view. */
  readonly strayBeams: Beam[] = [];
  readonly kills: KillEvent[] = []; // recent kills, for the kill feed
  scores = [0, 0];
  round = 0;
  time = 0;
  banner = '';
  bannerUntil = 0;
  mode: ModeId;
  objective: Objective = emptyObjective();
  private restartAt = -1;
  private roundActive = true;
  private defenderSpots: { x: number; y: number }[] = []; // attack/defend modes: where defenders start, inside the house
  private hostageTrail: { x: number; y: number }[] = []; // where the escort walked, for the hostage to follow

  private nextId = 1;
  private nextThrownId = 1;

  constructor(map: MapDef = TEST_MAP, mode: ModeId = DEFAULT_MODE) {
    this.mode = mode;
    this.setMap(map);
  }

  /** House rules the host set in the lobby (custom games). The defaults change nothing. */
  custom: CustomRules = DEFAULT_RULES;
  /** Computer players added to a normal match by the host's Bots setting (see teambots.ts). */
  botDriver: BotDriver | null = null;
  private rulesCache: { mode: ModeId; custom: CustomRules; rules: ModeInfo } | null = null;

  /** The mode's rules with the host's custom rules on top. */
  get rules(): ModeInfo {
    const c = this.rulesCache;
    if (c && c.mode === this.mode && c.custom === this.custom) return c.rules;
    const rules = applyRules(MODES[this.mode], this.custom);
    this.rulesCache = { mode: this.mode, custom: this.custom, rules };
    return rules;
  }

  /** Swaps in a different map. Doors go back to how the new map starts. */
  setMap(map: MapDef): void {
    this.layoutEpoch++;
    this.baseMap = map;
    this.freshMap();
    this.doors = map.doors.map((d) => newDoor(d, map.blocks));
  }

  /** The map exactly as it was made: no holes, every table and crate whole. */
  private freshMap(): void {
    const base = this.baseMap;
    this.map = { ...base, blocks: base.blocks.map((b, i) => ({ ...b, id: i })) };
    this.woodMax = base.blocks.map(woodHealth);
    this.woodHp = [...this.woodMax];
    this.breaches = [];
    this.cuts.clear();
    this.smashed = [];
    this.mapVersion++;
  }

  /** Blows a hole through the walls it touches (hard breaching). */
  breach(hole: Hole): void {
    this.breaches.push(hole);
    cutHole(this.map.blocks, hole);
    this.mapVersion++;
  }

  // --- Moderator fun (see src/sim/mod.ts): whole-map chaos, typed in chat ---------------

  /** Blows every door off its hinges. Returns how many went. */
  modBreakDoors(): number {
    let n = 0;
    for (const d of this.doors) {
      if (d.broken) continue;
      const cx = d.x + d.w / 2, cy = d.y + d.h / 2, side = Math.random() < 0.5 ? -1 : 1;
      this.blowDoor(d, d.h >= d.w ? { x: cx + side * 40, y: cy } : { x: cx, y: cy + side * 40 });
      n++;
    }
    return n;
  }

  /** Smashes the glass out of every window that can be punched. Returns how many. */
  modBreakWindows(): number {
    const panes = this.map.blocks.filter(punchable);
    for (const b of panes) this.breach({ x: b.x - 1, y: b.y - 1, w: b.w + 2, h: b.h + 2, glass: true });
    return panes.length;
  }

  /** Blows open every wall a charge could get through (inside walls and the buildings' outside walls),
   *  in short stretches so each one gets its own rubble. The map's edge stays. Returns how many walls. */
  modBreakWalls(): number {
    const walls = this.map.blocks.filter((b) => b.kind === 'wall' && (b.breakable || b.exterior) || b.name === 'slit');
    const STEP = 160;
    for (const b of walls) {
      const vertical = b.h >= b.w, len = vertical ? b.h : b.w;
      const parts = Math.max(1, Math.ceil(len / STEP));
      for (let i = 0; i < parts; i++) {
        const a = (len * i) / parts, z = (len * (i + 1)) / parts;
        const hole: Hole = vertical ? { x: b.x - 1, y: b.y + a - 1, w: b.w + 2, h: z - a + 2 } : { x: b.x + a - 1, y: b.y - 1, w: z - a + 2, h: b.h + 2 };
        if (b.exterior) hole.outer = true;
        this.breach(hole);
      }
      this.blasts.push({ kind: b.exterior ? 'shaped' : 'breach', x: b.x + b.w / 2, y: b.y + b.h / 2, time: this.time });
    }
    return walls.length;
  }

  /** Hotbox: smoke rolls out all over the map at once (a normal smoke grenade's cloud every few steps). */
  modHotbox(): number {
    // On the smoke's own grid (whole cells apart), so where clouds overlap their puffs line up and
    // browsers draw each spot once.
    const STEP = SMOKE_CELL * 17, START = SMOKE_CELL * 8;
    const solid = this.sightBlockers();
    let n = 0;
    for (let y = START; y < this.map.height; y += STEP) {
      for (let x = START; x < this.map.width; x += STEP) {
        if (solid.some((r) => pointInRect(x, y, r, 4))) continue; // not inside a wall
        this.thrown.push({ id: this.nextThrownId++, kind: 'smoke', owner: -1, team: -1, x, y, vx: 0, vy: 0, timer: 0, active: false, life: 0, radius: 0, door: -1, next: 0, burst: 0, dir: 0 });
        n++;
      }
    }
    return n;
  }

  /** Puts every breached wall and broken table back the way the map started (a new round in the same house). */
  repairWalls(): void {
    if (!this.breaches.length && !this.smashed.length && this.woodHp.every((h, i) => h === this.woodMax[i])) return;
    this.freshMap();
  }

  /** Browsers: match the server's list of holes. */
  syncBreaches(holes: Hole[]): void {
    const same = (a: Hole, b: Hole) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && !a.outer === !b.outer && !a.glass === !b.glass && !a.slit === !b.slit;
    if (holes.length < this.breaches.length || this.breaches.some((h, i) => !same(h, holes[i]))) this.resyncMap(holes, this.smashed);
    for (let i = this.breaches.length; i < holes.length; i++) this.breach(holes[i]);
  }

  /** Browsers: match the server's wooden cover. `damaged` is [id, health, id, health...] for chipped
   *  blocks still standing; `smashed` lists the broken ones in the order they broke. */
  syncWood(damaged: number[], smashed: number[]): void {
    if (smashed.length < this.smashed.length || this.smashed.some((id, i) => id !== smashed[i])) this.resyncMap(this.breaches, smashed);
    for (let i = this.smashed.length; i < smashed.length; i++) this.smashWood(smashed[i]);
    const hp = new Map<number, number>();
    for (let i = 0; i + 1 < damaged.length; i += 2) hp.set(damaged[i], damaged[i + 1]);
    this.woodMax.forEach((max, id) => {
      if (max > 0 && this.woodHp[id] > 0) this.woodHp[id] = hp.get(id) ?? max;
    });
  }

  /** Starts from the fresh map and applies these holes and broken blocks (browsers, when the server's list
   *  doesn't follow on from ours, e.g. a new round). */
  private resyncMap(holes: Hole[], smashed: number[]): void {
    holes = [...holes]; smashed = [...smashed];
    this.freshMap();
    for (const h of holes) this.breach(h);
    for (const id of smashed) this.smashWood(id);
  }

  /** Chips a wooden block. Breaks it at 0 health. */
  damageWood(id: number, amount: number): void {
    if (!(this.woodHp[id] > 0) || amount <= 0) return;
    this.woodHp[id] = Math.max(0, this.woodHp[id] - amount);
    if (this.woodHp[id] > 0) return;
    this.smashWood(id);
    const b = this.baseMap.blocks[id];
    this.sound('splinter', b.x + b.w / 2, b.y + b.h / 2, -1);
  }

  /** The wooden block breaks: gone from the map, so you can walk, see and shoot through where it was. */
  private smashWood(id: number): void {
    this.woodHp[id] = 0;
    if (!this.smashed.includes(id)) this.smashed.push(id);
    const i = this.map.blocks.findIndex((b) => b.id === id);
    if (i >= 0) this.map.blocks.splice(i, 1);
    this.mapVersion++;
  }

  /** The wooden block (if any) that a bullet stopping at (x, y) hit. */
  private woodAt(x: number, y: number): Block | null {
    for (const b of this.map.blocks) {
      if (b.id !== undefined && this.woodHp[b.id] > 0 && distToRect(x, y, b) < 1) return b;
    }
    return null;
  }

  /** Adds a player to the given team, or to the team with fewer people. Returns null if that team is full. */
  addPlayer(name: string, maxPerTeam = 2, wantedTeam?: number, loadout: Loadout = DEFAULT_LOADOUT, gear: Gear = DEFAULT_GEAR, roles: RoleGadgets = DEFAULT_ROLE_GADGETS, attach?: [Attach, Attach]): Player | null {
    if (this.rules.ffa && !this.director) return this.addFfaPlayer(name, loadout, gear, roles, attach, wantedTeam);
    const counts = [0, 1].map((t) => this.players.filter((p) => p.team === t).length);
    const team = wantedTeam ?? (counts[0] <= counts[1] ? 0 : 1);
    if (counts[team] >= maxPerTeam) return null;
    const p = newPlayer(this.nextId++, name, team, loadout, gear);
    p.nextRoles = [...roles];
    if (attach) p.nextAttach = attachRecord(loadout, attach);
    p.money = MONEY.start;
    this.players.push(p);
    if (this.director) { this.spawn(p, counts[team]); return p; } // training: no rounds
    if (counts[team] === 0 && counts[1 - team] > 0 && !this.objective.matchOver) {
      this.startRound(); // the first opponent just arrived: start a fresh round
    } else {
      this.spawn(p, counts[team]);
      // Joining between rounds (or mid-round in a one-life mode): you play from the next round.
      p.alive = this.roundActive && (this.rules.respawn || !this.rules.rounds || this.roundJustStarted());
      if (!p.alive && this.rules.respawn && this.roundActive) p.respawnAt = this.time + RESPAWN_DELAY;
    }
    return p;
  }

  /** Free-for-all: everyone is on a team of their own. */
  private addFfaPlayer(name: string, loadout: Loadout, gear: Gear, roles: RoleGadgets, attach?: [Attach, Attach], lobbyTeam?: number): Player {
    const id = this.nextId++;
    const p = newPlayer(id, name, this.royale ? this.squadTeam(id, true, lobbyTeam) : FFA_TEAM_BASE + id, loadout, gear);
    p.lobbyTeam = lobbyTeam;
    p.nextRoles = [...roles];
    if (attach) p.nextAttach = attachRecord(loadout, attach);
    p.money = MONEY.start;
    const others = this.players.length;
    this.players.push(p);
    if (others === 1 && !this.objective.matchOver) {
      this.startRound(); // the first opponent just arrived: start fresh
    } else {
      this.spawn(p, 0);
      p.alive = this.roundActive;
      // Battle royale: there's no dropping in halfway. You watch until the next match.
      if (this.royale && this.time - this.roundStartedAt > 2) { p.alive = false; p.diedAt = -99; }
      if (others > 0) p.protectedUntil = this.time + SPAWN_PROTECTION;
    }
    return p;
  }

  /** Battle royale (either size). */
  get royale(): boolean {
    return isRoyale(this.mode);
  }

  /** Battle royale: the squad a new player joins. Solo: one of their own. Duos: a squad with a free spot,
   *  people before bots, and friends who picked the same lobby team together; else a new squad. */
  squadTeam(id: number, human: boolean, lobbyTeam?: number): number {
    const size = this.rules.squad ?? 1;
    if (size <= 1) return FFA_TEAM_BASE + id;
    const squads = new Map<number, Player[]>();
    for (const p of this.players) {
      if (p.id === id || p.team < FFA_TEAM_BASE) continue;
      squads.set(p.team, [...(squads.get(p.team) ?? []), p]);
    }
    const open = [...squads].filter(([, list]) => list.length < size);
    const score = ([, list]: [number, Player[]]) => (human && list.every((q) => !q.filler) ? 2 : 0)
      + (human && lobbyTeam !== undefined && list.some((q) => q.lobbyTeam === lobbyTeam) ? 1 : 0) + list.length * 0.1;
    open.sort((a, b) => score(b) - score(a));
    return open.length ? open[0][0] : FFA_TEAM_BASE + id;
  }

  private roundStartedAt = 0;
  private roundJustStarted(): boolean {
    return this.time - this.roundStartedAt < 0.5;
  }

  removePlayer(id: number): void {
    const i = this.players.findIndex((p) => p.id === id);
    if (i < 0) return;
    if (this.objective.hostage?.escort === id) this.dropHostage();
    this.players.splice(i, 1);
    this.sightMemory.delete(id);
    this.checkRoundOver();
  }

  private teamsPresent(): number {
    return new Set(this.players.map((p) => p.team)).size;
  }

  /** The team attacking this round in attack/defend modes: Blue in odd rounds, Orange in even ones. */
  private attackingTeam(): number {
    return this.rules.roles ? (this.round + 1) % 2 : -1;
  }

  /** Where this player starts: their team's yard, or inside the house when defending. */
  private spawnPoint(p: Player, nthOnTeam: number): { x: number; y: number; angle: number } {
    const o = this.objective;
    if (o.attackers >= 0 && p.team !== o.attackers && this.defenderSpots.length) {
      const s = this.defenderSpots[nthOnTeam % this.defenderSpots.length];
      const attackerYard = this.map.spawns[o.attackers % this.map.spawns.length];
      return { x: s.x, y: s.y, angle: Math.atan2(attackerYard.y - s.y, attackerYard.x - s.x) };
    }
    if (this.royale && !this.director) return this.royaleSpawnPoint(p);
    if (this.rules.ffa && !this.director) return this.ffaSpawnPoint(p);
    const s = this.map.spawns[p.team % this.map.spawns.length];
    // Teammates line up 50 apart (0, +50, -50, +100, -100), a second line a step ahead of the first.
    const row = nthOnTeam % 5, line = Math.floor(nthOnTeam / 5) % 2;
    const offset = row === 0 ? 0 : (row % 2 ? 1 : -1) * 50 * Math.ceil(row / 2);
    return { x: s.x + Math.cos(s.angle) * 50 * line, y: s.y + offset, angle: s.angle };
  }

  /** Free-for-all: the spot (both yards, or a free place in any room) furthest from everyone else alive,
   *  facing the middle of the map. */
  private ffaSpawnPoint(p: Player): { x: number; y: number; angle: number } {
    const spots: { x: number; y: number }[] = this.map.spawns.map((s) => ({ x: s.x, y: s.y }));
    for (const r of this.map.rooms ?? this.map.indoor) spots.push(...this.freeSpots(r, 1, PLAYER.radius));
    const others = this.players.filter((o) => o !== p && o.alive);
    const room = (s: { x: number; y: number }) => others.length
      ? Math.min(...others.map((o) => Math.hypot(o.x - s.x, o.y - s.y))) : Math.random();
    let best = spots[0], bestRoom = -1;
    for (const s of spots) {
      const r = room(s) + Math.random() * 40; // a little randomness so you don't always land in the same place
      if (r > bestRoom) { best = s; bestRoom = r; }
    }
    return { x: best.x, y: best.y, angle: Math.atan2(this.map.height / 2 - best.y, this.map.width / 2 - best.x) };
  }

  /** Battle royale: where each squad starts this match, by team. */
  private squadStarts = new Map<number, { x: number; y: number; angle: number }>();

  /** Battle royale: squads start at the town's yard spawns, as far from the other squads as they can be.
   *  Squadmates start side by side. */
  private royaleSpawnPoint(p: Player): { x: number; y: number; angle: number } {
    let s = this.squadStarts.get(p.team);
    if (!s) {
      const taken = [...this.squadStarts.values()];
      const spots = this.map.spawns.length ? this.map.spawns : [{ x: this.map.width / 2, y: this.map.height / 2, angle: 0 }];
      let bestRoom = -1;
      for (const c of spots) {
        const room = (taken.length ? Math.min(...taken.map((t) => Math.hypot(t.x - c.x, t.y - c.y))) : 1e6) + Math.random() * 60;
        if (room > bestRoom) { bestRoom = room; s = c; }
      }
      s = { x: s!.x, y: s!.y, angle: s!.angle };
      this.squadStarts.set(p.team, s);
      return s;
    }
    // A squadmate is already here: stand beside them (on a free spot).
    const mates = this.players.filter((o) => o !== p && o.team === p.team).length;
    const side = s.angle + Math.PI / 2;
    for (const d of [45, -45, 90, -90, 0]) {
      const x = s.x + Math.cos(side) * d * Math.max(1, mates), y = s.y + Math.sin(side) * d * Math.max(1, mates);
      if (!this.moveBlockers().some((b) => pushCircleOutOfRect({ x, y }, PLAYER.radius + 2, b))) return { x, y, angle: s.angle };
    }
    return s;
  }

  /** Puts a player at their start with a fresh body and the guns and gear this mode gives them. */
  private spawn(p: Player, nthOnTeam: number): void {
    const s = this.spawnPoint(p, nthOnTeam);
    respawn(p, s.x, s.y, s.angle);
    this.equip(p);
  }

  /** Hands out guns and gear the way the current mode wants. */
  private equip(p: Player): void {
    const r = this.rules;
    let guns: WeaponId[] = [...p.nextLoadout];
    let gear: Gear = [...p.nextGear];
    if (r.roles) {
      const atk = p.team === this.objective.attackers;
      gear = [gear[0], atk ? p.nextRoles[0] : p.nextRoles[2], atk ? p.nextRoles[1] : p.nextRoles[3]];
    }
    let gearLeft = gear.map((g) => GEAR[g].count);
    if (r.ownGuns) guns = allowedLoadout(guns as Loadout, this.custom.banned); // custom games: banned guns swapped out
    if (this.mode === 'gungame') guns = [GUN_GAME_ORDER[Math.min(p.level, GUN_GAME_ORDER.length - 1)]];
    if (this.mode === 'chamber') guns = [CHAMBER.gun];
    if (r.economy) {
      // Buy what you picked, cheapest essentials first. Guns you survived with are free.
      const cost = (id: WeaponId) => (p.owned.includes(id) ? 0 : PRICES[id]);
      const before = p.money;
      const bought: WeaponId[] = [];
      const pistol = cost(guns[1]) <= p.money ? guns[1] : allowedLoadout(['carbine', 'pistol'], this.custom.banned)[1];
      p.money -= cost(pistol);
      if (cost(guns[0]) <= p.money) { p.money -= cost(guns[0]); bought.push(guns[0]); }
      bought.push(pistol);
      guns = bought;
      gearLeft = gear.map((g, i) => {
        if (PRICES[g] > p.money) return 0;
        p.money -= PRICES[g];
        return gearLeft[i];
      });
      p.spent = before - p.money;
      p.owned = [];
    }
    if (!r.gear) gearLeft = [0, 0, 0];
    p.loadout = guns;
    p.gear = gear;
    p.gearLeft = gearLeft;
    p.weaponIndex = 0;
    p.attach = r.ownGuns ? { ...p.nextAttach } : {};
    p.ammo = guns.map((id) => (this.mode === 'chamber' ? 1 : this.gun(p, id).magazineSize));
  }

  weapon(p: Player): Weapon {
    return this.gun(p, p.loadout[p.weaponIndex] ?? p.loadout[0]);
  }

  /** One of a player's guns with their attachments on. Modes that hand out guns use them plain. */
  gun(p: Player, id: WeaponId): Weapon {
    return withAttach(WEAPONS[id], this.rules.ownGuns ? p.attach?.[id] : undefined);
  }

  /** Sets a player's movement cushion (0 snappy .. 100 fluid). Applies right away. */
  setCushion(id: number, cushion: number): void {
    const p = this.players.find((o) => o.id === id);
    if (p) p.cushion = Math.min(100, Math.max(0, Math.round(cushion)));
  }

  /** Picks the guns and gear a player gets from their next spawn on. */
  setLoadout(id: number, loadout: Loadout, gear?: Gear, roles?: RoleGadgets, attach?: [Attach, Attach]): void {
    const p = this.players.find((o) => o.id === id);
    if (!p) return;
    p.nextLoadout = [...loadout];
    if (attach) p.nextAttach = attachRecord(loadout, attach);
    if (gear) p.nextGear = [...gear];
    if (roles) p.nextRoles = [...roles];
    if (this.director && p.alive && !this.rules.coop) {
      // Training: new guns right away, fully loaded.
      p.loadout = [...loadout];
      p.attach = { ...p.nextAttach };
      p.ammo = loadout.map((w) => this.gun(p, w).magazineSize);
      p.weaponIndex = 0;
      p.reloadLeft = p.cooldown = p.burstLeft = 0;
      p.equipLeft = this.gun(p, loadout[0]).equipTime;
      p.gear = [...p.nextGear];
      p.gearLeft = p.gear.map((g) => GEAR[g].count);
    }
  }

  /** Adds a computer-controlled player (training range). */
  addBot(name: string, team: number, loadout: Loadout, x: number, y: number, angle: number, kind: BotKind): Player {
    const p = newPlayer(this.nextId++, name, team, loadout, DEFAULT_GEAR);
    p.gearLeft = [0, 0, 0]; // bots don't throw anything
    respawn(p, x, y, angle);
    p.bot = kind;
    this.players.push(p);
    return p;
  }

  /** Back to round 1 with scores, money and gun levels reset. */
  resetMatch(): void {
    this.scores = [0, 0];
    this.round = 0;
    this.objective.matchOver = false;
    for (const p of this.players) {
      p.kills = p.deaths = p.wins = p.level = 0;
      p.money = MONEY.start;
      p.spent = 0;
      p.owned = [];
    }
    this.startRound();
  }

  startRound(): void {
    // A round that was cut short before anyone played it (e.g. the first opponent just joined): give the money back.
    if (this.roundActive && this.rules.economy) for (const p of this.players) { p.money += p.spent; p.spent = 0; }
    this.round++;
    if (this.nextMap) this.setMap(this.nextMap(this.round));
    else this.repairWalls();
    for (const d of this.doors) resetDoor(d);
    this.layoutEpoch++; // everyone knows how the house starts again
    this.thrown.length = 0;
    this.knives.length = 0;
    this.blasts.length = 0;
    this.pings.length = 0;
    this.kills.length = 0;
    this.setUpObjective();
    const teamCount = new Map<number, number>();
    for (const p of this.players) {
      const n = teamCount.get(p.team) ?? 0;
      teamCount.set(p.team, n + 1);
      this.spawn(p, n); // teammates spawn a little apart
      p.lives = CHAMBER.lives;
    }
    this.roundActive = true;
    this.roundStartedAt = this.time;
    this.restartAt = -1;
    if (this.objective.zone) this.checkRoyaleOver(); // squads and players left, for the HUD
    const o = this.objective;
    o.roundEndsAt = this.rules.roundTime > 0 ? this.time + this.rules.roundTime : -1;
    const side = o.attackers >= 0 ? `  ·  ${TEAM_NAMES[o.attackers]} attacks` : '';
    this.showBanner(this.rules.rounds ? `Round ${this.round}${side}` : this.rules.name, 2);
  }

  /** Advances the match by dt seconds. inputs maps player id -> that player's input this tick.
   *  Players in `hold` (online, their input hasn't arrived yet) wait this tick instead of guessing. */
  step(inputs: Map<number, InputState>, dt: number, hold?: ReadonlySet<number>): void {
    this.time += dt;
    this.history = this.history.filter((h) => h.time <= this.time && this.time - h.time <= LAG_COMP.maxRewind + 0.1);
    const botInputs = this.director?.inputs(this, dt) ?? this.botDriver?.inputs(this, dt);
    for (const p of this.players) {
      if (hold?.has(p.id)) continue;
      this.simulatePlayer(p, inputs.get(p.id) ?? botInputs?.get(p.id) ?? emptyInput(p.aim), dt);
    }
    this.separatePlayers();
    this.stepDoors(dt);
    this.stepThrown(dt);
    this.stepMode(dt);
    this.director?.update(this, dt);
    while (this.tracers.length && this.time - this.tracers[0].time > 1) this.tracers.shift();
    while (this.blasts.length && this.time - this.blasts[0].time > 2) this.blasts.shift();
    while (this.sounds.length && this.time - this.sounds[0].time > 1) this.sounds.shift();
    while (this.kills.length && this.time - this.kills[0].time > 6) this.kills.shift();
    for (let i = this.pings.length - 1; i >= 0; i--) {
      if (this.time > (this.pings[i].until ?? this.pings[i].time + SENSOR.pingTime)) this.pings.splice(i, 1);
    }
    if (this.restartAt >= 0 && this.time >= this.restartAt) {
      if (this.objective.matchOver) this.resetMatch(); else this.startRound();
    }
    this.recordPositions();
  }

  // --- Lag compensation --------------------------------------------------------

  /** Where everyone stood over the last quarter second, one entry per tick. */
  private history: { time: number; pos: Map<number, { x: number; y: number }> }[] = [];
  /** The game time the shooting player's screen showed enemies at (from their input), or -1. */
  private viewTime = -1;

  private recordPositions(): void {
    const pos = new Map<number, { x: number; y: number }>();
    for (const p of this.players) if (p.alive) pos.set(p.id, { x: p.x, y: p.y });
    this.history.push({ time: this.time, pos });
  }

  /** Where `o` was at game time t, as the shooter's screen showed them, or null to use where they are now. */
  rewound(o: Player, t: number): { x: number; y: number } | null {
    if (t < 0 || t >= this.time) return null;
    t = Math.max(t, this.time - LAG_COMP.maxRewind);
    const h = this.history;
    for (let i = h.length - 1; i >= 0; i--) {
      if (h[i].time > t) continue;
      const a = h[i].pos.get(o.id);
      const next = h[i + 1];
      const b = next?.pos.get(o.id);
      if (!a) return null;
      let x = a.x, y = a.y;
      if (b && next.time > h[i].time) {
        const f = (t - h[i].time) / (next.time - h[i].time);
        x += (b.x - a.x) * f; y += (b.y - a.y) * f;
      }
      if (Math.hypot(x - o.x, y - o.y) > LAG_COMP.maxShift) return null;
      return { x, y };
    }
    return null;
  }

  // --- Things that block -------------------------------------------------------

  /** Walls, crates and doors (shut, or the swung slab of an open one): block vision and bullets. */
  sightBlockers(): Rect[] {
    // Asked for many times a tick (every line of sight check), so the list is kept until a wall or door changes.
    const c = this.sightCache;
    if (c && c.map === this.map && c.version === this.mapVersion && c.count === this.map.blocks.length && c.doors === this.doors
      && this.doors.every((d, i) => d.angle === c.angles[i] && d.broken === c.broken[i])) return c.list;
    const out: Rect[] = this.map.blocks.filter((b) => blocksSight(b.kind));
    for (const d of this.doors) if (!d.broken) out.push(doorShape(d));
    this.sightCache = {
      map: this.map, version: this.mapVersion, count: this.map.blocks.length, doors: this.doors,
      angles: this.doors.map((d) => d.angle), broken: this.doors.map((d) => d.broken), list: out,
    };
    this.sightStamp++;
    return out;
  }
  private sightCache: { map: MapDef; version: number; count: number; doors: Door[]; angles: number[]; broken: boolean[]; list: Rect[] } | null = null;
  /** Goes up every time the list of things that block sight is rebuilt (for caches that depend on it). */
  private sightStamp = 0;
  /** Flashlight beam outlines worked out this tick, so many viewers can share them. */
  private beamCache = new Map<string, { x: number; y: number }[]>();
  private beamCacheKey = '';

  /** Everything above plus low cover: blocks movement. */
  moveBlockers(): Rect[] {
    const out: Rect[] = [...this.map.blocks];
    for (const d of this.doors) if (!d.broken) out.push(doorShape(d));
    return out;
  }

  /** Low cover (counters, sofas, sandbags...) within COVER.reach of a point. */
  private lowCoverNear(x: number, y: number): Rect[] {
    const r = COVER.reach;
    return this.map.blocks.filter((b) => b.kind === 'low'
      && x > b.x - r && x < b.x + b.w + r && y > b.y - r && y < b.y + b.h + r
      && Math.hypot(x - clamp(x, b.x, b.x + b.w), y - clamp(y, b.y, b.y + b.h)) <= r);
  }

  /** True if `target` is crouched right behind low cover that's between them and (x, y):
   *  then nobody at (x, y) can see them, and bullets from there hit the cover.
   *  (tx, ty) is the part of the target being looked at (default: their middle). */
  hiddenByCover(x: number, y: number, target: Player, tx = target.x, ty = target.y): boolean {
    if (!target.crouch) return false;
    const dist = Math.hypot(tx - x, ty - y);
    if (dist < COVER.lookOver) return false; // close enough to look right over it
    const near = this.lowCoverNear(target.x, target.y);
    return near.length > 0 && castRay(x, y, Math.atan2(ty - y, tx - x), dist, near) < dist - 0.01;
  }

  // --- Vision ------------------------------------------------------------------

  fov(p: Player): number {
    return deg(p.steady ? PLAYER.steadyFovDeg : PLAYER.fovDeg);
  }

  visionRange(p: Player): number {
    return p.steady ? PLAYER.steadyVisionRange : PLAYER.visionRange;
  }

  /** Smoke clouds that are out right now. */
  smokes(): Circle[] {
    const key = `${this.time}:${this.sightStamp}:${this.thrown.length}`;
    if (key === this.smokeKey) return this.smokeCache;
    this.smokeKey = key;
    this.smokeCache = this.thrown.filter((t) => t.kind === 'smoke' && t.active && t.radius > 0).map((t) => {
      const fill = this.fillFor(t);
      return { x: t.x, y: t.y, r: fill.reach + SMOKE_CELL, fill, filled: this.filledCells(t) };
    });
    return this.smokeCache;
  }
  private smokeKey = '';
  private smokeCache: Circle[] = [];

  /** How a smoke or gas cloud spreads over the floor (worked out once per cloud, from the walls when it went off). */
  fillFor(t: Thrown): Fill {
    const k = `${t.id}:${Math.round(t.x)}:${Math.round(t.y)}`;
    let f = this.fills.get(k);
    if (!f) {
      if (this.fills.size > Math.max(30, this.thrown.length * 2)) this.fills.clear(); // room for a hotbox's many clouds
      f = smokeFill(this.sightBlockers(), t.x, t.y, t.kind === 'gas' ? GAS.cells : SMOKE.cells);
      this.fills.set(k, f);
    }
    return f;
  }
  private readonly fills = new Map<string, Fill>();

  /** How many of a cloud's cells are full of smoke right now: it flows out, then pulls back in at the end. */
  filledCells(t: Thrown): number {
    const spec = t.kind === 'gas' ? GAS : SMOKE;
    const k = Math.min(1, (spec.duration - t.life) / spec.growTime, t.life / spec.fadeTime);
    return Math.max(1, Math.round(this.fillFor(t).pts.length / 2 * Math.max(0, k)));
  }

  /** Is there smoke at (x, y) from cloud s? */
  private smokeAt(s: Circle, x: number, y: number): boolean {
    if ((x - s.x) ** 2 + (y - s.y) ** 2 > s.r * s.r) return false;
    return !s.fill || inFill(s.fill, s.x, s.y, s.filled ?? Infinity, x, y);
  }

  /** How far you can see along a ray: walls, closed doors and smoke all stop it.
   *  From inside smoke you only see a few steps. */
  sightDistance(ox: number, oy: number, angle: number, max: number, blockers = this.sightBlockers(), smokes = this.smokes()): number {
    let d = castRay(ox, oy, angle, max, blockers);
    const dx = Math.cos(angle), dy = Math.sin(angle);
    for (const s of smokes) {
      if (this.smokeAt(s, ox, oy)) { d = Math.min(d, SMOKE.seeInside); continue; }
      const inCircle = (ox - s.x) ** 2 + (oy - s.y) ** 2 < s.r * s.r; // e.g. next room over, behind a wall
      const t0 = inCircle ? 0 : rayCircle(ox, oy, dx, dy, s.x, s.y, s.r);
      if (t0 >= d) continue;
      // Smoke fills only the room it's in: walk through the circle until the first spot the smoke reaches.
      const along = (s.x - ox) * dx + (s.y - oy) * dy;
      const half = Math.sqrt(Math.max(0, s.r * s.r - ((ox - s.x) ** 2 + (oy - s.y) ** 2 - along * along)));
      const t1 = Math.min(d, along + half); // where the ray leaves the circle
      for (let t = Math.max(0, t0); t <= t1; t += SMOKE_CELL / 2) {
        if (this.smokeAt(s, ox + dx * t, oy + dy * t)) { d = Math.min(d, t + 10); break; }
      }
    }
    return d;
  }

  /** True if nothing solid (and, if withSmoke, no smoke) is between the two points. */
  clearLine(x1: number, y1: number, x2: number, y2: number, withSmoke: boolean): boolean {
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const a = Math.atan2(y2 - y1, x2 - x1);
    const reach = withSmoke ? this.sightDistance(x1, y1, a, dist) : castRay(x1, y1, a, dist, this.sightBlockers());
    return reach >= dist - 0.01;
  }

  canSeePoint(p: Player, x: number, y: number, blockers = this.sightBlockers(), smokes = this.smokes()): boolean {
    const dx = x - p.x, dy = y - p.y;
    const dist = Math.hypot(dx, dy);
    // Flashed: sightLimit is just arm's reach. Otherwise the cone, whose edges touch the small circle.
    if ((dist <= PLAYER.peripheralRadius || dist <= this.sightLimit(p, Math.atan2(dy, dx)))
      && this.sightDistance(p.x, p.y, Math.atan2(dy, dx), dist, blockers, smokes) >= dist - 0.01) return true;
    return this.thrown.length > 0 && this.seesThroughCam(p, x, y, smokes);
  }

  // --- Door cameras --------------------------------------------------------------

  /** The door camera p is looking at right now (one of their team's, aimed at, close enough), or null. */
  activeCam(p: Player): Thrown | null {
    if (!p.alive || p.blind > BLIND_THRESHOLD) return null;
    let best: Thrown | null = null, bestOff = deg(DOORCAM.lookHalfDeg);
    for (const t of this.thrown) {
      if (t.kind !== 'doorcam' || !t.active || t.team !== p.team || jammed(t)) continue;
      const d = Math.hypot(t.x - p.x, t.y - p.y);
      if (d > DOORCAM.lookRange) continue;
      const off = d < 1 ? 0 : Math.abs(angleDiff(p.aim, Math.atan2(t.y - p.y, t.x - p.x)));
      if (off <= bestOff) { best = t; bestOff = off; }
    }
    return best;
  }

  /** Can p see (x, y) through the door camera they're looking at? A narrow, fixed cone straight out from the camera. */
  seesThroughCam(p: Player, x: number, y: number, smokes = this.smokes()): boolean {
    const t = this.activeCam(p);
    if (!t) return false;
    const dist = Math.hypot(x - t.x, y - t.y);
    if (dist > DOORCAM.range) return false;
    const a = Math.atan2(y - t.y, x - t.x);
    if (dist > 2 && Math.abs(angleDiff(t.dir, a)) > deg(DOORCAM.viewHalfDeg)) return false;
    // All walls: callers may pass a list trimmed to around the player, not the camera.
    return this.sightDistance(t.x, t.y, a, dist, this.sightBlockers(), smokes) >= dist - 0.01;
  }

  /** The outline of what p sees through the door camera they're looking at (a thin fan), or null. For drawing the fog. */
  camPolygon(p: Player): { x: number; y: number }[] | null {
    const t = this.activeCam(p);
    if (!t) return null;
    const blockers = nearRects(this.sightBlockers(), t.x, t.y, DOORCAM.range + 5), smokes = this.smokes();
    const aim = t.dir, half = deg(DOORCAM.viewHalfDeg), steps = 24;
    const pts = [{ x: t.x, y: t.y }];
    for (let i = 0; i <= steps; i++) {
      const a = aim - half + (2 * half * i) / steps;
      const d = this.sightDistance(t.x, t.y, a, DOORCAM.range, blockers, smokes);
      pts.push({ x: t.x + Math.cos(a) * d, y: t.y + Math.sin(a) * d });
    }
    return pts;
  }

  /** True if any part of the other player is inside p's vision cone with no wall in between. */
  canSee(p: Player, other: Player): boolean {
    const blockers = this.sightBlockers();
    const smokes = this.smokes();
    const len = Math.hypot(other.x - p.x, other.y - p.y) || 1;
    const sx = (-(other.y - p.y) / len) * PLAYER.radius * 0.8;
    const sy = ((other.x - p.x) / len) * PLAYER.radius * 0.8;
    // Crouched behind low cover: only a part of them sticking out past its end gives them away.
    const sees = (x: number, y: number) => this.canSeePoint(p, x, y, blockers, smokes) && !this.hiddenByCover(p.x, p.y, other, x, y);
    const inView = sees(other.x, other.y) || sees(other.x + sx, other.y + sy) || sees(other.x - sx, other.y - sy);
    return inView && (!this.night || this.litFor(p, other));
  }

  // --- Night ---------------------------------------------------------------------

  /** Night map: lights off (see night.ts). */
  get night(): boolean {
    return !!this.map.night;
  }

  /** Night: is `other` lit up (or close enough) for p to make them out? p already has a clear view of them. */
  litFor(p: Player, other: Player): boolean {
    if (Math.hypot(other.x - p.x, other.y - p.y) <= NIGHT.closeSight) return true;
    if (other.light) return true; // you see their flashlight
    if (this.tracers.some((t) => t.shooter === other.id && this.time - t.time < NIGHT.flashTime)) return true; // muzzle flash
    return this.litAt(other.x, other.y, other);
  }

  /** Night: is there light at (x, y)? Moonlight outside, window light, or someone's flashlight beam. */
  litAt(x: number, y: number, skip?: Player): boolean {
    if (outdoorsAt(this.map, x, y)) return true;
    if (this.fireLit(x, y)) return true;
    const blockers = this.sightBlockers();
    for (const l of windowLights(this.map)) {
      if (!inConvex(windowPool(l), x, y)) continue;
      // From the middle of the window, nothing in the way (light doesn't go through the next wall).
      const wx = (l.x1 + l.x2) / 2 + l.nx * 2, wy = (l.y1 + l.y2) / 2 + l.ny * 2;
      const d = Math.hypot(x - wx, y - wy);
      if (castRay(wx, wy, Math.atan2(y - wy, x - wx), d, blockers) >= d - 0.01) return true;
    }
    return this.players.some((q) => q !== skip && this.inBeam(q, x, y));
  }

  /** Night: is (x, y) inside q's flashlight beam, with nothing (smoke included) in the way? */
  inBeam(q: Player, x: number, y: number): boolean {
    if (!q.alive || !q.light || q.bot === 'target') return false;
    const d = Math.hypot(x - q.x, y - q.y);
    if (d > NIGHT.beamRange) return false;
    const a = Math.atan2(y - q.y, x - q.x);
    if (d > PLAYER.radius && Math.abs(angleDiff(q.aim, a)) > deg(NIGHT.beamHalfDeg)) return false;
    return this.sightDistance(q.x, q.y, a, d) >= d - 0.01;
  }

  /** Night: does any of q's flashlight beam fall where e can see? (Sampled along the beam's rays.) */
  beamSeenBy(e: Player, q: Player): boolean {
    if (!q.alive || !q.light || q.bot === 'target') return false;
    if (Math.hypot(e.x - q.x, e.y - q.y) > this.visionRange(e) + NIGHT.beamRange) return false;
    const pts = this.beamPolygon(q), smokes = this.smokes();
    const blockers = nearRects(this.sightBlockers(), e.x, e.y, this.visionRange(e) + 2);
    for (let i = 1; i < pts.length; i += 3) {
      for (const t of [0.3, 0.65, 0.97]) {
        if (this.canSeePoint(e, q.x + (pts[i].x - q.x) * t, q.y + (pts[i].y - q.y) * t, blockers, smokes)) return true;
      }
    }
    return false;
  }

  /** The outline of q's flashlight beam: a fan of rays stopped by walls, doors and smoke. For drawing. */
  beamPolygon(q: Beam): { x: number; y: number }[] {
    const all = this.sightBlockers(), smokes = this.smokes();
    // The same beam is asked for by every viewer in a tick: work it out once.
    const stamp = `${this.time}:${this.sightStamp}:${smokes.length}`;
    if (stamp !== this.beamCacheKey) { this.beamCache.clear(); this.beamCacheKey = stamp; }
    const key = `${q.x},${q.y},${q.aim}`;
    const cached = this.beamCache.get(key);
    if (cached) return cached;
    const blockers = nearRects(all, q.x, q.y, NIGHT.beamRange + 2);
    const half = deg(NIGHT.beamHalfDeg), steps = 36;
    const pts = [{ x: q.x, y: q.y }];
    for (let i = 0; i <= steps; i++) {
      const a = q.aim - half + (2 * half * i) / steps;
      const d = this.sightDistance(q.x, q.y, a, NIGHT.beamRange, blockers, smokes);
      pts.push({ x: q.x + Math.cos(a) * d, y: q.y + Math.sin(a) * d });
    }
    this.beamCache.set(key, pts);
    return pts;
  }

  /** How far p can see (ignoring walls) in direction a. The cone's two edges are straight lines
   *  touching the small circle around p, so the circle and cone join cleanly with no crease. */
  sightLimit(p: Player, a: number): number {
    const r = PLAYER.peripheralRadius;
    if (p.blind > BLIND_THRESHOLD) return r;
    const reach = this.visionRange(p), half = this.fov(p) / 2;
    const off = Math.abs(angleDiff(p.aim, a));
    if (off <= half) return reach;
    if (off >= Math.PI / 2 + half) return r;
    // Distance from p to the edge line, which runs parallel to the cone's edge, r out to the side.
    return Math.max(r, Math.min(reach, r / Math.cos(off - Math.PI / 2 - half)));
  }

  /** The outline of everything p can see: a full circle of rays, each as long as sightLimit and stopped by walls.
   *  Besides evenly spaced rays, it aims a pair of rays just past every wall corner, smoke edge and cone kink,
   *  so shadow edges sit exactly where they should and slide smoothly as you move instead of jumping between rays. */
  visionPolygon(p: Player): { x: number; y: number }[] {
    const smokes = this.smokes();
    const reach = this.visionRange(p);
    // No ray goes further than `reach`, so walls further away than that can be left out.
    const blockers = nearRects(this.sightBlockers(), p.x, p.y, reach + 5);
    const front = Math.min(TAU, this.fov(p) + Math.PI), start = p.aim - front / 2;
    // Every angle as an offset from `start`, 0..TAU, so they sort around the circle.
    const offsets: number[] = [];
    const at = (a: number) => { const o = ((a - start) % TAU + TAU) % TAU; offsets.push(o); };
    const pair = (a: number) => { at(a - 1e-4); at(a); at(a + 1e-4); };
    // Fine steps across the cone and its edges, coarse steps behind where it is only the circle.
    const frontSteps = Math.ceil(front / deg(0.75));
    for (let i = 0; i <= frontSteps; i++) offsets.push((front * i) / frontSteps);
    const back = TAU - front;
    const backSteps = Math.ceil(back / deg(6));
    for (let i = 1; i < backSteps; i++) offsets.push(front + (back * i) / backSteps);
    // The kinks in sightLimit: the cone's edges and where its edge lines meet the small circle.
    const half = this.fov(p) / 2;
    for (const a of [p.aim - half, p.aim + half, p.aim - half - Math.PI / 2, p.aim + half + Math.PI / 2]) pair(a);
    const near = (x: number, y: number) => (x - p.x) ** 2 + (y - p.y) ** 2 < (reach + 5) ** 2;
    const corner = (x: number, y: number) => { if (near(x, y)) pair(Math.atan2(y - p.y, x - p.x)); };
    for (const b of blockers) {
      // Skip walls entirely out of range.
      const cx = clamp(p.x, b.x, b.x + b.w), cy = clamp(p.y, b.y, b.y + b.h);
      if (!near(cx, cy)) continue;
      const s = b.slab;
      if (s) {
        // A swung door: the corners of its straight part, plus the sides of its rounded ends.
        const ex = s.x2 - s.x1, ey = s.y2 - s.y1, len = Math.hypot(ex, ey) || 1;
        const nx = (-ey / len) * s.r, ny = (ex / len) * s.r;
        for (const [x, y] of [[s.x1, s.y1], [s.x2, s.y2]]) {
          corner(x + nx, y + ny); corner(x - nx, y - ny);
          const d = Math.hypot(x - p.x, y - p.y);
          if (d > s.r && near(x, y)) {
            const a = Math.atan2(y - p.y, x - p.x), w = Math.asin(s.r / d);
            pair(a - w); pair(a + w);
          }
        }
      } else {
        corner(b.x, b.y); corner(b.x + b.w, b.y); corner(b.x, b.y + b.h); corner(b.x + b.w, b.y + b.h);
      }
    }
    // The edges of each smoke cloud's shadow.
    for (const c of smokes) {
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d <= c.r || d > reach + c.r) continue;
      const a = Math.atan2(c.y - p.y, c.x - p.x), w = Math.asin(c.r / d);
      pair(a - w); pair(a + w);
    }
    offsets.sort((a, b) => a - b);
    const pts: { x: number; y: number }[] = [];
    let last = -1;
    for (const o of offsets) {
      if (o - last < 1e-5) continue;
      last = o;
      const a = start + o;
      const d = this.sightDistance(p.x, p.y, a, this.sightLimit(p, a), blockers, smokes);
      pts.push({ x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d });
    }
    return pts;
  }

  // --- Weapons -----------------------------------------------------------------

  /** Current cone of fire in radians (full width). */
  spread(p: Player): number {
    const w = this.weapon(p);
    let d = w.baseSpreadDeg + w.maxExtraSpreadDeg * p.instability;
    if (p.steady) d *= w.steadySpreadMultiplier;
    return deg(d);
  }

  /** Begin reloading. Magazine guns swap the whole mag; shell guns get ready, then load one shell at a time. */
  private startReload(p: Player, w: Weapon): void {
    const extra = p.ammo[p.weaponIndex] === 0 ? (w.emptyReloadExtra ?? 0) : 0;
    p.reloadLeft = p.reloadTotal = w.reloadStyle === 'shells'
      ? (w.reloadStart ?? 0) + extra + w.reloadTime // the first shell also covers getting ready
      : w.reloadTime + extra;
    p.burstLeft = 0;
    this.sound('reload', p.x, p.y, p.id, w.id);
  }

  /** Something made a noise. During prediction only the live pass counts (a replay already played it). */
  sound(k: SoundKind, x: number, y: number, src: number, w?: string, q?: number, sup?: boolean | 'silent'): void {
    if (this.predicting === 'replay') return;
    const e: SoundEvent = { id: 0, k, x: Math.round(x), y: Math.round(y), time: this.time, src };
    if (sup) e.sup = 1;
    if (sup === 'silent') e.sil = 1;
    if (w) e.w = w;
    if (q !== undefined) e.q = Math.round(q * 100) / 100;
    if (this.predicting === 'live') { this.predictedSounds.push(e); return; }
    e.id = this.nextSoundId++;
    this.sounds.push(e);
  }

  // --- Simulation --------------------------------------------------------------

  /** Client side prediction: '' on the server; 'replay' or 'live' while your browser runs your own
   *  player ahead of the server, so moving and shooting react the moment you press a key. */
  private predicting: '' | 'replay' | 'live' = '';
  /** Shots your browser fired during prediction ('live' only), to draw right away. */
  readonly predictedShots: Tracer[] = [];
  /** The door your browser guessed you just tapped E on ('live' only); the client takes it and clears it. */
  predictedDoor: { index: number; target: number } | null = null;
  private decoyShots = 0;

  /** Moves and fires `p` for one tick using only things that are safe to guess (no damage, no doors,
   *  no grenades). The browser calls this for its own player; the server's answer corrects it. */
  predict(p: Player, inp: InputState, dt: number, live: boolean): void {
    this.predicting = live ? 'live' : 'replay';
    try { this.simulatePlayer(p, inp, dt); } finally { this.predicting = ''; }
  }

  /** Online: one extra tick of a player's own input, used when their inputs arrived late and bunched
   *  up, so the server catches up to where their browser already shows them. */
  catchUp(p: Player, inp: InputState, dt: number): void {
    this.simulatePlayer(p, inp, dt);
  }

  private simulatePlayer(p: Player, inp: InputState, dt: number): void {
    // Lag compensation: only a number we can use, and only from people (bots see the present).
    this.viewTime = typeof inp.viewTime === 'number' && Number.isFinite(inp.viewTime) ? inp.viewTime : -1;
    p.hitFlash = Math.max(0, p.hitFlash - dt);
    p.blind = Math.max(0, p.blind - dt);
    p.daze = Math.max(0, p.daze - dt);
    p.jammed = Math.max(0, p.jammed - dt);
    if (!p.alive) {
      p.vx = p.vy = 0;
      p.crouch = false;
      return;
    }
    p.crouch = !!inp.crouch;
    p.light = inp.light !== false && p.jammed <= 0; // bots leave it out: their lights are always on. An EMP kills it.
    // Right click is steady aim, except on the double barrel where it fires both barrels.
    p.steady = inp.steady && !this.weapon(p).bothBarrels;
    p.aimDistance = inp.aimDistance;

    // Planting or defusing: keep holding E and stand still until it's done.
    // Morphine and saline: they keep going on their own while you stand still; moving stops them.
    const medic = p.action === 'heal' || p.action === 'revive' || p.action === 'cut'; // (cut: plasma cutter, same rules)
    const moving = Math.hypot(inp.moveX, inp.moveY) > 0.25;
    if (p.action && this.predicting && !(medic && moving)) { p.vx = p.vy = 0; return; } // the server decides when it ends
    if (p.action && !this.predicting) {
      const keep = medic ? !moving && (p.action === 'cut' ? this.cuts.has(p.id) : this.canKeepTreating(p)) : inp.interactHeld && this.roundActive && this.canKeepActing(p);
      if (!keep) {
        p.action = '';
      } else {
        p.actionLeft -= dt;
        p.vx = p.vy = 0;
        p.aim = inp.aimAngle;
        if (p.actionLeft <= 0) this.finishAction(p);
        return;
      }
    }

    // Turn toward the aim, no faster than the max turn speed.
    const maxStep = PLAYER.maxTurnSpeedDeg > 0 ? deg(PLAYER.maxTurnSpeedDeg) * dt : Infinity;
    const turn = clamp(angleDiff(p.aim, inp.aimAngle), -maxStep, maxStep);
    p.aim = (p.aim + turn) % TAU;

    // Move with a little acceleration, then push out of anything solid.
    let mx = inp.moveX, my = inp.moveY;
    const ml = Math.hypot(mx, my);
    if (ml > 1) { mx /= ml; my /= ml; }
    const heavy = (this.weapon(p).moveSpeedMultiplier ?? 1) * (p.escorting ? 0.85 : 1); // e.g. the LMG slows you down
    const speed = PLAYER.moveSpeed * heavy * (p.steady ? PLAYER.steadyMoveMultiplier : 1) * (p.crouch ? PLAYER.crouchMoveMultiplier : 1)
      * (p.daze > 0 ? STINGER.moveMultiplier : 1); // stung: legs and eyes stinging
    const tx = mx * speed - p.vx, ty = my * speed - p.vy;
    const tl = Math.hypot(tx, ty), maxDv = (p.bot ? PLAYER.acceleration : cushionAcceleration(p.cushion)) * dt;
    if (tl <= maxDv) { p.vx += tx; p.vy += ty; } else { p.vx += (tx / tl) * maxDv; p.vy += (ty / tl) * maxDv; }
    const ox = p.x, oy = p.y;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const blockers = this.moveBlockers();
    for (let k = 0; k < 2; k++) for (const r of blockers) pushCircleOutOfRect(p, PLAYER.radius, r);
    // Sliding along a wall shouldn't keep building up speed into it.
    if (dt > 0) { p.vx = (p.x - ox) / dt; p.vy = (p.y - oy) / dt; }
    this.footsteps(p, Math.hypot(p.x - ox, p.y - oy), dt);
    if (!this.predicting) { this.glassCuts(p); this.pickUpKnives(p); }
    if (this.predicting === 'live' && inp.interactPressed) this.predictDoor(p, inp);

    if (!this.predicting) {
      this.doorKeys(p, inp, dt);
      if (inp.grenadePressed) this.useGear(p, 0);
      else if (inp.gadgetPressed) this.useGear(p, 1);
      else if (inp.gadget2Pressed) this.useGear(p, 2);
    }
    p.meleeLeft = Math.max(0, p.meleeLeft - dt);
    if (inp.meleePressed && p.meleeLeft <= 0 && p.throwLeft <= 0) this.melee(p);
    if (p.throwLeft > 0) { p.throwLeft -= dt; return; } // hands busy throwing or striking: no shooting
    this.updateWeapon(p, inp, dt, Math.abs(turn));
  }

  /** Walking over throwing knives on the floor picks them up, if you carry throwing knives and have room. */
  private pickUpKnives(p: Player): void {
    if (!this.knives.length || !p.alive) return;
    const slot = p.loadout.indexOf('knives');
    if (slot < 0) return;
    const max = this.gun(p, 'knives').magazineSize;
    for (let i = this.knives.length - 1; i >= 0 && p.ammo[slot] < max; i--) {
      const k = this.knives[i];
      if (Math.hypot(k.x - p.x, k.y - p.y) > KNIFE_PICKUP.reach) continue;
      this.knives.splice(i, 1);
      p.ammo[slot]++;
      this.sound('shell', p.x, p.y, p.id, 'knives');
    }
  }

  /** A throwing knife comes to rest on the floor at (x, y). */
  private dropKnife(owner: Player, x: number, y: number, a: number): void {
    this.knives.push({ id: this.nextKnifeId++, x: Math.round(x), y: Math.round(y), a: Math.round(a * 100) / 100, owner: owner.id, team: owner.team });
    if (this.knives.length > KNIFE_PICKUP.max) this.knives.shift();
  }

  /** Is `o` holding a riot shield up toward a hit coming in at point (x, y)? */
  shieldFaces(o: Player, x: number, y: number, ox = o.x, oy = o.y): boolean {
    if (!o.alive || !this.weapon(o).shield) return false;
    return Math.abs(angleDiff(o.aim, Math.atan2(y - oy, x - ox))) <= deg(SHIELD.arcDeg);
  }

  /** A footstep every STRIDE of walking. Slow walking (steady aim) is quieter; shuffling makes none. */
  private footsteps(p: Player, moved: number, dt: number): void {
    if (this.predicting === 'replay' || dt <= 0) return;
    const speed = moved / dt;
    if (speed < SILENT_SPEED) { this.strideLeft.set(p.id, STRIDE * 0.5); return; } // the first step comes quickly
    const left = (this.strideLeft.get(p.id) ?? STRIDE * 0.5) - moved;
    if (left > 0) { this.strideLeft.set(p.id, left); return; }
    this.strideLeft.set(p.id, left + STRIDE);
    const q = clamp((speed - SILENT_SPEED) / (PLAYER.moveSpeed - SILENT_SPEED), 0.15, 1);
    this.sound('step', p.x, p.y, p.id, undefined, q);
  }

  private separatePlayers(): void {
    const min = PLAYER.radius * 2;
    for (let i = 0; i < this.players.length; i++) {
      for (let j = i + 1; j < this.players.length; j++) {
        const a = this.players[i], b = this.players[j];
        if (!a.alive || !b.alive) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d >= min || d === 0) continue;
        const push = (min - d) / 2;
        a.x -= (dx / d) * push; a.y -= (dy / d) * push;
        b.x += (dx / d) * push; b.y += (dy / d) * push;
      }
    }
  }

  private updateWeapon(p: Player, inp: InputState, dt: number, turned: number): void {
    const w = this.weapon(p);
    p.cooldown = Math.max(0, p.cooldown - dt);
    const rec = deg(w.recoilRecoveryDegPerSec) * dt;
    p.recoil = Math.abs(p.recoil) <= rec ? 0 : p.recoil - Math.sign(p.recoil) * rec;

    // Settle over time, but never below what your current movement allows.
    const moveFloor = w.moveInstability * clamp(Math.hypot(p.vx, p.vy) / PLAYER.moveSpeed, 0, 1);
    p.instability = Math.max(p.instability - dt / w.settleTime, moveFloor, p.daze > 0 ? STINGER.instability * Math.min(1, p.daze) : 0);
    p.instability = Math.min(p.instability + turned * w.turnInstability, 1);

    if (inp.swapPressed && p.loadout.length > 1) {
      p.weaponIndex = (p.weaponIndex + 1) % p.loadout.length;
      p.reloadLeft = 0;
      p.cooldown = 0;
      p.burstLeft = 0;
      p.equipLeft = this.weapon(p).equipTime;
      p.instability = Math.min(p.instability + 0.3, 1);
      this.sound('swap', p.x, p.y, p.id, this.weapon(p).id);
      return;
    }
    if (p.equipLeft > 0) { p.equipLeft -= dt; return; }
    const mag = () => p.ammo[p.weaponIndex];
    const volley = !!w.bothBarrels && inp.steadyPressed; // double barrel: both barrels at once
    if (p.reloadLeft > 0) {
      // Shell-by-shell guns can stop reloading early to shoot what's already loaded.
      const interrupt = w.reloadStyle === 'shells' && mag() > 0 && (inp.firePressed || volley);
      if (!interrupt) {
        p.reloadLeft -= dt;
        if (p.reloadLeft <= 0) {
          if (w.reloadStyle === 'shells') {
            p.ammo[p.weaponIndex]++;
            this.sound('shell', p.x, p.y, p.id, w.id);
            if (mag() < w.magazineSize) p.reloadLeft = p.reloadTotal = w.reloadTime; // next shell
            else { p.reloadLeft = 0; this.sound('pump', p.x, p.y, p.id, w.id); }
          } else {
            p.ammo[p.weaponIndex] = w.magazineSize;
            this.sound('magin', p.x, p.y, p.id, w.id);
          }
        }
        return;
      }
      p.reloadLeft = 0;
    }
    const noReload = this.mode === 'chamber' || !!w.thrown; // One in the Chamber: the only way to get a bullet is a kill. Knives: pick them up
    if (inp.reloadPressed && mag() < w.magazineSize && !noReload) { this.startReload(p, w); return; }
    if (noReload && mag() <= 0) {
      if (inp.firePressed && p.cooldown <= 0 && !this.predicting && !w.thrown) this.knife(p);
      return;
    }

    const inBurst = p.burstLeft > 0;
    const wantsFire = inBurst || volley || (w.automatic ? inp.fireHeld : inp.firePressed);
    if (!wantsFire || p.cooldown > 0) return;
    if (mag() <= 0) { // dry trigger pull reloads
      p.burstLeft = 0;
      this.sound('dry', p.x, p.y, p.id, w.id);
      if (!inBurst) this.startReload(p, w);
      return;
    }

    // Burst guns: one trigger pull queues several rounds, fired burstInterval apart.
    if (!inBurst && (w.burstCount ?? 1) > 1) p.burstLeft = w.burstCount!;
    const shells = volley ? mag() : 1;
    p.ammo[p.weaponIndex] -= shells;
    if (p.burstLeft > 0) p.burstLeft--;
    p.cooldown = p.burstLeft > 0 ? (w.burstInterval ?? 0.07) : w.fireInterval;
    // Random angle inside the cone, more likely near the middle. The "random" numbers come from
    // your shot count, so your browser can draw the exact same shot before the server answers.
    const shot = ++p.shots;
    const rand = seededRandom(p.id * 100003 + shot * 7919);
    const angle = p.aim + p.recoil + (rand() - rand()) * this.spread(p) * 0.5;
    const pellets = (w.pellets ?? 1) * shells;
    this.doorHits.clear();
    for (let i = 0; i < pellets; i++) {
      const fan = pellets > 1 ? (rand() - 0.5) * deg(w.pelletSpreadDeg ?? 0) : 0;
      this.fireHitscan(p, angle + fan, w, shot, i);
    }
    // Shotgun shell into a door from up close: it comes off its hinges.
    for (const [i, dmg] of this.doorHits) if (dmg >= DOOR_BLOW.minDamage) this.blowDoor(this.doors[i], p);
    p.instability = Math.min(p.instability + w.shotInstability * shells, 1);
    this.sound('shot', p.x + Math.cos(p.aim) * PLAYER.radius, p.y + Math.sin(p.aim) * PLAYER.radius, p.id, w.id, shells > 1 ? 1 : undefined, w.silent ? 'silent' : w.suppressed);
    if (!this.predicting) { this.director?.shot(this, p); this.botDriver?.shot(this, p); }
    const kick = deg(w.recoilKickDeg) * shells;
    p.recoil = clamp(p.recoil + kick * (rand() < 0.5 ? 1 : -1), -kick * 3, kick * 3);
  }

  /** The bullet arrives instantly along a ray: stops at the first wall or player. */
  private fireHitscan(shooter: Player, angle: number, w: Weapon, shot: number, pellet: number): void {
    if (this.predicting === 'replay') return; // already drawn the first time round
    const dx = Math.cos(angle), dy = Math.sin(angle);
    let dist = castRay(shooter.x, shooter.y, angle, w.maxRange, this.sightBlockers());
    // Crouched behind low cover yourself: your bullets hit it. Stand up (C) to shoot over it.
    if (shooter.crouch) dist = Math.min(dist, castRay(shooter.x, shooter.y, angle, dist, this.lowCoverNear(shooter.x, shooter.y)));
    let victim: Player | null = null;
    let coverHit = Infinity; // where the bullet hit low cover that someone crouched behind
    let shieldHit = false; // stopped on a riot shield
    const lag = !this.predicting && !shooter.bot && this.viewTime >= 0;
    const noFriendlyFire = friendlyFactor(this.custom) === 0;
    for (const o of this.players) {
      if (o === shooter || o.id === shooter.id || !o.alive) continue;
      if (noFriendlyFire && o.team === shooter.team) continue; // friendly fire off: bullets pass teammates by
      // Online: test the enemy where the shooter's screen showed them a moment ago (see LAG_COMP).
      const at = (lag && this.rewound(o, this.viewTime)) || o;
      // Riot shield: a bullet coming at its front stops on it (it sticks out a little past their body).
      if (this.weapon(o).shield) {
        const ts = rayCircle(shooter.x, shooter.y, dx, dy, at.x, at.y, PLAYER.radius + SHIELD.reach);
        if (ts < dist && this.shieldFaces(o, shooter.x + dx * ts, shooter.y + dy * ts, at.x, at.y)) {
          dist = ts; victim = null; shieldHit = true; continue;
        }
      }
      const t = rayCircle(shooter.x, shooter.y, dx, dy, at.x, at.y, PLAYER.radius);
      if (t >= dist) continue;
      if (o.crouch && Math.hypot(at.x - shooter.x, at.y - shooter.y) >= COVER.lookOver) {
        const c = castRay(shooter.x, shooter.y, angle, t, this.lowCoverNear(at.x, at.y));
        if (c < t) { coverHit = Math.min(coverHit, c); continue; }
      }
      dist = t; victim = o; shieldHit = false;
    }
    if (coverHit < dist) { dist = coverHit; victim = null; shieldHit = false; }
    // Sensors and decoys on the ground can be shot to pieces.
    let gadget: Thrown | null = null;
    for (const g of this.thrown) {
      if (g.kind !== 'sensor' && g.kind !== 'decoy' && g.kind !== 'alarm') continue;
      const t = rayCircle(shooter.x, shooter.y, dx, dy, g.x, g.y, g.kind === 'sensor' ? SENSOR.hitRadius : g.kind === 'alarm' ? ALARM.hitRadius : DECOY.hitRadius);
      if (t < dist) { dist = t; victim = null; gadget = g; shieldHit = false; }
    }
    const muzzle = Math.min(PLAYER.radius + (w.barrelLength ?? 16), dist);
    const tracer: Tracer = {
      x1: shooter.x + dx * muzzle, y1: shooter.y + dy * muzzle,
      x2: shooter.x + dx * dist, y2: shooter.y + dy * dist,
      hitPlayer: victim !== null && victim.bot !== 'target', time: this.time, // paper targets don't bleed
      shooter: shooter.id, shot, pellet,
    };
    if (w.suppressed) tracer.quiet = true;
    if (w.silent) tracer.quiet = tracer.silent = true;
    if (w.projectile) tracer.proj = w.projectile;
    if (shieldHit) tracer.shield = true;
    if (this.predicting) {
      // Only a guess: no damage. Your screen shows the hit (blood splash, hit marker) right away;
      // if the server says it missed, the splash turns to dust and no blood stays on the floor.
      const hurt = victim && victim.bot !== 'target' && this.time >= victim.protectedUntil;
      this.predictedShots.push(hurt
        ? { ...tracer, local: true, victim: victim!.id, damage: this.mode === 'chamber' ? 999 : damageAt(w, dist) }
        : { ...tracer, local: true });
      return;
    }
    if (gadget) this.thrown.splice(this.thrown.indexOf(gadget), 1);
    this.tracers.push(tracer);
    // A thrown knife drops where it stopped: under whoever it hit, or just short of the wall.
    if (w.thrown) {
      const back = victim ? 0 : dist < w.maxRange - 1 ? KNIFE_PICKUP.wallGap : 0;
      const kd = Math.max(PLAYER.radius, dist - back);
      this.dropKnife(shooter, shooter.x + dx * kd, shooter.y + dy * kd, angle);
    }
    if (shieldHit) { this.sound('impact', tracer.x2, tracer.y2, shooter.id); return; }
    // One thud per person hit per shot, and a couple of wall impacts (not one per shotgun pellet).
    if (victim && victim.bot !== 'target') {
      if (!this.sounds.some((e) => e.k === 'hit' && e.src === victim!.id && e.time === this.time)) this.sound('hit', victim.x, victim.y, victim.id);
    } else if (pellet < 2 && dist < w.maxRange - 1) this.sound('impact', tracer.x2, tracer.y2, shooter.id);
    // One in the Chamber: every bullet kills.
    if (victim) this.damage(victim, this.mode === 'chamber' ? 999 : damageAt(w, dist), shooter, w.id);
    // Hit a wooden crate, or a table someone is crouched behind: chip it.
    else if (!gadget && dist < w.maxRange - 1) {
      const wood = this.woodAt(tracer.x2, tracer.y2);
      // Shotguns tear wooden cover apart.
      if (wood) this.damageWood(wood.id!, damageAt(w, dist) * (w.woodFactor ?? 1));
      else if (w.woodFactor && dist <= DOOR_BLOW.range) {
        const i = this.doorAt(tracer.x2, tracer.y2);
        if (i >= 0) this.doorHits.set(i, (this.doorHits.get(i) ?? 0) + damageAt(w, dist));
      }
    }
  }

  /** Shotgun pellets that hit each door during the shot being fired: door index -> damage. */
  private readonly doorHits = new Map<number, number>();

  /** Index of the door (shut, or its open slab) that a bullet stopping at (x, y) hit, or -1. */
  private doorAt(x: number, y: number): number {
    return this.doors.findIndex((d) => !d.broken && pointInRect(x, y, doorShape(d), 1.5));
  }

  /** A shotgun blows the door off its hinges: it tips over into the room away from the shooter and lies
   *  flat on the floor there (just art: the doorway is open from now on, and you can walk over it). */
  blowDoor(d: Door, from: { x: number; y: number }): void {
    if (!d || d.broken) return;
    const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
    // Out through the far side of the doorway, square to the wall, leaning a little the way the shot went.
    const shot = Math.atan2(cy - from.y, cx - from.x);
    const normal = d.h >= d.w ? (Math.cos(shot) >= 0 ? 0 : Math.PI) : (Math.sin(shot) >= 0 ? Math.PI / 2 : -Math.PI / 2);
    const a = normal + clamp(angleDiff(shot, normal), -0.3, 0.3);
    d.open = true; d.broken = true; d.locked = false; d.angle = d.target = 0;
    // How much floor there is to land on before a wall or furniture.
    const room = castRay(cx, cy, a, DOOR_BLOW.room, this.sightBlockers());
    d.flung = { a: Math.round(a * 1000) / 1000, room: Math.round(room), at: this.time };
    this.blasts.push({ kind: 'doorblow', x: cx, y: cy, time: this.time, a });
    this.sound('splinter', cx, cy, -1);
  }

  /** One in the Chamber, out of bullets: a short knife swing that kills whoever is right in front. */
  private knife(p: Player): void {
    p.cooldown = CHAMBER.knifeCooldown;
    p.knifeAt = this.time;
    this.sound('knife', p.x, p.y, p.id);
    const best = this.meleeTarget(p, CHAMBER.knifeRange - PLAYER.radius, 140);
    if (best) this.damage(best, CHAMBER.knifeDamage, p, 'knife');
  }

  /** Melee (V): a quick strike with the gun. Hits the closest enemy right in front of you, never
   *  through a wall or door. Stops a reload, and your hands are busy for a moment afterwards. */
  private melee(p: Player): void {
    p.meleeLeft = MELEE.cooldown;
    p.throwLeft = Math.max(p.throwLeft, MELEE.busyTime);
    p.reloadLeft = 0;
    p.burstLeft = 0;
    p.steady = false;
    // Your browser draws the strike right away; replays of old inputs mustn't restart it.
    if (this.predicting !== 'replay') p.knifeAt = this.time;
    this.sound('knife', p.x, p.y, p.id);
    if (this.predicting) return; // the server decides who got hit
    const chamber = this.mode === 'chamber';
    const o = this.meleeTarget(p, chamber ? CHAMBER.knifeRange - PLAYER.radius : MELEE.reach, MELEE.arcDeg);
    if (!o) return;
    // Straight into a riot shield: it bounces off.
    if (!chamber && this.shieldFaces(o, p.x, p.y)) { this.sound('impact', o.x, o.y, p.id); return; }
    // From behind (they're facing away from you): a takedown.
    const behind = Math.abs(angleDiff(o.aim, Math.atan2(o.y - p.y, o.x - p.x))) < deg(60);
    this.sound('hit', o.x, o.y, o.id);
    this.damage(o, chamber ? CHAMBER.knifeDamage : behind ? MELEE.backDamage : MELEE.damage, p, chamber ? 'knife' : 'melee', p);
  }

  /** The closest living enemy within `reach` of your body and inside an `arcDeg` sweep in front, with nothing solid between. */
  private meleeTarget(p: Player, reach: number, arcDeg: number): Player | null {
    let best: Player | null = null, bestDist = reach + PLAYER.radius * 2;
    for (const o of this.players) {
      if (o === p || o.id === p.id || !o.alive || o.team === p.team) continue;
      const d = Math.hypot(o.x - p.x, o.y - p.y);
      if (d > bestDist || Math.abs(angleDiff(p.aim, Math.atan2(o.y - p.y, o.x - p.x))) > deg(arcDeg / 2)) continue;
      if (!this.clearLine(p.x, p.y, o.x, o.y, false)) continue;
      best = o; bestDist = d;
    }
    return best;
  }

  private damage(p: Player, amount: number, attacker: Player | null = null, weapon = '', from?: { x: number; y: number }): void {
    if (!p.alive) return; // e.g. several shotgun pellets hitting someone already down
    if (this.time < p.protectedUntil) return; // just respawned
    // Custom games: friendly fire can be off or halved (your own grenade still hurts you).
    if (attacker && attacker !== p && attacker.id !== p.id && attacker.team === p.team) {
      amount *= friendlyFactor(this.custom);
      if (amount <= 0) return;
    }
    // Armor plate: soaks the hit first. A hit it takes all of still flinches you.
    const hadPlate = p.gear.some((g, i) => g === 'plate' && p.gearLeft[i] > 0);
    amount = soakPlate(p.gear, p.gearLeft, amount);
    if (hadPlate && !p.gear.some((g, i) => g === 'plate' && p.gearLeft[i] > 0)) this.sound('impact', p.x, p.y, p.id); // the plate cracks
    p.health -= amount;
    p.hitFlash = 0.12;
    if (p.action === 'heal' || p.action === 'revive' || p.action === 'cut') p.action = ''; // getting hit knocks the needle (or the torch) out
    this.director?.hurt(this, p, attacker);
    this.botDriver?.hurt(this, p, attacker);
    if (p.health > 0) return;
    p.health = 0;
    p.alive = false;
    // Knocked over away from the shot or blast; with no source (e.g. the bomb's own owner) fall backwards.
    const src = from ?? (attacker && attacker !== p ? attacker : null);
    p.fallAngle = src && (src.x !== p.x || src.y !== p.y) ? Math.atan2(p.y - src.y, p.x - src.x) : p.aim + Math.PI;
    p.diedAt = this.time;
    p.killedBy = attacker && attacker !== p && attacker.team !== p.team ? attacker.id : -1;
    p.killedWith = weapon;
    p.action = '';
    this.sound('death', p.x, p.y, p.id);
    this.onKill(p, attacker, weapon);
    this.checkRoundOver();
  }

  /** Bookkeeping when someone goes down: kill feed, scores, Gun Game levels, bullets, money, respawns. */
  private onKill(victim: Player, killer: Player | null, weapon: string): void {
    victim.deaths++;
    if (victim.escorting) this.dropHostage();
    const enemyKill = !!killer && killer !== victim && killer.team !== victim.team;
    this.kills.push({
      killer: killer && killer !== victim ? killer.name : '', killerTeam: killer?.team ?? -1,
      victim: victim.name, victimTeam: victim.team, weapon, time: this.time,
    });
    if (enemyKill) {
      killer!.kills++;
      if (this.rules.economy) killer!.money = Math.min(MONEY.max, killer!.money + MONEY.kill);
    }
    if (this.mode === 'gungame') {
      if (enemyKill && this.roundActive) {
        if (killer!.level >= GUN_GAME_ORDER.length - 1) {
          this.endMatch(killer!.team, `${killer!.name} wins Gun Game!`);
        } else {
          killer!.level++;
          this.giveGun(killer!, GUN_GAME_ORDER[killer!.level]);
        }
      }
      victim.respawnAt = this.time + RESPAWN_DELAY;
    } else if (this.mode === 'chamber') {
      if (enemyKill && killer!.alive) killer!.ammo[0] = Math.min(killer!.ammo[0] + 1, WEAPONS[CHAMBER.gun].magazineSize);
      victim.lives--;
      if (victim.lives > 0) victim.respawnAt = this.time + RESPAWN_DELAY;
    }
  }

  /** Gun Game: swap straight to the next gun, fully loaded. */
  private giveGun(p: Player, id: WeaponId): void {
    p.loadout = [id];
    p.weaponIndex = 0;
    p.ammo = [WEAPONS[id].magazineSize];
    p.reloadLeft = 0;
    p.burstLeft = 0;
    p.cooldown = 0;
    p.equipLeft = WEAPONS[id].equipTime;
  }

  /** A team is still in the round if anyone on it is alive or waiting to respawn. */
  private teamsStanding(): Set<number> {
    return new Set(this.players.filter((p) => p.alive || p.respawnAt >= 0).map((p) => p.team));
  }

  private checkRoundOver(): void {
    if (this.director) return; // training has no rounds
    if (this.royale) { this.checkRoyaleOver(); return; }
    if (!this.roundActive || !this.rules.rounds || this.teamsPresent() < 2) return;
    const standing = this.teamsStanding();
    const o = this.objective;
    if (this.mode === 'bomb' && o.bomb) {
      // Once the bomb is down, the attackers win by surviving or by the bomb going off.
      if (!standing.has(1 - o.attackers)) this.endRound(o.attackers, `Defenders eliminated. ${TEAM_NAMES[o.attackers]} wins the round`);
      return;
    }
    if (standing.size > 1) return;
    if (standing.size === 1) {
      const winner = [...standing][0];
      this.endRound(winner, `${TEAM_NAMES[winner]} team wins the round`);
    } else {
      this.endRound(-1, 'Draw');
    }
  }

  /** Battle royale: a squad with nobody left alive is out, and places behind every squad still standing.
   *  The last squad standing wins the match. */
  private checkRoyaleOver(): void {
    const z = this.objective.zone;
    if (!this.roundActive || !z) return;
    const squads = new Set(this.players.map((p) => p.team));
    const standing = new Set(this.players.filter((p) => p.alive).map((p) => p.team));
    const placed = new Set(z.places.filter((_, i) => i % 2 === 0));
    for (const team of squads) {
      if (standing.has(team) || placed.has(team)) continue;
      z.places.push(team, Math.max(1, standing.size + 1));
    }
    z.squads = standing.size;
    z.squadsTotal = Math.max(z.squadsTotal, squads.size);
    z.alive = this.players.filter((p) => p.alive).length;
    if (squads.size < 2 || standing.size > 1) return; // alone in the town (nobody to beat yet), or still a fight on
    if (standing.size === 0) { this.endMatch(-1, 'Nobody made it out'); return; }
    const winner = [...standing][0];
    z.places.push(winner, 1);
    for (const p of this.players) if (p.team === winner) p.wins++;
    const names = this.players.filter((p) => p.team === winner).map((p) => p.name);
    this.endMatch(winner, `${names.join(' & ')} ${names.length > 1 ? 'win' : 'wins'} the battle royale!`);
  }

  /** Scores the round (winner -1 = draw), pays out money, and queues the next round or the match end. */
  private endRound(winner: number, text: string): void {
    if (!this.roundActive) return;
    this.roundActive = false;
    for (const p of this.players) p.action = '';
    if (this.rules.economy) {
      for (const p of this.players) {
        p.money = Math.min(MONEY.max, p.money + (p.team === winner ? MONEY.win : MONEY.loss));
        p.owned = p.alive ? [...p.loadout] : []; // survivors keep their guns
      }
    }
    if (winner >= 0) {
      this.scores[winner]++;
      for (const p of this.players) if (p.team === winner) p.wins++;
    }
    const ws = this.rules.winScore;
    if (winner >= 0 && ws > 0 && this.scores[winner] >= ws) {
      this.endMatch(winner, `${TEAM_NAMES[winner]} team wins the match ${this.scores[winner]} : ${this.scores[1 - winner]}`);
      return;
    }
    // A kill just ended it: wait for that player's killcam before the next round.
    const killcam = this.players.some((p) => !p.alive && p.killedBy >= 0 && this.time - p.diedAt < 0.1);
    const wait = killcam ? Math.max(ROUND_RESTART_DELAY, KILLCAM_LENGTH + 0.3) : ROUND_RESTART_DELAY;
    this.showBanner(text, wait);
    this.restartAt = this.time + wait;
  }

  /** Someone won the whole match: show it for a while, then start a fresh match. */
  private endMatch(_team: number, text: string): void {
    this.roundActive = false;
    this.objective.matchOver = true;
    for (const p of this.players) { p.action = ''; p.respawnAt = -1; }
    this.showBanner(text, MATCH_OVER_DELAY);
    this.restartAt = this.time + MATCH_OVER_DELAY;
  }

  /** Tapping E next to a door opens it (it swings away from you) or, if it's open, closes it.
   *  Tapping again while it's still swinging sends it back the other way. */
  private interact(p: Player): void {
    if (this.director?.interact(this, p)) return;
    const i = pickDoor(this.doors, p, this.map.blocks);
    if (i >= 0) this.useDoor(this.doors[i], p);
  }

  /** E for doors, each tick (server only). A tap opens or closes the door in front of you. Pressing E
   *  while walking at a door waits to see if you keep holding it: let go and the door opens as usual,
   *  keep holding and walk into it and you kick it off its hinges. */
  private doorKeys(p: Player, inp: InputState, dt: number): void {
    const held = inp.interactHeld ? (this.eHeld.get(p.id) ?? 0) + dt : 0;
    this.eHeld.set(p.id, held);
    if (inp.interactPressed) {
      // Facing a door right in front of you, E is for the door, even on a bomb site or next to the hostage.
      const di = this.director ? -1 : pickDoor(this.doors, p, this.map.blocks);
      const door = di >= 0 && doorFirst(this.doors[di], p) ? this.doors[di] : null;
      if (door && inp.interactHeld && walkingInto(door, p, inp)) this.pendingDoor.set(p.id, di);
      else if (door) this.useDoor(door, p);
      else if (!this.startObjectiveAction(p)) this.interact(p);
    }
    const pending = this.pendingDoor.get(p.id);
    if (pending !== undefined && !inp.interactHeld) {
      // Let go without kicking: an ordinary tap, if the door is still in reach.
      this.pendingDoor.delete(p.id);
      const d = this.doors[pending];
      if (d && !d.broken && pickDoor([d], p, this.map.blocks) === 0) this.useDoor(d, p);
    }
    if (inp.interactHeld && held >= DOOR.kickHold && !p.action && p.throwLeft <= 0) {
      const k = this.doors.findIndex((d) => !d.broken && touchingDoor(d, p) && walkingInto(d, p, inp));
      if (k >= 0) { this.pendingDoor.delete(p.id); this.kickDoor(this.doors[k], p); }
    }
  }

  /** A door kicked off its hinges: it falls flat on the far side (angle remembers which side), breaks
   *  wooden things pressed against it and knocks down whoever is right behind it. Loud. */
  private kickDoor(d: Door, p: Player): void {
    const h = doorHinge(d);
    const side = -Math.sin(h.base) * (p.x - h.x) + Math.cos(h.base) * (p.y - h.y);
    const fall = side > 0 ? -1 : 1; // the same sign a door opening away from you swings to
    const na = h.base + fall * Math.PI / 2, nx = Math.cos(na), ny = Math.sin(na); // points to the far side
    const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
    d.broken = true; d.open = true; d.locked = false; d.target = 0;
    d.angle = fall * deg(DOOR.maxSwingDeg);
    for (const b of [...this.map.blocks]) {
      if (b.id === undefined || !(this.woodHp[b.id] > 0)) continue;
      const dist = distToRect(cx, cy, b);
      const beyond = (b.x + b.w / 2 - cx) * nx + (b.y + b.h / 2 - cy) * ny > 0;
      if (dist <= 8 || (beyond && dist <= h.len * 0.9)) this.damageWood(b.id, this.woodHp[b.id] + 1);
    }
    for (const o of this.players) {
      if (!o.alive || o === p) continue;
      const ahead = (o.x - cx) * nx + (o.y - cy) * ny;
      if (ahead <= 0 || Math.hypot(o.x - cx, o.y - cy) > h.len * 0.9 + PLAYER.radius) continue;
      o.blind = Math.max(o.blind, DOOR.kickStun);
      o.x += nx * 26; o.y += ny * 26; // knocked back by the door
      this.damage(o, DOOR.kickDamage, p, 'melee', p);
    }
    p.throwLeft = Math.max(p.throwLeft, DOOR.kickBusy);
    this.sound('kick', cx, cy, p.id);
  }

  /** Taps E on a door: opens it (away from you) or closes it. */
  private useDoor(d: Door, p: Player): void {
    if (d.locked) return; // barricaded: only a breaching charge gets through
    const target = doorSwingTarget(d, p);
    d.target = target;
    this.sound(target === 0 ? 'doorclose' : 'dooropen', d.x + d.w / 2, d.y + d.h / 2, p.id);
  }

  /** Your browser guessing what tapping E does, so the door starts swinging the moment you press
   *  (the server still moves the real door). Mirrors the order the server uses. */
  private predictDoor(p: Player, inp: InputState): void {
    const i = pickDoor(this.doors, p, this.map.blocks);
    if (i < 0) return;
    const d = this.doors[i];
    if (!doorFirst(d, p) && this.objectiveActionPossible(p)) return;
    if (doorFirst(d, p) && inp.interactHeld && walkingInto(d, p, inp)) return; // might be a kick: the server decides on release
    if (d.locked) return;
    const target = doorSwingTarget(d, p);
    this.predictedDoor = { index: i, target };
  }

  /** Doors swing toward their target. A door won't swing through someone or another door: it waits
   *  against them and carries on once they move. */
  private stepDoors(dt: number): void {
    const step = deg(DOOR.swingDegPerSec) * dt;
    for (const d of this.doors) {
      if (d.broken || d.angle === d.target) continue;
      const diff = d.target - d.angle;
      const next = Math.abs(diff) <= step ? d.target : d.angle + Math.sign(diff) * step;
      const shape = doorShape(d, next);
      if (this.players.some((o) => o.alive && pushCircleOutOfRect({ x: o.x, y: o.y }, PLAYER.radius - 1, shape))) continue;
      if (next !== 0 && this.doors.some((o) => o !== d && !o.broken && o.angle !== 0 && slabsTouch(shape.slab!, doorShape(o).slab!))) continue;
      if (next === 0 && d.angle !== 0) this.sound('doorshut', d.x + d.w / 2, d.y + d.h / 2, -1); // clicked shut
      d.angle = next;
      d.open = next !== 0;
    }
  }

  // --- Game modes: objectives, round clock, respawns -------------------------------------

  /** Picks bomb sites, the hostage's room and the defenders' start for this round's house. */
  private setUpObjective(): void {
    const o = emptyObjective();
    o.wave = this.objective.wave;
    o.attackers = this.attackingTeam();
    this.objective = o;
    this.defenderSpots = [];
    this.hostageTrail = [];
    this.squadStarts.clear();
    if (this.royale) {
      o.zone = newZone(this.map, this.time, (x, y) => this.standable(x, y));
      this.zoneTickAt = this.time + 1;
    }
    if (o.attackers < 0) return;
    const rooms = objectiveRooms(this.map);
    // Custom maps may have no rooms drawn: then any building counts, or failing that the whole map.
    const indoor = this.map.indoor.length ? this.map.indoor : [{ x: 0, y: 0, w: this.map.width, h: this.map.height }];
    const all = rooms.length ? rooms : indoor.map((r) => ({ ...r, type: 'living' as const }));
    const centre = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
    let defendRoom: Rect = all[0];
    if (this.mode === 'bomb') {
      // The two rooms furthest apart become sites A and B.
      // A bank's vault is always one of them.
      let a = all[0], b = all[all.length - 1], best = -1;
      const vault = all.find((r) => r.type === 'vault' || r.type === 'records'); // embassy: the records room
      for (const r1 of vault ? [vault] : all) for (const r2 of all) {
        const d = Math.hypot(centre(r1).x - centre(r2).x, centre(r1).y - centre(r2).y);
        if (d > best) { best = d; a = r1; b = r2; }
      }
      const [first, second] = centre(a).y <= centre(b).y ? [a, b] : [b, a];
      o.sites = [{ name: 'A', x: first.x, y: first.y, w: first.w, h: first.h }, { name: 'B', x: second.x, y: second.y, w: second.w, h: second.h }];
      // Defenders start in the room closest to halfway between the sites.
      const mid = { x: (centre(a).x + centre(b).x) / 2, y: (centre(a).y + centre(b).y) / 2 };
      const others = all.filter((r) => r !== a && r !== b);
      defendRoom = (others.length ? others : all).reduce((m, r) =>
        Math.hypot(centre(r).x - mid.x, centre(r).y - mid.y) < Math.hypot(centre(m).x - mid.x, centre(m).y - mid.y) ? r : m);
    } else if (this.mode === 'hostage') {
      const home = all[Math.floor(Math.random() * all.length)];
      const spot = this.freeSpots(home, 1, HOSTAGE.radius)[0];
      o.hostage = { x: spot.x, y: spot.y, escort: -1, home: { x: home.x, y: home.y, w: home.w, h: home.h }, seen: true };
      const yard = this.map.spawns[o.attackers % this.map.spawns.length];
      o.extract = { x: yard.x, y: yard.y, r: HOSTAGE.extractRadius };
      const others = all.filter((r) => r !== home);
      defendRoom = others.length ? others[Math.floor(Math.random() * others.length)] : home;
    }
    this.defenderSpots = this.freeSpots(defendRoom, Math.max(2, Math.ceil(this.players.length / 2)), PLAYER.radius);
  }

  /** Can a player stand at (x, y) without being inside anything? */
  standable(x: number, y: number): boolean {
    return x > 0 && y > 0 && x < this.map.width && y < this.map.height
      && !this.moveBlockers().some((b) => pushCircleOutOfRect({ x, y }, PLAYER.radius + 4, b));
  }

  /** Battle royale: the next whole second the cordon hurts people outside it. */
  private zoneTickAt = 0;

  /** Battle royale: the cordon closes in, and hurts everyone outside it once a second. */
  private stepZone(): void {
    const z = this.objective.zone;
    if (!z) return;
    stepZone(z, this.map, this.time, (x, y) => this.standable(x, y));
    if (this.time < this.zoneTickAt) return;
    this.zoneTickAt += 1;
    for (const p of this.players) {
      if (p.alive && outsideZone(z, p.x, p.y)) this.damage(p, z.dps, null, 'cordon');
    }
  }

  /** Random places inside `area` where a circle of radius r fits without touching anything. */
  private freeSpots(area: Rect, count: number, r: number): { x: number; y: number }[] {
    const blockers = this.moveBlockers();
    const pad = r + 6;
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i < 300 && out.length < count; i++) {
      const pt = { x: area.x + pad + Math.random() * Math.max(1, area.w - pad * 2), y: area.y + pad + Math.random() * Math.max(1, area.h - pad * 2) };
      if (blockers.some((b) => pushCircleOutOfRect({ ...pt }, pad, b))) continue;
      if (out.some((q) => Math.hypot(q.x - pt.x, q.y - pt.y) < r * 3)) continue;
      out.push(pt);
    }
    while (out.length < count) out.push({ x: area.x + area.w / 2 + out.length * 30, y: area.y + area.h / 2 });
    return out;
  }

  private stepMode(dt: number): void {
    const o = this.objective;
    // Respawns.
    for (const p of this.players) {
      if (p.alive || p.respawnAt < 0 || this.time < p.respawnAt) continue;
      p.respawnAt = -1;
      if (!this.roundActive) continue;
      const lives = p.lives;
      this.spawn(p, Math.floor(Math.random() * 3));
      p.lives = lives;
      p.protectedUntil = this.time + SPAWN_PROTECTION;
    }
    if (!this.roundActive) return;
    if (this.royale) this.stepZone();
    // The bomb. (Missions run their own bomb.)
    if (this.mode === 'bomb' && o.bomb && this.time >= o.bomb.explodeAt) {
      const b = o.bomb;
      o.bomb = null;
      this.blasts.push({ kind: 'frag', x: b.x, y: b.y, time: this.time });
      this.sound('bomb', b.x, b.y, -1);
      this.endRound(o.attackers, `The bomb went off. ${TEAM_NAMES[o.attackers]} wins the round`);
      for (const p of this.players) {
        const d = Math.hypot(p.x - b.x, p.y - b.y);
        if (d < BOMB.radius && this.clearLine(b.x, b.y, p.x, p.y, false)) this.damage(p, 200 * (1 - d / BOMB.radius) + 40, null, '', b);
      }
      return;
    }
    // The hostage follows whoever is escorting them, along the path they walked.
    const h = o.hostage;
    if (h && h.escort >= 0) {
      const e = this.players.find((p) => p.id === h.escort);
      if (!e || !e.alive) { this.dropHostage(); } else {
        const last = this.hostageTrail[this.hostageTrail.length - 1];
        if (!last || Math.hypot(e.x - last.x, e.y - last.y) > 8) this.hostageTrail.push({ x: e.x, y: e.y });
        let budget = HOSTAGE.speed * dt;
        while (budget > 0 && this.hostageTrail.length && Math.hypot(e.x - h.x, e.y - h.y) > HOSTAGE.followGap) {
          const t = this.hostageTrail[0];
          const d = Math.hypot(t.x - h.x, t.y - h.y);
          if (d <= budget) { h.x = t.x; h.y = t.y; budget -= d; this.hostageTrail.shift(); } else {
            h.x += ((t.x - h.x) / d) * budget; h.y += ((t.y - h.y) / d) * budget; budget = 0;
          }
        }
        if (this.mode === 'hostage' && o.extract && Math.hypot(h.x - o.extract.x, h.y - o.extract.y) < o.extract.r) {
          this.endRound(o.attackers, `Hostage rescued. ${TEAM_NAMES[o.attackers]} wins the round`);
          return;
        }
      }
    }
    // The round clock. With the bomb down, the bomb's own timer takes over.
    if (!this.director && o.roundEndsAt >= 0 && !o.bomb && this.time >= o.roundEndsAt) {
      if (this.teamsPresent() < 2) { o.roundEndsAt = this.time + this.rules.roundTime; return; } // nobody to play against yet
      if (o.attackers >= 0) this.endRound(1 - o.attackers, `Time's up. ${TEAM_NAMES[1 - o.attackers]} wins the round`);
      else this.endRound(-1, "Time's up. Draw");
    }
  }

  /** E pressed: start planting or defusing, or pick up / let go of the hostage. True if something happened. */
  /** Would tapping E start something for the objective (plant, defuse, pick up or drop the hostage)? */
  private objectiveActionPossible(p: Player): boolean {
    const o = this.objective;
    if (!this.roundActive || o.attackers < 0) return false;
    const attacking = p.team === o.attackers;
    if (this.mode === 'bomb') {
      if (attacking && !o.bomb && this.siteAt(p)) return true;
      if (!attacking && o.bomb && Math.hypot(p.x - o.bomb.x, p.y - o.bomb.y) < BOMB.reach) return true;
    }
    const h = o.hostage;
    return this.mode === 'hostage' && !!h && attacking && (h.escort === p.id || (h.escort < 0 && Math.hypot(p.x - h.x, p.y - h.y) < HOSTAGE.reach));
  }

  private startObjectiveAction(p: Player): boolean {
    const o = this.objective;
    if (!this.roundActive || o.attackers < 0) return false;
    const attacking = p.team === o.attackers;
    if (this.mode === 'bomb') {
      if (attacking && !o.bomb && this.siteAt(p)) {
        p.action = 'plant'; p.actionLeft = p.actionTotal = BOMB.plantTime; return true;
      }
      if (!attacking && o.bomb && Math.hypot(p.x - o.bomb.x, p.y - o.bomb.y) < BOMB.reach) {
        p.action = 'defuse'; p.actionLeft = p.actionTotal = BOMB.defuseTime; return true;
      }
    }
    const h = o.hostage;
    if (this.mode === 'hostage' && h && attacking) {
      if (h.escort === p.id) { this.dropHostage(); return true; }
      if (h.escort < 0 && Math.hypot(p.x - h.x, p.y - h.y) < HOSTAGE.reach) {
        h.escort = p.id;
        p.escorting = true;
        this.hostageTrail = [];
        return true;
      }
    }
    return false;
  }

  private siteAt(p: Player): Site | undefined {
    return this.objective.sites.find((s) => p.x > s.x && p.x < s.x + s.w && p.y > s.y && p.y < s.y + s.h);
  }

  private canKeepActing(p: Player): boolean {
    if (this.director?.keepActing) return this.director.keepActing(this, p);
    const o = this.objective;
    if (p.action === 'plant') return !o.bomb && !!this.siteAt(p);
    if (p.action === 'defuse') return !!o.bomb && Math.hypot(p.x - o.bomb.x, p.y - o.bomb.y) < BOMB.reach;
    return false;
  }

  private finishAction(p: Player): void {
    if (p.action === 'heal' || p.action === 'revive') { this.finishTreatment(p); return; }
    if (p.action === 'cut') {
      const hole = this.cuts.get(p.id);
      p.action = '';
      this.cuts.delete(p.id);
      if (hole) { this.breach(hole); this.sound('splinter', hole.x + hole.w / 2, hole.y + hole.h / 2, p.id); }
      return;
    }
    if (this.director?.finishAction) { this.director.finishAction(this, p); p.action = ''; return; }
    const o = this.objective;
    if (p.action === 'plant') {
      o.bomb = { x: p.x, y: p.y, site: this.siteAt(p)?.name ?? '', explodeAt: this.time + BOMB.fuse };
      this.showBanner(`Bomb planted at ${o.bomb.site}`, 2);
      for (const q of this.players) if (q.action === 'plant') q.action = '';
      this.checkRoundOver(); // e.g. the defenders were already all down
    } else if (p.action === 'defuse') {
      o.bomb = null;
      p.action = '';
      this.endRound(1 - o.attackers, `Bomb defused. ${TEAM_NAMES[1 - o.attackers]} wins the round`);
    }
    p.action = '';
  }

  /** A big explosion (Missions: the weapons cache, a bomb that wasn't defused). Hurts anyone in the open nearby. */
  explode(x: number, y: number, radius: number): void {
    this.blasts.push({ kind: 'frag', x, y, time: this.time });
    this.sound('bomb', x, y, -1);
    for (const p of this.players) {
      if (!p.alive) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < radius && this.clearLine(x, y, p.x, p.y, false)) this.damage(p, 200 * (1 - d / radius) + 40, null, '', { x, y });
    }
  }

  /** p starts leading the hostage (Missions use this too). */
  escortHostage(p: Player): void {
    const h = this.objective.hostage;
    if (!h) return;
    h.escort = p.id;
    p.escorting = true;
    this.hostageTrail = [];
  }

  dropHostage(): void {
    const h = this.objective.hostage;
    if (!h) return;
    for (const p of this.players) if (p.id === h.escort) p.escorting = false;
    h.escort = -1;
    this.hostageTrail = [];
  }

  // --- Morphine and saline --------------------------------------------------------

  /** Who a morphine press would treat: a hurt living teammate right next to you that you're facing, else
   *  yourself if you're hurt. null: nobody needs it (so it isn't wasted). */
  private morphineTarget(p: Player): Player | null {
    let best: Player | null = null, bestTurn = Infinity;
    for (const q of this.players) {
      if (q === p || !q.alive || q.team !== p.team || this.rules.ffa || q.health >= PLAYER.maxHealth) continue;
      if (Math.hypot(q.x - p.x, q.y - p.y) - PLAYER.radius * 2 > MORPHINE.reach) continue;
      const turn = Math.abs(angleDiff(p.aim, Math.atan2(q.y - p.y, q.x - p.x)));
      if (turn <= deg(MORPHINE.faceDeg) && turn < bestTurn) { best = q; bestTurn = turn; }
    }
    return best ?? (p.health < PLAYER.maxHealth ? p : null);
  }

  /** The closest teammate who went down (and hasn't come back yet) whose body is within saline reach. */
  private salineTarget(p: Player): Player | null {
    if (this.rules.ffa) return null;
    let best: Player | null = null, bestDist = Infinity;
    for (const q of this.players) {
      if (q === p || q.alive || q.team !== p.team) continue;
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d - PLAYER.radius * 2 <= SALINE.reach && d < bestDist) { best = q; bestDist = d; }
    }
    return best;
  }

  /** Morphine or saline pressed: start treating someone (the item is used up only if you finish). */
  private startTreatment(p: Player, kind: 'morphine' | 'saline'): void {
    const target = kind === 'morphine' ? this.morphineTarget(p) : this.salineTarget(p);
    if (!target) return;
    p.action = kind === 'morphine' ? 'heal' : 'revive';
    p.actionTarget = target.id;
    p.actionLeft = p.actionTotal = kind === 'morphine' ? MORPHINE.time : SALINE.time;
    p.reloadLeft = 0;
    p.burstLeft = 0;
    this.sound('plant', p.x, p.y, p.id);
  }

  private canKeepTreating(p: Player): boolean {
    const t = this.players.find((q) => q.id === p.actionTarget);
    if (!t) return false;
    if (t === p) return p.action === 'heal';
    const d = Math.hypot(t.x - p.x, t.y - p.y) - PLAYER.radius * 2;
    if (p.action === 'heal') return t.alive && d <= MORPHINE.reach + 15; // a little slack if they shuffle
    return !t.alive && d <= SALINE.reach + 15;
  }

  private finishTreatment(p: Player): void {
    const kind = p.action === 'heal' ? 'morphine' : 'saline';
    const t = this.players.find((q) => q.id === p.actionTarget);
    p.action = '';
    p.actionTarget = -1;
    const slot = p.gear.indexOf(kind);
    if (!t || slot < 0 || p.gearLeft[slot] <= 0) return;
    p.gearLeft[slot]--;
    if (kind === 'morphine') {
      if (t.alive) t.health = Math.min(PLAYER.maxHealth, t.health + MORPHINE.heal);
    } else if (!t.alive) {
      // Back on their feet where they fell, with what they were carrying.
      t.alive = true;
      t.health = SALINE.health;
      t.respawnAt = -1;
      t.blind = 0;
      t.daze = 0;
      t.killedBy = -1;
      t.action = '';
      t.vx = t.vy = 0;
    }
    this.sound('plant', p.x, p.y, p.id);
  }

  // --- Grenades and gadgets -------------------------------------------------------

  /** Climbing through a punched-out window: the broken glass cuts you a little, once each time you
   *  step into the frame. It can't finish you off. */
  private glassCuts(p: Player): void {
    const inside = this.breaches.some((h) => h.glass && distToRect(p.x, p.y, h) < PLAYER.radius * 0.5); // half-way into the frame
    if (inside && !p.inGlass && p.health > 1) {
      this.damage(p, Math.min(PUNCH.cut, p.health - 1), null, 'glass');
      this.sound('glass', p.x, p.y, p.id);
    }
    p.inGlass = inside;
  }

  /** slot 0 = grenade, 1 and 2 = gadgets. Throws it toward your crosshair, or plants a breaching charge. */
  private useGear(p: Player, slot: number): void {
    const kind = p.gear[slot];
    if (kind === 'sticky' && p.throwLeft <= 0) {
      // A sticky charge of yours is out: this press sets it off (the oldest one that's stuck and armed).
      const mine = this.thrown.filter((t) => t.kind === 'sticky' && t.owner === p.id);
      const ready = mine.find((t) => t.active && !jammed(t));
      if (ready) { this.detonate(ready); return; }
      if (mine.some((t) => !t.active)) return; // still flying: wait for it to stick
    }
    if (p.gearLeft[slot] <= 0 || p.throwLeft > 0) return;
    const base = {
      id: this.nextThrownId++, kind, owner: p.id, team: p.team, vx: 0, vy: 0,
      active: false, life: 0, radius: 0, door: -1, next: 0, burst: 3, dir: p.aim,
    };
    if (GEAR[kind].armor) return; // armor plate: worn, nothing to use
    if (kind === 'emp') {
      // EMP: a phone call, not a throw. The whole map: every enemy gadget and charge goes dead and their flashlights go out.
      p.gearLeft[slot]--;
      this.blasts.push({ kind: 'emp', x: p.x, y: p.y, time: this.time });
      this.sound('emp', p.x, p.y, p.id);
      this.emp(p.team, p.id);
      return;
    }
    if (kind === 'morphine' || kind === 'saline') {
      this.startTreatment(p, kind);
      return;
    }
    if (kind === 'plasma') {
      // Plasma cutter: stand still by any wall to burn a shoot-through slot in it. Never runs out.
      const spot = wallSpot(this.map.blocks, p.x, p.y, PLAYER.radius, false, { width: this.map.width, height: this.map.height });
      if (!spot || p.action) return; // no wall in reach
      this.cuts.set(p.id, spot.hole);
      p.action = 'cut';
      p.actionTarget = -1;
      p.actionLeft = p.actionTotal = PLASMA.time;
      p.reloadLeft = 0;
      p.burstLeft = 0;
      this.sound('plasma', spot.cx, spot.cy, p.id);
      return;
    }
    if (kind === 'punch') {
      // Window punch: knock the glass out of the window you're next to. Never runs out.
      const hole = windowSpot(this.map.blocks, p.x, p.y, PLAYER.radius, PUNCH.reach);
      if (!hole) return; // no window in reach
      this.breach(hole);
      p.throwLeft = PUNCH.busyTime;
      p.knifeAt = this.time; // swing your arm like a melee strike
      p.reloadLeft = 0;
      p.burstLeft = 0;
      this.sound('glass', hole.x + hole.w / 2, hole.y + hole.h / 2, p.id);
      return;
    }
    const charge = kind === 'breach' ? BREACH : kind === 'shaped' ? SHAPED : null;
    // A shaped charge also sticks to a building's outside walls.
    const wall = charge ? wallSpot(this.map.blocks, p.x, p.y, PLAYER.radius, kind === 'shaped') : null;
    // Right next to a door, the charge goes on the door; otherwise on a wall you're touching.
    const doorInTheWay = wall && this.doors.some((d) => !d.broken && overlapsRect(grow(wall.hole, 12), d));
    if (charge && wall && !doorInTheWay) {
      this.thrown.push({ ...base, x: wall.cx, y: wall.cy, timer: charge.fuse, hole: wall.hole, dir: wall.dir });
      p.throwLeft = charge.plantTime;
      this.sound('plant', wall.cx, wall.cy, p.id);
    } else if (charge) {
      const di = pickDoor(this.doors, p, this.map.blocks, DOOR.reach + 10);
      if (di < 0) return; // nothing to stick it to
      const d = this.doors[di];
      const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
      const vertical = d.h >= d.w;
      // Stuck to your side of the door.
      const x = vertical ? cx + Math.sign(p.x - cx || 1) * (d.w / 2 + 3) : cx;
      const y = vertical ? cy : cy + Math.sign(p.y - cy || 1) * (d.h / 2 + 3);
      this.thrown.push({ ...base, x, y, timer: charge.fuse, door: di });
      p.throwLeft = charge.plantTime;
      this.sound('plant', x, y, p.id);
    } else if (kind === 'barricade') {
      const di = pickDoor(this.doors, p, this.map.blocks, DOOR.reach + 10);
      if (di < 0 || this.doors[di].locked) return;
      const d = this.doors[di];
      // Close it (unless someone is standing in the doorway) and board it up.
      if (this.players.some((o) => o.alive && pushCircleOutOfRect({ x: o.x, y: o.y }, PLAYER.radius, d))) return;
      d.angle = d.target = 0;
      d.open = false;
      d.locked = true;
      p.throwLeft = BARRICADE.plantTime;
      this.sound('barricade', d.x + d.w / 2, d.y + d.h / 2, p.id);
    } else if (kind === 'doorcam') {
      const di = pickDoor(this.doors, p, this.map.blocks, DOOR.reach + 10);
      if (di < 0) return;
      const d = this.doors[di];
      const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
      const vertical = d.h >= d.w;
      // Slid under the door: it looks out from the far side.
      const side = vertical ? Math.sign(cx - p.x || 1) : Math.sign(cy - p.y || 1);
      const x = vertical ? cx + side * (d.w / 2 + 4) : cx;
      const y = vertical ? cy : cy + side * (d.h / 2 + 4);
      this.thrown.push({ ...base, x, y, timer: DOORCAM.armTime, door: di, dir: vertical ? (side > 0 ? 0 : Math.PI) : (side > 0 ? Math.PI / 2 : -Math.PI / 2) });
      p.throwLeft = DOORCAM.plantTime;
      this.sound('plant', x, y, p.id);
    } else {
      const dist = clamp(p.aimDistance, THROW.minRange, THROW.maxRange);
      const speed = Math.sqrt(2 * THROW.friction * dist); // slides to a stop right at the crosshair
      const timer = kind === 'frag' ? FRAG.fuse : kind === 'flash' ? FLASH.fuse : kind === 'smoke' ? SMOKE.fuse : kind === 'molotov' ? MOLOTOV.maxFlight
        : kind === 'stinger' ? STINGER.fuse : kind === 'gas' ? GAS.fuse : kind === 'sticky' ? STICKY.armTime
        : kind === 'sensor' ? SENSOR.armTime : kind === 'alarm' ? ALARM.armTime : DECOY.armTime;
      this.thrown.push({ ...base, x: p.x, y: p.y, vx: Math.cos(p.aim) * speed, vy: Math.sin(p.aim) * speed, timer });
      p.throwLeft = THROW.busyTime;
      this.sound('throw', p.x, p.y, p.id);
    }
    if (!GEAR[kind].unlimited) p.gearLeft[slot]--;
    p.reloadLeft = 0;
    p.burstLeft = 0;
  }

  /** Index of the closest door that isn't blown off, within reach, or -1. */
  private stepThrown(dt: number): void {
    const rects = this.sightBlockers(); // grenades bounce off walls, crates and closed doors, and fly over low cover and windows
    const solid = (x: number, y: number) => rects.some((r) => pointInRect(x, y, r, 3));
    for (const t of [...this.thrown]) {
      if (!this.thrown.includes(t)) continue; // destroyed earlier this tick
      // Slide, slow down, bounce off walls.
      const speed = Math.hypot(t.vx, t.vy);
      if (speed > 0) {
        const keep = Math.max(0, speed - THROW.friction * dt) / speed;
        t.vx *= keep; t.vy *= keep;
        const nx = t.x + t.vx * dt;
        let bounced = false;
        if (solid(nx, t.y)) { t.vx *= -THROW.bounce; t.vy *= 0.8; bounced = true; } else t.x = nx;
        const ny = t.y + t.vy * dt;
        if (solid(t.x, ny)) { t.vy *= -THROW.bounce; t.vx *= 0.8; bounced = true; } else t.y = ny;
        if (bounced && t.kind === 'molotov' && !t.active) { this.ignite(t); continue; } // the bottle smashes on the wall
        if (bounced && t.kind === 'sticky' && !t.active) { this.stick(t); continue; } // sticks where it hit
        if (bounced && speed > 60) this.sound('bounce', t.x, t.y, t.owner, undefined, Math.min(1, speed / 500));
      }
      const stopped = Math.hypot(t.vx, t.vy) < 1;
      if (t.jam) t.jam = Math.max(0, t.jam - dt);
      if (!t.active) {
        if (jammed(t) && (t.kind === 'breach' || t.kind === 'shaped')) continue; // EMP: the fuse is paused
        t.timer -= dt;
        if (t.kind === 'molotov' && (stopped || t.timer <= 0)) { this.ignite(t); continue; } // smashes where it lands
        if (t.timer > 0) continue;
        if (t.kind === 'frag' || t.kind === 'flash' || t.kind === 'breach' || t.kind === 'shaped' || t.kind === 'stinger') { this.detonate(t); continue; }
        if (!stopped) continue; // smoke, sensor and decoy switch on once they come to rest
        t.vx = t.vy = 0;
        t.active = true;
        t.life = t.kind === 'smoke' ? SMOKE.duration : t.kind === 'gas' ? GAS.duration : t.kind === 'sticky' ? 1e9 : t.kind === 'sensor' ? SENSOR.duration : t.kind === 'doorcam' ? DOORCAM.duration
          : t.kind === 'alarm' ? ALARM.duration : DECOY.duration;
        t.next = 0;
        this.sound(t.kind === 'smoke' || t.kind === 'gas' ? 'smoke' : t.kind === 'sticky' ? 'plant' : 'gadget', t.x, t.y, t.owner);
      }
      t.life -= dt;
      if (t.life <= 0) { this.thrown.splice(this.thrown.indexOf(t), 1); continue; }
      if (t.kind === 'molotov') {
        this.stepFire(t, dt);
      } else if (t.kind === 'gas') {
        this.stepGas(t, dt);
      } else if (jammed(t)) {
        // EMP: sensor, decoy, alarm and camera are dead until it wears off.
      } else if (t.kind === 'smoke') {
        const age = SMOKE.duration - t.life;
        t.radius = SMOKE.radius * Math.min(1, age / SMOKE.growTime, (t.life + 0.3) / SMOKE.fadeTime);
      } else if (t.kind === 'sensor') {
        t.next -= dt;
        if (t.next <= 0) {
          t.next = SENSOR.scanEvery;
          // Only says SOMEONE is in the zone: the whole circle flashes red, it never shows where they are.
          const inside = this.players.filter((o) => o.alive && o.team !== t.team
            && Math.hypot(o.x - t.x, o.y - t.y) <= SENSOR.radius
            && this.clearLine(t.x, t.y, o.x, o.y, false)); // walls block it, smoke doesn't
          // It works both ways: whoever set it off sees the same flash, so they know they've been picked up (and where it is).
          if (inside.length) {
            for (const team of new Set([t.team, ...inside.map((o) => o.team)])) {
              this.pings.push({ team, x: t.x, y: t.y, time: this.time, r: SENSOR.radius });
            }
          }
        }
      } else if (t.kind === 'decoy') {
        this.stepDecoy(t, dt);
      } else if (t.kind === 'alarm') {
        // Trips when an enemy walks close, then marks every enemy nearby for a few seconds. One use.
        if (t.radius > 0) { // radius doubles as "alert seconds left"
          t.radius -= dt;
          if (t.radius <= 0) { this.thrown.splice(this.thrown.indexOf(t), 1); continue; }
        }
        t.next -= dt;
        if (t.next > 0) continue;
        t.next = ALARM.scanEvery;
        const near = (r: number) => this.players.filter((o) => o.alive && o.team !== t.team
          && Math.hypot(o.x - t.x, o.y - t.y) < r && this.clearLine(t.x, t.y, o.x, o.y, false));
        if (t.radius <= 0 && near(ALARM.radius).length) { t.radius = ALARM.alertTime; this.sound('alarm', t.x, t.y, t.owner); }
        if (t.radius > 0) {
          for (const o of near(ALARM.radius * 4)) this.pings.push({ team: t.team, x: o.x, y: o.y, time: this.time, until: this.time + ALARM.scanEvery + 0.1 });
        }
      }
    }
  }

  /** Fake gunfire: short bursts in random directions with pauses in between, like someone fighting. */
  private stepDecoy(t: Thrown, dt: number): void {
    t.next -= dt;
    if (t.next > 0) return;
    if (t.burst <= 0) {
      t.burst = 2 + Math.floor(Math.random() * 4);
      t.dir = Math.random() * TAU;
    }
    t.burst--;
    t.next = t.burst > 0 ? 0.12 + Math.random() * 0.05 : 0.6 + Math.random() * 1.2;
    const a = t.dir + (Math.random() - 0.5) * 0.12;
    const dist = castRay(t.x, t.y, a, 700, this.sightBlockers());
    const m = Math.min(18, dist);
    this.tracers.push({
      x1: t.x + Math.cos(a) * m, y1: t.y + Math.sin(a) * m,
      x2: t.x + Math.cos(a) * dist, y2: t.y + Math.sin(a) * dist,
      hitPlayer: false, time: this.time,
      shooter: -1, shot: ++this.decoyShots, pellet: 0, // decoys aren't players
    });
    this.sound('shot', t.x, t.y, -1, 'rifle');
  }

  /** A molotov smashing: glass, a whoosh, and a pool of fire that stays where it broke. */
  private ignite(t: Thrown): void {
    t.vx = t.vy = 0;
    t.active = true;
    t.life = MOLOTOV.duration;
    t.radius = 0;
    this.sound('fire', t.x, t.y, t.owner);
  }

  /** Burning: the pool grows, then hurts anyone (teammates too) and any wooden cover in it. Walls stop the flames. */
  private stepFire(t: Thrown, dt: number): void {
    const age = MOLOTOV.duration - t.life;
    t.radius = MOLOTOV.radius * Math.min(1, 0.35 + age / MOLOTOV.growTime);
    const owner = this.players.find((o) => o.id === t.owner) ?? null;
    for (const o of this.players) {
      if (!o.alive) continue;
      if (Math.hypot(o.x - t.x, o.y - t.y) > t.radius + PLAYER.radius * 0.4) continue;
      if (!this.clearLine(t.x, t.y, o.x, o.y, false)) continue;
      this.damage(o, MOLOTOV.dps * dt, owner, 'molotov', t);
    }
    for (const b of [...this.map.blocks]) {
      if (b.id === undefined || !(this.woodHp[b.id] > 0)) continue;
      if (distToRect(t.x, t.y, b) > t.radius) continue;
      this.damageWood(b.id, MOLOTOV.woodDps * dt);
    }
  }

  /** A sticky charge hitting a wall or door: it stays right there, stuck to whatever it hit. */
  private stick(t: Thrown): void {
    t.vx = t.vy = 0;
    const di = this.doors.findIndex((d) => !d.broken && distToRect(t.x, t.y, d) < 8);
    if (di >= 0) t.door = di;
  }

  /** Gas: the cloud grows and fades like smoke, and hurts anyone inside it (walls stop it). */
  private stepGas(t: Thrown, dt: number): void {
    const age = GAS.duration - t.life;
    t.radius = GAS.radius * Math.min(1, age / GAS.growTime, (t.life + 0.3) / GAS.fadeTime);
    const owner = this.players.find((o) => o.id === t.owner) ?? null;
    const fill = this.fillFor(t), filled = this.filledCells(t);
    for (const o of this.players) {
      if (!o.alive || !inFill(fill, t.x, t.y, filled, o.x, o.y)) continue; // the gas flows where it can: walls stop it
      this.damage(o, GAS.dps * dt, owner, 'gas', t);
    }
  }

  /** EMP, set off by `team`: across the whole map, every enemy grenade, gadget and charge goes dead for a while,
   *  and enemy flashlights go out. (Free-for-all: everyone else's.) */
  private emp(team: number, by?: number): void {
    const hit = (o: { team: number; owner?: number; id?: number }) => (this.rules.ffa && !this.royale ? (o.owner ?? o.id) !== by : o.team !== team);
    for (const g of this.thrown) {
      if (hit(g) && g.kind !== 'smoke' && g.kind !== 'gas' && g.kind !== 'molotov') g.jam = EMP.jam;
    }
    for (const o of this.players) {
      if (o.alive && hit(o)) { o.jammed = EMP.jam; o.light = false; }
    }
  }

  /** Stinger: rubber pellets in every direction. Stings, slows, shakes your aim and blurs your eyes. Walls stop it. */
  private sting(t: Thrown, owner: Player | null): void {
    for (const o of this.players) {
      if (!o.alive) continue;
      const dist = Math.hypot(o.x - t.x, o.y - t.y);
      if (dist > STINGER.radius || !this.clearLine(t.x, t.y, o.x, o.y, false)) continue;
      const f = 1 - dist / STINGER.radius;
      o.daze = Math.max(o.daze, STINGER.minDaze + (STINGER.daze - STINGER.minDaze) * f);
      o.instability = 1;
      this.damage(o, Math.max(1, STINGER.maxDamage * f), owner, 'stinger', t);
    }
  }

  /** Night: a burning molotov lights up the floor around it (not through walls). */
  private fireLit(x: number, y: number): boolean {
    return this.thrown.some((t) => t.kind === 'molotov' && t.active
      && Math.hypot(x - t.x, y - t.y) < MOLOTOV.lightRadius && this.clearLine(t.x, t.y, x, y, false));
  }

  private detonate(t: Thrown): void {
    this.thrown.splice(this.thrown.indexOf(t), 1);
    if (t.kind === 'stinger') {
      this.blasts.push({ kind: t.kind, x: t.x, y: t.y, time: this.time });
      this.sound(t.kind, t.x, t.y, t.owner);
      this.sting(t, this.players.find((o) => o.id === t.owner) ?? null);
      return;
    }
    if (t.kind === 'sticky' && t.door >= 0) {
      const d = this.doors[t.door];
      if (d && !d.broken) { d.open = true; d.broken = true; d.locked = false; d.angle = d.target = 0; }
    }
    if (t.kind === 'breach' || t.kind === 'shaped') {
      const d = this.doors[t.door];
      if (d) { d.open = true; d.broken = true; d.locked = false; d.angle = d.target = 0; }
      if (t.hole) this.breach(t.hole);
    }
    this.blasts.push({ kind: t.kind as Blast['kind'], x: t.x, y: t.y, time: this.time });
    this.sound(t.kind === 'shaped' ? 'breach' : t.kind === 'sticky' ? 'frag' : t.kind as 'frag' | 'flash' | 'breach', t.x, t.y, t.owner);
    const owner = this.players.find((o) => o.id === t.owner) ?? null;
    if (t.kind !== 'flash') {
      // Wooden cover nearby splinters.
      const spec = t.kind === 'frag' ? FRAG : t.kind === 'sticky' ? STICKY : { ...BREACH, killRadius: 20 };
      for (const b of [...this.map.blocks]) {
        if (b.id === undefined || !(this.woodHp[b.id] > 0)) continue;
        const dist = distToRect(t.x, t.y, b);
        if (dist > spec.radius) continue;
        const f = dist <= spec.killRadius ? 1 : 1 - (dist - spec.killRadius) / (spec.radius - spec.killRadius);
        this.damageWood(b.id, spec.maxDamage * f * WOOD.blastFactor);
      }
    }
    for (const o of this.players) {
      if (!o.alive) continue;
      const dist = Math.hypot(o.x - t.x, o.y - t.y);
      if (t.kind === 'flash') {
        if (dist > FLASH.radius || !this.clearLine(t.x, t.y, o.x, o.y, true)) continue;
        // Facing it: blinded. Looking away (or very close either way): a shorter flash.
        const facing = Math.abs(angleDiff(o.aim, Math.atan2(t.y - o.y, t.x - o.x))) <= this.fov(o) / 2;
        const near = 1 - 0.5 * (dist / FLASH.radius);
        const blind = facing || dist < FLASH.closeRange ? FLASH.maxBlind * near : FLASH.lookingAwayBlind;
        o.blind = Math.max(o.blind, blind);
        continue;
      }
      const spec = t.kind === 'frag' ? FRAG : t.kind === 'sticky' ? STICKY : { ...(t.kind === 'shaped' ? SHAPED : BREACH), killRadius: 20 };
      if (dist > spec.radius || !this.clearLine(t.x, t.y, o.x, o.y, false)) continue;
      const f = dist <= spec.killRadius ? 1 : 1 - (dist - spec.killRadius) / (spec.radius - spec.killRadius);
      if (t.kind === 'breach' || t.kind === 'shaped') o.blind = Math.max(o.blind, (t.kind === 'shaped' ? SHAPED : BREACH).stun * f + 0.3);
      this.damage(o, spec.maxDamage * f, owner, t.kind, t);
    }
  }

  showBanner(text: string, seconds: number): void {
    this.banner = text;
    this.bannerUntil = this.time + seconds;
  }
}

/** Attachments by gun, for the two guns you picked. */
function attachRecord(loadout: Loadout, attach: [Attach, Attach]): Partial<Record<WeaponId, Attach>> {
  return { [loadout[0]]: [...(attach[0] ?? NO_ATTACH)] as Attach, [loadout[1]]: [...(attach[1] ?? NO_ATTACH)] as Attach };
}

function newPlayer(id: number, name: string, team: number, loadout: Loadout, gear: Gear): Player {
  return {
    id, name, team, x: 0, y: 0, vx: 0, vy: 0, aim: 0, aimDistance: 200,
    health: PLAYER.maxHealth, alive: true, steady: false, crouch: false, light: true, cushion: CUSHION.default,
    loadout: [...loadout], nextLoadout: [...loadout], attach: {}, nextAttach: {}, weaponIndex: 0,
    ammo: loadout.map((id) => WEAPONS[id].magazineSize), burstLeft: 0, reloadLeft: 0, reloadTotal: 0, equipLeft: 0, cooldown: 0, shots: 0,
    instability: 0, recoil: 0, hitFlash: 0, fallAngle: 0, diedAt: -9, killedBy: -1, killedWith: '',
    gear: [...gear], nextGear: [...gear], gearLeft: gear.map((g) => GEAR[g].count), throwLeft: 0, blind: 0, daze: 0, jammed: 0,
    nextRoles: [...DEFAULT_ROLE_GADGETS], kills: 0, deaths: 0, wins: 0, level: 0, lives: CHAMBER.lives, money: MONEY.start, spent: 0, owned: [],
    respawnAt: -1, protectedUntil: 0, action: '', actionTarget: -1, actionLeft: 0, actionTotal: 0, knifeAt: -9, meleeLeft: 0, escorting: false, inGlass: false,
  };
}

/** Back to full health and ammo at a spawn point, carrying the guns you last picked. */
export function respawn(p: Player, x: number, y: number, angle: number): void {
  const keep = { nextAttach: p.nextAttach, attach: { ...p.nextAttach }, nextRoles: p.nextRoles, kills: p.kills, deaths: p.deaths, wins: p.wins, level: p.level, lives: p.lives, money: p.money, owned: p.owned };
  Object.assign(p, newPlayer(p.id, p.name, p.team, p.nextLoadout, p.nextGear), keep);
  p.x = x;
  p.y = y;
  p.aim = angle;
}

/** Builds what `viewerId` is allowed to know. Dead players see through a teammate's eyes, or float
 *  as a ghost (see spectate.ts). watchingId is the teammate being watched, GHOST, or -1. */
export function snapshotFor(game: Game, viewerId: number, watchingId = -1): Snapshot {
  const viewer = game.players.find((p) => p.id === viewerId);
  const team = viewer?.team ?? -1;
  // Dead and spectating a teammate: you see exactly what they see, fog and all.
  const watched = viewer && !viewer.alive
    ? game.players.find((p) => p.id === watchingId && p.alive && p.team === team) : undefined;
  const ghost = !!viewer && !viewer.alive && !watched && watchingId === GHOST;
  // Whose vision decides what you're sent. null = everything (e.g. your whole team is down).
  let eyes: Player[] | null = null;
  if (viewer?.alive) eyes = [viewer];
  else if (watched) eyes = [watched];
  else if (viewer && game.rules.ffa && !ghost) eyes = [viewer]; // free-for-all: no teammates, just what your body still sees
  else if (viewer && !(ghost && GHOST_SEES_ALL)) {
    // Dead (just died, waiting to respawn, or a ghost): your living teammates' eyes, so you can't
    // call out enemies they haven't seen. Nobody left alive on your team: you see everything.
    const mates = game.players.filter((p) => p.alive && p.team === team && p.bot !== 'target');
    if (mates.length) eyes = mates;
  }
  const players = game.players.filter((p) =>
    !eyes || p === viewer || p.team === team || eyes.some((e) => e === p || game.canSee(e, p)));
  // Smoke clouds are seen by everyone. Other grenades and gadgets only if they're yours or your
  // team's, you can see them, or they landed close enough to hear.
  const thrown = game.thrown.filter((t) =>
    !eyes || t.team === team || ((t.kind === 'smoke' || t.kind === 'molotov' || t.kind === 'gas') && t.active)
    || eyes.some((e) => Math.hypot(t.x - e.x, t.y - e.y) < THROW.hearRadius || game.canSeePoint(e, t.x, t.y)));
  // Only noises close enough to hear: near you (or near whoever you're watching). Your own are always sent.
  const sounds = game.sounds.filter((e) => game.time - e.time < 0.5 && (!eyes || e.src === viewerId
    || eyes.some((v) => Math.hypot(e.x - v.x, e.y - v.y) < (e.sil ? SILENT_RANGE : e.sup ? SUPPRESSED_RANGE : HEAR_RANGE[e.k] * (e.k === 'step' ? 0.35 + 0.65 * (e.q ?? 1) : 1)))));
  // Gunfire is visible from anywhere, except a suppressed enemy's: only up close (or if you can see the shooter).
  const tracers = !eyes ? game.tracers : game.tracers.filter((t) => !t.quiet || t.shooter === viewerId
    || players.some((p) => p.id === t.shooter) // a teammate, or an enemy you can see
    || eyes.some((v) => Math.hypot(t.x1 - v.x, t.y1 - v.y) < (t.silent ? SILENT_RANGE : SUPPRESSED_RANGE) || Math.hypot(t.x2 - v.x, t.y2 - v.y) < 120)); // or it landed right by you
  // Throwing knives on the floor: your team's, and any you can see.
  const knives = !eyes ? game.knives : game.knives.filter((k) => k.team === team || eyes.some((e) => game.canSeePoint(e, k.x, k.y)));
  // Night: enemies you can't see whose flashlight shines into your view. You see the light, not them.
  const seen = eyes ? rememberSights(game, viewerId, eyes) : null;
  const beams = game.night && eyes ? game.players.filter((q) => !players.includes(q) && eyes.some((e) => game.beamSeenBy(e, q)))
    .map((q) => ({ x: Math.round(q.x), y: Math.round(q.y), aim: Math.round(q.aim * 1000) / 1000 })) : [];
  return {
    t: 'state',
    beams,
    you: viewerId,
    watching: watched ? watched.id : ghost ? GHOST : -1,
    time: game.time,
    round: game.round,
    scores: game.scores,
    banner: game.banner,
    bannerUntil: game.bannerUntil,
    // Doors, blown holes and explosions only as you've seen them: nothing gives away a quiet breach behind a wall.
    doors: (seen ? seen.doors : game.doors.map((d) => d.angle)).map((a) => Math.round(a * 1000) / 1000),
    broken: seen ? [...seen.broken] : game.doors.map((d) => d.broken),
    // Doors a shotgun blew off: [door, way it fell, floor room, when] so browsers draw it lying in the room.
    flung: game.doors.flatMap((d, i) => (d.flung && (seen ? seen.broken[i] : d.broken) ? [i, d.flung.a, d.flung.room, d.flung.at] : [])),
    breaches: seen ? [...seen.holes] : game.breaches,
    wood: game.woodHp.flatMap((hp, id) => (hp > 0 && hp < game.woodMax[id] ? [id, Math.ceil(hp)] : [])),
    smashed: game.smashed,
    locked: game.doors.map((d) => d.locked),
    mode: game.mode,
    objective: objectiveFor(game, viewer, eyes),
    kills: game.kills,
    // You get your own record whole (your screen predicts you from it); everyone else's is trimmed.
    players: players.map((p) => (p.id === viewerId ? p : slimPlayer(p))),
    tracers,
    thrown,
    knives,
    blasts: seen ? game.blasts.filter((b) => seen.blasts.has(b)) : game.blasts,
    sounds,
    pings: game.pings.filter((p) => p.team === team),
    roster: game.players.filter((p) => !p.bot || p.filler).map((p) => ({
      id: p.id, name: p.name, team: p.team, alive: p.alive, kills: p.kills, deaths: p.deaths, wins: p.wins, level: p.level, lives: p.lives,
      // Money is only shown for yourself and teammates.
      money: game.rules.economy && p.team === team ? p.money : -1,
    })),
  };
}

/** Brings `viewerId`'s memory of doors, holes and explosions up to date with what `eyes` can see right now,
 *  and returns it. Anything out of sight stays the way they last saw it (or how the round started). */
function rememberSights(game: Game, viewerId: number, eyes: Player[]): SightMemory {
  let m = game.sightMemory.get(viewerId);
  if (!m || m.epoch !== game.layoutEpoch || m.doors.length !== game.doors.length) {
    m = { epoch: game.layoutEpoch, doors: game.doors.map(startAngle), broken: game.doors.map(() => false), holes: [], blasts: new Set() };
    game.sightMemory.set(viewerId, m);
  }
  const blockers = game.sightBlockers();
  const smokes = game.smokes();
  const seesAny = (pts: { x: number; y: number }[], bl: Rect[]) =>
    eyes.some((e) => pts.some((q) => game.canSeePoint(e, q.x, q.y, bl, smokes)));
  game.doors.forEach((d, i) => {
    if (m!.doors[i] === d.angle && m!.broken[i] === d.broken) return; // nothing new to see
    // Look at the door as it is now (it can't hide itself), and at where you remember it.
    const now = d.broken ? null : doorShape(d);
    const without = now ? blockers.filter((b) => b !== now && !(b.slab && now.slab && b.slab.x1 === now.slab.x1 && b.slab.y1 === now.slab.y1 && b.slab.x2 === now.slab.x2 && b.slab.y2 === now.slab.y2)) : blockers;
    const was = m!.broken[i] ? null : doorShape(d, m!.doors[i]);
    const pts = [...doorPoints(now ?? d), ...doorPoints(was ?? d)];
    if (seesAny(pts, without)) { m!.doors[i] = d.angle; m!.broken[i] = d.broken; }
  });
  // Holes: once you've seen one it stays on your map. Only holes still there this round count.
  m.holes = m.holes.filter((h) => game.breaches.includes(h));
  for (const h of game.breaches) {
    if (m.holes.includes(h)) continue;
    const cx = h.x + h.w / 2, cy = h.y + h.h / 2;
    if (seesAny([{ x: cx, y: cy }, { x: h.x + 2, y: h.y + 2 }, { x: h.x + h.w - 2, y: h.y + h.h - 2 }], blockers)) m.holes.push(h);
  }
  // Explosions: seen if you can see the spot it went off (or right around it). Once seen, you see it play out.
  for (const b of m.blasts) if (!game.blasts.includes(b)) m.blasts.delete(b);
  for (const b of game.blasts) {
    if (m.blasts.has(b)) continue;
    const R = BLAST_LOOK;
    if (seesAny([{ x: b.x, y: b.y }, { x: b.x + R, y: b.y }, { x: b.x - R, y: b.y }, { x: b.x, y: b.y + R }, { x: b.x, y: b.y - R }], blockers)) m.blasts.add(b);
  }
  return m;
}
/** How far around an explosion's centre we look for a clear view of it (a charge sits right on a wall). */
const BLAST_LOOK = 14;

/** A few spots along a door (or the middle of its gap when shut) to check whether you can see it. */
function doorPoints(r: Rect): { x: number; y: number }[] {
  const s = r.slab;
  if (!s) return [{ x: r.x + r.w / 2, y: r.y + r.h / 2 }, { x: r.x + r.w * 0.2, y: r.y + r.h * 0.2 }, { x: r.x + r.w * 0.8, y: r.y + r.h * 0.8 }];
  return [0.3, 0.6, 0.95].map((t) => ({ x: s.x1 + (s.x2 - s.x1) * t, y: s.y1 + (s.y2 - s.y1) * t }));
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** Another player as sent to your browser: numbers rounded, and without what only matters on the
 *  server (what they picked for their next spawn, money spent, guns kept), so each update is smaller. */
function slimPlayer(p: Player): Player {
  const { nextLoadout: _l, nextAttach: _a, nextGear: _g, nextRoles: _r, owned: _o, spent: _s, cushion: _c, ...rest } = p;
  return {
    ...rest, x: r2(p.x), y: r2(p.y), vx: r2(p.vx), vy: r2(p.vy), aim: r3(p.aim), aimDistance: Math.round(p.aimDistance),
    instability: r3(p.instability), recoil: r3(p.recoil), reloadLeft: r3(p.reloadLeft), equipLeft: r3(p.equipLeft),
    cooldown: r3(p.cooldown), hitFlash: r3(p.hitFlash), throwLeft: r3(p.throwLeft), blind: r3(p.blind), daze: r3(p.daze), jammed: r3(p.jammed),
    actionLeft: r3(p.actionLeft), meleeLeft: r3(p.meleeLeft),
  } as Player;
}

/** The objective as `viewer` may know it: an escorted hostage is only shown to defenders who can see them. */
function objectiveFor(game: Game, viewer: Player | undefined, eyes: Player[] | null): Objective {
  const o = game.objective;
  const h = o.hostage;
  if (!h || !viewer || !eyes || viewer.team === o.attackers || h.escort < 0) return o;
  const seen = eyes.some((e) => game.canSeePoint(e, h.x, h.y));
  return seen ? o : { ...o, hostage: { ...h, x: 0, y: 0, seen: false } };
}

/** The rectangles that come within `r` of (x, y). Rays from (x, y) no longer than r can only hit these. */
function nearRects(rects: Rect[], x: number, y: number, r: number): Rect[] {
  const r2 = r * r;
  return rects.filter((b) => {
    const dx = x - clamp(x, b.x, b.x + b.w), dy = y - clamp(y, b.y, b.y + b.h);
    return dx * dx + dy * dy <= r2;
  });
}

/** An EMP has knocked this grenade or gadget out for now. */
const jammed = (t: Thrown) => (t.jam ?? 0) > 0;
const overlapsRect = (p: Rect, q: Rect) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + by * 2, h: r.h + by * 2 });

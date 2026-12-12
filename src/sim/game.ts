import { angleDiff, castRay, clamp, deg, pushCircleOutOfRect, rayCircle, TAU } from './geometry';
import { blocksSight, TEST_MAP, type MapDef } from './map';
import { PLAYER, ROUND_RESTART_DELAY, TEAM_NAMES } from './tuning';
import { emptyInput, type InputState, type Rect } from './types';
import { damageAt, DEFAULT_LOADOUT, WEAPONS, type Loadout, type Weapon } from './weapons';
import type { Snapshot } from './protocol';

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
  loadout: Loadout; // [main gun, pistol]
  nextLoadout: Loadout; // what you picked; you get it the next time you spawn
  weaponIndex: number; // 0 = main gun, 1 = pistol
  ammo: number[];
  burstLeft: number; // rounds still to come in the current burst
  reloadLeft: number; // seconds until the reload (or, for shell-by-shell guns, the next shell) finishes
  reloadTotal: number; // how long that step takes, for progress bars
  equipLeft: number;
  cooldown: number;
  instability: number; // 0 = settled, 1 = wildly inaccurate
  recoil: number; // extra sideways angle from recoil
  hitFlash: number;
}

export interface Door extends Rect { open: boolean; startsOpen: boolean }

export interface Tracer { x1: number; y1: number; x2: number; y2: number; hitPlayer: boolean; time: number }

/** The whole match. step() advances it by one tick using each player's input.
 *  It has no idea about screens, keyboards or the network, so a server can run the exact same code. */
export class Game {
  map: MapDef;
  readonly players: Player[] = [];
  doors: Door[];
  /** If set, called at the start of every round to get a fresh map (the server uses this for random houses). */
  nextMap: ((round: number) => MapDef) | null = null;
  readonly tracers: Tracer[] = [];
  scores = [0, 0];
  round = 0;
  time = 0;
  banner = '';
  bannerUntil = 0;
  private restartAt = -1;
  private roundActive = true;

  private nextId = 1;

  constructor(map: MapDef = TEST_MAP) {
    this.map = map;
    this.doors = map.doors.map((d) => ({ ...d, open: d.startsOpen }));
  }

  /** Swaps in a different map. Doors go back to how the new map starts. */
  setMap(map: MapDef): void {
    this.map = map;
    this.doors = map.doors.map((d) => ({ ...d, open: d.startsOpen }));
  }

  /** Adds a player to the given team, or to the team with fewer people. Returns null if that team is full. */
  addPlayer(name: string, maxPerTeam = 2, wantedTeam?: number, loadout: Loadout = DEFAULT_LOADOUT): Player | null {
    const counts = [0, 1].map((t) => this.players.filter((p) => p.team === t).length);
    const team = wantedTeam ?? (counts[0] <= counts[1] ? 0 : 1);
    if (counts[team] >= maxPerTeam) return null;
    const p = newPlayer(this.nextId++, name, team, loadout);
    this.players.push(p);
    if (counts[team] === 0 && counts[1 - team] > 0) {
      this.startRound(); // the first opponent just arrived: start a fresh round
    } else {
      this.placeAtSpawn(p, counts[team]);
      p.alive = this.roundActive; // joining between rounds: you spawn next round
    }
    return p;
  }

  removePlayer(id: number): void {
    const i = this.players.findIndex((p) => p.id === id);
    if (i < 0) return;
    this.players.splice(i, 1);
    this.checkRoundOver();
  }

  private teamsPresent(): number {
    return new Set(this.players.map((p) => p.team)).size;
  }

  private placeAtSpawn(p: Player, nthOnTeam: number): void {
    const s = this.map.spawns[p.team % this.map.spawns.length];
    const offset = nthOnTeam === 0 ? 0 : nthOnTeam % 2 ? 50 : -50;
    respawn(p, s.x, s.y + offset, s.angle);
  }

  weapon(p: Player): Weapon {
    return WEAPONS[p.loadout[p.weaponIndex]];
  }

  /** Picks the guns a player gets from their next spawn on. */
  setLoadout(id: number, loadout: Loadout): void {
    const p = this.players.find((o) => o.id === id);
    if (p) p.nextLoadout = [...loadout];
  }

  resetMatch(): void {
    this.scores = [0, 0];
    this.round = 0;
    this.startRound();
  }

  startRound(): void {
    this.round++;
    if (this.nextMap) this.setMap(this.nextMap(this.round));
    const teamCount = new Map<number, number>();
    for (const p of this.players) {
      const n = teamCount.get(p.team) ?? 0;
      teamCount.set(p.team, n + 1);
      this.placeAtSpawn(p, n); // teammates spawn a little apart
    }
    for (const d of this.doors) d.open = d.startsOpen;
    this.roundActive = true;
    this.restartAt = -1;
    this.showBanner(`Round ${this.round}`, 1.5);
  }

  /** Advances the match by dt seconds. inputs maps player id -> that player's input this tick. */
  step(inputs: Map<number, InputState>, dt: number): void {
    this.time += dt;
    for (const p of this.players) this.simulatePlayer(p, inputs.get(p.id) ?? emptyInput(p.aim), dt);
    this.separatePlayers();
    while (this.tracers.length && this.time - this.tracers[0].time > 1) this.tracers.shift();
    if (this.restartAt >= 0 && this.time >= this.restartAt) this.startRound();
  }

  // --- Things that block -------------------------------------------------------

  /** Walls, crates and closed doors: block vision and bullets. */
  sightBlockers(): Rect[] {
    const out: Rect[] = this.map.blocks.filter((b) => blocksSight(b.kind));
    for (const d of this.doors) if (!d.open) out.push(d);
    return out;
  }

  /** Everything above plus low cover: blocks movement. */
  moveBlockers(): Rect[] {
    const out: Rect[] = [...this.map.blocks];
    for (const d of this.doors) if (!d.open) out.push(d);
    return out;
  }

  // --- Vision ------------------------------------------------------------------

  fov(p: Player): number {
    return deg(p.steady ? PLAYER.steadyFovDeg : PLAYER.fovDeg);
  }

  visionRange(p: Player): number {
    return p.steady ? PLAYER.steadyVisionRange : PLAYER.visionRange;
  }

  canSeePoint(p: Player, x: number, y: number, blockers = this.sightBlockers()): boolean {
    const dx = x - p.x, dy = y - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist > PLAYER.peripheralRadius) {
      if (dist > this.visionRange(p)) return false;
      if (Math.abs(angleDiff(p.aim, Math.atan2(dy, dx))) > this.fov(p) / 2) return false;
    }
    return castRay(p.x, p.y, Math.atan2(dy, dx), dist, blockers) >= dist - 0.01;
  }

  /** True if any part of the other player is inside p's vision cone with no wall in between. */
  canSee(p: Player, other: Player): boolean {
    const blockers = this.sightBlockers();
    const len = Math.hypot(other.x - p.x, other.y - p.y) || 1;
    const sx = (-(other.y - p.y) / len) * PLAYER.radius * 0.8;
    const sy = ((other.x - p.x) / len) * PLAYER.radius * 0.8;
    return this.canSeePoint(p, other.x, other.y, blockers)
      || this.canSeePoint(p, other.x + sx, other.y + sy, blockers)
      || this.canSeePoint(p, other.x - sx, other.y - sy, blockers);
  }

  /** The outline of everything p can see: a full circle of rays, long inside the cone,
   *  short (peripheral) outside it, each stopped by walls. */
  visionPolygon(p: Player): { x: number; y: number }[] {
    const blockers = this.sightBlockers();
    const fov = this.fov(p), half = fov / 2, reach = this.visionRange(p);
    const pts: { x: number; y: number }[] = [];
    const add = (a: number, max: number) => {
      const d = castRay(p.x, p.y, a, max, blockers);
      pts.push({ x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d });
    };
    const coneSteps = Math.ceil(fov / deg(0.75));
    for (let i = 0; i <= coneSteps; i++) add(p.aim - half + (fov * i) / coneSteps, reach);
    const back = TAU - fov - 0.001;
    const backSteps = Math.ceil(back / deg(6));
    for (let i = 0; i <= backSteps; i++) add(p.aim + half + 0.0005 + (back * i) / backSteps, PLAYER.peripheralRadius);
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
  }

  // --- Simulation --------------------------------------------------------------

  private simulatePlayer(p: Player, inp: InputState, dt: number): void {
    p.hitFlash = Math.max(0, p.hitFlash - dt);
    if (!p.alive) {
      p.vx = p.vy = 0;
      return;
    }
    // Right click is steady aim, except on the double barrel where it fires both barrels.
    p.steady = inp.steady && !this.weapon(p).bothBarrels;
    p.aimDistance = inp.aimDistance;

    // Turn toward the aim, no faster than the max turn speed.
    const maxStep = PLAYER.maxTurnSpeedDeg > 0 ? deg(PLAYER.maxTurnSpeedDeg) * dt : Infinity;
    const turn = clamp(angleDiff(p.aim, inp.aimAngle), -maxStep, maxStep);
    p.aim = (p.aim + turn) % TAU;

    // Move with a little acceleration, then push out of anything solid.
    let mx = inp.moveX, my = inp.moveY;
    const ml = Math.hypot(mx, my);
    if (ml > 1) { mx /= ml; my /= ml; }
    const heavy = this.weapon(p).moveSpeedMultiplier ?? 1; // e.g. the LMG slows you down
    const speed = PLAYER.moveSpeed * heavy * (p.steady ? PLAYER.steadyMoveMultiplier : 1);
    const tx = mx * speed - p.vx, ty = my * speed - p.vy;
    const tl = Math.hypot(tx, ty), maxDv = PLAYER.acceleration * dt;
    if (tl <= maxDv) { p.vx += tx; p.vy += ty; } else { p.vx += (tx / tl) * maxDv; p.vy += (ty / tl) * maxDv; }
    const ox = p.x, oy = p.y;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const blockers = this.moveBlockers();
    for (let k = 0; k < 2; k++) for (const r of blockers) pushCircleOutOfRect(p, PLAYER.radius, r);
    // Sliding along a wall shouldn't keep building up speed into it.
    if (dt > 0) { p.vx = (p.x - ox) / dt; p.vy = (p.y - oy) / dt; }

    if (inp.interactPressed) this.interact(p);
    this.updateWeapon(p, inp, dt, Math.abs(turn));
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
    p.instability = Math.max(p.instability - dt / w.settleTime, moveFloor);
    p.instability = Math.min(p.instability + turned * w.turnInstability, 1);

    if (inp.swapPressed && p.loadout.length > 1) {
      p.weaponIndex = (p.weaponIndex + 1) % p.loadout.length;
      p.reloadLeft = 0;
      p.cooldown = 0;
      p.burstLeft = 0;
      p.equipLeft = this.weapon(p).equipTime;
      p.instability = Math.min(p.instability + 0.3, 1);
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
            if (mag() < w.magazineSize) p.reloadLeft = p.reloadTotal = w.reloadTime; // next shell
            else p.reloadLeft = 0;
          } else {
            p.ammo[p.weaponIndex] = w.magazineSize;
          }
        }
        return;
      }
      p.reloadLeft = 0;
    }
    if (inp.reloadPressed && mag() < w.magazineSize) { this.startReload(p, w); return; }

    const inBurst = p.burstLeft > 0;
    const wantsFire = inBurst || volley || (w.automatic ? inp.fireHeld : inp.firePressed);
    if (!wantsFire || p.cooldown > 0) return;
    if (mag() <= 0) { // dry trigger pull reloads
      p.burstLeft = 0;
      if (!inBurst) this.startReload(p, w);
      return;
    }

    // Burst guns: one trigger pull queues several rounds, fired burstInterval apart.
    if (!inBurst && (w.burstCount ?? 1) > 1) p.burstLeft = w.burstCount!;
    const shells = volley ? mag() : 1;
    p.ammo[p.weaponIndex] -= shells;
    if (p.burstLeft > 0) p.burstLeft--;
    p.cooldown = p.burstLeft > 0 ? (w.burstInterval ?? 0.07) : w.fireInterval;
    // Random angle inside the cone, more likely near the middle.
    const angle = p.aim + p.recoil + (Math.random() - Math.random()) * this.spread(p) * 0.5;
    const pellets = (w.pellets ?? 1) * shells;
    for (let i = 0; i < pellets; i++) {
      const fan = pellets > 1 ? (Math.random() - 0.5) * deg(w.pelletSpreadDeg ?? 0) : 0;
      this.fireHitscan(p, angle + fan, w);
    }
    p.instability = Math.min(p.instability + w.shotInstability * shells, 1);
    const kick = deg(w.recoilKickDeg) * shells;
    p.recoil = clamp(p.recoil + kick * (Math.random() < 0.5 ? 1 : -1), -kick * 3, kick * 3);
  }

  /** The bullet arrives instantly along a ray: stops at the first wall or player. */
  private fireHitscan(shooter: Player, angle: number, w: Weapon): void {
    const dx = Math.cos(angle), dy = Math.sin(angle);
    let dist = castRay(shooter.x, shooter.y, angle, w.maxRange, this.sightBlockers());
    let victim: Player | null = null;
    for (const o of this.players) {
      if (o === shooter || !o.alive) continue;
      const t = rayCircle(shooter.x, shooter.y, dx, dy, o.x, o.y, PLAYER.radius);
      if (t < dist) { dist = t; victim = o; }
    }
    const muzzle = Math.min(PLAYER.radius + (w.barrelLength ?? 16), dist);
    this.tracers.push({
      x1: shooter.x + dx * muzzle, y1: shooter.y + dy * muzzle,
      x2: shooter.x + dx * dist, y2: shooter.y + dy * dist,
      hitPlayer: victim !== null, time: this.time,
    });
    if (victim) this.damage(victim, damageAt(w, dist));
  }

  private damage(p: Player, amount: number): void {
    if (!p.alive) return; // e.g. several shotgun pellets hitting someone already down
    p.health -= amount;
    p.hitFlash = 0.12;
    if (p.health > 0) return;
    p.health = 0;
    p.alive = false;
    this.checkRoundOver();
  }

  private checkRoundOver(): void {
    if (!this.roundActive || this.teamsPresent() < 2) return;
    const teamsAlive = new Set(this.players.filter((p) => p.alive).map((p) => p.team));
    if (teamsAlive.size > 1) return;
    this.roundActive = false;
    if (teamsAlive.size === 1) {
      const winner = [...teamsAlive][0];
      this.scores[winner]++;
      this.showBanner(`${TEAM_NAMES[winner]} team wins the round`, ROUND_RESTART_DELAY);
    } else {
      this.showBanner('Draw', ROUND_RESTART_DELAY);
    }
    this.restartAt = this.time + ROUND_RESTART_DELAY;
  }

  private interact(p: Player): void {
    let best: Door | null = null;
    let bestDist = PLAYER.doorReach;
    for (const d of this.doors) {
      const dist = Math.hypot(d.x + d.w / 2 - p.x, d.y + d.h / 2 - p.y);
      if (dist < bestDist) { best = d; bestDist = dist; }
    }
    if (!best) return;
    // Don't close a door on someone standing in it.
    if (best.open && this.players.some((o) => o.alive && pushCircleOutOfRect({ x: o.x, y: o.y }, PLAYER.radius, best))) return;
    best.open = !best.open;
  }

  private showBanner(text: string, seconds: number): void {
    this.banner = text;
    this.bannerUntil = this.time + seconds;
  }
}

function newPlayer(id: number, name: string, team: number, loadout: Loadout): Player {
  return {
    id, name, team, x: 0, y: 0, vx: 0, vy: 0, aim: 0, aimDistance: 200,
    health: PLAYER.maxHealth, alive: true, steady: false,
    loadout: [...loadout], nextLoadout: [...loadout], weaponIndex: 0,
    ammo: loadout.map((id) => WEAPONS[id].magazineSize), burstLeft: 0, reloadLeft: 0, reloadTotal: 0, equipLeft: 0, cooldown: 0,
    instability: 0, recoil: 0, hitFlash: 0,
  };
}

/** Back to full health and ammo at a spawn point, carrying the guns you last picked. */
function respawn(p: Player, x: number, y: number, angle: number): void {
  Object.assign(p, newPlayer(p.id, p.name, p.team, p.nextLoadout));
  p.x = x;
  p.y = y;
  p.aim = angle;
}

/** Builds what `viewerId` is allowed to know. Dead players spectate and see everyone. */
export function snapshotFor(game: Game, viewerId: number): Snapshot {
  const viewer = game.players.find((p) => p.id === viewerId);
  const players = game.players.filter((p) =>
    !viewer || !viewer.alive || p === viewer || p.team === viewer.team || game.canSee(viewer, p));
  return {
    t: 'state',
    you: viewerId,
    time: game.time,
    round: game.round,
    scores: game.scores,
    banner: game.banner,
    bannerUntil: game.bannerUntil,
    doors: game.doors.map((d) => d.open),
    players,
    tracers: game.tracers,
    roster: game.players.map((p) => ({ id: p.id, name: p.name, team: p.team, alive: p.alive })),
  };
}

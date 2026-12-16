import { BotSquad, openSlabs, type Difficulty } from './bots';
import type { BotDriver, Game, Player } from './game';
import { FFA_TEAM_BASE } from './modes';
import type { InputState } from './types';
import { PRIMARIES, SECONDARIES, type Loadout, type WeaponId } from './weapons';

/**
 * Bots in an ordinary match (custom games: the host's Bots setting). They are the training range's
 * hunters, set to go after the nearest enemy, and they fight for a team like a player would: each one
 * joins the smaller team, uses an allowed gun, and shows up on the scoreboard. They don't do objectives
 * (plant, defuse, carry the hostage); they hunt.
 */

const CALLSIGNS = ['Ace', 'Bishop', 'Cobra', 'Dozer', 'Echo', 'Fox', 'Ghost', 'Hawk'];

export class TeamBots implements BotDriver {
  readonly squad: BotSquad;
  private mapVersion: number;
  private round: number;

  constructor(private readonly game: Game, count: number, level: Difficulty, banned: readonly WeaponId[] = []) {
    this.squad = new BotSquad(game, game.map);
    this.squad.difficulty = level;
    this.mapVersion = game.mapVersion;
    this.round = game.round;
    const ffa = !!game.rules.ffa;
    // Bots skip the odd ones they can't use well (LMG, shield, crossbow, throwing knives) unless that's all there is.
    const odd: WeaponId[] = ['lmg', 'shield', 'crossbow', 'knives'];
    const usable = (list: WeaponId[]) => (list.some((id) => !odd.includes(id)) ? list.filter((id) => !odd.includes(id)) : list);
    const mains = usable(PRIMARIES.map((w) => w.id).filter((id) => !banned.includes(id)));
    const sides = usable(SECONDARIES.map((w) => w.id).filter((id) => !banned.includes(id)));
    for (let i = 0; i < count; i++) {
      const counts = [0, 1].map((t) => game.players.filter((p) => p.team === t).length);
      const team = ffa ? 0 : counts[0] <= counts[1] ? 0 : 1;
      const side = sides[Math.floor(Math.random() * sides.length)] ?? 'pistol';
      const loadout: Loadout = [mains.length ? mains[Math.floor(Math.random() * mains.length)] : side, side];
      const p = this.squad.spawn('hunter', 'match', { x: game.map.width / 2, y: game.map.height / 2, angle: 0 }, loadout, true, team);
      p.name = `Bot ${CALLSIGNS[i % CALLSIGNS.length]}`;
      p.filler = true;
      if (ffa) p.team = FFA_TEAM_BASE + p.id; // free-for-all: everyone is an enemy
    }
    game.botDriver = this;
  }

  private bots(): Player[] {
    return this.game.players.filter((p) => this.squad.brains.has(p.id));
  }

  inputs(game: Game, dt: number): Map<number, InputState> {
    // A new map every round: new paths. A new round: every bot starts fresh from its spawn.
    if (game.mapVersion !== this.mapVersion) { this.squad.setMap(game.map); this.mapVersion = game.mapVersion; }
    if (game.round !== this.round) {
      this.round = game.round;
      for (const b of this.bots()) this.squad.forget(b.id, b);
    }
    const out = new Map<number, InputState>();
    for (const p of game.players) {
      const brain = this.squad.brains.get(p.id);
      if (!brain || !p.alive) continue;
      this.unjam(game, p, brain);
      const enemies = game.players.filter((o) => o.alive && o.team !== p.team && o.bot !== 'target' && game.time >= o.protectedUntil);
      out.set(p.id, this.squad.enemyInput(game, p, brain, enemies, dt));
    }
    return out;
  }

  /** Where each bot was at its last check, to spot one that hasn't got anywhere for a while. */
  private readonly checks = new Map<number, { x: number; y: number; at: number }>();

  /** Two bots pushing at each other through a half-open door (or stuck on a corner) can stand there forever.
   *  Every few seconds: a bot that hasn't moved and isn't fighting takes a short detour somewhere else. */
  private unjam(game: Game, p: Player, b: { goal: { x: number; y: number } | null; path: { x: number; y: number }[]; lastSeenAt: number; nextWander: number }): void {
    const c = this.checks.get(p.id);
    if (!c || game.time - c.at > 6 || p.diedAt > c.at) { this.checks.set(p.id, { x: p.x, y: p.y, at: game.time }); return; }
    if (game.time - c.at < 3) return;
    const moved = Math.hypot(p.x - c.x, p.y - c.y);
    this.checks.set(p.id, { x: p.x, y: p.y, at: game.time });
    if (moved > 40 || game.time - b.lastSeenAt < 3) return;
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2, r = 120 + Math.random() * 200;
      const spot = { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r };
      if (!this.squad.nav.open(spot)) continue;
      const path = this.squad.nav.path(p, spot, openSlabs(game, p));
      if (!path.length) continue;
      b.goal = spot; b.path = path; b.nextWander = game.time + 3 + Math.random() * 2;
      return;
    }
  }

  shot(game: Game, shooter: Player): void {
    // Hunters walk over to gunshots they hear, but not their own team's.
    for (const [id, b] of this.squad.brains) {
      const bot = game.players.find((o) => o.id === id);
      if (!bot?.alive || bot.team === shooter.team || bot === shooter) continue;
      if (Math.hypot(bot.x - shooter.x, bot.y - shooter.y) > 900 || game.time - b.lastSeenAt < 1) continue;
      b.goal = { x: shooter.x, y: shooter.y };
      b.path = this.squad.nav.path(bot, b.goal);
    }
  }

  hurt(game: Game, victim: Player, from: Player | null): void {
    if (from && from.team === victim.team) return; // a teammate's stray shot: don't turn on them
    this.squad.hurt(game, victim, from);
  }
}

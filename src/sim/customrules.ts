import type { Difficulty } from './bots';
import type { ModeInfo } from './modes';
import { PRIMARIES, SECONDARIES, WEAPONS, type Loadout, type WeaponId } from './weapons';

/**
 * Custom games: house rules the host sets in the lobby on top of the game mode.
 * The defaults change nothing, so a lobby nobody touched plays exactly like the mode says.
 *
 *   roundTime     seconds per round (-1 = the mode's own clock, 0 = no clock)
 *   winScore      round wins to take the match (-1 = the mode's own, 0 = play forever)
 *   friendlyFire  how much your shots, grenades and fire hurt teammates
 *   gear          grenades and gadgets allowed
 *   banned        guns nobody may use; anyone who picked one gets an allowed gun instead
 *   bots          computer players added to the match (on the smaller team each time)
 *   botLevel      how good those bots are
 */
export type FriendlyFire = 'off' | 'half' | 'on';

export interface CustomRules {
  roundTime: number;
  winScore: number;
  friendlyFire: FriendlyFire;
  gear: boolean;
  banned: WeaponId[];
  bots: number;
  botLevel: Difficulty;
}

export const DEFAULT_RULES: CustomRules = Object.freeze({
  roundTime: -1, winScore: -1, friendlyFire: 'on', gear: true, banned: [] as WeaponId[], bots: 0, botLevel: 'normal',
}) as CustomRules;

/** The choices the lobby offers. */
export const ROUND_TIMES = [-1, 60, 90, 120, 180, 300, 0];
export const WIN_SCORES = [-1, 2, 3, 4, 6, 8, 0];
export const BOT_COUNTS = [0, 1, 2, 3, 4, 6, 8];
export const MAX_BOTS = 8;
export const BOT_LEVEL_LIST: Difficulty[] = ['easy', 'normal', 'hard'];
export const FRIENDLY_FIRE: { id: FriendlyFire; name: string; blurb: string; factor: number }[] = [
  { id: 'off', name: 'Off', blurb: 'Bullets pass through teammates and your grenades and fire don\'t hurt them.', factor: 0 },
  { id: 'half', name: 'Half', blurb: 'Teammates take half damage from you.', factor: 0.5 },
  { id: 'on', name: 'On', blurb: 'Full damage to teammates, like real life. Watch your shots.', factor: 1 },
];

/** Gun lists the host can pick in one click. */
export const GUN_PRESETS: { id: string; name: string; allowed: WeaponId[] | null }[] = [
  { id: 'all', name: 'All guns', allowed: null },
  { id: 'shotguns', name: 'Shotguns', allowed: ['shotgun', 'slug', 'doublebarrel', 'spas12', 'pistol', 'revolver', 'machinepistol', 'knives'] },
  { id: 'rifles', name: 'Rifles', allowed: ['carbine', 'rifle', 'marksman', 'dmr', 'lmg', 'crossbow', 'pistol', 'revolver', 'machinepistol', 'knives'] },
  { id: 'smgs', name: 'SMGs', allowed: ['smg', 'pdw', 'pistol', 'revolver', 'machinepistol', 'knives'] },
  { id: 'pistols', name: 'Pistols only', allowed: ['pistol', 'revolver', 'machinepistol', 'knives'] },
];

const ALL_GUNS = Object.keys(WEAPONS) as WeaponId[];

/** The banned list for a preset. */
export function presetBanned(id: string): WeaponId[] {
  const allowed = GUN_PRESETS.find((p) => p.id === id)?.allowed;
  return allowed ? ALL_GUNS.filter((g) => !allowed.includes(g)) : [];
}

/** Which preset a banned list matches, or '' for a hand-picked list. */
export function presetOf(banned: WeaponId[]): string {
  const key = [...banned].sort().join();
  return GUN_PRESETS.find((p) => presetBanned(p.id).sort().join() === key)?.id ?? '';
}

const pick = <T>(list: readonly T[], v: unknown, fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

/** Turns anything (e.g. a message from a browser) into valid rules. At least one pistol always stays allowed. */
export function cleanRules(raw: unknown): CustomRules {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof CustomRules, unknown>>;
  let banned = Array.isArray(r.banned) ? [...new Set(r.banned.filter((g): g is WeaponId => typeof g === 'string' && g in WEAPONS))] : [];
  if (SECONDARIES.every((w) => banned.includes(w.id))) banned = banned.filter((g) => g !== 'pistol');
  return {
    roundTime: pick(ROUND_TIMES, r.roundTime, DEFAULT_RULES.roundTime),
    winScore: pick(WIN_SCORES, r.winScore, DEFAULT_RULES.winScore),
    friendlyFire: pick(FRIENDLY_FIRE.map((f) => f.id), r.friendlyFire, DEFAULT_RULES.friendlyFire),
    gear: r.gear !== false,
    banned: ALL_GUNS.filter((g) => banned.includes(g)), // always in the same order
    bots: pick(BOT_COUNTS, r.bots, 0),
    botLevel: pick(BOT_LEVEL_LIST, r.botLevel, DEFAULT_RULES.botLevel),
  };
}

export function isDefaultRules(r: CustomRules): boolean {
  return r.roundTime === -1 && r.winScore === -1 && r.friendlyFire === 'on' && r.gear && !r.banned.length && !r.bots;
}

/** The mode with the host's rules laid on top. */
export function applyRules(mode: ModeInfo, r: CustomRules): ModeInfo {
  if (isDefaultRules(r)) return mode;
  return {
    ...mode,
    roundTime: mode.rounds && r.roundTime >= 0 ? r.roundTime : mode.roundTime,
    winScore: mode.rounds && r.winScore >= 0 ? r.winScore : mode.winScore,
    gear: mode.gear && r.gear,
  };
}

/** How much damage a teammate takes from you (1 = full). */
export function friendlyFactor(r: CustomRules): number {
  return FRIENDLY_FIRE.find((f) => f.id === r.friendlyFire)?.factor ?? 1;
}

/** Swaps any banned gun in a loadout for an allowed one. With no main gun allowed (Pistols only),
 *  the main slot gets a second pistol (a different one if there is one). */
export function allowedLoadout(loadout: Loadout, banned: readonly WeaponId[]): Loadout {
  if (!banned.length) return loadout;
  const ok = (id: WeaponId) => !banned.includes(id);
  const pistols = SECONDARIES.map((w) => w.id).filter(ok);
  const side = ok(loadout[1]) ? loadout[1] : pistols[0] ?? 'pistol';
  if (ok(loadout[0])) return [loadout[0], side];
  const main = PRIMARIES.map((w) => w.id).find(ok) ?? pistols.find((p) => p !== side) ?? side;
  return [main, side];
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
export const roundTimeLabel = (s: number, mode?: ModeInfo): string =>
  s < 0 ? (mode ? `Mode (${mode.roundTime ? clock(mode.roundTime) : 'none'})` : 'Mode') : s === 0 ? 'No clock' : clock(s);
export const winScoreLabel = (n: number, mode?: ModeInfo): string =>
  n < 0 ? (mode ? `Mode (${mode.winScore || '∞'})` : 'Mode') : n === 0 ? 'Forever' : String(n);

/** Short words for what's different from the plain mode, e.g. ["2:00 rounds", "No friendly fire", "Shotguns", "4 bots"]. */
export function rulesSummary(r: CustomRules, mode: ModeInfo): string[] {
  const out: string[] = [];
  if (mode.rounds && r.roundTime >= 0) out.push(r.roundTime ? `${clock(r.roundTime)} rounds` : 'No clock');
  if (mode.rounds && r.winScore >= 0) out.push(r.winScore ? `First to ${r.winScore}` : 'Endless');
  if (r.friendlyFire !== 'on') out.push(r.friendlyFire === 'off' ? 'No friendly fire' : 'Half friendly fire');
  if (r.banned.length && mode.ownGuns) out.push(GUN_PRESETS.find((p) => p.id === presetOf(r.banned))?.name ?? 'Some guns banned');
  if (!r.gear && mode.gear) out.push('No grenades or gadgets');
  if (r.bots) out.push(`${r.bots} ${r.botLevel} bot${r.bots > 1 ? 's' : ''}`);
  return out;
}

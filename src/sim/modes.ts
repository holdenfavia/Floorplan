import type { GearId } from './gear';
import type { WeaponId } from './weapons';

/** Game modes. The host picks one in the lobby. Every number here is tuning. */

export type ModeId = 'elimination' | 'snd' | 'bomb' | 'hostage' | 'gungame' | 'chamber' | 'laststand' | 'missions' | 'royale' | 'royalesolo';

export interface ModeInfo {
  id: ModeId;
  name: string;
  blurb: string; // one line for the lobby
  goal: string; // short reminder shown in the match
  rounds: boolean; // one life per round, teams score round wins
  respawn: boolean; // you come back after dying
  roles: boolean; // one team attacks, the other defends (they swap every round)
  economy: boolean; // you buy your loadout with money earned in earlier rounds
  gear: boolean; // grenades and gadgets allowed
  ownGuns: boolean; // you use the loadout you picked (false: the mode hands out guns)
  winScore: number; // round wins needed to win the match (0 = keep playing forever)
  roundTime: number; // seconds per round (0 = no clock)
  coop?: boolean; // everyone on one team against bots
  ffa?: boolean; // free-for-all: no teams, everyone else is an enemy
  squad?: number; // battle royale: players per squad (free-for-all between squads). 1 = solo
}

export const MODE_LIST: ModeInfo[] = [
  {
    id: 'elimination', name: 'Elimination', blurb: 'One life each. Last team standing wins the round. Plays forever.',
    goal: 'Take out the other team', rounds: true, respawn: false, roles: false, economy: false, gear: true, ownGuns: true, winScore: 0, roundTime: 0,
  },
  {
    id: 'snd', name: 'Search and Destroy', blurb: 'One life per round, best of 7. Earn money each round and buy your loadout with it.',
    goal: 'Take out the other team', rounds: true, respawn: false, roles: false, economy: true, gear: true, ownGuns: true, winScore: 4, roundTime: 180,
  },
  {
    id: 'bomb', name: 'Bomb Defuse', blurb: 'Attackers plant a bomb at site A or B; defenders stop them or defuse it. Sides swap every round. Best of 7.',
    goal: 'Plant or defuse the bomb', rounds: true, respawn: false, roles: true, economy: false, gear: true, ownGuns: true, winScore: 4, roundTime: 150,
  },
  {
    id: 'hostage', name: 'Hostage Rescue', blurb: 'Attackers find the hostage in the house and walk them out. Sides swap every round. Best of 7.',
    goal: 'Rescue or guard the hostage', rounds: true, respawn: false, roles: true, economy: false, gear: true, ownGuns: true, winScore: 4, roundTime: 180,
  },
  {
    id: 'gungame', name: 'Gun Game', blurb: 'Free-for-all, everyone is an enemy. Every kill moves you to the next gun. First to get a kill with all 14 wins.',
    goal: 'Get a kill with every gun', rounds: false, respawn: true, roles: false, economy: false, gear: false, ownGuns: false, winScore: 0, roundTime: 0, ffa: true,
  },
  {
    id: 'chamber', name: 'One in the Chamber', blurb: 'A pistol with one bullet that always kills. A kill earns another. 3 lives each. Out of bullets? Click to knife.',
    goal: 'Make every bullet count', rounds: true, respawn: true, roles: false, economy: false, gear: false, ownGuns: false, winScore: 3, roundTime: 0,
  },
  {
    id: 'laststand', name: 'Last Stand', blurb: 'Co-op: everyone holds the house together against waves of bots. How long can you last?',
    goal: 'Survive the waves', rounds: false, respawn: false, roles: false, economy: false, gear: true, ownGuns: true, winScore: 0, roundTime: 0, coop: true,
  },
  {
    id: 'missions', name: 'Missions', blurb: "Co-op: today's missions against bots. Rescue hostages, grab intel, defuse bombs, then get out. New missions every day.",
    goal: 'Do the jobs, then get out', rounds: false, respawn: false, roles: false, economy: false, gear: true, ownGuns: true, winScore: 0, roundTime: 0, coop: true,
  },
  {
    id: 'royale', name: 'Battle Royale: Duos', blurb: 'Squads of two in a big random town, 16 players (bots fill the empty spots). Bring your loadout. A police cordon closes in: last squad standing wins.',
    goal: 'Stay inside the cordon. Last squad standing wins', rounds: false, respawn: false, roles: false, economy: false, gear: true, ownGuns: true, winScore: 0, roundTime: 0, ffa: true, squad: 2,
  },
  {
    id: 'royalesolo', name: 'Battle Royale: Solo', blurb: 'Every player for themselves in a big random town, 16 players (bots fill the empty spots). Bring your loadout. A police cordon closes in: last one standing wins.',
    goal: 'Stay inside the cordon. Last one standing wins', rounds: false, respawn: false, roles: false, economy: false, gear: true, ownGuns: true, winScore: 0, roundTime: 0, ffa: true, squad: 1,
  },
];

export const MODES = Object.fromEntries(MODE_LIST.map((m) => [m.id, m])) as Record<ModeId, ModeInfo>;
export const DEFAULT_MODE: ModeId = 'elimination';

/** Free-for-all modes give every player their own "team" number from here up (Blue and Orange are 0 and 1),
 *  so every "is this an enemy?" check treats everyone else as an enemy. */
export const FFA_TEAM_BASE = 2;

/** Which colour to draw someone in: 0 Blue, 1 Orange. In free-for-all you're Blue and everyone else is Orange. */
export function shownTeam(team: number, myTeam: number, ffa: boolean | undefined): number {
  if (ffa) return team === myTeam ? 0 : 1;
  return team >= 0 ? team % 2 : team;
}

/** Battle royale (either squad size). */
export const isRoyale = (m: ModeId): boolean => m === 'royale' || m === 'royalesolo';

/** Does this mode give you teammates? Everything but solo free-for-all (battle royale duos has squads). */
export const hasMates = (m: ModeInfo): boolean => !m.ffa || (m.squad ?? 1) > 1;

export function cleanMode(id: unknown): ModeId {
  return MODES[id as ModeId] ? (id as ModeId) : DEFAULT_MODE;
}

// ---------------------------------------------------------------- Gun Game

/** The gun ladder: heavy and easy first, precise and hard last. */
export const GUN_GAME_ORDER: WeaponId[] = [
  'lmg', 'rifle', 'smg', 'pdw', 'spas12', 'shotgun', 'carbine', 'dmr',
  'doublebarrel', 'slug', 'marksman', 'machinepistol', 'revolver', 'pistol',
];

export const RESPAWN_DELAY = 3; // seconds before you come back (Gun Game, One in the Chamber)
export const SPAWN_PROTECTION = 1.5; // seconds you can't be hurt after respawning
export const MATCH_OVER_DELAY = 7; // seconds the "wins the match" banner stays before a new match

// ---------------------------------------------------------------- One in the Chamber

export const CHAMBER = { lives: 3, gun: 'pistol' as WeaponId, knifeRange: 42, knifeDamage: 100, knifeCooldown: 0.6 };

// ---------------------------------------------------------------- Search and Destroy money

export const MONEY = { start: 1000, win: 3000, loss: 1900, kill: 300, max: 9000 };

/** What everything costs in Search and Destroy. The standard pistol is free, so you always have a gun. */
export const PRICES: Record<WeaponId | GearId, number> = {
  pistol: 0, machinepistol: 400, revolver: 500, knives: 300,
  shield: 1700, crossbow: 2000,
  doublebarrel: 900, shotgun: 1100, smg: 1200, pdw: 1400, slug: 1500, spas12: 1600,
  carbine: 1800, rifle: 2200, dmr: 2600, marksman: 3000, lmg: 3200,
  flash: 200, smoke: 300, frag: 300, molotov: 400, stinger: 250, gas: 350, sticky: 400, emp: 250,
  decoy: 200, alarm: 200, sensor: 300, doorcam: 300, barricade: 300, breach: 400, shaped: 500, punch: 150, plasma: 200, morphine: 250, saline: 400, plate: 350,
};

// ---------------------------------------------------------------- Bomb Defuse and Hostage Rescue

export const BOMB = { plantTime: 3, defuseTime: 5, fuse: 40, radius: 300, siteMargin: 0, reach: 48 };
export const HOSTAGE = { reach: 50, followGap: 30, speed: 125, extractRadius: 130, radius: 12 };

// ---------------------------------------------------------------- Last Stand

export const LAST_STAND = {
  firstBreak: 8, // seconds to get set up before wave 1
  breakTime: 12, // seconds between waves
  overrunTime: 8, // seconds the "overrun" banner stays before starting again
  baseBots: 3, // bots in wave 1
  botsPerWave: 2, // extra bots each wave
  maxAtOnce: 10, // never more bots than this alive at the same time
  spawnEvery: 1.5, // seconds between bots coming in
  minSpawnDistance: 550, // bots never appear closer than this to a player
  bodyTime: 4, // seconds a downed bot lies there before it's cleared away
};

// ---------------------------------------------------------------- Battle royale

/**
 * The police cordon: a circle that shrinks in phases. Each phase waits, then shrinks to `size` (a share of the
 * first circle, which covers the whole town) over `shrink` seconds. Outside it you lose `dps` health every second.
 */
export const ROYALE = {
  players: 16, // bots fill a match up to this many
  phases: [
    { wait: 75, shrink: 55, size: 0.62, dps: 2 },
    { wait: 50, shrink: 45, size: 0.42, dps: 4 },
    { wait: 45, shrink: 35, size: 0.27, dps: 7 },
    { wait: 35, shrink: 30, size: 0.16, dps: 11 },
    { wait: 30, shrink: 25, size: 0.08, dps: 16 },
    { wait: 20, shrink: 20, size: 0, dps: 25 },
  ],
  botRange: 800, // bots only go after enemies this close (the town is huge); further away they hear gunfire and the cordon pushes them together
};

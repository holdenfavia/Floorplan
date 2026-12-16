/** All the tuning numbers for one gun. Edit these to change how fights feel.
 *
 *  Accuracy model: every player has an "instability" from 0 (fully settled) to 1.
 *  Moving, turning and shooting raise it; standing still lets it fall back to 0 over settleTime.
 *  Spread = baseSpread + maxExtraSpread * instability  (x steadySpreadMultiplier while steadying). */
export interface Weapon {
  id: WeaponId;
  name: string;
  slot: 'primary' | 'secondary'; // main gun or pistol
  blurb: string; // one line shown in the loadout picker
  damage: number; // per bullet (per pellet for shotguns). Players have 100 health: 55 = two hits, 100 = one hit
  maxRange: number;
  automatic: boolean; // hold the trigger to keep firing?
  fireInterval: number; // seconds between shots (between bursts for burst guns)
  magazineSize: number;
  reloadTime: number; // magazine guns: seconds to swap the magazine. Shell-by-shell guns: seconds per shell
  reloadStyle?: 'magazine' | 'shells'; // 'shells' loads one round at a time, and pulling the trigger stops early
  reloadStart?: number; // shells: seconds to get ready before the first shell goes in
  emptyReloadExtra?: number; // extra seconds when the gun was completely empty (racking the slide, chambering a round)
  equipTime: number; // seconds before you can shoot after switching to it
  baseSpreadDeg: number; // cone of fire when fully settled
  maxExtraSpreadDeg: number; // extra cone at full instability
  settleTime: number; // seconds to settle from fully unstable
  moveInstability: number; // instability while moving at full speed
  turnInstability: number; // instability added per radian you turn
  shotInstability: number; // instability added by each shot
  steadySpreadMultiplier: number;
  recoilKickDeg: number; // each shot knocks your aim sideways this much
  recoilRecoveryDegPerSec: number;
  /** Aim assist ("lock-on"). When an enemy you can see is within assistConeDeg of your crosshair, your aim is
   *  pulled onto them and follows them as they move. assistStrength 0 = no pull, 1 = hard lock.
   *  Rule of thumb: precise one-hit guns get a narrow, strong lock; sprayers and shotguns a wide, gentle one. */
  assistConeDeg: number;
  assistStrength: number;
  /** Optional extras. Leave them out for a normal one-bullet gun. */
  pellets?: number; // shotguns: bullets per shot (each uses one round from the magazine together)
  pelletSpreadDeg?: number; // shotguns: how wide the pellets fan out around the aim
  /** Shotguns: hits on wooden cover do this many times their damage (tables and crates go in a shell or two),
   *  and a close blast at a door blows it off its hinges (see DOOR_BLOW in tuning.ts). */
  woodFactor?: number;
  bothBarrels?: boolean; // double barrel: right click fires every loaded shell at once (instead of steady aim)
  burstCount?: number; // burst guns: one trigger pull fires this many rounds
  burstInterval?: number; // seconds between rounds inside a burst
  moveSpeedMultiplier?: number; // heavy guns slow you down (0.8 = 20% slower)
  falloffStart?: number; // damage starts dropping past this distance...
  falloffMinMultiplier?: number; // ...down to this fraction of full damage at maxRange
  barrelLength?: number; // where the bullet leaves the gun, past the player's body edge
  suppressed?: boolean; // set by the suppressor attachment: enemies only hear and see the shot up close
  /** Riot shield: held in front of you while this is in your hands. Bullets and strikes from the front stop on it
   *  (see SHIELD in tuning.ts). It comes with a pistol you fire one-handed around its edge. */
  shield?: boolean;
  /** Crossbow and throwing knives: no bang and no smoke puff. Enemies only hear it, or see where it came from,
   *  right next to you (SILENT_RANGE), or if they can see you. */
  silent?: boolean;
  /** How the shot is drawn: a crossbow bolt or a spinning knife instead of a bullet streak. */
  projectile?: 'bolt' | 'knife';
  /** Throwing knives: no reloading. Each one lands on the floor where it stopped, and walking over it picks it up. */
  thrown?: boolean;
  /** Can't take any attachments (shield, crossbow, knives). */
  noAttachments?: boolean;
}

export type WeaponId =
  | 'carbine' | 'marksman' | 'smg' | 'pdw' | 'rifle' | 'lmg' | 'dmr'
  | 'shotgun' | 'slug' | 'doublebarrel' | 'spas12'
  | 'shield' | 'crossbow'
  | 'pistol' | 'revolver' | 'machinepistol' | 'knives';

// ---------------------------------------------------------------- main guns

export const CARBINE: Weapon = {
  id: 'carbine', name: 'Carbine', slot: 'primary',
  blurb: 'Semi-auto. 2 hits to kill. The all-rounder.',
  assistConeDeg: 6, assistStrength: 0.55,
  damage: 55, maxRange: 1600, automatic: false, fireInterval: 0.18, magazineSize: 8, reloadTime: 2.0, equipTime: 0.5,
  baseSpreadDeg: 1.0, maxExtraSpreadDeg: 10, settleTime: 0.5, moveInstability: 0.7, turnInstability: 0.35,
  shotInstability: 0.3, steadySpreadMultiplier: 0.5, recoilKickDeg: 2.0, recoilRecoveryDegPerSec: 10,
  emptyReloadExtra: 0.5,
};

export const MARKSMAN: Weapon = {
  id: 'marksman', name: 'Marksman rifle', slot: 'primary',
  blurb: 'Bolt action. 1 hit kills. Loads round by round.',
  assistConeDeg: 3, assistStrength: 0.85,
  damage: 100, maxRange: 2000, automatic: false, fireInterval: 1.0, magazineSize: 4, reloadTime: 0.6, equipTime: 0.8,
  baseSpreadDeg: 0.3, maxExtraSpreadDeg: 16, settleTime: 0.9, moveInstability: 1.0, turnInstability: 0.5,
  shotInstability: 0.8, steadySpreadMultiplier: 0.35, recoilKickDeg: 4.0, recoilRecoveryDegPerSec: 8,
  barrelLength: 18,
  reloadStyle: 'shells',
  reloadStart: 0.5,
};

export const SMG: Weapon = {
  id: 'smg', name: 'SMG', slot: 'primary',
  blurb: 'Full auto. 5 hits. Close range only: sprays wide and falls off fast.',
  assistConeDeg: 9, assistStrength: 0.3,
  damage: 22, maxRange: 800, automatic: true, fireInterval: 0.1, magazineSize: 22, reloadTime: 2.2, equipTime: 0.4,
  baseSpreadDeg: 3.0, maxExtraSpreadDeg: 13, settleTime: 0.45, moveInstability: 0.6, turnInstability: 0.3,
  shotInstability: 0.2, steadySpreadMultiplier: 0.65, recoilKickDeg: 1.5, recoilRecoveryDegPerSec: 11,
  falloffStart: 350, falloffMinMultiplier: 0.45, barrelLength: 11,
  emptyReloadExtra: 0.4,
};

export const PDW: Weapon = {
  id: 'pdw', name: 'Burst PDW', slot: 'primary',
  blurb: '3-round bursts. 3 hits, so one full burst kills.',
  assistConeDeg: 8, assistStrength: 0.5,
  damage: 34, maxRange: 1200, automatic: false, fireInterval: 0.5, magazineSize: 21, reloadTime: 2.2, equipTime: 0.45,
  baseSpreadDeg: 1.4, maxExtraSpreadDeg: 10, settleTime: 0.45, moveInstability: 0.5, turnInstability: 0.25,
  shotInstability: 0.12, steadySpreadMultiplier: 0.5, recoilKickDeg: 0.9, recoilRecoveryDegPerSec: 12,
  burstCount: 3, burstInterval: 0.065, barrelLength: 12,
  emptyReloadExtra: 0.4,
};

export const RIFLE: Weapon = {
  id: 'rifle', name: 'Assault rifle', slot: 'primary',
  blurb: 'Full auto. 3 hits. Middle of the road at everything.',
  assistConeDeg: 7, assistStrength: 0.5,
  damage: 34, maxRange: 1500, automatic: true, fireInterval: 0.12, magazineSize: 20, reloadTime: 2.3, equipTime: 0.55,
  baseSpreadDeg: 1.2, maxExtraSpreadDeg: 11, settleTime: 0.5, moveInstability: 0.65, turnInstability: 0.3,
  shotInstability: 0.18, steadySpreadMultiplier: 0.5, recoilKickDeg: 1.3, recoilRecoveryDegPerSec: 11,
  emptyReloadExtra: 0.5,
};

export const LMG: Weapon = {
  id: 'lmg', name: 'LMG', slot: 'primary',
  blurb: 'Full auto. 3 hits. 60 rounds, but heavy: slow walk, slow reload.',
  assistConeDeg: 9, assistStrength: 0.4,
  damage: 34, maxRange: 1600, automatic: true, fireInterval: 0.11, magazineSize: 60, reloadTime: 5.5, equipTime: 1.2,
  baseSpreadDeg: 1.4, maxExtraSpreadDeg: 16, settleTime: 1.0, moveInstability: 1.0, turnInstability: 0.6,
  shotInstability: 0.14, steadySpreadMultiplier: 0.3, recoilKickDeg: 1.2, recoilRecoveryDegPerSec: 10,
  moveSpeedMultiplier: 0.8, barrelLength: 20,
};

export const SHOTGUN: Weapon = {
  id: 'shotgun', name: 'Pump shotgun', slot: 'primary',
  blurb: '9 pellets, medium spread. 1 shot kills to mid range. Shreds wooden cover, blows doors off up close.',
  assistConeDeg: 12, assistStrength: 0.35,
  damage: 12, maxRange: 850, automatic: false, fireInterval: 0.9, magazineSize: 5, reloadTime: 0.5, equipTime: 0.6,
  baseSpreadDeg: 0.8, maxExtraSpreadDeg: 8, settleTime: 0.5, moveInstability: 0.4, turnInstability: 0.25,
  shotInstability: 0.7, steadySpreadMultiplier: 0.6, recoilKickDeg: 5.0, recoilRecoveryDegPerSec: 8,
  pellets: 9, pelletSpreadDeg: 5, falloffStart: 300, falloffMinMultiplier: 0.5,
  woodFactor: 5,
  reloadStyle: 'shells',
  reloadStart: 0.4,
  emptyReloadExtra: 0.4,
};

export const SLUG_SHOTGUN: Weapon = {
  id: 'slug', name: 'Slug shotgun', slot: 'primary',
  blurb: 'One heavy slug. 1 hit kills up close, 2 at range. Smashes cover, blows doors off up close.',
  assistConeDeg: 4, assistStrength: 0.8,
  damage: 100, maxRange: 1300, automatic: false, fireInterval: 1.0, magazineSize: 5, reloadTime: 0.55, equipTime: 0.6,
  baseSpreadDeg: 0.6, maxExtraSpreadDeg: 12, settleTime: 0.6, moveInstability: 0.6, turnInstability: 0.3,
  shotInstability: 0.8, steadySpreadMultiplier: 0.5, recoilKickDeg: 5.5, recoilRecoveryDegPerSec: 8,
  falloffStart: 350, falloffMinMultiplier: 0.6,
  woodFactor: 4,
  reloadStyle: 'shells',
  reloadStart: 0.4,
  emptyReloadExtra: 0.4,
};

export const DOUBLE_BARREL: Weapon = {
  id: 'doublebarrel', name: 'Double barrel', slot: 'primary',
  blurb: 'Tight spread, 2 quick shells. Right click fires both at once. Shreds cover, blows doors off.',
  assistConeDeg: 12, assistStrength: 0.3,
  damage: 12, maxRange: 800, automatic: false, fireInterval: 0.3, magazineSize: 2, reloadTime: 0.35, equipTime: 0.5,
  baseSpreadDeg: 0.8, maxExtraSpreadDeg: 8, settleTime: 0.45, moveInstability: 0.35, turnInstability: 0.2,
  shotInstability: 0.5, steadySpreadMultiplier: 0.7, recoilKickDeg: 5.0, recoilRecoveryDegPerSec: 10,
  pellets: 9, pelletSpreadDeg: 3.5, falloffStart: 300, falloffMinMultiplier: 0.4,
  woodFactor: 5,
  reloadStyle: 'shells',
  reloadStart: 0.5,
  bothBarrels: true,
};

export const SPAS12: Weapon = {
  id: 'spas12', name: 'SPAS-12', slot: 'primary',
  blurb: 'Semi-auto, wide spread. 2 quick shots kill. 7 shells. Shreds cover, blows doors off.',
  assistConeDeg: 11, assistStrength: 0.35,
  damage: 12, maxRange: 750, automatic: false, fireInterval: 0.4, magazineSize: 7, reloadTime: 0.45, equipTime: 0.75,
  baseSpreadDeg: 1.0, maxExtraSpreadDeg: 9, settleTime: 0.5, moveInstability: 0.45, turnInstability: 0.25,
  shotInstability: 0.5, steadySpreadMultiplier: 0.6, recoilKickDeg: 3.5, recoilRecoveryDegPerSec: 9,
  pellets: 8, pelletSpreadDeg: 6.5, falloffStart: 250, falloffMinMultiplier: 0.45, moveSpeedMultiplier: 0.95,
  woodFactor: 5,
  reloadStyle: 'shells',
  reloadStart: 0.45,
  emptyReloadExtra: 0.4,
};

export const DMR: Weapon = {
  id: 'dmr', name: 'DMR', slot: 'primary',
  blurb: 'Semi-auto. 70 damage: 2 hits, or 1 hit plus any chip.',
  assistConeDeg: 4, assistStrength: 0.75,
  damage: 70, maxRange: 1900, automatic: false, fireInterval: 0.32, magazineSize: 10, reloadTime: 2.5, equipTime: 0.7,
  baseSpreadDeg: 0.5, maxExtraSpreadDeg: 13, settleTime: 0.75, moveInstability: 0.9, turnInstability: 0.45,
  shotInstability: 0.55, steadySpreadMultiplier: 0.45, recoilKickDeg: 3.0, recoilRecoveryDegPerSec: 9,
  barrelLength: 18,
  emptyReloadExtra: 0.5,
};

export const RIOT_SHIELD: Weapon = {
  id: 'shield', name: 'Riot shield', slot: 'primary',
  blurb: 'Stops bullets from the front. Pistol only, fired one-handed. Slow to walk with.',
  assistConeDeg: 7, assistStrength: 0.45,
  damage: 34, maxRange: 1000, automatic: false, fireInterval: 0.26, magazineSize: 12, reloadTime: 2.0, equipTime: 0.9,
  baseSpreadDeg: 2.2, maxExtraSpreadDeg: 12, settleTime: 0.5, moveInstability: 0.5, turnInstability: 0.3,
  shotInstability: 0.4, steadySpreadMultiplier: 0.7, recoilKickDeg: 2.4, recoilRecoveryDegPerSec: 12,
  moveSpeedMultiplier: 0.72, barrelLength: 6, emptyReloadExtra: 0.3,
  shield: true, noAttachments: true,
};

export const CROSSBOW: Weapon = {
  id: 'crossbow', name: 'Crossbow', slot: 'primary',
  blurb: 'Silent: no bang, no smoke puff. 1 hit kills. Very slow to load the next bolt.',
  assistConeDeg: 3.5, assistStrength: 0.8,
  damage: 100, maxRange: 1300, automatic: false, fireInterval: 0.4, magazineSize: 1, reloadTime: 3.2, equipTime: 0.7,
  baseSpreadDeg: 0.4, maxExtraSpreadDeg: 14, settleTime: 0.8, moveInstability: 0.9, turnInstability: 0.45,
  shotInstability: 0.5, steadySpreadMultiplier: 0.4, recoilKickDeg: 1.5, recoilRecoveryDegPerSec: 8,
  barrelLength: 16,
  silent: true, projectile: 'bolt', noAttachments: true,
};

// ---------------------------------------------------------------- pistols

export const PISTOL: Weapon = {
  id: 'pistol', name: 'Service pistol', slot: 'secondary',
  blurb: 'Semi-auto. 3 hits. Very quick to pull out.',
  assistConeDeg: 7, assistStrength: 0.5,
  damage: 34, maxRange: 1100, automatic: false, fireInterval: 0.2, magazineSize: 12, reloadTime: 1.4, equipTime: 0.3,
  baseSpreadDeg: 1.5, maxExtraSpreadDeg: 9, settleTime: 0.35, moveInstability: 0.45, turnInstability: 0.25,
  shotInstability: 0.3, steadySpreadMultiplier: 0.6, recoilKickDeg: 1.8, recoilRecoveryDegPerSec: 14,
  barrelLength: 6,
  emptyReloadExtra: 0.3,
};

export const REVOLVER: Weapon = {
  id: 'revolver', name: 'Revolver', slot: 'secondary',
  blurb: '2 hits. 6 rounds, big kick. Speedloader reload.',
  assistConeDeg: 5, assistStrength: 0.65,
  damage: 55, maxRange: 1300, automatic: false, fireInterval: 0.55, magazineSize: 6, reloadTime: 2.6, equipTime: 0.4,
  baseSpreadDeg: 1.0, maxExtraSpreadDeg: 12, settleTime: 0.55, moveInstability: 0.6, turnInstability: 0.3,
  shotInstability: 0.6, steadySpreadMultiplier: 0.5, recoilKickDeg: 4.5, recoilRecoveryDegPerSec: 9,
  barrelLength: 8,
};

export const MACHINE_PISTOL: Weapon = {
  id: 'machinepistol', name: 'Machine pistol', slot: 'secondary',
  blurb: 'Full auto. 5 hits. Sprays everywhere.',
  assistConeDeg: 11, assistStrength: 0.4,
  damage: 20, maxRange: 800, automatic: true, fireInterval: 0.065, magazineSize: 18, reloadTime: 1.7, equipTime: 0.3,
  baseSpreadDeg: 3.0, maxExtraSpreadDeg: 12, settleTime: 0.3, moveInstability: 0.4, turnInstability: 0.2,
  shotInstability: 0.15, steadySpreadMultiplier: 0.7, recoilKickDeg: 1.6, recoilRecoveryDegPerSec: 12,
  falloffStart: 450, falloffMinMultiplier: 0.6, barrelLength: 7,
  emptyReloadExtra: 0.3,
};

export const THROWING_KNIVES: Weapon = {
  id: 'knives', name: 'Throwing knives', slot: 'secondary',
  blurb: '4 silent knives, 2 hits. Short range. No reload: walk over a thrown knife to pick it up.',
  assistConeDeg: 8, assistStrength: 0.5,
  damage: 60, maxRange: 380, automatic: false, fireInterval: 0.45, magazineSize: 4, reloadTime: 0, equipTime: 0.25,
  baseSpreadDeg: 1.2, maxExtraSpreadDeg: 8, settleTime: 0.3, moveInstability: 0.35, turnInstability: 0.2,
  shotInstability: 0.3, steadySpreadMultiplier: 0.6, recoilKickDeg: 0.5, recoilRecoveryDegPerSec: 14,
  barrelLength: 4,
  silent: true, projectile: 'knife', thrown: true, noAttachments: true,
};

/** Every gun, in the order the loadout picker shows them. */
export const WEAPON_LIST: Weapon[] = [
  CARBINE, MARKSMAN, SMG, PDW, RIFLE, LMG, DMR,
  SHOTGUN, SLUG_SHOTGUN, DOUBLE_BARREL, SPAS12, RIOT_SHIELD, CROSSBOW,
  PISTOL, REVOLVER, MACHINE_PISTOL, THROWING_KNIVES,
];

export const WEAPONS = Object.fromEntries(WEAPON_LIST.map((w) => [w.id, w])) as Record<WeaponId, Weapon>;
export const PRIMARIES = WEAPON_LIST.filter((w) => w.slot === 'primary');
export const SECONDARIES = WEAPON_LIST.filter((w) => w.slot === 'secondary');

/** What you carry: slot 0 is your main gun, slot 1 your pistol. */
export type Loadout = [WeaponId, WeaponId];
export const DEFAULT_LOADOUT: Loadout = ['carbine', 'pistol'];

/** Turns anything (e.g. a message from a browser) into a valid loadout. */
export function cleanLoadout(primary: unknown, secondary: unknown): Loadout {
  const p = WEAPONS[primary as WeaponId];
  const s = WEAPONS[secondary as WeaponId];
  return [
    p && p.slot === 'primary' ? p.id : DEFAULT_LOADOUT[0],
    s && s.slot === 'secondary' ? s.id : DEFAULT_LOADOUT[1],
  ];
}

/** Seconds to fill the gun from completely empty (shown in the loadout picker). */
export function fullReloadTime(w: Weapon): number {
  if (w.thrown) return 0; // knives: you pick them back up instead
  const extra = w.emptyReloadExtra ?? 0;
  if (w.reloadStyle === 'shells') return (w.reloadStart ?? 0) + extra + w.reloadTime * w.magazineSize;
  return w.reloadTime + extra;
}

/** Damage one bullet does after travelling `dist`. */
export function damageAt(w: Weapon, dist: number): number {
  const start = w.falloffStart ?? w.maxRange;
  if (dist <= start) return w.damage;
  const t = Math.min((dist - start) / Math.max(w.maxRange - start, 1), 1);
  return w.damage * (1 - t * (1 - (w.falloffMinMultiplier ?? 1)));
}

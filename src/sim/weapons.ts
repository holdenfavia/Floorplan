/** All the tuning numbers for one gun. Edit these to change how fights feel.
 *
 *  Accuracy model: every player has an "instability" from 0 (fully settled) to 1.
 *  Moving, turning and shooting raise it; standing still lets it fall back to 0 over settleTime.
 *  Spread = baseSpread + maxExtraSpread * instability  (x steadySpreadMultiplier while steadying). */
export interface Weapon {
  name: string;
  damage: number; // players have 100 health: 55 = two hits, 100 = one hit
  maxRange: number;
  automatic: boolean; // hold the trigger to keep firing?
  fireInterval: number; // seconds between shots
  magazineSize: number;
  reloadTime: number; // seconds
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
}

export const CARBINE: Weapon = {
  name: 'Carbine',
  damage: 55,
  maxRange: 1600,
  automatic: false,
  fireInterval: 0.18,
  magazineSize: 8,
  reloadTime: 2.0,
  equipTime: 0.5,
  baseSpreadDeg: 1.0,
  maxExtraSpreadDeg: 10,
  settleTime: 0.5,
  moveInstability: 0.7,
  turnInstability: 0.35,
  shotInstability: 0.3,
  steadySpreadMultiplier: 0.5,
  recoilKickDeg: 2.0,
  recoilRecoveryDegPerSec: 10,
};

export const MARKSMAN: Weapon = {
  name: 'Marksman rifle',
  damage: 100,
  maxRange: 2000,
  automatic: false,
  fireInterval: 1.0,
  magazineSize: 4,
  reloadTime: 3.0,
  equipTime: 0.8,
  baseSpreadDeg: 0.3,
  maxExtraSpreadDeg: 16,
  settleTime: 0.9,
  moveInstability: 1.0,
  turnInstability: 0.5,
  shotInstability: 0.8,
  steadySpreadMultiplier: 0.35,
  recoilKickDeg: 4.0,
  recoilRecoveryDegPerSec: 8,
};

export const LOADOUT: Weapon[] = [CARBINE, MARKSMAN];

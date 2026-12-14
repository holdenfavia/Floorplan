/** Player tuning. Change these to make movement and vision feel different. */
export const PLAYER = {
  radius: 14,
  maxHealth: 100,
  moveSpeed: 130, // units per second: slow and deliberate
  steadyMoveMultiplier: 0.45, // speed multiplier while steadying your aim
  acceleration: 900, // used by bots; players pick their own with the Movement cushion setting
  maxTurnSpeedDeg: 0, // 0 = your gun points exactly where you aim, instantly. e.g. 400 makes fast turns take time
  fovDeg: 100,
  steadyFovDeg: 60,
  visionRange: 950,
  steadyVisionRange: 1250,
  peripheralRadius: 60, // you always sense this close around you, even behind
  doorReach: 70,
};

/** Doors: tap E to open one (it swings away from you) or close it. */
export const DOOR = {
  swingDegPerSec: 300, // a full swing takes about a third of a second
  maxSwingDeg: 90,
  thickness: 6, // the door slab, for blocking
};

export const ROUND_RESTART_DELAY = 3; // seconds
export const TEAM_NAMES = ['Blue', 'Orange'];

/** Movement cushion: each player picks 0 (snappy) to 100 (fluid) in Settings > Gameplay.
 *  0 = you reach full speed and stop almost instantly (precise peeks, you settle your aim sooner);
 *  100 = about half a second to speed up or slow down (smooth, floaty). The server applies it. */
export const CUSHION = {
  default: 60, // matches the old fixed acceleration (about 900)
  snappyAcceleration: 6000, // units/s² at cushion 0
  fluidAcceleration: 250, // units/s² at cushion 100
};
export function cushionAcceleration(cushion: number): number {
  const c = Math.min(100, Math.max(0, Number.isFinite(cushion) ? cushion : CUSHION.default)) / 100;
  return CUSHION.snappyAcceleration * Math.pow(CUSHION.fluidAcceleration / CUSHION.snappyAcceleration, c);
}

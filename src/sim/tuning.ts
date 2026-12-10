/** Player tuning. Change these to make movement and vision feel different. */
export const PLAYER = {
  radius: 14,
  maxHealth: 100,
  moveSpeed: 130, // units per second: slow and deliberate
  steadyMoveMultiplier: 0.45, // speed multiplier while steadying your aim
  acceleration: 900,
  maxTurnSpeedDeg: 0, // 0 = your gun points exactly where you aim, instantly. e.g. 400 makes fast turns take time
  fovDeg: 100,
  steadyFovDeg: 60,
  visionRange: 950,
  steadyVisionRange: 1250,
  peripheralRadius: 60, // you always sense this close around you, even behind
  doorReach: 70,
};

export const ROUND_RESTART_DELAY = 3; // seconds
export const TEAM_NAMES = ['Blue', 'Orange'];

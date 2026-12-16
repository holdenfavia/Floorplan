/** Player tuning. Change these to make movement and vision feel different. */
export const PLAYER = {
  radius: 14,
  maxHealth: 100,
  moveSpeed: 130, // units per second: slow and deliberate
  steadyMoveMultiplier: 0.45, // speed multiplier while steadying your aim
  crouchMoveMultiplier: 0.5, // speed multiplier while crouching (C)
  acceleration: 900, // used by bots; players pick their own with the Movement cushion setting
  maxTurnSpeedDeg: 0, // 0 = your gun points exactly where you aim, instantly. e.g. 400 makes fast turns take time
  fovDeg: 100,
  steadyFovDeg: 60,
  visionRange: 950,
  steadyVisionRange: 1250,
  peripheralRadius: 60, // you always sense this close around you, even behind
};

/** Doors: tap E to open one (it swings away from you) or close it. */
export const DOOR = {
  swingDegPerSec: 300, // a full swing takes about a third of a second
  maxSwingDeg: 90,
  thickness: 6, // the door slab, for blocking
  reach: 60, // E reaches a door this far from the edge of your body (to the nearest bit of the door, open or shut)
  facingBias: 30, // with two doors in reach, one straight ahead counts as this much closer than one behind you
  facingDeg: 70, // facing a door this squarely (or standing in it), E uses the door before a bomb site or hostage
  // Kick: hold E while walking into a door and it comes off its hinges (barricaded ones too). Loud.
  kickHold: 0.25, // seconds E must be held before walking into a door kicks it (a quick tap just opens it)
  kickDamage: 25, // to whoever is right behind it
  kickStun: 1.0, // seconds they're dazed (can't see past arm's reach)
  kickBusy: 0.4, // seconds your hands are busy after kicking: no shooting
};

/** Shotguns blow doors off their hinges: a shell into a door from close enough tears it off and throws
 *  it into the room. Only guns with Weapon.woodFactor (shotguns) can do it. */
export const DOOR_BLOW = {
  range: 200, // how close the shooter must be to the door (players are 28 wide: about 7 body widths)
  minDamage: 50, // pellet damage from one shell that must land on the door (a full pump shell is 108)
  room: 160, // how far past the doorway to look for floor for the door to fall flat on
  flightTime: 0.5, // seconds the door takes to tip over and slap down (drawn by browsers)
};

/** Melee (V): a quick rifle-butt or pistol-whip strike at whoever is right in front of you. */
export const MELEE = {
  reach: 30, // how far past your own body it reaches (players are 28 wide)
  arcDeg: 120, // how wide the strike sweeps in front of you
  damage: 55, // two hits from the front
  backDamage: 100, // hitting someone from behind takes them down in one
  cooldown: 0.8, // seconds between strikes
  busyTime: 0.35, // seconds your hands are busy afterwards: no shooting
};

/** Riot shield (Weapon.shield): while it's in your hands, bullets, pellets, bolts, knives and melee strikes
 *  coming from in front of you stop on it. Grenades, fire and anything from the side or behind still get you. */
export const SHIELD = {
  arcDeg: 70, // covers this far either side of where you aim (140 degrees in all)
  reach: 5, // sticks out this far past your body, so shots that would just graze you hit it instead
};

/** Throwing knives (Weapon.thrown) lying on the floor. */
export const KNIFE_PICKUP = {
  reach: 24, // walk this close to one (from your middle) to pick it up
  wallGap: 8, // a knife that hits a wall drops this far back from it
  max: 60, // most knives on the floor at once; the oldest goes when another lands
};

/** Crouching (C) behind low cover (counters, sofas, sandbags...). Tucked in close to it, you're
 *  hidden from anyone on the other side and their bullets hit the cover. Your own shots hit it too,
 *  so stand up to shoot back. Walls and crates are tall: crouching changes nothing there. */
export const COVER = {
  reach: 38, // how close your middle must be to the cover for it to hide you (players are 14 across from the middle)
  lookOver: 70, // anyone closer than this looks right over the cover and sees you anyway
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

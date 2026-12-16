/** Grenades and gadgets: the two throwable slots in your loadout.
 *  Every number here is tuning. Change them to make a grenade stronger, longer or rarer. */

export type GrenadeId = 'frag' | 'flash' | 'smoke' | 'molotov' | 'stinger' | 'gas' | 'sticky' | 'emp';
export type GadgetId = 'breach' | 'shaped' | 'sensor' | 'decoy' | 'doorcam' | 'barricade' | 'alarm' | 'punch' | 'plasma' | 'morphine' | 'saline' | 'plate';
export type GearId = GrenadeId | GadgetId;

/** What you carry in the three throwable slots: [grenade, gadget 1, gadget 2]. The two gadgets are different. */
export type Gear = [GrenadeId, GadgetId, GadgetId];
export const DEFAULT_GEAR: Gear = ['flash', 'breach', 'doorcam'];

export interface GearInfo {
  id: GearId;
  name: string;
  slot: 'grenade' | 'gadget';
  count: number; // how many you get each round
  unlimited?: boolean; // never runs out (count is just what the HUD would show)
  armor?: boolean; // worn, not used: count is how much damage it soaks up, and goes down as it takes hits
  role?: 'attack' | 'defend' | 'both'; // gadgets: which side gets it in attack/defend modes (Bomb Defuse, Hostage Rescue)
  blurb: string; // one line shown in the loadout picker
}

/** Armor plate: worn under your vest. It takes the first `armor` damage you'd take each round (bullets, blasts,
 *  fire, everything), then it's broken until next round. Nothing to press. */
export const PLATE = { armor: 40 };

export const GEAR_LIST: GearInfo[] = [
  { id: 'frag', name: 'Frag grenade', slot: 'grenade', count: 2, blurb: 'Bounces, then explodes after 2.5s. Kills up close; walls stop the blast. Hurts teammates too.' },
  { id: 'flash', name: 'Flashbang', slot: 'grenade', count: 4, blurb: 'Pops after 1.5s. Anyone who can see it is blinded for up to 3s. Look away to shrug it off.' },
  { id: 'molotov', name: 'Molotov', slot: 'grenade', count: 2, blurb: 'Smashes on the first wall it hits, or where it lands. Floods the floor with fire for 8s: anyone standing in it burns. Walls stop the flames. Burns wooden cover too.' },
  { id: 'stinger', name: 'Stinger', slot: 'grenade', count: 3, blurb: 'Pops after 1.5s and sprays rubber pellets around the room. Anyone caught in it (teammates too) is slowed, their aim shakes and their vision blurs for up to 4s. Barely hurts. Walls stop the pellets.' },
  { id: 'gas', name: 'Gas grenade', slot: 'grenade', count: 2, blurb: 'A choking cloud for 10s. You can see through it, but anyone inside (teammates too) slowly loses health. It fills the room it lands in: walls stop it.' },
  { id: 'sticky', name: 'Sticky charge', slot: 'grenade', count: 2, blurb: 'Sticks to the first wall or door it hits, or where it lands. It waits until YOU set it off: press the grenade key again. Blows a door off its hinges and hurts anyone close.' },
  { id: 'emp', name: 'EMP', slot: 'grenade', count: 1, blurb: 'Only one. Not thrown: press the key like a phone and it hits the WHOLE map. For 8s every enemy gadget goes dead (cameras, motion sensors, trip alarms, decoys, charges) and every enemy flashlight shuts off. Yours keep working.' },
  { id: 'smoke', name: 'Smoke grenade', slot: 'grenade', count: 4, blurb: 'A thick cloud for 14s. Nobody can see into, out of or through it. Bullets still go through.' },
  { id: 'breach', name: 'Breaching charge', slot: 'gadget', count: 2, role: 'attack', blurb: 'Stick it on a door or an inside wall (stand next to one). After 2.5s it blows the door off or a hole through the wall, and stuns whoever is behind it. Outside walls are too thick: that takes a shaped charge.' },
  { id: 'shaped', name: 'Shaped charge', slot: 'gadget', count: 1, role: 'attack', blurb: 'Only one. Stick it on any wall, even a building\'s outside wall (stand next to one). After 3s it cuts a walk-through hole and stuns whoever is behind it. Bank vaults, the compound\'s outer wall and anything on the cargo ship still hold.' },
  { id: 'punch', name: 'Window punch', slot: 'gadget', count: 1, unlimited: true, role: 'attack', blurb: 'Never runs out. Stand next to a window and punch the glass out. Then you can climb through the gap, but the broken glass cuts you a little each time.' },
  { id: 'plasma', name: 'Plasma cutter', slot: 'gadget', count: 1, unlimited: true, role: 'both', blurb: 'Never runs out. Stand next to ANY wall, even a vault or the compound wall, and hold still for 2s to burn a narrow slot through it. You can see and shoot through the slot, but nobody fits through it. Moving or getting shot stops the cut.' },
  { id: 'sensor', name: 'Motion sensor', slot: 'gadget', count: 4, role: 'defend', blurb: 'Throw it down. Every 1.5s its zone flashes red if an enemy is inside (not where), and they see the flash too. Enemies can shoot it.' },
  { id: 'decoy', name: 'Decoy', slot: 'gadget', count: 2, role: 'attack', blurb: 'Throw it down. It fakes bursts of gunfire for 8s so enemies look the wrong way.' },
  { id: 'doorcam', name: 'Door camera', slot: 'gadget', count: 4, role: 'attack', blurb: 'Slide it under a door (stand next to one). For 8s, look at it to see a narrow, fixed slice straight through to the other side.' },
  { id: 'barricade', name: 'Barricade', slot: 'gadget', count: 4, role: 'defend', blurb: 'Board up a door (stand next to one). Nobody can open it; only a breaching charge gets through.' },
  { id: 'morphine', name: 'Morphine syringe', slot: 'gadget', count: 2, role: 'both', blurb: 'Heals 50 health. Face a hurt teammate next to you to inject them, or press it with nobody there to inject yourself. Takes 1.5s standing still; move to stop.' },
  { id: 'saline', name: 'Saline bag', slot: 'gadget', count: 1, role: 'both', blurb: 'Only one. Stand over a teammate who went down and press it to bring them back up with 40 health. Takes 4s standing still; move to stop.' },
  { id: 'plate', name: 'Armor plate', slot: 'gadget', count: PLATE.armor, armor: true, role: 'both', blurb: `Worn, nothing to press. Soaks up the first ${PLATE.armor} damage you take each round, so you can take a few more hits. Once it's used up it's gone until next round.` },
  { id: 'alarm', name: 'Trip alarm', slot: 'gadget', count: 4, role: 'defend', blurb: 'Throw it down. When an enemy walks past it, it marks them for your team for 3s. Enemies can shoot it.' },
];

export const GEAR = Object.fromEntries(GEAR_LIST.map((g) => [g.id, g])) as Record<GearId, GearInfo>;
export const GRENADES = GEAR_LIST.filter((g) => g.slot === 'grenade');
export const GADGETS = GEAR_LIST.filter((g) => g.slot === 'gadget');
export const ATTACK_GADGETS = GADGETS.filter((g) => g.role === 'attack' || g.role === 'both');
export const DEFEND_GADGETS = GADGETS.filter((g) => g.role === 'defend' || g.role === 'both');

/** In attack/defend modes you pick two gadgets for each side: [attacking 1, attacking 2, defending 1, defending 2]. */
export type RoleGadgets = [GadgetId, GadgetId, GadgetId, GadgetId];
export const DEFAULT_ROLE_GADGETS: RoleGadgets = ['breach', 'doorcam', 'barricade', 'alarm'];

/** Two different gadgets from `pool`: keeps the picks that are valid, fills the rest with fallbacks. */
function cleanPair(pool: GearInfo[], first: unknown, second: unknown, fallback: [GadgetId, GadgetId]): [GadgetId, GadgetId] {
  const valid = (v: unknown): GadgetId | null => (pool.some((g) => g.id === v) ? (v as GadgetId) : null);
  const a = valid(first) ?? fallback[0];
  let b = valid(second);
  if (!b || b === a) b = [fallback[1], fallback[0], ...pool.map((g) => g.id as GadgetId)].find((id) => id !== a)!;
  return [a, b];
}


export function cleanRoleGadgets(roles: unknown): RoleGadgets {
  const r = Array.isArray(roles) ? roles : [];
  // Old saves had one gadget per side: [attack, defend].
  const [a1, a2, d1, d2] = r.length === 2 ? [r[0], undefined, r[1], undefined] : r;
  return [
    ...cleanPair(ATTACK_GADGETS, a1, a2, [DEFAULT_ROLE_GADGETS[0], DEFAULT_ROLE_GADGETS[1]]),
    ...cleanPair(DEFEND_GADGETS, d1, d2, [DEFAULT_ROLE_GADGETS[2], DEFAULT_ROLE_GADGETS[3]]),
  ];
}

/** Turns anything (e.g. a message from a browser, or an old save with one gadget) into valid gear. */
export function cleanGear(gear: unknown): Gear {
  const g = Array.isArray(gear) ? gear : [];
  const a = GEAR[g[0] as GearId];
  return [
    a && a.slot === 'grenade' ? (a.id as GrenadeId) : DEFAULT_GEAR[0],
    ...cleanPair(GADGETS, g[1], g[2], [DEFAULT_GEAR[1], DEFAULT_GEAR[2]]),
  ];
}

// ---------------------------------------------------------------- tuning

export const THROW = {
  maxRange: 520, // the furthest you can throw; closer if your crosshair is closer
  minRange: 70,
  friction: 700, // how fast a thrown thing slows down while sliding (units/s²)
  bounce: 0.45, // speed kept after hitting a wall
  busyTime: 0.45, // seconds you can't shoot after throwing
  hearRadius: 230, // you notice an enemy grenade or gadget this close even if you can't see it
};

export const FRAG = { fuse: 2.5, radius: 175, killRadius: 50, maxDamage: 120 };
export const FLASH = { fuse: 1.5, radius: 560, maxBlind: 3.2, lookingAwayBlind: 0.8, closeRange: 90 };
/** Smoke flows over the floor (see smokefill.ts): `cells` is how much floor it covers, about a circle of `radius`
 *  in the open. It spreads out over growTime and pulls back in over fadeTime at the end. */
export const SMOKE = { fuse: 1.2, radius: 140, cells: 435, growTime: 1.6, duration: 14, fadeTime: 1.5, seeInside: 45 };
/** Molotov: breaks on a wall or when it stops (or after maxFlight). The fire pool grows to `radius` over growTime,
 *  burns for `duration`, and hurts `dps` per second (a full health bar in about 3s) to anyone standing in it.
 *  At night it lights up lightRadius around it. */
export const MOLOTOV = { maxFlight: 1.6, radius: 100, growTime: 0.5, duration: 8, fadeTime: 1, dps: 35, woodDps: 30, lightRadius: 190 };
/** Stinger: rubber pellets. daze = seconds slowed (moveMultiplier), shaky aim (instability) and blurred vision. */
export const STINGER = { fuse: 1.5, radius: 230, maxDamage: 12, daze: 4, minDaze: 1.5, moveMultiplier: 0.55, instability: 0.7 };
/** Gas: a see-through cloud that flows over the floor like smoke (walls stop it) and hurts dps to anyone inside it. */
export const GAS = { fuse: 1.2, radius: 130, cells: 360, growTime: 1.8, duration: 10, fadeTime: 1.5, dps: 9 };
/** Sticky charge: sticks on the first thing it hits and goes off when its thrower presses the grenade key again.
 *  armTime = how soon after it stops you can set it off. */
export const STICKY = { armTime: 0.4, radius: 150, killRadius: 40, maxDamage: 110 };
/** EMP: set off like a phone, hits the whole map. Enemy gadgets and charges stop working for jam seconds; their flashlights go out. */
export const EMP = { jam: 8 };
export const BREACH = { fuse: 2.5, radius: 140, maxDamage: 70, stun: 1.6, plantTime: 0.6 };
export const SHAPED = { fuse: 3, radius: 160, maxDamage: 80, stun: 1.8, plantTime: 1.0 };
export const SENSOR = { armTime: 1, radius: 260, scanEvery: 1.5, pingTime: 1.2, duration: 60, hitRadius: 8 };
export const DECOY = { armTime: 0.6, duration: 8, hitRadius: 8 };
/** Door camera: no marks. While you aim at it (lookHalfDeg, within lookRange) you see a narrow fixed cone
 *  (viewHalfDeg wide each side, out to range) from the camera, pointing straight into the room. */
export const DOORCAM = { plantTime: 0.5, armTime: 0.4, duration: 8, range: 520, lookRange: 420, lookHalfDeg: 18, viewHalfDeg: 11 };
export const BARRICADE = { plantTime: 1.0 };
/** Window punch: reach = how close (from your edge) the glass must be; cut = damage from climbing through broken glass. */
export const PUNCH = { reach: 24, busyTime: 0.5, cut: 8 };
/** Plasma cutter: how long the cut takes, standing still. (Reach is the same as a breaching charge's: HOLE.reach.) */
export const PLASMA = { time: 2 };
/** Morphine: heal amount, how long the injection takes, and how close a teammate must be (from your edge to theirs).
 *  faceDeg: you inject a teammate only if you're facing them, within this many degrees; otherwise yourself. */
export const MORPHINE = { heal: 50, time: 1.5, reach: 30, faceDeg: 70 };
/** Saline: stand within reach of a downed teammate's body; after `time` they get back up with `health`. */
export const SALINE = { time: 4, reach: 34, health: 40 };
export const ALARM = { armTime: 1, radius: 75, alertTime: 3, scanEvery: 0.3, duration: 90, hitRadius: 7 };

/** Armor plate: takes what it can of `amount` off the plate (changing gearLeft) and returns the damage left for health. */
export function soakPlate(gear: GearId[], gearLeft: number[], amount: number): number {
  const slot = gear.findIndex((g, i) => g === 'plate' && (gearLeft[i] ?? 0) > 0);
  if (slot < 0 || amount <= 0) return amount;
  const soak = Math.min(amount, gearLeft[slot]);
  gearLeft[slot] -= soak;
  return amount - soak;
}

/** Blindness above this (seconds left) means you see nothing past arm's reach. */
export const BLIND_THRESHOLD = 0.35;

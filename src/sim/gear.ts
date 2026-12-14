/** Grenades and gadgets: the two throwable slots in your loadout.
 *  Every number here is tuning. Change them to make a grenade stronger, longer or rarer. */

export type GrenadeId = 'frag' | 'flash' | 'smoke';
export type GadgetId = 'breach' | 'sensor' | 'decoy' | 'doorcam' | 'barricade' | 'alarm';
export type GearId = GrenadeId | GadgetId;

/** What you carry in the two throwable slots: [grenade, gadget]. */
export type Gear = [GrenadeId, GadgetId];
export const DEFAULT_GEAR: Gear = ['flash', 'breach'];

export interface GearInfo {
  id: GearId;
  name: string;
  slot: 'grenade' | 'gadget';
  count: number; // how many you get each round
  role?: 'attack' | 'defend'; // gadgets: which side gets it in attack/defend modes (Bomb Defuse, Hostage Rescue)
  blurb: string; // one line shown in the loadout picker
}

export const GEAR_LIST: GearInfo[] = [
  { id: 'frag', name: 'Frag grenade', slot: 'grenade', count: 1, blurb: 'Bounces, then explodes after 2.5s. Kills up close; walls stop the blast. Hurts teammates too.' },
  { id: 'flash', name: 'Flashbang', slot: 'grenade', count: 2, blurb: 'Pops after 1.5s. Anyone who can see it is blinded for up to 3s. Look away to shrug it off.' },
  { id: 'smoke', name: 'Smoke grenade', slot: 'grenade', count: 2, blurb: 'A thick cloud for 14s. Nobody can see into, out of or through it. Bullets still go through.' },
  { id: 'breach', name: 'Breaching charge', slot: 'gadget', count: 1, role: 'attack', blurb: 'Stick it on a door or an inside wall (stand next to one). After 2.5s it blows the door off or a hole through the wall, and stuns whoever is behind it. Outside brick walls are too thick.' },
  { id: 'sensor', name: 'Motion sensor', slot: 'gadget', count: 2, role: 'defend', blurb: 'Throw it down. Every 1.5s it marks enemies near it for your team. Enemies can shoot it.' },
  { id: 'decoy', name: 'Decoy', slot: 'gadget', count: 1, role: 'attack', blurb: 'Throw it down. It fakes bursts of gunfire for 8s so enemies look the wrong way.' },
  { id: 'doorcam', name: 'Door camera', slot: 'gadget', count: 2, role: 'attack', blurb: 'Slide it under a door (stand next to one). For 8s it marks every enemy it can see on the other side.' },
  { id: 'barricade', name: 'Barricade', slot: 'gadget', count: 2, role: 'defend', blurb: 'Board up a door (stand next to one). Nobody can open it; only a breaching charge gets through.' },
  { id: 'alarm', name: 'Trip alarm', slot: 'gadget', count: 2, role: 'defend', blurb: 'Throw it down. When an enemy walks past it, it marks them for your team for 3s. Enemies can shoot it.' },
];

export const GEAR = Object.fromEntries(GEAR_LIST.map((g) => [g.id, g])) as Record<GearId, GearInfo>;
export const GRENADES = GEAR_LIST.filter((g) => g.slot === 'grenade');
export const GADGETS = GEAR_LIST.filter((g) => g.slot === 'gadget');
export const ATTACK_GADGETS = GADGETS.filter((g) => g.role === 'attack');
export const DEFEND_GADGETS = GADGETS.filter((g) => g.role === 'defend');

/** In attack/defend modes you pick one gadget for each side: [when attacking, when defending]. */
export type RoleGadgets = [GadgetId, GadgetId];
export const DEFAULT_ROLE_GADGETS: RoleGadgets = ['breach', 'barricade'];

export function cleanRoleGadgets(attack: unknown, defend: unknown): RoleGadgets {
  const a = GEAR[attack as GearId], d = GEAR[defend as GearId];
  return [
    a && a.role === 'attack' ? (a.id as GadgetId) : DEFAULT_ROLE_GADGETS[0],
    d && d.role === 'defend' ? (d.id as GadgetId) : DEFAULT_ROLE_GADGETS[1],
  ];
}

/** Turns anything (e.g. a message from a browser) into valid gear. */
export function cleanGear(grenade: unknown, gadget: unknown): Gear {
  const a = GEAR[grenade as GearId];
  const b = GEAR[gadget as GearId];
  return [
    a && a.slot === 'grenade' ? (a.id as GrenadeId) : DEFAULT_GEAR[0],
    b && b.slot === 'gadget' ? (b.id as GadgetId) : DEFAULT_GEAR[1],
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
export const SMOKE = { fuse: 1.2, radius: 115, growTime: 1.2, duration: 14, fadeTime: 1.5, seeInside: 45 };
export const BREACH = { fuse: 2.5, radius: 140, maxDamage: 70, stun: 1.6, plantTime: 0.6 };
export const SENSOR = { armTime: 1, radius: 260, scanEvery: 1.5, pingTime: 1.2, duration: 60, hitRadius: 8 };
export const DECOY = { armTime: 0.6, duration: 8, hitRadius: 8 };
export const DOORCAM = { plantTime: 0.5, armTime: 0.4, duration: 8, range: 520, scanEvery: 0.4, pingTime: 0.6 };
export const BARRICADE = { plantTime: 1.0 };
export const ALARM = { armTime: 1, radius: 75, alertTime: 3, scanEvery: 0.3, duration: 90, hitRadius: 7 };

/** Blindness above this (seconds left) means you see nothing past arm's reach. */
export const BLIND_THRESHOLD = 0.35;

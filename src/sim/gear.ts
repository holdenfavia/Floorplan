/** Grenades and gadgets: the two throwable slots in your loadout.
 *  Every number here is tuning. Change them to make a grenade stronger, longer or rarer. */

export type GrenadeId = 'frag' | 'flash' | 'smoke';
export type GadgetId = 'breach' | 'sensor' | 'decoy';
export type GearId = GrenadeId | GadgetId;

/** What you carry in the two throwable slots: [grenade, gadget]. */
export type Gear = [GrenadeId, GadgetId];
export const DEFAULT_GEAR: Gear = ['flash', 'breach'];

export interface GearInfo {
  id: GearId;
  name: string;
  slot: 'grenade' | 'gadget';
  count: number; // how many you get each round
  blurb: string; // one line shown in the loadout picker
}

export const GEAR_LIST: GearInfo[] = [
  { id: 'frag', name: 'Frag grenade', slot: 'grenade', count: 1, blurb: 'Bounces, then explodes after 2.5s. Kills up close; walls stop the blast. Hurts teammates too.' },
  { id: 'flash', name: 'Flashbang', slot: 'grenade', count: 2, blurb: 'Pops after 1.5s. Anyone who can see it is blinded for up to 3s. Look away to shrug it off.' },
  { id: 'smoke', name: 'Smoke grenade', slot: 'grenade', count: 2, blurb: 'A thick cloud for 14s. Nobody can see into, out of or through it. Bullets still go through.' },
  { id: 'breach', name: 'Breaching charge', slot: 'gadget', count: 1, blurb: 'Stick it on a door (stand next to one). After 2.5s it blows the door off and stuns whoever is behind it.' },
  { id: 'sensor', name: 'Motion sensor', slot: 'gadget', count: 2, blurb: 'Throw it down. Every 1.5s it marks enemies near it for your team. Enemies can shoot it.' },
  { id: 'decoy', name: 'Decoy', slot: 'gadget', count: 1, blurb: 'Throw it down. It fakes bursts of gunfire for 8s so enemies look the wrong way.' },
];

export const GEAR = Object.fromEntries(GEAR_LIST.map((g) => [g.id, g])) as Record<GearId, GearInfo>;
export const GRENADES = GEAR_LIST.filter((g) => g.slot === 'grenade');
export const GADGETS = GEAR_LIST.filter((g) => g.slot === 'gadget');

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

/** Blindness above this (seconds left) means you see nothing past arm's reach. */
export const BLIND_THRESHOLD = 0.35;

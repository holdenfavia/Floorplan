import type { MapDef } from './map';

/**
 * Night maps: the lights are off. Indoors is dark except where moonlight and streetlight come in
 * through the windows; outside is dim but moonlit. At night you can only make out an enemy who is
 * (inside your normal view and):
 *  - right next to you (closeSight),
 *  - standing outside, or in the light from a window,
 *  - in anyone's flashlight beam,
 *  - holding a flashlight that's on (you see the light itself), or
 *  - firing (the muzzle flash lights them up for a moment).
 * Everyone carries a flashlight on their gun (L toggles it). On, you see far down the beam, but
 * anyone looking your way sees you coming. Off, you sneak, but you're half blind indoors.
 */
export const NIGHT = {
  closeSight: 90, // you can make out anyone this close, even in pitch dark
  beamRange: 560, // how far a flashlight reaches
  beamHalfDeg: 21, // half the width of the beam
  flashTime: 0.3, // seconds a muzzle flash lights up whoever fired
  poolDepth: 130, // how far window light reaches into the room
  poolSpread: 45, // how much wider the patch of window light gets at its far end
};

/** Time of day the host picks in the lobby. Mixed: each round is day or night at random. */
export type TimePick = 'day' | 'night' | 'mixed';
export const TIME_LIST: { id: TimePick; name: string; blurb: string }[] = [
  { id: 'day', name: 'Day', blurb: 'Lights on. You see everything in your view.' },
  { id: 'night', name: 'Night', blurb: 'Lights off. Indoors is dark except by the windows. Your gun has a flashlight (L): it lights the way but gives you away.' },
  { id: 'mixed', name: 'Mixed', blurb: 'Each round is day or night at random.' },
];
export const DEFAULT_TIME: TimePick = 'day';
export function cleanTime(t: unknown): TimePick {
  return TIME_LIST.some((x) => x.id === t) ? (t as TimePick) : DEFAULT_TIME;
}
/** Is the next round at night? */
export function nightRound(pick: TimePick, random = Math.random): boolean {
  return pick === 'night' || (pick === 'mixed' && random() < 0.5);
}

const inRect = (r: { x: number; y: number; w: number; h: number }, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/** True if (x, y) is under the open sky: outside the building, or in a walled courtyard. */
export function outdoorsAt(map: MapDef, x: number, y: number): boolean {
  if (!map.indoor.some((r) => inRect(r, x, y))) return true;
  // The courtyard is the whole yard inside the wall; buildings' rooms sit on top of it.
  const rooms = map.rooms ?? [];
  return rooms.some((r) => r.type === 'courtyard' && inRect(r, x, y))
    && !rooms.some((r) => r.type !== 'courtyard' && r.type !== 'rug' && inRect(r, x, y));
}

/** Light coming in through one window: the window's inside edge (x1,y1)-(x2,y2), and (nx, ny),
 *  the direction into the room. */
export interface WindowLight { x1: number; y1: number; x2: number; y2: number; nx: number; ny: number }

const cache = new WeakMap<MapDef, WindowLight[]>();

/** Every window with the sky on one side and a room on the other. */
export function windowLights(map: MapDef): WindowLight[] {
  let lights = cache.get(map);
  if (lights) return lights;
  lights = [];
  for (const b of map.blocks) {
    if (b.kind !== 'window') continue;
    const horiz = b.w >= b.h, cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    // Look 20 past each side of the glass.
    const before = horiz ? outdoorsAt(map, cx, b.y - 20) : outdoorsAt(map, b.x - 20, cy);
    const after = horiz ? outdoorsAt(map, cx, b.y + b.h + 20) : outdoorsAt(map, b.x + b.w + 20, cy);
    if (before === after) continue; // glass between two rooms, or a grille out to the street
    if (horiz) {
      const y = before ? b.y + b.h : b.y;
      lights.push({ x1: b.x, y1: y, x2: b.x + b.w, y2: y, nx: 0, ny: before ? 1 : -1 });
    } else {
      const x = before ? b.x + b.w : b.x;
      lights.push({ x1: x, y1: b.y, x2: x, y2: b.y + b.h, nx: before ? 1 : -1, ny: 0 });
    }
  }
  cache.set(map, lights);
  return lights;
}

/** The patch of floor a window lights: a shape that starts at the glass and widens into the room. */
export function windowPool(l: WindowLight): { x: number; y: number }[] {
  const tx = l.ny !== 0 ? 1 : 0, ty = l.nx !== 0 ? 1 : 0; // along the window
  const d = NIGHT.poolDepth, s = NIGHT.poolSpread;
  return [
    { x: l.x1, y: l.y1 },
    { x: l.x2, y: l.y2 },
    { x: l.x2 + l.nx * d + tx * s, y: l.y2 + l.ny * d + ty * s },
    { x: l.x1 + l.nx * d - tx * s, y: l.y1 + l.ny * d - ty * s },
  ];
}

/** True if (x, y) is inside a convex polygon (either winding). */
export function inConvex(poly: { x: number; y: number }[], x: number, y: number): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    if (c === 0) continue;
    if (sign === 0) sign = Math.sign(c);
    else if (Math.sign(c) !== sign) return false;
  }
  return true;
}

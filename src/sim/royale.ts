import type { MapDef } from './map';
import { ROYALE } from './modes';

/**
 * Battle royale's police cordon: a circle over the town that shrinks in phases (see ROYALE in modes.ts).
 * The server moves it; browsers get it in the objective of every snapshot and draw it.
 */
export interface Zone {
  x: number; y: number; r: number; // the cordon right now
  nx: number; ny: number; nr: number; // where this phase closes it to (drawn as the next circle)
  fx: number; fy: number; fr: number; // where this phase's shrink starts from
  phase: number; // which phase (0 = first). The last phase stays put once it has closed
  shrinkAt: number; // game time this phase starts shrinking
  doneAt: number; // game time it has finished shrinking
  dps: number; // health lost every second outside the cordon, this phase
  squads: number; // squads still in the match
  squadsTotal: number; // squads that started it
  alive: number; // players still alive
  places: number[]; // squads that are out, with the place they finished: [team, place, team, place, ...]
}

/** The cordon at the start of a match: round the whole town, with the first circle picked. */
export function newZone(map: MapDef, time: number, open: (x: number, y: number) => boolean, random = Math.random): Zone {
  const r = Math.hypot(map.width, map.height) / 2 + 40;
  const z: Zone = {
    x: map.width / 2, y: map.height / 2, r, nx: 0, ny: 0, nr: 0, fx: map.width / 2, fy: map.height / 2, fr: r,
    phase: 0, shrinkAt: 0, doneAt: 0, dps: ROYALE.phases[0].dps, squads: 0, squadsTotal: 0, alive: 0, places: [],
  };
  aim(z, map, time, open, random);
  return z;
}

/** Picks where this phase closes to: a smaller circle that fits inside the current one (and inside the town),
 *  centred somewhere you can stand. */
function aim(z: Zone, map: MapDef, time: number, open: (x: number, y: number) => boolean, random: () => number): void {
  const p = ROYALE.phases[z.phase];
  const first = Math.hypot(map.width, map.height) / 2 + 40;
  const nr = Math.round(first * p.size);
  const room = Math.max(0, z.r - nr); // how far the new centre can be from the current one
  // Keep the circle's middle well inside the town, so most of it is somewhere you can be.
  const margin = Math.min(Math.max(nr * 0.7, 250), Math.min(map.width, map.height) / 2 - 10);
  let best = { x: z.x, y: z.y };
  for (let i = 0; i < 80; i++) {
    const a = random() * Math.PI * 2, d = Math.sqrt(random()) * room;
    const x = z.x + Math.cos(a) * d, y = z.y + Math.sin(a) * d;
    if (x < margin || y < margin || x > map.width - margin || y > map.height - margin) continue;
    if (nr < 200 && !open(x, y)) continue; // the last circles end on a spot you can actually stand on
    best = { x, y };
    break;
  }
  z.fx = z.x; z.fy = z.y; z.fr = z.r;
  z.nx = Math.round(best.x); z.ny = Math.round(best.y); z.nr = nr;
  z.shrinkAt = time + p.wait;
  z.doneAt = z.shrinkAt + p.shrink;
  z.dps = p.dps;
}

/** Moves the cordon on to game time `time`: shrinking during a phase's shrink, then on to the next phase. */
export function stepZone(z: Zone, map: MapDef, time: number, open: (x: number, y: number) => boolean, random = Math.random): void {
  if (time >= z.doneAt) {
    z.x = z.nx; z.y = z.ny; z.r = z.nr;
    if (z.phase < ROYALE.phases.length - 1) { z.phase++; aim(z, map, time, open, random); }
    return;
  }
  if (time < z.shrinkAt) return;
  const t = (time - z.shrinkAt) / (z.doneAt - z.shrinkAt);
  z.x = z.fx + (z.nx - z.fx) * t;
  z.y = z.fy + (z.ny - z.fy) * t;
  z.r = z.fr + (z.nr - z.fr) * t;
}

/** Is (x, y) outside the cordon? */
export function outsideZone(z: Zone, x: number, y: number): boolean {
  return Math.hypot(x - z.x, y - z.y) > z.r;
}

/** "1:05" */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

import { generateApartment } from './apartmentgen';
import { generateBank } from './bankgen';
import { generateCompound } from './compoundgen';
import { generateHouse } from './housegen';
import type { EnvId, MapDef } from './map';
import { generateOffice } from './officegen';
import { generateWarehouse } from './warehousegen';
import { NORMAL_SIZE, type SizeScale } from './genkit';

/**
 * The kinds of places a match can be played in. Each one has its own random generator, so every
 * round is a new layout. The host picks one in the lobby, or "Random" to rotate through them all.
 */

/** 'custom': a map someone drew in the map editor (the lobby keeps its share code). */
export type MapPick = EnvId | 'random' | 'custom';

export interface EnvInfo { id: EnvId; name: string; blurb: string }

export const ENV_LIST: EnvInfo[] = [
  { id: 'house', name: 'House', blurb: 'A family home with a yard: living room, kitchen, a hallway of bedrooms.' },
  { id: 'bank', name: 'Bank', blurb: 'A lobby with a teller counter, back offices, and a vault you can only get into through its door.' },
  { id: 'office', name: 'Office', blurb: 'One floor of an office tower: cubicle mazes, glass meeting rooms and a long hallway.' },
  { id: 'warehouse', name: 'Warehouse', blurb: 'Tall shelving rows, forklifts and pallets, loading bays, and an office up on a catwalk.' },
  { id: 'apartment', name: 'Apartments', blurb: 'A narrow shared hallway lined with small flats. Lots and lots of doors.' },
  { id: 'compound', name: 'Compound', blurb: 'A high mud-brick wall with two gates, a courtyard, and flat-roofed buildings you can breach into.' },
];

export const ENVS = Object.fromEntries(ENV_LIST.map((e) => [e.id, e])) as Record<EnvId, EnvInfo>;
export const DEFAULT_PICK: MapPick = 'random';

export function cleanPick(p: unknown): MapPick {
  return p === 'random' || p === 'custom' || ENVS[p as EnvId] ? (p as MapPick) : DEFAULT_PICK;
}

/** Map size, picked by the host in the lobby. Bigger maps have more rooms, not bigger walls. */
export type MapSize = 'tiny' | 'small' | 'average' | 'large' | 'gigantic';
export interface SizeInfo { id: MapSize; name: string; blurb: string; scale: SizeScale }
export const SIZE_LIST: SizeInfo[] = [
  { id: 'tiny', name: 'Tiny', blurb: 'A cramped little building. Contact in seconds.', scale: { len: 0.6, depth: 0.8, yard: 0.6 } },
  { id: 'small', name: 'Small', blurb: 'A bit smaller than usual, with fewer rooms to clear.', scale: { len: 0.8, depth: 0.9, yard: 0.8 } },
  { id: 'average', name: 'Average', blurb: 'The normal size.', scale: NORMAL_SIZE },
  { id: 'large', name: 'Large', blurb: 'A longer building with more rooms to clear.', scale: { len: 1.35, depth: 1.15, yard: 1.15 } },
  { id: 'gigantic', name: 'Gigantic', blurb: 'A huge building with lots of rooms. Good for big lobbies.', scale: { len: 1.8, depth: 1.35, yard: 1.3 } },
];
export const SIZES = Object.fromEntries(SIZE_LIST.map((s) => [s.id, s])) as Record<MapSize, SizeInfo>;
export const DEFAULT_SIZE: MapSize = 'average';
export function cleanSize(s: unknown): MapSize {
  return SIZES[s as MapSize] ? (s as MapSize) : DEFAULT_SIZE;
}

const GENERATORS: Record<EnvId, (seed: number, size: SizeScale) => MapDef> = {
  house: (seed, size) => generateHouse(seed, { size }),
  bank: generateBank,
  office: generateOffice,
  warehouse: generateWarehouse,
  apartment: generateApartment,
  compound: generateCompound,
};

/** Builds a map of this kind from a seed. The same seed always gives the same map. */
export function generateMap(env: EnvId, seed: number, size: MapSize = DEFAULT_SIZE): MapDef {
  try {
    return GENERATORS[env](seed, SIZES[size].scale);
  } catch (e) {
    if (size === DEFAULT_SIZE) throw e;
    return GENERATORS[env](seed, NORMAL_SIZE); // never leave a lobby without a map
  }
}

/** Which kind of place the next round is in. Random: any kind except the one just played. */
export function nextEnv(pick: MapPick, last: EnvId | null, random = Math.random): EnvId {
  if (pick !== 'random' && pick !== 'custom') return pick;
  const choices = ENV_LIST.map((e) => e.id).filter((id) => id !== last);
  return choices[Math.floor(random() * choices.length)];
}

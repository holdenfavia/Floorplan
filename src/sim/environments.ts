import { generateApartment } from './apartmentgen';
import { generateBank } from './bankgen';
import { generateCompound } from './compoundgen';
import { generateEmbassy } from './embassygen';
import { generateShip } from './shipgen';
import { generateSubway } from './subwaygen';
import { generatePrison } from './prisongen';
import { generateMansion } from './mansiongen';
import { generateCartel } from './cartelgen';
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
  { id: 'embassy', name: 'Embassy', blurb: 'A walled garden round a grand lobby with a balcony, office wings, and a records room only its door gets you into.' },
  { id: 'ship', name: 'Cargo ship', blurb: 'Tight steel corridors, a maze of containers on deck, and the bridge looking out over it all. No wall on board can be breached.' },
  { id: 'subway', name: 'Subway station', blurb: 'Two platforms with a train car you can walk through, turnstiles at each end, and maintenance tunnels behind the walls.' },
  { id: 'prison', name: 'Prison block', blurb: 'Two tiers of barred cells round a dayroom, a fenced exercise yard and a guard tower.' },
  { id: 'mansion', name: 'Mansion', blurb: 'A grand foyer with a double staircase, a library, a stone wine cellar, and a pool house out back.' },
  { id: 'cartel', name: 'Cartel safe house', blurb: 'A concrete safe house in a jungle clearing, with open-sided refinery sheds full of tables and drums all round it.' },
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
  { id: 'tiny', name: 'Tiny', blurb: 'A cramped little building. Contact in seconds.', scale: { len: 0.5, depth: 0.75, yard: 0.5 } },
  { id: 'small', name: 'Small', blurb: 'A bit smaller than usual, with fewer rooms to clear.', scale: { len: 0.7, depth: 0.85, yard: 0.7 } },
  { id: 'average', name: 'Average', blurb: 'The normal size.', scale: { len: 0.88, depth: 0.93, yard: 0.85 } },
  { id: 'large', name: 'Large', blurb: 'A longer building with more rooms to clear.', scale: { len: 1.15, depth: 1.05, yard: 1 } },
  { id: 'gigantic', name: 'Gigantic', blurb: 'A huge building with lots of rooms. Good for big lobbies.', scale: { len: 1.55, depth: 1.2, yard: 1.1 } },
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
  embassy: generateEmbassy,
  ship: generateShip,
  subway: generateSubway,
  prison: generatePrison,
  mansion: generateMansion,
  cartel: generateCartel,
} as Record<EnvId, (seed: number, size: SizeScale) => MapDef>;

/** Builds a map of this kind from a seed. The same seed always gives the same map. */
export function generateMap(env: EnvId, seed: number, size: MapSize = DEFAULT_SIZE): MapDef {
  try {
    return GENERATORS[env](seed, SIZES[size].scale);
  } catch {
    return GENERATORS[env](seed, NORMAL_SIZE); // never leave a lobby without a map
  }
}

/** Which kind of place the next round is in. Random: any kind except the one just played. */
export function nextEnv(pick: MapPick, last: EnvId | null, random = Math.random): EnvId {
  if (pick !== 'random' && pick !== 'custom') return pick;
  const choices = ENV_LIST.map((e) => e.id).filter((id) => id !== last);
  return choices[Math.floor(random() * choices.length)];
}

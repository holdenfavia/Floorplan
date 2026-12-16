import type { Rect } from './types';

/** wall: blocks movement, bullets and vision. crate: tall furniture or objects, same rules as a wall.
 *  low: waist-high cover, blocks movement only (you can see and shoot over it).
 *  window: glass in an outside wall, blocks movement only (you can see and shoot through it). */
export type BlockKind = 'wall' | 'crate' | 'low' | 'window';
/** name says what the block is ("bed", "fridge", "car"...) so the renderer can draw it nicely.
 *  breakable: a thin inside wall that a breaching charge can blow a hole through (see breach.ts).
 *  exterior: a building's outside wall. Only a shaped charge can blow a hole through it.
 *  id: where the block is in the map as it was made (Game.setMap stamps it on): names wooden cover that can break. */
export interface Block extends Rect { kind: BlockKind; name?: string; breakable?: boolean; exterior?: boolean; id?: number }
export interface DoorDef extends Rect { startsOpen: boolean }
export interface Spawn { x: number; y: number; angle: number }

export type RoomType = 'living' | 'kitchen' | 'bedroom' | 'bathroom' | 'study' | 'hallway' | 'concrete'
  // Bank, office, warehouse and apartment rooms:
  | 'lobby' | 'vault' | 'office' | 'meeting' | 'cubicles' | 'breakroom' | 'warehouse' | 'catwalk' | 'stairwell'
  // Walled compound: the open yard inside the wall, a storeroom, and rugs (drawn over room floors).
  | 'courtyard' | 'storeroom' | 'rug'
  // Embassy, cargo ship, subway, prison, mansion and cartel safe house rooms:
  | 'records' | 'cabin' | 'bridge' | 'engine' | 'platform' | 'track' | 'traincar' | 'tunnel'
  | 'dayroom' | 'cell' | 'guard' | 'library' | 'cellar' | 'pool' | 'lab';

/** Which kind of place a map is. Each has its own generator (see environments.ts). */
export type EnvId = 'house' | 'bank' | 'office' | 'warehouse' | 'apartment' | 'compound'
  | 'embassy' | 'ship' | 'subway' | 'prison' | 'mansion' | 'cartel';
/** The floor area of one room, inside its walls. */
export interface Room extends Rect { type: RoomType }

/** Training range ground: painted under everything else, in order. */
export type GroundKind = 'grass' | 'mown' | 'path' | 'gravel' | 'concrete' | 'dirt';
export interface Ground extends Rect { kind: GroundKind }
/** Words painted on the ground, e.g. "25 m" on the firing range. */
export interface Label { x: number; y: number; text: string; size?: number }
/** A wooden signpost: boards stacked on one post, each pointing somewhere ("Armory", arrow up-right).
 *  dir is the compass way the arrow points: n, ne, e, se, s, sw, w, nw. */
export type SignDir = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
export interface Sign { x: number; y: number; boards: { text: string; dir: SignDir }[] }

export interface MapDef {
  seed?: number; // generated maps: the same seed always makes the same house
  env?: EnvId; // generated maps: house, bank, office... (decides floors and outside ground)
  width: number;
  height: number;
  indoor: Rect[]; // drawn with a different floor colour
  rooms?: Room[]; // generated maps: each room's floor, for drawing different floors
  blocks: Block[];
  doors: DoorDef[];
  spawns: Spawn[]; // one per team
  outdoor?: 'yard' | 'grass' | 'street' | 'ledge' | 'sand' | 'water' | 'rock' | 'jungle'; // what the ground outside looks like (default: concrete yard)
  ground?: Ground[]; // training range: grass, paths, gravel...
  entries?: { x: number; y: number }[]; // where Last Stand bots come in (default: anywhere round the map's edge)
  labels?: Label[];
  signs?: Sign[]; // training range: signposts to each area
  plywood?: Rect[]; // shoot houses (training range): plywood walls, doors and furniture on a dirt floor
  night?: boolean; // lights off: see night.ts
}

/** Rooms that game modes can use for bomb sites, the hostage and defenders: not hallways or stairwells,
 *  and not a room a team spawns in. */
export function objectiveRooms(map: MapDef): Room[] {
  const spawnIn = (r: Room) => map.spawns.some((s) => s.x >= r.x && s.x <= r.x + r.w && s.y >= r.y && s.y <= r.y + r.h);
  return (map.rooms ?? []).filter((r) => r.type !== 'hallway' && r.type !== 'stairwell' && r.type !== 'catwalk' && r.type !== 'courtyard' && r.type !== 'rug'
    && r.type !== 'track' && r.type !== 'tunnel' && r.type !== 'pool' && !spawnIn(r));
}

/** True if this kind of block stops vision and bullets. */
export function blocksSight(kind: BlockKind): boolean {
  return kind === 'wall' || kind === 'crate';
}

// Helpers so the layout below reads like a floor plan.
const wall = (x0: number, y0: number, x1: number, y1: number): Block => ({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, kind: 'wall' });
const box = (cx: number, cy: number, w: number, h: number, kind: BlockKind = 'crate'): Block => ({ x: cx - w / 2, y: cy - h / 2, w, h, kind });
const door = (cx: number, cy: number, w: number, h: number): DoorDef => ({ x: cx - w / 2, y: cy - h / 2, w, h, startsOpen: false });

/** The test building. Point-symmetric around the centre (800, 500) so both teams get the same map. */
export const TEST_MAP: MapDef = {
  width: 1600,
  height: 1000,
  indoor: [{ x: 500, y: 220, w: 600, h: 560 }],
  blocks: [
    // Outer walls
    wall(0, 0, 1600, 24), wall(0, 976, 1600, 1000), wall(0, 24, 24, 976), wall(1576, 24, 1600, 976),
    // Building (x 500-1100, y 220-780) with gaps for doors and doorways
    wall(500, 220, 516, 560), wall(500, 640, 516, 780), // west wall, door at y 560-640
    wall(1084, 220, 1100, 360), wall(1084, 440, 1100, 780), // east wall, door at y 360-440
    wall(516, 220, 620, 236), wall(690, 220, 1084, 236), // north wall, open doorway x 620-690
    wall(516, 764, 910, 780), wall(980, 764, 1084, 780), // south wall, open doorway x 910-980
    wall(792, 236, 808, 460), wall(792, 540, 808, 764), // middle wall, door at y 460-540
    // Cover outside
    box(260, 330, 60, 60), box(1340, 670, 60, 60),
    box(300, 720, 60, 60), box(1300, 280, 60, 60),
    box(420, 500, 50, 50), box(1180, 500, 50, 50),
    box(800, 120, 160, 30), box(800, 880, 160, 30),
    box(140, 300, 40, 120, 'wall'), box(1460, 700, 40, 120, 'wall'),
    // Low counters inside
    box(650, 330, 120, 24, 'low'), box(950, 670, 120, 24, 'low'),
  ],
  doors: [door(508, 600, 16, 80), door(1092, 400, 16, 80), door(800, 500, 16, 80)],
  spawns: [
    { x: 110, y: 500, angle: 0 }, // Blue
    { x: 1490, y: 500, angle: Math.PI }, // Orange
  ],
};

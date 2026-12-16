import { generateMap } from './environments';
import { BORDER, Rng } from './genkit';
import type { Block, EnvId, Ground, GroundKind, MapDef, Spawn } from './map';

/**
 * Battle royale: a whole town in one map. It's a grid of lots, each holding one of the normal map
 * generators' buildings (at Tiny size, yard and all), with asphalt streets between them and parked cars,
 * dumpsters and barriers on the streets for cover. Every match is a new random town.
 *
 *   grass edge
 *   +--------+ street +--------+ street +--------+
 *   | house  |        |  bank  |        | prison |
 *   +--------+        +--------+        +--------+
 *     street            street            street
 *   +--------+        +--------+        +--------+
 *   | ...    |        |  ...   |        |  ...   |
 *
 * Each building keeps its own yard props, fences and outer walls; only the wall round its old map is taken away.
 * The spawns are the buildings' own yard spawns (two per lot), so squads start spread round the town.
 */

export const TOWN = {
  cols: 3,
  rows: 3,
  street: 220, // width of the streets between lots
  edge: 160, // grass between the outer lots and the town's wall
};

/** The buildings a town is made of. Office, cargo ship and subway are whole worlds of their own (a tower floor,
 *  open water, underground), so they don't sit in a street. */
export const TOWN_KINDS: EnvId[] = ['house', 'bank', 'warehouse', 'apartment', 'compound', 'embassy', 'prison', 'mansion', 'cartel'];

/** What the ground of each kind of lot looks like. */
const LOT_GROUND: Record<string, GroundKind> = {
  house: 'mown', mansion: 'mown', bank: 'concrete', apartment: 'concrete', embassy: 'concrete',
  warehouse: 'gravel', prison: 'gravel', compound: 'dirt', cartel: 'dirt',
};

/** True for the four walls generators put round the whole of their map. */
function isOuterWall(b: Block, m: MapDef): boolean {
  if (b.kind !== 'wall') return false;
  const top = b.x === 0 && b.y === 0 && b.w === m.width && b.h === BORDER;
  const bottom = b.x === 0 && b.y === m.height - BORDER && b.w === m.width && b.h === BORDER;
  const left = b.x === 0 && b.w === BORDER && b.h >= m.height - BORDER * 2 && b.y <= BORDER;
  const right = b.x === m.width - BORDER && b.w === BORDER && b.h >= m.height - BORDER * 2 && b.y <= BORDER;
  return top || bottom || left || right;
}

/** Builds a town from a seed. The same seed always gives the same town. */
export function generateTown(seed: number): MapDef {
  const rng = new Rng(seed);
  const { cols, rows, street, edge } = TOWN;
  const kinds = rng.shuffle([...TOWN_KINDS]);
  while (kinds.length < cols * rows) kinds.push(rng.pick(TOWN_KINDS));
  const parts = kinds.slice(0, cols * rows).map((env, i) => ({ env, map: generateMap(env, (seed + (i + 1) * 104729) >>> 0, 'tiny') }));

  // Each lot is the building's old map without its outer wall.
  const inner = (m: MapDef) => ({ w: m.width - BORDER * 2, h: m.height - BORDER * 2 });
  const colW = Array.from({ length: cols }, (_, c) => Math.max(...parts.filter((_, i) => i % cols === c).map((p) => inner(p.map).w)));
  const rowH = Array.from({ length: rows }, (_, r) => Math.max(...parts.filter((_, i) => Math.floor(i / cols) === r).map((p) => inner(p.map).h)));
  const colX: number[] = [], rowY: number[] = [];
  let x = BORDER + edge;
  for (let c = 0; c < cols; c++) { colX.push(x); x += colW[c] + street; }
  let y = BORDER + edge;
  for (let r = 0; r < rows; r++) { rowY.push(y); y += rowH[r] + street; }
  const width = x - street + edge + BORDER, height = y - street + edge + BORDER;

  const blocks: Block[] = [];
  const map: MapDef = {
    seed, width, height, outdoor: 'grass',
    indoor: [], rooms: [], blocks, doors: [], spawns: [], ground: [],
  };
  const ground: Ground[] = [];

  // Streets first (painted under the lots), running the whole length of the town.
  for (let c = 0; c < cols - 1; c++) ground.push({ kind: 'asphalt', x: colX[c] + colW[c], y: BORDER + edge * 0.5, w: street, h: height - BORDER * 2 - edge });
  for (let r = 0; r < rows - 1; r++) ground.push({ kind: 'asphalt', x: BORDER + edge * 0.5, y: rowY[r] + rowH[r], w: width - BORDER * 2 - edge, h: street });

  const spawns: Spawn[] = [];
  parts.forEach(({ env, map: m }, i) => {
    const c = i % cols, r = Math.floor(i / cols);
    const { w, h } = inner(m);
    // Centred in its lot; dx, dy move the old map's corner (its outer wall's outside) to where it goes.
    const dx = Math.round(colX[c] + (colW[c] - w) / 2) - BORDER, dy = Math.round(rowY[r] + (rowH[r] - h) / 2) - BORDER;
    ground.push({ kind: LOT_GROUND[env] ?? 'concrete', x: colX[c], y: rowY[r], w: colW[c], h: rowH[r] });
    for (const b of m.blocks) {
      if (isOuterWall(b, m)) continue;
      const { id: _id, ...rest } = b;
      blocks.push({ ...rest, x: b.x + dx, y: b.y + dy });
    }
    for (const d of m.doors) map.doors.push({ ...d, x: d.x + dx, y: d.y + dy });
    for (const q of m.indoor) map.indoor.push({ ...q, x: q.x + dx, y: q.y + dy });
    for (const q of m.rooms ?? []) map.rooms!.push({ ...q, env, x: q.x + dx, y: q.y + dy });
    for (const s of m.spawns) spawns.push({ x: s.x + dx, y: s.y + dy, angle: Math.atan2(height / 2 - (s.y + dy), width / 2 - (s.x + dx)) });
  });

  // Cover on the streets: parked cars along the kerbs, and a few dumpsters and barriers.
  const streets = ground.filter((g) => g.kind === 'asphalt');
  const lots = ground.filter((g) => g.kind !== 'asphalt');
  const clear = (b: Block) => !blocks.some((o) => b.x < o.x + o.w + 40 && o.x < b.x + b.w + 40 && b.y < o.y + o.h + 40 && o.y < b.y + b.h + 40)
    && !lots.some((l) => b.x < l.x + l.w && l.x < b.x + b.w && b.y < l.y + l.h && l.y < b.y + b.h)
    && !spawns.some((s) => Math.abs(s.x - (b.x + b.w / 2)) < 120 && Math.abs(s.y - (b.y + b.h / 2)) < 120);
  for (const s of streets) {
    const along = s.h > s.w; // a street running north-south
    const length = along ? s.h : s.w;
    const count = Math.round(length / 420);
    for (let i = 0; i < count; i++) {
      for (let tries = 0; tries < 8; tries++) {
        const t = rng.float(60, length - 200);
        const kerb = rng.chance(0.5) ? 22 : (along ? s.w : s.h) - 22; // parked along one kerb or the other
        const roll = rng.next();
        const [name, kind, long, short] = roll < 0.62 ? ['car', 'crate', 130, 60] as const
          : roll < 0.82 ? ['dumpster', 'crate', 90, 50] as const : ['barrier', 'low', 130, 26] as const;
        const b: Block = along
          ? { name, kind, w: short, h: long, x: Math.round(s.x + kerb - (kerb < s.w / 2 ? 0 : short)), y: Math.round(s.y + t) }
          : { name, kind, w: long, h: short, x: Math.round(s.x + t), y: Math.round(s.y + kerb - (kerb < s.h / 2 ? 0 : short)) };
        if (clear(b)) { blocks.push(b); break; }
      }
    }
  }

  blocks.push(
    { x: 0, y: 0, w: width, h: BORDER, kind: 'wall' }, { x: 0, y: height - BORDER, w: width, h: BORDER, kind: 'wall' },
    { x: 0, y: BORDER, w: BORDER, h: height - BORDER * 2, kind: 'wall' }, { x: width - BORDER, y: BORDER, w: BORDER, h: height - BORDER * 2, kind: 'wall' },
  );
  map.ground = ground;
  map.spawns = spawns;
  return map;
}

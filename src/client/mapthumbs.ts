import { drawMapPreview } from './art';
import { generateMap, type MapSize } from '../sim/environments';
import { mapFromCode } from '../sim/custommap';
import type { EnvId, MapDef } from '../sim/map';

/** Pictures for the lobby's map cards: one example map of each kind, drawn with the real map art
 *  at the lobby's map size. Drawn one at a time in the background, and kept, so the lobby never stalls. */

const SEED = 4242; // the same example every time
const cache = new Map<string, MapDef>(); // "bank:average" or "custom:FP1-..." -> map
const queue: (() => void)[] = [];
let busy = false;

function pump(): void {
  if (busy) return;
  const job = queue.shift();
  if (!job) return;
  busy = true;
  setTimeout(() => { try { job(); } finally { busy = false; pump(); } }, 0);
}

function sizeCanvas(canvas: HTMLCanvasElement): boolean {
  const r = canvas.getBoundingClientRect();
  if (!r.width || !r.height) return false; // not on screen yet
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
  if (canvas.width === w && canvas.height === h && canvas.dataset.drawn === canvas.dataset.want) return false; // already showing it
  canvas.width = w;
  canvas.height = h;
  return true;
}

/** Shows a kind of map (at a size; a mission passes its own seed), or a custom map from its share code, on a card's canvas. */
export function showThumb(canvas: HTMLCanvasElement, what: { env: EnvId; size: MapSize; seed?: number } | { code: string }): void {
  const key = 'code' in what ? `custom:${what.code}` : `${what.env}:${what.size}:${what.seed ?? SEED}`;
  canvas.dataset.want = key;
  queue.push(() => {
    if (canvas.dataset.want !== key || !sizeCanvas(canvas)) return;
    let map = cache.get(key);
    if (!map) {
      if ('code' in what) {
        const made = mapFromCode(what.code);
        if (typeof made === 'string') return;
        map = made.map;
      } else map = generateMap(what.env, what.seed ?? SEED, what.size);
      cache.set(key, map);
    }
    drawMapPreview(canvas, map);
    canvas.dataset.drawn = key;
  });
  pump();
}

/** The custom card goes back to its plain look when no custom map is picked. */
export function clearThumb(canvas: HTMLCanvasElement): void {
  canvas.dataset.want = canvas.dataset.drawn = '';
  canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
}

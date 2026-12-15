/**
 * The part of the world being painted right now. The map is painted in tiles (art.ts), and most of
 * a big map lies outside any one tile, so painting skips the specks, tufts and blocks that would land
 * off it. Random sequences are still drawn in full, so every tile looks exactly as before.
 * null: paint everything.
 */
export let paintArea: { x1: number; y1: number; x2: number; y2: number } | null = null;

export function setPaintArea(area: typeof paintArea): void {
  paintArea = area;
}

/** True if a thing at (x, y), up to `pad` across, could show in the area being painted. */
export function inPaintArea(x: number, y: number, pad = 4): boolean {
  const a = paintArea;
  return !a || (x > a.x1 - pad && x < a.x2 + pad && y > a.y1 - pad && y < a.y2 + pad);
}

/** True if a rectangle, grown by `pad` on every side, overlaps the area being painted. */
export function rectInPaintArea(r: { x: number; y: number; w: number; h: number }, pad: number): boolean {
  const a = paintArea;
  return !a || (r.x - pad < a.x2 && r.x + r.w + pad > a.x1 && r.y - pad < a.y2 && r.y + r.h + pad > a.y1);
}

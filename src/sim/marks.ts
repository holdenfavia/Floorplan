/** Pings and quick callouts: mark a spot, a door or an enemy for your team without typing.
 *  Shared rules for the server (checking and passing marks on) and the client (drawing them). */

export type MarkKind = 'spot' | 'enemy' | 'door';
export const MARK_KINDS: MarkKind[] = ['spot', 'enemy', 'door'];

/** The quick callout wheel, clockwise from the top. here: the mark goes where you pointed;
 *  otherwise it goes where you're standing ("Clear", "Need help" are about you). */
export interface Callout { text: string; kind: MarkKind; here: boolean }
export const CALLOUTS: Callout[] = [
  { text: 'Enemy here', kind: 'enemy', here: true },
  { text: 'Go here', kind: 'spot', here: true },
  { text: 'Stack up', kind: 'door', here: true },
  { text: 'Breaching', kind: 'door', here: true },
  { text: 'Clear', kind: 'spot', here: false },
  { text: 'Need help', kind: 'spot', here: false },
  { text: 'Hold here', kind: 'spot', here: true },
  { text: 'Watch here', kind: 'spot', here: true },
];

/** One mark on your team's screens. call: index into CALLOUTS, or -1 for a plain ping. */
export interface Mark { id: number; by: number; name: string; x: number; y: number; kind: MarkKind; call: number }

/** How long a mark stays up, in seconds. Enemy marks are short: they don't follow the enemy. */
export function markLife(m: Pick<Mark, 'kind' | 'call'>): number {
  if (m.kind === 'enemy') return 5;
  if (m.call >= 0) return 8;
  return m.kind === 'door' ? 10 : 8;
}

/** Each player keeps at most this many marks up; a new one replaces their oldest. */
export const MARKS_PER_PLAYER = 3;

/** How close (world units) your pointer must be to an enemy or a door to mark it instead of the floor. */
export const SNAP_ENEMY = 40;
export const SNAP_DOOR = 44;

/** Checks a mark a browser sent. Returns null if it makes no sense. The point is kept on the map. */
export function cleanMark(raw: { x?: unknown; y?: unknown; kind?: unknown; call?: unknown }, width: number, height: number): { x: number; y: number; kind: MarkKind; call: number } | null {
  const x = Number(raw.x), y = Number(raw.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const kind = MARK_KINDS.includes(raw.kind as MarkKind) ? raw.kind as MarkKind : 'spot';
  const c = Number(raw.call ?? -1);
  const call = Number.isInteger(c) && c >= 0 && c < CALLOUTS.length ? c : -1;
  return { x: Math.min(Math.max(x, 0), width), y: Math.min(Math.max(y, 0), height), kind: call >= 0 ? CALLOUTS[call].kind : kind, call };
}

/** Spam limit: a few marks back to back, then one more per second. */
export class MarkLimiter {
  private tokens = 4;
  private last = 0;
  take(now: number): boolean {
    this.tokens = Math.min(4, this.tokens + (now - this.last) / 1);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

/** What a plain ping lands on: an enemy you can see, else a door, else the floor. */
export function pickTarget(
  point: { x: number; y: number },
  enemies: { x: number; y: number }[],
  doors: { x: number; y: number; w: number; h: number }[],
): { x: number; y: number; kind: MarkKind } {
  let best: { x: number; y: number } | null = null, bestD = SNAP_ENEMY;
  for (const e of enemies) {
    const d = Math.hypot(e.x - point.x, e.y - point.y);
    if (d < bestD) { best = e; bestD = d; }
  }
  if (best) return { x: best.x, y: best.y, kind: 'enemy' };
  let door: { x: number; y: number } | null = null, doorD = SNAP_DOOR;
  for (const d of doors) {
    const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
    // Distance to the door's rectangle, so long doors snap from anywhere along them.
    const dx = Math.max(Math.abs(point.x - cx) - d.w / 2, 0), dy = Math.max(Math.abs(point.y - cy) - d.h / 2, 0);
    const dist = Math.hypot(dx, dy);
    if (dist < doorD) { door = { x: cx, y: cy }; doorD = dist; }
  }
  if (door) return { ...door, kind: 'door' };
  return { x: point.x, y: point.y, kind: 'spot' };
}

/** Which wheel slot a pointer offset picks (clockwise from the top), or -1 inside the dead zone (cancel). */
export function wheelSlot(dx: number, dy: number, deadZone = 22): number {
  if (Math.hypot(dx, dy) < deadZone) return -1;
  const n = CALLOUTS.length;
  const a = Math.atan2(dx, -dy); // 0 = up, clockwise positive
  return ((Math.round(a / (2 * Math.PI / n)) % n) + n) % n;
}

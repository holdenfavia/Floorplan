/** Aim assist ("lock-on"): pulls your aim onto an enemy you can see when your crosshair is close to them,
 *  then keeps following them as they move. Each gun has its own cone and strength (see weapons.ts).
 *  Runs on your own computer, before your aim is sent to the server. The server only sends enemies you can
 *  actually see, so it can never lock onto someone behind a wall. */
import { PLAYER } from './tuning';
import type { Weapon } from './weapons';

export interface AssistTarget { id: number; x: number; y: number }

export interface AssistResult {
  angle: number; // where to aim after the pull
  targetId: number; // who we're pulling toward, or -1
  pull: number; // 0..1, how hard we're pulling right now
  distance: number; // distance to the target (for the crosshair), or -1
}

/** Lock-on never reaches past this, even for long guns, so it can't find enemies at the edge of the screen. */
export const ASSIST_MAX_RANGE = 1100;

/** Setting multipliers: [cone, strength]. */
export const ASSIST_LEVELS = { off: [0, 0], low: [0.7, 0.6], normal: [1, 1], strong: [1.3, 1.25] } as const;
export type AssistLevel = keyof typeof ASSIST_LEVELS;

const angleDiff = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Finds the best target and how hard to pull toward it. `rawAngle` is where your mouse or stick points. */
export function findAssist(rawAngle: number, me: { x: number; y: number }, targets: AssistTarget[], w: Weapon, level: AssistLevel = 'normal'): AssistResult {
  const [coneScale, strengthScale] = ASSIST_LEVELS[level];
  const strength = Math.min(1, w.assistStrength * strengthScale);
  const none: AssistResult = { angle: rawAngle, targetId: -1, pull: 0, distance: -1 };
  if (strength <= 0 || coneScale <= 0) return none;
  const range = Math.min(w.maxRange, ASSIST_MAX_RANGE);
  let best: { t: AssistTarget; gap: number; cone: number; dist: number } | null = null;
  for (const t of targets) {
    const dist = Math.hypot(t.x - me.x, t.y - me.y);
    if (dist < 1 || dist > range) continue;
    // A close enemy is a bigger target, so the cone grows by the angle their body covers.
    const cone = (w.assistConeDeg * coneScale * Math.PI) / 180 + Math.atan2(PLAYER.radius, dist);
    const gap = angleDiff(rawAngle, Math.atan2(t.y - me.y, t.x - me.x));
    if (Math.abs(gap) > cone) continue;
    if (!best || Math.abs(gap) / cone < Math.abs(best.gap) / best.cone) best = { t, gap, cone, dist };
  }
  if (!best) return none;
  // Full pull in the middle 60% of the cone, fading to nothing at its edge so the aim never jumps.
  const edge = Math.min(1, (best.cone - Math.abs(best.gap)) / (best.cone * 0.4));
  const pull = strength * edge;
  return { angle: rawAngle + best.gap * pull, targetId: best.t.id, pull, distance: best.dist };
}

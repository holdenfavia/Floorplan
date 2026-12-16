import { Rng } from './genkit';
import type { MapSize } from './environments';
import type { EnvId } from './map';

/**
 * Daily missions: every day there are three new co-op missions against bots, the same for everyone.
 * Everything about a mission (the place, the objectives, the twists, the side goals for stars) comes
 * from the day and the mission's number, so every browser and the server work out the same three.
 *
 * Nothing in here touches the game; missions.ts runs a mission, the home screen shows the plans.
 */

/** What you have to do. */
export type TaskKind = 'hostage' | 'intel' | 'target' | 'cache' | 'bomb' | 'clear';
/** Something that makes a mission harder. */
export type Twist = 'night' | 'alarm' | 'nogear' | 'heavy' | 'clock';
/** Optional goals: each one you meet is a star (finishing the mission is the first star). */
export type SideGoal = 'nodown' | 'fast' | 'quiet' | 'nogear' | 'allout';

export interface MissionPlan {
  id: string; // "2026-12-16/0": the day and the mission's number
  day: string;
  index: number; // 0, 1, 2 (easy, normal, hard)
  name: string; // "Operation Grey Lantern"
  tier: 1 | 2 | 3;
  env: EnvId;
  size: MapSize;
  seed: number; // the map, and where everything goes in it
  tasks: TaskKind[];
  twists: Twist[];
  goals: SideGoal[]; // two of them
  guards: number; // how many enemies are in the building at the start
  par: number; // seconds: finish faster than this for the "fast" star
  timeLimit: number; // seconds, with the clock twist (0 = no limit)
  bombFuse: number; // seconds, if there's a bomb to defuse
}

export const TASKS: Record<TaskKind, { name: string; brief: string }> = {
  hostage: { name: 'Rescue the hostage', brief: 'Find the hostage and walk them out to the exfil.' },
  intel: { name: 'Grab the intel', brief: 'Find the laptop and hold E to download the files.' },
  target: { name: 'Take out the target', brief: 'A wanted man is hiding in a marked room. He has bodyguards.' },
  cache: { name: 'Destroy the weapons cache', brief: 'Hold E on the crates to set a charge, then get clear.' },
  bomb: { name: 'Defuse the bomb', brief: 'A bomb is ticking somewhere inside. Hold E on it to defuse it in time.' },
  clear: { name: 'Clear the building', brief: 'Take out every enemy inside.' },
};

export const TWISTS: Record<Twist, { name: string; brief: string }> = {
  night: { name: 'Night', brief: 'Lights out. Use your flashlight (L).' },
  alarm: { name: 'Alarm', brief: 'If a guard spots you, they call for backup.' },
  nogear: { name: 'No gear', brief: 'No grenades or gadgets on this one.' },
  heavy: { name: 'Heavy resistance', brief: 'Sharper enemies with bigger guns.' },
  clock: { name: 'Against the clock', brief: 'Finish before time runs out.' },
};

export const GOALS: Record<SideGoal, string> = {
  nodown: 'Nobody goes down',
  fast: 'Finish fast',
  quiet: "Don't set off the alarm",
  nogear: 'No grenades or gadgets',
  allout: 'Take out every enemy',
};

export const TIERS = ['', 'Easy', 'Normal', 'Hard'] as const;

const ENVS: EnvId[] = ['house', 'bank', 'office', 'warehouse', 'apartment', 'compound'];
const ADJECTIVES = ['Grey', 'Silent', 'Iron', 'Broken', 'Hollow', 'Amber', 'Cold', 'Black', 'Paper', 'Quiet', 'Copper', 'Last', 'Red', 'Long', 'Glass', 'Northern'];
const NOUNS = ['Lantern', 'Harbor', 'Window', 'Anchor', 'Falcon', 'Ledger', 'Orchard', 'Compass', 'Hallway', 'Echo', 'Ridge', 'Keystone', 'Sparrow', 'Doorway', 'Signal', 'Morning'];

/** Missions change at midnight US Central time (06:00 UTC). Returns e.g. "2026-12-16". */
export function dayKey(now = Date.now()): string {
  return new Date(now - 6 * 3600_000).toISOString().slice(0, 10);
}

/** Milliseconds until the next set of missions. */
export function msUntilNextDay(now = Date.now()): number {
  const day = 24 * 3600_000;
  const shifted = now - 6 * 3600_000;
  return day - (((shifted % day) + day) % day);
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Today's three missions: easy (one objective), normal (two) and hard (three). */
export function dailyMissions(day = dayKey()): MissionPlan[] {
  const rng = new Rng(hash(`floorplan-missions-${day}`));
  // Three different places each day.
  const envs = rng.shuffle([...ENVS]).slice(0, 3);
  return [0, 1, 2].map((index) => planMission(day, index, envs[index], new Rng(hash(`${day}/${index}`))));
}

/** One of a day's missions. A bad index gives the first. */
export function missionFor(day: string, index: number): MissionPlan {
  const all = dailyMissions(day);
  return all[index] ?? all[0];
}

function planMission(day: string, index: number, env: EnvId, rng: Rng): MissionPlan {
  const tier = (index + 1) as 1 | 2 | 3;
  // Objectives: no repeats. "Clear the building" only turns up on its own or as the last job.
  const pool: TaskKind[] = rng.shuffle(['hostage', 'intel', 'target', 'cache', 'bomb']);
  const tasks = pool.slice(0, tier);
  if (rng.chance(0.25)) tasks[tasks.length - 1] = 'clear';
  if (tasks.includes('bomb') && tasks.length > 1) {
    // The bomb is the most urgent: list it first so the clock makes sense.
    tasks.splice(tasks.indexOf('bomb'), 1);
    tasks.unshift('bomb');
  }
  // Twists: easy gets at most one, hard always two.
  const twistPool: Twist[] = rng.shuffle(['night', 'alarm', 'nogear', 'heavy', 'clock']);
  const twistCount = tier === 1 ? (rng.chance(0.5) ? 1 : 0) : tier === 2 ? 1 : 2;
  const twists = twistPool.slice(0, twistCount).filter((t) => !(t === 'clock' && tasks.includes('bomb'))); // the bomb is already a clock
  // Side goals: two, and only ones that make sense with the twists.
  const goalPool: SideGoal[] = rng.shuffle(['nodown', 'fast', 'quiet', 'nogear', 'allout'] as SideGoal[])
    .filter((g) => (g !== 'quiet' || twists.includes('alarm')) && (g !== 'nogear' || !twists.includes('nogear')) && (g !== 'allout' || !tasks.includes('clear')));
  const goals = goalPool.slice(0, 2);
  const size: MapSize = tier === 1 ? 'small' : tier === 2 ? 'average' : 'large';
  return {
    id: `${day}/${index}`, day, index, tier, env, size,
    name: `Operation ${rng.pick(ADJECTIVES)} ${rng.pick(NOUNS)}`,
    seed: rng.int(1, 2 ** 31 - 2),
    tasks, twists, goals,
    guards: [0, 6, 9, 12][tier] + rng.int(0, 2),
    par: 60 + 75 * tasks.length,
    timeLimit: twists.includes('clock') ? 120 + 110 * tasks.length : 0,
    bombFuse: 150 + 60 * (tasks.length - 1),
  };
}

/** "Bank · Large · Night" */
export function placeLabel(plan: MissionPlan, envName: string, sizeName: string): string {
  return [envName, sizeName, plan.twists.includes('night') ? 'Night' : 'Day'].join(' · ');
}

// --- Stars, kept in this browser ------------------------------------------------------------

/** Best stars per mission id. Old days are dropped when a new result is saved. */
export type StarBook = Record<string, number>;

export function addStars(book: StarBook, id: string, stars: number, keepDays: string[]): StarBook {
  const out: StarBook = {};
  for (const [k, v] of Object.entries(book)) if (keepDays.some((d) => k.startsWith(d))) out[k] = v;
  out[id] = Math.max(out[id] ?? 0, stars);
  return out;
}

// --- What players see of a running mission (sent in every snapshot) --------------------------------

export interface MissionTaskView {
  kind: TaskKind;
  label: string; // "Grab the intel", "Clear the building (3 left)"
  done: boolean;
  x: number; y: number; // the laptop, the crates, the bomb... (target: the middle of the marked room)
  room: { x: number; y: number; w: number; h: number } | null; // the room it's in (the target's room is outlined)
  blowAt?: number; // cache: the charge is set and goes off at this game time
}

export interface MissionView {
  id: string;
  name: string;
  tier: number;
  tasks: MissionTaskView[];
  twists: Twist[];
  phase: 'go' | 'exfil' | 'done' | 'failed';
  why: string; // failed: what went wrong
  startedAt: number;
  endedAt: number; // -1 while it's running
  par: number;
  alarm: 'off' | 'raised' | 'none'; // none: this mission has no alarm
  backupAt: number; // alarm raised: when the backup arrives (-1: not coming / already here)
  goals: { kind: SideGoal; label: string; ok: boolean }[];
  stars: number; // when it's over: 1 for finishing + 1 per side goal met
}

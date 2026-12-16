/** Which recorded files (in public/sfx) each sound uses, and which gunshot each gun uses.
 *  Several files for one sound = a random one each time, so repeated sounds don't feel robotic.
 *  Every file is CC0 (public domain); where each came from is listed in public/sfx/CREDITS.md. */

export type SampleName =
  | 'shot-pistol' | 'shot-revolver' | 'shot-smg' | 'shot-rifle' | 'shot-carbine' | 'shot-lmg' | 'shot-sniper' | 'shot-shotgun'
  | 'frag' | 'breach' | 'flash' | 'ring' | 'fire' | 'zap'
  | 'dry' | 'mag-out' | 'mag-in' | 'shell-ready' | 'shell' | 'pump' | 'bolt' | 'swap' | 'knife'
  | 'step-wood' | 'step-tile' | 'step-concrete' | 'step-grass' | 'step-gravel'
  | 'dooropen' | 'doorclose' | 'doorshut' | 'barricade' | 'plant' | 'throw' | 'bounce' | 'smoke' | 'gadget' | 'alarm' | 'ping'
  | 'impact' | 'hit' | 'hurt' | 'death' | 'glass' | 'plasma'
  | 'ui-click' | 'ui-toggle' | 'hitmarker' | 'killconfirm';

/** 'zap' (an EMP), 'ring' (flashbang ringing), 'glass' (a window shattering), 'plasma' (a plasma cutter), 'fire' (a molotov going up) and the
 *  hit / kill confirmation ticks ('hitmarker', 'killconfirm') have no file: they're made in audio.ts. */
export const SAMPLES: Partial<Record<SampleName, string[]>> = {
  'alarm': ['alarm-1.mp3'],
  'barricade': ['barricade-1.mp3'],
  'bolt': ['bolt-1.mp3', 'bolt-2.mp3'],
  'bounce': ['bounce-1.mp3', 'bounce-2.mp3'],
  'breach': ['breach-1.mp3', 'breach-2.mp3'],
  'death': ['hit-1.mp3', 'hit-2.mp3'],
  'doorclose': ['dooropen-1.mp3', 'dooropen-2.mp3', 'dooropen-3.mp3'],
  'dooropen': ['dooropen-1.mp3', 'dooropen-2.mp3', 'dooropen-3.mp3'],
  'doorshut': ['doorshut-1.mp3', 'doorshut-2.mp3', 'doorshut-3.mp3'],
  'dry': ['dry-1.mp3', 'dry-2.mp3', 'dry-3.mp3'],
  'flash': ['flash-1.mp3', 'flash-2.mp3', 'flash-3.mp3'],
  'frag': ['frag-1.mp3', 'frag-2.mp3', 'frag-3.mp3'],
  'gadget': ['gadget-1.mp3', 'gadget-2.mp3'],
  'hit': ['hit-1.mp3', 'hit-2.mp3'],
  'hurt': ['hit-1.mp3', 'hit-2.mp3'],
  'impact': ['impact-1.mp3', 'impact-2.mp3', 'impact-3.mp3'],
  'knife': ['knife-1.mp3', 'knife-2.mp3'],
  'mag-in': ['mag-in-1.mp3', 'mag-in-2.mp3'],
  'mag-out': ['mag-out-1.mp3', 'mag-out-2.mp3', 'mag-out-3.mp3'],
  'plant': ['plant-1.mp3', 'plant-2.mp3'],
  'pump': ['pump-1.mp3', 'pump-2.mp3', 'pump-3.mp3'],
  'shell': ['shell-1.mp3', 'shell-2.mp3'],
  'shell-ready': ['shell-ready-1.mp3'],
  'shot-carbine': ['shot-carbine-1.mp3', 'shot-carbine-2.mp3'],
  'shot-lmg': ['shot-lmg-1.mp3', 'shot-lmg-2.mp3'],
  'shot-pistol': ['shot-pistol-1.mp3', 'shot-pistol-2.mp3', 'shot-pistol-3.mp3'],
  'shot-revolver': ['shot-revolver-1.mp3', 'shot-revolver-2.mp3', 'shot-revolver-3.mp3'],
  'shot-rifle': ['shot-rifle-1.mp3', 'shot-rifle-2.mp3', 'shot-rifle-3.mp3'],
  'shot-shotgun': ['shot-shotgun-1.mp3', 'shot-shotgun-2.mp3', 'shot-shotgun-3.mp3'],
  'shot-smg': ['shot-smg-1.mp3', 'shot-smg-2.mp3'],
  'shot-sniper': ['shot-sniper-1.mp3', 'shot-sniper-2.mp3', 'shot-sniper-3.mp3'],
  'smoke': ['smoke-1.mp3', 'smoke-2.mp3', 'smoke-3.mp3'],
  'step-concrete': ['step-concrete-1.mp3', 'step-concrete-2.mp3', 'step-concrete-3.mp3', 'step-concrete-4.mp3', 'step-concrete-5.mp3', 'step-concrete-6.mp3', 'step-concrete-7.mp3'],
  'step-grass': ['step-grass-1.mp3', 'step-grass-2.mp3', 'step-grass-3.mp3', 'step-grass-4.mp3'],
  'step-gravel': ['step-gravel-1.mp3', 'step-gravel-2.mp3', 'step-gravel-3.mp3', 'step-gravel-4.mp3', 'step-gravel-5.mp3', 'step-gravel-6.mp3'],
  'step-tile': ['step-tile-1.mp3', 'step-tile-2.mp3', 'step-tile-3.mp3', 'step-tile-4.mp3'],
  'step-wood': ['step-wood-1.mp3', 'step-wood-2.mp3', 'step-wood-3.mp3', 'step-wood-4.mp3', 'step-wood-5.mp3', 'step-wood-6.mp3', 'step-wood-7.mp3'],
  'swap': ['swap-1.mp3', 'swap-2.mp3', 'swap-3.mp3'],
  'throw': ['throw-1.mp3', 'throw-2.mp3'],
  'ui-click': ['ui-click-1.mp3', 'ui-click-2.mp3'],
  'ui-toggle': ['ui-click-1.mp3', 'ui-click-2.mp3'],
};

/** Gunshot per gun. rate < 1 = deeper. pumpAfter / boltAfter: seconds after the shot to rack it. */
export const WEAPON_SOUNDS: Record<string, { sample: SampleName; gain: number; rate: number; pumpAfter?: number; boltAfter?: number }> = {
  pistol: { sample: 'shot-pistol', gain: 0.8, rate: 1 },
  revolver: { sample: 'shot-revolver', gain: 1, rate: 1 },
  machinepistol: { sample: 'shot-smg', gain: 0.7, rate: 1.08 },
  smg: { sample: 'shot-smg', gain: 0.75, rate: 1 },
  pdw: { sample: 'shot-smg', gain: 0.75, rate: 0.94 },
  carbine: { sample: 'shot-carbine', gain: 0.9, rate: 1 },
  rifle: { sample: 'shot-rifle', gain: 0.9, rate: 1 },
  lmg: { sample: 'shot-lmg', gain: 0.95, rate: 0.95 },
  marksman: { sample: 'shot-sniper', gain: 1, rate: 1, boltAfter: 0.45 },
  dmr: { sample: 'shot-rifle', gain: 1, rate: 0.9 },
  shotgun: { sample: 'shot-shotgun', gain: 1, rate: 1, pumpAfter: 0.32 },
  slug: { sample: 'shot-shotgun', gain: 1, rate: 0.92, pumpAfter: 0.4 },
  doublebarrel: { sample: 'shot-shotgun', gain: 1.05, rate: 0.96 },
  spas12: { sample: 'shot-shotgun', gain: 1, rate: 1.04 },
  // Silent kit: the game sends these as quiet 'sil' shots; audio.ts plays a soft swish instead of a bang.
  shield: { sample: 'shot-pistol', gain: 0.8, rate: 1 },
  crossbow: { sample: 'throw', gain: 0.5, rate: 0.7 },
  knives: { sample: 'throw', gain: 0.45, rate: 1.3 },
};

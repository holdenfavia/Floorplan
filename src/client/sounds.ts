/** Which recorded files (in public/sfx) each sound uses, and which gunshot each gun uses.
 *  Several files for one sound = a random one each time, so repeated sounds don't feel robotic.
 *  Every file is CC0 (public domain); where each came from is listed in public/sfx/CREDITS.md. */

export type SampleName =
  | 'shot-pistol' | 'shot-revolver' | 'shot-smg' | 'shot-rifle' | 'shot-carbine' | 'shot-lmg' | 'shot-sniper' | 'shot-shotgun'
  | 'frag' | 'breach' | 'flash' | 'ring'
  | 'dry' | 'mag-out' | 'mag-in' | 'shell-ready' | 'shell' | 'pump' | 'bolt' | 'swap' | 'knife'
  | 'step-wood' | 'step-tile' | 'step-concrete' | 'step-grass' | 'step-gravel'
  | 'dooropen' | 'doorclose' | 'doorshut' | 'barricade' | 'plant' | 'throw' | 'bounce' | 'smoke' | 'gadget' | 'alarm'
  | 'impact' | 'hit' | 'hurt' | 'death'
  | 'ui-click' | 'ui-toggle';

export const SAMPLES: Partial<Record<SampleName, string[]>> = {};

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
};

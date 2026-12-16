/** Sounds in the game world. The match (game.ts) records an event whenever something makes a noise;
 *  each player is only sent the ones close enough to hear (snapshotFor), so the server never gives away
 *  a footstep from across the map. The browser turns events into audio (client/audio.ts). */

export type SoundKind =
  | 'shot' // a gun fired (w = weapon id)
  | 'dry' // trigger pulled on an empty gun
  | 'reload' // magazine out / getting ready to load shells
  | 'magin' // magazine in, gun ready
  | 'shell' // one shotgun shell pushed in
  | 'pump' // shotgun racked after reloading
  | 'swap' // switched guns (w = the gun now in hand)
  | 'step' // a footstep (q = how loud, 0..1: walking slowly while steadying is quiet)
  | 'dooropen' | 'doorclose' // started swinging a door
  | 'doorshut' // a door clicked shut
  | 'kick' // a door kicked off its hinges: loud
  | 'barricade' // a door got boarded up
  | 'plant' // breaching charge or door camera stuck on
  | 'throw' // grenade or gadget thrown
  | 'bounce' // a thrown thing hit a wall
  | 'frag' | 'flash' | 'breach' | 'bomb' // explosions
  | 'smoke' // smoke grenade started hissing
  | 'fire' // a molotov smashed and caught fire
  | 'stinger' // a stinger grenade popped
  | 'emp' // an EMP went off: an electric zap
  | 'gadget' // sensor / alarm / camera switched on
  | 'alarm' // an alarm tripped
  | 'impact' // a bullet hit a wall
  | 'splinter' // wooden cover broke apart
  | 'plasma' // a plasma cutter started burning through a wall
  | 'glass' // a window punched out, or someone climbing through the broken glass
  | 'hit' // a bullet hit someone (src = who got hit)
  | 'death' // someone went down (src = who)
  | 'knife'; // knife or melee swing

export interface SoundEvent {
  id: number; // counts up through the match, so the browser plays each one once
  k: SoundKind;
  x: number;
  y: number;
  time: number;
  src: number; // who made it (or got hit, for 'hit' and 'death'); -1 for nobody
  w?: string; // weapon id, for gun sounds
  q?: number; // loudness 0..1 where it varies (footsteps)
  sup?: 1; // a suppressed shot: quiet, and only heard close by
  sil?: 1; // a crossbow or throwing knife: almost no sound at all, only heard right next to it
}

/** How far away (world units) each kind of sound can be heard by an enemy. A house is about 1000 across.
 *  Gunfire and explosions carry over the whole map; footsteps only a couple of rooms. */
export const HEAR_RANGE: Record<SoundKind, number> = {
  shot: Infinity, frag: Infinity, flash: Infinity, breach: Infinity, bomb: Infinity,
  dry: 260, reload: 420, magin: 420, shell: 380, pump: 520, swap: 320,
  step: 560, knife: 320,
  dooropen: 650, doorclose: 650, doorshut: 750, kick: 1600, barricade: 800, plant: 500,
  throw: 420, bounce: 650, smoke: 700, fire: 900, stinger: 1400, emp: 900, gadget: 300, alarm: 1200,
  impact: 900, hit: 900, death: 900, splinter: 900, glass: 900, plasma: 700,
};

/** Kinds your own browser plays the instant you act (it predicts your gun and feet), so the server's
 *  copy of your own ones is skipped. */
export const PREDICTED_SOUNDS: ReadonlySet<SoundKind> = new Set<SoundKind>(['shot', 'dry', 'reload', 'magin', 'shell', 'pump', 'swap', 'step', 'knife']);

/** Crossbow and throwing knives: enemies further than this from the shooter don't hear or see the shot. */
export const SILENT_RANGE = 160;

/** How far you walk between footsteps. */
export const STRIDE = 44;
/** Below this speed you're shuffling: no footsteps at all. */
export const SILENT_SPEED = 30;

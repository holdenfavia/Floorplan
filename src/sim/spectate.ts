import type { Game, Player } from './game';
import { KILLCAM } from './killcam';

/** After you die the screen goes black this long, then the camera moves to a living teammate (or
 *  turns into a ghost). Clicking skips the wait. Same as the killcam's blackout. */
export const DEATH_LINGER = KILLCAM.delay;

/** "Watching" value for the ghost: a free camera that floats through walls. */
export const GHOST = -2;

/** Does the ghost see every enemy even while your teammates are still fighting?
 *  true (Holden picked "Always"). false: only what your living teammates see until your whole team is down. */
export const GHOST_SEES_ALL = true;

/** How fast the ghost floats, in world units per second (players walk at about 150). */
export const GHOST_SPEED = 420;

/** Teammates you can watch: alive, not you, not a paper target. Sorted so "next" is stable. */
export function watchable(game: Game, viewer: Player): Player[] {
  return game.players
    .filter((p) => p.alive && p !== viewer && p.team === viewer.team && p.bot !== 'target')
    .sort((a, b) => a.id - b.id);
}

/** Who a dead player is watching, as kept between ticks by the server. */
export interface SpectateState { watching: number; deadSince: number }

export function newSpectateState(): SpectateState { return { watching: -1, deadSince: -1 } }

/** Updates who `viewer` is watching. dir is +1 for the next choice, -1 for the previous, 0 to keep.
 *  The choices are each living teammate, then the ghost. Alive, or about to respawn: -1 (yourself). */
export function updateSpectate(game: Game, viewer: Player, s: SpectateState, dir: number): void {
  if (viewer.alive) { s.watching = -1; s.deadSince = -1; return; }
  if (s.deadSince < 0) s.deadSince = game.time;
  if (viewer.respawnAt >= 0) { s.watching = -1; return; } // back in a few seconds: stay put
  const choices = [...watchable(game, viewer).map((p) => p.id), GHOST];
  const i = choices.indexOf(s.watching);
  if (i < 0) {
    // Not watching anyone yet (or they just went down too): pick once the linger is over.
    if (dir !== 0 || game.time - s.deadSince >= DEATH_LINGER) s.watching = choices[0];
    return;
  }
  if (dir !== 0) s.watching = choices[(i + dir + choices.length) % choices.length];
}

import type { Game, Player } from './game';

/** After you die you keep watching your own body this long (to see what got you),
 *  then the camera moves to a living teammate. Clicking skips the wait. */
export const DEATH_LINGER = 1.5;

/** Teammates you can watch: alive, not you, not a paper target. Sorted so "next" is stable. */
export function watchable(game: Game, viewer: Player): Player[] {
  return game.players
    .filter((p) => p.alive && p !== viewer && p.team === viewer.team && p.bot !== 'target')
    .sort((a, b) => a.id - b.id);
}

/** Who a dead player is watching, as kept between ticks by the server. */
export interface SpectateState { watching: number; deadSince: number }

export function newSpectateState(): SpectateState { return { watching: -1, deadSince: -1 } }

/** Updates who `viewer` is watching. dir is +1 for the next teammate, -1 for the previous, 0 to keep.
 *  Alive, or about to respawn: you watch yourself (-1). */
export function updateSpectate(game: Game, viewer: Player, s: SpectateState, dir: number): void {
  if (viewer.alive) { s.watching = -1; s.deadSince = -1; return; }
  if (s.deadSince < 0) s.deadSince = game.time;
  if (viewer.respawnAt >= 0) { s.watching = -1; return; } // back in a few seconds: stay put
  const mates = watchable(game, viewer);
  if (!mates.length) { s.watching = -1; return; }
  const i = mates.findIndex((p) => p.id === s.watching);
  if (i < 0) {
    // Not watching anyone yet (or they just went down too): pick someone once the linger is over.
    if (dir !== 0 || game.time - s.deadSince >= DEATH_LINGER) s.watching = mates[0].id;
    else s.watching = -1;
    return;
  }
  if (dir !== 0) s.watching = mates[(i + dir + mates.length) % mates.length].id;
}

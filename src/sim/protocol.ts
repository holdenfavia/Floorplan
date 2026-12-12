import type { Player, Tracer } from './game';
import type { MapDef } from './map';
import type { InputState } from './types';
import type { Loadout } from './weapons';

/** Messages between the browser and the game server (sent as JSON over a WebSocket). */

export type ClientMessage =
  | { t: 'create'; name: string } // make a new lobby and get its code
  | { t: 'join'; name: string; code: string } // join a friend's lobby by its 2-digit code
  | { t: 'team'; team: number } // switch to the other team while in the lobby
  | { t: 'start' } // host only: start the match
  | { t: 'loadout'; loadout: Loadout } // your main gun and pistol; in a match they apply from your next spawn
  | { t: 'leave' } // go back to the menu
  | { t: 'input'; input: InputState };

export interface LobbyMember { id: number; name: string; team: number; loadout: Loadout }

/** Everything the lobby screen shows. Sent whenever anything about the lobby changes. */
export interface LobbyInfo {
  t: 'lobby';
  code: string;
  you: number;
  host: number;
  members: LobbyMember[];
  playing: boolean; // a match is running in this lobby
}

export interface RosterEntry { id: number; name: string; team: number; alive: boolean }

/** What one player is allowed to know right now. Enemies they can't see are left out entirely,
 *  so nobody can cheat by reading the network traffic. */
export interface Snapshot {
  t: 'state';
  you: number;
  time: number;
  round: number;
  scores: number[];
  banner: string;
  bannerUntil: number;
  doors: boolean[]; // open?
  players: Player[]; // only the ones you can see (yourself, teammates, visible enemies)
  tracers: Tracer[]; // gunfire is always visible
  roster: RosterEntry[]; // everyone in the match, for the scoreboard
}

export type ServerMessage =
  | LobbyInfo
  | { t: 'error'; message: string } // e.g. "No lobby with code 47"
  | { t: 'started'; id: number; team: number } // you're in the match now
  | { t: 'left' } // you're back at the menu
  | { t: 'map'; map: MapDef } // the house you're playing in; sent on joining a match and when a new round brings a new house
  | Snapshot;

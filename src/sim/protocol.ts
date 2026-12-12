import type { Blast, Ping, Player, Thrown, Tracer } from './game';
import type { Gear } from './gear';
import type { MapDef } from './map';
import type { TrainingView } from './training';
import type { TrainingAction } from './trainingmap';
import type { InputState } from './types';
import type { Loadout } from './weapons';

/** Messages between the browser and the game server (sent as JSON over a WebSocket). */

export type ClientMessage =
  | { t: 'create'; name: string } // make a new lobby and get its code
  | { t: 'join'; name: string; code: string } // join a friend's lobby by its 2-digit code
  | { t: 'team'; team: number } // switch to the other team while in the lobby
  | { t: 'start' } // host only: start the match
  | { t: 'loadout'; loadout: Loadout; gear?: Gear } // your guns and grenade/gadget; in a match they apply from your next spawn
  | { t: 'training'; name: string } // play the training range alone
  | { t: 'training-action'; action: TrainingAction } // training: same as pressing E at a terminal
  | { t: 'leave' } // go back to the menu
  | { t: 'input'; input: InputState };

export interface LobbyMember { id: number; name: string; team: number; loadout: Loadout; gear: Gear }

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
  broken: boolean[]; // blown off by a breaching charge?
  players: Player[]; // only the ones you can see (yourself, teammates, visible enemies)
  tracers: Tracer[]; // gunfire is always visible
  thrown: Thrown[]; // grenades and gadgets you can see or hear, and every smoke cloud
  blasts: Blast[]; // explosions and flashes are always visible
  pings: Ping[]; // enemies your team's motion sensors picked up
  roster: RosterEntry[]; // everyone in the match, for the scoreboard
  training?: TrainingView; // training range only: enemies left, clock, terminal labels
}

export type ServerMessage =
  | LobbyInfo
  | { t: 'error'; message: string } // e.g. "No lobby with code 47"
  | { t: 'started'; id: number; team: number; training?: boolean } // you're in the match (or the training range) now
  | { t: 'left' } // you're back at the menu
  | { t: 'map'; map: MapDef } // the house you're playing in; sent on joining a match and when a new round brings a new house
  | Snapshot;

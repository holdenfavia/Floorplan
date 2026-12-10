import type { Player, Tracer } from './game';
import type { MapDef } from './map';
import type { InputState } from './types';

/** Messages between the browser and the game server (sent as JSON over a WebSocket). */

export type ClientMessage =
  | { t: 'join'; name: string }
  | { t: 'input'; input: InputState };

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
  | { t: 'welcome'; id: number; team: number; lanAddresses: string[] }
  | { t: 'full' }
  | { t: 'map'; map: MapDef } // sent when you join and whenever a new round brings a new house
  | Snapshot;

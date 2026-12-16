import type { Beam, Blast, Objective, Ping, Player, Thrown, Tracer, GroundKnife } from './game';
import type { Gear, RoleGadgets } from './gear';
import type { Hole } from './breach';
import type { MapPick, MapSize } from './environments';
import type { ModeId } from './modes';
import type { MapDef } from './map';
import type { TimePick } from './night';
import type { RangeBehavior, TrainingView } from './training';
import type { TrainingAction } from './trainingmap';
import type { SoundEvent } from './sound';
import type { InputState } from './types';
import type { KillcamFrame } from './killcam';
import type { Loadout } from './weapons';
import type { LoadoutAttach } from './attachments';
import type { LobbyListing } from './lobbylist';
import type { ChatLine } from './chat';
import type { CustomRules } from './customrules';
import type { Mark, MarkKind } from './marks';

/** Messages between the browser and the game server (sent as JSON over a WebSocket). */

export type ClientMessage =
  | { t: 'create'; name: string; public?: boolean; mission?: number } // make a new lobby and get its code (public: listed in the lobby browser, the default; mission: a Missions lobby for today's mission 0-2)
  | { t: 'join'; name: string; code: string } // join a friend's lobby by its 2-digit code
  | { t: 'team'; team: number } // switch to the other team while in the lobby
  | { t: 'start' } // host only: start the match
  | { t: 'mode'; mode: ModeId } // host only, in the lobby: pick the game mode
  | { t: 'map'; pick: MapPick; code?: string } // host only, in the lobby: pick the kind of map (or random, or 'custom' with a map editor share code)
  | { t: 'mission'; index: number } // host only, in a Missions lobby: which of today's three missions
  | { t: 'time'; pick: TimePick } // host only, in the lobby: day, night, or mixed
  | { t: 'mapsize'; size: MapSize } // host only, in the lobby: tiny, small, average, large or gigantic
  | { t: 'rules'; rules: CustomRules } // host only, in the lobby: custom game rules (round time, friendly fire, guns, bots)
  | { t: 'privacy'; public: boolean } // host only: show the lobby in the lobby browser, or keep it code-only
  | { t: 'size'; unlimited: boolean } // host only, in the lobby: 2 vs 2 (default) or Unlimited players
  | { t: 'end' } // host only, in a match: end it and send everyone back to the lobby
  | { t: 'loadout'; loadout: Loadout; gear?: Gear; roles?: RoleGadgets; attach?: LoadoutAttach } // your guns and grenade/gadget(s); in a match they apply from your next spawn
  | { t: 'cushion'; cushion: number } // your movement cushion setting, 0 snappy .. 100 fluid
  | { t: 'training'; name: string } // play the training range alone
  | { t: 'training-action'; action: TrainingAction } // training: same as pressing E at a terminal
  | { t: 'range-spawn'; behavior: RangeBehavior; count: number } // training: spawn range-tool bots around you
  | { t: 'range-clear' } // training: remove the range-tool bots and stop the reaction drill
  | { t: 'leave' } // go back to the menu
  | { t: 'chat'; text: string; team?: boolean } // a chat message to your lobby (team: your teammates only)
  | { t: 'mark'; x: number; y: number; kind: MarkKind; call?: number } // in a match: ping a spot, door or enemy for your team (call: a quick callout from the wheel)
  | { t: 'mod'; key: string } // moderator login: the browser sends its saved key when it connects
  | { t: 'input'; input: InputState };

export interface LobbyMember { id: number; name: string; team: number; loadout: Loadout; gear: Gear; roles: RoleGadgets }

/** Everything the lobby screen shows. Sent whenever anything about the lobby changes. */
export interface LobbyInfo {
  t: 'lobby';
  code: string;
  name: string; // "Holden's lobby"
  public: boolean; // listed in the lobby browser (private: code or invite link only)
  you: number;
  host: number;
  members: LobbyMember[];
  playing: boolean; // a match is running in this lobby
  mode: ModeId; // the game mode the host picked
  mapPick: MapPick; // the kind of map the host picked
  custom?: { name: string; code: string }; // mapPick 'custom': the map's name and share code (so anyone can save it)
  timePick: TimePick; // day, night, or mixed
  mapSize: MapSize; // how big the generated maps are
  unlimited: boolean; // false: 2 vs 2, true: the host switched the lobby to Unlimited players
  rules: CustomRules; // custom game rules the host set (the defaults change nothing)
  mission?: { day: string; index: number }; // Missions mode: today's date (as the server sees it) and which mission
}

export interface RosterEntry {
  id: number; name: string; team: number; alive: boolean;
  kills: number; deaths: number;
  wins: number; // rounds won with your team
  level: number; // Gun Game
  lives: number; // One in the Chamber
  money: number; // Search and Destroy, yours and your teammates' (-1 = hidden)
}

/** Someone went down. killer is '' for a fall with nobody to blame (e.g. your own grenade). */
export interface KillEvent { killer: string; killerTeam: number; victim: string; victimTeam: number; weapon: string; time: number }

/** What one player is allowed to know right now. Enemies they can't see are left out entirely,
 *  so nobody can cheat by reading the network traffic. */
export interface Snapshot {
  t: 'state';
  you: number;
  watching: number; // you're dead and spectating this teammate (their view, fog and all), or -1
  ack?: number; // the last of your inputs (by seq) the server has used: your browser replays the ones after it
  time: number;
  round: number;
  scores: number[];
  banner: string;
  bannerUntil: number;
  doors: number[]; // how far each door has swung, in radians (0 = shut), as you last saw it
  broken: boolean[]; // blown off by a breaching charge or a shotgun?
  flung?: number[]; // doors a shotgun blew off: [door index, angle it fell, floor room, game time] per door
  breaches: Hole[]; // holes blown through walls this round that you have seen, in the order you saw them (outer: by a shaped charge)
  wood?: number[]; // chipped wooden cover still standing: [block id, health, block id, health...]
  smashed?: number[]; // wooden cover broken this round, by block id, in the order it broke
  locked: boolean[]; // barricaded?
  mode: ModeId;
  objective: Objective; // bomb sites, the bomb, the hostage, the round clock...
  kills: KillEvent[]; // the last few seconds of kills, for the kill feed
  players: Player[]; // only the ones you can see (yourself, teammates, visible enemies)
  tracers: Tracer[]; // gunfire is always visible
  thrown: Thrown[]; // grenades and gadgets you can see or hear, and every smoke cloud
  knives?: GroundKnife[]; // throwing knives on the floor: your team's, and ones you can see
  blasts: Blast[]; // explosions and flashes you saw go off (not ones behind walls)
  sounds: SoundEvent[]; // noises from the last half second that you're close enough to hear
  beams?: Beam[]; // night: flashlight beams of enemies you can't see that shine into your view
  pings: Ping[]; // enemies your team's gadgets picked up (sensor pings are just a zone)
  roster: RosterEntry[]; // everyone in the match, for the scoreboard
  training?: TrainingView; // training range only: enemies left, clock, terminal labels
  killcam?: KillcamFrame; // you just got taken down: the replay through your killer's eyes
}

export type ServerMessage =
  | LobbyInfo
  | { t: 'error'; message: string } // e.g. "No lobby with code 47"
  | { t: 'started'; id: number; team: number; training?: boolean } // you're in the match (or the training range) now
  | { t: 'left' } // you're back at the menu
  | { t: 'ended' } // the host ended the match: you're back in the lobby
  | { t: 'lobbies'; list: LobbyListing[] } // the lobby browser: every public lobby (sent to players on the home screen when it changes)
  | { t: 'mod'; on: boolean } // answer to a moderator login: the key was right (on) or wrong
  | { t: 'kicked'; message: string } // a moderator removed you: you're back on the home screen
  | { t: 'online'; count: number } // how many players have the game open right now (sent when it changes)
  | ({ t: 'chat' } & ChatLine)
  | { t: 'mark'; mark: Mark } // a teammate (or you) pinged something // a chat message, or a notice like "Sam joined"
  | { t: 'map'; map: MapDef } // the house you're playing in; sent on joining a match and when a new round brings a new house
  | Snapshot;

import { ENVS, SIZES, type MapPick, type MapSize } from './environments';
import { MODES, type ModeId } from './modes';
import { TIME_LIST, type TimePick } from './night';

/** One public lobby as the home screen's lobby browser shows it. */
export interface LobbyListing {
  code: string; // join with this
  name: string; // "Holden's lobby"
  mode: ModeId;
  mapPick: MapPick;
  customName?: string; // mapPick 'custom': the map's name
  missionName?: string; // Missions mode: "Operation Grey Lantern"
  mapSize: MapSize;
  timePick: TimePick;
  players: number;
  cap: number; // most players it takes (4 for 2 vs 2)
  playing: boolean; // a match is running (you jump straight in)
  round: number; // the round being played, 0 in the lobby
  rules?: string[]; // custom rules in a few words, e.g. ["No friendly fire", "4 bots"] (empty: the plain mode)
}

/** The name a lobby goes by in the browser: its host's. */
export function lobbyName(hostName: string): string {
  return `${hostName}'s lobby`;
}

export const hasRoom = (l: LobbyListing) => l.players < l.cap;

/** Best first: ones with room, then ones still in the lobby (you're there for the start), then the busiest. */
export function sortListings(list: LobbyListing[]): LobbyListing[] {
  return [...list].sort((a, b) =>
    Number(hasRoom(b)) - Number(hasRoom(a))
    || Number(a.playing) - Number(b.playing)
    || b.players - a.players
    || a.code.localeCompare(b.code));
}

export interface ListingFilter { mode: ModeId | 'any'; map: MapPick | 'any'; roomOnly: boolean }
export const ANY_FILTER: ListingFilter = { mode: 'any', map: 'any', roomOnly: true };

export function filterListings(list: LobbyListing[], f: ListingFilter): LobbyListing[] {
  return list.filter((l) => (f.mode === 'any' || l.mode === f.mode) && (f.map === 'any' || l.mapPick === f.map) && (!f.roomOnly || hasRoom(l)));
}

/** Words for the browser's columns. */
export function mapLabel(l: Pick<LobbyListing, 'mapPick' | 'customName'> & { missionName?: string }): string {
  if (l.missionName) return l.missionName;
  if (l.mapPick === 'random') return 'Random';
  if (l.mapPick === 'custom') return l.customName ? `Custom: "${l.customName}"` : 'Custom';
  return ENVS[l.mapPick]?.name ?? l.mapPick;
}
export function detailLabel(l: LobbyListing): string {
  if (l.missionName) return "Today's mission";
  const time = TIME_LIST.find((t) => t.id === l.timePick)?.name ?? 'Day';
  const base = l.mapPick === 'custom' ? time : `${time} · ${SIZES[l.mapSize]?.name ?? 'Average'}`;
  return l.rules?.length ? `${base} · Custom rules` : base;
}
export function statusLabel(l: LobbyListing): string {
  if (!hasRoom(l)) return 'Full';
  if (!l.playing) return 'In lobby';
  return l.round > 0 && !MODES[l.mode].ffa ? `Round ${l.round}` : 'Playing';
}

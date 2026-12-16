import type { MapDef } from '../sim/map';
import type { ClientMessage, LobbyInfo, ServerMessage, Snapshot } from '../sim/protocol';
import type { InputState } from '../sim/types';
import type { LobbyListing } from '../sim/lobbylist';
import type { ChatLine } from '../sim/chat';
import type { Mark } from '../sim/marks';

export interface ReceivedSnapshot { at: number; s: Snapshot } // at = performance.now() when it arrived

/** The connection to the game server. Opens when the page loads, then carries the menu, the lobby and the match. */
export class Connection {
  myId = -1; // your player id in the match (-1 until the match starts)
  team = -1;
  training = false; // playing the training range
  lobby: LobbyInfo | null = null;
  readonly snapshots: ReceivedSnapshot[] = [];
  onLobby: (lobby: LobbyInfo) => void = () => {};
  onStarted: () => void = () => {};
  onLeft: () => void = () => {};
  onEnded: () => void = () => {};
  onError: (message: string) => void = () => {};
  onClosed: () => void = () => {};
  onMap: (map: MapDef) => void = () => {};
  onOnline: (count: number) => void = () => {};
  onLobbies: (list: LobbyListing[]) => void = () => {};
  onChat: (line: ChatLine) => void = () => {};
  onMark: (mark: Mark) => void = () => {};
  onMod: (on: boolean) => void = () => {};
  onKicked: (message: string) => void = () => {};
  readonly ready: Promise<void>;
  private ws: WebSocket;

  constructor() {
    // The server lives at /ws on the same address as the page (the dev server forwards it).
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    this.ws = new WebSocket(url);
    this.ready = new Promise((resolve, reject) => {
      this.ws.onopen = () => resolve();
      this.ws.onerror = () => reject(new Error('Could not reach the game server'));
    });
    this.ws.onclose = () => this.onClosed();
    this.ws.onmessage = (e) => {
      const msg = JSON.parse(e.data) as ServerMessage;
      if (msg.t === 'lobby') {
        this.lobby = msg;
        this.onLobby(msg);
      } else if (msg.t === 'started') {
        this.myId = msg.id;
        this.team = msg.team;
        this.training = !!msg.training;
        this.snapshots.length = 0;
        this.onStarted();
      } else if (msg.t === 'left') {
        this.lobby = null;
        this.myId = -1;
        this.training = false;
        this.snapshots.length = 0;
        this.onLeft();
      } else if (msg.t === 'ended') {
        this.myId = -1;
        this.snapshots.length = 0;
        this.onEnded();
      } else if (msg.t === 'lobbies') {
        this.onLobbies(msg.list);
      } else if (msg.t === 'online') {
        this.onOnline(msg.count);
      } else if (msg.t === 'chat') {
        this.onChat({ from: msg.from, fromTeam: msg.fromTeam, text: msg.text, team: msg.team });
      } else if (msg.t === 'mark') {
        if (this.inMatch) this.onMark(msg.mark);
      } else if (msg.t === 'mod') {
        this.onMod(msg.on);
      } else if (msg.t === 'kicked') {
        this.onKicked(msg.message);
      } else if (msg.t === 'map') {
        this.onMap(msg.map);
      } else if (msg.t === 'error') {
        this.onError(msg.message);
      } else if (msg.t === 'state') {
        this.snapshots.push({ at: performance.now(), s: msg });
        if (this.snapshots.length > 30) this.snapshots.shift();
      }
    };
  }

  get open(): boolean {
    return this.ws.readyState === WebSocket.OPEN;
  }

  get inMatch(): boolean {
    return this.myId >= 0;
  }

  send(msg: ClientMessage): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  sendInput(input: InputState): void {
    this.send({ t: 'input', input });
  }
}

import type { MapDef } from '../sim/map';
import type { ClientMessage, ServerMessage, Snapshot } from '../sim/protocol';
import type { InputState } from '../sim/types';

export interface ReceivedSnapshot { at: number; s: Snapshot } // at = performance.now() when it arrived

/** The connection to the game server. */
export class Connection {
  myId = -1;
  team = -1;
  lanAddresses: string[] = [];
  readonly snapshots: ReceivedSnapshot[] = [];
  onStatus: (status: 'connected' | 'full' | 'closed') => void = () => {};
  onMap: (map: MapDef) => void = () => {};
  private ws: WebSocket;
  private full = false;

  constructor(name: string) {
    // The server lives at /ws on the same address as the page (the dev server forwards it).
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    this.ws = new WebSocket(url);
    this.ws.onopen = () => this.send({ t: 'join', name });
    this.ws.onclose = () => { if (!this.full) this.onStatus('closed'); };
    this.ws.onmessage = (e) => {
      const msg = JSON.parse(e.data) as ServerMessage;
      if (msg.t === 'welcome') {
        this.myId = msg.id;
        this.team = msg.team;
        this.lanAddresses = msg.lanAddresses;
        this.onStatus('connected');
      } else if (msg.t === 'full') {
        this.full = true;
        this.onStatus('full');
      } else if (msg.t === 'map') {
        this.onMap(msg.map);
      } else if (msg.t === 'state') {
        this.snapshots.push({ at: performance.now(), s: msg });
        if (this.snapshots.length > 30) this.snapshots.shift();
      }
    };
  }

  sendInput(input: InputState): void {
    this.send({ t: 'input', input });
  }

  private send(msg: ClientMessage): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }
}

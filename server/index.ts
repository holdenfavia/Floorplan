/**
 * The game server. It runs the one true copy of the match (the same rules in src/sim the browser
 * uses), takes each player's input over a WebSocket, and sends every player only what they can see.
 *
 *   npm run dev    starts this on port 3000 together with the browser dev server (port 5173)
 *   npm start      serves the built game (dist/) and the WebSocket from one port (used on Fly.io)
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { Game, snapshotFor } from '../src/sim/game';
import { generateHouse, randomSeed } from '../src/sim/housegen';
import type { MapDef } from '../src/sim/map';
import type { ClientMessage, ServerMessage } from '../src/sim/protocol';
import { emptyInput, type InputState } from '../src/sim/types';

const PORT = Number(process.env.PORT ?? 3000);
const TICK = 1 / 60; // simulation steps per second: 60
const SEND_EVERY = 2; // send state every 2nd tick: 30 updates per second
const MAX_QUEUED_INPUTS = 6;
const DIST = join(process.cwd(), 'dist');

// Every round is played in a new, randomly generated house.
function newHouse(): MapDef {
  const map = generateHouse(randomSeed());
  console.log(`New house (seed ${map.seed})`);
  return map;
}
const game = new Game(newHouse());
game.nextMap = newHouse;
let sentMap: MapDef = game.map; // the map every joined player has been sent

/** One connected browser. */
interface Client {
  ws: WebSocket;
  playerId: number | null;
  inputs: InputState[]; // inputs waiting to be used, one per tick
  last: InputState; // reused when no new input arrived in time
}
const clients = new Set<Client>();

// --- HTTP: serves the built game in production --------------------------------

const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json',
};

const http = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/health') { res.end('ok'); return; }
  const file = normalize(join(DIST, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!file.startsWith(DIST)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' })
      .end('Floorplan game server is running. In development, open the game at http://localhost:5173');
  }
});

// --- WebSocket: the game connection --------------------------------------------

const wss = new WebSocketServer({ server: http, path: '/ws' });

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

wss.on('connection', (ws) => {
  const client: Client = { ws, playerId: null, inputs: [], last: emptyInput() };
  clients.add(client);

  ws.on('message', (data) => {
    let msg: ClientMessage;
    try { msg = JSON.parse(String(data)); } catch { return; }

    if (msg.t === 'join' && client.playerId === null) {
      const name = String(msg.name ?? '').replace(/[^\w .-]/g, '').trim().slice(0, 16) || 'Player';
      const p = game.addPlayer(name);
      if (!p) { send(ws, { t: 'full' }); ws.close(); return; }
      client.playerId = p.id;
      client.last = emptyInput(p.aim);
      send(ws, { t: 'welcome', id: p.id, team: p.team, lanAddresses: lanAddresses() });
      send(ws, { t: 'map', map: game.map });
      console.log(`${name} joined team ${p.team === 0 ? 'Blue' : 'Orange'} (${game.players.length} players)`);
    } else if (msg.t === 'input' && client.playerId !== null && msg.input) {
      client.inputs.push(msg.input);
      if (client.inputs.length > MAX_QUEUED_INPUTS) {
        // Falling behind: drop the oldest input but keep any button presses it had.
        const dropped = client.inputs.shift()!;
        const next = client.inputs[0];
        next.firePressed ||= dropped.firePressed;
        next.reloadPressed ||= dropped.reloadPressed;
        next.swapPressed ||= dropped.swapPressed;
        next.interactPressed ||= dropped.interactPressed;
      }
    }
  });

  ws.on('close', () => {
    clients.delete(client);
    if (client.playerId !== null) {
      game.removePlayer(client.playerId);
      console.log(`Player ${client.playerId} left (${game.players.length} players)`);
    }
  });
});

// --- The game loop ---------------------------------------------------------------

let tickCount = 0;
let lastTime = performance.now();
let accumulator = 0;

setInterval(() => {
  const now = performance.now();
  accumulator = Math.min(accumulator + (now - lastTime) / 1000, 0.25);
  lastTime = now;
  while (accumulator >= TICK) {
    accumulator -= TICK;
    const inputs = new Map<number, InputState>();
    for (const c of clients) {
      if (c.playerId === null) continue;
      const next = c.inputs.shift();
      if (next) c.last = next;
      else c.last = { ...c.last, firePressed: false, reloadPressed: false, swapPressed: false, interactPressed: false };
      inputs.set(c.playerId, next ?? c.last);
    }
    game.step(inputs, TICK);
    if (game.map !== sentMap) {
      // A new round started in a new house: everyone needs it before the next snapshot.
      sentMap = game.map;
      for (const c of clients) if (c.playerId !== null) send(c.ws, { t: 'map', map: game.map });
    }
    if (++tickCount % SEND_EVERY === 0) {
      for (const c of clients) if (c.playerId !== null) send(c.ws, snapshotFor(game, c.playerId));
    }
  }
}, 1000 / 120);

function lanAddresses(): string[] {
  return Object.values(networkInterfaces()).flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a!.address);
}

http.listen(PORT, () => {
  console.log(`Floorplan game server listening on port ${PORT}`);
});

/**
 * The game server. It runs the one true copy of the match (the same rules in src/sim the browser
 * uses), takes each player's input over a WebSocket, and sends every player only what they can see.
 *
 * Players meet in lobbies: one player creates a lobby and gets a 2-digit code (10 to 99), friends
 * join with that code, and the host starts the match. Every lobby runs its own separate match.
 * Public lobbies (the default) also show up in the lobby browser on everyone's home screen.
 *
 *   npm run dev    starts this on port 3000 together with the browser dev server (port 5173)
 *   npm start      serves the built game (dist/) and the WebSocket from one port (used on Fly.io)
 */
import { cleanAttach, NO_ATTACH, type LoadoutAttach } from '../src/sim/attachments';
import { createServer, type IncomingMessage } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { Game, snapshotFor } from '../src/sim/game';
import { randomSeed } from '../src/sim/housegen';
import { mapFromCode } from '../src/sim/custommap';
import { cleanPick, cleanSize, DEFAULT_PICK, DEFAULT_SIZE, generateMap, nextEnv, type MapPick, type MapSize } from '../src/sim/environments';
import type { EnvId, MapDef } from '../src/sim/map';
import { uniqueName } from '../src/sim/names';
import { lobbyName, sortListings, type LobbyListing } from '../src/sim/lobbylist';
import { cleanTime, DEFAULT_TIME, nightRound, type TimePick } from '../src/sim/night';
import type { ClientMessage, ServerMessage } from '../src/sim/protocol';
import { Training } from '../src/sim/training';
import { LastStand } from '../src/sim/laststand';
import { MissionDirector } from '../src/sim/missions';
import { dayKey, missionFor } from '../src/sim/missionplan';
import type { TrainingAction } from '../src/sim/trainingmap';
import type { InputState } from '../src/sim/types';
import { InputQueue } from '../src/sim/inputqueue';
import { ChatLimiter, cleanChat, hearsChat } from '../src/sim/chat';
import { CALLOUTS, cleanMark, MarkLimiter, type Mark } from '../src/sim/marks';
import { cleanLoadout, DEFAULT_LOADOUT, type Loadout } from '../src/sim/weapons';
import { cleanGear, cleanRoleGadgets, DEFAULT_GEAR, DEFAULT_ROLE_GADGETS, type Gear, type RoleGadgets } from '../src/sim/gear';
import { cleanMode, DEFAULT_MODE, hasMates, isRoyale, MODES, ROYALE, type ModeId } from '../src/sim/modes';
import { generateTown } from '../src/sim/towngen';
import { CUSHION } from '../src/sim/tuning';
import { isModKey, matchName, MOD_HELP, parseModCommand, type ModCommand } from '../src/sim/mod';
import { cleanRules, DEFAULT_RULES, rulesSummary, type CustomRules } from '../src/sim/customrules';
import { TeamBots } from '../src/sim/teambots';
import { DEATH_LINGER, newSpectateState, updateSpectate, type SpectateState } from '../src/sim/spectate';
import { KillcamRecorder, killcamFrame, newKillcamState, updateKillcam, type KillcamState } from '../src/sim/killcam';

const PORT = Number(process.env.PORT ?? 3000);
const TICK = 1 / 60; // simulation steps per second: 60
const SEND_EVERY = 2; // send state every 2nd tick: 30 updates per second
const DIST = join(process.cwd(), 'dist');

/** Lobby size. New lobbies are 2 vs 2; the host can switch to "Unlimited". Unlimited still has a quiet
 *  safety ceiling so one Fly machine (which runs every lobby, with fog worked out per player) keeps up. */
const MAX_PER_TEAM = 2;
const MAX_LOBBY = MAX_PER_TEAM * 2;
const UNLIMITED_CEILING = 16;

// Battle royale lobbies are always open to the full 16.
const lobbyCap = (lobby: Lobby) => (lobby.unlimited || isRoyale(lobby.mode) ? UNLIMITED_CEILING : MAX_LOBBY);
const teamCap = (lobby: Lobby) => (lobby.unlimited || isRoyale(lobby.mode) ? UNLIMITED_CEILING : MAX_PER_TEAM);

/** One connected browser. */
interface Client {
  ws: WebSocket;
  memberId: number; // this browser's id in its lobby
  name: string;
  team: number;
  loadout: Loadout; // the guns this player picked
  attach: LoadoutAttach; // attachments on those two guns
  gear: Gear; // their grenade and gadget
  roles: RoleGadgets; // their gadgets for attacking and defending
  cushion: number; // movement cushion, 0 snappy .. 100 fluid
  lobby: Lobby | null;
  playerId: number | null; // the player this browser controls, once the match has started
  inputs: InputQueue; // inputs waiting to be used, each exactly once (see inputqueue.ts)
  spectate: SpectateState; // dead: which teammate this player is watching
  killcam: KillcamState; // dead: the replay of how you went down
  chat: ChatLimiter; // spam limit for this player's chat messages
  marks: MarkLimiter; // spam limit for pings and callouts
  ip: string; // where this browser connects from (for bans and mutes)
  mod: boolean; // knows the moderator key (see src/sim/mod.ts)
  modTried: number; // when this browser last tried a moderator key (ms), to slow down guessing
}

/** A group of friends who share a 2-digit code. Each lobby runs its own match. */
interface Lobby {
  code: string;
  members: Client[];
  host: Client;
  game: Game | null; // null until the host starts the match
  mode: ModeId; // the game mode the host picked
  mapPick: MapPick; // the kind of map the host picked (house, bank, office... or random)
  lastEnv: EnvId | null; // the kind of map the last round was played in
  custom: { name: string; code: string; map: MapDef } | null; // a map drawn in the map editor, when mapPick is 'custom'
  timePick: TimePick; // day, night, or mixed (each round at random)
  mapSize: MapSize; // tiny .. gigantic (custom maps keep their own size)
  unlimited: boolean; // false: 2 vs 2 (the default), true: the host opened it up to any number of players
  isPublic: boolean; // listed in the lobby browser (private: code or invite link only)
  listedRound: number; // the round the lobby browser last heard about
  sentMap: MapDef | null; // the house every player in the match has been sent
  training: Training | null; // set for a solo training range "lobby" (nobody else can join it)
  recorder: KillcamRecorder; // the last few seconds of the match, for killcams
  mission: number; // Missions mode: which of today's three missions (0 easy, 1 normal, 2 hard)
  rules: CustomRules; // custom game rules: round time, friendly fire, banned guns, bots...
}

const TRAINING_ACTIONS: TrainingAction[] = ['armory', 'house', 'newhouse', 'clear', 'mix', 'difficulty'];

/** Every round is played in a new, randomly generated map of the kind the host picked
 *  (Random: a different kind from last round). */
function newMap(lobby: Lobby): MapDef {
  if (isRoyale(lobby.mode)) {
    // Battle royale: a new random town every match, always by day.
    const town = generateTown(randomSeed());
    console.log(`Lobby ${lobby.code}: new battle royale town (seed ${town.seed}, ${town.width}x${town.height})`);
    return town;
  }
  if (lobby.mapPick === 'custom' && lobby.custom) {
    // The same custom map every round (a fresh copy, since breaching cuts holes in it).
    const map = structuredClone(lobby.custom.map);
    if (nightRound(lobby.timePick)) map.night = true;
    return map;
  }
  const env = nextEnv(lobby.mapPick, lobby.lastEnv);
  lobby.lastEnv = env;
  const map = generateMap(env, randomSeed(), lobby.mapSize);
  if (nightRound(lobby.timePick)) map.night = true;
  console.log(`Lobby ${lobby.code}: new ${lobby.mapSize} ${map.night ? 'night ' : ''}${env} (seed ${map.seed})`);
  return map;
}

const lobbies = new Map<string, Lobby>(); // code -> lobby
let nextMemberId = 1;

// --- HTTP: serves the built game in production --------------------------------

const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.mp3': 'audio/mpeg', '.md': 'text/plain; charset=utf-8',
};

const http = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/health') { res.end('ok'); return; }
  // How many people have the game open right now (home screen, lobbies and matches).
  if (url.pathname === '/online') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ online: onlineCount() }));
    return;
  }
  const file = normalize(join(DIST, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!file.startsWith(DIST)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    // index.html must never be cached, or browsers keep loading an old version of the game after
    // a redeploy. Files in /assets/ have a content hash in their name, so they can be cached forever.
    // Sound files rarely change: let browsers keep them for a day.
    const cache = url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : url.pathname.startsWith('/sfx/') ? 'public, max-age=86400' : 'no-cache';
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': cache }).end(body);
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

// --- Online now: everyone with the game open holds one connection ----------------

function onlineCount(): number {
  let n = 0;
  for (const ws of wss.clients) if (ws.readyState === ws.OPEN) n++;
  return n;
}

let onlineTimer: ReturnType<typeof setTimeout> | null = null;
/** Tells every open page how many players are online. Batched so a burst of joins sends one update. */
function shareOnline(): void {
  if (onlineTimer) return;
  onlineTimer = setTimeout(() => {
    onlineTimer = null;
    const msg = JSON.stringify({ t: 'online', count: onlineCount() } satisfies ServerMessage);
    for (const ws of wss.clients) if (ws.readyState === ws.OPEN) ws.send(msg);
  }, 500);
}

// --- Lobby browser: everyone on the home screen sees the public lobbies -------------

function lobbyList(): LobbyListing[] {
  const list: LobbyListing[] = [];
  for (const l of lobbies.values()) {
    if (l.training || !l.isPublic) continue;
    list.push({
      code: l.code, name: lobbyName(l.host.name), mode: l.mode, mapPick: l.mapPick, customName: l.custom?.name, missionName: l.mode === 'missions' ? missionFor(dayKey(), l.mission).name : undefined, mapSize: l.mapSize, timePick: l.timePick,
      players: l.members.length, cap: lobbyCap(l), playing: !!l.game, round: l.game?.round ?? 0,
      rules: l.mode === 'missions' ? [] : rulesSummary(l.rules, MODES[l.mode]),
    });
  }
  return sortListings(list);
}

const homeScreen = new Set<Client>(); // connected browsers that aren't in a lobby
let lobbiesTimer: ReturnType<typeof setTimeout> | null = null;
/** Sends the lobby list to everyone on the home screen. Batched, so a burst of changes sends one update. */
function shareLobbies(): void {
  if (lobbiesTimer) return;
  lobbiesTimer = setTimeout(() => {
    lobbiesTimer = null;
    const msg = JSON.stringify({ t: 'lobbies', list: lobbyList() } satisfies ServerMessage);
    for (const c of homeScreen) if (!c.lobby && c.ws.readyState === c.ws.OPEN) c.ws.send(msg);
  }, 250);
}

wss.on('connection', (ws, req) => {
  const ip = clientIp(req);
  if (banned.has(ip)) {
    send(ws, { t: 'kicked', message: 'You have been banned from Floorplan by a moderator.' });
    ws.close();
    return;
  }
  shareOnline();
  send(ws, { t: 'lobbies', list: lobbyList() });
  const client: Client = {
    ws, memberId: nextMemberId++, name: 'Player', team: 0, loadout: [...DEFAULT_LOADOUT], attach: [[...NO_ATTACH], [...NO_ATTACH]], gear: [...DEFAULT_GEAR], roles: [...DEFAULT_ROLE_GADGETS], cushion: CUSHION.default, lobby: null, playerId: null, inputs: new InputQueue(), spectate: newSpectateState(), killcam: newKillcamState(), chat: new ChatLimiter(), marks: new MarkLimiter(), ip, mod: false, modTried: 0,
  };
  clients.add(client);

  homeScreen.add(client);

  ws.on('message', (data) => {
    let msg: ClientMessage;
    try { msg = JSON.parse(String(data)); } catch { return; }
    if (!msg || typeof msg !== 'object') return;

    if (msg.t === 'input') {
      if (client.playerId !== null && msg.input) client.inputs.push(msg.input);
    } else if (msg.t === 'create' && !client.lobby) {
      const code = freeCode();
      if (!code) { send(ws, { t: 'error', message: 'Every lobby code is in use right now. Try again in a minute.' }); return; }
      client.name = cleanName(msg.name);
      const lobby: Lobby = { code, members: [], host: client, game: null, sentMap: null, mode: DEFAULT_MODE, unlimited: false, isPublic: msg.public !== false, listedRound: 0, mapPick: DEFAULT_PICK, lastEnv: null, timePick: DEFAULT_TIME, mapSize: DEFAULT_SIZE, custom: null, training: null, recorder: new KillcamRecorder(), mission: 0, rules: DEFAULT_RULES };
      if (typeof msg.mission === 'number') { lobby.mode = 'missions'; lobby.mission = cleanMission(msg.mission); }
      lobbies.set(code, lobby);
      addToLobby(client, lobby);
      console.log(`${client.name} created lobby ${code} (${lobbies.size} lobbies)`);
    } else if (msg.t === 'join' && !client.lobby) {
      const code = String(msg.code ?? '').trim();
      const lobby = lobbies.get(code);
      if (!lobby || lobby.training) { send(ws, { t: 'error', message: `No lobby with code ${code || '??'}. Check the code with your friend.` }); return; }
      if (lobby.members.length >= lobbyCap(lobby)) {
        send(ws, { t: 'error', message: lobby.unlimited ? `Lobby ${code} is full.` : `Lobby ${code} is full (2 vs 2). The host can switch it to Unlimited.` });
        return;
      }
      client.name = uniqueName(lobby.members, cleanName(msg.name));
      chatNotice(lobby, `${client.name} joined`);
      addToLobby(client, lobby);
      console.log(`${client.name} joined lobby ${code}`);
    } else if (msg.t === 'team' && client.lobby && !client.lobby.game && !MODES[client.lobby.mode].coop) {
      const team = msg.team === 1 ? 1 : 0;
      if (teamCount(client.lobby, team) < teamCap(client.lobby)) client.team = team;
      sendLobby(client.lobby);
    } else if (msg.t === 'loadout') {
      client.loadout = cleanLoadout(msg.loadout?.[0], msg.loadout?.[1]);
      client.attach = [cleanAttach(client.loadout[0], msg.attach?.[0]), cleanAttach(client.loadout[1], msg.attach?.[1])];
      if (msg.gear) client.gear = cleanGear(msg.gear);
      if (msg.roles) client.roles = cleanRoleGadgets(msg.roles);
      if (client.lobby?.game && client.playerId !== null) client.lobby.game.setLoadout(client.playerId, client.loadout, client.gear, client.roles, client.attach);
      if (client.lobby) sendLobby(client.lobby);
    } else if (msg.t === 'cushion') {
      const c = Number(msg.cushion);
      client.cushion = Number.isFinite(c) ? Math.min(100, Math.max(0, Math.round(c))) : CUSHION.default;
      if (client.lobby?.game && client.playerId !== null) client.lobby.game.setCushion(client.playerId, client.cushion);
    } else if (msg.t === 'start' && client.lobby && client.lobby.host === client && !client.lobby.game) {
      startMatch(client.lobby);
    } else if (msg.t === 'mode' && client.lobby && client.lobby.host === client && !client.lobby.game) {
      client.lobby.mode = cleanMode(msg.mode);
      if (MODES[client.lobby.mode].coop) for (const m of client.lobby.members) m.team = 0; // co-op: everyone together
      sendLobby(client.lobby);
    } else if (msg.t === 'map' && client.lobby && client.lobby.host === client && !client.lobby.game) {
      const pick = cleanPick(msg.pick);
      if (pick === 'custom') {
        const made = mapFromCode(String(msg.code ?? ''));
        if (typeof made === 'string') { send(ws, { t: 'error', message: made }); return; }
        client.lobby.custom = { name: made.name, code: String(msg.code).replace(/\s+/g, ''), map: made.map };
        console.log(`Lobby ${client.lobby.code}: custom map "${made.name}"`);
      }
      client.lobby.mapPick = pick === 'custom' && !client.lobby.custom ? DEFAULT_PICK : pick;
      sendLobby(client.lobby);
    } else if (msg.t === 'mission' && client.lobby && client.lobby.host === client && !client.lobby.game) {
      client.lobby.mission = cleanMission(msg.index);
      sendLobby(client.lobby);
    } else if (msg.t === 'time' && client.lobby && client.lobby.host === client && !client.lobby.game) {
      client.lobby.timePick = cleanTime(msg.pick);
      sendLobby(client.lobby);
    } else if (msg.t === 'mapsize' && client.lobby && client.lobby.host === client && !client.lobby.game) {
      client.lobby.mapSize = cleanSize(msg.size);
      sendLobby(client.lobby);
    } else if (msg.t === 'rules' && client.lobby && client.lobby.host === client && !client.lobby.game && !client.lobby.training) {
      client.lobby.rules = cleanRules(msg.rules);
      sendLobby(client.lobby);
    } else if (msg.t === 'privacy' && client.lobby && client.lobby.host === client && !client.lobby.training) {
      client.lobby.isPublic = !!msg.public;
      sendLobby(client.lobby);
    } else if (msg.t === 'size' && client.lobby && client.lobby.host === client && !client.lobby.game && !client.lobby.training) {
      setLobbySize(client.lobby, !!msg.unlimited);
    } else if (msg.t === 'end' && client.lobby && client.lobby.host === client && client.lobby.game) {
      endMatch(client.lobby);
    } else if (msg.t === 'training' && !client.lobby) {
      client.name = cleanName(msg.name);
      startTraining(client);
    } else if (msg.t === 'training-action' && client.lobby?.training && TRAINING_ACTIONS.includes(msg.action)) {
      client.lobby.training.action(msg.action);
    } else if (msg.t === 'mod') {
      modLogin(client, msg.key);
    } else if (msg.t === 'chat' && client.lobby && !client.lobby.training) {
      const text = cleanChat(msg.text);
      const cmd = client.mod ? parseModCommand(text) : null;
      if (cmd) runModCommand(client, cmd);
      else if (!muted.has(client.ip)) sendChat(client, msg.text, !!msg.team);
      else if (text) send(client.ws, { t: 'chat', from: '', fromTeam: -1, text: 'A moderator muted you: nobody can see your messages.', team: false });
    } else if (msg.t === 'range-spawn' && client.lobby?.training && typeof msg.count === 'number') {
      client.lobby.training.spawnTools(msg.behavior, msg.count);
    } else if (msg.t === 'range-clear' && client.lobby?.training) {
      client.lobby.training.clearTools();
    } else if (msg.t === 'mark' && client.lobby?.game && client.playerId !== null) {
      sendMark(client, msg);
    } else if (msg.t === 'leave' && client.lobby) {
      const lobby = client.lobby;
      leaveLobby(client);
      chatNotice(lobby, `${client.name} left`);
      send(ws, { t: 'left' });
      send(ws, { t: 'lobbies', list: lobbyList() }); // back on the home screen: show what's open now
    }
  });

  ws.on('close', () => {
    homeScreen.delete(client);
    clients.delete(client);
    const lobby = client.lobby;
    if (lobby) { leaveLobby(client); chatNotice(lobby, `${client.name} left`); }
    shareOnline();
  });
});

// --- Moderator tools ------------------------------------------------------------------
// Only browsers that know MOD_KEY (a Fly.io secret) become moderators. Bans and mutes are kept by
// the address a player connects from, and last until the server restarts (every deploy restarts it).

const MOD_KEY = process.env.MOD_KEY;
const clients = new Set<Client>(); // every open connection
const banned = new Map<string, string>(); // address -> the name they had when banned
const muted = new Set<string>(); // addresses whose chat goes nowhere

/** The player's real address. Fly.io puts it in fly-client-ip; locally it's the socket's. */
function clientIp(req: IncomingMessage): string {
  const fly = req.headers['fly-client-ip'];
  if (typeof fly === 'string' && fly) return fly;
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  return req.socket.remoteAddress ?? '?';
}

function modLogin(client: Client, key: unknown): void {
  const now = Date.now();
  if (now - client.modTried < 2000) return; // one try every 2 seconds, so the key can't be guessed quickly
  client.modTried = now;
  client.mod = isModKey(key, MOD_KEY);
  send(client.ws, { t: 'mod', on: client.mod });
  if (client.mod) console.log(`Moderator logged in from ${client.ip}`);
}

/** A grey line only this one player sees. */
function tell(client: Client, text: string): void {
  send(client.ws, { t: 'chat', from: '', fromTeam: -1, text, team: false });
}

/** Sends someone back to the home screen with a message. */
function kick(target: Client, message: string): void {
  const lobby = target.lobby;
  if (lobby) {
    leaveLobby(target);
    chatNotice(lobby, `${target.name} was removed by a moderator`);
  }
  send(target.ws, { t: 'left' });
  send(target.ws, { t: 'kicked', message });
  send(target.ws, { t: 'lobbies', list: lobbyList() });
}

function runModCommand(mod: Client, cmd: ModCommand): void {
  const lobby = mod.lobby!;
  const others = lobby.members.filter((m) => m !== mod);
  const pick = (who: string, people: Client[] = others): Client | null => {
    const found = matchName(people, who);
    if (typeof found === 'string') { tell(mod, found); return null; }
    return found;
  };
  switch (cmd.cmd) {
    case 'help':
      for (const line of MOD_HELP) tell(mod, line);
      return;
    case 'players':
      tell(mod, `Lobby ${lobby.code}: ${lobby.members.map((m) => `${m.name}${m === lobby.host ? ' (host)' : ''}${muted.has(m.ip) ? ' (muted)' : ''}`).join(', ')}`);
      return;
    case 'kick': {
      const t = pick(cmd.who); if (!t) return;
      kick(t, 'A moderator removed you from the lobby.');
      tell(mod, `Kicked ${t.name}.`);
      console.log(`Moderator kicked ${t.name} (${t.ip}) from lobby ${lobby.code}`);
      return;
    }
    case 'ban': {
      const t = pick(cmd.who); if (!t) return;
      if (t.ip === mod.ip) { tell(mod, `${t.name} plays from your own network, so a ban would block you too. Try /kick.`); return; }
      banned.set(t.ip, t.name);
      // Everyone on that address goes (the same person in another tab).
      for (const c of [...clients]) if (c.ip === t.ip) { kick(c, 'You have been banned from Floorplan by a moderator.'); c.ws.close(); }
      tell(mod, `Banned ${t.name}. /unban ${t.name} to undo. Bans clear when the server restarts.`);
      console.log(`Moderator banned ${t.name} (${t.ip})`);
      return;
    }
    case 'bans':
      tell(mod, banned.size ? `Banned: ${[...banned.values()].join(', ')}` : 'Nobody is banned.');
      return;
    case 'unban': {
      const list = [...banned].map(([ip, name]) => ({ ip, name }));
      const found = matchName(list, cmd.who);
      if (typeof found === 'string') { tell(mod, list.length ? found.replace('/players', '/bans') : 'Nobody is banned.'); return; }
      banned.delete(found.ip);
      tell(mod, `Unbanned ${found.name}.`);
      return;
    }
    case 'mute': case 'unmute': {
      const t = pick(cmd.who); if (!t) return;
      if (cmd.cmd === 'mute') muted.add(t.ip); else muted.delete(t.ip);
      tell(mod, `${cmd.cmd === 'mute' ? 'Muted' : 'Unmuted'} ${t.name}.`);
      return;
    }
    case 'host': {
      const t = cmd.who.toLowerCase() === 'me' ? mod : pick(cmd.who, lobby.members); if (!t) return;
      lobby.host = t;
      sendLobby(lobby);
      chatNotice(lobby, `${t.name} is the host now`);
      return;
    }
    case 'end':
      if (!lobby.game) { tell(mod, 'No match is running in this lobby.'); return; }
      endMatch(lobby);
      chatNotice(lobby, 'A moderator ended the match');
      return;
    case 'lobbies': {
      const list = [...lobbies.values()].filter((l) => !l.training);
      if (!list.length) { tell(mod, 'No lobbies open.'); return; }
      for (const l of list) tell(mod, `${l.code}${l.isPublic ? '' : ' (private)'}${l.game ? ' playing' : ''}: ${l.members.map((m) => m.name).join(', ')}`);
      return;
    }
    case 'goto': {
      const target = lobbies.get(cmd.code);
      if (!target || target.training) { tell(mod, `No lobby ${cmd.code || '??'}. Type /lobbies to see them.`); return; }
      if (target === lobby) { tell(mod, 'You are already in that lobby.'); return; }
      leaveLobby(mod);
      chatNotice(lobby, `${mod.name} left`);
      send(mod.ws, { t: 'left' });
      mod.name = uniqueName(target.members, mod.name);
      addToLobby(mod, target); // moderators get in even when it's private or full
      chatNotice(target, `${mod.name} joined`);
      return;
    }
    case 'close': {
      const target = lobbies.get(cmd.code);
      if (!target || target.training) { tell(mod, `No lobby ${cmd.code || '??'}. Type /lobbies to see them.`); return; }
      const here = target === lobby;
      for (const m of [...target.members]) if (m !== mod) kick(m, 'A moderator closed the lobby.');
      if (here) { leaveLobby(mod); send(mod.ws, { t: 'left' }); send(mod.ws, { t: 'lobbies', list: lobbyList() }); }
      else tell(mod, `Closed lobby ${cmd.code}.`);
      return;
    }
    case 'announce': {
      if (!cmd.text) { tell(mod, 'Type a message after /announce.'); return; }
      const msg = JSON.stringify({ t: 'chat', from: '', fromTeam: -1, text: `Moderator: ${cmd.text}`, team: false } satisfies ServerMessage);
      for (const l of lobbies.values()) if (!l.training) for (const m of l.members) if (m.ws.readyState === m.ws.OPEN) m.ws.send(msg);
      return;
    }
    case 'doors': case 'windows': case 'walls': case 'hotbox': case 'chaos': {
      const game = lobby.game;
      if (!game || lobby.training) { tell(mod, 'Start a match first: these work in a running match.'); return; }
      const all = cmd.cmd === 'chaos';
      const done: string[] = [];
      if (all || cmd.cmd === 'doors') done.push(`${game.modBreakDoors()} doors blown off`);
      if (all || cmd.cmd === 'walls') done.push(`${game.modBreakWalls()} walls blown open`);
      if (all || cmd.cmd === 'windows') done.push(`${game.modBreakWindows()} windows smashed`);
      if (all || cmd.cmd === 'hotbox') { game.modHotbox(); done.push('the whole map smoked out'); }
      chatNotice(lobby, all ? `CHAOS! ${done.join(', ')}.` : cmd.cmd === 'hotbox' ? 'Hotbox! The whole map is smoked out.' : `Moderator: ${done[0]}.`);
      return;
    }
    case 'unknown':
      tell(mod, `There's no /${cmd.word} command. Type /help.`);
      return;
  }
}

// --- Text chat ---------------------------------------------------------------------

/** The team a lobby member is on right now (in a match the game may have moved them). */
function currentTeam(c: Client): number {
  const p = c.playerId !== null ? c.lobby?.game?.players.find((pl) => pl.id === c.playerId) : undefined;
  return p ? p.team : c.team;
}

/** Passes a chat message to everyone in the sender's lobby (team: only their teammates). */
function sendChat(client: Client, raw: unknown, team: boolean): void {
  const lobby = client.lobby!;
  const text = cleanChat(raw);
  if (!text) return;
  if (!client.chat.take(Date.now() / 1000)) {
    send(client.ws, { t: 'chat', from: '', fromTeam: -1, text: 'Slow down a little: too many messages.', team: false });
    return;
  }
  const ffa = !hasMates(MODES[lobby.mode]);
  const fromTeam = currentTeam(client);
  const msg = JSON.stringify({ t: 'chat', from: client.name, fromTeam: ffa ? -1 : fromTeam, text, team: team && !ffa } satisfies ServerMessage);
  for (const m of lobby.members) if (hearsChat(team, ffa, fromTeam, currentTeam(m)) && m.ws.readyState === m.ws.OPEN) m.ws.send(msg);
}

// --- Pings and quick callouts -------------------------------------------------------

let nextMarkId = 1;

/** Passes a ping (or a callout from the wheel) to the sender's team. Free-for-all has no team: only you see it.
 *  Callouts also go in team chat, so they're in the log if you missed the marker. */
function sendMark(client: Client, raw: { x?: unknown; y?: unknown; kind?: unknown; call?: unknown }): void {
  const lobby = client.lobby!, game = lobby.game!;
  const clean = cleanMark(raw, game.map.width, game.map.height);
  if (!clean || !client.marks.take(Date.now() / 1000)) return;
  const mark: Mark = { id: nextMarkId++, by: client.playerId!, name: client.name, ...clean };
  const ffa = !hasMates(MODES[lobby.mode]);
  const team = currentTeam(client);
  const to = lobby.members.filter((m) => m === client || (!ffa && currentTeam(m) === team));
  const msg = JSON.stringify({ t: 'mark', mark } satisfies ServerMessage);
  const line = clean.call >= 0 && !ffa && !lobby.training
    ? JSON.stringify({ t: 'chat', from: client.name, fromTeam: team, text: CALLOUTS[clean.call].text, team: true } satisfies ServerMessage)
    : null;
  for (const m of to) {
    if (m.ws.readyState !== m.ws.OPEN) continue;
    m.ws.send(msg);
    if (line) m.ws.send(line);
  }
}

/** A grey line for everyone in a lobby, like "Sam joined". */
function chatNotice(lobby: Lobby, text: string): void {
  if (lobby.training || !lobby.members.length) return;
  const msg = JSON.stringify({ t: 'chat', from: '', fromTeam: -1, text, team: false } satisfies ServerMessage);
  for (const m of lobby.members) if (m.ws.readyState === m.ws.OPEN) m.ws.send(msg);
}

function cleanName(name: unknown): string {
  return String(name ?? '').replace(/[^\w .-]/g, '').trim().slice(0, 16) || 'Player';
}

/** A random unused code from 10 to 99, or null if all 90 are taken. */
function freeCode(): string | null {
  const free: string[] = [];
  for (let n = 10; n <= 99; n++) if (!lobbies.has(String(n))) free.push(String(n));
  return free.length ? free[Math.floor(Math.random() * free.length)] : null;
}

function teamCount(lobby: Lobby, team: number): number {
  return lobby.members.filter((m) => m.team === team).length;
}

/** Host switched between 2 vs 2 and Unlimited. Back to 2 vs 2 only works with 4 or fewer in the lobby;
 *  anyone over 2 on a team moves to the other team. */
function setLobbySize(lobby: Lobby, unlimited: boolean): void {
  if (!unlimited && lobby.members.length > MAX_LOBBY) {
    send(lobby.host.ws, { t: 'error', message: `There are ${lobby.members.length} players here. 2 vs 2 fits 4.` });
    return;
  }
  lobby.unlimited = unlimited;
  if (!unlimited && !MODES[lobby.mode].coop) {
    for (const team of [0, 1]) {
      while (teamCount(lobby, team) > MAX_PER_TEAM) [...lobby.members].reverse().find((m) => m.team === team)!.team = 1 - team;
    }
  }
  sendLobby(lobby);
}

function addToLobby(client: Client, lobby: Lobby): void {
  client.lobby = lobby;
  client.team = MODES[lobby.mode].coop ? 0 : teamCount(lobby, 0) <= teamCount(lobby, 1) ? 0 : 1; // the smaller team
  lobby.members.push(client);
  sendLobby(lobby);
  if (lobby.game) joinGame(client, lobby.game); // match already running: jump straight in
}

function leaveLobby(client: Client): void {
  const lobby = client.lobby;
  if (!lobby) return;
  lobby.members = lobby.members.filter((m) => m !== client);
  if (lobby.game && client.playerId !== null) lobby.game.removePlayer(client.playerId);
  client.lobby = null;
  client.playerId = null;
  client.inputs.clear();
  if (lobby.members.length === 0) {
    lobbies.delete(lobby.code); // empty: the code is free again
    shareLobbies();
    console.log(`${lobby.training ? 'Training range' : 'Lobby'} ${lobby.code} closed (${lobbies.size} lobbies)`);
    return;
  }
  if (lobby.host === client) lobby.host = lobby.members[0];
  sendLobby(lobby);
}

function sendLobby(lobby: Lobby): void {
  if (lobby.training) return; // no lobby screen in training
  shareLobbies(); // something the lobby browser shows may have changed
  const members = lobby.members.map((m) => ({ id: m.memberId, name: m.name, team: m.team, loadout: m.loadout, gear: m.gear, roles: m.roles }));
  for (const m of lobby.members) {
    send(m.ws, { t: 'lobby', code: lobby.code, name: lobbyName(lobby.host.name), public: lobby.isPublic, you: m.memberId, host: lobby.host.memberId, members, playing: !!lobby.game, mode: lobby.mode, mapPick: lobby.mapPick, timePick: lobby.timePick, mapSize: lobby.mapSize, custom: lobby.custom ? { name: lobby.custom.name, code: lobby.custom.code } : undefined, unlimited: lobby.unlimited, mission: { day: dayKey(), index: lobby.mission }, rules: lobby.rules });
  }
}

function startMatch(lobby: Lobby): void {
  if (lobby.mode === 'missions') { startMission(lobby); return; }
  const game = new Game(newMap(lobby), lobby.mode);
  game.custom = lobby.rules;
  lobby.game = game;
  lobby.sentMap = game.baseMap;
  for (const m of lobby.members) joinGame(m, game);
  // Custom games: the host's bots join the smaller team, one at a time.
  // Battle royale: bots fill the match up to 16 players.
  const bots = isRoyale(lobby.mode) ? Math.max(0, ROYALE.players - lobby.members.length) : lobby.rules.bots;
  if (bots > 0 && !MODES[lobby.mode].coop) new TeamBots(game, bots, lobby.rules.botLevel, lobby.rules.banned);
  game.resetMatch(); // everyone to their spawn, round 1
  if (lobby.mode === 'laststand') new LastStand(game); // co-op against bots: one map for the whole game
  else game.nextMap = () => newMap(lobby); // from round 2 on, every round gets a new map
  sendLobby(lobby);
  console.log(`Lobby ${lobby.code} started a match with ${lobby.members.length} players`);
}

/** Missions: today's mission, in its own map, with the bots and objectives set up by MissionDirector. */
function startMission(lobby: Lobby): void {
  const plan = missionFor(dayKey(), lobby.mission);
  const map = generateMap(plan.env, plan.seed, plan.size);
  if (plan.twists.includes('night')) map.night = true;
  const game = new Game(map, 'missions');
  lobby.game = game;
  lobby.sentMap = game.baseMap;
  for (const m of lobby.members) joinGame(m, game);
  game.resetMatch();
  new MissionDirector(game, plan);
  sendLobby(lobby);
  console.log(`Lobby ${lobby.code} started mission ${plan.id} "${plan.name}" (${plan.env}, ${plan.tasks.join('+')}) with ${lobby.members.length} players`);
}

function cleanMission(n: unknown): number {
  const i = Math.floor(Number(n));
  return i >= 0 && i <= 2 ? i : 0;
}

/** Host ended the match: everyone goes back to the lobby, where the host can pick another mode. */
function endMatch(lobby: Lobby): void {
  lobby.game = null;
  lobby.sentMap = null;
  for (const m of lobby.members) {
    m.playerId = null;
    m.inputs.clear();
    send(m.ws, { t: 'ended' });
  }
  sendLobby(lobby);
  console.log(`Lobby ${lobby.code} ended its match`);
}

/** Training range: a private lobby with just you and the bots. Its code isn't a number, so nobody can join it. */
function startTraining(client: Client): void {
  const game = new Game();
  const training = new Training(game);
  const lobby: Lobby = { code: `training-${client.memberId}`, members: [client], host: client, game, sentMap: game.baseMap, training, mode: DEFAULT_MODE, unlimited: false, isPublic: false, listedRound: 0, mapPick: 'house', lastEnv: null, timePick: 'day', mapSize: DEFAULT_SIZE, custom: null, recorder: new KillcamRecorder(), mission: 0, rules: DEFAULT_RULES };
  lobbies.set(lobby.code, lobby);
  client.lobby = lobby;
  client.team = 0;
  const p = game.addPlayer(client.name, 1, 0, client.loadout, client.gear, undefined, client.attach)!;
  client.playerId = p.id;
  client.spectate = newSpectateState();
  client.killcam = newKillcamState();
  p.cushion = client.cushion;
  client.inputs.clear();
  send(client.ws, { t: 'started', id: p.id, team: 0, training: true });
  send(client.ws, { t: 'map', map: game.baseMap });
  console.log(`${client.name} opened the training range (${lobbies.size} lobbies)`);
}

function joinGame(client: Client, game: Game): void {
  const lobby = client.lobby!;
  // With bots in the match, a team can be "full" of bots: there's always room for a person.
  const perTeam = MODES[game.mode].coop || game.botDriver ? UNLIMITED_CEILING : teamCap(lobby);
  const p = game.addPlayer(client.name, perTeam, client.team, client.loadout, client.gear, client.roles, client.attach)
    ?? game.addPlayer(client.name, perTeam, undefined, client.loadout, client.gear, client.roles, client.attach);
  if (!p) return;
  if (!MODES[game.mode].ffa) client.team = p.team; // free-for-all teams are just for the match; keep your lobby team
  client.playerId = p.id;
  client.spectate = newSpectateState();
  client.killcam = newKillcamState();
  p.cushion = client.cushion;
  client.inputs.clear();
  send(client.ws, { t: 'started', id: p.id, team: p.team });
  send(client.ws, { t: 'map', map: game.baseMap });
}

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
    const sendNow = ++tickCount % SEND_EVERY === 0;
    for (const lobby of lobbies.values()) {
      const game = lobby.game;
      if (!game) continue;
      if (game.round !== lobby.listedRound) { lobby.listedRound = game.round; shareLobbies(); }
      const inputs = new Map<number, InputState>();
      const hold = new Set<number>();
      for (const c of lobby.members) {
        if (c.playerId === null) continue;
        const use = c.inputs.take();
        if (!use.length) { hold.add(c.playerId); continue; } // late: wait for it rather than guess
        if (use.length === 2) {
          // Catching up: the older input runs first, and its button presses still count for spectating.
          const p = game.players.find((q) => q.id === c.playerId);
          if (p) game.catchUp(p, use[0], TICK);
          use[1].firePressed ||= use[0].firePressed;
          use[1].steadyPressed ||= use[0].steadyPressed;
        }
        inputs.set(c.playerId, use[use.length - 1]);
      }
      game.step(inputs, TICK, hold);
      // Dead players click (or tap) to watch the next living teammate, right click for the previous one.
      for (const c of lobby.members) {
        const p = c.playerId === null ? undefined : game.players.find((q) => q.id === c.playerId);
        if (!p) continue;
        const input = inputs.get(p.id);
        // First the killcam (a click skips it), then spectating.
        if (updateKillcam(game, p, c.killcam, lobby.recorder, !!input?.firePressed)) {
          if (c.killcam.killer < 0) c.spectate.deadSince = game.time - DEATH_LINGER; // replay's over: straight to a teammate
          continue;
        }
        updateSpectate(game, p, c.spectate, input?.firePressed ? 1 : input?.steadyPressed ? -1 : 0);
      }
      // A mission ended and its result has been shown: everyone back to the lobby to pick the next one.
      if (game.director instanceof MissionDirector && game.director.over(game)) { endMatch(lobby); continue; }
      if (game.baseMap !== lobby.sentMap) {
        // A new round started in a new house: everyone needs it before the next snapshot.
        lobby.sentMap = game.baseMap;
        for (const c of lobby.members) if (c.playerId !== null) send(c.ws, { t: 'map', map: game.baseMap });
      }
      if (sendNow) {
        lobby.recorder.record(game);
        const training = lobby.training?.view();
        for (const c of lobby.members) {
          if (c.playerId === null) continue;
          const p = game.players.find((q) => q.id === c.playerId);
          const killcam = p ? killcamFrame(game, p, c.killcam, lobby.recorder) : undefined;
          send(c.ws, { ...snapshotFor(game, c.playerId, c.spectate.watching), training, killcam, ack: c.inputs.ack });
        }
      }
    }
  }
}, 1000 / 120);

http.listen(PORT, () => {
  console.log(`Floorplan game server listening on port ${PORT}`);
});

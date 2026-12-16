import '@fontsource/barlow-condensed/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import './menus.css';
import './canvassafe';
import { Game, type Player } from '../sim/game';
import { angleDiff } from '../sim/geometry';
import { LocalController, RawInput } from './input';
import { kitAttach, kitLabel, LoadoutPicker, savedKit, type Kit } from './loadout';
import { Connection, type ReceivedSnapshot } from './net';
import { latestLife, Predictor } from './predict';
import { drawGhost, drawRoster, drawSpectating, drawView, guessDoor, screenToWorld, worldToScreen, type View } from './render';
import { GHOST, GHOST_SEES_ALL, GHOST_SPEED } from '../sim/spectate';
import { drawKillFeed } from './modehud';
import { drawBlackout, drawKillcam } from './killcamhud';
import { blackoutFor, type KillcamFrame } from '../sim/killcam';
import { hasMates, isRoyale, MODE_LIST, MODES, ROYALE } from '../sim/modes';
import { drawBigMap, drawMiniMap, drawPlacement, drawSafeArrow } from './royalehud';
import { dailyMissions, dayKey, TIERS } from '../sim/missionplan';
import { buildMissionBoard, missionCard, saveStars, starsFor } from './missionboard';
import { ENV_LIST, ENVS, SIZE_LIST, SIZES } from '../sim/environments';
import { TIME_LIST } from '../sim/night';
import { buildSettings } from './home';
import { closePatchNotes, initPatchNotes } from './patchnotes';
import { binds, controlsHint, isMenuKey, key } from './keybinds';
import { drawScoreboard } from './scoreboard';
import { LOOK_AHEAD_DISTANCE, onSettingsChange, settings } from './settings';
import { audio, type Surface } from './audio';
import { soundViz } from './soundviz';
import { pointInRect } from '../sim/geometry';
import { TouchControls } from './touch';
import { ChatBox } from './chat';
import { ReactionTimer, seconds } from './rangetools';
import type { RangeBehavior } from '../sim/training';
import { MapEditor, savedMaps, saveSharedMap } from './editor';
import { clearThumb, showThumb } from './mapthumbs';
import type { LobbyInfo } from '../sim/protocol';
import { RulesPanel } from './rulespanel';
import { marks, drawWheel, WHEEL_RADIUS, WHEEL_DEAD_ZONE } from './marks';
import { CALLOUTS, pickTarget, wheelSlot } from '../sim/marks';
import type { EnvId } from '../sim/map';
import { ANY_FILTER, detailLabel, filterListings, hasRoom, mapLabel, statusLabel, type ListingFilter, type LobbyListing } from '../sim/lobbylist';

/** Online client: joins the server, sends your input 60 times a second, and draws what the
 *  server says you can see. Your own player is predicted (see predict.ts) so moving and shooting
 *  react instantly. Other players are shown slightly in the past (INTERP_DELAY) so they move
 *  smoothly between the server's 30 updates per second. */

const TICK = 1 / 60;
const KILLCAM_VIEW = -3; // lastWatched while the killcam plays
const INTERP_DELAY = 75; // ms: a bit over two server updates, enough to hide uneven arrival
/** Game time of the other players as they're drawn right now (INTERP_DELAY in the past). */
let shownTime = -1;
const WORLD_HEIGHT_ON_SCREEN = 900;
/** The line of controls at the top left, built from your keybinds (empty if turned off in Settings). */
function hint(training: boolean): string {
  if (!settings.showHint) return '';
  if (training) return `Training range · ${key('interact')} at a green terminal: fill a building, change enemy mix or difficulty · Esc or \`: range tools, menu & loadout\n${controlsHint()}`;
  return `Esc or \`: menu & loadout · ${controlsHint()}   (gamepad works too)`;
}
const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const menu = $<HTMLDivElement>('menu');
const playForm = $<HTMLFormElement>('play-form');
const nameInput = $<HTMLInputElement>('name');
const codeInput = $<HTMLInputElement>('code-input');
const createButton = $<HTMLButtonElement>('create');
const menuStatus = $<HTMLParagraphElement>('menu-status');
const DISCONNECTED = 'Disconnected from the server.';

const lobbyScreen = $<HTMLDivElement>('lobby');
const lobbyCode = $<HTMLDivElement>('lobby-code');
const teamLists = [$<HTMLUListElement>('team-0'), $<HTMLUListElement>('team-1')];
const switchButton = $<HTMLButtonElement>('switch-team');
const startButton = $<HTMLButtonElement>('start');
const lobbyStatus = $<HTMLParagraphElement>('lobby-status');

const pauseScreen = $<HTMLDivElement>('pause');
const modeButtons = $<HTMLDivElement>('modes');
const modeBlurb = $<HTMLParagraphElement>('mode-blurb');
const endMatchButton = $<HTMLButtonElement>('end-match');

// Game mode buttons in the lobby. Only the host can click them; everyone sees the pick.
for (const m of MODE_LIST) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = m.name;
  b.dataset.id = m.id;
  b.title = m.blurb;
  b.addEventListener('click', () => conn?.send({ t: 'mode', mode: m.id }));
  modeButtons.append(b);
}
// Map buttons in the lobby: Random (a different kind of place every round) or one kind every round.
const mapButtons = $<HTMLDivElement>('maps');
const mapBlurb = $<HTMLParagraphElement>('map-blurb');
const RANDOM_BLURB = 'Every round is a new place: any of the twelve maps, never the same one twice in a row.';
const CUSTOM_BLURB = 'A map drawn in the Map editor. Pick one you saved, or paste a code a friend sent.';
const customBox = $<HTMLDivElement>('custom-map');
const customSaved = $<HTMLSelectElement>('custom-saved');
const customCode = $<HTMLInputElement>('custom-code');
/** A few words under each map card's name. */
const MAP_SHORT: Record<string, string> = {
  random: 'A new place every round', house: 'Yard, kitchen, bedrooms', bank: 'Tellers, offices, vault', office: 'Cubicles, glass rooms',
  warehouse: 'Shelving, forklifts, catwalk', apartment: 'Hallway, lots of doors', compound: 'Walls, gates, courtyard',
  ship: 'Containers, steel corridors, bridge', subway: 'Platforms, train car, tunnels', prison: 'Cell tiers, yard, guard tower',
  mansion: 'Staircase, library, wine cellar', cartel: 'Jungle, refinery sheds', embassy: 'Garden, balcony, records room', custom: 'Drawn in the Map editor',
};
const mapThumbs = new Map<string, HTMLCanvasElement>(); // map card id -> its picture
for (const m of [{ id: 'random', name: 'Random', blurb: RANDOM_BLURB }, ...ENV_LIST, { id: 'custom', name: 'Custom', blurb: CUSTOM_BLURB }]) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'lr-map';
  b.dataset.id = m.id;
  b.title = m.blurb;
  const pic = document.createElement('span');
  pic.className = 'lr-pic' + (m.id === 'random' || m.id === 'custom' ? ' plain' : '');
  pic.dataset.mark = m.id === 'random' ? '?' : m.id === 'custom' ? '✎' : '';
  const canvas = document.createElement('canvas');
  pic.append(canvas);
  if (m.id !== 'random') mapThumbs.set(m.id, canvas);
  const name = document.createElement('b');
  name.textContent = m.name;
  const short = document.createElement('small');
  short.textContent = MAP_SHORT[m.id] ?? '';
  b.append(pic, name, short);
  if (m.id === 'custom') b.addEventListener('click', () => { fillCustomSaved(); customBox.hidden = !customBox.hidden; });
  else b.addEventListener('click', () => { customBox.hidden = true; conn?.send({ t: 'map', pick: m.id as 'random' }); });
  mapButtons.append(b);
}
/** The host's saved maps, for the lobby's Custom map picker. */
function fillCustomSaved(): void {
  const maps = savedMaps();
  customSaved.replaceChildren(...maps.map((m) => { const o = document.createElement('option'); o.value = m.code; o.textContent = m.name; return o; }));
  if (!maps.length) { const o = document.createElement('option'); o.value = ''; o.textContent = 'No saved maps yet (Map editor)'; customSaved.append(o); }
  customSaved.disabled = $<HTMLButtonElement>('custom-use').disabled = !maps.length;
}
function useCustom(code: string): void {
  if (!code.trim()) return;
  lobbyStatus.textContent = '';
  customBox.hidden = true;
  conn?.send({ t: 'map', pick: 'custom', code: code.trim() });
}
$('custom-use').addEventListener('click', () => useCustom(customSaved.value));
$('custom-paste').addEventListener('click', () => useCustom(customCode.value));
$('custom-save').addEventListener('click', () => {
  const c = conn?.lobby?.custom;
  if (!c) return;
  saveSharedMap(c.name, c.code);
  $('custom-save').textContent = 'Saved to My maps';
});

// Map editor: opens from the home screen. "Play it" makes a lobby on the map you drew.
const editor = new MapEditor();
document.body.append(editor.root);
let pendingCustom: string | null = null; // a map to pick as soon as our new lobby exists
$('open-editor').addEventListener('click', () => { menu.hidden = true; editor.open(); });
editor.onClose = () => { menu.hidden = false; };
editor.onPlay = (code) => {
  menu.hidden = false;
  pendingCustom = code;
  void connectAndSend({ t: 'create', name: playerName(), public: newPublic });
};
// Map size: Tiny .. Gigantic. Only the host can pick. Custom maps keep the size they were drawn at.
const mapSizeButtons = $<HTMLDivElement>('mapsizes');
const mapSizeBlurb = $<HTMLParagraphElement>('mapsize-blurb');
for (const s of SIZE_LIST) {
  const b = document.createElement('button');
  b.type = 'button';
  const icon = document.createElement('i'); // a little building that grows with the size
  icon.style.width = `${Math.round(22 * s.scale.len)}px`;
  icon.style.height = `${Math.round(18 * s.scale.depth)}px`;
  b.append(icon, s.name);
  b.dataset.id = s.id;
  b.title = s.blurb;
  b.addEventListener('click', () => conn?.send({ t: 'mapsize', size: s.id }));
  mapSizeButtons.append(b);
}
// Time of day: Day, Night (lights off, flashlights) or Mixed. Only the host can pick.
const timeButtons = $<HTMLDivElement>('times');
const timeBlurb = $<HTMLParagraphElement>('time-blurb');
for (const t of TIME_LIST) {
  const b = document.createElement('button');
  b.type = 'button';
  const icon = document.createElement('span');
  icon.className = 'lr-icon';
  icon.textContent = t.id === 'day' ? '☀' : t.id === 'night' ? '☾' : '◐';
  b.append(icon, t.name);
  b.dataset.id = t.id;
  b.title = t.blurb;
  b.addEventListener('click', () => conn?.send({ t: 'time', pick: t.id }));
  timeButtons.append(b);
}
// Custom rules: round time, friendly fire, guns, bots. Only the host can change them.
const rulesPanel = new RulesPanel($('rules'), (rules) => conn?.send({ t: 'rules', rules }));
// Lobby size: 2 vs 2 (the default) or Unlimited. Only the host can switch it.
const sizeButtons = $<HTMLDivElement>('sizes');
const sizeBlurb = $<HTMLParagraphElement>('size-blurb');
for (const [size, label] of [['2v2', '2 vs 2'], ['unlimited', 'Unlimited']] as const) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.dataset.size = size;
  b.addEventListener('click', () => conn?.send({ t: 'size', unlimited: size === 'unlimited' }));
  sizeButtons.append(b);
}
const loadoutScreen = $<HTMLDivElement>('loadout-screen');
const trainingPanel = $<HTMLDivElement>('training-panel');

// --- Loadout ---------------------------------------------------------------------------
// One loadout screen, opened from the menu, the lobby or the Esc menu. Done goes back.

const picker = new LoadoutPicker($('loadout-picker'), (k) => { showKit(k); sendKit(k); }, savedKit());
function sendKit(k: Kit): void {
  conn?.send({ t: 'loadout', loadout: k.guns, gear: k.gear, roles: k.roles, attach: kitAttach(k) });
}
// Movement cushion is applied by the server, so tell it whenever the setting changes.
let sentCushion = -1;
onSettingsChange(() => {
  if (conn?.open && settings.cushion !== sentCushion) { sentCushion = settings.cushion; conn.send({ t: 'cushion', cushion: settings.cushion }); }
});
function showKit(k: Kit): void {
  for (const id of ['menu-kit', 'lobby-kit', 'pause-kit']) $(id).textContent = kitLabel(k.guns, k.gear);
}
showKit(picker.value);

// The picker is one block of the page: it sits in the home screen's Loadouts tab, and moves
// into the loadout overlay when that opens from the lobby or the Esc menu.
const pickerBox = $('loadout-picker');
let loadoutReturn: HTMLElement | null = null; // the screen to go back to
function openLoadout(from: HTMLElement): void {
  loadoutReturn = from;
  from.hidden = true;
  $('loadout-done').before(pickerBox);
  loadoutScreen.classList.toggle('dim', from === pauseScreen); // over the match: see-through
  loadoutScreen.hidden = false;
  $<HTMLButtonElement>('loadout-done').focus({ preventScroll: true });
}
function closeLoadout(): void {
  loadoutScreen.hidden = true;
  $('home-loadout').append(pickerBox);
  if (loadoutReturn) loadoutReturn.hidden = false;
  else if (conn?.inMatch) canvas.focus(); // the match started while you were picking: straight back in
  loadoutReturn = null;
}
$('home-loadout').append(pickerBox);
$('menu-loadout').addEventListener('click', () => showTab('loadouts'));
$('lobby-loadout').addEventListener('click', () => openLoadout(lobbyScreen));
$('pause-loadout').addEventListener('click', () => openLoadout(pauseScreen));
$('loadout-done').addEventListener('click', closeLoadout);

// --- Home screen tabs: Play, Loadouts, Settings (keybinds are a section of Settings) -------------------------------

type Tab = 'play' | 'missions' | 'loadouts' | 'settings';
let renderBoard: (() => void) | undefined; // set once the Missions tab is built (below)
const navButtons = [...menu.querySelectorAll<HTMLButtonElement>('.home-nav button[data-tab]')];
function showTab(tab: Tab): void {
  for (const b of navButtons) {
    b.classList.toggle('picked', b.dataset.tab === tab);
    b.setAttribute('aria-current', String(b.dataset.tab === tab));
  }
  for (const t of menu.querySelectorAll<HTMLElement>('.tab')) t.hidden = t.dataset.tab !== tab;
  try { localStorage.setItem('floorplan-tab', tab); } catch { /* private mode */ }
  if (tab === 'missions') renderBoard?.(); // the map pictures need the tab on screen to draw
}
for (const b of navButtons) b.addEventListener('click', () => showTab(b.dataset.tab as Tab));
buildSettings($('settings'));
initPatchNotes($('open-news'));

// Missions tab: today's three co-op missions. Play makes a lobby for that mission (public or private as set on Play).
renderBoard = buildMissionBoard($('mission-board'), (index) => void connectAndSend({ t: 'create', name: playerName(), public: newPublic, mission: index }));
let savedResult = ''; // the mission result already saved to this browser's stars

// Settings (with keybinds inside) can also be opened over a match from the Esc menu.
const sheet = $<HTMLDivElement>('sheet');
let sheetPanel: HTMLElement | null = null;
function openSheet(): void {
  sheetPanel = $('settings');
  $('sheet-title').textContent = 'Settings';
  $('sheet-body').append(sheetPanel);
  pauseScreen.hidden = true;
  sheet.hidden = false;
  $<HTMLButtonElement>('sheet-done').focus({ preventScroll: true });
}
function closeSheet(): void {
  if (sheetPanel) menu.querySelector(`.tab[data-tab="${sheetPanel.id}"]`)!.append(sheetPanel);
  sheetPanel = null;
  sheet.hidden = true;
  if (conn?.inMatch) pauseScreen.hidden = false;
}
$('pause-settings').addEventListener('click', openSheet);
$('sheet-done').addEventListener('click', closeSheet);

const raw = new RawInput(canvas);
const touch = new TouchControls(canvas);
const chat = new ChatBox();
chat.onSend = (text, team) => conn?.send({ t: 'chat', text, team });
chat.onClose = () => canvas.focus();
touch.onChat = () => { if (conn?.inMatch && sheet.hidden && loadoutScreen.hidden && pauseScreen.hidden) chat.open(false); };
const controller = new LocalController(raw, 0, touch);
/** The II button on the touch controls: same as pressing Esc in a match. */
function togglePause(): void {
  pauseScreen.hidden = !pauseScreen.hidden;
  if (!pauseScreen.hidden) showRangeTools();
  if (pauseScreen.hidden) canvas.focus();
}
touch.onMenu = () => { if (conn?.inMatch && sheet.hidden && loadoutScreen.hidden) togglePause(); };
const game = new Game(); // a local copy, filled from the server's snapshots, used for drawing
let conn: Connection | null = null;
let view: View = { x: 0, y: 0, w: 1, h: 1, scale: 1, camX: 0, camY: 0 };
const camera = { x: 800, y: 500 };
let lastRound = -1;
let lastWatched = -1; // the teammate you were spectating last frame
let killcamSince = 0; // performance.now() when the killcam on screen started, for its fade in
// A quick tap on a phone or iPad can press and release before the next input is read, so remember it.
// A drag (finger moved) pans the ghost instead.
let spectateDir = 0; // +1 next, -1 previous, 0 nothing
let ghost: { x: number; y: number } | null = null; // dead and floating as a ghost: where the camera is
const touchDrag = { id: -1, x: 0, y: 0, moved: 0 };
canvas.addEventListener('pointerdown', (e) => {
  // A quick mouse click can also come and go between two input reads.
  if (e.pointerType === 'mouse') { if (e.button === 0) spectateDir = 1; if (e.button === 2) spectateDir = -1; return; }
  if (e.pointerType !== 'touch' || settings.touchControls) return; // touch controls: FIRE = next, STEADY = back, left stick floats
  Object.assign(touchDrag, { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 });
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== touchDrag.id) return;
  const dx = e.clientX - touchDrag.x, dy = e.clientY - touchDrag.y;
  touchDrag.moved += Math.hypot(dx, dy);
  touchDrag.x = e.clientX; touchDrag.y = e.clientY;
  if (ghost) { ghost.x -= dx / view.scale; ghost.y -= dy / view.scale; } // drag the map like a photo
});
canvas.addEventListener('pointerup', (e) => {
  if (e.pointerId !== touchDrag.id) return;
  touchDrag.id = -1;
  if (touchDrag.moved < 12) spectateDir = 1;
});
// Your own player, run ahead of the server so keys and the trigger respond right away.
const predictor = new Predictor();
const reaction = new ReactionTimer(); // training range: how fast you hit range-tool bots
let rangeToolsOn = false;
let accumulator = 0;
let lastBlind = 0;

// What the sound needs to know about the house: walls between you and a noise, the floor underfoot, indoors or out.
const inside = (x: number, y: number) => game.map.indoor.some((r) => pointInRect(x, y, r));
audio.world = {
  occluded: (x, y) => !game.clearLine(audio.listener.x, audio.listener.y, x, y, false),
  indoors: inside,
  surface: (x, y): Surface => {
    const room = game.map.rooms?.find((r) => pointInRect(x, y, r));
    if (room) return room.type === 'kitchen' || room.type === 'bathroom' ? 'tile' : room.type === 'concrete' ? 'concrete' : 'wood';
    if (inside(x, y)) return 'wood';
    const ground = [...(game.map.ground ?? [])].reverse().find((g) => pointInRect(x, y, g)); // painted in order: the last one is on top
    if (ground) return ground.kind === 'grass' || ground.kind === 'mown' ? 'grass' : ground.kind === 'concrete' || ground.kind === 'asphalt' ? 'concrete' : 'gravel';
    return game.map.outdoor === 'grass' ? 'grass' : 'concrete';
  },
};
let lastTime = performance.now();

// --- Missions lobby: pick one of today's missions instead of map, size and time ----------------------

const missionChips = $<HTMLDivElement>('mission-chips');
let briefShown = '';
function showMissionPick(lobby: LobbyInfo, iAmHost: boolean): void {
  const on = lobby.mode === 'missions';
  $('mission-pick').hidden = !on;
  $('map-pick').hidden = on;
  $('map-options').hidden = on;
  if (!on) return;
  const day = lobby.mission?.day ?? dayKey();
  const index = lobby.mission?.index ?? 0;
  const plans = dailyMissions(day);
  missionChips.replaceChildren(...plans.map((p, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = `${TIERS[p.tier]}: ${p.name.replace('Operation ', '')}`;
    b.classList.toggle('picked', i === index);
    b.setAttribute('aria-pressed', String(i === index));
    b.disabled = !iAmHost;
    b.addEventListener('click', () => conn?.send({ t: 'mission', index: i }));
    return b;
  }));
  const key = `${day}/${index}/${starsFor(plans[index].id)}`;
  if (briefShown !== key) { briefShown = key; $('mission-brief').replaceChildren(missionCard(plans[index])); }
}

// --- Lobby browser (home screen) ---------------------------------------------------------
// The server sends every public lobby whenever something changes; filters work right here.

const lobbyList = $<HTMLDivElement>('lobby-list');
const filterMode = $<HTMLSelectElement>('filter-mode');
const filterMap = $<HTMLSelectElement>('filter-map');
const roomButtons = [...document.querySelectorAll<HTMLButtonElement>('.browser [data-room]')];
const filter: ListingFilter = { ...ANY_FILTER };
let listings: LobbyListing[] = [];
let listKnown = false; // false until the server has sent the list once

const option = (value: string, text: string) => { const o = document.createElement('option'); o.value = value; o.textContent = text; return o; };
filterMode.append(option('any', 'Any mode'), ...MODE_LIST.map((m) => option(m.id, m.name)));
filterMap.append(option('any', 'Any map'), option('random', 'Random'), ...ENV_LIST.map((e) => option(e.id, e.name)), option('custom', 'Custom'));
filterMode.addEventListener('change', () => { filter.mode = filterMode.value as ListingFilter['mode']; renderLobbyList(); });
filterMap.addEventListener('change', () => { filter.map = filterMap.value as ListingFilter['map']; renderLobbyList(); });
for (const b of roomButtons) b.addEventListener('click', () => {
  filter.roomOnly = b.dataset.room === '1';
  for (const o of roomButtons) o.classList.toggle('picked', o === b);
  renderLobbyList();
});

function renderLobbyList(): void {
  const shown = filterListings(listings, filter);
  const rows: HTMLElement[] = shown.map((l) => {
    const row = document.createElement('div');
    row.className = 'lb-row';
    row.setAttribute('role', 'listitem');
    if (l.rules?.length) row.title = `Custom rules: ${l.rules.join(', ')}`;
    const cell = (cls: string, ...kids: (string | Node)[]) => { const d = document.createElement('div'); d.className = cls; d.append(...kids); return d; };
    const name = document.createElement('span'); name.className = 'lb-name'; name.textContent = l.name;
    const sub = document.createElement('span'); sub.className = 'lb-sub'; sub.textContent = detailLabel(l);
    const players = document.createElement('b'); players.textContent = String(l.players);
    const status = document.createElement('span');
    status.className = 'pill ' + (!hasRoom(l) ? 'full' : l.playing ? 'live' : 'wait');
    status.textContent = statusLabel(l);
    const join = document.createElement('button');
    join.type = 'button';
    join.disabled = !hasRoom(l);
    join.textContent = hasRoom(l) ? 'Join' : 'Full';
    join.addEventListener('click', () => void connectAndSend({ t: 'join', name: playerName(), code: l.code }));
    row.append(
      cell('lb-lobby', name, sub),
      cell('lb-mode', MODES[l.mode]?.name ?? l.mode),
      cell('lb-map', mapLabel(l)),
      cell('lb-players', players, ` / ${l.cap}`),
      cell('lb-status', status),
      cell('lb-join', join),
      // Narrow screens show this one line instead of the four columns.
      cell('lb-info', `${MODES[l.mode]?.name ?? l.mode} · ${mapLabel(l)} · ${l.players}/${l.cap}  `, status.cloneNode(true)),
    );
    return row;
  });
  if (!rows.length) {
    const empty = document.createElement('p');
    empty.className = 'lb-empty';
    empty.textContent = !listKnown ? 'Looking for lobbies...'
      : listings.length ? 'No lobbies match. Try Any mode, Any map or All.'
      : 'No open lobbies right now. Create one and it shows up here for everyone.';
    rows.push(empty);
  } else {
    const head = document.createElement('div');
    head.className = 'lb-row lb-head';
    head.setAttribute('aria-hidden', 'true');
    for (const [cls, text] of [['lb-lobby', 'Lobby'], ['lb-mode', 'Mode'], ['lb-map', 'Map'], ['lb-players', 'Players'], ['lb-status', 'Status'], ['lb-join', '']]) {
      const d = document.createElement('div'); d.className = cls; d.textContent = text; head.append(d);
    }
    rows.unshift(head);
  }
  lobbyList.replaceChildren(...rows);
}
renderLobbyList();

// New lobby: public (in everyone's list) or private (code only). Remembered in this browser.
let newPublic = localStorage.getItem('floorplan-new-public') !== '0';
const newPrivacyNote = $<HTMLParagraphElement>('new-privacy-note');
const PUBLIC_NOTE = 'Shows up in everyone\'s list.';
const PRIVATE_NOTE = 'Hidden. Friends join with the code.';
function showNewPrivacy(): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('#new-privacy button')) b.classList.toggle('picked', (b.dataset.public === '1') === newPublic);
  newPrivacyNote.textContent = newPublic ? PUBLIC_NOTE : PRIVATE_NOTE;
}
for (const b of document.querySelectorAll<HTMLButtonElement>('#new-privacy button')) b.addEventListener('click', () => {
  newPublic = b.dataset.public === '1';
  try { localStorage.setItem('floorplan-new-public', newPublic ? '1' : '0'); } catch { /* private mode */ }
  showNewPrivacy();
});
showNewPrivacy();

// In the lobby: the host can make it public or private at any time.
const lobbyPrivacy = [...document.querySelectorAll<HTMLButtonElement>('#lobby-privacy button')];
for (const b of lobbyPrivacy) b.addEventListener('click', () => conn?.send({ t: 'privacy', public: b.dataset.public === '1' }));

// --- Lobby screen extras: map pictures and the invite link ------------------------------

/** Each map card shows an example of that kind of map at the lobby's size (the custom card: the picked map). */
function showMapThumbs(lobby: LobbyInfo): void {
  mapButtons.classList.toggle('night', lobby.timePick === 'night');
  for (const [id, canvas] of mapThumbs) {
    if (id === 'custom') {
      if (lobby.custom) showThumb(canvas, { code: lobby.custom.code }); else clearThumb(canvas);
      canvas.parentElement!.classList.toggle('plain', !lobby.custom);
    } else showThumb(canvas, { env: id as EnvId, size: lobby.mapSize });
  }
}
window.addEventListener('resize', () => { if (conn?.lobby && !lobbyScreen.hidden) showMapThumbs(conn.lobby); });

const copyInvite = $<HTMLButtonElement>('copy-invite');
copyInvite.addEventListener('click', async () => {
  const code = conn?.lobby?.code;
  if (!code) return;
  const link = `${location.origin}/?code=${code}`;
  try {
    await navigator.clipboard.writeText(link);
    copyInvite.textContent = 'Link copied';
  } catch {
    lobbyStatus.textContent = `Send friends this link: ${link}`; // no clipboard (e.g. not https)
  }
  setTimeout(() => { copyInvite.textContent = 'Copy invite link'; }, 2000);
});

// --- Screens -------------------------------------------------------------------------

type Screen = 'menu' | 'lobby' | 'game';
function show(screen: Screen): void {
  menu.hidden = screen !== 'menu';
  lobbyScreen.hidden = screen !== 'lobby';
  if (!sheet.hidden) closeSheet();
  pauseScreen.hidden = true;
  if (loadoutScreen.hidden === false) {
    // Something moved us on (e.g. the match started): leave the loadout open, but come back to the new screen.
    loadoutReturn = screen === 'menu' ? menu : screen === 'lobby' ? lobbyScreen : null;
    loadoutScreen.classList.toggle('dim', screen === 'game');
    if (loadoutReturn) loadoutReturn.hidden = true;
    return;
  }
  if (screen === 'game') canvas.focus();
}

nameInput.value = localStorage.getItem('floorplan-name') ?? '';
{
  const tab = localStorage.getItem('floorplan-tab');
  showTab(new URLSearchParams(location.search).has('code') ? 'play' : tab === 'loadouts' || tab === 'missions' ? tab : tab === 'keybinds' || tab === 'settings' ? 'settings' : 'play');
}
// A link like floorplan.fly.dev/?code=47 fills in the code for you.
codeInput.value = new URLSearchParams(location.search).get('code')?.replace(/\D/g, '').slice(0, 2) ?? '';
codeInput.addEventListener('input', () => { codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 2); });

// Moderator key: open the game once with ?mod=YOUR_KEY and this browser remembers it
// (?mod=off forgets it). The key is taken out of the address bar right away.
const MOD_STORE = 'floorplan-mod';
{
  const params = new URLSearchParams(location.search);
  const key = params.get('mod');
  if (key !== null) {
    try { if (key && key !== 'off') localStorage.setItem(MOD_STORE, key); else localStorage.removeItem(MOD_STORE); } catch { /* private mode */ }
    params.delete('mod');
    history.replaceState(null, '', location.pathname + (params.size ? `?${params}` : '') + location.hash);
  }
}
function modKey(): string | null {
  try { return localStorage.getItem(MOD_STORE); } catch { return null; }
}

function playerName(): string {
  const name = nameInput.value.trim() || 'Player';
  try { localStorage.setItem('floorplan-name', name); } catch { /* private mode */ }
  return name;
}

let connecting: Promise<Connection | null> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

/** Opens the connection to the server, or reuses the open one. Resolves to null if the server can't be reached. */
function connect(): Promise<Connection | null> {
  if (conn?.open) return Promise.resolve(conn);
  if (connecting) return connecting;
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  const c = new Connection();
  wire(c);
  connecting = c.ready.then(
    () => {
      conn = c;
      sendKit(picker.value); // the server needs your loadout before the match starts
      c.send({ t: 'cushion', cushion: settings.cushion });
      const key = modKey();
      if (key) c.send({ t: 'mod', key });
      if (menuStatus.textContent === DISCONNECTED) menuStatus.textContent = '';
      return c;
    },
    () => { showOnline(null); reconnectLater(); return null; },
  ).finally(() => { connecting = null; });
  return connecting;
}

/** Keeps trying in the background, so the online count comes back after a server restart. */
function reconnectLater(): void {
  if (retryTimer) return;
  retryTimer = setTimeout(() => { retryTimer = null; void connect(); }, 10_000);
}

/** Opens the connection to the server if needed, then sends msg. */
async function connectAndSend(msg: Parameters<Connection['send']>[0]): Promise<void> {
  if (!conn?.open) menuStatus.textContent = 'Connecting...';
  const c = await connect();
  if (!c) {
    menuStatus.textContent = 'Could not reach the game server. Is it running? (npm run dev)';
    return;
  }
  c.send(msg);
}

// "Online now" on the home screen: the page connects as soon as it loads, so everyone counts.
const onlineNow = $<HTMLParagraphElement>('online-now');
function showOnline(count: number | null): void {
  onlineNow.hidden = count === null;
  if (count !== null) onlineNow.lastChild!.textContent = ` ${count} online now`;
}
void connect();

function wire(c: Connection): void {
  c.onMap = (map) => game.setMap(map);
  c.onOnline = (count) => { if (conn === c || connecting) showOnline(count); };
  c.onLobbies = (list) => { listings = list; listKnown = true; renderLobbyList(); };
  c.onChat = (line) => { if (conn === c) chat.add(line); };
  c.onMark = (m) => { if (conn !== c) return; marks.add(m); audio.ping(m.kind === 'enemy'); };
  c.onLobby = (lobby) => {
    chat.ffa = !hasMates(MODES[lobby.mode]);
    if (!c.inMatch) { show('lobby'); chat.showInLobby(lobbyScreen.querySelector('.lr-side')!); }
    menuStatus.textContent = '';
    lobbyCode.textContent = lobby.code;
    $('lobby-name').textContent = lobby.name;
    for (const b of lobbyPrivacy) {
      b.classList.toggle('picked', (b.dataset.public === '1') === lobby.public);
      b.disabled = lobby.host !== lobby.you;
    }
    $('privacy-blurb').textContent = (lobby.public ? 'Public: anyone can find it in Open lobbies.' : 'Private: only people with the code can join.') + (lobby.host === lobby.you ? '' : '  (the host picks)');
    $<HTMLSpanElement>('pause-code').textContent = lobby.code;
    showMapThumbs(lobby);
    const iAmHost = lobby.host === lobby.you;
    showMissionPick(lobby, iAmHost);
    const royale = isRoyale(lobby.mode);
    if (royale) { $('map-pick').hidden = true; $('map-options').hidden = true; } // battle royale: always a new random town, by day
    $('sizes').style.display = royale ? 'none' : ''; // (.segmented sets display, so hidden alone doesn't hide it)
    const me = lobby.members.find((m) => m.id === lobby.you);
    const mode = MODES[lobby.mode];
    for (const b of modeButtons.querySelectorAll('button')) {
      const on = b.dataset.id === lobby.mode;
      b.classList.toggle('picked', on);
      b.setAttribute('aria-pressed', String(on));
      b.disabled = !iAmHost;
    }
    modeBlurb.textContent = mode.blurb + (iAmHost ? '' : '  (the host picks the mode)');
    for (const b of mapButtons.querySelectorAll('button')) {
      const on = b.dataset.id === lobby.mapPick;
      b.classList.toggle('picked', on);
      b.setAttribute('aria-pressed', String(on));
      b.disabled = !iAmHost;
    }
    if (pendingCustom && iAmHost) { useCustom(pendingCustom); pendingCustom = null; }
    if (!iAmHost) customBox.hidden = true;
    const custom = lobby.mapPick === 'custom' && lobby.custom;
    const saveCustom = $<HTMLButtonElement>('custom-save');
    saveCustom.hidden = !custom || savedMaps().some((m) => m.code === lobby.custom!.code);
    if (!saveCustom.hidden) saveCustom.textContent = 'Save this map to My maps';
    const pick = custom ? `Custom map: "${lobby.custom!.name}". The same map every round.`
      : lobby.mapPick === 'random' ? RANDOM_BLURB : lobby.mapPick === 'custom' ? CUSTOM_BLURB : ENVS[lobby.mapPick]?.blurb ?? '';
    mapBlurb.textContent = (lobby.mode === 'laststand' ? pick.replace('Every round is a new place', 'One place for the whole game') : pick) + (iAmHost ? '' : '  (the host picks the map)');
    const sizeOff = lobby.mapPick === 'custom';
    for (const b of mapSizeButtons.querySelectorAll('button')) {
      const on = b.dataset.id === lobby.mapSize;
      b.classList.toggle('picked', on);
      b.setAttribute('aria-pressed', String(on));
      b.disabled = !iAmHost || sizeOff;
    }
    mapSizeBlurb.textContent = sizeOff ? 'Custom maps are the size they were drawn.'
      : (SIZES[lobby.mapSize]?.blurb ?? '') + (iAmHost ? '' : '  (the host picks the map size)');
    for (const b of timeButtons.querySelectorAll('button')) {
      const on = b.dataset.id === lobby.timePick;
      b.classList.toggle('picked', on);
      b.setAttribute('aria-pressed', String(on));
      b.disabled = !iAmHost;
    }
    timeBlurb.textContent = (TIME_LIST.find((t) => t.id === lobby.timePick)?.blurb ?? '') + (iAmHost ? '' : '  (the host picks the time of day)');
    picker.setMode(lobby.mode);
    picker.setBanned(lobby.rules?.banned ?? [], lobby.rules?.gear !== false);
    rulesPanel.update(lobby);
    endMatchButton.hidden = !iAmHost;
    for (const b of sizeButtons.querySelectorAll('button')) {
      const on = (b.dataset.size === 'unlimited') === lobby.unlimited;
      b.classList.toggle('picked', on);
      b.setAttribute('aria-pressed', String(on));
      b.disabled = !iAmHost;
    }
    sizeBlurb.textContent = royale ? `Up to ${ROYALE.players} players. Bots fill the empty spots.`
      : (lobby.unlimited ? 'Anyone with the code can join.' : 'Up to 4 players.') + (iAmHost ? '' : '  (the host picks)');
    // Co-op and free-for-all show one list of everyone; team modes show Blue and Orange.
    const oneList = !!mode.coop || !!mode.ffa;
    $('team-1').parentElement!.hidden = oneList;
    $('team-1').parentElement!.parentElement!.style.gridTemplateColumns = oneList ? '1fr' : '';
    $('team-0').parentElement!.querySelector('h3')!.textContent = mode.coop ? 'Your squad' : royale ? 'Players' : mode.ffa ? 'Players (free-for-all)' : 'Blue';
    const perTeam = lobby.unlimited || royale ? 0 : 2; // 0 = no open slots shown
    for (const team of [0, 1]) {
      const list = teamLists[team];
      list.replaceChildren();
      const members = oneList ? (team === 0 ? lobby.members : []) : lobby.members.filter((m) => m.team === team);
      for (const m of members) {
        const li = document.createElement('li');
        li.textContent = m.name + (m.id === lobby.host ? '  (host)' : '') + (m.id === lobby.you ? '  (you)' : '');
        const guns = document.createElement('span');
        guns.className = 'member-guns';
        guns.textContent = kitLabel(m.loadout); // guns only: keeps the side bar short
        guns.title = kitLabel(m.loadout, m.gear);
        li.append(guns);
        list.append(li);
      }
      // Custom rules: the bots that will join (each goes to the smaller team), shown in place of open slots.
      if (royale) {
        // Battle royale: one line for all the bots that fill the match.
        const fill = Math.max(0, ROYALE.players - lobby.members.length);
        if (team === 0 && fill) {
          const li = document.createElement('li');
          li.className = 'bot';
          li.textContent = `+ ${fill} bot${fill === 1 ? '' : 's'} (${lobby.rules?.botLevel ?? 'normal'})`;
          list.append(li);
        }
        continue;
      }
      const bots = mode.coop ? 0 : (lobby.rules?.bots ?? 0);
      const sizes = [0, 1].map((t) => lobby.members.filter((m) => m.team === t).length);
      let botsHere = 0;
      for (let i = 0; i < bots; i++) {
        const t = oneList ? 0 : sizes[0] <= sizes[1] ? 0 : 1;
        sizes[t]++;
        if (t === team) botsHere++;
      }
      for (let i = 0; i < botsHere; i++) {
        const li = document.createElement('li');
        li.className = 'bot';
        li.textContent = `Bot (${lobby.rules.botLevel})`;
        list.append(li);
      }
      for (let i = members.length + botsHere; i < (oneList ? perTeam * 2 : perTeam); i++) {
        const li = document.createElement('li');
        li.className = 'empty';
        li.textContent = 'open slot';
        list.append(li);
      }
    }
    const other = me ? 1 - me.team : 0;
    switchButton.disabled = !lobby.unlimited && lobby.members.filter((m) => m.team === other).length >= 2;
    switchButton.hidden = oneList;
    startButton.hidden = !iAmHost;
    lobbyStatus.textContent = iAmHost
      ? (lobby.members.length < 2 ? 'You can start alone to look around, or wait for friends.' : '')
      : 'Waiting for the host to start the match...';
  };
  c.onStarted = () => {
    lastRound = -1;
    audio.reset();
    soundViz.reset();
    marks.reset();
    wheel = null;
    raw.tapped.clear();
    predictor.reset();
    show('game');
    touch.chatOn = !c.training;
    if (c.training) chat.hide(); else chat.showInGame(settings.touchControls);
    // The Esc menu is a little different on the training range.
    trainingPanel.hidden = !c.training;
    if (c.training) { reaction.reset(); showRangeTools(); }
    $('pause-title').replaceChildren(...(c.training ? ['Training range'] : ['Lobby ', $('pause-code')]));
    $('pause-note').textContent = c.training ? 'Loadout changes are yours right away. Grenades and gadgets refill each time you fill a building.' : 'Loadout changes take effect when you next spawn.';
    $('quit').textContent = c.training ? 'Leave training' : 'Leave match';
  };
  c.onLeft = () => { chat.hide(); chat.clear(); renderBoard?.(); show('menu'); };
  c.onMod = (on) => {
    if (!on) { menuStatus.textContent = 'Moderator key not accepted. Open the game with ?mod=off to forget it.'; return; }
    if (sessionStorage.getItem('floorplan-mod-told')) return; // say it once per tab, not on every reconnect
    try { sessionStorage.setItem('floorplan-mod-told', '1'); } catch { /* private mode */ }
    menuStatus.textContent = 'Moderator mode is on. In any lobby, type /help in chat.';
  };
  c.onKicked = (message) => { menuStatus.textContent = message; };
  c.onEnded = () => { if (c.lobby) c.onLobby(c.lobby); show('lobby'); };
  c.onError = (message) => { menuStatus.textContent = message; if (!lobbyScreen.hidden) lobbyStatus.textContent = message; };
  c.onClosed = () => {
    if (conn !== c) return;
    conn = null;
    chat.hide();
    chat.clear();
    showOnline(null);
    if (c.lobby || c.training) menuStatus.textContent = DISCONNECTED;
    show('menu');
    reconnectLater();
  };
}

$('training').addEventListener('click', () => {
  void connectAndSend({ t: 'training', name: playerName() });
});
for (const b of trainingPanel.querySelectorAll<HTMLButtonElement>('button[data-action]')) {
  b.addEventListener('click', () => {
    conn?.send({ t: 'training-action', action: b.dataset.action as never });
    // Spawning: close the menu and go. Settings: stay so you can click again.
    if (b.dataset.action !== 'mix' && b.dataset.action !== 'difficulty') { pauseScreen.hidden = true; canvas.focus(); }
  });
}

// Range tools (training Esc menu): pick a behavior and a count, spawn them in front of you.
const RANGE_BLURBS: Record<RangeBehavior, string> = {
  still: 'Paper targets that stand still. They pop back up 2 seconds after you drop them.',
  strafe: 'Paper targets that walk side to side across your aim. They pop back up too.',
  popup: 'Reaction drill: targets appear one at a time at random spots in front of you. Drop one and the next appears.',
  shoot: 'Soldiers that hold their spot and shoot back. Difficulty sets how fast and accurate they are.',
  rush: 'Soldiers that run straight at you, shooting. Difficulty sets how fast and accurate they are.',
};
let rangeBehavior: RangeBehavior = 'still';
let rangeCount = 1;
const pickIn = (box: HTMLElement, picked: HTMLButtonElement) => {
  for (const o of box.querySelectorAll('button')) o.classList.toggle('picked', o === picked);
};
const rangeBehaviorBox = $<HTMLDivElement>('range-behavior');
const rangeCountBox = $<HTMLDivElement>('range-count');
for (const b of rangeBehaviorBox.querySelectorAll<HTMLButtonElement>('button')) {
  b.addEventListener('click', () => { rangeBehavior = b.dataset.behavior as RangeBehavior; pickIn(rangeBehaviorBox, b); showRangeTools(); });
}
for (const b of rangeCountBox.querySelectorAll<HTMLButtonElement>('button')) {
  b.addEventListener('click', () => { rangeCount = Number(b.dataset.count); pickIn(rangeCountBox, b); });
}
$('range-spawn').addEventListener('click', () => {
  conn?.send({ t: 'range-spawn', behavior: rangeBehavior, count: rangeCount });
  pauseScreen.hidden = true; canvas.focus();
});
$('range-clear').addEventListener('click', () => { conn?.send({ t: 'range-clear' }); showRangeTools(); });
$('range-reset').addEventListener('click', () => { reaction.reset(); showRangeTools(); });
/** The blurb for the picked behavior and your reaction times so far. */
function showRangeTools(): void {
  $('range-blurb').textContent = RANGE_BLURBS[rangeBehavior];
  $('range-stats').textContent = reaction.hits
    ? `Reaction times: last ${seconds(reaction.last)} · average ${seconds(reaction.average)} · best ${seconds(reaction.best)} · ${reaction.hits} hits`
      + `${reaction.bestEver ? ` · best ever ${seconds(reaction.bestEver)}` : ''}\nRecent: ${reaction.times.slice().reverse().map((t) => (t / 1000).toFixed(2)).join(', ')}`
    : `No reaction times yet. Spawn some bots and shoot them as soon as they appear.${reaction.bestEver ? ` Best ever: ${seconds(reaction.bestEver)}.` : ''}`;
}
showRangeTools();

createButton.addEventListener('click', () => {
  void connectAndSend({ t: 'create', name: playerName(), public: newPublic });
});
playForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const code = codeInput.value.trim();
  if (code.length !== 2) { menuStatus.textContent = 'Enter the 2-digit lobby code your friend sees.'; codeInput.focus(); return; }
  void connectAndSend({ t: 'join', name: playerName(), code });
});

switchButton.addEventListener('click', () => {
  const lobby = conn?.lobby;
  const me = lobby?.members.find((m) => m.id === lobby.you);
  if (me) conn!.send({ t: 'team', team: 1 - me.team });
});
startButton.addEventListener('click', () => conn?.send({ t: 'start' }));
$('leave').addEventListener('click', () => conn?.send({ t: 'leave' }));
$('resume').addEventListener('click', () => { pauseScreen.hidden = true; canvas.focus(); });
let quitArmed = false;
$('quit').addEventListener('click', () => {
  if (settings.confirmLeave && !quitArmed) {
    // Setting "Ask before leaving": the first click asks, the second leaves.
    quitArmed = true;
    const b = $('quit'), text = b.textContent;
    b.textContent = 'Click again to leave';
    setTimeout(() => { quitArmed = false; b.textContent = text; }, 3000);
    return;
  }
  quitArmed = false;
  conn?.send({ t: 'leave' });
});
endMatchButton.addEventListener('click', () => conn?.send({ t: 'end' }));
/** Fullscreen key (= by default): works on every screen, menus included. */
function toggleFullscreen(): void {
  const d = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  if (document.fullscreenElement || d.webkitFullscreenElement) {
    if (document.exitFullscreen) document.exitFullscreen().catch(() => {}); else d.webkitExitFullscreen?.();
  } else if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
  else el.webkitRequestFullscreen?.();
}
window.addEventListener('keydown', (e) => {
  if (e.code === binds.fullscreen && !e.repeat) {
    // The name box has focus on the home screen, so = still works there. Only a letter, digit or
    // space binding is left alone while typing (you'd want to type that character).
    const t = e.target as HTMLElement | null;
    const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && /^(Key|Digit|Space)/.test(e.code);
    if (!typing) { e.preventDefault(); toggleFullscreen(); return; }
  }
});
window.addEventListener('mousedown', (e) => {
  if (binds.fullscreen === `Mouse${e.button}`) toggleFullscreen();
});
/** Chat keys (. everyone, , your team) open the chat box in a match or the lobby. */
window.addEventListener('keydown', (e) => {
  if (e.repeat || (e.code !== binds.chat && e.code !== binds.teamchat)) return;
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || (t.tagName === 'BUTTON' && e.code === 'Enter'))) return;
  if (!conn || conn.training || chat.isTyping || !sheet.hidden || !loadoutScreen.hidden) return;
  const inLobby = !conn.inMatch && !lobbyScreen.hidden;
  if (!inLobby && !(conn.inMatch && pauseScreen.hidden)) return;
  e.preventDefault();
  chat.open(e.code === binds.teamchat);
});
window.addEventListener('keydown', (e) => {
  // Tab would otherwise move the keyboard focus around the page while you hold it for the scoreboard.
  if (conn?.inMatch && e.code === binds.scoreboard && !(e.target instanceof HTMLInputElement)) e.preventDefault();
  if (!isMenuKey(e)) return; // Esc, or ` / ~ for iPad keyboards without Esc
  if (e.repeat) return;
  const t = e.target as HTMLElement | null;
  if (e.code !== 'Escape' && t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return; // typing a ` in a text box
  if (closePatchNotes()) return;
  if (pickerBox.isConnected && pickerBox.offsetParent !== null && picker.back()) return; // close the gun grid first
  if (!loadoutScreen.hidden) { closeLoadout(); return; }
  if (!sheet.hidden) { closeSheet(); return; }
  if (conn?.inMatch) togglePause();
});

function layout(): void {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  view = { ...view, w: window.innerWidth, h: window.innerHeight, scale: window.innerHeight / WORLD_HEIGHT_ON_SCREEN };
  touch.layout(window.innerWidth, window.innerHeight);
}

/** Copies the server's view of the world into our local Game, smoothing other players' movement.
 *  You are added afterwards, from the predictor. */
function applySnapshots(snaps: ReceivedSnapshot[], myId: number, now: number): void {
  const latest = snaps[snaps.length - 1];
  const renderAt = now - INTERP_DELAY;
  let older = snaps[0], newer = latest;
  for (let i = snaps.length - 1; i > 0; i--) {
    if (snaps[i - 1].at <= renderAt) { older = snaps[i - 1]; newer = snaps[i]; break; }
  }
  const f = newer.at > older.at ? Math.min(Math.max((renderAt - older.at) / (newer.at - older.at), 0), 1) : 1;
  // The moment in game time other players are drawn at: sent with your input so the server checks
  // your shots against what you saw (lag compensation).
  shownTime = older.s.time + (newer.s.time - older.s.time) * f;

  const players: Player[] = [];
  for (const p of newer.s.players) {
    if (p.id === myId) continue;
    const a = older.s.players.find((o) => o.id === p.id);
    // Health and going down come from the newest update, not the smoothed-in-the-past one: that's the
    // update that confirms your shots, so predicted damage (predict.ts) lines up with it exactly.
    const life = latestLife(p, latest.s.players.find((o) => o.id === p.id));
    if (!a) { players.push({ ...p, ...life }); continue; }
    players.push({ ...p, ...life, x: a.x + (p.x - a.x) * f, y: a.y + (p.y - a.y) * f, aim: a.aim + angleDiff(a.aim, p.aim) * f });
  }
  const s = latest.s;
  game.players.length = 0;
  game.players.push(...players);
  game.tracers.length = 0;
  game.tracers.push(...s.tracers); // your own shots are swapped for your predicted ones later
  game.thrown.length = 0;
  game.thrown.push(...s.thrown);
  game.knives.length = 0;
  game.knives.push(...(s.knives ?? []));
  game.blasts.length = 0;
  game.blasts.push(...s.blasts);
  game.pings.length = 0;
  game.pings.push(...s.pings);
  game.strayBeams.length = 0;
  game.strayBeams.push(...(s.beams ?? []));
  s.doors.forEach((angle, i) => { if (game.doors[i]) { game.doors[i].angle = angle; game.doors[i].open = angle !== 0; game.doors[i].broken = s.broken[i]; game.doors[i].locked = s.locked[i]; } });
  for (const d of game.doors) delete d.flung;
  const fl = s.flung ?? [];
  for (let j = 0; j + 3 < fl.length; j += 4) { const d = game.doors[fl[j]]; if (d?.broken) d.flung = { a: fl[j + 1], room: fl[j + 2], at: fl[j + 3] }; }
  game.syncBreaches(s.breaches ?? []); // holes blown through walls
  game.syncWood(s.wood ?? [], s.smashed ?? []); // chipped and broken tables and crates
  game.mode = s.mode;
  game.objective = s.objective;
  const mr = s.objective.mission;
  if (mr && mr.phase === 'done' && savedResult !== `${mr.id}@${mr.endedAt}`) { savedResult = `${mr.id}@${mr.endedAt}`; saveStars(mr.id, mr.stars); }
  game.kills.length = 0;
  game.kills.push(...s.kills);
  game.scores = s.scores;
  game.round = s.round;
  game.banner = s.banner;
  game.bannerUntil = s.bannerUntil;
  game.time = s.time + (now - latest.at) / 1000;
}

/** The killcam replay as drawn this frame (smoothed between updates like everyone else), or null. */
function killcamView(snaps: ReceivedSnapshot[], now: number): { frame: KillcamFrame; players: Player[]; time: number } | null {
  const latest = snaps[snaps.length - 1]?.s.killcam;
  if (!latest) return null;
  const renderAt = now - INTERP_DELAY;
  let older: ReceivedSnapshot | undefined, newer: ReceivedSnapshot | undefined;
  for (let i = snaps.length - 1; i > 0; i--) {
    if (snaps[i - 1].at <= renderAt) { older = snaps[i - 1]; newer = snaps[i]; break; }
  }
  const a = older?.s.killcam, b = newer?.s.killcam;
  if (!a || !b || a.killer !== b.killer || b.time < a.time) return { frame: latest, players: latest.players, time: latest.time };
  const f = newer!.at > older!.at ? Math.min(Math.max((renderAt - older!.at) / (newer!.at - older!.at), 0), 1) : 1;
  const players = b.players.map((p) => {
    const q = a.players.find((o) => o.id === p.id);
    return q ? { ...p, x: q.x + (p.x - q.x) * f, y: q.y + (p.y - q.y) * f, aim: q.aim + angleDiff(q.aim, p.aim) * f } : p;
  });
  return { frame: b, players, time: a.time + (b.time - a.time) * f };
}

/** You, as drawn this frame: the prediction, eased over any correction, with your live aim. */
function shownMe(): Player | undefined {
  const p = predictor.me;
  if (!p) return undefined;
  // Prediction moves in 1/60 s steps; slide on by the part-step since, so fast screens stay smooth.
  const ahead = p.alive ? accumulator : 0;
  return {
    ...p,
    x: p.x + p.vx * ahead + predictor.offsetX, y: p.y + p.vy * ahead + predictor.offsetY,
    aim: controller.aim, aimDistance: controller.lastAimDistance,
  };
}

function frame(now: number): void {
  const dt = Math.min((now - lastTime) / 1000, 0.25);
  lastTime = now;
  ctx.fillStyle = '#141416';
  ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);

  const snaps = conn?.snapshots ?? [];
  let me: Player | undefined;
  if (conn?.inMatch && snaps.length) {
    applySnapshots(snaps, conn.myId, now);
    predictor.reconcile(game, snaps[snaps.length - 1].s, conn.myId, TICK);
    predictor.settle(dt);
    me = shownMe();
  }

  if (conn && me) {
    const menuOpen = !pauseScreen.hidden || !loadoutScreen.hidden || !sheet.hidden;
    if (menuOpen) { raw.keys.clear(); raw.mouseButtons.clear(); } // don't walk while a menu is open
    if (touch.enabled === menuOpen) { touch.enabled = !menuOpen; touch.release(); }
    // Send input at a steady 60 per second.
    controller.mouseWorld = screenToWorld(view, raw.mouseX, raw.mouseY);
    controller.playerPos = ghost ? { ...ghost } : { x: me.x, y: me.y };
    // Aim assist: only enemies the server sent us (so ones you can see), and not while flashed.
    const myTeam = me.team, myId = me.id;
    controller.assist = me.alive && me.blind <= 0 ? {
      me: { x: me.x, y: me.y },
      targets: game.players.filter((p) => p.alive && p.id !== myId && p.team !== myTeam),
      weapon: game.weapon(me),
    } : null;
    // Each input moves (and fires) your player here right away, and goes to the server to confirm.
    accumulator += dt;
    while (accumulator >= TICK) {
      if (!me.alive) controller.standUp(); // you get back up when you respawn
      const input = controller.sample(TICK);
      touch.crouched = controller.crouched;
      touch.lightOn = controller.lightOn;
      touch.night = game.night;
      if (!me.alive && spectateDir > 0) input.firePressed = true; // spectating: click or tap = next
      if (!me.alive && spectateDir < 0) input.steadyPressed = true; // right click = previous
      spectateDir = 0;
      if (ghost && !me.alive) {
        // Floats through walls: no collision, just kept on the map.
        ghost.x = Math.min(Math.max(ghost.x + input.moveX * GHOST_SPEED * TICK, 0), game.map.width);
        ghost.y = Math.min(Math.max(ghost.y + input.moveY * GHOST_SPEED * TICK, 0), game.map.height);
      }
      input.viewTime = shownTime;
      conn.sendInput(predictor.step(game, input, TICK));
      // Tapped E on a door: start drawing it swinging now (training's terminals use E too, so not there).
      if (game.predictedDoor && !snaps[snaps.length - 1]?.s.training) guessDoor(game.predictedDoor.index, game.predictedDoor.target);
      game.predictedDoor = null;
      if (rangeToolsOn) reaction.fire(now, predictor.shots);
      accumulator -= TICK;
    }
    me = shownMe()!;
    handleMarks(me, menuOpen);
    // Damage prediction: your hits come off their health (and down them) before the server answers.
    predictor.applyHits(game.players, me, game.time);
    if (predictor.feedback.kills) audio.confirm('kill'); else if (predictor.feedback.hits) audio.confirm('hit');
    predictor.feedback.hits = predictor.feedback.kills = 0;
    game.players.push(me);

    const merged = predictor.mergeTracers(game.tracers, conn.myId, game.time);
    game.tracers.length = 0;
    game.tracers.push(...merged);

    // Dead: the server says which teammate you're spectating, and only sends what they can see.
    const latestSnap = snaps[snaps.length - 1].s;
    const watched = me.alive ? undefined : game.players.find((p) => p.id === latestSnap.watching && p.alive);
    const isGhost = !me.alive && latestSnap.watching === GHOST;
    if (isGhost && !ghost) ghost = { x: camera.x, y: camera.y }; // start floating from where the camera is

    // Sound: heard from where you are (or the teammate you're watching, or your ghost). Your own gun and
    // feet come from prediction (instant), everything else from the server.
    const ears = watched ?? (isGhost && ghost ? ghost : me);
    audio.listener.x = ears.x; audio.listener.y = ears.y;
    audio.predicted(game.predictedSounds, conn.myId);
    audio.events(latestSnap.sounds ?? [], conn.myId, latestSnap.time);
    {
      const ffa = !hasMates(MODES[game.mode]);
      const mates = new Set(ffa ? [conn.myId] : latestSnap.roster.filter((r) => r.team === me!.team).map((r) => r.id));
      soundViz.ingest(latestSnap.sounds ?? [], ears, (src) => mates.has(src), (x, y) => !game.clearLine(ears.x, ears.y, x, y, false));
    }
    if (me.blind > lastBlind + 0.3) audio.flashed(me.blind);
    lastBlind = me.blind;
    if (!isGhost) ghost = null;
    // Killcam: swap the world for the replay (the next frame puts the live one back) and look
    // through the killer's eyes.
    const liveTime = game.time;
    const kc = me.alive ? null : killcamView(snaps, now);
    const killer = kc?.players.find((p) => p.id === kc.frame.killer);
    if (kc && killer) {
      if (lastWatched !== KILLCAM_VIEW) { audio.resetReplay(); killcamSince = now; }
      game.players.length = 0;
      game.players.push(...kc.players);
      game.tracers.length = 0;
      game.tracers.push(...kc.frame.tracers);
      game.thrown.length = 0;
      game.thrown.push(...kc.frame.thrown);
      game.blasts.length = 0;
      game.blasts.push(...kc.frame.blasts);
      kc.frame.doors.forEach((angle, i) => { if (game.doors[i]) { game.doors[i].angle = angle; game.doors[i].open = angle !== 0; } });
      game.time = kc.time;
      audio.listener.x = killer.x; audio.listener.y = killer.y;
      audio.replay(kc.frame.sounds, killer.id, kc.frame.time);
    }
    // As a ghost you're nobody: no fog (the server already left out what you may not see).
    const eyes = killer ?? watched ?? (ghost ? { ...me, x: ghost.x, y: ghost.y, blind: 0 } : me);
    const nowWatching = killer ? KILLCAM_VIEW : isGhost ? GHOST : watched?.id ?? -1;
    if (nowWatching !== lastWatched) {
      // Cut straight to a new teammate (or the killer) instead of sliding across the house.
      if (killer) { camera.x = killer.x; camera.y = killer.y; }
      else if (watched) { camera.x = watched.x; camera.y = watched.y; }
      lastWatched = nowWatching;
    }

    // Camera follows you (or who you're spectating), looking a little ahead. Snap on a new round.
    const lookAhead = ghost ? 0 : LOOK_AHEAD_DISTANCE[settings.lookAhead];
    const tx = eyes.x + Math.cos(eyes.aim) * lookAhead, ty = eyes.y + Math.sin(eyes.aim) * lookAhead;
    if (game.round !== lastRound) {
      lastRound = game.round;
      marks.reset();
      camera.x = tx; camera.y = ty;
      controller.resetAim(me.aim);
    }
    const follow = ghost ? 1 : 1 - Math.exp(-6 * dt);
    camera.x += (tx - camera.x) * follow;
    camera.y += (ty - camera.y) * follow;
    view.camX = camera.x;
    view.camY = camera.y;

    const training = snaps[snaps.length - 1].s.training;
    rangeToolsOn = !!training;
    if (training) reaction.frame(now, game.players, training.tools ?? [], view, predictor.shots);
    if (training) {
      const [mix, difficulty] = [training.stations.find((s) => s.title.startsWith('Enemy mix')), training.stations.find((s) => s.title.startsWith('Difficulty'))];
      if (mix) $('training-mix').textContent = mix.title;
      if (difficulty) $('training-difficulty').textContent = difficulty.title;
    }
    const spectating = !!watched || !!ghost || !!killer;
    const touchOn = settings.touchControls;
    drawView(ctx, game, eyes, view, spectating || touchOn ? '' : hint(!!training), training, spectating ? -1 : controller.lockedId, !killer); // the killcam has its own frame instead of the HUD
    if (training && !spectating) reaction.draw(ctx, view, now, training.info ? 88 : 52, !!training.tools?.length);
    if (ghost) drawGhost(ctx, worldToScreen(view, ghost.x, ghost.y));
    if (!kc) marks.draw(ctx, (x, y) => worldToScreen(view, x, y), conn.myId, view.w, view.h, view.scale);
    if (wheel?.open) drawWheel(ctx, wheel.cx, wheel.cy, wheel.cx + wheel.dx, wheel.cy + wheel.dy);
    if (!kc && settings.soundOnScreen) soundViz.draw(ctx, worldToScreen(view, ears.x, ears.y), ears, view.scale);
    if (kc && killer) {
      drawKillcam(ctx, kc.frame, worldToScreen(view, killer.x, killer.y), view.w, view.h, 1 - (now - killcamSince) / 350);
      game.time = liveTime; // the kill feed and banner below run on live time
    } else if (spectating) {
      const mates = latestSnap.roster.filter((r) => r.team === me!.team && r.alive && r.id !== me!.id).length;
      drawSpectating(ctx, watched ?? null, mates, GHOST_SEES_ALL || !mates, view.w, view.h);
    }
    // Holding Tab (or the gamepad's Back/View button, or the touch SCORE button) shows the full scoreboard.
    const pad = raw.gamepad();
    const boardOpen = !training && !menuOpen && (raw.down(binds.scoreboard) || !!pad?.buttons[8]?.pressed || (touchOn && touch.scoreOpen));
    // Battle royale: the town map (small in the corner, big while you hold M), the way back inside the
    // cordon, and where your squad placed.
    const zone = game.objective.zone;
    const mapOpen = !!zone && !menuOpen && !chat.isTyping && raw.down(binds.map);
    if (zone) {
      const squad = [me, ...game.players.filter((p) => p.team === me!.team && p.id !== me!.id)]
        .filter((p) => p.alive).map((p) => ({ x: p.x, y: p.y, aim: p.aim, you: p.id === conn!.myId }));
      if (!kc && !boardOpen && !mapOpen) {
        drawMiniMap(ctx, game, squad, 14, touchOn ? touch.topBarBottom + 10 : settings.showHint ? 38 : 14);
        const at = worldToScreen(view, me.x, me.y);
        drawSafeArrow(ctx, game, me, at.x, at.y, view.w, view.h, view.scale);
        if (!me.alive) drawPlacement(ctx, game, me.team, me.kills, view.w, view.h);
      }
      if (mapOpen) drawBigMap(ctx, game, squad, view.w, view.h);
    }
    if (boardOpen) drawScoreboard(ctx, game, latestSnap.roster, conn.myId, view.w, view.h);
    else if (!training && settings.showScoreboard && !killer) {
      // With touch controls the top-right corner holds FIRE and SWAP, so the list sits below them.
      const rx = touchOn ? touch.rightColumnLeft - 12 : view.w - 14, ry = touchOn ? touch.topBarBottom + 10 : 36;
      const rows = drawRoster(ctx, game, snaps[snaps.length - 1].s.roster, conn.myId, rx, ry);
      drawKillFeed(ctx, game.kills, game.time, rx, ry + 10 + rows * 20, MODES[game.mode].ffa ? me.team : undefined);
    }
    if (game.time < game.bannerUntil && killer) {
      // During the killcam the round result sits in the frame's header instead.
      ctx.font = '700 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      ctx.fillText(game.banner.toUpperCase(), view.w / 2, 27);
    } else if (game.time < game.bannerUntil) {
      ctx.font = '600 36px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'black';
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#fff';
      ctx.fillText(game.banner, view.w / 2, view.h * 0.28);
      ctx.shadowBlur = 0;
    }
    // Just went down: the screen goes black until the killcam (or spectating) takes over. With a
    // killcam coming, hold the black a moment longer in case its first frame is a little late.
    if (!me.alive && !killer && !watched && !ghost) {
      const since = Math.max(game.time - me.diedAt, 0);
      const byEnemy = me.killedBy >= 0 && me.killedBy !== me.id;
      if (since < blackoutFor(me) + (byEnemy ? 0.6 : 0.15)) drawBlackout(ctx, since, view.w, view.h);
    }
    if (touchOn && !menuOpen) {
      touch.draw(ctx);
      if (view.h > view.w) drawRotateHint();
    }
  } else if (touch.enabled) { touch.enabled = false; touch.release(); }
  requestAnimationFrame(frame);
}

// --- Pings and quick callouts ----------------------------------------------------------
/** The callout wheel while you hold its key (or the touch PING button). dx/dy: how far the pointer has
 *  moved since you pressed, which picks the slice. at: the world spot you were pointing at. */
let wheel: { cx: number; cy: number; dx: number; dy: number; sx: number; sy: number; at: { x: number; y: number }; open: boolean; since: number; touch: boolean } | null = null;
let pingHeld = false, calloutHeld = false, padPingHeld = false;

/** Where you're pointing in the world: the mouse, or with a stick or touch, along your aim. */
function pointedAt(me: Player): { x: number; y: number } {
  const g = raw.gamepad();
  const stick = !!g && Math.hypot(g.axes[2] ?? 0, g.axes[3] ?? 0) > 0.3;
  if (settings.touchControls || stick) return { x: me.x + Math.cos(controller.aim) * controller.lastAimDistance, y: me.y + Math.sin(controller.aim) * controller.lastAimDistance };
  return screenToWorld(view, raw.mouseX, raw.mouseY);
}

/** A plain ping: lands on an enemy you can see, else a door, else the floor. */
function sendPing(me: Player, at: { x: number; y: number }): void {
  const ffa = !hasMates(MODES[game.mode]);
  const enemies = game.players.filter((p) => p.alive && p.id !== me.id && (ffa || p.team !== me.team));
  const t = pickTarget(at, enemies, game.doors.filter((d) => !d.broken));
  conn?.send({ t: 'mark', x: Math.round(t.x), y: Math.round(t.y), kind: t.kind });
}

function sendCallout(me: Player, slot: number, at: { x: number; y: number }): void {
  const c = CALLOUTS[slot];
  let spot = c.here ? at : { x: me.x, y: me.y };
  // Door callouts snap to the nearest door you pointed at.
  if (c.kind === 'door') { const t = pickTarget(at, [], game.doors.filter((d) => !d.broken)); if (t.kind === 'door') spot = t; }
  conn?.send({ t: 'mark', x: Math.round(spot.x), y: Math.round(spot.y), kind: c.kind, call: slot });
}

/** Reads the ping and callout keys once per frame. */
function handleMarks(me: Player, menuOpen: boolean): void {
  const blocked = menuOpen || chat.isTyping;
  const pingDown = !blocked && raw.down(binds.ping);
  const pad = raw.gamepad();
  const padDown = !blocked && !!pad && (pad.buttons[13]?.value ?? 0) > 0.4; // d-pad down
  const pingTap = !blocked && raw.tapped.has(binds.ping);
  if ((pingDown && !pingHeld) || (pingTap && !pingHeld) || (padDown && !padPingHeld)) sendPing(me, pointedAt(me));
  pingHeld = pingDown; padPingHeld = padDown;

  const callDown = !blocked && raw.down(binds.callout);
  if (callDown && !calloutHeld && !wheel) {
    const cx = Math.min(Math.max(raw.mouseX, WHEEL_RADIUS + 8), view.w - WHEEL_RADIUS - 8);
    const cy = Math.min(Math.max(raw.mouseY, WHEEL_RADIUS + 8), view.h - WHEEL_RADIUS - 8);
    wheel = { cx, cy, dx: 0, dy: 0, sx: raw.mouseX, sy: raw.mouseY, at: pointedAt(me), open: true, since: performance.now(), touch: false };
  }
  if (wheel && !wheel.touch) {
    wheel.dx = raw.mouseX - wheel.sx; wheel.dy = raw.mouseY - wheel.sy;
    // A gamepad's right stick picks a slice too.
    if (pad && Math.hypot(pad.axes[2] ?? 0, pad.axes[3] ?? 0) > 0.5) { wheel.dx = (pad.axes[2] ?? 0) * 60; wheel.dy = (pad.axes[3] ?? 0) * 60; }
    if (!callDown) {
      const slot = wheelSlot(wheel.dx, wheel.dy, WHEEL_DEAD_ZONE);
      if (slot >= 0 && !blocked) sendCallout(me, slot, wheel.at);
      wheel = null;
    }
  }
  calloutHeld = callDown;
  raw.tapped.clear();
  if (wheel?.touch && !wheel.open && performance.now() - wheel.since > 280) wheel.open = true; // held the PING button
  controller.aimFrozen = !!wheel?.open; // keep watching your angle while you pick
}

// Touch: tap PING to ping where you aim; hold it (or slide off it) for the callout wheel.
touch.onPingStart = (x, y) => {
  const me = predictor.me;
  if (!me || !conn?.inMatch) return;
  const cx = Math.min(Math.max(x, WHEEL_RADIUS + 8), view.w - WHEEL_RADIUS - 8), cy = Math.min(Math.max(y, WHEEL_RADIUS + 8), view.h - WHEEL_RADIUS - 8);
  wheel = { cx, cy, dx: 0, dy: 0, sx: x, sy: y, at: pointedAt(me), open: false, since: performance.now(), touch: true };
};
touch.onPingMove = (x, y) => {
  if (!wheel?.touch) return;
  wheel.dx = x - wheel.sx; wheel.dy = y - wheel.sy;
  if (Math.hypot(wheel.dx, wheel.dy) > 20) wheel.open = true;
};
touch.onPingEnd = () => {
  const me = predictor.me;
  if (!wheel?.touch || !me) { wheel = null; return; }
  if (!wheel.open) sendPing(me, wheel.at);
  else { const slot = wheelSlot(wheel.dx, wheel.dy, WHEEL_DEAD_ZONE); if (slot >= 0) sendCallout(me, slot, wheel.at); }
  wheel = null;
  controller.aimFrozen = false;
};

/** Claw grip only works sideways, so ask portrait players to turn the device. */
function drawRotateHint(): void {
  ctx.fillStyle = 'rgba(10,10,12,0.96)';
  ctx.fillRect(0, 0, view.w, view.h);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 20px system-ui, sans-serif';
  ctx.fillText('Turn your device sideways', view.w / 2, view.h / 2 - 14);
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillStyle = '#a9adb3';
  ctx.fillText('Hold it with both hands: thumbs on the sticks,', view.w / 2, view.h / 2 + 16);
  ctx.fillText('index fingers on the top buttons.', view.w / 2, view.h / 2 + 36);
  ctx.textBaseline = 'alphabetic';
}

window.addEventListener('resize', layout);
layout();
requestAnimationFrame(frame);

// Handy for poking at things from the browser console.
(window as unknown as { floorplan: unknown }).floorplan = { game, controller, audio, soundViz, marks, get view() { return view; }, get conn() { return conn; } };

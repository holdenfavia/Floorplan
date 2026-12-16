/** Patch notes: what changed in the game, shown on the home screen.
 *
 *  HOW TO ADD A PATCH: put a new entry at the TOP of PATCHES with the next id. Keep each note short
 *  (one line, plain words). Mark the changes a player would notice with big: true. Small fixes and
 *  tweaks leave it off.
 *
 *  When someone opens the game:
 *  - one new patch since they last looked: a pop-up with that patch's notes.
 *  - several new patches (they've been away): ONE combined list of the big changes from all of them,
 *    newest first, instead of a list per patch.
 *  - brand new player: nothing pops up (it's all new to them).
 *  The "What's new" button in the home menu shows every patch any time. */

export interface Note { text: string; big?: boolean }
export interface Patch { id: number; date: string; title: string; notes: Note[] }

export const PATCHES: Patch[] = [
  {
    id: 22, date: 'Dec 16', title: 'Plasma cutter',
    notes: [
      { text: 'Plasma cutter (unlimited): cut a slot in any wall to shoot through, not walk through.', big: true },
    ],
  },
  {
    id: 21, date: 'Dec 16', title: 'Battle royale',
    notes: [
      { text: 'New mode: Battle Royale, Duos or Solo. 16 players in a big random town, bots fill in.', big: true },
      { text: 'Bring your loadout. A police cordon closes in. Last squad standing wins.', big: true },
      { text: 'Town map in the corner, hold M for a big one. A red arrow points back inside.' },
    ],
  },
  {
    id: 20, date: 'Dec 16', title: 'Armor plate',
    notes: [
      { text: 'Armor plate (gadget): soaks up the first 40 damage you take each round.', big: true },
    ],
  },
  {
    id: 19, date: 'Dec 16', title: 'Smarter bots',
    notes: [
      { text: "Bots no longer shoot their own teammates. They step aside for a clear shot instead.", big: true },
      { text: 'Bots no longer get stuck on doors or behind open ones.', big: true },
      { text: 'One in the Chamber: bots out of bullets now charge in with the knife instead of freezing.' },
      { text: "Bots move round corners for a clear shot instead of hitting the wall." },
      { text: 'Bots can now squeeze through narrow gaps between desks and walls.' },
    ],
  },
  {
    id: 18, date: 'Dec 16', title: 'New death screen',
    notes: [
      { text: 'When you go down the screen cuts to black, then the killcam plays in a new frame.', big: true },
    ],
  },
  {
    id: 17, date: 'Dec 16', title: 'Kills feel instant',
    notes: [
      { text: 'Hits and kills show the moment you fire, with a hit tick and a kill sound.', big: true },
      { text: 'Hit markers: yellow while waiting on the server, then white for a hit or red for a kill.' },
      { text: 'Fairer shots on a laggy connection: the server checks what was on your screen.' },
    ],
  },
  {
    id: 16, date: 'Dec 16', title: 'Medical gear',
    notes: [
      { text: 'Morphine syringe (gadget): heals 50. Use it on a teammate or yourself.', big: true },
      { text: 'Saline bag (gadget): revive a downed teammate. Only one per round.', big: true },
    ],
  },
  {
    id: 15, date: 'Dec 16', title: 'Custom games',
    notes: [
      { text: 'Custom rules: round time, friendly fire, allowed guns and more.', big: true },
      { text: 'Add bots to any match, so you can play when nobody else is on.', big: true },
    ],
  },
  {
    id: 14, date: 'Dec 16', title: 'Range tools',
    notes: [
      { text: 'Range tools in training (Esc menu): spawn targets or bots and pick how they act.', big: true },
      { text: 'Pop-up reaction drill. Your reaction time shows after every hit.', big: true },
      { text: 'Signposts removed from the training range.' },
    ],
  },
  {
    id: 13, date: 'Dec 16', title: 'Riot shield, crossbow, throwing knives',
    notes: [
      { text: 'Riot shield: blocks bullets from the front. Pistol only, slow walk.', big: true },
      { text: 'Crossbow: silent, no smoke puff, 1 hit kills, slow to reload.', big: true },
      { text: 'Throwing knives (sidearm): silent, short range, walk over them to pick them up.', big: true },
    ],
  },
  {
    id: 12, date: 'Dec 16', title: 'Four new grenades',
    notes: [
      { text: 'Stinger grenade: rubber pellets slow you, shake your aim and blur your view.', big: true },
      { text: 'Gas grenade: a cloud that hurts anyone inside. Walls stop it.', big: true },
      { text: 'Sticky charge: sticks to walls and doors, press the grenade key again to blow it.', big: true },
      { text: 'EMP: one use, map-wide. Enemy gadgets and flashlights die for 8 seconds.', big: true },
      { text: 'Smoke flows: it fills rooms, pours through doorways and stops at walls.', big: true },
    ],
  },
  {
    id: 11, date: 'Dec 16', title: 'Pings and callouts',
    notes: [
      { text: 'Ping (Z): mark a spot, door or enemy for your team without typing.', big: true },
      { text: 'Quick callouts (hold X): Enemy here, Stack up, Breaching, Clear, Need help and more.', big: true },
    ],
  },
  {
    id: 10, date: 'Dec 16', title: 'Six new maps',
    notes: [
      { text: 'Six new maps: embassy, cargo ship, subway, prison, mansion, cartel safe house.', big: true },
      { text: 'Claymores removed.' },
    ],
  },
  {
    id: 9, date: 'Dec 16', title: 'Daily missions',
    notes: [
      { text: 'Daily missions: 3 new co-op missions against bots every day, with stars to earn.', big: true },
    ],
  },
  {
    id: 8, date: 'Dec 15', title: 'Molotovs and hit markers',
    notes: [
      { text: 'Molotov grenade: smashes on impact and burns for 8 seconds.', big: true },
      { text: 'Hits and kills show instantly, with a hit marker.', big: true },
      { text: 'Lag compensation: shots count where you saw the enemy.' },
    ],
  },
  {
    id: 7, date: 'Dec 15', title: 'Lobbies, chat and loud shotguns',
    notes: [
      { text: 'Text chat in lobbies and matches: . for everyone, , for your team.', big: true },
      { text: 'Lobby list on the home screen, with public and private lobbies.', big: true },
      { text: 'New lobby screen with map pictures.', big: true },
      { text: 'Hold E to kick a door down.', big: true },
      { text: 'Shotguns shred wooden cover and blow doors off their hinges.', big: true },
      { text: 'A see-through halo shows which way sounds come from.', big: true },
      { text: 'Patch notes, right here.' },
      { text: 'SMG nerfed.' },
      { text: 'The door camera looks where you aim it.' },
      { text: 'Motion sensors also warn the enemy they\'re being watched.' },
      { text: 'Doors, holes and explosions you can\'t see stay hidden.' },
      { text: 'Fixed a rare freeze when shots hit.' },
    ],
  },
  {
    id: 6, date: 'Dec 14', title: 'Smoother online play',
    notes: [
      { text: 'Pick a map size, from Tiny to Gigantic.', big: true },
      { text: 'Less lag: the server moved to Dallas and rubber-banding is fixed.', big: true },
      { text: 'See how many players are online now.' },
      { text: '= toggles fullscreen.' },
    ],
  },
  {
    id: 5, date: 'Dec 14', title: 'Night maps',
    notes: [
      { text: 'Night maps: lights off, gun flashlights on L.', big: true },
      { text: 'Weapon attachments: optics, muzzles and magazines.', big: true },
      { text: 'Killcam: see how you got taken out.', big: true },
      { text: 'Map editor: draw a building, share it by code.', big: true },
      { text: 'Window Punch gadget: smash a window and climb through.', big: true },
      { text: 'Training range has an instructor with room clearing lessons.', big: true },
      { text: 'Motion sensor only flashes its zone red now.' },
      { text: 'Gunfire you can\'t see shows as a smoke puff.' },
      { text: 'You can see enemy flashlight beams.' },
    ],
  },
  {
    id: 4, date: 'Dec 14', title: 'New maps',
    notes: [
      { text: 'New maps: bank, office, warehouse, apartments and a walled compound.', big: true },
      { text: 'Sound: guns, footsteps, doors and grenades.', big: true },
      { text: 'Crouch on C behind low cover.', big: true },
      { text: 'Carry two gadgets.', big: true },
      { text: 'Shoot through wooden tables and crates.', big: true },
      { text: 'Tab scoreboard.', big: true },
      { text: 'Touch controls for phones and iPads (Settings > Gameplay).', big: true },
      { text: 'Shaped charge blows a hole in an outside wall.' },
    ],
  },
  {
    id: 3, date: 'Dec 14', title: 'Breaching',
    notes: [
      { text: 'Breaching charges blow holes in inside walls.', big: true },
      { text: 'Spectate a teammate after you die.', big: true },
      { text: 'New loadout screen with gun pictures and stats.', big: true },
      { text: 'Melee on V.', big: true },
      { text: 'Gun Game is free-for-all. Lobbies can go past 2 vs 2.', big: true },
      { text: 'New player and gun art.' },
      { text: 'Doors: tap E, they swing on their own.' },
      { text: 'Bots hold corners and use cover.' },
      { text: 'Space fires by default. ` works as Esc.' },
    ],
  },
  {
    id: 2, date: 'Dec 13', title: 'Snappier controls',
    notes: [
      { text: 'Moving and shooting respond instantly.', big: true },
      { text: 'All settings in one menu.' },
      { text: 'New Movement cushion setting.' },
      { text: 'Bots only shoot what\'s on their screen.' },
    ],
  },
];

const SEEN_KEY = 'floorplan-patch-seen';
/** Most big changes the combined list shows before "and N more". */
export const MAX_COMBINED = 8;

/** What to show for someone who last saw patch `seen` (null = never opened patch notes). */
export type Popup =
  | { kind: 'none' }
  | { kind: 'one'; patch: Patch }
  | { kind: 'combined'; since: number; notes: Note[]; more: number; patches: number };

/** Players from before patch notes existed have no "seen" mark: treat them as up to date until this id. */
const OLD_PLAYER_SEEN = 5; // keep: old players see patches 6+ combined

export function popupFor(seen: number | null, returning: boolean, patches = PATCHES): Popup {
  const from = seen ?? (returning ? OLD_PLAYER_SEEN : Infinity);
  const unseen = patches.filter((p) => p.id > from);
  if (unseen.length === 0) return { kind: 'none' };
  if (unseen.length === 1) return { kind: 'one', patch: unseen[0] };
  let notes = unseen.flatMap((p) => p.notes.filter((n) => n.big));
  const total = unseen.reduce((s, p) => s + p.notes.length, 0);
  if (notes.length === 0) notes = unseen.flatMap((p) => p.notes);
  const shown = notes.slice(0, MAX_COMBINED);
  return { kind: 'combined', since: from, notes: shown, more: total - shown.length, patches: unseen.length };
}

// --- The pop-up -----------------------------------------------------------------------------------

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function noteList(notes: Note[]): HTMLUListElement {
  const ul = el('ul', 'pn-list');
  for (const n of notes) ul.append(el('li', n.big ? 'big' : '', n.text));
  return ul;
}

function readSeen(): number | null {
  try { const v = localStorage.getItem(SEEN_KEY); return v === null ? null : Number(v) || 0; } catch { return null; }
}
function markSeen(): void {
  try { localStorage.setItem(SEEN_KEY, String(PATCHES[0].id)); } catch { /* private mode */ }
}
/** Someone who played before (they have saved settings, a name or a tab). */
function isReturning(): boolean {
  try { return ['floorplan-settings', 'floorplan-name', 'floorplan-tab'].some((k) => localStorage.getItem(k) !== null); } catch { return false; }
}

let box: HTMLDivElement | null = null;

function open(fill: (body: HTMLElement) => void, heading: string, kicker: string): void {
  close();
  box = el('div', 'pn-back');
  const card = el('section', 'pn-card');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-label', heading);
  card.append(el('p', 'pn-kicker', kicker), el('h2', '', heading));
  const body = el('div', 'pn-body');
  fill(body);
  const bar = el('div', 'pn-bar');
  const ok = el('button', '', 'Got it');
  ok.type = 'button';
  ok.addEventListener('click', close);
  bar.append(ok);
  card.append(body, bar);
  box.append(card);
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  document.body.append(box);
  ok.focus({ preventScroll: true });
}

function close(): void {
  if (!box) return;
  box.remove();
  box = null;
  markSeen();
  updateDot();
}

/** Full history: every patch, newest first. */
export function showAllPatchNotes(): void {
  open((body) => {
    for (const p of PATCHES) {
      const sec = el('section', 'pn-patch');
      sec.append(el('h3', '', p.title), el('p', 'pn-date', p.date), noteList(p.notes));
      body.append(sec);
    }
  }, 'Patch notes', 'What\'s new');
}

let dotButton: HTMLElement | null = null;
function updateDot(): void {
  dotButton?.classList.toggle('pn-new', popupFor(readSeen(), isReturning()).kind !== 'none');
}

/** Call once on load. `button` opens the full history. Shows a pop-up if there's something new. */
export function initPatchNotes(button: HTMLElement): void {
  dotButton = button;
  button.addEventListener('click', showAllPatchNotes);
  const p = popupFor(readSeen(), isReturning());
  if (p.kind === 'none') { if (readSeen() === null) markSeen(); return; }
  updateDot();
  if (p.kind === 'one') {
    open((body) => { body.append(noteList(p.patch.notes)); }, p.patch.title, `Update · ${p.patch.date}`);
  } else {
    open((body) => {
      body.append(noteList(p.notes));
      if (p.more > 0) {
        const more = el('button', 'link', `See all ${p.more + p.notes.length} changes`);
        more.type = 'button';
        more.addEventListener('click', showAllPatchNotes);
        body.append(more);
      }
    }, 'While you were away', `${p.patches} updates`);
  }
}

/** Esc closes the pop-up. Returns true if it was open. */
export function closePatchNotes(): boolean {
  if (!box) return false;
  close();
  return true;
}

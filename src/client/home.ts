import { ACTIONS, binds, keyLabel, onBindsChange, rebind, RESERVED, resetBinds, type Action } from './keybinds';
import { LOOK_AHEAD_DISTANCE, onSettingsChange, resetSettings, setSetting, settings, type Settings, type VolumeKey } from './settings';

/** The Settings panel, with Keybinds as one of its sections. It lives on the home screen and can also be
 *  opened from the Esc menu during a match (main.ts moves the same panel into an overlay). */

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

// --- Keybinds ----------------------------------------------------------------------------

/** Fills `root` with one row per action. Click a key, then press the new key or mouse button. */
export function buildKeybinds(root: HTMLElement): void {
  const keyButtons = new Map<Action, HTMLButtonElement>();
  let listening: Action | null = null;

  const list = el('div', 'bind-list');
  let group = '';
  for (const a of ACTIONS) {
    if (a.group !== group) {
      group = a.group;
      list.append(el('div', 'bind-group', group));
    }
    const row = el('div', 'bind-row');
    const b = el('button', 'bind-key');
    b.type = 'button';
    b.addEventListener('click', () => start(a.id));
    keyButtons.set(a.id, b);
    row.append(el('span', 'bind-name', a.name), b);
    list.append(row);
  }
  const reset = el('button', 'quiet', 'Reset keys');
  reset.type = 'button';
  reset.addEventListener('click', () => { stop(); resetBinds(); });
  const help = el('p', 'note', 'Click a key, then press the new key or mouse button. Esc or ` cancels. ' +
    'If the key is already used, the two actions swap. Esc (or ` / ~ on iPad) always opens the menu.');
  const pad = el('p', 'note', 'Gamepad: left stick move · right stick aim · RT fire · LT steady · X reload · Y swap · A door / use · RB grenade · LB gadget 1 · B gadget 2');
  // Movement style sits with the movement keys. It's stored with the other settings (settings.ts).
  const moveRow = el('div', 'setting');
  const moveText = el('span');
  moveText.append(el('strong', '', 'Movement direction'),
    el('small', '', 'Screen: W is always up (north), A is left (west). Character: W walks toward where you aim, A and D step sideways, S backs up. Gamepad sticks always use Screen.'));
  const moveOpts = el('div', 'segmented');
  const moveButtons: [HTMLButtonElement, Settings['movement']][] = [];
  for (const [v, name] of [['screen', 'Screen'], ['facing', 'Character']] as const) {
    const b = el('button', '', name);
    b.type = 'button';
    b.addEventListener('click', () => { setSetting('movement', v); renderMove(); });
    moveButtons.push([b, v]);
    moveOpts.append(b);
  }
  function renderMove(): void {
    for (const [b, v] of moveButtons) { b.classList.toggle('picked', settings.movement === v); b.setAttribute('aria-pressed', String(settings.movement === v)); }
  }
  renderMove();
  onSettingsChange(renderMove);
  moveRow.append(moveText, moveOpts);
  list.querySelector('.bind-group')!.after(moveRow);
  root.replaceChildren(help, list, el('div', 'row'), pad);
  root.querySelector('.row')!.append(reset);

  function render(): void {
    for (const [id, b] of keyButtons) {
      const on = id === listening;
      b.textContent = on ? 'Press a key…' : keyLabel(binds[id]);
      b.classList.toggle('listening', on);
    }
  }

  function start(a: Action): void {
    listening = a;
    render();
    window.addEventListener('keydown', onKey, true);
    // Wait a moment so the click that opened this doesn't count as the new binding.
    setTimeout(() => { if (listening === a) window.addEventListener('mousedown', onMouse, true); }, 0);
  }
  function stop(): void {
    listening = null;
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('mousedown', onMouse, true);
    render();
  }
  function onKey(e: KeyboardEvent): void {
    e.preventDefault();
    e.stopImmediatePropagation(); // don't let Esc also close the menu
    if (listening && !RESERVED.has(e.code)) rebind(listening, e.code);
    stop();
  }
  function onMouse(e: MouseEvent): void {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (listening) rebind(listening, `Mouse${e.button}`);
    if (e.button === 2) window.addEventListener('contextmenu', (c) => c.preventDefault(), { once: true, capture: true });
    stop();
  }

  onBindsChange(render);
  render();
}

// --- Settings ----------------------------------------------------------------------------

/** Fills `root` with the game settings. `onChange` runs after any change. */
export function buildSettings(root: HTMLElement, onChange: () => void = () => {}): void {
  const refresh: (() => void)[] = [];

  function toggle(key: 'showHint' | 'showScoreboard' | 'confirmLeave' | 'touchControls' | 'soundOnScreen', label: string, help: string): HTMLElement {
    const row = el('label', 'setting');
    const box = el('input');
    box.type = 'checkbox';
    box.addEventListener('change', () => { setSetting(key, box.checked); onChange(); });
    refresh.push(() => { box.checked = settings[key]; });
    const text = el('span');
    text.append(el('strong', '', label), el('small', '', help));
    row.append(box, text);
    return row;
  }

  function choice<K extends 'lookAhead' | 'movement' | 'aimAssist' | 'menuTheme'>(key: K, options: [Settings[K], string][], label: string, help: string): HTMLElement {
    const row = el('div', 'setting');
    const text = el('span');
    text.append(el('strong', '', label), el('small', '', help));
    const opts = el('div', 'segmented');
    for (const [v, name] of options) {
      const b = el('button', '', name);
      b.type = 'button';
      b.addEventListener('click', () => { setSetting(key, v); sync(); onChange(); });
      refresh.push(() => {
        b.classList.toggle('picked', settings[key] === v);
        b.setAttribute('aria-pressed', String(settings[key] === v));
      });
      opts.append(b);
    }
    row.append(text, opts);
    return row;
  }

  function slider(label: string, help: string, key: 'cushion' | VolumeKey = 'cushion', ends: [string, string] = ['Snappy', 'Fluid']): HTMLElement {
    const row = el('div', 'setting slider-setting');
    const text = el('span');
    text.append(el('strong', '', label), el('small', '', help));
    const box = el('div', 'slider');
    const range = el('input');
    range.type = 'range'; range.min = '0'; range.max = '100'; range.step = '5';
    range.setAttribute('aria-label', label);
    const endRow = el('div', 'slider-ends');
    endRow.append(el('span', '', ends[0]), el('span', 'slider-value'), el('span', '', ends[1]));
    const value = endRow.querySelector<HTMLElement>('.slider-value')!;
    // Volume applies while you drag, so you can hear it; the cushion is sent to the server when you let go.
    range.addEventListener('input', () => { value.textContent = range.value; if (key !== 'cushion') setSetting(key, Number(range.value)); });
    range.addEventListener('change', () => { setSetting(key, Number(range.value)); onChange(); });
    refresh.push(() => { range.value = String(settings[key]); value.textContent = String(settings[key]); });
    box.append(range, endRow);
    row.append(text, box);
    return row;
  }

  const reset = el('button', 'quiet', 'Reset settings (not keys)');
  reset.type = 'button';
  reset.addEventListener('click', () => { resetSettings(); sync(); onChange(); });
  const footer = el('div', 'row');
  footer.append(reset);

  // Collapsible sections. Which ones are open is remembered in this browser.
  const OPEN_KEY = 'floorplan-settings-open';
  let open: string[] = ['display'];
  try { open = JSON.parse(localStorage.getItem(OPEN_KEY) ?? 'null') ?? open; } catch { /* bad data */ }
  function section(id: string, title: string, blurb: string, ...rows: HTMLElement[]): HTMLDetailsElement {
    const d = el('details', 'settings-section');
    d.dataset.section = id;
    d.open = open.includes(id);
    const summary = el('summary');
    summary.append(el('span', 'section-title', title), el('span', 'section-blurb', blurb));
    const body = el('div', 'section-body');
    body.append(...rows);
    d.append(summary, body);
    d.addEventListener('toggle', () => {
      open = open.filter((x) => x !== id);
      if (d.open) open.push(id);
      try { localStorage.setItem(OPEN_KEY, JSON.stringify(open)); } catch { /* private mode */ }
    });
    return d;
  }
  const keys = el('div');
  buildKeybinds(keys);

  root.replaceChildren(
    el('p', 'note', 'Saved in this browser. Click a heading to open or close it.'),
    section('display', 'Display', 'Menu style, hint, scoreboard, camera',
      choice('menuTheme', [['light', 'Light'], ['dark', 'Dark']], 'Menu style', 'Light drafting paper, or dark graphite.'),
      toggle('showHint', 'Controls hint', 'The line of keys at the top left during a match.'),
      toggle('showScoreboard', 'Scoreboard and kill feed', 'Who is alive, and who shot who, at the top right.'),
      choice('lookAhead', (Object.keys(LOOK_AHEAD_DISTANCE) as Settings['lookAhead'][]).map((v) => [v, v[0].toUpperCase() + v.slice(1)]),
        'Camera look-ahead', 'How far the camera leans toward where you aim. Off keeps you in the centre.')),
    section('gameplay', 'Gameplay', 'Touch controls, aim assist, movement cushion, leaving a match',
      toggle('touchControls', 'Touch controls', 'For phones and iPads. Hold the device sideways in a claw grip: thumbs on the move and aim sticks, index fingers on FIRE and STEADY in the top corners.'),
      choice('aimAssist', [['off', 'Off'], ['low', 'Low'], ['normal', 'Normal'], ['strong', 'Strong']],
        'Aim assist', 'Your aim locks onto enemies you can see near your crosshair. Each gun locks differently.'),
      slider('Movement cushion', 'How quickly you speed up and stop. Snappy: instant starts and stops, so your aim settles sooner. Fluid: smooth and gliding. Works mid-match.'),
      toggle('confirmLeave', 'Ask before leaving a match', 'Leave match in the Esc menu asks you to click twice.')),
    section('audio', 'Audio', 'Volume, sound on screen',
      toggle('soundOnScreen', 'Show sounds on screen', 'A ring around you lights up toward sounds you can hear: red for gunfire, white for footsteps and doors, amber for reloads. Dashed means behind a wall. For playing without sound or headphones.'),
      slider('Master volume', 'Everything at once.', 'masterVolume', ['Off', 'Full']),
      slider('Game sounds', 'Guns, footsteps, doors, grenades.', 'effectsVolume', ['Off', 'Full']),
      slider('Menu sounds', 'Clicks in the menus.', 'uiVolume', ['Off', 'Full'])),
    section('controls', 'Keybinds', 'Keys, mouse, movement direction, gamepad', keys),
    footer,
  );

  function sync(): void { for (const f of refresh) f(); }
  sync();
}

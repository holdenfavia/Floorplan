/** Rebindable controls. Each action is bound to one key or mouse button, saved in this browser
 *  (localStorage). Codes are KeyboardEvent.code values ("KeyW", "Space", "ShiftLeft") or
 *  "Mouse0" (left), "Mouse1" (middle), "Mouse2" (right), "Mouse3"/"Mouse4" (side buttons). */

export type Action =
  | 'up' | 'down' | 'left' | 'right' | 'crouch'
  | 'light' | 'fire' | 'steady' | 'reload' | 'swap' | 'melee' | 'interact' | 'grenade' | 'gadget' | 'gadget2' | 'scoreboard' | 'fullscreen' | 'chat' | 'teamchat' | 'ping' | 'callout' | 'map';

export interface ActionInfo { id: Action; name: string; group: 'Move' | 'Shoot' | 'Use' }

export const ACTIONS: ActionInfo[] = [
  { id: 'up', name: 'Move up', group: 'Move' },
  { id: 'down', name: 'Move down', group: 'Move' },
  { id: 'left', name: 'Move left', group: 'Move' },
  { id: 'right', name: 'Move right', group: 'Move' },
  { id: 'crouch', name: 'Crouch (press again to stand)', group: 'Move' },
  { id: 'fire', name: 'Fire', group: 'Shoot' },
  { id: 'steady', name: 'Steady aim (double barrel: fire both)', group: 'Shoot' },
  { id: 'reload', name: 'Reload', group: 'Shoot' },
  { id: 'swap', name: 'Swap gun', group: 'Shoot' },
  { id: 'melee', name: 'Melee', group: 'Shoot' },
  { id: 'interact', name: 'Door / use / objective', group: 'Use' },
  { id: 'light', name: 'Flashlight on / off (night maps)', group: 'Use' },
  { id: 'grenade', name: 'Throw grenade', group: 'Use' },
  { id: 'gadget', name: 'Use gadget 1', group: 'Use' },
  { id: 'gadget2', name: 'Use gadget 2', group: 'Use' },
  { id: 'scoreboard', name: 'Scoreboard (hold)', group: 'Use' },
  { id: 'fullscreen', name: 'Fullscreen on / off', group: 'Use' },
  { id: 'chat', name: 'Chat to everyone', group: 'Use' },
  { id: 'teamchat', name: 'Chat to your team', group: 'Use' },
  { id: 'ping', name: 'Ping (mark a spot, door or enemy for your team)', group: 'Use' },
  { id: 'callout', name: 'Quick callouts (hold, point, let go)', group: 'Use' },
  { id: 'map', name: 'Town map, battle royale (hold)', group: 'Use' },
];

export const DEFAULT_BINDS: Record<Action, string> = {
  up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', crouch: 'KeyC',
  fire: 'Space', steady: 'Mouse2', reload: 'KeyR', swap: 'KeyQ', melee: 'KeyV',
  interact: 'KeyE', light: 'KeyL', grenade: 'KeyG', gadget: 'KeyF', gadget2: 'KeyT', scoreboard: 'Tab',
  fullscreen: 'Equal', chat: 'Period', teamchat: 'Comma', ping: 'KeyZ', callout: 'KeyX', map: 'KeyM',
};

/** Keys you can't bind: Escape always opens the menu, and so does ` / ~ (iPad keyboards often have no Esc). */
export const RESERVED = new Set(['Escape', 'Backquote']);

/** True for the keys that act as Esc: Escape itself, or ` / ~. */
export function isMenuKey(e: KeyboardEvent): boolean {
  return e.code === 'Escape' || e.code === 'Backquote' || e.key === '`' || e.key === '~';
}

const KEY = 'floorplan-keybinds';

function load(): Record<Action, string> {
  const binds = { ...DEFAULT_BINDS };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    for (const a of ACTIONS) {
      const v = saved[a.id];
      if (typeof v === 'string' && v && !RESERVED.has(v)) binds[a.id] = v;
    }
    // Fire used to default to left click. Move players who still have that onto the new default
    // (Space) once; left click keeps firing anyway (see clickFires).
    if (saved.v !== 2 && binds.fire === 'Mouse0' && !ACTIONS.some((a) => binds[a.id] === 'Space')) binds.fire = 'Space';
  }
  catch { /* bad data: use defaults */ }
  return binds;
}

/** The live bindings. Input code reads this every tick, so changes apply straight away. */
export const binds: Record<Action, string> = load();

const listeners: (() => void)[] = [];
export function onBindsChange(fn: () => void): void { listeners.push(fn); }

function save(): void {
  try { localStorage.setItem(KEY, JSON.stringify({ ...binds, v: 2 })); } catch { /* private mode */ }
  for (const fn of listeners) fn();
}

/** Binds `code` to `action`. If another action already used that code, the two swap keys. */
export function rebind(action: Action, code: string): void {
  if (RESERVED.has(code)) return;
  const other = ACTIONS.find((a) => a.id !== action && binds[a.id] === code);
  if (other) binds[other.id] = binds[action];
  binds[action] = code;
  save();
}

export function resetBinds(): void {
  Object.assign(binds, DEFAULT_BINDS);
  save();
}

/** Left click also fires, unless you've bound left click to another action. */
export const clickFires = (): boolean => !ACTIONS.some((a) => a.id !== 'fire' && binds[a.id] === 'Mouse0');

/** A name for a code, e.g. "W", "Space", "Left click", "L Shift". short: "LMB" etc. for tight spots like the HUD. */
export function keyLabel(code: string, short = false): string {
  const mouse: Record<string, string> = short
    ? { Mouse0: 'LMB', Mouse1: 'MMB', Mouse2: 'RMB', Mouse3: 'M4', Mouse4: 'M5' }
    : { Mouse0: 'Left click', Mouse1: 'Middle click', Mouse2: 'Right click', Mouse3: 'Mouse 4', Mouse4: 'Mouse 5' };
  if (mouse[code]) return mouse[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
  if (code.startsWith('Arrow')) return { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' }[code] ?? code;
  const named: Record<string, string> = {
    Space: 'Space', ShiftLeft: 'L Shift', ShiftRight: 'R Shift', ControlLeft: 'L Ctrl', ControlRight: 'R Ctrl',
    AltLeft: 'L Alt', AltRight: 'R Alt', Tab: 'Tab', CapsLock: 'Caps', Enter: 'Enter', Backspace: 'Backspace',
    Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
    Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
  };
  return named[code] ?? code;
}

/** Label for an action's key, e.g. key('interact') === "E". */
export const key = (a: Action, short = false): string => keyLabel(binds[a], short);

/** The in-game controls hint, built from your current keys. */
export function controlsHint(): string {
  const move = [binds.up, binds.left, binds.down, binds.right].map((c) => keyLabel(c));
  const moveText = move.join('') === 'WASD' ? 'WASD' : move.join(' ');
  return `${moveText} move · ${key('crouch')} crouch · Mouse aim · ${key('fire')}${binds.fire !== 'Mouse0' && clickFires() ? ' / click' : ''} fire · ${key('steady')} steady aim · ${key('reload')} reload · ` +
    `${key('swap')} swap gun · ${key('melee')} melee · ${key('interact')} door · hold ${key('interact')} objective · ${key('grenade')} grenade · ${key('gadget')} / ${key('gadget2')} gadgets · ${key('light')} flashlight · ${key('scoreboard')} scores · ${key('ping')} ping · hold ${key('callout')} callouts · ${key('chat')} chat (${key('teamchat')} team) · ${key('fullscreen')} fullscreen`;
}

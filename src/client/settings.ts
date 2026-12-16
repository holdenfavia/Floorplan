import { ASSIST_LEVELS, type AssistLevel } from '../sim/aimassist';
import { CUSHION } from '../sim/tuning';

/** Game settings, saved in this browser (localStorage). Read them anywhere with `settings.x`. */

export interface Settings {
  /** Show the line of controls at the top left during a match. */
  showHint: boolean;
  /** How far the camera looks ahead of you in the direction you aim. */
  lookAhead: 'off' | 'small' | 'normal' | 'far';
  /** Show the scoreboard and kill feed at the top right. */
  showScoreboard: boolean;
  /** Keyboard movement: 'screen' = W is always up the screen (north); 'facing' = W walks toward where
   *  you aim and A/D strafe left/right of it. */
  movement: 'screen' | 'facing';
  /** Aim assist: how strongly your aim locks onto enemies you can see. Each gun has its own base amount. */
  aimAssist: AssistLevel;
  /** Menu look: 'light' = Whiteprint (paper, blue ink), 'dark' = Graphite. Colours live in menus.css. */
  menuTheme: 'light' | 'dark';
  /** Movement cushion: 0 = snappy (instant start and stop), 100 = fluid (smooth speed-up and slow-down). */
  cushion: number;
  /** Ask before leaving a match from the Esc menu. */
  confirmLeave: boolean;
  /** Volumes, 0..100: everything, game sounds (guns, steps, doors), menu clicks. */
  masterVolume: number;
  effectsVolume: number;
  uiVolume: number;
  /** On-screen claw-grip sticks and buttons for phones and iPads (touch.ts). Off by default. */
  touchControls: boolean;
  /** Show which way sounds come from, as a ring around you (soundviz.ts). For playing without sound or stereo. */
  soundOnScreen: boolean;
}
export type VolumeKey = 'masterVolume' | 'effectsVolume' | 'uiVolume';

const DEFAULTS: Settings = { showHint: true, lookAhead: 'normal', showScoreboard: true, confirmLeave: false, touchControls: false, soundOnScreen: false, movement: 'screen', aimAssist: 'normal', menuTheme: 'light', cushion: CUSHION.default, masterVolume: 80, effectsVolume: 100, uiVolume: 60 };
export const LOOK_AHEAD_DISTANCE: Record<Settings['lookAhead'], number> = { off: 0, small: 55, normal: 110, far: 180 };

const KEY = 'floorplan-settings';

function load(): Settings {
  const s = { ...DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    if (typeof saved.showHint === 'boolean') s.showHint = saved.showHint;
    if (typeof saved.showScoreboard === 'boolean') s.showScoreboard = saved.showScoreboard;
    if (typeof saved.confirmLeave === 'boolean') s.confirmLeave = saved.confirmLeave;
    if (typeof saved.touchControls === 'boolean') s.touchControls = saved.touchControls;
    if (typeof saved.soundOnScreen === 'boolean') s.soundOnScreen = saved.soundOnScreen;
    if (saved.movement === 'screen' || saved.movement === 'facing') s.movement = saved.movement;
    if (saved.menuTheme === 'light' || saved.menuTheme === 'dark') s.menuTheme = saved.menuTheme;
    if (typeof saved.cushion === 'number' && saved.cushion >= 0 && saved.cushion <= 100) s.cushion = Math.round(saved.cushion);
    for (const k of ['masterVolume', 'effectsVolume', 'uiVolume'] as const) {
      const v = saved[k];
      if (typeof v === 'number' && v >= 0 && v <= 100) s[k] = Math.round(v);
    }
    if (saved.aimAssist && saved.aimAssist in ASSIST_LEVELS) s.aimAssist = saved.aimAssist;
    if (saved.lookAhead && saved.lookAhead in LOOK_AHEAD_DISTANCE) s.lookAhead = saved.lookAhead;
  } catch { /* bad data: use defaults */ }
  return s;
}

export const settings: Settings = load();

const listeners: (() => void)[] = [];
export function onSettingsChange(fn: () => void): void { listeners.push(fn); }

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
  settings[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private mode */ }
  for (const fn of listeners) fn();
}

export function resetSettings(): void {
  Object.assign(settings, DEFAULTS);
  try { localStorage.removeItem(KEY); } catch { /* private mode */ }
  for (const fn of listeners) fn();
}

/** Puts the menu theme class on <html> (index.html also does this before first paint). */
function applyTheme(): void { document.documentElement.classList.toggle('theme-dark', settings.menuTheme === 'dark'); }
if (typeof document !== 'undefined') { applyTheme(); onSettingsChange(applyTheme); }

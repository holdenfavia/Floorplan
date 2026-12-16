import { PLAYER } from '../sim/tuning';
import { key, onBindsChange } from './keybinds';
import { cleanLoadout, fullReloadTime, PRIMARIES, SECONDARIES, WEAPONS, type Loadout, type Weapon } from '../sim/weapons';
import {
  ATTACK_GADGETS, cleanGear, cleanRoleGadgets, DEFEND_GADGETS, GADGETS, GEAR, GRENADES, MORPHINE, type Gear, type GearInfo, type RoleGadgets,
} from '../sim/gear';
import { DEFAULT_MODE, MODES, PRICES, type ModeId } from '../sim/modes';
import { drawGearIcon } from './hud';
import { drawGunSprite } from './gunsprites';
import {
  ATTACH_SLOTS, ATTACHMENTS, attachmentsFor, cleanAttach, NO_ATTACH, slotIndex, withAttach,
  type Attach, type AttachmentInfo, type AttachSlot, type LoadoutAttach,
} from '../sim/attachments';
import type { WeaponId } from '../sim/weapons';

/** The loadout screen: main gun, pistol, grenade and two gadgets. It opens from the home screen,
 *  the lobby and the Esc menu. You keep three preferred loadouts in this browser (localStorage);
 *  the one you picked last is used whenever you join a lobby.
 *
 *  Layout: the saved loadouts are a column of cards on the left. The one you picked fills the big
 *  panel on the right: a large tile for the main gun, then the pistol, grenade and gadgets. Each gun
 *  shows bars for damage, fire rate, range, accuracy, mobility and reload. Click any tile to open a
 *  grid of everything that fits that slot; hovering an option compares it to what you carry now. */

const PRESETS_KEY = 'floorplan-presets';
// Older versions saved a single loadout under these keys; it becomes preset 1.
const GUNS_KEY = 'floorplan-loadout';
const GEAR_KEY = 'floorplan-gear';
const ROLES_KEY = 'floorplan-role-gadgets';
export const PRESET_COUNT = 3;

/** Everything you carry. attach remembers the attachments you put on each gun, even ones you don't carry now. */
export interface Kit { guns: Loadout; gear: Gear; roles: RoleGadgets; attach: Partial<Record<WeaponId, Attach>> }
interface Preset { name: string; kit: Kit }
interface Presets { active: number; list: Preset[] }

const read = (key: string) => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };
function cleanAttachMap(raw: unknown): Partial<Record<WeaponId, Attach>> {
  const out: Partial<Record<WeaponId, Attach>> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const w of [...PRIMARIES, ...SECONDARIES]) {
    const a = cleanAttach(w.id, (raw as Record<string, unknown>)[w.id]);
    if (a.some(Boolean)) out[w.id] = a;
  }
  return out;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const cleanKit = (k: any): Kit => ({
  guns: cleanLoadout(k?.guns?.[0], k?.guns?.[1]),
  gear: cleanGear(k?.gear),
  roles: cleanRoleGadgets(k?.roles),
  attach: cleanAttachMap(k?.attach),
});

/** The attachments on the two guns of a kit, as the server wants them. */
export function kitAttach(k: Kit): LoadoutAttach {
  return [k.attach[k.guns[0]] ?? [...NO_ATTACH], k.attach[k.guns[1]] ?? [...NO_ATTACH]];
}
const defaultName = (i: number) => `Loadout ${i + 1}`;

function loadPresets(): Presets {
  const saved = read(PRESETS_KEY);
  const old = cleanKit({ guns: read(GUNS_KEY), gear: read(GEAR_KEY), roles: read(ROLES_KEY) });
  const list: Preset[] = [];
  for (let i = 0; i < PRESET_COUNT; i++) {
    const p = saved?.list?.[i];
    const name = typeof p?.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 20) : defaultName(i);
    list.push({ name, kit: p ? cleanKit(p.kit) : old });
  }
  const active = Number.isInteger(saved?.active) && saved.active >= 0 && saved.active < PRESET_COUNT ? saved.active : 0;
  return { active, list };
}

const presets = loadPresets();

function savePresets(): void {
  try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch { /* private mode */ }
}

/** The preferred loadout you'll take into your next lobby. */
export function savedKit(): Kit {
  return presets.list[presets.active].kit;
}

/** e.g. "Carbine + Pistol · Flashbang + Breaching charge + Door camera" */
export function kitLabel(guns: Loadout, gear?: Gear): string {
  const g = `${WEAPONS[guns[0]].name} + ${WEAPONS[guns[1]].name}`;
  return gear ? `${g} · ${gear.map((id) => GEAR[id].name).join(' + ')}` : g;
}

/** Short stats line, e.g. "3 hits to kill · 20 rounds · 500 per min · 2.4s reload". */
function gunStats(w: Weapon): string {
  const pellets = w.pellets ?? 1;
  const hits = Math.ceil(PLAYER.maxHealth / w.damage);
  const closeShots = Math.ceil(PLAYER.maxHealth / (w.damage * pellets));
  const kill = pellets > 1 ? `${pellets} pellets, ${closeShots} shot${closeShots > 1 ? 's' : ''} up close` : hits === 1 ? '1 hit kills' : `${hits} hits to kill`;
  const burst = w.burstCount ?? 1;
  const rate = burst > 1
    ? `${burst}-round bursts`
    : `${Math.round(60 / w.fireInterval)} per min${w.automatic ? ', auto' : ''}`;
  const parts = w.thrown
    ? [kill, `${w.magazineSize} knives`, rate, 'pick them back up']
    : [kill, `${w.magazineSize} round${w.magazineSize > 1 ? 's' : ''}`, rate, w.reloadStyle === 'shells' ? `${w.reloadTime}s per shell` : `${fullReloadTime(w)}s reload`];
  if (w.shield) parts.push('blocks bullets from the front');
  if (w.silent) parts.push('silent');
  if (w.moveSpeedMultiplier && w.moveSpeedMultiplier < 1) parts.push(`${Math.round((1 - w.moveSpeedMultiplier) * 100)}% slower walk`);
  return parts.join(' · ');
}

function gearStats(g: GearInfo, action: GearAction): string {
  if (g.id === 'plasma') return `Unlimited · press ${key(action)} next to any wall, hold still 2s`;
  if (g.id === 'punch') return `Unlimited · press ${key(action)} next to a window`;
  if (g.id === 'morphine') return `${g.count} per round · +${MORPHINE.heal} health · press ${key(action)} facing a hurt teammate, or alone for yourself`;
  if (g.armor) return `Worn · soaks ${g.count} damage per round · nothing to press`;
  if (g.id === 'saline') return `1 per round · press ${key(action)} over a downed teammate`;
  const verb = g.id === 'breach' ? 'use it at a door or inside wall' : g.id === 'shaped' ? 'use it at a door or any wall' : g.id === 'doorcam' || g.id === 'barricade' ? 'use it at a door' : 'throw';
  return `${g.count} per round · press ${key(action)} to ${verb}`;
}


type GearAction = 'grenade' | 'gadget' | 'gadget2';

// ---------------------------------------------------------------- stat bars

/** One bar on a gun card: a 0..1 fill plus the real number beside it. */
interface Stat { label: string; value: (w: Weapon) => number; text: (w: Weapon) => string; higherIsBetter: boolean }

const shotsPerMin = (w: Weapon) => (60 / w.fireInterval) * (w.burstCount ?? 1);
/** Lower is tighter: mostly the settled cone, some of the cone while moving, and how wide pellets fan out. */
const spreadScore = (w: Weapon) => 2 * w.baseSpreadDeg + 0.15 * w.maxExtraSpreadDeg + 0.5 * (w.pelletSpreadDeg ?? 0);
const mobility = (w: Weapon) => (w.moveSpeedMultiplier ?? 1) - 0.12 * w.equipTime;

const STATS: Stat[] = [
  { label: 'Damage', value: (w) => Math.min(100, w.damage * (w.pellets ?? 1)), higherIsBetter: true,
    text: (w) => (w.pellets ?? 1) > 1 ? `${w.pellets}×${w.damage}` : `${w.damage}` },
  { label: 'Fire rate', value: shotsPerMin, higherIsBetter: true, text: (w) => `${Math.round(shotsPerMin(w))}/min` },
  { label: 'Range', value: (w) => w.maxRange, higherIsBetter: true, text: (w) => `${Math.round(w.maxRange / 10)} m` },
  { label: 'Accuracy', value: spreadScore, higherIsBetter: false, text: () => '' },
  { label: 'Mobility', value: mobility, higherIsBetter: true, text: (w) => `${Math.round((w.moveSpeedMultiplier ?? 1) * 100)}% walk` },
  { label: 'Reload', value: (w) => fullReloadTime(w), higherIsBetter: false, text: (w) => (w.thrown ? 'pick up' : `${fullReloadTime(w)}s`) },
];

const ALL_GUNS = [...PRIMARIES, ...SECONDARIES];
/** 0..1 for a bar, scaled against every gun in the game (worst gun ≈ 0.1, best = 1). */
function statFill(s: Stat, w: Weapon): number {
  const vals = ALL_GUNS.map(s.value);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  let t = hi === lo ? 1 : (s.value(w) - lo) / (hi - lo);
  if (!s.higherIsBetter) t = 1 - t;
  return 0.1 + 0.9 * Math.min(1, Math.max(0, t)); // attachments can push a gun past the best plain gun
}

// ---------------------------------------------------------------- choices and slots

interface Choice { id: string; name: string; blurb: string; stats: () => string; gun?: Weapon; gear?: GearInfo }
/** kind says when the slot is shown: gadget = modes without sides, attack/defend = modes with sides. */
/** partner: the other slot of a gadget pair. The two always hold different gadgets. */
interface Slot { label: string; title: string; choices: Choice[]; kind: 'gun' | 'grenade' | 'gadget' | 'attack' | 'defend'; partner?: number }

const gunChoice = (w: Weapon): Choice => ({ id: w.id, name: w.name, blurb: w.blurb, stats: () => gunStats(w), gun: w });
const gearChoice = (g: GearInfo, action: GearAction): Choice =>
  ({ id: g.id, name: g.name, blurb: g.blurb, stats: () => gearStats(g, action), gear: g });
const SLOTS: Slot[] = [
  { label: 'Primary', title: 'Choose a main gun', kind: 'gun', choices: PRIMARIES.map(gunChoice) },
  { label: 'Secondary', title: 'Choose a pistol', kind: 'gun', choices: SECONDARIES.map(gunChoice) },
  { label: 'Grenade', title: 'Choose a grenade', kind: 'grenade', choices: GRENADES.map((g) => gearChoice(g, 'grenade')) },
  { label: 'Gadget 1', title: 'Choose your first gadget', kind: 'gadget', partner: 4, choices: GADGETS.map((g) => gearChoice(g, 'gadget')) },
  { label: 'Gadget 2', title: 'Choose your second gadget', kind: 'gadget', partner: 3, choices: GADGETS.map((g) => gearChoice(g, 'gadget2')) },
  { label: 'Gadget 1 · attacking', title: 'Choose your first gadget for attacking', kind: 'attack', partner: 6, choices: ATTACK_GADGETS.map((g) => gearChoice(g, 'gadget')) },
  { label: 'Gadget 2 · attacking', title: 'Choose your second gadget for attacking', kind: 'attack', partner: 5, choices: ATTACK_GADGETS.map((g) => gearChoice(g, 'gadget2')) },
  { label: 'Gadget 1 · defending', title: 'Choose your first gadget for defending', kind: 'defend', partner: 8, choices: DEFEND_GADGETS.map((g) => gearChoice(g, 'gadget')) },
  { label: 'Gadget 2 · defending', title: 'Choose your second gadget for defending', kind: 'defend', partner: 7, choices: DEFEND_GADGETS.map((g) => gearChoice(g, 'gadget2')) },
];

const toArray = (k: Kit): string[] => [...k.guns, ...k.gear, ...k.roles];
const toKit = (a: string[], attach: Kit['attach']): Kit => ({ guns: cleanLoadout(a[0], a[1]), gear: cleanGear(a.slice(2, 5)), roles: cleanRoleGadgets(a.slice(5, 9)), attach: { ...attach } });

// ---------------------------------------------------------------- little DOM helpers

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const button = (cls: string): HTMLButtonElement => { const b = el('button', cls); b.type = 'button'; return b; };
const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#1d3f73';

/** A canvas with the gun or gear silhouette in the menu's ink colour. */
function artCanvas(c: Choice, cssW: number, cssH: number): HTMLCanvasElement {
  const cv = el('canvas', 'lo-art');
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  cv.width = Math.round(cssW * dpr);
  cv.height = Math.round(cssH * dpr);
  cv.style.width = `${cssW}px`;
  cv.style.height = `${cssH}px`;
  const ctx = cv.getContext('2d');
  if (!ctx) return cv;
  ctx.scale(dpr, dpr);
  const ink = cssVar('--ink');
  if (c.gun) {
    // Pistols are short, so they get a smaller box than main guns (keeps their size believable next to rifles).
    const pistol = c.gun.slot === 'secondary';
    const w = pistol ? cssW * 0.7 : cssW, h = pistol ? cssH * 0.85 : cssH;
    drawGunSprite(ctx, c.gun.id, (cssW - w) / 2, (cssH - h) / 2, w, h, ink, cssVar('--paper'));
  } else if (c.gear) {
    const h = cssH * 0.8, w = h * 1.1;
    drawGearIcon(ctx, c.gear.id, (cssW - w) / 2, (cssH - h) / 2, w, h, ink, cssVar('--paper'));
  }
  return cv;
}

/** Six labelled bars. `compare` puts a tick where the gun you carry now sits. */
function statBars(w: Weapon, compare?: Weapon): HTMLElement {
  const box = el('div', 'lo-stats');
  for (const s of STATS) {
    const row = el('div', 'lo-stat');
    const track = el('div', 'lo-track');
    const fill = el('div', 'lo-fill');
    const f = statFill(s, w);
    fill.style.width = `${Math.round(f * 100)}%`;
    track.append(fill);
    if (compare && compare.id !== w.id) {
      const c = statFill(s, compare);
      const tick = el('div', 'lo-tick');
      tick.style.left = `${Math.round(c * 100)}%`;
      track.append(tick);
      if (Math.abs(f - c) > 0.02) row.classList.add(f > c ? 'better' : 'worse');
    }
    row.append(el('span', 'lo-stat-name', s.label), track, el('span', 'lo-stat-num', s.text(w)));
    box.append(row);
  }
  return box;
}

// ---------------------------------------------------------------- attachments

/** A small side-view drawing of an attachment, in the menu's ink colour. */
function drawAttachIcon(ctx: CanvasRenderingContext2D, id: string, w: number, h: number, ink: string, paper: string): void {
  const cx = w / 2, cy = h / 2;
  ctx.fillStyle = ink; ctx.strokeStyle = ink; ctx.lineWidth = 1.5;
  const rr = (x: number, y: number, rw: number, rh: number, r: number) => { ctx.beginPath(); ctx.roundRect(x, y, rw, rh, r); ctx.fill(); };
  switch (id) {
    case 'reddot':
      rr(cx - 9, cy + 3, 18, 4, 1); // mount
      rr(cx - 7, cy - 7, 14, 11, 3); // housing
      ctx.fillStyle = paper; rr(cx - 4, cy - 4, 8, 5, 2);
      ctx.fillStyle = '#e0453a'; ctx.beginPath(); ctx.arc(cx, cy - 1.5, 1.4, 0, Math.PI * 2); ctx.fill();
      return;
    case 'scope':
      rr(cx - 17, cy - 6, 9, 10, 2); rr(cx + 7, cy - 7, 11, 12, 2); rr(cx - 10, cy - 3.5, 19, 6, 2);
      rr(cx - 6, cy + 2, 4, 6, 1); rr(cx + 3, cy + 2, 4, 6, 1); rr(cx - 2, cy - 7, 4, 4, 1);
      return;
    case 'suppressor':
      rr(cx - 18, cy - 2.5, 6, 5, 1); rr(cx - 13, cy - 6, 31, 12, 4);
      ctx.strokeStyle = paper; ctx.lineWidth = 1;
      for (const x of [-4, 3, 10]) { ctx.beginPath(); ctx.moveTo(cx + x, cy - 5); ctx.lineTo(cx + x, cy + 5); ctx.stroke(); }
      return;
    case 'compensator':
      rr(cx - 14, cy - 2.5, 8, 5, 1); rr(cx - 7, cy - 5, 18, 10, 2);
      ctx.fillStyle = paper;
      for (const x of [-3, 2, 7]) rr(cx + x, cy - 5, 2, 4, 0.5);
      return;
    case 'extmag':
      ctx.beginPath(); ctx.moveTo(cx - 6, cy - 14); ctx.lineTo(cx + 4, cy - 14); ctx.lineTo(cx + 9, cy + 14); ctx.lineTo(cx - 1, cy + 14); ctx.closePath(); ctx.fill();
      ctx.fillStyle = paper; rr(cx - 3, cy - 2, 7, 1.5, 0.5); rr(cx - 2, cy + 4, 7, 1.5, 0.5);
      return;
    case 'fastmag':
      ctx.beginPath(); ctx.moveTo(cx - 9, cy - 9); ctx.lineTo(cx - 1, cy - 9); ctx.lineTo(cx + 2, cy + 9); ctx.lineTo(cx - 6, cy + 9); ctx.closePath(); ctx.fill();
      ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(cx - 5, cy + 9); ctx.lineTo(cx - 5, cy + 13); ctx.lineTo(cx + 3, cy + 13); ctx.stroke(); // pull tab
      ctx.lineWidth = 2; ctx.beginPath(); // speed lines
      for (const y of [-5, 0, 5]) { ctx.moveTo(cx + 6, cy + y); ctx.lineTo(cx + 14, cy + y); }
      ctx.stroke();
      return;
    default: // nothing fitted: a dashed empty box
      ctx.setLineDash([3, 3]); ctx.lineWidth = 1; ctx.globalAlpha = 0.6;
      ctx.strokeRect(cx - 10, cy - 7, 20, 14);
      ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
}

function attachCanvas(id: string, cssW: number, cssH: number): HTMLCanvasElement {
  const cv = el('canvas', 'lo-art');
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
  cv.style.width = `${cssW}px`; cv.style.height = `${cssH}px`;
  const ctx = cv.getContext('2d');
  if (ctx) {
    ctx.scale(dpr, dpr);
    const s = Math.min(cssW / 44, cssH / 32);
    ctx.translate(cssW / 2, cssH / 2); ctx.scale(s, s); ctx.translate(-22, -16);
    drawAttachIcon(ctx, id, 44, 32, cssVar('--ink'), cssVar('--paper'));
  }
  return cv;
}

/** What changes, e.g. "+50% rounds · reload 2.0s → 2.4s". Compares the gun with and without it. */
function attachChanges(plain: Weapon, a: AttachmentInfo): string {
  const m = a.apply(plain);
  const out: string[] = [];
  const pct = (x: number, y: number) => `${y > x ? '+' : ''}${Math.round((y / x - 1) * 100)}%`;
  if (m.magazineSize !== plain.magazineSize) out.push(`${plain.magazineSize} → ${m.magazineSize} rounds`);
  if (fullReloadTime(m) !== fullReloadTime(plain)) out.push(`reload ${fullReloadTime(plain).toFixed(1)}s → ${fullReloadTime(m).toFixed(1)}s`);
  if (m.baseSpreadDeg !== plain.baseSpreadDeg) out.push(`spread ${pct(plain.baseSpreadDeg, m.baseSpreadDeg)}`);
  if (m.recoilKickDeg !== plain.recoilKickDeg) out.push(`recoil ${pct(plain.recoilKickDeg, m.recoilKickDeg)}`);
  if (m.maxRange !== plain.maxRange) out.push(`range ${pct(plain.maxRange, m.maxRange)}`);
  if (m.settleTime !== plain.settleTime) out.push(`settle ${pct(plain.settleTime, m.settleTime)}`);
  if (m.equipTime !== plain.equipTime) out.push(`draw ${plain.equipTime.toFixed(2)}s → ${m.equipTime.toFixed(2)}s`);
  if ((m.moveSpeedMultiplier ?? 1) !== (plain.moveSpeedMultiplier ?? 1)) out.push(`walk ${Math.round((m.moveSpeedMultiplier ?? 1) * 100)}%`);
  if (m.suppressed) out.push('quiet shots');
  return out.join(' · ');
}

// ---------------------------------------------------------------- the screen

/** Fills `root` with the loadout screen. Calls onChange whenever the player picks something. */
export class LoadoutPicker {
  private picks: string[];
  private attach: Kit['attach'];
  /** Which gun's attachment slot has its picker open: gun 0 = main gun, 1 = pistol. */
  private openAtt: { gun: number; slot: AttachSlot } | null = null;
  private mode: ModeId = DEFAULT_MODE;
  /** Which slot's picker grid is open, or null for the overview. */
  private open: number | null = null;
  private readonly slotList: HTMLElement;
  private readonly main: HTMLElement;
  private readonly presetName: HTMLInputElement;
  private readonly note: HTMLParagraphElement;
  private readonly view: HTMLElement;

  constructor(root: HTMLElement, private readonly onChange: (k: Kit) => void, initial: Kit) {
    this.picks = toArray(initial);
    this.attach = { ...initial.attach };
    root.classList.add('lo');
    root.replaceChildren();

    this.slotList = el('nav', 'lo-slots');
    this.slotList.setAttribute('aria-label', 'Saved loadouts');
    this.main = el('div', 'lo-main');

    const header = el('div', 'lo-header');
    this.presetName = el('input', 'lo-name');
    this.presetName.maxLength = 20;
    this.presetName.setAttribute('aria-label', 'Name of this loadout');
    this.presetName.title = 'Click to rename this loadout';
    this.presetName.addEventListener('input', () => {
      presets.list[presets.active].name = this.presetName.value.trim() || defaultName(presets.active);
      savePresets();
      this.renderSlots();
      this.fitName();
    });
    header.append(this.presetName, el('span', 'lo-equipped', 'Equipped'));
    this.note = el('p', 'note-line');
    this.view = el('div', 'lo-view');
    this.main.append(header, this.note, this.view);
    root.append(this.slotList, this.main);

    this.render();
    onBindsChange(() => this.render()); // "press G to throw" follows your keybinds
    // Redraw the gun art when Settings switches between Whiteprint and Graphite.
    new MutationObserver(() => this.render()).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  }

  get value(): Kit { return toKit(this.picks, this.attach); }

  /** Shows the slots and prices that matter in this game mode. */
  setMode(mode: ModeId): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.render();
  }

  /** Custom games: guns the host banned (marked in the picker) and whether grenades and gadgets are on. */
  setBanned(banned: readonly string[], gear: boolean): void {
    if (banned.join() === this.banned.join() && gear === this.gearOn) return;
    this.banned = [...banned];
    this.gearOn = gear;
    this.render();
  }
  private banned: string[] = [];
  private gearOn = true;

  set(k: Kit): void {
    this.picks = toArray(k);
    this.attach = { ...k.attach };
    this.render();
  }

  /** Closes an open picker grid. Returns false if there was none (so Esc can close the whole screen). */
  back(): boolean {
    if (this.openAtt) {
      const { gun, slot } = this.openAtt;
      this.openAtt = null;
      this.render();
      this.view.querySelector<HTMLElement>(`[data-att="${gun}-${slot}"]`)?.focus({ preventScroll: true });
      return true;
    }
    if (this.open === null) return false;
    const slot = this.open;
    this.open = null;
    this.render();
    this.view.querySelector<HTMLElement>(`[data-slot="${slot}"]`)?.focus({ preventScroll: true });
    return true;
  }

  private pick(slot: number, id: string): void {
    this.open = null;
    if (this.picks[slot] !== id) {
      // Picking the gadget your other slot holds swaps the two.
      const partner = SLOTS[slot].partner;
      if (partner !== undefined && this.picks[partner] === id) this.picks[partner] = this.picks[slot];
      this.picks[slot] = id;
      presets.list[presets.active].kit = this.value;
      savePresets();
      this.onChange(this.value);
    }
    this.render();
    this.view.querySelector<HTMLElement>(`[data-slot="${slot}"]`)?.focus({ preventScroll: true });
  }

  /** Puts an attachment ('' = take it off) on one of your two guns. */
  private pickAttach(gun: number, slot: AttachSlot, id: string): void {
    this.openAtt = null;
    const gunId = this.picks[gun] as WeaponId;
    const cur: Attach = [...(this.attach[gunId] ?? NO_ATTACH)];
    if (cur[slotIndex(slot)] !== id) {
      cur[slotIndex(slot)] = id as Attach[number];
      const clean = cleanAttach(gunId, cur);
      if (clean.some(Boolean)) this.attach[gunId] = clean; else delete this.attach[gunId];
      presets.list[presets.active].kit = this.value;
      savePresets();
      this.onChange(this.value);
    }
    this.render();
    this.view.querySelector<HTMLElement>(`[data-att="${gun}-${slot}"]`)?.focus({ preventScroll: true });
  }

  /** One of your two guns with its attachments on. */
  private moddedGun(gun: number): Weapon {
    const id = this.picks[gun] as WeaponId;
    return withAttach(WEAPONS[id], this.attach[id]);
  }

  private usePreset(i: number): void {
    this.open = null;
    this.openAtt = null;
    if (i !== presets.active) {
      presets.active = i;
      savePresets();
      this.picks = toArray(savedKit());
      this.attach = { ...savedKit().attach };
      this.onChange(this.value);
    }
    this.render();
  }

  private slotShown(slot: Slot): boolean {
    const m = MODES[this.mode];
    if (!m.gear && slot.kind !== 'gun') return false;
    return slot.kind === 'gadget' ? !m.roles : slot.kind === 'attack' || slot.kind === 'defend' ? m.roles : true;
  }

  private price(id: string): HTMLElement | null {
    if (!MODES[this.mode].economy) return null;
    return el('span', 'price', `$${PRICES[id as keyof typeof PRICES] ?? 0}`);
  }

  private choiceOf(slot: number): Choice {
    return SLOTS[slot].choices.find((x) => x.id === this.picks[slot]) ?? SLOTS[slot].choices[0];
  }

  private render(): void {
    this.renderSlots();
    const m = MODES[this.mode];
    const notes: string[] = [];
    if (!m.ownGuns) notes.push(`${m.name} hands out its own guns. Your pick here is used in the other modes.`);
    if (!m.gear) notes.push(`No grenades or gadgets in ${m.name}.`);
    if (m.economy) notes.push(`${m.name}: you pay for this at the start of each round. Anything you can't afford is left out (the service pistol is free). Survivors keep their guns.`);
    if (m.roles) notes.push('Attackers and defenders get different gadgets. Pick two for each side.');
    if (m.economy) notes.push('Attachments are free.');
    if (m.ownGuns && this.banned.length) {
      const mine = [0, 1].map((i) => this.picks[i]).filter((id) => this.banned.includes(id));
      notes.push(mine.length ? `This lobby bans the ${mine.map((id) => WEAPONS[id as WeaponId].name).join(' and ')}: you'll get an allowed gun instead.` : 'This lobby bans some guns (marked in the lists).');
    }
    if (m.gear && !this.gearOn) notes.push('This lobby turned grenades and gadgets off.');
    this.note.textContent = notes.join(' ');
    this.note.hidden = !notes.length;
    if (document.activeElement !== this.presetName) this.presetName.value = presets.list[presets.active].name;
    this.fitName();
    if (this.open !== null && !this.slotShown(SLOTS[this.open])) this.open = null;
    this.view.replaceChildren(this.openAtt ? this.attachGrid(this.openAtt.gun, this.openAtt.slot) : this.open === null ? this.overview() : this.grid(this.open));
  }

  /** Keeps the name box as wide as the name, so the Equipped tag sits right after it. */
  private fitName(): void { this.presetName.size = Math.max(4, this.presetName.value.length + 1); }

  /** Left column: one card per saved loadout. */
  private renderSlots(): void {
    this.slotList.replaceChildren();
    presets.list.forEach((p, i) => {
      const on = i === presets.active;
      const b = button(on ? 'lo-slot picked' : 'lo-slot');
      b.setAttribute('aria-pressed', String(on));
      b.title = kitLabel(p.kit.guns, p.kit.gear);
      const top = el('span', 'lo-slot-top');
      top.append(el('span', 'lo-slot-num', String(i + 1).padStart(2, '0')), el('span', 'lo-slot-name', p.name));
      const gun = gunChoice(WEAPONS[p.kit.guns[0]]);
      b.append(top, artCanvas(gun, 160, 44), el('span', 'lo-slot-sub', `${WEAPONS[p.kit.guns[0]].name} · ${WEAPONS[p.kit.guns[1]].name}`));
      b.addEventListener('click', () => this.usePreset(i));
      this.slotList.append(b);
    });
  }

  /** The big panel: a tile per slot. */
  private overview(): HTMLElement {
    const box = el('div', 'lo-overview');
    const gear = el('div', 'lo-gear');
    SLOTS.forEach((slot, i) => {
      if (!this.slotShown(slot)) return;
      const c = this.choiceOf(i);
      const t = button(`lo-tile lo-tile-${i === 0 ? 'primary' : i === 1 ? 'secondary' : 'gear'}`);
      t.dataset.slot = String(i);
      t.setAttribute('aria-label', `${slot.label}: ${c.name}. Change`);
      const kicker = el('span', 'lo-kicker', slot.label);
      const name = el('span', 'lo-tile-name', c.name);
      const p = this.price(c.id);
      if (p) name.append(p);
      if (c.gun) {
        const big = i === 0;
        t.append(kicker, name, artCanvas(c, big ? 420 : 220, big ? 130 : 80), statBars(this.moddedGun(i)), el('span', 'lo-change', 'Change ▸'));
        const wrap = el('div', `lo-gunbox lo-gunbox-${big ? 'primary' : 'secondary'}`);
        wrap.append(t, this.attachRow(i));
        box.append(wrap);
      } else {
        const text = el('span', 'lo-gear-text');
        text.append(kicker, name, el('span', 'lo-gear-stats', c.stats()));
        t.append(artCanvas(c, 44, 40), text, el('span', 'lo-change', '▸'));
        t.title = c.blurb;
        gear.append(t);
      }
      t.addEventListener('click', () => { this.open = i; this.render(); this.view.querySelector<HTMLElement>('.lo-option.picked')?.focus({ preventScroll: true }); });
    });
    if (gear.childElementCount) box.append(gear);
    return box;
  }

  /** The three attachment chips under a gun tile: optic, muzzle, magazine. */
  private attachRow(gun: number): HTMLElement {
    const row = el('div', 'lo-atts');
    const plain = WEAPONS[this.picks[gun] as WeaponId];
    const on = this.attach[plain.id] ?? NO_ATTACH;
    for (const { slot, label } of ATTACH_SLOTS) {
      const fits = attachmentsFor(plain, slot);
      const id = on[slotIndex(slot)];
      const b = button(id ? 'lo-att on' : 'lo-att');
      b.dataset.att = `${gun}-${slot}`;
      const text = el('span', 'lo-att-text');
      text.append(el('span', 'lo-kicker', label), el('span', 'lo-att-name', id ? ATTACHMENTS[id].name : fits.length ? 'None' : 'Doesn\'t fit'));
      b.append(attachCanvas(id || 'none', 40, 28), text);
      if (!fits.length) { b.disabled = true; b.title = `Nothing fits the ${plain.name} in this slot`; }
      else {
        b.setAttribute('aria-label', `${plain.name} ${label}: ${id ? ATTACHMENTS[id].name : 'none'}. Change`);
        b.addEventListener('click', () => { this.openAtt = { gun, slot }; this.render(); this.view.querySelector<HTMLElement>('.lo-option.picked')?.focus({ preventScroll: true }); });
      }
      row.append(b);
    }
    return row;
  }

  /** The picker for one attachment slot on one gun. Hovering compares the gun's bars with what it has now. */
  private attachGrid(gun: number, slot: AttachSlot): HTMLElement {
    const plain = WEAPONS[this.picks[gun] as WeaponId];
    const on: Attach = this.attach[plain.id] ?? [...NO_ATTACH];
    const currentId = on[slotIndex(slot)];
    const nowGun = withAttach(plain, on);
    const label = ATTACH_SLOTS.find((x) => x.slot === slot)!.label;
    const box = el('div', 'lo-picker');
    const head = el('div', 'lo-picker-head');
    const back = button('quiet lo-back');
    back.textContent = '◂ Back';
    back.addEventListener('click', () => this.back());
    head.append(back, el('h3', 'lo-picker-title', `${plain.name}: choose ${slot === 'mag' ? 'a magazine' : `a${slot === 'optic' ? 'n' : ''} ${label.toLowerCase()}`}`));
    const cards = el('div', 'lo-options lo-options-att');
    const detail = el('aside', 'lo-detail');
    const withChoice = (id: string): Weapon => { const a: Attach = [...on]; a[slotIndex(slot)] = id as Attach[number]; return withAttach(plain, a); };
    const options: { id: string; name: string; blurb: string; info?: AttachmentInfo }[] = [
      { id: '', name: 'None', blurb: `Nothing in the ${label.toLowerCase()} slot. The ${plain.name} as it comes.` },
      ...attachmentsFor(plain, slot).map((a) => ({ id: a.id, name: a.name, blurb: a.blurb, info: a })),
    ];
    const show = (o: typeof options[number]) => {
      const g = withChoice(o.id);
      detail.replaceChildren(el('span', 'lo-kicker', o.id === currentId ? 'Equipped' : label), el('h3', 'lo-detail-name', o.name),
        attachCanvas(o.id || 'none', 110, 70), el('p', 'lo-blurb', o.blurb), statBars(g, nowGun));
      if (o.info) detail.append(el('p', 'lo-line lo-att-changes', attachChanges(plain, o.info)));
      detail.append(el('p', 'lo-line', gunStats(g)));
    };
    for (const o of options) {
      const picked = o.id === currentId;
      const b = button(picked ? 'lo-option picked' : 'lo-option');
      b.setAttribute('aria-pressed', String(picked));
      b.append(attachCanvas(o.id || 'none', 88, 56), el('span', 'lo-option-name', o.name));
      if (picked) b.append(el('span', 'lo-badge', 'Equipped'));
      b.addEventListener('mouseenter', () => show(o));
      b.addEventListener('focus', () => show(o));
      b.addEventListener('mouseleave', () => show(options.find((x) => x.id === currentId) ?? options[0]));
      b.addEventListener('click', () => this.pickAttach(gun, slot, o.id));
      cards.append(b);
    }
    show(options.find((x) => x.id === currentId) ?? options[0]);
    const body = el('div', 'lo-picker-body');
    body.append(cards, detail);
    box.append(head, body);
    return box;
  }

  /** The picker: every choice for one slot, with a details panel that follows hover and focus. */
  private grid(slot: number): HTMLElement {
    const s = SLOTS[slot];
    const current = this.choiceOf(slot);
    const box = el('div', 'lo-picker');
    const head = el('div', 'lo-picker-head');
    const back = button('quiet lo-back');
    back.textContent = '◂ Back';
    back.addEventListener('click', () => this.back());
    head.append(back, el('h3', 'lo-picker-title', s.title));
    const cards = el('div', 'lo-options');
    const detail = el('aside', 'lo-detail');
    const show = (c: Choice) => {
      detail.replaceChildren(el('span', 'lo-kicker', c.id === current.id ? 'Equipped' : s.label), el('h3', 'lo-detail-name', c.name),
        artCanvas(c, c.gun ? 288 : 90, c.gun ? 100 : 80), el('p', 'lo-blurb', c.blurb));
      if (c.gun) detail.append(statBars(c.gun, current.gun));
      detail.append(el('p', 'lo-line', c.stats()));
    };
    for (const c of s.choices) {
      const b = button(c.id === current.id ? 'lo-option picked' : 'lo-option');
      b.setAttribute('aria-pressed', String(c.id === current.id));
      const name = el('span', 'lo-option-name', c.name);
      const p = this.price(c.id);
      if (p) name.append(p);
      b.append(artCanvas(c, c.gun ? 170 : 50, c.gun ? 58 : 44), name);
      const banned = !!c.gun && MODES[this.mode].ownGuns && this.banned.includes(c.id);
      if (banned) { b.classList.add('banned'); b.append(el('span', 'lo-badge lo-banned', 'Banned here')); }
      else if (c.id === current.id) b.append(el('span', 'lo-badge', 'Equipped'));
      else if (s.partner !== undefined && c.id === this.picks[s.partner]) b.append(el('span', 'lo-badge', `In ${SLOTS[s.partner].label.split(' · ')[0]}`));
      b.addEventListener('mouseenter', () => show(c));
      b.addEventListener('focus', () => show(c));
      b.addEventListener('mouseleave', () => show(current));
      b.addEventListener('click', () => this.pick(slot, c.id));
      cards.append(b);
    }
    show(current);
    const body = el('div', 'lo-picker-body');
    body.append(cards, detail);
    box.append(head, body);
    return box;
  }
}

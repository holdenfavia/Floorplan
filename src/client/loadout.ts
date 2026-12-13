import { PLAYER } from '../sim/tuning';
import { cleanLoadout, fullReloadTime, PRIMARIES, SECONDARIES, WEAPONS, type Loadout, type Weapon } from '../sim/weapons';
import {
  ATTACK_GADGETS, cleanGear, cleanRoleGadgets, DEFEND_GADGETS, GADGETS, GEAR, GRENADES, type Gear, type GearInfo, type RoleGadgets,
} from '../sim/gear';
import { DEFAULT_MODE, MODES, PRICES, type ModeId } from '../sim/modes';

/** The loadout screen: main gun, pistol, grenade and gadget. It opens from the main menu,
 *  the lobby and the Esc menu. Your pick is remembered in this browser (localStorage). */

const GUNS_KEY = 'floorplan-loadout';
const GEAR_KEY = 'floorplan-gear';
const ROLES_KEY = 'floorplan-role-gadgets';

/** Everything you carry. */
export interface Kit { guns: Loadout; gear: Gear; roles: RoleGadgets }

export function savedKit(): Kit {
  const read = (key: string) => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };
  const guns = read(GUNS_KEY), gear = read(GEAR_KEY), roles = read(ROLES_KEY);
  return { guns: cleanLoadout(guns?.[0], guns?.[1]), gear: cleanGear(gear?.[0], gear?.[1]), roles: cleanRoleGadgets(roles?.[0], roles?.[1]) };
}

function save(k: Kit): void {
  try {
    localStorage.setItem(GUNS_KEY, JSON.stringify(k.guns));
    localStorage.setItem(GEAR_KEY, JSON.stringify(k.gear));
    localStorage.setItem(ROLES_KEY, JSON.stringify(k.roles));
  } catch { /* private mode */ }
}

/** e.g. "Carbine + Pistol · Flashbang + Breaching charge" */
export function kitLabel(guns: Loadout, gear?: Gear): string {
  const g = `${WEAPONS[guns[0]].name} + ${WEAPONS[guns[1]].name}`;
  return gear ? `${g} · ${GEAR[gear[0]].name} + ${GEAR[gear[1]].name}` : g;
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
  const parts = [kill, `${w.magazineSize} rounds`, rate, w.reloadStyle === 'shells' ? `${w.reloadTime}s per shell` : `${fullReloadTime(w)}s reload`];
  if (w.moveSpeedMultiplier && w.moveSpeedMultiplier < 1) parts.push(`${Math.round((1 - w.moveSpeedMultiplier) * 100)}% slower walk`);
  return parts.join(' · ');
}

function gearStats(g: GearInfo, key: string): string {
  const verb = g.id === 'breach' || g.id === 'doorcam' || g.id === 'barricade' ? 'use it at a door' : 'throw';
  return `${g.count} per round · press ${key} to ${verb}`;
}

interface Choice { id: string; name: string; blurb: string; stats: string }
/** kind says when the row is shown: gadget = modes without sides, attack/defend = modes with sides. */
interface Slot { label: string; choices: Choice[]; kind: 'gun' | 'grenade' | 'gadget' | 'attack' | 'defend' }

const gadgetChoice = (g: GearInfo): Choice => ({ id: g.id, name: g.name, blurb: g.blurb, stats: gearStats(g, 'F') });
const SLOTS: Slot[] = [
  { label: 'Main gun', kind: 'gun', choices: PRIMARIES.map((w) => ({ id: w.id, name: w.name, blurb: w.blurb, stats: gunStats(w) })) },
  { label: 'Pistol', kind: 'gun', choices: SECONDARIES.map((w) => ({ id: w.id, name: w.name, blurb: w.blurb, stats: gunStats(w) })) },
  { label: 'Grenade', kind: 'grenade', choices: GRENADES.map((g) => ({ id: g.id, name: g.name, blurb: g.blurb, stats: gearStats(g, 'G') })) },
  { label: 'Gadget', kind: 'gadget', choices: GADGETS.map(gadgetChoice) },
  { label: 'Gadget when attacking', kind: 'attack', choices: ATTACK_GADGETS.map(gadgetChoice) },
  { label: 'Gadget when defending', kind: 'defend', choices: DEFEND_GADGETS.map(gadgetChoice) },
];

const toArray = (k: Kit): string[] => [...k.guns, ...k.gear, ...k.roles];
const toKit = (a: string[]): Kit => ({ guns: cleanLoadout(a[0], a[1]), gear: cleanGear(a[2], a[3]), roles: cleanRoleGadgets(a[4], a[5]) });

/** Fills `root` with four rows of choices. Calls onChange whenever the player picks something. */
export class LoadoutPicker {
  private picks: string[];
  private readonly rows: HTMLDivElement[] = [];
  private readonly infos: HTMLParagraphElement[] = [];
  private readonly boxes: HTMLElement[] = [];
  private readonly note: HTMLParagraphElement;
  private mode: ModeId = DEFAULT_MODE;

  constructor(root: HTMLElement, private readonly onChange: (k: Kit) => void, initial: Kit) {
    this.picks = toArray(initial);
    root.classList.add('loadout');
    root.replaceChildren();
    this.note = document.createElement('p');
    this.note.className = 'note-line';
    root.append(this.note);
    SLOTS.forEach((slot, i) => {
      const box = document.createElement('section');
      box.className = 'slot';
      const label = document.createElement('div');
      label.className = 'slot-label';
      label.textContent = slot.label;
      const row = document.createElement('div');
      row.className = 'guns';
      for (const c of slot.choices) {
        const b = document.createElement('button');
        b.type = 'button';
        const price = document.createElement('span');
        price.className = 'price';
        price.textContent = `$${PRICES[c.id as keyof typeof PRICES] ?? 0}`;
        b.append(c.name, price);
        b.dataset.id = c.id;
        b.title = c.blurb;
        b.addEventListener('click', () => this.pick(i, c.id));
        row.append(b);
      }
      const info = document.createElement('p');
      info.className = 'gun-info';
      this.rows.push(row);
      this.infos.push(info);
      this.boxes.push(box);
      box.append(label, row, info);
      root.append(box);
    });
    this.render();
  }

  get value(): Kit { return toKit(this.picks); }

  /** Shows the rows and prices that matter in this game mode. */
  setMode(mode: ModeId): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.render();
  }

  set(k: Kit): void {
    this.picks = toArray(k);
    this.render();
  }

  private pick(slot: number, id: string): void {
    if (this.picks[slot] === id) return;
    this.picks[slot] = id;
    save(this.value);
    this.render();
    this.onChange(this.value);
  }

  private render(): void {
    const m = MODES[this.mode];
    const notes: string[] = [];
    if (!m.ownGuns) notes.push(`${m.name} hands out its own guns. Your pick here is used in the other modes.`);
    if (!m.gear) notes.push(`No grenades or gadgets in ${m.name}.`);
    if (m.economy) notes.push(`${m.name}: you pay for this at the start of each round. Anything you can't afford is left out (the service pistol is free). Survivors keep their guns.`);
    if (m.roles) notes.push('Attackers and defenders get different gadgets. Pick one for each side.');
    this.note.textContent = notes.join(' ');
    this.note.hidden = !notes.length;
    SLOTS.forEach((slot, i) => {
      this.boxes[i].hidden = slot.kind === 'gadget' ? m.roles : slot.kind === 'attack' || slot.kind === 'defend' ? !m.roles : false;
    });
    for (const p of this.rows.flatMap((r) => [...r.querySelectorAll<HTMLElement>('.price')])) p.hidden = !m.economy;
    this.rows.forEach((row, slot) => {
      for (const b of row.querySelectorAll('button')) {
        const on = b.dataset.id === this.picks[slot];
        b.classList.toggle('picked', on);
        b.setAttribute('aria-pressed', String(on));
      }
      const c = SLOTS[slot].choices.find((x) => x.id === this.picks[slot])!;
      this.infos[slot].replaceChildren(c.blurb, document.createElement('br'), c.stats);
    });
  }
}

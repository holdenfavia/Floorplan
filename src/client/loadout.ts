import { PLAYER } from '../sim/tuning';
import { cleanLoadout, fullReloadTime, PRIMARIES, SECONDARIES, WEAPONS, type Loadout, type Weapon } from '../sim/weapons';
import { cleanGear, GADGETS, GEAR, GRENADES, type Gear, type GearInfo } from '../sim/gear';

/** The loadout screen: main gun, pistol, grenade and gadget. It opens from the main menu,
 *  the lobby and the Esc menu. Your pick is remembered in this browser (localStorage). */

const GUNS_KEY = 'floorplan-loadout';
const GEAR_KEY = 'floorplan-gear';

/** Everything you carry. */
export interface Kit { guns: Loadout; gear: Gear }

export function savedKit(): Kit {
  const read = (key: string) => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };
  const guns = read(GUNS_KEY), gear = read(GEAR_KEY);
  return { guns: cleanLoadout(guns?.[0], guns?.[1]), gear: cleanGear(gear?.[0], gear?.[1]) };
}

function save(k: Kit): void {
  try {
    localStorage.setItem(GUNS_KEY, JSON.stringify(k.guns));
    localStorage.setItem(GEAR_KEY, JSON.stringify(k.gear));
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
  return `${g.count} per round · press ${key} to ${g.id === 'breach' ? 'plant' : 'throw'}`;
}

interface Choice { id: string; name: string; blurb: string; stats: string }
interface Slot { label: string; choices: Choice[] }

const SLOTS: Slot[] = [
  { label: 'Main gun', choices: PRIMARIES.map((w) => ({ id: w.id, name: w.name, blurb: w.blurb, stats: gunStats(w) })) },
  { label: 'Pistol', choices: SECONDARIES.map((w) => ({ id: w.id, name: w.name, blurb: w.blurb, stats: gunStats(w) })) },
  { label: 'Grenade', choices: GRENADES.map((g) => ({ id: g.id, name: g.name, blurb: g.blurb, stats: gearStats(g, 'G') })) },
  { label: 'Gadget', choices: GADGETS.map((g) => ({ id: g.id, name: g.name, blurb: g.blurb, stats: gearStats(g, 'F') })) },
];

const toArray = (k: Kit): string[] => [...k.guns, ...k.gear];
const toKit = (a: string[]): Kit => ({ guns: cleanLoadout(a[0], a[1]), gear: cleanGear(a[2], a[3]) });

/** Fills `root` with four rows of choices. Calls onChange whenever the player picks something. */
export class LoadoutPicker {
  private picks: string[];
  private readonly rows: HTMLDivElement[] = [];
  private readonly infos: HTMLParagraphElement[] = [];

  constructor(root: HTMLElement, private readonly onChange: (k: Kit) => void, initial: Kit) {
    this.picks = toArray(initial);
    root.classList.add('loadout');
    root.replaceChildren();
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
        b.textContent = c.name;
        b.dataset.id = c.id;
        b.title = c.blurb;
        b.addEventListener('click', () => this.pick(i, c.id));
        row.append(b);
      }
      const info = document.createElement('p');
      info.className = 'gun-info';
      this.rows.push(row);
      this.infos.push(info);
      box.append(label, row, info);
      root.append(box);
    });
    this.render();
  }

  get value(): Kit { return toKit(this.picks); }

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

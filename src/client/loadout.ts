import { PLAYER } from '../sim/tuning';
import { cleanLoadout, fullReloadTime, PRIMARIES, SECONDARIES, WEAPONS, type Loadout, type Weapon } from '../sim/weapons';

/** The gun picker shown in the lobby and in the Esc menu: one main gun and one pistol.
 *  Your pick is remembered in this browser. */

const STORAGE_KEY = 'floorplan-loadout';

export function savedLoadout(): Loadout {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return cleanLoadout(raw?.[0], raw?.[1]);
  } catch { return cleanLoadout(null, null); }
}

function save(l: Loadout): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(l)); } catch { /* private mode */ }
}

export function loadoutLabel(l: Loadout): string {
  return `${WEAPONS[l[0]].name} + ${WEAPONS[l[1]].name}`;
}

/** Short stats line, e.g. "3 hits to kill · 20 rounds · 500 per min · 2.4s reload". */
function stats(w: Weapon): string {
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

/** Fills `root` with the picker. Calls onChange whenever the player picks a different gun. */
export class LoadoutPicker {
  private loadout: Loadout;
  private readonly rows: HTMLDivElement[] = [];
  private readonly infos: HTMLParagraphElement[] = [];

  constructor(root: HTMLElement, private readonly onChange: (l: Loadout) => void, initial: Loadout) {
    this.loadout = [...initial];
    root.classList.add('loadout');
    root.replaceChildren();
    [PRIMARIES, SECONDARIES].forEach((guns, slot) => {
      const label = document.createElement('div');
      label.className = 'slot-label';
      label.textContent = slot === 0 ? 'Main gun' : 'Pistol';
      const row = document.createElement('div');
      row.className = 'guns';
      for (const w of guns) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = w.name;
        b.dataset.id = w.id;
        b.title = w.blurb;
        b.addEventListener('click', () => this.pick(slot, w));
        row.append(b);
      }
      const info = document.createElement('p');
      info.className = 'gun-info';
      this.rows.push(row);
      this.infos.push(info);
      root.append(label, row, info);
    });
    this.render();
  }

  get value(): Loadout { return [...this.loadout]; }

  set(l: Loadout): void {
    this.loadout = [...l];
    this.render();
  }

  private pick(slot: number, w: Weapon): void {
    if (this.loadout[slot] === w.id) return;
    this.loadout[slot] = w.id;
    save(this.loadout);
    this.render();
    this.onChange(this.value);
  }

  private render(): void {
    this.rows.forEach((row, slot) => {
      for (const b of row.querySelectorAll('button')) {
        const on = b.dataset.id === this.loadout[slot];
        b.classList.toggle('picked', on);
        b.setAttribute('aria-pressed', String(on));
      }
      const w = WEAPONS[this.loadout[slot]];
      this.infos[slot].replaceChildren(w.blurb, document.createElement('br'), stats(w));
    });
  }
}

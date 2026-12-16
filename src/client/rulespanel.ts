import {
  BOT_COUNTS, BOT_LEVEL_LIST, cleanRules, DEFAULT_RULES, FRIENDLY_FIRE, GUN_PRESETS, isDefaultRules, presetBanned, presetOf,
  ROUND_TIMES, roundTimeLabel, rulesSummary, WIN_SCORES, winScoreLabel, type CustomRules,
} from '../sim/customrules';
import { MODES } from '../sim/modes';
import type { LobbyInfo } from '../sim/protocol';
import { PRIMARIES, SECONDARIES, type WeaponId } from '../sim/weapons';

/**
 * The lobby's "Custom rules" panel: round time, rounds to win, friendly fire, grenades and gadgets,
 * which guns are allowed, and bots. Only the host can change them; everyone else sees what's set.
 * Every click sends the whole rule set to the server, which checks it and sends the lobby back.
 */
export class RulesPanel {
  private rules: CustomRules = DEFAULT_RULES;
  private readonly rows = new Map<string, HTMLDivElement>();
  private readonly blurb: HTMLParagraphElement;
  private readonly summary: HTMLSpanElement;
  private readonly reset: HTMLButtonElement;
  private readonly gunGrid: HTMLDivElement;
  private readonly gunToggle: HTMLButtonElement;
  private gunsOpen = false;

  constructor(private readonly root: HTMLElement, private readonly send: (rules: CustomRules) => void) {
    root.classList.add('rules');
    const head = el('div', 'rules-head');
    const label = el('p', 'slot-label', 'Custom rules');
    this.summary = el('span', 'rules-summary');
    this.reset = button('link', 'Reset to the mode\'s rules');
    this.reset.addEventListener('click', () => this.change(DEFAULT_RULES));
    head.append(label, this.summary, this.reset);
    root.append(head);

    this.row('roundTime', 'Round time', ROUND_TIMES.map((s) => [String(s), roundTimeLabel(s)]), (v) => ({ roundTime: Number(v) }));
    this.row('winScore', 'Rounds to win', WIN_SCORES.map((n) => [String(n), winScoreLabel(n)]), (v) => ({ winScore: Number(v) }));
    this.row('friendlyFire', 'Friendly fire', FRIENDLY_FIRE.map((f) => [f.id, f.name]), (v) => ({ friendlyFire: v as CustomRules['friendlyFire'] }));
    this.row('gear', 'Grenades & gadgets', [['1', 'On'], ['0', 'Off']], (v) => ({ gear: v === '1' }));
    this.row('guns', 'Guns', [...GUN_PRESETS.map((p) => [p.id, p.name] as [string, string]), ['', 'Hand-picked']], (v) => (v ? { banned: presetBanned(v) } : {}));
    // Hand-picked: one toggle per gun.
    this.gunToggle = button('link rules-more', 'Pick guns one by one ▾');
    this.gunToggle.addEventListener('click', () => { this.gunsOpen = !this.gunsOpen; this.show(); });
    this.rows.get('guns')!.querySelector('.rules-chips')!.append(this.gunToggle);
    this.gunGrid = el('div', 'rules-guns');
    for (const [title, list] of [['Main guns', PRIMARIES], ['Pistols', SECONDARIES]] as const) {
      const group = el('div', 'rules-gun-group');
      group.append(el('span', 'rules-gun-title', title));
      for (const w of list) {
        const b = button('rules-gun', w.name);
        b.dataset.gun = w.id;
        b.addEventListener('click', () => {
          const banned = this.rules.banned.includes(w.id) ? this.rules.banned.filter((g) => g !== w.id) : [...this.rules.banned, w.id];
          this.change({ banned: banned as WeaponId[] });
        });
        group.append(b);
      }
      this.gunGrid.append(group);
    }
    root.append(this.gunGrid);
    this.row('bots', 'Bots', BOT_COUNTS.map((n) => [String(n), n ? String(n) : 'None']), (v) => ({ bots: Number(v) }));
    const level = el('div', 'segmented rules-level');
    level.setAttribute('aria-label', 'How good the bots are');
    for (const d of BOT_LEVEL_LIST) {
      const b = button('', d[0].toUpperCase() + d.slice(1));
      b.dataset.v = d;
      b.addEventListener('click', () => this.change({ botLevel: d }));
      level.append(b);
    }
    this.rows.get('bots')!.querySelector('.rules-chips')!.append(level);
    this.blurb = el('p', 'lr-blurb rules-blurb');
    root.append(this.blurb);
  }

  private host = false;
  private lobby: LobbyInfo | null = null;

  /** One labelled row of choice buttons. */
  private row(key: string, label: string, choices: [string, string][], pick: (v: string) => Partial<CustomRules>): void {
    const row = el('div', 'rules-row');
    row.dataset.key = key;
    const chips = el('div', 'rules-chips');
    for (const [v, text] of choices) {
      const b = button('', text);
      b.dataset.v = v;
      b.addEventListener('click', () => this.change(pick(v)));
      chips.append(b);
    }
    row.append(el('span', 'rules-label', label), chips);
    this.root.append(row);
    this.rows.set(key, row);
  }

  private change(part: Partial<CustomRules>): void {
    if (!this.host) return;
    this.send(cleanRules({ ...this.rules, ...part }));
  }

  update(lobby: LobbyInfo): void {
    this.lobby = lobby;
    this.rules = lobby.rules ?? DEFAULT_RULES;
    this.host = lobby.host === lobby.you;
    this.show();
  }

  private show(): void {
    const lobby = this.lobby;
    if (!lobby) return;
    const r = this.rules, mode = MODES[lobby.mode];
    this.root.hidden = lobby.mode === 'missions';
    const value: Record<string, string> = {
      roundTime: String(r.roundTime), winScore: String(r.winScore), friendlyFire: r.friendlyFire,
      gear: r.gear ? '1' : '0', guns: presetOf(r.banned), bots: String(r.bots),
    };
    // Rows that don't mean anything in this mode are greyed out, with a reason in the line below.
    const off: Record<string, string> = {};
    if (!mode.rounds) off.roundTime = off.winScore = `${mode.name} has no rounds.`;
    if (!mode.gear) off.gear = `${mode.name} has no grenades or gadgets.`;
    if (!mode.ownGuns) off.guns = `${mode.name} hands out its own guns.`;
    if (mode.coop) off.bots = `${mode.name} brings its own bots.`;
    if (mode.squad) off.bots = `Battle royale fills every empty spot with bots. You can still pick how good they are.`;
    for (const [key, row] of this.rows) {
      const why = off[key];
      row.classList.toggle('off', !!why);
      for (const b of row.querySelectorAll<HTMLButtonElement>('.rules-chips > button:not(.rules-more)')) {
        const on = b.dataset.v === value[key];
        b.classList.toggle('picked', on);
        b.setAttribute('aria-pressed', String(on));
        b.disabled = !this.host || !!why;
      }
      // "Mode (3:00)": the mode's own setting, spelled out.
      if (key === 'roundTime') row.querySelector<HTMLButtonElement>('[data-v="-1"]')!.textContent = roundTimeLabel(-1, mode);
      if (key === 'winScore') row.querySelector<HTMLButtonElement>('[data-v="-1"]')!.textContent = winScoreLabel(-1, mode);
    }
    const handPicked = value.guns === '';
    this.rows.get('guns')!.querySelector<HTMLButtonElement>('[data-v=""]')!.hidden = !handPicked;
    const level = this.rows.get('bots')!.querySelector('.rules-level') as HTMLElement;
    level.hidden = !r.bots;
    for (const b of level.querySelectorAll('button')) { b.classList.toggle('picked', b.dataset.v === r.botLevel); b.disabled = !this.host || !!off.bots; }
    // The gun grid: open when the host asks, or for everyone else when the list is hand-picked.
    const gridOpen = this.host ? this.gunsOpen : handPicked && !off.guns;
    this.gunToggle.hidden = !this.host || !!off.guns;
    this.gunToggle.textContent = this.gunsOpen ? 'Hide gun list ▴' : 'Pick guns one by one ▾';
    this.gunGrid.hidden = !gridOpen || !!off.guns;
    for (const b of this.gunGrid.querySelectorAll<HTMLButtonElement>('.rules-gun')) {
      const banned = r.banned.includes(b.dataset.gun as WeaponId);
      b.classList.toggle('banned', banned);
      b.setAttribute('aria-pressed', String(!banned));
      b.title = banned ? 'Not allowed. Click to allow.' : 'Allowed. Click to ban.';
      b.disabled = !this.host;
    }
    const changed = lobby.mode === 'missions' ? [] : rulesSummary(r, mode);
    this.summary.textContent = changed.length ? changed.join(' · ') : 'Plain ' + mode.name;
    this.reset.hidden = !this.host || isDefaultRules(r);
    const notes = [...new Set(Object.values(off))];
    const ff = FRIENDLY_FIRE.find((f) => f.id === r.friendlyFire)!;
    if (r.friendlyFire !== 'on') notes.unshift(ff.blurb);
    if (r.banned.length && mode.ownGuns) notes.push('Anyone carrying a banned gun gets an allowed one instead.');
    if (r.bots && !mode.coop) notes.push('Bots join the smaller team and hunt the other side. They don\'t plant, defuse or carry the hostage.');
    if (!this.host) notes.push('(the host sets the rules)');
    this.blurb.textContent = notes.join('  ');
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(cls: string, text: string): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  return b;
}

import { ENVS, SIZES } from '../sim/environments';
import { addStars, dailyMissions, dayKey, GOALS, msUntilNextDay, TASKS, TIERS, TWISTS, type MissionPlan, type StarBook } from '../sim/missionplan';
import { showThumb } from './mapthumbs';

/** The home screen's Missions tab (today's three missions as cards) and the stars you've earned on them. */

const STARS_KEY = 'floorplan-mission-stars';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function readBook(): StarBook {
  try { return JSON.parse(localStorage.getItem(STARS_KEY) ?? '{}') ?? {}; } catch { return {}; }
}

/** Best stars on a mission in this browser (0 = not done yet). */
export function starsFor(id: string): number {
  return readBook()[id] ?? 0;
}

/** Saves a result. Keeps today's and yesterday's (in case the day turned over mid-mission). */
export function saveStars(id: string, stars: number): void {
  const today = dayKey(), yesterday = dayKey(Date.now() - 86400_000);
  try { localStorage.setItem(STARS_KEY, JSON.stringify(addStars(readBook(), id, stars, [today, yesterday]))); } catch { /* private mode */ }
}

function starText(n: number): string {
  return '★'.repeat(n) + '☆'.repeat(3 - n);
}

function hoursLeft(): string {
  const m = Math.ceil(msUntilNextDay() / 60000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

/** One mission as a card: picture of the real map, objectives, twists, side goals, your stars. */
export function missionCard(plan: MissionPlan, button?: { text: string; onClick: () => void }): HTMLElement {
  const card = el('article', 'mission-card');
  card.dataset.tier = String(plan.tier);
  const pic = el('div', 'mission-pic');
  const canvas = el('canvas');
  pic.append(canvas, el('span', 'mission-tier', TIERS[plan.tier]));
  if (plan.twists.includes('night')) pic.classList.add('night');
  const head = el('div', 'mission-head');
  const stars = starsFor(plan.id);
  head.append(el('h3', '', plan.name), el('span', 'mission-stars' + (stars ? ' got' : ''), starText(stars)));
  const where = el('p', 'mission-where', `${ENVS[plan.env].name} · ${SIZES[plan.size].name} · ${plan.twists.includes('night') ? 'Night' : 'Day'}`);
  const tasks = el('ol', 'mission-tasks');
  for (const t of plan.tasks) {
    const li = el('li');
    li.append(el('b', '', TASKS[t].name), el('small', '', TASKS[t].brief));
    tasks.append(li);
  }
  const outro = el('li', 'exfil');
  outro.append(el('b', '', 'Get out'), el('small', '', 'Everyone still standing back to the exfil.'));
  tasks.append(outro);
  card.append(pic, head, where, tasks);
  if (plan.twists.length) {
    const tw = el('div', 'mission-twists');
    for (const t of plan.twists) { const chip = el('span', 'twist', TWISTS[t].name); chip.title = TWISTS[t].brief; tw.append(chip); }
    card.append(tw);
  }
  const goals = el('ul', 'mission-goals');
  goals.append(el('li', '', '★ Complete the mission'));
  for (const g of plan.goals) goals.append(el('li', '', `★ ${GOALS[g]}${g === 'fast' ? ` (under ${Math.round(plan.par / 60 * 10) / 10} min)` : ''}`));
  card.append(goals);
  if (button) {
    const b = el('button', '', button.text);
    b.type = 'button';
    b.addEventListener('click', button.onClick);
    card.append(b);
  }
  // Draw the map once the card is on screen (it needs its size).
  requestAnimationFrame(() => showThumb(canvas, { env: plan.env, size: plan.size, seed: plan.seed }));
  return card;
}

/** Fills the Missions tab. `play(index)` makes a lobby for that mission. Redraws itself when the day changes. */
export function buildMissionBoard(root: HTMLElement, play: (index: number) => void): () => void {
  let shownDay = '';
  function render(): void {
    shownDay = dayKey();
    const plans = dailyMissions(shownDay);
    const total = plans.reduce((n, p) => n + starsFor(p.id), 0);
    const top = el('div', 'mission-top');
    top.append(
      el('p', 'note', `Three new co-op missions every day, the same for everyone. Bring friends or go alone. New missions in ${hoursLeft()}.`),
      el('span', 'mission-total', `${total} / 9 ★ today`),
    );
    const grid = el('div', 'mission-grid');
    plans.forEach((p, i) => grid.append(missionCard(p, { text: starsFor(p.id) ? 'Play again' : 'Play', onClick: () => play(i) })));
    root.replaceChildren(top, grid);
  }
  render();
  // Check now and then for a new day (and keep the countdown fresh).
  setInterval(() => { if (!root.closest('[hidden]')) { if (dayKey() !== shownDay) render(); else root.querySelector('.mission-top .note')!.textContent = `Three new co-op missions every day, the same for everyone. Bring friends or go alone. New missions in ${hoursLeft()}.`; } }, 30_000);
  return render;
}

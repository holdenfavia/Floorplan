import type { Game } from '../sim/game';
import { GUN_GAME_ORDER, MODES } from '../sim/modes';
import type { RosterEntry } from '../sim/protocol';
import { TEAM_NAMES } from '../sim/tuning';

/** The full scoreboard you see while holding Tab: every player's kills, deaths and round wins,
 *  grouped by team (or one list in free-for-all), with the team score on top. */

type Ctx = CanvasRenderingContext2D;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const TEAM_COLORS = ['#4d8cff', '#ff8c33'];

interface Column { title: string; value: (r: RosterEntry) => string }

/** Which numbers this mode cares about, after the name. */
export function scoreColumns(game: Game): Column[] {
  const m = MODES[game.mode];
  const cols: Column[] = [
    { title: 'KILLS', value: (r) => String(r.kills) },
    { title: 'DEATHS', value: (r) => String(r.deaths) },
  ];
  if (m.rounds) cols.push({ title: 'ROUNDS', value: (r) => String(r.wins) });
  if (game.mode === 'gungame') cols.push({ title: 'GUN', value: (r) => `${r.level + 1}/${GUN_GAME_ORDER.length}` });
  if (game.mode === 'chamber') cols.push({ title: 'LIVES', value: (r) => String(Math.max(0, r.lives)) });
  if (m.economy) cols.push({ title: 'MONEY', value: (r) => (r.money >= 0 ? `$${r.money}` : '') });
  return cols;
}

/** Best first: Gun Game by level, everything else by kills, then fewest deaths. */
export function rankRoster(game: Game, roster: RosterEntry[]): RosterEntry[] {
  return [...roster].sort((a, b) =>
    (game.mode === 'gungame' ? b.level - a.level : 0) || b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name));
}

export function drawScoreboard(ctx: Ctx, game: Game, roster: RosterEntry[], you: number, vw: number, vh: number): void {
  const m = MODES[game.mode];
  const cols = scoreColumns(game);
  const groups: { label: string; color: string; rows: RosterEntry[]; score?: number }[] = [];
  if (m.ffa) {
    groups.push({ label: 'Everyone', color: 'rgba(255,255,255,0.75)', rows: rankRoster(game, roster) });
  } else {
    const myTeam = roster.find((r) => r.id === you)?.team ?? 0;
    for (const team of m.coop ? [myTeam] : [0, 1]) {
      groups.push({
        label: m.coop ? 'Your squad' : `${TEAM_NAMES[team]} team`, color: TEAM_COLORS[team] ?? '#fff',
        rows: rankRoster(game, roster.filter((r) => r.team === team)), score: m.rounds ? game.scores[team] : undefined,
      });
    }
  }

  const ROW = 28, HEAD = 26, COL = 74, PAD = 18;
  const rowsTotal = groups.reduce((n, g) => n + Math.max(1, g.rows.length), 0);
  const W = Math.min(260 + cols.length * COL, vw - 24);
  const H = 64 + groups.length * (HEAD + 8) + rowsTotal * ROW + 30;
  const x = Math.round(vw / 2 - W / 2), y = Math.round(Math.max(12, vh / 2 - H / 2));
  const colX = (i: number) => x + W - PAD - (cols.length - 1 - i) * COL - COL / 2;

  ctx.save();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(10, 12, 16, 0.93)';
  ctx.beginPath(); ctx.roundRect(x, y, W, H, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Title: mode and round on the left, team score on the right.
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = `700 18px ${FONT}`;
  ctx.fillStyle = '#fff';
  ctx.fillText('SCOREBOARD', x + PAD, y + 24);
  ctx.font = `600 12px ${FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillText(`${m.name.toUpperCase()}${m.rounds && game.round > 0 ? `  ·  ROUND ${game.round}` : ''}`, x + PAD, y + 44);
  if (m.rounds && !m.ffa && !m.coop) {
    ctx.textAlign = 'right';
    ctx.font = `700 22px ${FONT}`;
    const right = x + W - PAD;
    ctx.fillStyle = TEAM_COLORS[1];
    ctx.fillText(String(game.scores[1]), right, y + 32);
    const w1 = ctx.measureText(String(game.scores[1])).width;
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillText(':', right - w1 - 8, y + 31);
    ctx.fillStyle = TEAM_COLORS[0];
    ctx.fillText(String(game.scores[0]), right - w1 - 20, y + 32);
  }

  let cy = y + 64;
  for (const g of groups) {
    // Team header with the column titles.
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(x + 8, cy, W - 16, HEAD);
    ctx.fillStyle = g.color;
    ctx.fillRect(x + 8, cy, 4, HEAD);
    ctx.textAlign = 'left';
    ctx.font = `700 13px ${FONT}`;
    ctx.fillText(g.label.toUpperCase() + (g.score !== undefined ? `  ${g.score}` : ''), x + PAD + 2, cy + HEAD / 2);
    ctx.textAlign = 'center';
    ctx.font = `600 11px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    cols.forEach((c, i) => ctx.fillText(c.title, colX(i), cy + HEAD / 2));
    cy += HEAD + 4;

    if (!g.rows.length) {
      ctx.textAlign = 'left';
      ctx.font = `14px ${FONT}`;
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillText('Nobody yet', x + PAD + 2, cy + ROW / 2);
      cy += ROW;
    }
    for (const r of g.rows) {
      const me = r.id === you;
      if (me) {
        ctx.fillStyle = 'rgba(255,255,255,0.1)';
        ctx.fillRect(x + 8, cy + 1, W - 16, ROW - 2);
      }
      const dim = r.alive ? 1 : 0.45;
      ctx.textAlign = 'left';
      ctx.font = `${me ? 700 : 500} 15px ${FONT}`;
      const mate = !!m.squad && m.squad > 1 && r.team === roster.find((e) => e.id === you)?.team; // battle royale duos: your squad in Blue too
      ctx.fillStyle = m.ffa ? (me || mate ? TEAM_COLORS[0] : `rgba(255,255,255,${dim})`) : `rgba(255,255,255,${dim})`;
      ctx.globalAlpha = me || r.alive ? 1 : 0.6;
      const nameMax = colX(0) - COL / 2 - (x + PAD + 2) - 8;
      let name = r.name + (me ? '  (you)' : '');
      while (name.length > 1 && ctx.measureText(name).width > nameMax) name = name.slice(0, -2) + '…';
      ctx.fillText(name, x + PAD + 2, cy + ROW / 2);
      if (!r.alive) {
        const w = ctx.measureText(name).width;
        ctx.font = `600 10px ${FONT}`;
        ctx.fillStyle = 'rgba(255,120,110,0.9)';
        if (x + PAD + 2 + w + 50 < colX(0) - COL / 2) ctx.fillText('DOWN', x + PAD + 10 + w, cy + ROW / 2 + 1);
      }
      ctx.globalAlpha = 1;
      ctx.textAlign = 'center';
      ctx.font = `600 15px ${FONT}`;
      ctx.fillStyle = '#fff';
      cols.forEach((c, i) => ctx.fillText(c.value(r), colX(i), cy + ROW / 2));
      cy += ROW;
    }
    cy += 4;
  }

  ctx.textAlign = 'center';
  ctx.font = `12px ${FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.fillText(m.rounds ? 'Rounds = rounds your team won while you played' : 'Let go to close', vw / 2, y + H - 16);
  ctx.restore();
}

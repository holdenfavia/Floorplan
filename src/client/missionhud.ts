import type { Game, Player } from '../sim/game';
import { TWISTS, type MissionTaskView } from '../sim/missionplan';
import { key } from './keybinds';

/** Drawing for Missions: where each job is (on the floor), the job list on the left, and the result. */

type Ctx = CanvasRenderingContext2D;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const PANEL = 'rgba(12, 14, 18, 0.55)';

const TASK_COLOR: Record<MissionTaskView['kind'], string> = {
  hostage: '255, 230, 120', intel: '111, 182, 255', target: '255, 90, 70', cache: '255, 160, 70', bomb: '255, 90, 70', clear: '255, 255, 255',
};
const TASK_TAG: Record<MissionTaskView['kind'], string> = {
  hostage: 'HOSTAGE', intel: 'INTEL', target: 'TARGET', cache: 'CACHE', bomb: 'BOMB', clear: '',
};

function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** On the floor: each job's room outlined and named, the laptop, the crates, a smoking crater once the cache is gone. */
export function drawMissionFloor(ctx: Ctx, game: Game): void {
  const m = game.objective.mission;
  if (!m) return;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const t of m.tasks) {
    const rgb = TASK_COLOR[t.kind];
    if (t.room && !t.done && t.kind !== 'hostage') {
      const r = t.room;
      ctx.fillStyle = `rgba(${rgb}, 0.06)`;
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = `rgba(${rgb}, 0.5)`;
      ctx.setLineDash([10, 8]);
      ctx.lineWidth = 3;
      ctx.strokeRect(r.x + 4, r.y + 4, r.w - 8, r.h - 8);
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(${rgb}, 0.32)`;
      ctx.font = `800 ${Math.max(18, Math.min(44, r.h * 0.22))}px ${FONT}`;
      ctx.fillText(TASK_TAG[t.kind], r.x + r.w / 2, r.y + Math.min(40, r.h * 0.2));
    }
    if (t.kind === 'intel' && !t.done) drawLaptop(ctx, t.x, t.y, game.time);
    if (t.kind === 'cache') {
      if (t.done) drawCrater(ctx, t.x, t.y);
      else drawCache(ctx, t.x, t.y, t.blowAt === undefined ? -1 : t.blowAt - game.time, game.time);
    }
  }
  ctx.restore();
}

function drawLaptop(ctx: Ctx, x: number, y: number, time: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(-11, -6, 26, 20);
  ctx.fillStyle = '#2d3036';
  ctx.fillRect(-13, -9, 26, 18); // base
  ctx.fillStyle = '#4a4f58';
  ctx.fillRect(-13, -13, 26, 5); // lid, open
  ctx.fillStyle = Math.floor(time * 2) % 2 ? '#7fc4ff' : '#4f9ee6';
  ctx.fillRect(-11, -12, 22, 3); // screen glow
  ctx.fillStyle = '#1c1e22';
  for (let i = 0; i < 3; i++) ctx.fillRect(-10, -5 + i * 4, 20, 2); // keys
  ctx.restore();
  ctx.strokeStyle = 'rgba(111, 182, 255, 0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, 22, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = 'rgba(170, 215, 255, 0.95)';
  ctx.font = `600 12px ${FONT}`;
  ctx.fillText('LAPTOP', x, y - 30);
}

function drawCache(ctx: Ctx, x: number, y: number, fuse: number, time: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(-15, -9, 34, 26);
  for (const [cx, cy, w, h] of [[-16, -10, 20, 14], [2, -10, 14, 20], [-16, 4, 18, 10]]) {
    ctx.fillStyle = '#5b6b3d';
    ctx.fillRect(cx, cy, w, h);
    ctx.strokeStyle = '#3c4727';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cx + 1, cy + 1, w - 2, h - 2);
  }
  ctx.fillStyle = '#d8d0a0';
  ctx.fillRect(-12, -5, 10, 3); // stencil
  if (fuse >= 0) {
    ctx.fillStyle = Math.floor(time * (fuse < 2 ? 8 : 3)) % 2 ? '#ff3b30' : '#5a1a16';
    ctx.beginPath(); ctx.arc(9, 0, 3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  ctx.strokeStyle = `rgba(255, 160, 70, ${fuse >= 0 ? 0.9 : 0.8})`;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, 26, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = 'rgba(255, 200, 140, 0.95)';
  ctx.font = `600 12px ${FONT}`;
  ctx.fillText(fuse >= 0 ? `GET CLEAR ${Math.ceil(fuse)}` : 'WEAPONS CACHE', x, y - 34);
}

function drawCrater(ctx: Ctx, x: number, y: number): void {
  const g = ctx.createRadialGradient(x, y, 4, x, y, 46);
  g.addColorStop(0, 'rgba(20, 18, 16, 0.75)');
  g.addColorStop(1, 'rgba(20, 18, 16, 0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, 46, 0, Math.PI * 2); ctx.fill();
}

/** The line under the mode name at the top: what to do next. */
export function missionGoal(game: Game, me: Player): string {
  const m = game.objective.mission;
  if (!m) return 'Missions';
  if (m.phase === 'done') return 'Mission complete';
  if (m.phase === 'failed') return `Mission failed: ${m.why}`;
  if (m.phase === 'exfil') return 'Get back to the exfil';
  const E = key('interact');
  if (game.objective.hostage?.escort === me.id) return `Walk the hostage to the exfil (${E} lets go)`;
  const t = m.tasks.find((x) => !x.done);
  if (!t) return 'Get back to the exfil';
  switch (t.kind) {
    case 'hostage': return `Find the hostage, press ${E} to lead them out`;
    case 'intel': return `Find the laptop, hold ${E} to download the intel`;
    case 'target': return 'Take out the target in the marked room';
    case 'cache': return t.blowAt !== undefined ? 'Charge set! Get clear' : `Hold ${E} on the weapons cache to set a charge`;
    case 'bomb': return `Find the bomb, hold ${E} to defuse it`;
    case 'clear': return t.label;
  }
}

/** On the left: the mission's name, its jobs ticked off, twists, alarm, and side goals (stars). */
export function drawMissionPanel(ctx: Ctx, game: Game, vw: number, vh: number): void {
  const m = game.objective.mission;
  if (!m) return;
  ctx.save();
  ctx.shadowBlur = 0;
  const lines: { text: string; color: string; bold?: boolean; size?: number }[] = [];
  lines.push({ text: m.name.toUpperCase(), color: 'rgba(255,255,255,0.65)', bold: true, size: 12 });
  for (const t of m.tasks) lines.push({ text: `${t.done ? '✓' : '○'}  ${t.label}`, color: t.done ? 'rgba(140, 230, 160, 0.9)' : 'rgba(255,255,255,0.95)' });
  lines.push({ text: `${m.phase === 'exfil' || m.phase === 'done' ? '✓' : '○'}  Get out at the exfil`, color: m.phase === 'done' ? 'rgba(140, 230, 160, 0.9)' : m.phase === 'exfil' ? '#ffcf66' : 'rgba(255,255,255,0.6)' });
  if (m.twists.length) lines.push({ text: m.twists.map((t) => TWISTS[t].name).join('  ·  '), color: 'rgba(255, 190, 120, 0.85)', size: 12 });
  if (m.alarm === 'raised') {
    lines.push({ text: m.backupAt >= 0 ? `ALARM  ·  backup in ${clock(m.backupAt - game.time)}` : 'ALARM  ·  backup is here', color: Math.floor(game.time * 3) % 2 ? '#ff5a4f' : '#ffb0a8', bold: true, size: 12 });
  }
  const now = m.endedAt >= 0 ? m.endedAt : game.time;
  for (const g of m.goals) {
    const extra = g.kind === 'fast' ? `  (${clock(m.par)}${m.endedAt < 0 ? `, ${clock(m.par - (now - m.startedAt))} left` : ''})` : '';
    lines.push({ text: `${g.ok ? '★' : '☆'}  ${g.label}${extra}`, color: g.ok ? 'rgba(255, 215, 110, 0.95)' : 'rgba(255,255,255,0.4)', size: 12 });
  }
  const w = Math.min(290, vw * 0.36), lh = 19;
  const x = 14, y = Math.min(110, vh * 0.2), h = lines.length * lh + 16;
  ctx.fillStyle = PANEL;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.fill();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => {
    ctx.font = `${l.bold ? 700 : 500} ${l.size ?? 13}px ${FONT}`;
    ctx.fillStyle = l.color;
    ctx.fillText(l.text, x + 12, y + 8 + lh / 2 + i * lh, w - 24);
  });

  // The result, big in the middle.
  if (m.endedAt >= 0) {
    const won = m.phase === 'done';
    const cw = Math.min(420, vw - 40), ch = 150, cx = vw / 2 - cw / 2, cy = vh * 0.3;
    ctx.fillStyle = 'rgba(12, 14, 18, 0.78)';
    ctx.beginPath(); ctx.roundRect(cx, cy, cw, ch, 10); ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = won ? '#8fe6a8' : '#ff8a80';
    ctx.font = `800 24px ${FONT}`;
    ctx.fillText(won ? 'MISSION COMPLETE' : 'MISSION FAILED', vw / 2, cy + 32);
    ctx.font = `400 40px ${FONT}`;
    ctx.fillStyle = '#ffd76e';
    ctx.fillText('★'.repeat(m.stars) + '☆'.repeat(3 - m.stars), vw / 2, cy + 78);
    ctx.font = `500 13px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText(won ? `Done in ${clock(m.endedAt - m.startedAt)}` : m.why, vw / 2, cy + 112);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillText('Back to the lobby in a moment...', vw / 2, cy + 132);
  }
  ctx.restore();
}

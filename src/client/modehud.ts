import { key } from './keybinds';
import type { Game, Player } from '../sim/game';
import { BOMB, GUN_GAME_ORDER, isRoyale, MODES } from '../sim/modes';
import { drawZoneWorld, myPlace, zoneClock, zoneGoal } from './royalehud';
import { TIERS } from '../sim/missionplan';
import { drawMissionFloor, drawMissionPanel, missionGoal } from './missionhud';
import type { KillEvent } from '../sim/protocol';
import { WEAPONS } from '../sim/weapons';
import { GEAR, SALINE, type GearId } from '../sim/gear';
import { PLAYER } from '../sim/tuning';

/** Drawing for game modes: bomb sites, the bomb, the hostage, the way out, the objective panel at
 *  the top of the screen, and the kill feed. */

type Ctx = CanvasRenderingContext2D;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const TEAM_COLORS = ['#4d8cff', '#ff8c33'];
const PANEL = 'rgba(12, 14, 18, 0.5)';

/** On the floor, under the fog: bomb sites, the hostage's room and the hostage, the way out. */
export function drawObjectiveFloor(ctx: Ctx, game: Game): void {
  const o = game.objective;
  for (const s of o.sites) {
    ctx.fillStyle = 'rgba(255, 70, 50, 0.08)';
    ctx.fillRect(s.x, s.y, s.w, s.h);
    ctx.strokeStyle = 'rgba(255, 90, 70, 0.55)';
    ctx.setLineDash([10, 8]);
    ctx.lineWidth = 3;
    ctx.strokeRect(s.x + 4, s.y + 4, s.w - 8, s.h - 8);
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255, 90, 70, 0.35)';
    ctx.font = `800 ${Math.min(90, s.h * 0.5)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(s.name, s.x + s.w / 2, s.y + s.h / 2);
  }
  const h = o.hostage;
  if (h) {
    if (h.escort < 0) {
      ctx.strokeStyle = 'rgba(255, 230, 120, 0.35)';
      ctx.setLineDash([10, 8]);
      ctx.lineWidth = 3;
      ctx.strokeRect(h.home.x + 4, h.home.y + 4, h.home.w - 8, h.home.h - 8);
      ctx.setLineDash([]);
    }
    if (h.seen) drawHostage(ctx, h.x, h.y, h.escort >= 0, game.time);
  }
  if (o.extract) {
    const e = o.extract;
    ctx.fillStyle = 'rgba(90, 220, 130, 0.08)';
    ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(90, 220, 130, 0.6)';
    ctx.setLineDash([10, 8]);
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(140, 240, 170, 0.75)';
    ctx.font = `700 16px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(o.mission ? 'EXFIL' : 'WAY OUT', e.x, e.y - e.r - 14);
  }
  if (o.mission) drawMissionFloor(ctx, game);
  ctx.textBaseline = 'alphabetic';
}

/** A kneeling civilian: white shirt, hands zip-tied in front. */
function drawHostage(ctx: Ctx, x: number, y: number, walking: boolean, time: number): void {
  const bob = walking ? Math.sin(time * 10) * 1.2 : 0;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(3, 4, 14, 13, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e8e4da'; // shirt
  ctx.beginPath(); ctx.ellipse(0, 0, 13, 10, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#c7a07a'; // hands
  ctx.beginPath(); ctx.arc(0, 9, 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#4a3a2c'; // hair
  ctx.beginPath(); ctx.arc(0, -1, 6.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255, 230, 120, 0.8)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y + bob, 19, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = 'rgba(255, 240, 170, 0.95)';
  ctx.font = `600 12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('HOSTAGE', x, y - 25);
}

/** Over the fog (everyone hears it ticking): the planted bomb. */
export function drawObjectiveOverFog(ctx: Ctx, game: Game): void {
  drawZoneWorld(ctx, game);
  const b = game.objective.bomb;
  if (!b) return;
  const left = Math.max(0, b.explodeAt - game.time);
  const rate = left < 10 ? 6 : 2; // beeps faster near the end
  const on = Math.floor(game.time * rate) % 2 === 0;
  ctx.fillStyle = '#2b2d2a';
  ctx.fillRect(b.x - 9, b.y - 6, 18, 12);
  ctx.fillStyle = '#6b5a3a';
  ctx.fillRect(b.x - 9, b.y - 6, 5, 12);
  ctx.fillStyle = on ? '#ff3b30' : '#5a1a16';
  ctx.beginPath(); ctx.arc(b.x + 4, b.y, 2.5, 0, Math.PI * 2); ctx.fill();
  if (on) {
    ctx.strokeStyle = 'rgba(255, 60, 50, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(b.x, b.y, 22, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255, 60, 50, 0.12)';
  ctx.setLineDash([6, 10]);
  ctx.beginPath(); ctx.arc(b.x, b.y, BOMB.radius, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** What you should be doing, in a few words. */
function goalLine(game: Game, me: Player): string {
  const o = game.objective;
  const attacking = me.team === o.attackers;
  switch (game.mode) {
    case 'bomb':
      if (o.bomb) return attacking ? `Bomb planted at ${o.bomb.site}. Keep them off it` : `Bomb at ${o.bomb.site}! Hold ${key('interact')} on it to defuse`;
      return attacking ? `Hold ${key('interact')} inside site A or B to plant the bomb` : 'Guard sites A and B';
    case 'hostage':
      if (attacking) return o.hostage?.escort === me.id ? `Walk the hostage to the way out (${key('interact')} lets go)` : `Find the hostage, press ${key('interact')} to lead them out`;
      return 'Stop them walking the hostage out';
    case 'gungame': {
      const next = GUN_GAME_ORDER[me.level + 1];
      return `Gun ${me.level + 1} of ${GUN_GAME_ORDER.length}${next ? `  ·  next: ${WEAPONS[next].name}` : '  ·  last gun: one kill wins'}`;
    }
    case 'chamber':
      return `Lives ${'● '.repeat(Math.max(0, me.lives)).trim() || '0'}  ·  one bullet, one kill`;
    case 'laststand':
      if (o.matchOver) return 'Overrun! Starting again...';
      return o.wave === 0 || o.roundEndsAt >= 0 ? `Get ready: wave ${o.wave + 1} is coming` : `Wave ${o.wave}  ·  ${o.enemiesLeft} enemies left`;
    case 'missions':
      return missionGoal(game, me);
    case 'snd':
      return `$${me.money}  ·  ${MODES.snd.goal}`;
    case 'royale':
    case 'royalesolo':
      return zoneGoal(game, me);
    default:
      return MODES[game.mode].goal;
  }
}

/** The panel at the top centre: mode, score, clock, what to do. Plus the plant/defuse bar and respawn countdown. */
export function drawModeHud(ctx: Ctx, game: Game, me: Player, vw: number, vh: number): void {
  const m = MODES[game.mode];
  const o = game.objective;
  ctx.save();
  ctx.shadowBlur = 0;
  const W = Math.min(460, vw - 40), H = 52, x = vw / 2 - W / 2, y = 34; // below the controls hint
  ctx.fillStyle = PANEL;
  ctx.beginPath(); ctx.roundRect(x, y, W, H, 8); ctx.fill();
  ctx.textBaseline = 'middle';
  // Line 1: Blue 2 : 1 Orange in the middle, mode on the left, clock on the right.
  ctx.font = `600 12px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.fillText(m.name.toUpperCase(), x + 12, y + 16);
  if (m.rounds) {
    ctx.textAlign = 'center';
    ctx.font = `700 15px ${FONT}`;
    ctx.fillStyle = TEAM_COLORS[0];
    ctx.fillText(`${game.scores[0]}`, vw / 2 - 16, y + 16);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillText(':', vw / 2, y + 15);
    ctx.fillStyle = TEAM_COLORS[1];
    ctx.fillText(`${game.scores[1]}`, vw / 2 + 16, y + 16);
  }
  const ends = o.bomb ? o.bomb.explodeAt : o.roundEndsAt;
  if (ends >= 0 && !o.matchOver) {
    ctx.textAlign = 'right';
    ctx.font = `700 15px ${FONT}`;
    const left = ends - game.time;
    ctx.fillStyle = o.bomb ? (Math.floor(game.time * 4) % 2 ? '#ff5a4f' : '#ffb0a8') : left < 20 ? '#ffb340' : 'rgba(255,255,255,0.9)';
    ctx.fillText((o.bomb ? 'BOMB ' : '') + clock(left), x + W - 12, y + 16);
  } else if (o.zone && !o.matchOver) {
    const c = zoneClock(o.zone, game.time);
    ctx.textAlign = 'right';
    ctx.font = `700 13px ${FONT}`;
    ctx.fillStyle = c.urgent ? '#ff7a5c' : 'rgba(255,255,255,0.9)';
    ctx.fillText(c.text, x + W - 12, y + 16);
  } else if (o.mission) {
    ctx.textAlign = 'right';
    ctx.font = `600 12px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText(TIERS[o.mission.tier]?.toUpperCase() ?? '', x + W - 12, y + 16);
  } else if (m.coop) {
    ctx.textAlign = 'right';
    ctx.font = `700 15px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillText(`WAVE ${o.wave}`, x + W - 12, y + 16);
  } else if (m.rounds) {
    ctx.textAlign = 'right';
    ctx.font = `600 12px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText(m.winScore ? `FIRST TO ${m.winScore}` : `ROUND ${game.round}`, x + W - 12, y + 16);
  }
  // Line 2: your side and your goal.
  ctx.textAlign = 'center';
  ctx.font = `600 14px ${FONT}`;
  const side = o.attackers >= 0 ? (me.team === o.attackers ? 'ATTACK  ·  ' : 'DEFEND  ·  ') : '';
  const outside = !!o.zone && me.alive && zoneGoal(game, me).startsWith('Outside');
  ctx.fillStyle = o.attackers >= 0 ? (me.team === o.attackers ? '#ffcf66' : '#9fd0ff') : outside ? '#ff7a5c' : 'rgba(255,255,255,0.92)';
  ctx.fillText(side + goalLine(game, me), vw / 2, y + 37, W - 20);

  // Holding E: progress bar in the middle of the screen.
  if (me.action) {
    const f = 1 - Math.max(0, me.actionLeft) / Math.max(me.actionTotal, 0.01);
    const bw = 220, bx = vw / 2 - bw / 2, by = vh * 0.62;
    ctx.fillStyle = PANEL;
    ctx.beginPath(); ctx.roundRect(bx - 10, by - 26, bw + 20, 44, 8); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `700 13px ${FONT}`;
    const patient = game.players.find((q) => q.id === me.actionTarget);
    const doing = {
      plant: 'PLANTING', defuse: 'DEFUSING', download: 'DOWNLOADING', charge: 'SETTING CHARGE',
      heal: !patient || patient.id === me.id ? 'INJECTING MORPHINE' : `INJECTING ${patient.name.toUpperCase()}`,
      revive: `REVIVING ${patient?.name.toUpperCase() ?? ''}`.trim(),
      cut: 'CUTTING THROUGH THE WALL',
    }[me.action];
    const medic = me.action === 'heal' || me.action === 'revive' || me.action === 'cut';
    ctx.fillText(medic ? `${doing}... hold still` : `${doing}... keep holding ${key('interact')}`, vw / 2, by - 10);
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(bx, by + 2, bw, 6);
    ctx.fillStyle = me.action === 'plant' || me.action === 'charge' ? '#ff5a4f' : me.action === 'download' ? '#6fb6ff' : me.action === 'cut' ? '#ff9a3c' : '#5ad17a';
    ctx.fillRect(bx, by + 2, bw * f, 6);
  }
  // Standing over a downed teammate with a saline bag: say which key brings them back.
  const bag = me.gear.indexOf('saline');
  if (me.alive && !me.action && bag > 0 && (me.gearLeft[bag] ?? 0) > 0 && !m.ffa) {
    const down = game.players.find((q) => !q.alive && q.team === me.team && q.id !== me.id
      && Math.hypot(q.x - me.x, q.y - me.y) - PLAYER.radius * 2 <= SALINE.reach);
    if (down) {
      ctx.font = `600 15px ${FONT}`;
      ctx.fillStyle = '#7ee08f';
      ctx.fillText(`Press ${key(bag === 1 ? 'gadget' : 'gadget2')} to revive ${down.name} with saline`, vw / 2, vh * 0.62);
    }
  }
  // A teammate is treating you: morphine while you're up, saline while you're down.
  const medic = game.players.find((q) => q.alive && q.id !== me.id && q.team === me.team && q.actionTarget === me.id && (q.action === 'heal' || q.action === 'revive'));
  if (medic) {
    ctx.font = `600 15px ${FONT}`;
    ctx.fillStyle = '#7ee08f';
    ctx.fillText(medic.action === 'revive' ? `${medic.name} is reviving you...` : `${medic.name} is giving you morphine...`, vw / 2, vh * (me.alive ? 0.62 : 0.67));
  }
  // Down: when you're back, or that you're out for the round.
  if (!me.alive) {
    ctx.font = `600 18px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.shadowColor = 'black';
    ctx.shadowBlur = 6;
    const text = me.respawnAt >= 0 ? `Back in ${Math.max(1, Math.ceil(me.respawnAt - game.time))}...`
      : m.rounds ? 'You\'re down. Watching until the next round'
      : o.mission ? 'You\'re down for this mission. Watching your squad'
      : m.coop ? 'You\'re down. You get back up when your squad clears the wave'
      : isRoyale(game.mode) ? (o.zone && myPlace(o.zone, me.team) ? 'Out of the battle royale. Watching until the next match' : 'You\'re down. Watching your squadmate') : '';
    if (text) ctx.fillText(text, vw / 2, vh * 0.72);
  }
  if (o.mission) drawMissionPanel(ctx, game, vw, vh);
  ctx.restore();
}

export function weaponName(id: string): string {
  if (id === 'knife') return 'knife';
  if (id === 'melee') return 'melee';
  if (id === 'cordon') return 'cordon';
  if (id in WEAPONS) return WEAPONS[id as keyof typeof WEAPONS].name;
  if (id in GEAR) return GEAR[id as GearId].name;
  return '';
}

/** Recent kills, under the roster: "Alex [Carbine] Sam". Returns nothing. */
export function drawKillFeed(ctx: Ctx, kills: KillEvent[], now: number, x: number, y: number, ffaMyTeam?: number): void {
  // Free-for-all: you in Blue, everyone else in Orange.
  const color = (team: number) => TEAM_COLORS[ffaMyTeam === undefined ? team : team === ffaMyTeam ? 0 : 1] ?? '#ccc';
  ctx.save();
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.font = `13px ${FONT}`;
  ctx.shadowColor = 'black';
  ctx.shadowBlur = 4;
  const recent = kills.slice(-5);
  recent.forEach((k, i) => {
    ctx.globalAlpha = Math.min(1, (6 - (now - k.time)) / 1.5);
    let cx = x;
    const part = (text: string, color: string) => { ctx.fillStyle = color; ctx.fillText(text, cx, y + i * 18); cx -= ctx.measureText(text).width; };
    part(k.victim, color(k.victimTeam));
    const w = weaponName(k.weapon);
    part(w ? `  [${w}]  ` : '  ✕  ', 'rgba(255,255,255,0.7)');
    if (k.killer) part(k.killer, color(k.killerTeam));
  });
  ctx.restore();
}


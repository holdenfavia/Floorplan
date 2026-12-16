/** Headless bot playtest: runs many all-bot matches and reports anything odd. npx tsx bench/playtest.ts [games] [secs] */
import { inBotRange, teammateInLine } from '../src/sim/bots';
import { Game, type Player } from '../src/sim/game';
import { generateMap, ENV_LIST, SIZE_LIST, type MapSize } from '../src/sim/environments';
import { cleanRules } from '../src/sim/customrules';
import { type ModeId } from '../src/sim/modes';
import { TeamBots } from '../src/sim/teambots';
import type { EnvId } from '../src/sim/map';

const GAMES = Number(process.argv[2] ?? 40);
const SECS = Number(process.argv[3] ?? 300);
const ONLY_MODE = process.argv[4] as ModeId | undefined;
const MODES_: ModeId[] = ONLY_MODE ? [ONLY_MODE] : ['elimination', 'snd', 'bomb', 'hostage', 'gungame', 'chamber'];
let seed = 1;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const issues = new Map<string, string[]>();
const flag = (k: string, d: string) => { const l = issues.get(k) ?? []; if (l.length < 6) l.push(d); else l.length < 7 && l.push('...'); issues.set(k, l); };
const tot = { rounds: 0, kills: 0, tk: 0, timeouts: 0, roundSecs: 0, stuckSecs: 0, botSecs: 0, nanLoss: 0, games: 0, holdFire: 0, errors: 0, shots: 0 };

function inside(g: Game, p: Player): boolean {
  for (const b of g.moveBlockers()) if (!(b as { slab?: unknown }).slab && p.x > b.x + 2 && p.x < b.x + b.w - 2 && p.y > b.y + 2 && p.y < b.y + b.h - 2) return true;
  return false;
}

for (let n = 0; n < GAMES; n++) {
  seed = n * 7919 + 13;
  { let ms = n * 104729 + 7; Math.random = () => { ms = (ms * 48271) % 2147483647; return ms / 2147483647; }; }
  if (process.env.ONLY && Number(process.env.ONLY) !== n) continue;
  const mode = MODES_[n % MODES_.length];
  const env = ENV_LIST[Math.floor(rnd() * ENV_LIST.length)].id as EnvId;
  const size = SIZE_LIST[Math.floor(rnd() * SIZE_LIST.length)].id as MapSize;
  const night = rnd() < 0.3;
  const nbots = mode === 'gungame' ? 6 : [2, 4, 6, 8][Math.floor(rnd() * 4)];
  const level = (['easy', 'normal', 'hard'] as const)[Math.floor(rnd() * 3)];
  const tag = `#${n} ${mode} ${env} ${size}${night ? ' night' : ''} ${nbots} bots ${level}`;
  const mk = () => { const m = generateMap(env, Math.floor(rnd() * 1e9), size); if (night) m.night = true; return m; };
  try {
    const g = new Game(mk(), mode);
    g.custom = cleanRules({ bots: nbots, botLevel: level });
    const bots = new TeamBots(g, nbots, level, []);
    g.resetMatch();
    g.nextMap = () => mk();
    const lastIn = new Map<number, unknown>();
    const orig = bots.inputs.bind(bots);
    bots.inputs = (gg, dt) => { const m = orig(gg, dt); for (const [id, v] of m) lastIn.set(id, { mx: +v.moveX.toFixed(2), my: +v.moveY.toFixed(2), e: v.interactPressed, f: v.firePressed }); return m; };
    tot.games++;
    let lastRound = g.round, roundStart = 0, killsAtStart = 0;
    const lastMove = new Map<number, { x: number; y: number; t: number }>();
    let lastBanner = '';
    const holdFire = new Map<number, { at: number; shots: number; flagged: boolean }>();
    const banners: string[] = [];
    let killCount = 0; const seenKills = new Set<object>();
    for (let i = 0; i < SECS * 60; i++) {
      g.step(new Map(), 1 / 60);
      for (const k of g.kills) if (!seenKills.has(k)) { seenKills.add(k); killCount++; if (k.killer && k.killer !== k.victim && k.killerTeam === k.victimTeam) { tot.tk++; flag('team kill', `${tag} ${k.killer} -> ${k.victim} with ${k.weapon}`); } }
      if (g.banner !== lastBanner) { lastBanner = g.banner; banners.push(`${g.time.toFixed(0)}s ${g.banner}`); }
      if (g.round !== lastRound) {
        const dur = g.time - roundStart; tot.rounds++; tot.roundSecs += dur;
        if (killCount - killsAtStart === 0) flag('round with no kills', `${tag} round ${lastRound} lasted ${dur.toFixed(0)}s; banners: ${banners.slice(-3).join(' | ')}`);
        lastRound = g.round; roundStart = g.time; killsAtStart = killCount;
      }
      if (process.env.PATHDBG && i === 180) for (const p of g.players) if (p.name.endsWith(process.env.PATHDBG)) { const b = bots.squad.brains.get(p.id)!; console.log('BLK', JSON.stringify(g.map.blocks.filter((r) => Math.abs(r.x + r.w / 2 - p.x) < 220 && Math.abs(r.y + r.h / 2 - p.y) < 160).map((r) => [r.kind, r.x | 0, r.y | 0, r.w | 0, r.h | 0])), 'DOORS', JSON.stringify(g.doors.filter((r) => Math.abs(r.x - p.x) < 260 && Math.abs(r.y - p.y) < 200).map((r) => [r.x | 0, r.y | 0, r.w | 0, r.h | 0, r.angle.toFixed(2)]))); console.log('PD', p.name, p.x | 0, p.y | 0, 'seek', b.seek, 'nextWander', b.nextWander.toFixed(1), 'kind', b.kind, 'enemies', g.players.filter((o) => o.team !== p.team).map((o) => `${o.name}@${o.x | 0},${o.y | 0} alive=${o.alive} prot=${o.protectedUntil.toFixed(1)} path=${bots.squad.nav.path(p, o).length}`).join(' | ')); }
      if (process.env.TRACE && i % 30 === 0 && g.time > Number(process.env.FROM ?? 0)) { for (const p of g.players) if (p.name.endsWith(process.env.TRACE) && p.alive) { const b = bots.squad.brains.get(p.id)!; console.log('T', g.time.toFixed(1), p.name, p.team, `${p.x | 0},${p.y | 0}`, 'aim', p.aim.toFixed(2), 'ammo', p.ammo.join('/'), 'goal', b.goal ? `${b.goal.x | 0},${b.goal.y | 0}` : '-', 'path', b.path.map((q) => `${q.x | 0},${q.y | 0}`).join(' '), 'stuck', b.stuck.toFixed(2), 'seenFor', b.seenFor.toFixed(1), 'trig', b.trigger.toFixed(2), 'in', JSON.stringify(lastIn.get(p.id)), 'doors', g.doors.filter((d) => Math.hypot(d.x + d.w / 2 - p.x, d.y + d.h / 2 - p.y) < 70).map((d) => `${d.angle.toFixed(2)}->${d.target.toFixed(2)}`).join(','), 'TL', (() => { const e = g.players.find((o) => o.alive && o.team !== p.team && g.canSee(p, o)); return e ? teammateInLine(g, p, b.aim, Math.hypot(e.x - p.x, e.y - p.y)) : '-'; })(), 'enemiesSeen', g.players.filter((o) => o.alive && o.team !== p.team && g.canSee(p, o)).map((o) => `${o.name}@${o.x | 0},${o.y | 0}`).join(' ')); } }
      if (i % 10 === 0) for (const p of g.players) {
        if (!p.alive) { holdFire.delete(p.id); continue; }
        const e = g.players.find((o) => o.alive && o.team !== p.team && g.time >= o.protectedUntil && inBotRange(p, o) && g.canSee(p, o));
        const h = holdFire.get(p.id);
        if (!e || (h && p.shots !== h.shots) || p.knifeAt > (h?.at ?? 1e9)) { holdFire.set(p.id, { at: g.time, shots: p.shots, flagged: false }); continue; }
        if (!h) { holdFire.set(p.id, { at: g.time, shots: p.shots, flagged: false }); continue; }
        if (g.time - h.at > 5 && !h.flagged) {
          h.flagged = true; tot.holdFire++;
          const b = bots.squad.brains.get(p.id)!;
          flag('sees an enemy 5s+ without shooting', `${tag} ${p.name}@${p.x | 0},${p.y | 0} -> ${e.name}@${e.x | 0},${e.y | 0} d=${Math.hypot(e.x - p.x, e.y - p.y) | 0} aim=${p.aim.toFixed(2)} exact=${Math.atan2(e.y - p.y, e.x - p.x).toFixed(2)} ammo=${p.ammo.join('/')} wi=${p.weaponIndex} reload=${p.reloadLeft.toFixed(1)} TL=${teammateInLine(g, p, p.aim, Math.hypot(e.x - p.x, e.y - p.y))?.name} seenFor=${b.seenFor.toFixed(1)} cover=${b.coverMode} gun=${p.loadout[p.weaponIndex]} in=${JSON.stringify(lastIn.get(p.id))}`);
        }
      }
      if (i % 60 === 0) {
        for (const p of g.players) {
          if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.aim)) { tot.nanLoss++; flag('NaN position', `${tag} ${p.name}`); }
          if (!p.alive) { lastMove.delete(p.id); continue; }
          tot.botSecs++;
          if (p.x < -50 || p.y < -50 || p.x > g.map.width + 50 || p.y > g.map.height + 50) flag('outside map', `${tag} ${p.name} at ${p.x | 0},${p.y | 0}`);
          if (inside(g, p)) flag('inside a wall', `${tag} ${p.name} at ${p.x | 0},${p.y | 0} t=${g.time.toFixed(0)}`);
          const m = lastMove.get(p.id);
          if (!m || Math.hypot(p.x - m.x, p.y - m.y) > 30) lastMove.set(p.id, { x: p.x, y: p.y, t: g.time });
          else if (g.time - m.t > 20) { tot.stuckSecs++; if (Math.round(g.time - m.t) === 21) { const b = bots.squad.brains.get(p.id)!; flag('bot not moving 20s+', `${tag} ${p.name} at ${p.x | 0},${p.y | 0} t=${g.time.toFixed(0)} round ${g.round} goal ${b.goal ? `${b.goal.x | 0},${b.goal.y | 0}` : '-'} path ${b.path.length} cover ${b.coverMode} seen ${(g.time - b.lastSeenAt).toFixed(0)}s ago`); if (process.env.STUCKDBG) { const doors = g.doors.map((d, di) => ({ di, d, dist: Math.hypot(d.x + d.w / 2 - p.x, d.y + d.h / 2 - p.y) })).filter((o) => o.dist < 120).map((o) => `door${o.di} ${o.dist | 0}u open=${o.d.open} ang=${o.d.angle.toFixed(2)} tgt=${o.d.target} locked=${o.d.locked} broken=${o.d.broken} rect=${o.d.x | 0},${o.d.y | 0},${o.d.w | 0}x${o.d.h | 0}`); const near = g.players.filter((o) => o !== p && o.alive && Math.hypot(o.x - p.x, o.y - p.y) < 80).map((o) => `${o.name}/${o.team}@${o.x | 0},${o.y | 0}`); console.log('STUCK', tag, p.name, p.team, `${p.x | 0},${p.y | 0}`, 'next', b.path[0] ? `${b.path[0].x | 0},${b.path[0].y | 0}` : '-', 'navOpen', bots.squad.nav.open(p), 'doorWait', b.doorWait.toFixed(1), '\n   ', doors.join(' | '), '\n    near', near.join(' '), 'inp', JSON.stringify(lastIn.get(p.id)), '\n    blocks', g.moveBlockers().filter((r) => p.x > r.x - 40 && p.x < r.x + r.w + 40 && p.y > r.y - 40 && p.y < r.y + r.h + 40).map((r) => `${(r as { kind?: string }).kind ?? 'door'}:${r.x | 0},${r.y | 0},${r.w | 0}x${r.h | 0}`).join(' ')); } }; }
        }
      }
    }
    const dur = g.time - roundStart;
    if (dur > 240 && g.rules.rounds) flag('round over 4 min still going at end', `${tag} round ${g.round} at ${dur.toFixed(0)}s alive ${g.players.filter((p) => p.alive).map((p) => p.name + '@' + (p.x | 0) + ',' + (p.y | 0)).join(' ')}`);
    tot.kills += killCount;
    console.log(`${tag}: rounds ${g.round}, kills ${killCount}, score ${g.scores.join('-')}, banner "${g.banner}"`);
  } catch (e) {
    tot.errors++; flag('CRASH', `${tag} ${(e as Error).stack?.split('\n').slice(0, 4).join(' / ')}`);
  }
}
console.log('\n=== totals', JSON.stringify(tot), 'avg round', (tot.roundSecs / Math.max(1, tot.rounds)).toFixed(1) + 's');
for (const [k, l] of issues) { console.log(`\n## ${k}`); for (const d of l) console.log('  ' + d); }

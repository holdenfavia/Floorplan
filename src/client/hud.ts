import type { Game, Player } from '../sim/game';
import { PLAYER } from '../sim/tuning';
import { LOADOUT } from '../sim/weapons';

/** The bottom-centre weapon panel: health bar, current gun with a big magazine count,
 *  one pip per round, both weapon slots (active one highlighted) and a reload/switch bar.
 *  Bottom corners and the top edge are left free for touch controls. */

type Ctx = CanvasRenderingContext2D;

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const PANEL = 'rgba(12, 14, 18, 0.42)';
const PANEL_ACTIVE = 'rgba(235, 238, 242, 0.14)';
const TEXT = 'rgba(255, 255, 255, 0.95)';
const TEXT_DIM = 'rgba(255, 255, 255, 0.5)';
const LOW = '#ffb340';
const EMPTY = '#ff5a4f';

const SLOT_W = 150, SLOT_H = 46, SLOT_GAP = 6;
const BAR_W = SLOT_W * 2 + SLOT_GAP;

export type HudStyle = 'stacked' | 'strip' | 'ring';

/** Which concept to draw. Try one with ?hud=strip in the address bar. */
export function hudStyle(): HudStyle {
  const q = new URLSearchParams(location.search).get('hud');
  return q === 'strip' || q === 'ring' ? q : 'stacked';
}

export function drawWeaponHud(ctx: Ctx, game: Game, p: Player, vw: number, vh: number, aimX: number, aimY: number): void {
  if (!p.alive) return;
  const style = hudStyle();
  if (style === 'strip') return drawStrip(ctx, game, p, vw, vh);
  if (style === 'ring') return drawRing(ctx, game, p, vw, vh, aimX, aimY);
  drawStacked(ctx, game, p, vw, vh);
}

/** Concept A: stacked panel at the bottom centre. */
function drawStacked(ctx: Ctx, game: Game, p: Player, vw: number, vh: number): void {
  // Shrink a little on narrow (phone) screens.
  const s = Math.min(1, (vw - 40) / 420);
  ctx.save();
  ctx.translate(vw / 2, vh - 16);
  ctx.scale(s, s);
  ctx.shadowBlur = 0;
  ctx.textBaseline = 'alphabetic';

  // --- Health bar (very bottom) -------------------------------------------------------
  const hp = Math.max(0, Math.min(1, p.health / PLAYER.maxHealth));
  let y = -6;
  roundRect(ctx, -BAR_W / 2, y, BAR_W, 6, 3);
  ctx.fillStyle = PANEL;
  ctx.fill();
  if (hp > 0) {
    roundRect(ctx, -BAR_W / 2, y, BAR_W * hp, 6, 3);
    ctx.fillStyle = hp > 0.5 ? 'rgba(255,255,255,0.88)' : hp > 0.25 ? '#ffcf66' : EMPTY;
    ctx.fill();
  }

  // --- Weapon slots -------------------------------------------------------------------
  y -= 10 + SLOT_H;
  LOADOUT.forEach((w, i) => {
    const x = -BAR_W / 2 + i * (SLOT_W + SLOT_GAP);
    const active = i === p.weaponIndex;
    roundRect(ctx, x, y, SLOT_W, SLOT_H, 4);
    ctx.fillStyle = active ? PANEL_ACTIVE : PANEL;
    ctx.fill();
    if (active) {
      ctx.fillStyle = TEXT;
      ctx.fillRect(x + 8, y + SLOT_H - 2, SLOT_W - 16, 2); // underline the gun in your hands
    }
    ctx.globalAlpha = active ? 1 : 0.45;
    ctx.fillStyle = TEXT_DIM;
    ctx.font = `600 11px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(String(i + 1), x + 8, y + 15);
    drawGunIcon(ctx, i, x + 22, y + 9, SLOT_W - 60, 26);
    ctx.textAlign = 'right';
    const ammo = p.ammo[i];
    ctx.fillStyle = ammo === 0 ? EMPTY : TEXT;
    ctx.font = `600 15px ${FONT}`;
    ctx.fillText(String(ammo), x + SLOT_W - 9, y + 28);
    ctx.fillStyle = TEXT_DIM;
    ctx.font = `500 10px ${FONT}`;
    ctx.fillText(w.name.split(' ')[0].toUpperCase(), x + SLOT_W - 9, y + 40);
    ctx.globalAlpha = 1;
  });

  // --- Current gun: big ammo count, round pips, reload bar ----------------------------
  const w = game.weapon(p);
  const mag = p.ammo[p.weaponIndex];
  const reloading = p.reloadLeft > 0;
  const switching = !reloading && p.equipLeft > 0;
  y -= 10;

  // Round pips, one per bullet in a full magazine.
  const pipW = 6, pipH = 14, pipGap = 3;
  const pipsW = w.magazineSize * (pipW + pipGap) - pipGap;
  for (let i = 0; i < w.magazineSize; i++) {
    const px = -pipsW / 2 + i * (pipW + pipGap);
    roundRect(ctx, px, y - pipH, pipW, pipH, 1.5);
    ctx.fillStyle = i < mag && !reloading ? (mag <= lowAmmo(w.magazineSize) ? LOW : TEXT) : 'rgba(255,255,255,0.14)';
    ctx.fill();
  }
  y -= pipH + 8;

  if (reloading || switching) {
    const total = reloading ? w.reloadTime : w.equipTime;
    const left = reloading ? p.reloadLeft : p.equipLeft;
    const progress = 1 - Math.max(0, left) / total;
    const bw = 150;
    roundRect(ctx, -bw / 2, y - 4, bw, 4, 2);
    ctx.fillStyle = PANEL;
    ctx.fill();
    roundRect(ctx, -bw / 2, y - 4, bw * progress, 4, 2);
    ctx.fillStyle = TEXT;
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.font = `600 13px ${FONT}`;
    ctx.fillStyle = TEXT;
    ctx.fillText(reloading ? 'RELOADING' : 'SWITCHING', 0, y - 12);
    ctx.font = `500 11px ${FONT}`;
    ctx.fillStyle = TEXT_DIM;
    ctx.fillText(`${Math.max(0, left).toFixed(1)}s`, bw / 2 + 22, y - 1);
  } else {
    // "8 | ∞": rounds in the mag, then spare ammo (unlimited for now).
    ctx.textAlign = 'right';
    ctx.font = `600 34px ${FONT}`;
    ctx.fillStyle = mag === 0 ? EMPTY : mag <= lowAmmo(w.magazineSize) ? LOW : TEXT;
    ctx.fillText(String(mag), -8, y);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(-1, y - 24, 2, 22);
    ctx.textAlign = 'left';
    ctx.font = `500 20px ${FONT}`;
    ctx.fillStyle = TEXT_DIM;
    ctx.fillText('∞', 8, y - 2);
    if (mag === 0) {
      ctx.textAlign = 'center';
      ctx.font = `600 12px ${FONT}`;
      ctx.fillStyle = EMPTY;
      ctx.fillText('PRESS R TO RELOAD', 0, y - 40);
    }
  }
  ctx.restore();
}

/** Concept B: one slim strip along the bottom centre. Health on the left, ammo in the middle,
 *  both guns as small icons on the right. */
function drawStrip(ctx: Ctx, game: Game, p: Player, vw: number, vh: number): void {
  const W = 460, H = 40;
  const s = Math.min(1, (vw - 40) / (W + 20));
  const w = game.weapon(p);
  const mag = p.ammo[p.weaponIndex];
  ctx.save();
  ctx.translate(vw / 2, vh - 14 - H * s);
  ctx.scale(s, s);
  ctx.shadowBlur = 0;
  ctx.textBaseline = 'middle';
  const left = -W / 2;
  roundRect(ctx, left, 0, W, H, 6);
  ctx.fillStyle = PANEL;
  ctx.fill();

  // Health: number + thin bar.
  const hp = Math.max(0, Math.min(1, p.health / PLAYER.maxHealth));
  ctx.textAlign = 'left';
  ctx.font = `600 16px ${FONT}`;
  ctx.fillStyle = hp > 0.25 ? TEXT : EMPTY;
  ctx.fillText(String(Math.ceil(p.health)), left + 12, H / 2);
  roundRect(ctx, left + 46, H / 2 - 2, 100, 4, 2);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fill();
  roundRect(ctx, left + 46, H / 2 - 2, 100 * hp, 4, 2);
  ctx.fillStyle = hp > 0.5 ? TEXT : hp > 0.25 ? '#ffcf66' : EMPTY;
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fillRect(left + 160, 8, 1, H - 16);
  ctx.fillRect(left + 300, 8, 1, H - 16);

  // Ammo in the middle, replaced by a progress bar while reloading or switching.
  const mid = left + 230;
  const busy = p.reloadLeft > 0 ? { t: 'RELOAD', left: p.reloadLeft, total: w.reloadTime }
    : p.equipLeft > 0 ? { t: 'SWITCH', left: p.equipLeft, total: w.equipTime } : null;
  if (busy) {
    ctx.textAlign = 'center';
    ctx.font = `600 11px ${FONT}`;
    ctx.fillStyle = TEXT;
    ctx.fillText(busy.t, mid, H / 2 - 7);
    roundRect(ctx, mid - 50, H / 2 + 5, 100, 3, 1.5);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fill();
    roundRect(ctx, mid - 50, H / 2 + 5, 100 * (1 - Math.max(0, busy.left) / busy.total), 3, 1.5);
    ctx.fillStyle = TEXT;
    ctx.fill();
  } else {
    ctx.textAlign = 'right';
    ctx.font = `600 24px ${FONT}`;
    ctx.fillStyle = mag === 0 ? EMPTY : mag <= lowAmmo(w.magazineSize) ? LOW : TEXT;
    ctx.fillText(String(mag), mid - 4, H / 2 + 1);
    ctx.textAlign = 'left';
    ctx.font = `500 14px ${FONT}`;
    ctx.fillStyle = TEXT_DIM;
    ctx.fillText(`/ ${w.magazineSize}`, mid + 2, H / 2 + 3);
  }

  // Both guns, active one bright with a dot underneath.
  LOADOUT.forEach((_, i) => {
    const x = left + 310 + i * 72;
    const active = i === p.weaponIndex;
    ctx.globalAlpha = active ? 1 : 0.35;
    drawGunIcon(ctx, i, x, 8, 62, 18);
    if (active) { ctx.fillStyle = TEXT; ctx.beginPath(); ctx.arc(x + 31, H - 6, 2, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
  });
  ctx.restore();
}

/** Concept C: ammo lives by your crosshair as a ring of rounds; a small gun tag sits at the bottom. */
function drawRing(ctx: Ctx, game: Game, p: Player, vw: number, vh: number, ax: number, ay: number): void {
  const w = game.weapon(p);
  const mag = p.ammo[p.weaponIndex];
  ctx.save();
  ctx.shadowBlur = 0;

  // Ring of rounds around the crosshair: an arc on the lower right, one tick per round.
  const R = 26;
  const start = -Math.PI * 0.2, end = Math.PI * 0.6;
  const busy = p.reloadLeft > 0 ? 1 - p.reloadLeft / w.reloadTime : p.equipLeft > 0 ? 1 - p.equipLeft / w.equipTime : -1;
  ctx.lineCap = 'round';
  if (busy >= 0) {
    ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(ax, ay, R, start, end); ctx.stroke();
    ctx.strokeStyle = TEXT;
    ctx.beginPath(); ctx.arc(ax, ay, R, start, start + (end - start) * busy); ctx.stroke();
  } else {
    const step = (end - start) / w.magazineSize;
    ctx.lineWidth = 3;
    for (let i = 0; i < w.magazineSize; i++) {
      const a0 = start + i * step + step * 0.15, a1 = start + (i + 1) * step - step * 0.15;
      ctx.strokeStyle = i < mag ? (mag <= lowAmmo(w.magazineSize) ? LOW : 'rgba(255,255,255,0.85)') : 'rgba(255,255,255,0.15)';
      ctx.beginPath(); ctx.arc(ax, ay, R, a0, a1); ctx.stroke();
    }
  }
  ctx.font = `600 12px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = mag === 0 ? EMPTY : TEXT;
  ctx.fillText(busy >= 0 ? (p.reloadLeft > 0 ? 'RELOAD' : 'SWITCH') : String(mag), ax + R + 8, ay + 8);

  // Small gun tag bottom centre: icon, name, health line underneath.
  const s = Math.min(1, (vw - 40) / 300);
  ctx.translate(vw / 2, vh - 18);
  ctx.scale(s, s);
  const hp = Math.max(0, Math.min(1, p.health / PLAYER.maxHealth));
  roundRect(ctx, -110, -4, 220, 4, 2);
  ctx.fillStyle = PANEL;
  ctx.fill();
  roundRect(ctx, -110, -4, 220 * hp, 4, 2);
  ctx.fillStyle = hp > 0.5 ? TEXT : hp > 0.25 ? '#ffcf66' : EMPTY;
  ctx.fill();
  const other = LOADOUT[(p.weaponIndex + 1) % LOADOUT.length];
  drawGunIcon(ctx, p.weaponIndex, -110, -40, 90, 24);
  ctx.textAlign = 'left';
  ctx.font = `600 13px ${FONT}`;
  ctx.fillStyle = TEXT;
  ctx.fillText(w.name.toUpperCase(), -8, -32);
  ctx.font = `500 11px ${FONT}`;
  ctx.fillStyle = TEXT_DIM;
  ctx.fillText(`${mag} / ${w.magazineSize}  ·  Q: ${other.name.split(' ')[0]}`, -8, -18);
  ctx.restore();
}

function lowAmmo(magazine: number): number {
  return Math.max(1, Math.floor(magazine / 4));
}

/** Side-on gun silhouettes for the slots, drawn from simple shapes. `weapon` 0 = carbine, 1 = marksman. */
function drawGunIcon(ctx: Ctx, weapon: number, x: number, y: number, w: number, h: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w / 100, h / 26);
  ctx.fillStyle = TEXT;
  ctx.beginPath();
  if (weapon === 1) {
    // Marksman rifle: long barrel, thumbhole stock, scope, short box mag.
    ctx.moveTo(0, 13); ctx.lineTo(4, 10); ctx.lineTo(22, 10); ctx.lineTo(30, 11);
    ctx.lineTo(70, 11); ctx.lineTo(70, 12.5); ctx.lineTo(100, 12.5); ctx.lineTo(100, 14.5);
    ctx.lineTo(62, 14.5); ctx.lineTo(62, 16); ctx.lineTo(44, 16); ctx.lineTo(40, 22);
    ctx.lineTo(35, 22); ctx.lineTo(37, 16); ctx.lineTo(24, 16); ctx.lineTo(16, 20);
    ctx.lineTo(2, 21); ctx.closePath();
    ctx.fill();
    ctx.beginPath(); // stock cut-out
    ctx.moveTo(9, 14); ctx.lineTo(18, 14); ctx.lineTo(14, 17); ctx.lineTo(9, 17); ctx.closePath();
    // scope
    ctx.rect(32, 4, 26, 4);
    ctx.rect(29, 3, 5, 6);
    ctx.rect(56, 2.5, 6, 7);
    ctx.rect(40, 8, 3, 3);
    ctx.rect(50, 8, 3, 3);
    // magazine
    ctx.rect(47, 16, 7, 5);
    ctx.fill('evenodd');
  } else {
    // Carbine: collapsible stock, short handguard, suppressor, curved mag, top rail.
    ctx.moveTo(0, 9); ctx.lineTo(6, 9); ctx.lineTo(20, 11); ctx.lineTo(28, 9);
    ctx.lineTo(70, 9); ctx.lineTo(70, 10.5); ctx.lineTo(80, 10.5); ctx.lineTo(80, 9);
    ctx.lineTo(98, 9); ctx.lineTo(98, 15); ctx.lineTo(80, 15); ctx.lineTo(80, 13.5);
    ctx.lineTo(70, 13.5); ctx.lineTo(70, 16); ctx.lineTo(44, 16); ctx.lineTo(40, 23);
    ctx.lineTo(34, 23); ctx.lineTo(36, 16); ctx.lineTo(20, 16); ctx.lineTo(6, 19);
    ctx.lineTo(0, 19); ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    // curved magazine
    ctx.moveTo(47, 16); ctx.lineTo(54, 16); ctx.quadraticCurveTo(57, 21, 60, 25);
    ctx.lineTo(54, 26); ctx.quadraticCurveTo(51, 21, 47, 16); ctx.closePath();
    // rail and sight
    ctx.rect(30, 7, 32, 2);
    ctx.rect(36, 4, 8, 3);
    ctx.fill();
  }
  ctx.restore();
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

import type { Game, Player } from '../sim/game';
import { PLAYER } from '../sim/tuning';
import { LOADOUT } from '../sim/weapons';

/** The bottom-centre HUD strip: health, rounds left in the magazine (or a reload/switch bar),
 *  and both guns with the one in your hands highlighted.
 *  Bottom corners and the top edge are left free for touch controls. */

type Ctx = CanvasRenderingContext2D;

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const PANEL = 'rgba(12, 14, 18, 0.42)';
const TEXT = 'rgba(255, 255, 255, 0.95)';
const TEXT_DIM = 'rgba(255, 255, 255, 0.5)';
const LOW = '#ffb340';
const EMPTY = '#ff5a4f';


export function drawWeaponHud(ctx: Ctx, game: Game, p: Player, vw: number, vh: number): void {
  if (!p.alive) return;
  drawStrip(ctx, game, p, vw, vh);
}

/** One slim strip along the bottom centre. Health on the left, ammo in the middle,
 *  both guns as small icons on the right. */
function drawStrip(ctx: Ctx, game: Game, p: Player, vw: number, vh: number): void {
  const W = 460, H = 40;
  // Shrink on narrow (phone) screens so the bottom corners stay free.
  const s = Math.min(1, Math.max(0.6, (vw - 520) / (W + 20)));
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
    if (mag === 0) {
      ctx.textAlign = 'center';
      ctx.font = `600 11px ${FONT}`;
      ctx.fillStyle = EMPTY;
      ctx.fillText('RELOAD (R)', mid, -10);
    }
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

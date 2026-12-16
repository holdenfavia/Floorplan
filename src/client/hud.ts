import { key } from './keybinds';
import type { Game, Player } from '../sim/game';
import { PLAYER } from '../sim/tuning';
import { MODES } from '../sim/modes';
import type { WeaponId } from '../sim/weapons';
import { GEAR, type GearId } from '../sim/gear';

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
const ARMOR = '#6fb6ff'; // armor plate bar


export function drawWeaponHud(ctx: Ctx, game: Game, p: Player, vw: number, vh: number): void {
  if (!p.alive) return;
  drawStrip(ctx, game, p, vw, vh);
  if (p.crouch) drawCrouchTag(ctx, vw, vh);
}

/** A small "CROUCHED" tag just above the strip, so you know you're ducked down. */
function drawCrouchTag(ctx: Ctx, vw: number, vh: number): void {
  const s = Math.min(1, Math.max(0.6, (vw - 520) / 610));
  ctx.save();
  ctx.translate(vw / 2, vh - 14 - 40 * s - 8 * s);
  ctx.scale(s, s);
  roundRect(ctx, -52, -22, 104, 18, 4);
  ctx.fillStyle = PANEL;
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 11px ${FONT}`;
  ctx.fillStyle = TEXT;
  ctx.fillText(`CROUCHED · ${key('crouch')}`, 0, -13);
  ctx.restore();
}

/** One slim strip along the bottom centre. Health on the left, ammo in the middle,
 *  both guns as small icons on the right. */
function drawStrip(ctx: Ctx, game: Game, p: Player, vw: number, vh: number): void {
  const W = 652, H = 40;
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
  // Armor plate: a blue bar just under the health bar while it still has some left.
  const plate = p.gear.findIndex((g) => GEAR[g]?.armor);
  const armor = plate >= 0 && MODES[game.mode].gear ? p.gearLeft[plate] ?? 0 : 0;
  if (armor > 0) {
    roundRect(ctx, left + 46, H / 2 + 5, 100 * Math.min(1, armor / GEAR[p.gear[plate]].count), 3, 1.5);
    ctx.fillStyle = ARMOR;
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fillRect(left + 160, 8, 1, H - 16);
  ctx.fillRect(left + 300, 8, 1, H - 16);

  // Ammo in the middle, replaced by a progress bar while reloading or switching.
  const mid = left + 230;
  const busy = p.reloadLeft > 0 ? { t: w.reloadStyle === 'shells' ? `LOADING ${mag} / ${w.magazineSize}` : 'RELOAD', left: p.reloadLeft, total: Math.max(p.reloadTotal, 0.01) }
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
      ctx.fillText(w.thrown ? 'PICK UP YOUR KNIVES' : 'RELOAD (R)', mid, -10);
    }
  }

  // Both guns, active one bright with a dot underneath.
  p.loadout.forEach((id, i) => {
    const x = left + 310 + i * 72;
    const active = i === p.weaponIndex;
    ctx.globalAlpha = active ? 1 : 0.35;
    drawGunIcon(ctx, id, x, 8, 62, 18);
    if (active) { ctx.fillStyle = TEXT; ctx.beginPath(); ctx.arc(x + 31, H - 6, 2, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
  });

  // Grenade and the two gadgets: icon, how many are left, and the key that uses them (not in modes without gear).
  if (MODES[game.mode].gear) {
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(left + 456, 8, 1, H - 16);
  }
  if (MODES[game.mode].gear) p.gear.forEach((id, i) => {
    const x = left + 466 + i * 62;
    const left_ = p.gearLeft[i] ?? 0;
    ctx.globalAlpha = left_ > 0 ? 1 : 0.3;
    drawGearIcon(ctx, id, x, 10, 22, 20);
    if (id === 'sticky' && game.thrown.some((t) => t.kind === 'sticky' && t.owner === p.id && t.active)) {
      // A sticky charge of yours is stuck and waiting: a red light says the grenade key sets it off.
      ctx.globalAlpha = 1;
      ctx.fillStyle = `rgba(255,80,60,${0.6 + 0.4 * Math.sin(game.time * 6)})`;
      ctx.beginPath(); ctx.arc(x + 21, 10, 3.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.textAlign = 'left';
    ctx.font = `600 14px ${FONT}`;
    ctx.fillStyle = TEXT;
    ctx.fillText(GEAR[id].unlimited ? '∞' : `${Math.ceil(left_)}`, x + 27, H / 2 + 1);
    ctx.font = `600 9px ${FONT}`;
    ctx.fillStyle = TEXT_DIM;
    if (!GEAR[id].armor) ctx.fillText(key(i === 0 ? 'grenade' : i === 1 ? 'gadget' : 'gadget2', true), x + 40, H / 2 + 1);
    ctx.globalAlpha = 1;
  });
  ctx.restore();
}

/** Small silhouettes for the grenade and gadget slots, in a 22 x 20 box. */
export function drawGearIcon(ctx: Ctx, id: GearId, x: number, y: number, w: number, h: number, color = TEXT, cut = 'rgba(12,14,18,0.8)'): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w / 22, h / 20);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  if (id === 'frag') {
    ctx.ellipse(10, 12, 6.5, 7.5, 0, 0, Math.PI * 2);
    ctx.rect(7, 2, 6, 3);
    ctx.fill();
    ctx.beginPath(); ctx.moveTo(13, 4); ctx.lineTo(18, 8); ctx.stroke(); // spoon
  } else if (id === 'molotov') {
    // A bottle with a rag and a flame.
    ctx.rect(6, 9, 10, 11);
    ctx.rect(9, 4, 4, 5);
    ctx.fill();
    ctx.fillStyle = cut;
    ctx.fillRect(6, 13, 10, 3); // label
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(11, 4); ctx.quadraticCurveTo(7, 1, 11, -2); ctx.quadraticCurveTo(15, 1, 11, 4); ctx.fill(); // flame
  } else if (id === 'stinger') {
    // A ball covered in rubber pellets.
    ctx.arc(11, 12, 7.5, 0, Math.PI * 2);
    ctx.rect(8, 2, 6, 3);
    ctx.fill();
    ctx.fillStyle = cut;
    for (const [px, py] of [[8, 9], [14, 9], [11, 13], [7.5, 15], [14.5, 15]]) { ctx.beginPath(); ctx.arc(px, py, 1.2, 0, Math.PI * 2); ctx.fill(); }
  } else if (id === 'gas') {
    // A canister with a vent and a wisp of gas.
    ctx.rect(4, 7, 11, 13);
    ctx.rect(7, 4, 5, 3);
    ctx.fill();
    ctx.fillStyle = cut;
    ctx.fillRect(4, 11, 11, 2.5);
    ctx.beginPath(); ctx.moveTo(13, 4); ctx.quadraticCurveTo(17, 0, 20, 3); ctx.quadraticCurveTo(22, 6, 19, 8); ctx.stroke();
  } else if (id === 'sticky') {
    // A lump of putty with a detonator and a clicker button.
    ctx.ellipse(10, 13, 8.5, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = cut;
    ctx.fillRect(7, 10, 6, 4);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(13, 9); ctx.quadraticCurveTo(16, 2, 20, 3); ctx.stroke();
    ctx.beginPath(); ctx.arc(20, 3, 2, 0, Math.PI * 2); ctx.fill();
  } else if (id === 'emp') {
    // A cylinder with coils and a lightning bolt.
    ctx.rect(4, 5, 10, 15);
    ctx.fill();
    ctx.fillStyle = cut;
    for (const yy of [8, 12, 16]) ctx.fillRect(4, yy, 10, 1.3);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(19, 1); ctx.lineTo(15.5, 9); ctx.lineTo(18.5, 9); ctx.lineTo(16, 17); ctx.lineTo(22, 7); ctx.lineTo(19, 7); ctx.lineTo(21, 1); ctx.closePath(); ctx.fill();
  } else if (id === 'flash' || id === 'smoke') {
    ctx.rect(5, 4, 12, 16);
    ctx.rect(8, 1, 6, 3);
    ctx.fill();
    ctx.fillStyle = cut;
    if (id === 'flash') { for (const yy of [8, 12, 16]) ctx.fillRect(5, yy, 12, 1.2); }
    else ctx.fillRect(5, 10, 12, 3);
  } else if (id === 'breach') {
    ctx.rect(3, 5, 16, 11);
    ctx.fill();
    ctx.fillStyle = cut;
    ctx.fillRect(6, 8, 6, 4);
    ctx.beginPath(); ctx.moveTo(15, 5); ctx.quadraticCurveTo(18, 0, 21, 2); ctx.stroke(); // wire
  } else if (id === 'shaped') {
    // Long charge strip with a detonator in the middle.
    ctx.rect(1, 9, 20, 5);
    ctx.rect(8, 6, 6, 11);
    ctx.fill();
    ctx.beginPath(); ctx.moveTo(14, 6); ctx.quadraticCurveTo(17, 1, 21, 2); ctx.stroke(); // wire
  } else if (id === 'plasma') {
    // A cutting torch: handle, body and nozzle, with a short flame at the tip.
    ctx.translate(11, 10); ctx.rotate(-Math.PI / 6); ctx.translate(-11, -10);
    ctx.rect(1, 8, 7, 5); // handle
    ctx.rect(8, 7, 7, 7); // body
    ctx.rect(15, 9, 4, 3); // nozzle
    ctx.fill();
    ctx.fillStyle = cut;
    ctx.fillRect(10, 9, 3, 1.2);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(19, 9); ctx.lineTo(23, 10.5); ctx.lineTo(19, 12); ctx.closePath(); ctx.fill(); // flame
  } else if (id === 'punch') {
    // A fist through cracked glass.
    ctx.rect(1, 1, 20, 18);
    ctx.stroke();
    ctx.beginPath(); ctx.moveTo(1, 8); ctx.lineTo(7, 10); ctx.lineTo(4, 17); ctx.moveTo(21, 6); ctx.lineTo(15, 9); ctx.lineTo(19, 15); ctx.stroke();
    ctx.beginPath();
    ctx.rect(7, 7, 9, 8); // knuckles
    ctx.rect(9, 14, 5, 5); // wrist
    ctx.fill();
    ctx.fillStyle = cut;
    for (const xx of [9.2, 11.4, 13.6]) ctx.fillRect(xx, 7, 0.9, 4);
  } else if (id === 'morphine') {
    // A syringe on a slant: plunger, barrel with marks, needle.
    ctx.translate(11, 10); ctx.rotate(-Math.PI / 4); ctx.translate(-11, -10);
    ctx.rect(5, 7, 11, 6); // barrel
    ctx.rect(1, 9, 4, 2); // plunger rod
    ctx.rect(0, 6.5, 1.6, 7); // thumb rest
    ctx.fill();
    ctx.fillStyle = cut;
    for (const xx of [8, 10.5, 13]) ctx.fillRect(xx, 7, 0.8, 3);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(16, 10); ctx.lineTo(22, 10); ctx.stroke(); // needle
  } else if (id === 'saline') {
    // An IV bag with a cross on it and a drip line.
    ctx.roundRect(4, 1, 13, 13, 2.5);
    ctx.fill();
    ctx.fillStyle = cut;
    ctx.fillRect(9.5, 3.5, 2, 8);
    ctx.fillRect(6.5, 6.5, 8, 2);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(10.5, 14); ctx.lineTo(10.5, 17); ctx.quadraticCurveTo(10.5, 20, 15, 20); ctx.lineTo(20, 20); ctx.stroke();
  } else if (id === 'plate') {
    // A plate carrier: a shield-shaped plate with a seam across it.
    ctx.moveTo(4, 2); ctx.lineTo(18, 2); ctx.lineTo(18, 13); ctx.quadraticCurveTo(18, 18, 11, 20); ctx.quadraticCurveTo(4, 18, 4, 13); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = cut;
    ctx.fillRect(4, 8, 14, 1.6);
    ctx.fillRect(7, 4, 8, 1.2);
  } else if (id === 'sensor') {
    ctx.arc(11, 11, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath(); ctx.arc(11, 11, 10, -2.4, -0.7); ctx.stroke();
  } else if (id === 'doorcam') {
    ctx.rect(4, 6, 14, 10);
    ctx.fill();
    ctx.fillStyle = cut;
    ctx.beginPath(); ctx.arc(11, 11, 3, 0, Math.PI * 2); ctx.fill();
  } else if (id === 'barricade') {
    ctx.rect(2, 4, 18, 4);
    ctx.rect(2, 13, 18, 4);
    ctx.rect(5, 1, 3, 19);
    ctx.rect(14, 1, 3, 19);
    ctx.fill();
  } else if (id === 'alarm') {
    ctx.rect(6, 8, 10, 7);
    ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, 11.5); ctx.lineTo(22, 11.5); ctx.stroke();
    ctx.beginPath(); ctx.arc(11, 6, 5, -2.6, -0.5); ctx.stroke();
  } else {
    ctx.rect(3, 7, 12, 9);
    ctx.rect(15, 10, 6, 2.5);
    ctx.fill();
    ctx.beginPath(); ctx.moveTo(17, 6); ctx.lineTo(20, 3); ctx.moveTo(18, 8); ctx.lineTo(22, 7); ctx.stroke(); // "bang" lines
  }
  ctx.restore();
}

function lowAmmo(magazine: number): number {
  return Math.max(1, Math.floor(magazine / 4));
}

/** How to sketch each of the other guns side-on in a 100 x 26 box. */
interface IconSpec {
  from: number; to: number; // receiver/body, left to right
  barrel: number; // barrel end
  stock?: boolean;
  mag?: 'straight' | 'curved' | 'box' | 'tube';
  magX?: number;
  scope?: boolean;
  dot?: boolean; // small red-dot sight
  pump?: boolean;
  double?: boolean; // two barrels stacked
  pistol?: boolean; // handgun shape, centred
  cylinder?: boolean;
}

const ICONS: Partial<Record<WeaponId, IconSpec>> = {
  smg: { from: 18, to: 62, barrel: 78, stock: true, mag: 'straight', magX: 46, dot: true },
  pdw: { from: 10, to: 70, barrel: 80, mag: 'straight', magX: 18, dot: true },
  rifle: { from: 22, to: 70, barrel: 94, stock: true, mag: 'curved', magX: 44, dot: true },
  lmg: { from: 20, to: 72, barrel: 100, stock: true, mag: 'box', magX: 40 },
  dmr: { from: 22, to: 72, barrel: 98, stock: true, mag: 'straight', magX: 46, scope: true },
  shotgun: { from: 20, to: 50, barrel: 98, stock: true, mag: 'tube', pump: true },
  slug: { from: 20, to: 50, barrel: 98, stock: true, mag: 'tube', pump: true, scope: true },
  doublebarrel: { from: 22, to: 46, barrel: 96, stock: true, double: true },
  spas12: { from: 20, to: 54, barrel: 96, stock: true, mag: 'tube', pump: true, dot: true },
  pistol: { from: 30, to: 70, barrel: 70, pistol: true },
  revolver: { from: 30, to: 78, barrel: 78, pistol: true, cylinder: true },
  machinepistol: { from: 30, to: 70, barrel: 72, pistol: true, mag: 'straight', magX: 36 },
};

function drawSpecIcon(ctx: Ctx, g: IconSpec): void {
  ctx.beginPath();
  if (g.pistol) {
    ctx.rect(g.from, 8, g.to - g.from, 6); // slide
    ctx.moveTo(g.from + 2, 14); ctx.lineTo(g.from + 12, 14); ctx.lineTo(g.from + 9, 24); ctx.lineTo(g.from, 24); ctx.closePath(); // grip
    if (g.cylinder) ctx.rect(g.from + 10, 6, 14, 10);
    if (g.mag) ctx.rect(g.from + 2, 24, 7, 2);
    ctx.fill();
    return;
  }
  ctx.rect(g.from, 9, g.to - g.from, 7); // body
  ctx.rect(g.to, g.double ? 8.5 : 10.5, g.barrel - g.to, g.double ? 3 : 2.5); // barrel
  if (g.double) ctx.rect(g.to, 12.5, g.barrel - g.to, 3);
  if (g.stock) { ctx.moveTo(g.from, 10); ctx.lineTo(0, 12); ctx.lineTo(0, 20); ctx.lineTo(g.from, 16); ctx.closePath(); }
  ctx.moveTo(g.from + 8, 16); ctx.lineTo(g.from + 15, 16); ctx.lineTo(g.from + 12, 23); ctx.lineTo(g.from + 6, 23); ctx.closePath(); // grip
  const mx = g.magX ?? g.to - 12;
  if (g.mag === 'straight') ctx.rect(mx, 16, 6, 9);
  if (g.mag === 'box') ctx.rect(mx, 16, 14, 8);
  if (g.mag === 'curved') { ctx.moveTo(mx, 16); ctx.lineTo(mx + 7, 16); ctx.quadraticCurveTo(mx + 10, 21, mx + 13, 25); ctx.lineTo(mx + 7, 26); ctx.quadraticCurveTo(mx + 4, 21, mx, 16); ctx.closePath(); }
  if (g.mag === 'tube') ctx.rect(g.to, 14, (g.barrel - g.to) * 0.75, 2.5);
  if (g.pump) ctx.rect(g.to + 6, 13, 18, 5);
  if (g.scope) { ctx.rect(g.from + 8, 3, 24, 4); ctx.rect(g.from + 14, 7, 3, 2); ctx.rect(g.from + 24, 7, 3, 2); }
  if (g.dot) ctx.rect(g.from + 14, 5, 8, 4);
  ctx.fill();
}

/** Side-on gun silhouettes for the slots, drawn from simple shapes. */
export function drawGunIcon(ctx: Ctx, weapon: WeaponId, x: number, y: number, w: number, h: number, color = TEXT): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w / 100, h / 26);
  ctx.fillStyle = color;
  const spec = ICONS[weapon];
  if (spec) { drawSpecIcon(ctx, spec); ctx.restore(); return; }
  ctx.beginPath();
  if (weapon === 'shield') {
    // Riot shield: a tall slab with a viewport, pistol poking out beside it.
    ctx.roundRect(22, 0, 30, 26, 3);
    ctx.rect(56, 9, 22, 5); ctx.rect(57, 14, 6, 9);
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath(); ctx.roundRect(27, 4, 20, 6, 2); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  } else if (weapon === 'crossbow') {
    // Crossbow: stock, rail, limbs at the front, bolt sticking out.
    ctx.moveTo(0, 12); ctx.lineTo(20, 11); ctx.lineTo(20, 17); ctx.lineTo(0, 20); ctx.closePath();
    ctx.rect(20, 10, 60, 4);
    ctx.moveTo(30, 14); ctx.lineTo(37, 14); ctx.lineTo(34, 22); ctx.lineTo(28, 22); ctx.closePath();
    ctx.rect(74, 1, 4, 24);
    ctx.rect(34, 8.5, 64, 1.6);
    ctx.fill();
  } else if (weapon === 'knives') {
    // Two throwing knives.
    for (const y of [5, 15]) {
      ctx.rect(14, y, 22, 5);
      ctx.moveTo(36, y - 1); ctx.lineTo(76, y + 1); ctx.lineTo(90, y + 2.5); ctx.lineTo(76, y + 4.5); ctx.lineTo(36, y + 6); ctx.closePath();
    }
    ctx.fill();
  } else if (weapon === 'marksman') {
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

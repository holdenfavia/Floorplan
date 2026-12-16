/** Weapon attachments: an optic, a muzzle device and a magazine upgrade per gun.
 *  Each one changes a few of the gun's tuning numbers (see weapons.ts). Every option has a cost,
 *  so nothing is a straight upgrade. Edit the numbers in ATTACHMENT_LIST to tune them. */

import { WEAPONS, type Weapon, type WeaponId } from './weapons';

export type AttachSlot = 'optic' | 'muzzle' | 'mag';
export type AttachmentId =
  | 'reddot' | 'scope' // optics
  | 'suppressor' | 'compensator' // muzzle
  | 'extmag' | 'fastmag'; // magazine

export interface AttachmentInfo {
  id: AttachmentId;
  name: string;
  slot: AttachSlot;
  blurb: string; // one line shown in the loadout picker
  /** Turns the plain gun into the gun with this attached. */
  apply: (w: Weapon) => Weapon;
  /** Some guns can't take it (e.g. no extended magazine on a double barrel). */
  fits?: (w: Weapon) => boolean;
}

const shells = (w: Weapon) => w.reloadStyle === 'shells';
const r2 = (n: number) => Math.round(n * 100) / 100;

export const ATTACHMENT_LIST: AttachmentInfo[] = [
  {
    id: 'reddot', name: 'Red dot', slot: 'optic',
    blurb: 'Tighter shots and a stronger lock-on. Barely slows you down.',
    apply: (w) => ({ ...w, baseSpreadDeg: r2(w.baseSpreadDeg * 0.85), assistStrength: r2(Math.min(1, w.assistStrength + 0.08)), equipTime: r2(w.equipTime + 0.05) }),
  },
  {
    id: 'scope', name: '3× scope', slot: 'optic',
    blurb: 'Much tighter when settled and further range. Slower to settle and to bring up; worse on the move.',
    fits: (w) => w.slot === 'primary' && !w.pellets,
    apply: (w) => ({
      ...w, baseSpreadDeg: r2(w.baseSpreadDeg * 0.55), steadySpreadMultiplier: r2(w.steadySpreadMultiplier * 0.8),
      maxRange: Math.round(w.maxRange * 1.15), settleTime: r2(w.settleTime * 1.3), moveInstability: r2(Math.min(1, w.moveInstability * 1.2)),
      equipTime: r2(w.equipTime + 0.25), assistConeDeg: r2(w.assistConeDeg * 0.7),
    }),
  },
  {
    id: 'suppressor', name: 'Suppressor', slot: 'muzzle',
    blurb: 'Enemies only hear and see your shots when they are close. Less range and damage far away.',
    apply: (w) => ({
      ...w, suppressed: true, recoilKickDeg: r2(w.recoilKickDeg * 0.9),
      maxRange: Math.round(w.maxRange * 0.85),
      falloffStart: Math.round((w.falloffStart ?? w.maxRange) * 0.75), falloffMinMultiplier: r2(Math.min(w.falloffMinMultiplier ?? 1, 0.8)),
      barrelLength: (w.barrelLength ?? 16) + 8,
    }),
  },
  {
    id: 'compensator', name: 'Compensator', slot: 'muzzle',
    blurb: 'Much less kick and wobble when you shoot. Louder: more spread right after you move.',
    fits: (w) => !w.pellets,
    apply: (w) => ({
      ...w, recoilKickDeg: r2(w.recoilKickDeg * 0.6), shotInstability: r2(w.shotInstability * 0.75),
      moveInstability: r2(Math.min(1, w.moveInstability * 1.1)), barrelLength: (w.barrelLength ?? 16) + 4,
    }),
  },
  {
    id: 'extmag', name: 'Extended mag', slot: 'mag',
    blurb: 'Half again as many rounds (shotguns: 2 more shells). Slower reload and a little heavier.',
    fits: (w) => !w.bothBarrels && w.id !== 'revolver',
    apply: (w) => ({
      ...w,
      magazineSize: shells(w) ? w.magazineSize + 2 : Math.max(w.magazineSize + 2, Math.round(w.magazineSize * 1.5)),
      reloadTime: shells(w) ? w.reloadTime : r2(w.reloadTime * 1.2),
      moveSpeedMultiplier: r2((w.moveSpeedMultiplier ?? 1) - 0.03), equipTime: r2(w.equipTime + 0.1),
    }),
  },
  {
    id: 'fastmag', name: 'Fast mag', slot: 'mag',
    blurb: 'Reloads about 30% faster (shotguns: shells go in quicker). Fewer rounds per magazine.',
    fits: (w) => !w.bothBarrels,
    apply: (w) => ({
      ...w,
      magazineSize: shells(w) || w.id === 'revolver' ? w.magazineSize : Math.max(2, Math.round(w.magazineSize * 0.8)),
      reloadTime: r2(w.reloadTime * 0.7), emptyReloadExtra: w.emptyReloadExtra ? r2(w.emptyReloadExtra * 0.7) : undefined,
      reloadStart: w.reloadStart ? r2(w.reloadStart * 0.7) : undefined,
    }),
  },
];

export const ATTACHMENTS = Object.fromEntries(ATTACHMENT_LIST.map((a) => [a.id, a])) as Record<AttachmentId, AttachmentInfo>;
export const ATTACH_SLOTS: { slot: AttachSlot; label: string }[] = [
  { slot: 'optic', label: 'Optic' },
  { slot: 'muzzle', label: 'Muzzle' },
  { slot: 'mag', label: 'Magazine' },
];

/** What is on one gun: [optic, muzzle, magazine]. '' = nothing in that slot. */
export type Attach = [AttachmentId | '', AttachmentId | '', AttachmentId | ''];
export const NO_ATTACH: Attach = ['', '', ''];
/** Attachments for the two guns you carry: [main gun, pistol]. */
export type LoadoutAttach = [Attach, Attach];

const SLOT_INDEX: Record<AttachSlot, number> = { optic: 0, muzzle: 1, mag: 2 };
export const slotIndex = (s: AttachSlot) => SLOT_INDEX[s];

/** Every attachment that fits this gun in this slot. */
export function attachmentsFor(w: Weapon, slot: AttachSlot): AttachmentInfo[] {
  return ATTACHMENT_LIST.filter((a) => a.slot === slot && !w.noAttachments && (a.fits?.(w) ?? true));
}

/** Turns anything (e.g. a message from a browser) into a valid set for this gun. */
export function cleanAttach(gun: WeaponId, raw: unknown): Attach {
  const w = WEAPONS[gun];
  const out: Attach = ['', '', ''];
  if (!w || !Array.isArray(raw)) return out;
  for (const { slot } of ATTACH_SLOTS) {
    const a = ATTACHMENTS[raw[SLOT_INDEX[slot]] as AttachmentId];
    if (a && a.slot === slot && !w.noAttachments && (a.fits?.(w) ?? true)) out[SLOT_INDEX[slot]] = a.id;
  }
  return out;
}

const cache = new Map<string, Weapon>();
/** The gun with its attachments on. The same set always returns the same object. */
export function withAttach(w: Weapon, attach?: Attach | null): Weapon {
  if (!attach || (!attach[0] && !attach[1] && !attach[2])) return w;
  const key = `${w.id}|${attach.join('|')}`;
  let out = cache.get(key);
  if (!out) {
    out = w;
    for (const id of attach) if (id && !w.noAttachments && (ATTACHMENTS[id].fits?.(w) ?? true)) out = ATTACHMENTS[id].apply(out);
    cache.set(key, out);
  }
  return out;
}

/** How far (world units) an enemy can hear a suppressed shot or see its tracer. A house is about 1000 across. */
export const SUPPRESSED_RANGE = 450;

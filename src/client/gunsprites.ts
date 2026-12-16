import type { WeaponId } from '../sim/weapons';

/** Detailed side-on gun drawings for the loadout screen, muzzle to the right.
 *  Everything is drawn from shapes in code (no image files), in the menu's ink colour, with three tones:
 *  metal (solid ink), polymer (slightly lighter) and wood (lighter still). "cut" lines are drawn in the
 *  paper colour to carve details into the silhouette: vents, seams, serrations, screws.
 *
 *  Each gun lives in its own box (w x h units). drawGunSprite fits that box into the space it is given. */

type Ctx = CanvasRenderingContext2D;
type Tone = 'metal' | 'poly' | 'wood' | 'cut' | 'hi';
type Pt = [number, number];

class Pen {
  constructor(private readonly ctx: Ctx, private readonly ink: string, private readonly paper: string) {}

  private style(t: Tone): void {
    const c = this.ctx;
    c.globalAlpha = t === 'metal' ? 1 : t === 'poly' ? 0.82 : t === 'wood' ? 0.6 : t === 'hi' ? 0.3 : 1;
    c.fillStyle = c.strokeStyle = t === 'cut' || t === 'hi' ? this.paper : this.ink;
  }

  poly(pts: Pt[], t: Tone = 'metal'): void {
    const c = this.ctx;
    this.style(t);
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (const [x, y] of pts.slice(1)) c.lineTo(x, y);
    c.closePath();
    c.fill();
  }

  rect(x: number, y: number, w: number, h: number, t: Tone = 'metal', r = 0): void {
    const c = this.ctx;
    this.style(t);
    c.beginPath();
    if (r) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h);
    c.fill();
  }

  circle(x: number, y: number, r: number, t: Tone = 'metal'): void {
    const c = this.ctx;
    this.style(t);
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }

  /** An open line (e.g. a seam or a trigger guard). */
  line(pts: Pt[], t: Tone = 'cut', width = 1): void {
    const c = this.ctx;
    this.style(t);
    c.lineWidth = width;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (const [x, y] of pts.slice(1)) c.lineTo(x, y);
    c.stroke();
  }

  /** A smooth open curve through a quadratic control point. */
  curve(a: Pt, ctrl: Pt, b: Pt, t: Tone = 'metal', width = 2): void {
    const c = this.ctx;
    this.style(t);
    c.lineWidth = width;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(a[0], a[1]);
    c.quadraticCurveTo(ctrl[0], ctrl[1], b[0], b[1]);
    c.stroke();
  }

  /** A row of evenly spaced slots (vents, serrations, grip texture). */
  slots(x: number, y: number, w: number, h: number, n: number, gap: number, t: Tone = 'cut', r = 0): void {
    for (let i = 0; i < n; i++) this.rect(x + i * (w + gap), y, w, h, t, r);
  }

  /** Picatinny rail: a bar with evenly spaced notches. */
  rail(x: number, y: number, w: number, t: Tone = 'metal'): void {
    this.rect(x, y, w, 4, t);
    for (let i = x + 2; i < x + w - 2; i += 4) this.rect(i, y, 1.6, 1.8, 'cut');
  }

  /** Trigger guard loop and trigger blade. */
  trigger(x: number, y: number, w = 16, h = 11): void {
    this.line([[x, y], [x, y + h - 3], [x + 3, y + h], [x + w, y + h], [x + w, y]], 'metal', 2.2);
    this.curve([x + w * 0.45, y], [x + w * 0.62, y + h * 0.4], [x + w * 0.5, y + h * 0.78], 'metal', 2);
  }

  /** Red-dot sight on a mount. */
  redDot(x: number, y: number): void {
    this.rect(x + 3, y + 10, 18, 4);
    this.rect(x, y, 24, 11, 'metal', 2.5);
    this.rect(x + 2, y + 2.5, 3, 6, 'hi', 1);
    this.rect(x + 9, y - 2.5, 6, 3);
  }

  /** Telescopic sight: tube, eyepiece, objective bell, turrets, and rings reaching down to `base`
   *  (the top of the rail or receiver it is mounted on). */
  scope(x: number, y: number, len: number, base = y + 17): void {
    const mid = y + 5;
    this.poly([[x, mid - 6], [x + 14, mid - 4], [x + 14, mid + 4], [x, mid + 6]]); // eyepiece
    this.rect(x + 14, mid - 3.5, len - 40, 7);
    this.poly([[x + len - 26, mid - 3.5], [x + len - 12, mid - 8], [x + len, mid - 8], [x + len, mid + 8], [x + len - 12, mid + 8], [x + len - 26, mid + 3.5]]); // bell
    this.rect(x + len * 0.42, mid - 11, 9, 7, 'metal', 1); // elevation turret
    this.slots(x + len * 0.42 + 1, mid - 10, 1.2, 5, 4, 0.9);
    this.rect(x + 2, mid - 5, 2, 10, 'hi');
    this.rect(x + len - 3, mid - 7, 2, 14, 'hi');
    const ring = Math.max(2, base - (mid + 3) + 0.5);
    this.rect(x + 22, mid + 3, 7, ring); // rings
    this.rect(x + len - 40, mid + 3, 7, ring);
  }
}

interface Sprite { w: number; h: number; draw: (p: Pen) => void }

const SPRITES: Record<WeaponId, Sprite> = {
  // ---------------------------------------------------------------- rifles
  carbine: { w: 250, h: 92, draw: (p) => {
    // Collapsible stock on a buffer tube
    p.rect(40, 34, 34, 8, 'metal', 2);
    p.poly([[6, 28], [44, 30], [48, 33], [48, 46], [34, 48], [16, 60], [6, 62]], 'poly');
    p.rect(6, 28, 4, 34, 'metal');
    p.slots(18, 36, 4, 8, 3, 3);
    // Upper and lower receiver
    p.rect(72, 27, 62, 14);
    p.poly([[72, 41], [134, 41], [134, 50], [124, 50], [120, 55], [92, 55], [88, 50], [72, 50]]);
    p.rect(100, 30, 18, 6, 'cut', 1); // ejection port
    p.circle(124, 34, 2.2, 'cut'); // forward assist
    p.line([[72, 41], [134, 41]], 'hi', 1);
    p.circle(80, 46, 1.4, 'cut'); p.circle(112, 46, 1.4, 'cut'); // takedown pins
    // Grip, trigger, magazine
    p.poly([[82, 50], [96, 50], [91, 80], [77, 80], [76, 72]], 'poly');
    p.slots(82, 58, 8, 1.4, 1, 0, 'cut');
    p.slots(81, 62, 8, 1.4, 1, 0, 'cut');
    p.slots(80, 66, 8, 1.4, 1, 0, 'cut');
    p.trigger(96, 50, 18, 12);
    p.poly([[118, 50], [134, 50], [140, 84], [124, 88]]);
    p.line([[120, 62], [135, 60]], 'hi');
    // Free-float handguard with slots
    p.rect(134, 27, 70, 19, 'poly', 2);
    for (let i = 0; i < 6; i++) p.rect(140 + i * 10, 35, 7, 4, 'cut', 2);
    // Barrel, muzzle device
    p.rect(204, 33, 22, 5);
    p.rect(226, 31, 16, 9, 'metal', 1);
    p.slots(229, 31, 2, 3, 3, 3);
    // Top rail, sights
    p.rail(72, 23, 132);
    p.redDot(94, 9);
    p.poly([[196, 23], [204, 23], [203, 14], [199, 14]]); // folding front sight
  } },

  marksman: { w: 290, h: 80, draw: (p) => {
    // Bolt-action rifle: one-piece stock, long free barrel, scope
    p.poly([[4, 34], [40, 36], [80, 40], [200, 42], [204, 50], [120, 52], [108, 52], [100, 62], [86, 62], [82, 52], [62, 52], [14, 66], [4, 66]], 'wood');
    p.rect(4, 34, 5, 32, 'metal'); // recoil pad
    p.line([[24, 44], [60, 42]], 'hi', 1.2); // comb line
    p.rect(74, 32, 70, 10); // receiver
    p.rect(98, 34, 18, 5, 'cut', 1);
    p.line([[100, 42], [92, 52]], 'metal', 2.6); // bolt handle
    p.circle(91, 53, 4);
    p.trigger(106, 52, 15, 10);
    p.rect(124, 51, 15, 8, 'metal', 1); // short box magazine, ahead of the trigger guard
    p.poly([[144, 33], [214, 35], [270, 36], [270, 40], [214, 41], [144, 42]]); // tapered barrel
    p.rect(266, 34, 12, 8, 'metal', 1); // muzzle brake
    p.slots(268, 34, 1.6, 3, 3, 2);
    p.scope(70, 12, 104, 32);
    p.circle(186, 46, 1.6, 'cut'); // sling stud
  } },

  smg: { w: 210, h: 92, draw: (p) => {
    // Retracting wire stock
    p.rect(6, 26, 5, 30, 'metal', 2);
    p.rect(10, 29, 56, 3);
    p.rect(10, 48, 56, 3);
    // Receiver tube
    p.rect(62, 26, 82, 16, 'metal', 3);
    p.rect(98, 29, 16, 6, 'cut', 1);
    // Lower (the stock struts lock into its back), grip, trigger
    p.poly([[62, 42], [120, 42], [120, 52], [62, 52]], 'poly');
    p.poly([[74, 50], [90, 50], [84, 80], [70, 80], [70, 70]], 'poly');
    p.slots(75, 60, 9, 1.4, 1, 0); p.slots(74, 64, 9, 1.4, 1, 0); p.slots(73, 68, 9, 1.4, 1, 0);
    p.trigger(90, 50, 16, 11);
    // Curved magazine
    p.poly([[118, 42], [130, 42], [136, 64], [142, 84], [130, 87], [124, 64]]);
    // Ribbed handguard around the barrel, barrel, front sight hood
    p.rect(140, 25, 28, 18, 'poly', 5);
    p.slots(144, 29, 2, 10, 6, 2.5);
    p.rect(166, 30.5, 20, 7);
    p.rect(184, 29, 12, 9, 'metal', 1);
    p.poly([[174, 31], [184, 31], [184, 22], [178, 20], [174, 22]]); // front sight hood, standing on the barrel
    p.circle(179, 25, 2, 'cut');
    p.rail(66, 22, 60);
    p.redDot(80, 8);
  } },

  pdw: { w: 210, h: 90, draw: (p) => {
    // Bullpup: magazine behind the grip, smooth polymer shell
    p.poly([[6, 30], [20, 26], [168, 26], [176, 32], [176, 50], [150, 52], [138, 58], [120, 58], [110, 52], [30, 56], [10, 60], [6, 56]], 'poly');
    p.poly([[118, 40], [138, 40], [132, 52], [116, 52]], 'cut'); // trigger opening
    p.poly([[110, 52], [124, 52], [116, 80], [102, 80], [104, 66]], 'poly'); // grip
    p.slots(106, 62, 8, 1.4, 1, 0); p.slots(105, 66, 8, 1.4, 1, 0); p.slots(104, 70, 8, 1.4, 1, 0);
    p.curve([128, 42], [131, 47], [127, 51], 'metal', 2);
    p.poly([[50, 54], [74, 53], [78, 82], [54, 84]]); // magazine behind grip
    p.line([[56, 62], [75, 61]], 'hi');
    p.rect(8, 32, 3, 24, 'metal'); // butt pad
    p.slots(30, 34, 14, 2, 4, 4, 'hi', 1);
    p.line([[20, 44], [160, 44]], 'hi');
    p.rect(176, 33, 18, 6); // barrel
    p.rect(194, 31, 10, 10, 'metal', 1);
    p.rail(36, 22, 120);
    p.redDot(70, 8);
    p.poly([[148, 52], [160, 52], [158, 64], [150, 64]], 'poly'); // hand stop
  } },

  rifle: { w: 260, h: 94, draw: (p) => {
    // Fixed stock rifle with a gas tube over the barrel and a long curved magazine
    p.poly([[6, 30], [24, 30], [70, 36], [70, 50], [40, 52], [8, 66], [6, 66]], 'wood');
    p.rect(6, 30, 4, 36);
    p.poly([[70, 30], [150, 30], [150, 50], [70, 50]]);
    p.line([[74, 30], [146, 30]], 'hi');
    p.rect(108, 33, 26, 6, 'cut', 1); // ejection port
    p.line([[112, 36], [148, 36]], 'metal', 2.6);
    p.circle(146, 36, 2.8); // charging handle
    p.circle(80, 44, 1.6, 'cut');
    // Grip, trigger, fire selector
    p.poly([[80, 50], [94, 50], [86, 80], [72, 80], [74, 66]], 'wood');
    p.trigger(94, 50, 16, 11);
    p.line([[80, 34], [102, 40]], 'cut', 1.6);
    // Long curved magazine
    p.poly([[120, 50], [138, 50], [146, 70], [158, 88], [142, 92], [132, 72]]);
    p.slots(124, 58, 12, 1.4, 1, 0, 'hi');
    // Handguard, gas block, gas tube, barrel, front sight, brake
    p.rect(150, 22, 54, 6, 'metal', 2); // gas tube
    p.rect(150, 30, 52, 18, 'wood', 3);
    p.slots(158, 34, 8, 3, 4, 3, 'cut', 1);
    p.rect(202, 22, 8, 16);
    p.rect(202, 33, 40, 5);
    p.poly([[226, 33], [234, 33], [233, 18], [228, 18]]); // front sight post
    p.rect(242, 31, 14, 9, 'metal', 1);
    p.slots(245, 31, 2, 3, 3, 2);
    p.rect(136, 21, 16, 10, 'metal', 1); // rear sight block: joins receiver and gas tube
    p.poly([[138, 21], [150, 21], [148, 17], [140, 17]]); // rear sight leaf
  } },

  lmg: { w: 290, h: 96, draw: (p) => {
    // Belt/box-fed light machine gun: carry handle, perforated barrel shroud, folded bipod
    p.poly([[6, 30], [34, 32], [76, 34], [76, 52], [40, 54], [14, 64], [6, 64]], 'poly');
    p.rect(6, 30, 5, 34);
    p.poly([[40, 54], [56, 52], [54, 66], [46, 66]], 'poly'); // monopod/rear grip
    p.rect(76, 26, 90, 26); // receiver
    p.line([[80, 34], [162, 34]], 'hi');
    p.rect(96, 26, 50, 4, 'cut');
    p.rect(102, 37, 20, 8, 'cut', 1); // feed cover seam
    p.circle(152, 44, 2, 'cut');
    // Carry handle
    p.line([[120, 26], [124, 12], [156, 12], [160, 26]], 'metal', 3.2);
    // Grip and trigger
    p.poly([[86, 52], [100, 52], [93, 82], [79, 82], [80, 70]], 'poly');
    p.trigger(100, 52, 16, 11);
    // Box magazine with ribs
    p.rect(118, 52, 40, 30, 'poly', 3);
    p.slots(122, 56, 2, 22, 7, 3, 'cut', 1);
    // Barrel shroud with holes
    p.rect(166, 28, 70, 18, 'metal', 3);
    for (let i = 0; i < 8; i++) p.circle(173 + i * 8.5, 37, 2.4, 'cut');
    p.rect(236, 32, 40, 7); // barrel
    p.rect(272, 30, 14, 11, 'metal', 1);
    p.slots(275, 30, 2, 4, 3, 2);
    p.poly([[250, 32], [258, 32], [257, 20], [252, 20]]); // front sight
    // Folded bipod under the shroud
    p.rect(226, 44, 10, 8); // bipod hinge
    p.line([[230, 50], [180, 50]], 'metal', 3);
    p.line([[230, 54], [184, 54]], 'metal', 3);
    p.rect(176, 48, 6, 4, 'metal', 1); p.rect(180, 52, 6, 4, 'metal', 1); // feet
  } },

  dmr: { w: 286, h: 92, draw: (p) => {
    // Semi-auto precision rifle: adjustable stock, long rail, scope, 20-round mag
    p.rect(44, 34, 32, 9, 'metal', 2);
    p.poly([[6, 24], [20, 24], [24, 30], [46, 32], [48, 48], [36, 50], [20, 62], [6, 64]], 'poly');
    p.rect(14, 24, 18, 8, 'poly', 2); // cheek riser
    p.rect(6, 24, 4, 40);
    p.rect(74, 27, 68, 15);
    p.poly([[74, 42], [142, 42], [142, 52], [130, 52], [126, 57], [96, 57], [92, 52], [74, 52]]);
    p.rect(104, 30, 20, 6, 'cut', 1);
    p.circle(132, 35, 2.2, 'cut');
    p.circle(82, 47, 1.4, 'cut'); p.circle(118, 47, 1.4, 'cut');
    p.poly([[84, 52], [98, 52], [93, 82], [79, 82], [78, 74]], 'poly');
    p.trigger(98, 52, 18, 12);
    p.poly([[122, 52], [140, 52], [142, 80], [124, 81]]); // straight mag
    p.line([[124, 62], [141, 62]], 'hi');
    p.rect(142, 27, 88, 19, 'poly', 2);
    for (let i = 0; i < 8; i++) p.rect(148 + i * 10, 35, 7, 4, 'cut', 2);
    p.rect(230, 33, 38, 5);
    p.rect(264, 31, 16, 9, 'metal', 1);
    p.slots(267, 31, 2, 3, 3, 3);
    p.rail(74, 23, 156);
    p.scope(72, 2, 96, 23);
  } },

  // ---------------------------------------------------------------- shotguns
  shotgun: { w: 270, h: 80, draw: (p) => {
    // Pump-action: wooden stock and forend, tube magazine under the barrel
    p.poly([[4, 28], [30, 30], [74, 36], [84, 34], [84, 48], [74, 50], [62, 52], [14, 62], [4, 62]], 'wood');
    p.rect(4, 28, 5, 34);
    p.rect(84, 30, 54, 20, 'metal', 2); // receiver
    p.rect(100, 34, 22, 6, 'cut', 1);
    p.line([[88, 30], [134, 30]], 'hi');
    p.trigger(92, 50, 16, 11);
    p.rect(138, 31, 120, 6); // barrel
    p.rect(138, 39, 96, 6, 'metal', 2); // tube magazine
    p.rect(234, 38, 6, 8, 'metal', 1); // mag cap
    p.rect(150, 37, 46, 12, 'wood', 4); // pump
    p.slots(154, 39, 2, 8, 8, 3, 'cut', 1);
    p.circle(254, 29.5, 1.8); // bead sight
    p.line([[140, 31], [256, 31]], 'hi');
  } },

  slug: { w: 270, h: 84, draw: (p) => {
    // Slug gun: synthetic stock with pistol grip, rifled barrel, cantilever scope mount
    p.poly([[4, 32], [30, 33], [74, 38], [84, 36], [84, 50], [76, 52], [70, 64], [58, 64], [62, 54], [14, 66], [4, 66]], 'poly');
    p.rect(4, 32, 5, 34);
    p.rect(84, 34, 54, 20, 'metal', 2);
    p.rect(100, 38, 22, 6, 'cut', 1);
    p.trigger(92, 54, 16, 11);
    p.rect(138, 35, 120, 6);
    p.rect(138, 43, 92, 6, 'metal', 2);
    p.rect(230, 42, 6, 8, 'metal', 1);
    p.rect(150, 41, 44, 12, 'poly', 4);
    p.slots(154, 43, 2, 8, 8, 3, 'cut', 1);
    p.rect(112, 30, 58, 5); // cantilever mount
    p.scope(94, 12, 88, 30);
    p.line([[150, 35], [256, 35]], 'hi');
  } },

  doublebarrel: { w: 270, h: 80, draw: (p) => {
    // Over-and-under break action: two stacked barrels, wooden stock and forend
    p.poly([[4, 28], [36, 30], [82, 36], [92, 34], [92, 50], [80, 52], [66, 52], [14, 64], [4, 64]], 'wood');
    p.rect(4, 28, 5, 36);
    p.poly([[92, 30], [134, 30], [136, 52], [92, 52]]); // action
    p.curve([104, 36], [118, 42], [130, 38], 'cut', 1.2); // engraving
    p.curve([104, 44], [116, 48], [128, 45], 'cut', 1.2);
    p.circle(126, 46, 2.4, 'cut'); // hinge pin
    p.line([[92, 30], [82, 26]], 'metal', 3); // top lever
    p.trigger(96, 52, 16, 11);
    p.rect(136, 30, 122, 8, 'metal', 1);
    p.rect(136, 39, 122, 8, 'metal', 1);
    p.line([[136, 38.5], [258, 38.5]], 'cut', 1);
    p.rect(140, 42, 54, 12, 'wood', 4); // forend
    p.rect(136, 28, 122, 2, 'hi'); // vent rib
    p.circle(255, 28, 1.6);
  } },

  spas12: { w: 266, h: 92, draw: (p) => {
    // Combat shotgun: top-folding stock with butt hook, pistol grip, perforated heat shield
    p.line([[88, 30], [16, 24], [10, 28], [10, 36], [16, 34], [88, 38]], 'metal', 3);
    p.curve([10, 36], [2, 44], [10, 52], 'metal', 3); // butt hook
    p.poly([[86, 28], [150, 28], [150, 52], [86, 52]]);
    p.rect(100, 32, 24, 7, 'cut', 1);
    p.circle(140, 44, 2, 'cut');
    p.line([[90, 28], [146, 28]], 'hi');
    p.poly([[94, 52], [108, 52], [102, 82], [88, 82], [88, 72]], 'poly');
    p.slots(93, 60, 9, 1.4, 1, 0); p.slots(92, 64, 9, 1.4, 1, 0); p.slots(91, 68, 9, 1.4, 1, 0);
    p.trigger(108, 52, 16, 11);
    p.rect(150, 26, 96, 13, 'metal', 2); // heat shield
    for (let i = 0; i < 9; i++) p.circle(158 + i * 9.5, 32.5, 2.3, 'cut');
    p.rect(246, 29, 12, 7);
    p.rect(150, 41, 82, 7, 'metal', 2); // tube
    p.rect(156, 39, 50, 14, 'poly', 4); // forend
    p.slots(160, 42, 2, 8, 9, 3, 'cut', 1);
    p.rect(230, 40, 6, 9, 'metal', 1); // magazine tube cap
    p.poly([[132, 28], [146, 28], [144, 22], [134, 22]]); // rear aperture sight
    p.rect(250, 23, 4, 6); // front sight on the barrel
  } },

  // ---------------------------------------------------------------- pistols
  pistol: { w: 130, h: 82, draw: (p) => {
    // Polymer striker pistol: slide with serrations, accessory rail, textured grip
    p.rect(10, 18, 108, 18, 'metal', 2.5); // slide
    p.slots(18, 21, 2, 12, 6, 2.2);
    p.rect(66, 22, 22, 6, 'cut', 1); // ejection port
    p.rect(112, 14, 4, 4); p.rect(16, 14, 6, 4); // sights
    p.line([[12, 34], [116, 34]], 'hi');
    p.poly([[14, 36], [116, 36], [116, 46], [74, 46], [70, 50], [44, 50], [38, 76], [14, 78], [12, 74], [20, 44]], 'poly'); // frame
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) p.rect(21 + c * 4 - r * 1.2, 52 + r * 5, 2, 2, 'cut');
    p.slots(84, 40, 5, 2, 4, 2, 'cut'); // rail
    p.trigger(44, 46, 26, 14);
  } },

  revolver: { w: 150, h: 84, draw: (p) => {
    // Double-action revolver: fluted cylinder, full-lug barrel, wooden grip
    p.poly([[24, 20], [52, 18], [52, 46], [62, 46], [60, 52], [30, 50], [22, 40]]); // frame
    p.poly([[26, 22], [20, 14], [15, 15], [20, 26]]); // hammer
    p.rect(48, 15, 38, 4); // top strap joining frame and barrel
    p.rect(50, 18, 34, 26, 'metal', 4); // cylinder
    p.slots(54, 22, 26, 3, 1, 0, 'cut', 1.5);
    p.slots(54, 30, 26, 3, 1, 0, 'cut', 1.5);
    p.slots(54, 38, 26, 3, 1, 0, 'cut', 1.5);
    p.rect(84, 15, 56, 15, 'metal', 1); // barrel
    p.rect(84, 30, 54, 8, 'metal', 2); // underlug
    p.rect(132, 10, 5, 5); // front sight
    p.line([[86, 24], [138, 24]], 'hi');
    p.poly([[22, 40], [34, 50], [36, 58], [28, 80], [12, 80], [10, 72], [18, 52]], 'wood'); // grip
    p.circle(24, 64, 2, 'cut');
    p.trigger(36, 50, 18, 12);
  } },

  machinepistol: { w: 140, h: 92, draw: (p) => {
    // Select-fire pistol: compensator, extended magazine, selector switch
    p.rect(14, 18, 96, 18, 'metal', 2.5);
    p.slots(20, 21, 2, 12, 5, 2.2);
    p.rect(64, 22, 20, 6, 'cut', 1);
    p.rect(110, 17, 20, 20, 'metal', 2); // compensator
    p.slots(114, 17, 3, 6, 3, 2.5, 'cut');
    p.rect(104, 14, 4, 4); p.rect(20, 14, 6, 4);
    p.poly([[18, 36], [108, 36], [108, 46], [74, 46], [70, 50], [46, 50], [40, 72], [16, 72], [24, 44]], 'poly');
    p.poly([[17, 71], [40, 71], [35.5, 89], [12.5, 89]]); // extended magazine, same slant as the grip
    p.line([[16.5, 80], [37, 80]], 'hi');
    p.rect(24, 40, 10, 4, 'cut', 2); // selector
    p.trigger(46, 46, 24, 14);
  } },

  // ---------------------------------------------------------------- new kit
  shield: { w: 200, h: 130, draw: (p) => {
    // Riot shield seen from the front: tall slab with a viewport, and the pistol that goes with it
    p.rect(14, 4, 92, 122, 'poly', 10);
    p.rect(22, 12, 76, 106, 'metal', 6);
    p.rect(32, 20, 56, 22, 'cut', 4); // viewport
    p.rect(34, 22, 52, 18, 'hi', 3);
    for (const y of [58, 74, 90]) p.rect(28, y, 64, 2, 'hi', 1); // ribs
    p.rect(14, 4, 92, 3, 'hi', 2);
    // Pistol beside it
    p.rect(118, 52, 74, 13, 'metal', 2);
    p.slots(123, 54, 2, 9, 4, 2);
    p.poly([[120, 65], [190, 65], [190, 72], [160, 72], [157, 75], [140, 75], [136, 98], [120, 99], [118, 96], [124, 72]], 'poly');
    p.trigger(140, 72, 18, 10);
  } },

  crossbow: { w: 260, h: 100, draw: (p) => {
    // Modern crossbow: skeleton stock, long rail with a bolt, limbs swept back at the front, scope
    p.poly([[4, 40], [60, 44], [70, 48], [70, 60], [50, 62], [20, 72], [4, 72]], 'poly'); // stock
    p.rect(18, 50, 26, 8, 'cut', 3); // skeleton cut-out
    p.rect(66, 44, 150, 10); // rail
    p.slots(80, 46, 3, 3, 14, 6, 'cut');
    p.poly([[86, 54], [120, 54], [116, 64], [104, 66], [98, 82], [84, 82], [88, 64]], 'poly'); // grip
    p.trigger(104, 62, 16, 11);
    p.rect(196, 34, 12, 34, 'metal', 2); // riser
    p.curve([202, 36], [230, 20], [214, 4], 'poly', 5); // limbs
    p.curve([202, 66], [230, 82], [214, 96], 'poly', 5);
    p.line([[214, 5], [96, 49], [214, 95]], 'metal', 1.2); // string drawn back
    p.rect(96, 47, 150, 3, 'metal', 1); // bolt
    p.poly([[246, 45], [256, 48.5], [246, 52]]); // broadhead
    p.poly([[96, 42], [112, 47], [96, 47]], 'wood'); // fletching
    p.scope(112, 18, 70, 44);
  } },

  knives: { w: 200, h: 110, draw: (p) => {
    // Three throwing knives, fanned out
    const knife = (y: number, tilt: number) => {
      p.poly([[12, y + 4 + tilt], [70, y + 1 + tilt * 0.6], [70, y + 15 - tilt * 0.6], [12, y + 12 - tilt]], 'poly'); // wrapped handle
      p.slots(20, y + 5, 3, 6, 6, 5, 'cut');
      p.circle(16, y + 8, 3, 'cut');
      p.poly([[70, y - 1], [150, y + 2], [192, y + 8], [150, y + 15], [70, y + 17]]); // blade
      p.line([[74, y + 8], [176, y + 8]], 'hi', 1.4);
    };
    knife(8, 2); knife(46, 0); knife(84, -2);
  } },
};

/** Draws `weapon` fitted inside (x, y, w, h), centred, keeping its shape. */
export function drawGunSprite(ctx: Ctx, weapon: WeaponId, x: number, y: number, w: number, h: number, ink: string, paper: string): void {
  const s = SPRITES[weapon];
  if (!s) return;
  const scale = Math.min(w / s.w, h / s.h);
  ctx.save();
  ctx.translate(x + (w - s.w * scale) / 2, y + (h - s.h * scale) / 2);
  ctx.scale(scale, scale);
  s.draw(new Pen(ctx, ink, paper));
  ctx.restore();
}

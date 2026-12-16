import type { WeaponId } from '../sim/weapons';

/** In-game guns seen from straight above, pointing along +x, drawn from shapes in code.
 *
 *  Player space: the gun's centre line is y = 2, +y is the shooter's right side (ejection ports,
 *  bolt handles), -y their left (the LMG's ammo box). x runs from the butt (about -4, at the
 *  shoulder) to `muzzle`, the point where the game spawns the bullet.
 *
 *  Each gun matches its side-on drawing on the loadout screen (gunsprites.ts): the carbine is
 *  an M4-type, the assault rifle an AK-type with wood, the SMG an MP5-type, the PDW a P90-type
 *  bullpup with its magazine on top, the LMG belt/box-fed with the box on the left, and so on.
 *
 *  Every shape gets a dark outline first (so guns read on any floor), then its fill, then a soft
 *  highlight down the middle of round parts (barrels, scopes) or a bevel on flat-topped parts. */

type Ctx = CanvasRenderingContext2D;

const CY = 2;
const WIDEN = 1.2;
const OUTLINE = '#0b0c0d';
const METAL = '#1c1d20';
const POLY = '#27292c';
const STEEL = '#45484d';
const SILVER = '#8c9096';
const WOOD = '#6b4529';
const WOOD_DARK = '#4e321e';
const OLIVE = '#3d4232';
const GLASS = '#6fa4d8';

type Shape =
  | { k: 'box'; x0: number; x1: number; y0: number; y1: number; c: string; r: number; shine: 'bevel' | 'tube' | 'none' }
  | { k: 'poly'; pts: [number, number][]; c: string }
  | { k: 'circle'; x: number; y: number; r: number; c: string };

/** Collects a gun's shapes, then draws them all with one shared outline underneath. */
class TopPen {
  private shapes: Shape[] = [];
  private details: Array<(ctx: Ctx) => void> = [];

  /** A part centred on the gun's line, from x0 to x1, `hw` wide on each side. */
  box(x0: number, x1: number, hw: number, c: string, r = 0.6, shine: 'bevel' | 'tube' | 'none' = 'bevel'): this {
    return this.boxAt(x0, x1, CY - hw, CY + hw, c, r, shine);
  }

  /** A round part (barrel, scope tube): highlight runs down its middle. */
  tube(x0: number, x1: number, hw: number, c = METAL): this {
    return this.box(x0, x1, hw, c, hw, 'tube');
  }

  /** A part off the centre line, from y0 to y1. */
  boxAt(x0: number, x1: number, y0: number, y1: number, c: string, r = 0.6, shine: 'bevel' | 'tube' | 'none' = 'bevel'): this {
    this.shapes.push({ k: 'box', x0, x1, y0, y1, c, r: Math.min(r, (y1 - y0) / 2, (x1 - x0) / 2), shine });
    return this;
  }

  /** A shape symmetric about the centre line: [x, half-width] pairs from the back to the front. */
  taper(profile: [number, number][], c: string): this {
    const top = profile.map(([x, hw]) => [x, CY - hw] as [number, number]);
    const bottom = profile.map(([x, hw]) => [x, CY + hw] as [number, number]).reverse();
    return this.poly([...top, ...bottom], c);
  }

  poly(pts: [number, number][], c: string): this {
    this.shapes.push({ k: 'poly', pts, c });
    return this;
  }

  circle(x: number, y: number, r: number, c: string): this {
    this.shapes.push({ k: 'circle', x, y, r, c });
    return this;
  }

  /** Drawn on top of all shapes, with no outline: slots, seams, lenses. */
  detail(fn: (ctx: Ctx) => void): this {
    this.details.push(fn);
    return this;
  }

  /** Thin dark cuts across the gun (vents, serrations, pump grooves). */
  cuts(x0: number, x1: number, step: number, hw: number, alpha = 0.45, width = 0.55): this {
    return this.detail((ctx) => {
      ctx.fillStyle = `rgba(0,0,0,${alpha})`;
      for (let x = x0; x <= x1 + 0.01; x += step) ctx.fillRect(x - width / 2, CY - hw, width, hw * 2);
    });
  }

  /** A row of small holes along the centre line (perforated shrouds, handguard slots). */
  holes(x0: number, x1: number, step: number, w: number, h: number, y = CY, c = 'rgba(0,0,0,0.6)'): this {
    return this.detail((ctx) => {
      ctx.fillStyle = c;
      for (let x = x0; x <= x1 + 0.01; x += step) {
        ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, Math.min(w, h) / 2); ctx.fill();
      }
    });
  }

  /** A sight lens seen from above: a thin glint across the tube at x. */
  lens(x: number, hw: number, c = GLASS): this {
    return this.detail((ctx) => {
      ctx.fillStyle = c;
      ctx.globalAlpha = 0.75;
      ctx.fillRect(x - 0.35, CY - hw, 0.7, hw * 2);
      ctx.globalAlpha = 1;
    });
  }

  draw(ctx: Ctx): void {
    const path = (s: Shape, grow: number) => {
      ctx.beginPath();
      if (s.k === 'box') ctx.roundRect(s.x0 - grow, s.y0 - grow, s.x1 - s.x0 + grow * 2, s.y1 - s.y0 + grow * 2, s.r + grow);
      else if (s.k === 'circle') ctx.arc(s.x, s.y, s.r + grow, 0, Math.PI * 2);
      else { ctx.moveTo(s.pts[0][0], s.pts[0][1]); for (const [x, y] of s.pts.slice(1)) ctx.lineTo(x, y); ctx.closePath(); }
    };
    // Outline pass: every shape grown a little, in near-black.
    ctx.fillStyle = OUTLINE;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.0;
    ctx.lineJoin = 'round';
    for (const s of this.shapes) {
      path(s, s.k === 'poly' ? 0 : 0.5);
      ctx.fill();
      if (s.k === 'poly') ctx.stroke();
    }
    // Fill pass, with shading.
    for (const s of this.shapes) {
      path(s, 0);
      ctx.fillStyle = s.c;
      ctx.fill();
      if (s.k === 'box' && s.shine !== 'none') {
        const h = s.y1 - s.y0, w = s.x1 - s.x0;
        if (s.shine === 'tube') {
          ctx.fillStyle = 'rgba(255,255,255,0.16)';
          ctx.fillRect(s.x0 + Math.min(0.4, w / 4), s.y0 + h * 0.3, Math.max(0, w - 0.8), h * 0.28);
        } else if (h > 1.6 && w > 1.6) {
          ctx.fillStyle = 'rgba(255,255,255,0.07)';
          ctx.beginPath(); ctx.roundRect(s.x0 + 0.5, s.y0 + 0.5, w - 1, h - 1, Math.max(0, s.r - 0.5)); ctx.fill();
          ctx.fillStyle = 'rgba(0,0,0,0.25)';
          ctx.fillRect(s.x0 + 0.4, s.y1 - 0.5, w - 0.8, 0.5);
        }
      } else if (s.k === 'poly' && (s.c === WOOD || s.c === WOOD_DARK)) {
        // Wood grain: faint streaks along the stock.
        ctx.save(); ctx.clip();
        ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 0.35;
        const xs = s.pts.map((p) => p[0]);
        const a = Math.min(...xs), b = Math.max(...xs);
        for (const dy of [-1.3, -0.4, 0.6, 1.5]) {
          ctx.beginPath(); ctx.moveTo(a, CY + dy); ctx.quadraticCurveTo((a + b) / 2, CY + dy + 0.5, b, CY + dy - 0.2); ctx.stroke();
        }
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(a, CY - 0.9, b - a, 0.7);
        ctx.restore();
      } else if (s.k === 'circle') {
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.beginPath(); ctx.arc(s.x - s.r * 0.25, s.y - s.r * 0.25, s.r * 0.45, 0, Math.PI * 2); ctx.fill();
      }
    }
    for (const d of this.details) d(ctx);
  }
}

/** A rifle scope from above: eyepiece at x0, objective bell ending at x1, turrets in the middle. */
function scope(p: TopPen, x0: number, x1: number, hw: number, bell: number) {
  const mid = (x0 + x1) / 2;
  p.tube(x0, x0 + 2.5, hw + 0.35);           // eyepiece
  p.tube(x0 + 2, x1 - 3, hw);                // main tube
  p.taper([[x1 - 3.5, hw], [x1 - 2, bell], [x1, bell]], METAL); // objective bell
  p.boxAt(mid - 0.9, mid + 0.9, CY + hw - 0.2, CY + hw + 1.5, METAL, 0.4); // windage turret (right side)
  p.circle(mid, CY, hw * 0.75, POLY);         // elevation turret (on top)
  p.lens(x1 - 0.3, bell - 0.25);
}

/** Small red-dot sight on top of the receiver. */
function redDot(p: TopPen, x0: number, x1: number) {
  p.box(x0, x1, 1.45, POLY, 0.7);
  p.lens(x1 - 0.5, 1.0, '#d9503f');
}

const GUNS: Record<WeaponId, (p: TopPen, m: number) => void> = {
  // ---------------------------------------------------------------- rifles
  carbine: (p, m) => {
    // M4-type: collapsible stock on a buffer tube, red dot, slotted free-float handguard.
    p.taper([[-4, 2.2], [-3.4, 2.6], [3, 2.4], [3.6, 1.4]], POLY);
    p.tube(3, 7.5, 1.1);
    p.box(7, 17.5, 2.0, METAL);
    p.boxAt(6, 8, CY - 2.6, CY + 2.6, METAL, 0.6);            // charging handle latch
    p.boxAt(10.5, 14, CY + 1.7, CY + 2.5, STEEL, 0.3);       // ejection port cover (right)
    redDot(p, 10.5, 14.5);
    p.box(17.5, m - 5, 2.15, POLY, 0.8);
    p.holes(19, m - 6.5, 2.2, 1.2, 0.6, CY - 1.2);
    p.holes(19, m - 6.5, 2.2, 1.2, 0.6, CY + 1.2);
    p.tube(m - 5, m - 1.5, 0.75, STEEL);
    p.box(m - 5.2, m - 4.2, 1.15, METAL, 0.3);               // front sight base
    p.tube(m - 1.8, m, 1.0);
    p.cuts(m - 1.4, m - 0.4, 0.5, 0.8, 0.6, 0.3);            // flash hider slots
  },
  rifle: (p, m) => {
    // AK-type: fixed wooden stock, ribbed dust cover, wooden handguards, slant brake.
    p.taper([[-4, 2.4], [0, 2.2], [7, 1.6], [7.5, 1.4]], WOOD);
    p.box(7, 18.5, 1.9, METAL);
    p.cuts(8, 11, 1.0, 1.6, 0.35, 0.3);                       // dust cover ribs
    p.boxAt(15, 17, CY + 1.6, CY + 3.2, STEEL, 0.4);         // charging handle (right)
    p.box(18.5, 19.8, 1.3, METAL, 0.3);                       // rear sight block
    p.box(19.8, m - 6, 2.15, WOOD, 1.0, 'none');             // lower handguard
    p.box(19.8, m - 6.5, 1.35, WOOD_DARK, 0.6);              // gas tube cover
    p.cuts(21, m - 7.5, 1.6, 1.35, 0.3, 0.35);
    p.tube(m - 6, m - 1.6, 0.75, STEEL);
    p.box(m - 3.4, m - 2.4, 1.0, METAL, 0.3);                 // front sight
    p.poly([[m - 1.8, CY - 1.1], [m, CY - 0.9], [m - 0.3, CY + 1.1], [m - 1.8, CY + 1.1]], METAL); // slant brake
  },
  smg: (p, m) => {
    // MP5-type: retractable wire stock, round receiver, drum rear sight, cocking tube on the left.
    p.box(-3, -1.6, 2.5, METAL, 0.6);                         // butt plate
    p.boxAt(-1.8, 7, CY - 1.9, CY - 1.2, METAL, 0.3);        // stock struts
    p.boxAt(-1.8, 7, CY + 1.2, CY + 1.9, METAL, 0.3);
    p.tube(6, m - 7.5, 1.7);
    p.circle(8.6, CY, 1.45, METAL);                           // drum rear sight
    p.boxAt(m - 10, m - 3.5, CY - 2.6, CY - 1.2, METAL, 0.6); // cocking tube (left)
    p.boxAt(m - 4.5, m - 3.4, CY - 4.2, CY - 2.2, STEEL, 0.4); // cocking handle sticking out
    p.box(m - 10, m - 3.6, 2.1, POLY, 1.2);                   // ribbed handguard
    p.cuts(m - 9, m - 4.6, 1.0, 1.8, 0.35, 0.35);
    p.tube(m - 3.6, m, 0.65, STEEL);
    p.circle(m - 2.4, CY, 1.25, METAL);                        // front sight hood
    p.circle(m - 2.4, CY, 0.5, OUTLINE);
  },
  pdw: (p, m) => {
    // P90-type bullpup: one smooth shell, see-through magazine lying along the top.
    p.poly([[-2, CY - 2.4], [3, CY - 3.1], [m - 8, CY - 2.8], [m - 5, CY - 1.4], [m - 5, CY + 1.4], [m - 8, CY + 2.8],
      [3, CY + 3.1], [-2, CY + 2.4], [-2.8, CY]], POLY);
    p.box(1, m - 10, 1.75, '#3b3a36', 0.8, 'none');           // magazine: smoky polymer
    p.detail((ctx) => {
      ctx.fillStyle = 'rgba(205,160,70,0.55)';                 // rounds visible through it
      for (let x = 1.8; x < m - 10.8; x += 1.05) ctx.fillRect(x, CY - 1.2, 0.55, 2.4);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(1.2, CY - 1.6, m - 11.4, 0.5);
    });
    p.box(m - 10.5, m - 6.5, 1.3, METAL, 0.6);               // ring sight
    p.lens(m - 6.9, 0.9, '#d9503f');
    p.tube(m - 5.5, m, 0.7, STEEL);
    p.tube(m - 1.6, m, 0.95);
  },
  lmg: (p, m) => {
    // Belt/box-fed: skeleton stock, feed cover, box on the left, carry handle, perforated shroud, folded bipod.
    p.taper([[-4, 2.3], [-3, 2.5], [5, 1.8], [6.5, 1.4]], POLY);
    p.holes(-1, 3, 2.2, 1.5, 1.2);
    p.box(6, m - 15, 2.7, METAL, 0.8);
    p.box(7.5, m - 17, 2.0, '#2b2d30', 0.5);                  // feed cover
    p.cuts(8.5, m - 18, 1.2, 1.7, 0.4, 0.3);
    p.boxAt(9, 17, CY - 7.6, CY - 2.3, OLIVE, 0.8);          // ammo box (left)
    p.detail((ctx) => {
      ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(12.6, CY - 7.6, 0.9, 5.3);   // strap
      ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(9.5, CY - 7.1, 7, 1);
    });
    p.boxAt(16, 18.5, CY - 3.6, CY - 2.3, '#b08a3e', 0.3);   // belt entering the gun
    p.box(m - 15, m - 7, 1.7, METAL, 0.8);                    // heat shield
    p.holes(m - 14, m - 8, 1.6, 0.8, 0.8);
    p.box(m - 17, m - 11, 0.75, STEEL, 0.4);                  // carry handle
    p.tube(m - 7, m - 1.2, 0.8, STEEL);
    p.boxAt(m - 9, m - 2, CY - 1.9, CY - 1.2, METAL, 0.3);   // folded bipod legs
    p.boxAt(m - 9, m - 2, CY + 1.2, CY + 1.9, METAL, 0.3);
    p.tube(m - 1.6, m, 1.05);
  },
  dmr: (p, m) => {
    // SR-25-type: adjustable stock with cheek riser, long scope, slotted handguard, muzzle brake.
    p.taper([[-4, 2.2], [-3.4, 2.6], [4.5, 2.4], [5, 1.4]], POLY);
    p.box(-2, 3.5, 1.2, '#34363a', 0.6);                       // cheek riser
    p.tube(4.5, 7.5, 1.1);
    p.box(7, 17.5, 2.0, METAL);
    p.boxAt(10, 13.5, CY + 1.7, CY + 2.5, STEEL, 0.3);       // ejection port cover
    scope(p, 5.5, 18.5, 1.25, 1.75);
    p.box(17.5, m - 4.5, 2.15, POLY, 0.8);
    p.holes(20, m - 6, 2.4, 1.3, 0.6, CY - 1.25);
    p.holes(20, m - 6, 2.4, 1.3, 0.6, CY + 1.25);
    p.tube(m - 4.5, m - 1.6, 0.8, STEEL);
    p.box(m - 1.8, m, 1.2, METAL, 0.4);                        // brake
    p.cuts(m - 1.3, m - 0.5, 0.8, 1.2, 0.6, 0.35);
  },
  marksman: (p, m) => {
    // Bolt-action: one-piece wooden stock, bolt handle on the right, big scope, tapered barrel.
    p.taper([[-4, 2.4], [-3, 2.5], [6, 2.0], [10, 1.7], [m - 9, 1.6], [m - 8, 1.1]], WOOD);
    p.box(-4.6, -3.6, 2.4, '#151515', 0.4);                    // recoil pad
    p.box(9, 17.5, 1.4, STEEL, 0.6);                           // receiver
    p.boxAt(12.2, 13.4, CY + 1.2, CY + 4.4, STEEL, 0.3);      // bolt handle
    p.circle(12.8, CY + 4.7, 0.95, METAL);                     // bolt knob
    scope(p, 3.5, 20, 1.45, 2.3);
    p.taper([[17.5, 1.0], [m - 1.6, 0.72]], STEEL);           // barrel
    p.box(m - 1.8, m, 1.15, METAL, 0.4);
    p.cuts(m - 1.3, m - 0.5, 0.8, 1.15, 0.6, 0.35);
  },
  // ---------------------------------------------------------------- shotguns
  shotgun: (p, m) => {
    // Pump-action: wooden stock and pump, steel receiver, vent-ribbed barrel with a bead.
    p.taper([[-4, 2.4], [0, 2.2], [7, 1.7], [7.5, 1.5]], WOOD);
    p.box(7, 15, 1.75, METAL);
    p.boxAt(9.5, 13, CY + 1.4, CY + 2.2, STEEL, 0.3);        // ejection port
    p.tube(15, m, 0.85, METAL);
    p.box(17, 24, 2.0, WOOD, 0.9, 'none');                    // pump
    p.cuts(17.8, 23.2, 0.9, 2.0, 0.4, 0.35);
    p.detail((ctx) => {
      ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(24.5, CY - 0.15, m - 25, 0.3); // vent rib
      ctx.fillStyle = '#d8d2c0'; ctx.beginPath(); ctx.arc(m - 0.6, CY, 0.35, 0, Math.PI * 2); ctx.fill(); // bead
    });
  },
  slug: (p, m) => {
    // Slug gun: black synthetic stock, cantilever scope over the receiver, heavier rifled barrel, olive pump.
    p.taper([[-4, 2.3], [-3.4, 2.5], [6, 2.0], [7.5, 1.6]], POLY);
    p.box(7, 15, 1.8, METAL);
    p.boxAt(9.5, 13, CY + 1.5, CY + 2.3, STEEL, 0.3);
    p.tube(15, m, 1.0, METAL);
    p.box(18, 25, 2.1, OLIVE, 0.9, 'none');
    p.cuts(18.8, 24.2, 0.9, 2.1, 0.35, 0.35);
    p.box(8, 18, 0.8, METAL, 0.3);                             // cantilever mount
    scope(p, 5, 17, 1.15, 1.55);
    p.box(m - 0.8, m, 1.1, METAL, 0.3);
  },
  doublebarrel: (p, m) => {
    // Over-and-under: wooden stock, engraved silver action, top lever, vent rib, wooden forend.
    p.taper([[-4, 2.4], [0, 2.2], [8, 1.7], [9, 1.6]], WOOD);
    p.box(8.5, 14.5, 1.9, SILVER, 0.8);                        // action
    p.detail((ctx) => {                                        // engraving
      ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 0.3;
      ctx.beginPath(); ctx.moveTo(9.5, CY - 1); ctx.quadraticCurveTo(11.5, CY + 1, 13.5, CY - 0.6); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(9.5, CY + 1.2); ctx.quadraticCurveTo(11.5, CY - 0.4, 13.5, CY + 1.1); ctx.stroke();
    });
    p.poly([[9.8, CY - 0.5], [10.6, CY + 0.2], [8.2, CY + 2.6], [7.4, CY + 2.0]], STEEL); // top lever, swung right
    p.box(15.5, 23, 1.55, WOOD, 0.8, 'none');                  // forend under the barrels
    p.tube(14.5, m, 1.05, METAL);
    p.detail((ctx) => {
      ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(14.8, CY - 0.18, m - 15.3, 0.36);  // vent rib
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      for (let x = 16; x < m - 1; x += 1.8) ctx.fillRect(x, CY - 0.18, 0.5, 0.36);
      ctx.fillStyle = '#e4dcc4'; ctx.beginPath(); ctx.arc(m - 0.6, CY, 0.35, 0, Math.PI * 2); ctx.fill();
    });
  },
  spas12: (p, m) => {
    // Combat shotgun: steel strut stock with butt hook, boxy receiver, perforated heat shield, ribbed forend.
    p.box(-4.2, -2.6, 2.4, METAL, 0.6);                        // butt plate
    p.poly([[-4.2, CY + 2.4], [-5.6, CY + 3.4], [-5, CY + 4.2], [-3.6, CY + 3.0]], METAL); // butt hook
    p.boxAt(-3, 9, CY - 1.7, CY - 1.0, STEEL, 0.3);          // stock struts
    p.boxAt(-3, 9, CY + 1.0, CY + 1.7, STEEL, 0.3);
    p.box(8, 16.5, 2.1, METAL, 0.8);
    p.boxAt(10, 14, CY + 1.8, CY + 2.6, STEEL, 0.3);         // ejection port
    p.box(16.5, m - 0.8, 1.35, METAL, 0.6);                    // heat shield
    p.holes(18, m - 2, 1.5, 0.7, 0.7);
    p.box(17, 24, 2.35, POLY, 1.0);                            // forend
    p.cuts(17.8, 23.2, 0.8, 2.35, 0.45, 0.35);
    p.tube(m - 1.2, m, 0.9, STEEL);
  },
  // ---------------------------------------------------------------- handguns (held out in both hands)
  pistol: (p, m) => {
    // Polymer striker pistol: slide with rear serrations, ejection port, three-dot sights.
    p.box(9, m, 1.3, METAL, 0.5);
    p.cuts(9.6, 11.4, 0.45, 1.3, 0.5, 0.25);
    p.boxAt(13, 15.6, CY + 0.3, CY + 1.3, STEEL, 0.2);       // ejection port / barrel hood
    p.detail((ctx) => {
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillRect(9.4, CY - 0.75, 0.35, 0.35); ctx.fillRect(9.4, CY + 0.4, 0.35, 0.35);  // rear dots
      ctx.fillRect(m - 0.7, CY - 0.18, 0.35, 0.36);                                       // front dot
    });
  },
  revolver: (p, m) => {
    // Revolver: hammer spur, fluted cylinder bulging past the frame, barrel with a top rib.
    p.box(10, 13.3, 0.6, STEEL, 0.3);                           // hammer
    p.box(11.5, 17.6, 1.25, STEEL, 0.5);                        // frame
    p.box(13, 17.2, 2.35, '#55595f', 1.6);                      // cylinder
    p.cuts(13.9, 16.4, 0.8, 2.0, 0.35, 0.3);                    // flutes
    p.tube(17.4, m, 0.9, STEEL);
    p.detail((ctx) => {
      ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(17.6, CY - 0.15, m - 18, 0.3);
      ctx.fillStyle = METAL; ctx.fillRect(m - 0.9, CY - 0.3, 0.7, 0.6);                    // front blade
    });
  },
  machinepistol: (p, m) => {
    // Select-fire pistol: longer slide with a ported compensator, fire selector on the left.
    p.box(9, m - 2.2, 1.3, METAL, 0.5);
    p.cuts(9.6, 11.4, 0.45, 1.3, 0.5, 0.25);
    p.boxAt(13, 15.6, CY + 0.3, CY + 1.3, STEEL, 0.2);
    p.boxAt(10, 11.2, CY - 1.9, CY - 1.2, STEEL, 0.2);       // selector
    p.box(m - 2.4, m, 1.2, POLY, 0.4);                         // compensator
    p.holes(m - 1.8, m - 0.6, 0.6, 0.35, 0.9);
  },
  // ---------------------------------------------------------------- new kit
  shield: (p, m) => {
    // The riot shield's pistol, fired one-handed around the shield's edge (the shield itself is drawn by art.ts).
    p.box(9, m, 1.3, METAL, 0.5);
    p.cuts(9.6, 11.4, 0.45, 1.3, 0.5, 0.25);
    p.boxAt(13, 15.6, CY + 0.3, CY + 1.3, STEEL, 0.2);
  },
  crossbow: (p, m) => {
    // Crossbow: skeleton stock, long rail with a bolt on it, wide limbs near the front with the string drawn back.
    p.taper([[-4, 2.0], [-3, 2.4], [4, 2.0], [6, 1.2]], POLY);
    p.box(5, m - 3, 1.4, METAL, 0.5);                           // rail
    p.box(9, 14, 1.9, POLY, 0.6);                              // trigger housing
    p.box(m - 7, m - 4, 2.2, METAL, 0.6);                      // riser
    p.poly([[m - 6, CY - 1.4], [m - 4.5, CY - 9.5], [m - 6.5, CY - 10.5], [m - 8, CY - 1.4]], OLIVE); // limbs
    p.poly([[m - 6, CY + 1.4], [m - 4.5, CY + 9.5], [m - 6.5, CY + 10.5], [m - 8, CY + 1.4]], OLIVE);
    p.tube(12, m, 0.45, SILVER);                               // the bolt
    p.detail((ctx) => {
      ctx.strokeStyle = 'rgba(220,220,210,0.85)'; ctx.lineWidth = 0.35;   // string, drawn back to the latch
      ctx.beginPath(); ctx.moveTo(m - 5.8, CY - 10); ctx.lineTo(12.5, CY); ctx.lineTo(m - 5.8, CY + 10); ctx.stroke();
      ctx.fillStyle = '#c94a3a'; ctx.fillRect(12, CY - 0.8, 1.4, 1.6);    // fletching
    });
  },
  knives: (p, m) => {
    // A throwing knife held by its handle, blade forward.
    p.box(9, 13, 1.0, '#2a2b2e', 0.5);                          // wrapped handle
    p.taper([[13, 1.1], [m - 2, 1.0], [m, 0.15]], SILVER);       // blade
    p.detail((ctx) => { ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(13.4, CY - 0.2, m - 15.5, 0.35); });
  },
};

/** Draws `id` from above, pointing along +x, with its muzzle at x = `muzzle`. */
export function drawGunTop(ctx: Ctx, id: WeaponId, muzzle: number): void {
  const p = new TopPen();
  (GUNS[id] ?? GUNS.carbine)(p, muzzle);
  // Real guns are thin next to a body; widen them a little so they still read at game zoom.
  ctx.save();
  ctx.translate(0, CY); ctx.scale(1, WIDEN); ctx.translate(0, -CY);
  p.draw(ctx);
  ctx.restore();
}

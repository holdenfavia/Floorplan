/** On-screen controls for phones and tablets, laid out for a claw grip:
 *  - Thumbs: left stick moves, right stick aims (the stick's direction is your aim, instantly).
 *  - Index fingers on the top edge: FIRE (top right) and STEADY aim (top left),
 *    with RELOAD and SWAP right next to them.
 *  - DOOR sits by the right thumb, above the aim stick, since you use it between fights.
 *  Sticks are "floating": they appear wherever your thumb lands on that half of the screen.
 *  Everything is drawn on the game canvas and only shows up once the screen is touched. */

export type TouchButton = 'fire' | 'steady' | 'reload' | 'swap' | 'interact' | 'menu';

interface Rect { x: number; y: number; w: number; h: number }

interface Stick {
  pointer: number | null; // which finger is holding it
  baseX: number; baseY: number; // where the thumb landed
  x: number; y: number; // current thumb position
  restX: number; restY: number; // where the faint idle ring is drawn
}

const STICK_RADIUS = 64; // how far the thumb travels for full tilt, CSS pixels
const MOVE_DEADZONE = 0.12;
const AIM_DEADZONE_PX = 10; // below this the aim stick doesn't change your aim, so a light touch can't flick it

const LABELS: Record<TouchButton, string> = {
  fire: 'FIRE', steady: 'STEADY', reload: 'RELOAD', swap: 'SWAP', interact: 'DOOR', menu: 'II',
};

export class TouchControls {
  /** True once the player has touched the screen; stays on until they use a mouse again. */
  active: boolean;
  /** Set by main.ts: only grab touches on the canvas while a match is on screen. */
  enabled = false;
  onMenu: () => void = () => {};

  private w = 1;
  private buttons = new Map<TouchButton, Rect>();
  private held = new Map<number, TouchButton>(); // pointer id -> button it's holding
  private move: Stick = { pointer: null, baseX: 0, baseY: 0, x: 0, y: 0, restX: 0, restY: 0 };
  private aim: Stick = { pointer: null, baseX: 0, baseY: 0, x: 0, y: 0, restX: 0, restY: 0 };

  constructor(private canvas: HTMLCanvasElement) {
    this.active = matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0;
    canvas.addEventListener('pointerdown', (e) => this.down(e), { passive: false });
    canvas.addEventListener('pointermove', (e) => this.moveEvt(e), { passive: false });
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e));
    canvas.addEventListener('lostpointercapture', (e) => this.up(e));
    // A real mouse means keyboard + mouse play: hide the touch controls again.
    window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && e.movementX + e.movementY !== 0) this.active = false; });
    // Stop iOS from zooming/scrolling the page with pinches or swipes during a match.
    for (const type of ['touchstart', 'touchmove'] as const) {
      canvas.addEventListener(type, (e) => { if (this.enabled) e.preventDefault(); }, { passive: false });
    }
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('dblclick', (e) => e.preventDefault());
  }

  /** Lays the buttons out for a screen of w x h CSS pixels. */
  layout(w: number, h: number): void {
    this.w = w;

    const small = Math.min(w, h) < 500; // phone
    const pad = small ? 8 : 14;
    const bh = small ? 54 : 70; // top-edge button height
    const big = small ? 112 : 150, mid = small ? 88 : 116;
    this.buttons.set('steady', { x: pad, y: pad, w: big, h: bh });
    this.buttons.set('reload', { x: pad + big + 8, y: pad, w: mid, h: bh });
    this.buttons.set('fire', { x: w - pad - big, y: pad, w: big, h: bh });
    this.buttons.set('swap', { x: w - pad - big - 8 - mid, y: pad, w: mid, h: bh });
    const door = small ? 64 : 80;
    this.buttons.set('interact', { x: w - pad - door - (small ? 20 : 40), y: h * 0.42 - door / 2, w: door, h: door });
    this.buttons.set('menu', { x: w / 2 - 26, y: pad, w: 52, h: 40 });
    const stickY = h - (small ? 92 : 150);
    this.move.restX = small ? 120 : 170; this.move.restY = stickY;
    this.aim.restX = w - (small ? 120 : 170); this.aim.restY = stickY;
  }

  /** Space reserved at the top-left and top-right corners, so the HUD can avoid them. */
  get topBarBottom(): number {
    const r = this.buttons.get('fire');
    return r ? r.y + r.h : 0;
  }

  isHeld(b: TouchButton): boolean {
    for (const v of this.held.values()) if (v === b) return true;
    return false;
  }

  /** Move stick as x, y in -1..1, or null if no thumb is on it. */
  moveVector(): { x: number; y: number } | null {
    const s = this.move;
    if (s.pointer === null) return null;
    let x = (s.x - s.baseX) / STICK_RADIUS, y = (s.y - s.baseY) / STICK_RADIUS;
    const len = Math.hypot(x, y);
    if (len < MOVE_DEADZONE) return { x: 0, y: 0 };
    if (len > 1) { x /= len; y /= len; }
    return { x, y };
  }

  /** Aim stick: angle (radians) and tilt 0..1, or null if the thumb is off it or barely moved. */
  aimVector(): { angle: number; tilt: number } | null {
    const s = this.aim;
    if (s.pointer === null) return null;
    const dx = s.x - s.baseX, dy = s.y - s.baseY;
    const d = Math.hypot(dx, dy);
    if (d < AIM_DEADZONE_PX) return null;
    return { angle: Math.atan2(dy, dx), tilt: Math.min(d / STICK_RADIUS, 1) };
  }

  private pos(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private down(e: PointerEvent): void {
    if (e.pointerType === 'mouse') return;
    this.active = true;
    if (!this.enabled) return;
    e.preventDefault(); // no emulated mouse clicks, no text selection
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* not supported */ }
    const p = this.pos(e);
    // Buttons first (with a little slack around them, since fingers are imprecise).
    for (const [name, r] of this.buttons) {
      if (p.x >= r.x - 6 && p.x <= r.x + r.w + 6 && p.y >= r.y - 6 && p.y <= r.y + r.h + 6) {
        if (name === 'menu') { this.onMenu(); return; }
        this.held.set(e.pointerId, name);
        return;
      }
    }
    const stick = p.x < this.w / 2 ? this.move : this.aim;
    if (stick.pointer !== null) return; // that thumb is already busy
    stick.pointer = e.pointerId;
    stick.baseX = stick.x = p.x;
    stick.baseY = stick.y = p.y;
  }

  private moveEvt(e: PointerEvent): void {
    if (e.pointerType === 'mouse' || !this.enabled) return;
    e.preventDefault();
    const p = this.pos(e);
    for (const s of [this.move, this.aim]) {
      if (s.pointer !== e.pointerId) continue;
      s.x = p.x; s.y = p.y;
      // If the thumb slides past the edge, drag the base along so the stick never feels "stuck".
      const dx = s.x - s.baseX, dy = s.y - s.baseY, d = Math.hypot(dx, dy);
      if (d > STICK_RADIUS * 1.4) {
        const k = (d - STICK_RADIUS * 1.4) / d;
        s.baseX += dx * k; s.baseY += dy * k;
      }
    }
  }

  private up(e: PointerEvent): void {
    this.held.delete(e.pointerId);
    for (const s of [this.move, this.aim]) if (s.pointer === e.pointerId) s.pointer = null;
  }

  /** Lets go of everything, e.g. when the pause menu opens or the match ends. */
  release(): void {
    this.held.clear();
    this.move.pointer = null;
    this.aim.pointer = null;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    if (!this.active) return;
    ctx.save();
    this.drawStick(ctx, this.move, 'MOVE');
    this.drawStick(ctx, this.aim, 'AIM');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [name, r] of this.buttons) {
      const on = this.isHeld(name);
      const accent = name === 'fire' ? '255,120,80' : name === 'steady' ? '110,170,255' : '255,255,255';
      ctx.fillStyle = on ? `rgba(${accent},0.45)` : 'rgba(20,22,26,0.45)';
      ctx.strokeStyle = `rgba(${accent},${on ? 0.95 : 0.55})`;
      ctx.lineWidth = 2;
      roundRect(ctx, r, name === 'interact' ? r.w / 2 : 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = `rgba(255,255,255,${on ? 1 : 0.85})`;
      ctx.font = `600 ${name === 'menu' ? 16 : Math.min(18, r.h * 0.3)}px system-ui, sans-serif`;
      ctx.fillText(LABELS[name], r.x + r.w / 2, r.y + r.h / 2 + 1);
    }
    ctx.restore();
  }

  private drawStick(ctx: CanvasRenderingContext2D, s: Stick, label: string): void {
    const held = s.pointer !== null;
    const bx = held ? s.baseX : s.restX, by = held ? s.baseY : s.restY;
    ctx.lineWidth = 2;
    ctx.strokeStyle = `rgba(255,255,255,${held ? 0.5 : 0.18})`;
    ctx.fillStyle = `rgba(20,22,26,${held ? 0.3 : 0.15})`;
    ctx.beginPath(); ctx.arc(bx, by, STICK_RADIUS, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    let kx = bx, ky = by;
    if (held) {
      const dx = s.x - s.baseX, dy = s.y - s.baseY, d = Math.hypot(dx, dy);
      const k = d > STICK_RADIUS ? STICK_RADIUS / d : 1;
      kx += dx * k; ky += dy * k;
    }
    ctx.fillStyle = `rgba(255,255,255,${held ? 0.55 : 0.2})`;
    ctx.beginPath(); ctx.arc(kx, ky, 26, 0, Math.PI * 2); ctx.fill();
    if (!held) {
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx, by);
    }
  }
}

function roundRect(ctx: CanvasRenderingContext2D, r: Rect, radius: number): void {
  ctx.beginPath();
  ctx.roundRect(r.x, r.y, r.w, r.h, radius);
}

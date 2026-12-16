import { settings } from './settings';

/** On-screen controls for phones and tablets, laid out for a claw grip (turn them on in
 *  Settings > Gameplay > Touch controls; they're off by default):
 *  - Thumbs: left stick moves, right stick aims (the stick's direction is your aim, instantly).
 *  - Index fingers in the top corners: FIRE (right) and STEADY aim (left), with SWAP and RELOAD
 *    just below them.
 *  - DOOR, MELEE, GRENADE and the two GADGETs sit by the right thumb, above the aim stick.
 *  Sticks are "floating": they appear wherever your thumb lands on that half of the screen.
 *  Everything is drawn on the game canvas. */

export type TouchButton = 'fire' | 'steady' | 'reload' | 'swap' | 'interact' | 'grenade' | 'gadget' | 'gadget2' | 'melee' | 'crouch' | 'light' | 'menu' | 'score' | 'chat' | 'ping';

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
  fire: 'FIRE', steady: 'STEADY', reload: 'RELOAD', swap: 'SWAP', interact: 'DOOR', grenade: 'NADE', gadget: 'GADGET 1', gadget2: 'GADGET 2', melee: 'MELEE', crouch: 'CROUCH', light: 'LIGHT', menu: 'II', score: 'SCORE', chat: 'CHAT', ping: 'PING',
};
const ROUND: TouchButton[] = ['interact', 'melee', 'grenade', 'gadget', 'gadget2'];

export class TouchControls {
  /** On when the Touch controls setting is on. */
  get active(): boolean { return settings.touchControls; }
  /** Set by main.ts: only grab touches on the canvas while a match is on screen with no menu open. */
  enabled = false;
  onMenu: () => void = () => {};
  /** The SCORE button beside II: opens or closes the scoreboard. */
  scoreOpen = false;
  /** Set by main.ts: the CHAT button beside II opens the chat box. */
  onChat: () => void = () => {};
  /** Set by main.ts: false on the training range (nobody to talk to), which hides CHAT. */
  chatOn = true;
  /** Set by main.ts: the PING button. Tap = ping where you aim; hold or slide = callout wheel. */
  onPingStart: (x: number, y: number) => void = () => {};
  onPingMove: (x: number, y: number) => void = () => {};
  onPingEnd: () => void = () => {};
  private pingPointer: number | null = null;

  private w = 1;
  private buttons = new Map<TouchButton, Rect>();
  private held = new Map<number, TouchButton>(); // pointer id -> button it's holding
  private taps = new Set<TouchButton>(); // pressed since the last read, so a very quick tap still counts
  /** Lit up while you're crouched (CROUCH is a toggle, so it stays lit after you let go). */
  crouched = false;
  /** Lit up while your flashlight is on. */
  lightOn = true;
  /** Set by main.ts: the LIGHT button only shows on night maps. */
  night = false;
  private move: Stick = { pointer: null, baseX: 0, baseY: 0, x: 0, y: 0, restX: 0, restY: 0 };
  private aim: Stick = { pointer: null, baseX: 0, baseY: 0, x: 0, y: 0, restX: 0, restY: 0 };

  constructor(private canvas: HTMLCanvasElement) {
    canvas.addEventListener('pointerdown', (e) => this.down(e), { passive: false });
    canvas.addEventListener('pointermove', (e) => this.moveEvt(e), { passive: false });
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e));
    canvas.addEventListener('lostpointercapture', (e) => this.up(e));
    // Stop iOS from zooming/scrolling the page with pinches or swipes during a match.
    for (const type of ['touchstart', 'touchmove'] as const) {
      canvas.addEventListener(type, (e) => { if (this.enabled && this.active) e.preventDefault(); }, { passive: false });
    }
    document.addEventListener('gesturestart', (e) => { if (this.enabled && this.active) e.preventDefault(); });
  }

  /** Lays the buttons out for a screen of w x h CSS pixels. */
  layout(w: number, h: number): void {
    this.w = w;
    const small = Math.min(w, h) < 500; // phone
    const pad = small ? 6 : 12;
    const bw = small ? 100 : 140, bh = small ? 48 : 64; // top corner buttons (index fingers)
    const sh = small ? 40 : 52; // the smaller button just below each one
    this.buttons.set('steady', { x: pad, y: pad, w: bw, h: bh });
    this.buttons.set('reload', { x: pad, y: pad + bh + 6, w: bw * 0.8, h: sh });
    this.buttons.set('fire', { x: w - pad - bw, y: pad, w: bw, h: bh });
    this.buttons.set('swap', { x: w - pad - bw * 0.8, y: pad + bh + 6, w: bw * 0.8, h: sh });
    this.buttons.set('crouch', { x: pad, y: pad + bh + 6 + sh + 6, w: bw * 0.8, h: sh }); // tap to crouch, tap again to stand
    this.buttons.set('light', { x: pad, y: pad + (bh + 6) + (sh + 6) * 2, w: bw * 0.8, h: sh }); // night maps: flashlight on / off
    this.buttons.set('menu', { x: w / 2 - 28, y: 2, w: 56, h: 30 });
    this.buttons.set('score', { x: w / 2 + 34, y: 2, w: 70, h: 30 });
    this.buttons.set('chat', { x: w / 2 - 98, y: 2, w: 64, h: 30 });
    this.buttons.set('ping', { x: w / 2 - 168, y: 2, w: 64, h: 30 });
    // Right thumb: a column of round buttons along the right edge, above the aim stick.
    const d = small ? 44 : 66, gap = small ? 6 : 12;
    const top = pad + bh + 6 + sh + (small ? 10 : 24);
    ROUND.forEach((b, i) => this.buttons.set(b, { x: w - pad - d - (small ? 6 : 20), y: top + i * (d + gap), w: d, h: d }));
    const stickY = h - (small ? 86 : 150);
    this.move.restX = small ? 110 : 170; this.move.restY = stickY;
    this.aim.restX = w - (small ? 170 : 260); this.aim.restY = stickY;
  }

  /** Bottom of the buttons in the top corners, so the HUD can sit below them. */
  get topBarBottom(): number {
    const r = this.buttons.get('swap');
    return r ? r.y + r.h : 0;
  }

  /** Left edge of the right-thumb buttons, so right-aligned HUD text can stay clear of them. */
  get rightColumnLeft(): number {
    const r = this.buttons.get('interact');
    return r ? r.x : this.w;
  }

  /** Held right now, or tapped since the last time this was asked (so quick taps aren't lost). */
  isHeld(b: TouchButton): boolean {
    if (this.taps.delete(b)) return true;
    for (const v of this.held.values()) if (v === b) return true;
    return false;
  }

  private showing(b: TouchButton): boolean {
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
    if (e.pointerType === 'mouse' || !this.enabled || !this.active) return;
    e.preventDefault(); // no emulated mouse clicks, no text selection
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* not supported */ }
    const p = this.pos(e);
    // Buttons first (with a little slack around them, since fingers are imprecise).
    for (const [name, r] of this.buttons) {
      if (name === 'light' && !this.night) continue;
      if (name === 'chat' && !this.chatOn) continue;
      if (p.x >= r.x - 6 && p.x <= r.x + r.w + 6 && p.y >= r.y - 6 && p.y <= r.y + r.h + 6) {
        if (name === 'menu') { this.onMenu(); return; }
        if (name === 'score') { this.scoreOpen = !this.scoreOpen; return; }
        if (name === 'chat') { this.onChat(); return; }
        if (name === 'ping') { this.pingPointer = e.pointerId; this.onPingStart(p.x, p.y); return; }
        this.held.set(e.pointerId, name);
        this.taps.add(name);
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
    if (e.pointerType === 'mouse' || !this.enabled || !this.active) return;
    e.preventDefault();
    const p = this.pos(e);
    if (e.pointerId === this.pingPointer) { this.onPingMove(p.x, p.y); return; }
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
    if (e.pointerId === this.pingPointer) { this.pingPointer = null; this.onPingEnd(); }
    this.held.delete(e.pointerId);
    for (const s of [this.move, this.aim]) if (s.pointer === e.pointerId) s.pointer = null;
  }

  /** Lets go of everything, e.g. when the pause menu opens or the match ends. */
  release(): void {
    this.held.clear();
    this.taps.clear();
    if (this.pingPointer !== null) { this.pingPointer = null; this.onPingEnd(); }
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
      if (name === 'light' && !this.night) continue;
      if (name === 'chat' && !this.chatOn) continue;
      const on = this.showing(name) || (name === 'crouch' && this.crouched) || (name === 'light' && this.lightOn) || (name === 'score' && this.scoreOpen);
      const accent = name === 'fire' ? '255,120,80' : name === 'steady' ? '110,170,255' : '255,255,255';
      ctx.fillStyle = on ? `rgba(${accent},0.45)` : 'rgba(20,22,26,0.45)';
      ctx.strokeStyle = `rgba(${accent},${on ? 0.95 : 0.55})`;
      ctx.lineWidth = 2;
      roundRect(ctx, r, ROUND.includes(name) ? r.w / 2 : 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = `rgba(255,255,255,${on ? 1 : 0.85})`;
      ctx.font = `600 ${name === 'menu' ? 15 : name === 'score' || name === 'chat' || name === 'ping' ? 13 : ROUND.includes(name) ? Math.min(13, r.w * 0.22) : Math.min(17, r.h * 0.32)}px system-ui, sans-serif`;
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

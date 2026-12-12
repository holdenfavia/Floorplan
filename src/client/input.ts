import { emptyInput, type InputState } from '../sim/types';
import type { TouchControls } from './touch';

/** Tracks raw keyboard, mouse and gamepad state for the whole page. */
export class RawInput {
  readonly keys = new Set<string>(); // KeyboardEvent.code values, e.g. "KeyW", "ArrowUp"
  readonly mouseButtons = new Set<number>();
  mouseX = 0;
  mouseY = 0;

  constructor(canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return; // typing your name
      this.keys.add(e.code);
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouseButtons.clear(); });
    canvas.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouseX = e.clientX - r.left;
      this.mouseY = e.clientY - r.top;
    });
    canvas.addEventListener('mousedown', (e) => { this.mouseButtons.add(e.button); canvas.focus(); });
    window.addEventListener('mouseup', (e) => this.mouseButtons.delete(e.button));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault()); // right click = steady aim
  }

  key(code: string): boolean {
    return this.keys.has(code);
  }

  /** First connected gamepad, if any. */
  gamepad(): Gamepad | null {
    for (const g of navigator.getGamepads?.() ?? []) if (g && g.connected) return g;
    return null;
  }
}

/** Which buttons a player has. "Held" values are read each tick; "pressed" ones fire once per press. */
interface Buttons { fire: boolean; steady: boolean; reload: boolean; swap: boolean; interact: boolean }

/** Turns raw input into one player's InputState, once per simulation tick. */
export abstract class PlayerController {
  protected aimAngle: number;
  private prev: Buttons = { fire: false, steady: false, reload: false, swap: false, interact: false };

  constructor(startAngle: number) {
    this.aimAngle = startAngle;
  }

  /** Where you're aiming right now, straight from your mouse or stick. */
  get aim(): number {
    return this.aimAngle;
  }

  lastAimDistance = 200;

  resetAim(angle: number): void {
    this.aimAngle = angle;
  }

  protected abstract readButtons(): Buttons;
  protected abstract readMove(): { x: number; y: number };
  protected abstract updateAim(dt: number, steady: boolean): number; // returns aim distance

  sample(dt: number): InputState {
    const b = this.readButtons();
    const s = emptyInput();
    const m = this.readMove();
    s.moveX = m.x;
    s.moveY = m.y;
    s.fireHeld = b.fire;
    s.firePressed = b.fire && !this.prev.fire;
    s.steady = b.steady;
    s.reloadPressed = b.reload && !this.prev.reload;
    s.swapPressed = b.swap && !this.prev.swap;
    s.interactPressed = b.interact && !this.prev.interact;
    s.aimDistance = this.updateAim(dt, b.steady);
    this.lastAimDistance = s.aimDistance;
    s.aimAngle = this.aimAngle;
    this.prev = b;
    return s;
  }
}

const DEADZONE = 0.25;

/** Keyboard + mouse, or a gamepad if one is plugged in and being used. */
export class LocalController extends PlayerController {
  /** Set by main.ts each frame: where the mouse points in the game world, and where you are. */
  mouseWorld = { x: 0, y: 0 };
  playerPos = { x: 0, y: 0 };

  constructor(private raw: RawInput, startAngle: number, private touch: TouchControls | null = null) {
    super(startAngle);
  }

  protected readMove() {
    const k = (c: string) => (this.raw.key(c) ? 1 : 0);
    let x = k('KeyD') - k('KeyA'), y = k('KeyS') - k('KeyW');
    const t = this.touch?.active ? this.touch.moveVector() : null;
    if (t) { x = t.x; y = t.y; }
    const g = this.raw.gamepad();
    if (g && Math.hypot(g.axes[0] ?? 0, g.axes[1] ?? 0) > DEADZONE) { x = g.axes[0]; y = g.axes[1]; }
    return { x, y };
  }

  protected readButtons(): Buttons {
    const g = this.raw.gamepad();
    const btn = (i: number) => !!g && (g.buttons[i]?.value ?? 0) > 0.4;
    const t = this.touch?.active ? this.touch : null;
    const tb = (name: Parameters<TouchControls['isHeld']>[0]) => !!t && t.isHeld(name);
    const mouse = (b: number) => !t && this.raw.mouseButtons.has(b); // ignore fake mouse clicks from taps
    return {
      fire: mouse(0) || btn(7) || tb('fire'), // RT
      steady: mouse(2) || btn(6) || tb('steady'), // LT
      reload: this.raw.key('KeyR') || btn(2) || tb('reload'), // X / Square
      swap: this.raw.key('KeyQ') || btn(3) || tb('swap'), // Y / Triangle
      interact: this.raw.key('KeyE') || btn(0) || tb('interact'), // A / Cross
    };
  }

  private mouseMovedAt = 0;
  private lastMouse = { x: 0, y: 0 };

  protected updateAim(): number {
    // Touch: the aim stick points where you aim, instantly. Push it further to look further.
    // Letting go keeps your aim where it was.
    if (this.touch?.active) {
      const a = this.touch.aimVector();
      if (a) {
        this.aimAngle = a.angle;
        return 140 + 260 * a.tilt;
      }
      return this.lastAimDistance;
    }
    // Use the right stick while it's pushed; otherwise follow the mouse.
    const g = this.raw.gamepad();
    if (g && Math.hypot(g.axes[2] ?? 0, g.axes[3] ?? 0) > 0.3) {
      this.aimAngle = Math.atan2(g.axes[3], g.axes[2]);
      return 260;
    }
    if (this.raw.mouseX !== this.lastMouse.x || this.raw.mouseY !== this.lastMouse.y) {
      this.lastMouse = { x: this.raw.mouseX, y: this.raw.mouseY };
      this.mouseMovedAt = performance.now();
    }
    const dx = this.mouseWorld.x - this.playerPos.x, dy = this.mouseWorld.y - this.playerPos.y;
    const d = Math.hypot(dx, dy);
    if (d > 4 && (this.mouseMovedAt > 0 || !g)) this.aimAngle = Math.atan2(dy, dx);
    return d;
  }
}

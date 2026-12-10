import { emptyInput, type InputState } from '../sim/types';

/** Tracks raw keyboard, mouse and gamepad state for the whole page. */
export class RawInput {
  readonly keys = new Set<string>(); // KeyboardEvent.code values, e.g. "KeyW", "ArrowUp"
  readonly mouseButtons = new Set<number>();
  mouseX = 0;
  mouseY = 0;

  constructor(canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Backspace') e.preventDefault();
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
    s.aimAngle = this.aimAngle;
    this.prev = b;
    return s;
  }
}

/** Player 1: WASD + mouse. */
export class KeyboardMouseController extends PlayerController {
  /** Set by main.ts each frame: where the mouse points in the game world, and where this player is. */
  mouseWorld = { x: 0, y: 0 };
  playerPos = { x: 0, y: 0 };

  constructor(private raw: RawInput, startAngle: number) {
    super(startAngle);
  }

  protected readMove() {
    const k = (c: string) => (this.raw.key(c) ? 1 : 0);
    return { x: k('KeyD') - k('KeyA'), y: k('KeyS') - k('KeyW') };
  }

  protected readButtons(): Buttons {
    return {
      fire: this.raw.mouseButtons.has(0),
      steady: this.raw.mouseButtons.has(2),
      reload: this.raw.key('KeyR'),
      swap: this.raw.key('KeyQ'),
      interact: this.raw.key('KeyE'),
    };
  }

  protected updateAim(): number {
    const dx = this.mouseWorld.x - this.playerPos.x, dy = this.mouseWorld.y - this.playerPos.y;
    const d = Math.hypot(dx, dy);
    if (d > 4) this.aimAngle = Math.atan2(dy, dx);
    return d;
  }
}

const DEADZONE = 0.25;
const KEY_TURN_SPEED = 2.6; // radians per second when turning with arrow keys

/** Player 2: any gamepad, or IJKL + arrow keys if there is no gamepad. */
export class GamepadOrKeysController extends PlayerController {
  constructor(private raw: RawInput, startAngle: number) {
    super(startAngle);
  }

  protected readMove() {
    const k = (c: string) => (this.raw.key(c) ? 1 : 0);
    let x = k('KeyL') - k('KeyJ'), y = k('KeyK') - k('KeyI');
    const g = this.raw.gamepad();
    if (g && Math.hypot(g.axes[0] ?? 0, g.axes[1] ?? 0) > DEADZONE) { x = g.axes[0]; y = g.axes[1]; }
    return { x, y };
  }

  protected readButtons(): Buttons {
    const g = this.raw.gamepad();
    const btn = (i: number) => !!g && (g.buttons[i]?.value ?? 0) > 0.4;
    return {
      fire: this.raw.key('ArrowUp') || btn(7), // RT
      steady: this.raw.key('KeyU') || btn(6), // LT
      reload: this.raw.key('ArrowDown') || btn(2), // X / Square
      swap: this.raw.key('KeyP') || btn(3), // Y / Triangle
      interact: this.raw.key('KeyO') || btn(0), // A / Cross
    };
  }

  protected updateAim(dt: number, steady: boolean): number {
    const g = this.raw.gamepad();
    if (g) {
      const ax = g.axes[2] ?? 0, ay = g.axes[3] ?? 0;
      if (Math.hypot(ax, ay) > 0.3) this.aimAngle = Math.atan2(ay, ax);
    }
    const turn = (this.raw.key('ArrowRight') ? 1 : 0) - (this.raw.key('ArrowLeft') ? 1 : 0);
    this.aimAngle += turn * KEY_TURN_SPEED * (steady ? 0.5 : 1) * dt;
    return 260;
  }
}

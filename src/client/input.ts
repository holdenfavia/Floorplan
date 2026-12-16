import { emptyInput, type InputState } from '../sim/types';
import { binds, clickFires } from './keybinds';
import { settings } from './settings';
import { findAssist, type AssistTarget } from '../sim/aimassist';
import type { Weapon } from '../sim/weapons';
import type { TouchControls, TouchButton } from './touch';

/** Tracks raw keyboard, mouse and gamepad state for the whole page. */
export class RawInput {
  readonly keys = new Set<string>(); // KeyboardEvent.code values, e.g. "KeyW", "ArrowUp"
  readonly mouseButtons = new Set<number>();
  /** Keys and mouse buttons pressed since main.ts last cleared this, so a tap shorter than a frame still counts. */
  readonly tapped = new Set<string>();
  mouseX = 0;
  mouseY = 0;

  constructor(canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return; // typing your name
      this.keys.add(e.code);
      if (!e.repeat) this.tapped.add(e.code);
      if (e.target === canvas && (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Tab')) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouseButtons.clear(); });
    canvas.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouseX = e.clientX - r.left;
      this.mouseY = e.clientY - r.top;
    });
    canvas.addEventListener('mousedown', (e) => { this.mouseButtons.add(e.button); this.tapped.add(`Mouse${e.button}`); canvas.focus(); if (e.button > 2) e.preventDefault(); });
    canvas.addEventListener('mouseup', (e) => { if (e.button > 2) e.preventDefault(); }); // side buttons: don't go Back a page
    window.addEventListener('mouseup', (e) => this.mouseButtons.delete(e.button));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault()); // right click = steady aim (double barrel: fire both)
  }

  key(code: string): boolean {
    return this.keys.has(code);
  }

  /** True while a key or mouse button is held. Mouse buttons are "Mouse0", "Mouse2", ... */
  down(code: string): boolean {
    return code.startsWith('Mouse') ? this.mouseButtons.has(Number(code.slice(5))) : this.keys.has(code);
  }

  /** First connected gamepad, if any. */
  gamepad(): Gamepad | null {
    for (const g of navigator.getGamepads?.() ?? []) if (g && g.connected) return g;
    return null;
  }
}

/** Which buttons a player has. "Held" values are read each tick; "pressed" ones fire once per press. */
interface Buttons { crouch: boolean; light: boolean; fire: boolean; steady: boolean; reload: boolean; swap: boolean; melee: boolean; interact: boolean; grenade: boolean; gadget: boolean; gadget2: boolean }

/** Turns raw input into one player's InputState, once per simulation tick. */
export abstract class PlayerController {
  protected aimAngle: number;
  private prev: Buttons = { crouch: false, light: false, fire: false, steady: false, reload: false, swap: false, melee: false, interact: false, grenade: false, gadget: false, gadget2: false };

  constructor(startAngle: number) {
    this.aimAngle = startAngle;
  }

  /** Where you're aiming right now: your mouse or stick, plus any aim assist pull. */
  get aim(): number {
    return this.aimAngle + this.assistOffset;
  }

  lastAimDistance = 200;
  /** Set by main.ts while the callout wheel is open: your aim stays put while you pick a callout. */
  aimFrozen = false;

  /** Crouching: C toggles it (and so do a left stick click and the touch CROUCH button). */
  crouched = false;
  /** Stand back up, e.g. after you go down, so you don't respawn crouched. */
  standUp(): void { this.crouched = false; }
  /** Gun flashlight (night maps): L toggles it. Starts on. */
  lightOn = true;

  /** Set by main.ts each frame: enemies you can see, your gun and position. Null = no aim assist. */
  assist: { me: { x: number; y: number }; targets: AssistTarget[]; weapon: Weapon } | null = null;
  /** Who aim assist is locked onto right now (-1 = nobody), for drawing the lock marker. */
  lockedId = -1;
  private assistOffset = 0; // eased, so locking on and letting go are smooth instead of a snap

  resetAim(angle: number): void {
    this.aimAngle = angle;
    this.assistOffset = 0;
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
    if (b.crouch && !this.prev.crouch) this.crouched = !this.crouched;
    s.crouch = this.crouched;
    if (b.light && !this.prev.light) this.lightOn = !this.lightOn;
    s.light = this.lightOn;
    s.fireHeld = b.fire;
    s.firePressed = b.fire && !this.prev.fire;
    s.steady = b.steady;
    s.steadyPressed = b.steady && !this.prev.steady;
    s.reloadPressed = b.reload && !this.prev.reload;
    s.swapPressed = b.swap && !this.prev.swap;
    s.meleePressed = b.melee && !this.prev.melee;
    s.interactPressed = b.interact && !this.prev.interact;
    s.interactHeld = b.interact;
    s.grenadePressed = b.grenade && !this.prev.grenade;
    s.gadgetPressed = b.gadget && !this.prev.gadget;
    s.gadget2Pressed = b.gadget2 && !this.prev.gadget2;
    s.aimDistance = this.updateAim(dt, b.steady);
    const a = this.assist && settings.aimAssist !== 'off'
      ? findAssist(this.aimAngle, this.assist.me, this.assist.targets, this.assist.weapon, settings.aimAssist)
      : null;
    const wanted = a ? a.angle - this.aimAngle : 0;
    this.assistOffset += (wanted - this.assistOffset) * (1 - Math.exp(-14 * dt));
    this.lockedId = a && a.pull > 0.25 ? a.targetId : -1;
    // While locked on, the crosshair sits on the enemy (grenades still use where you point).
    if (a && a.pull > 0.25 && !b.grenade && !b.gadget && !b.gadget2) s.aimDistance = a.distance;
    this.lastAimDistance = s.aimDistance;
    s.aimAngle = this.aim;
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
    const k = (c: string) => (this.raw.down(c) ? 1 : 0);
    let x = k(binds.right) - k(binds.left), y = k(binds.down) - k(binds.up);
    if (settings.movement === 'facing' && (x || y)) {
      // Setting "Relative to your character": W walks toward your aim, A/D strafe, S backs up.
      const a = this.aimAngle, forward = -y, strafe = x;
      [x, y] = [Math.cos(a) * forward - Math.sin(a) * strafe, Math.sin(a) * forward + Math.cos(a) * strafe];
    }
    const g = this.raw.gamepad();
    if (g && Math.hypot(g.axes[0] ?? 0, g.axes[1] ?? 0) > DEADZONE) { x = g.axes[0]; y = g.axes[1]; }
    const t = this.touch?.active ? this.touch.moveVector() : null; // touch stick: always screen directions
    if (t) { x = t.x; y = t.y; }
    return { x, y };
  }

  protected readButtons(): Buttons {
    const g = this.raw.gamepad();
    const btn = (i: number) => !!g && (g.buttons[i]?.value ?? 0) > 0.4;
    const t = this.touch?.active ? this.touch : null;
    const tb = (b: TouchButton) => !!t && t.isHeld(b);
    return {
      // Your keys come from the Keybinds screen (keybinds.ts); gamepad buttons are fixed.
      crouch: this.raw.down(binds.crouch) || btn(10) || tb('crouch'), // left stick click
      light: this.raw.down(binds.light) || btn(12) || tb('light'), // d-pad up
      fire: this.raw.down(binds.fire) || (clickFires() && this.raw.down('Mouse0')) || btn(7) || tb('fire'), // RT; left click always fires too
      steady: this.raw.down(binds.steady) || btn(6) || tb('steady'), // LT
      reload: this.raw.down(binds.reload) || btn(2) || tb('reload'), // X / Square
      swap: this.raw.down(binds.swap) || btn(3) || tb('swap'), // Y / Triangle
      melee: this.raw.down(binds.melee) || btn(11) || tb('melee'), // right stick click
      interact: this.raw.down(binds.interact) || btn(0) || tb('interact'), // A / Cross
      grenade: this.raw.down(binds.grenade) || btn(5) || tb('grenade'), // RB / R1
      gadget: this.raw.down(binds.gadget) || btn(4) || tb('gadget'), // LB / L1
      gadget2: this.raw.down(binds.gadget2) || btn(1) || tb('gadget2'), // B / Circle
    };
  }

  private mouseMovedAt = 0;
  private lastMouse = { x: 0, y: 0 };

  protected updateAim(): number {
    if (this.aimFrozen) return this.lastAimDistance;
    // Touch: the aim stick points where you aim, instantly. Push it further to look further.
    // Letting go keeps your aim where it was.
    if (this.touch?.active) {
      const a = this.touch.aimVector();
      if (a) {
        this.aimAngle = a.angle;
        return 140 + 260 * a.tilt;
      }
      const g = this.raw.gamepad();
      if (!g || Math.hypot(g.axes[2] ?? 0, g.axes[3] ?? 0) <= 0.3) return this.lastAimDistance; // don't follow a stale mouse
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

/** What a player wants to do this tick. The simulation only ever reads this, never the keyboard,
 *  so online play later just means sending this object to the server. */
export interface InputState {
  moveX: number; // -1..1
  moveY: number; // -1..1
  aimAngle: number; // radians, where the player wants to point
  aimDistance: number; // how far away the crosshair is
  fireHeld: boolean;
  firePressed: boolean; // true only on the tick the trigger was pulled
  steady: boolean; // hold to aim carefully: slower, more accurate, narrower view
  steadyPressed: boolean; // true only on the tick right click was pressed (double barrel: fire both)
  reloadPressed: boolean;
  swapPressed: boolean;
  interactPressed: boolean;
  interactHeld: boolean; // E held down: planting or defusing a bomb
  grenadePressed: boolean; // throw your grenade (G)
  gadgetPressed: boolean; // use your first gadget (F)
  gadget2Pressed: boolean; // use your second gadget (T)
  meleePressed?: boolean; // melee strike (V)
  crouch?: boolean; // crouching (C toggles it): slower, and hidden behind low cover
  light?: boolean; // gun flashlight (L toggles it; left out = on). Only matters on night maps
  viewTime?: number; // online: the game time your screen showed other players at, so the server checks your shots against that (lag compensation)
  seq?: number; // online: counts up with every input you send, so the server can say which one it used last
}

export function emptyInput(aimAngle = 0): InputState {
  return {
    moveX: 0, moveY: 0, aimAngle, aimDistance: 200,
    fireHeld: false, firePressed: false, steady: false, steadyPressed: false,
    reloadPressed: false, swapPressed: false, interactPressed: false, interactHeld: false,
    grenadePressed: false, gadgetPressed: false, gadget2Pressed: false, meleePressed: false,
  };
}

/** Axis-aligned rectangle; x/y is the top-left corner.
 *  If `slab` is set, the solid part is really a thick line from (x1,y1) to (x2,y2) with rounded ends
 *  (an open door swung to some angle), and x/y/w/h is just the box around it. */
export interface Rect { x: number; y: number; w: number; h: number; slab?: Slab }

/** A thick line segment: `r` is half its thickness. */
export interface Slab { x1: number; y1: number; x2: number; y2: number; r: number }

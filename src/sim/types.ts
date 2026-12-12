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
  gadgetPressed: boolean; // use your gadget (F)
}

export function emptyInput(aimAngle = 0): InputState {
  return {
    moveX: 0, moveY: 0, aimAngle, aimDistance: 200,
    fireHeld: false, firePressed: false, steady: false, steadyPressed: false,
    reloadPressed: false, swapPressed: false, interactPressed: false, interactHeld: false,
    grenadePressed: false, gadgetPressed: false,
  };
}

/** Axis-aligned rectangle; x/y is the top-left corner. */
export interface Rect { x: number; y: number; w: number; h: number }

import type { InputState } from './types';

/** How many ticks of "owed" movement a player can bank while their inputs are late (1/3 s). */
const MAX_CREDIT = 20;
/** Past this many waiting inputs the server starts using two a tick to catch up. */
const BACKLOG = 3;
/** Hard ceiling on waiting inputs (half a second). Only hit by a stuck or misbehaving connection. */
const MAX_QUEUED = 30;
/** Every this many ticks we check whether the queue has been sitting full for no reason. */
const CHECK_TICKS = 30;

/**
 * One player's inputs on the server, waiting to be used.
 *
 * Your browser moves you the moment you press a key (prediction) and sends every 1/60 s input to the
 * server. For your screen and the server to agree, the server must use every one of those inputs
 * exactly once, in order. The old queue didn't: when an input was late it re-used the previous one
 * (an extra step you never took), and when inputs bunched up it threw some away (steps you took that
 * the server never saw). Each of those became a snap back on your screen: rubber-banding.
 *
 * Now a late input means the server just waits (your player holds still on the server for a tick,
 * which only others can notice), and banks a "credit". When the late inputs arrive together, the
 * server spends that credit using two a tick until it's caught up. Credit can only be earned by
 * waiting, so nobody can move faster than normal by sending extra inputs.
 */
export class InputQueue {
  /** seq of the last input used: sent back in snapshots so the browser can replay what's after it. */
  ack = 0;
  private queue: InputState[] = [];
  private credit = 0;
  private minQueue = Infinity;
  private ticks = 0;
  private catchUp = 0;

  get length(): number {
    return this.queue.length;
  }

  push(input: InputState): void {
    this.queue.push(input);
    if (this.queue.length > MAX_QUEUED) this.dropOldest();
  }

  clear(): void {
    this.queue = [];
    this.credit = 0;
    this.catchUp = 0;
    this.minQueue = Infinity;
    this.ticks = 0;
  }

  /** The inputs to use this tick, oldest first: none (wait for them), one, or two (catching up). */
  take(): InputState[] {
    this.credit = Math.min(this.credit + 1, MAX_CREDIT);
    // A queue that never empties is only adding delay: plan to use it up a little faster.
    this.minQueue = Math.min(this.minQueue, this.queue.length);
    if (++this.ticks >= CHECK_TICKS) {
      if (this.minQueue >= 2) this.catchUp = this.minQueue - 1;
      this.minQueue = Infinity;
      this.ticks = 0;
    }
    const out: InputState[] = [];
    if (this.queue.length && this.credit >= 1) out.push(this.use());
    if (this.queue.length && this.credit >= 1 && (this.catchUp > 0 || this.queue.length >= BACKLOG)) {
      out.push(this.use());
      if (this.catchUp > 0) this.catchUp--;
    }
    if (!this.queue.length) this.catchUp = 0;
    return out;
  }

  private use(): InputState {
    this.credit--;
    const next = this.queue.shift()!;
    if (typeof next.seq === 'number') this.ack = next.seq;
    return next;
  }

  /** Way too far behind: drop the oldest input but keep any button presses it had. */
  private dropOldest(): void {
    const dropped = this.queue.shift()!;
    const next = this.queue[0];
    next.firePressed ||= dropped.firePressed;
    next.reloadPressed ||= dropped.reloadPressed;
    next.steadyPressed ||= dropped.steadyPressed;
    next.swapPressed ||= dropped.swapPressed;
    next.interactPressed ||= dropped.interactPressed;
    next.grenadePressed ||= dropped.grenadePressed;
    next.gadgetPressed ||= dropped.gadgetPressed;
    next.gadget2Pressed ||= dropped.gadget2Pressed;
    next.meleePressed ||= dropped.meleePressed;
  }
}

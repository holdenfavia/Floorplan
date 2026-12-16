/** Text chat: shared rules for the server (cleaning, spam limit, who hears what) and the client. */

export const CHAT_MAX_LENGTH = 120; // characters in one message
export const CHAT_BURST = 5; // messages you can send back to back...
export const CHAT_REFILL = 1.5; // ...then one more every 1.5 seconds
export const CHAT_KEEP = 50; // messages the chat box remembers

/** One line in the chat box. from is '' for a server notice ("Sam joined"). */
export interface ChatLine {
  from: string;
  fromTeam: number; // -1 = notice or free-for-all (no team colour)
  text: string;
  team: boolean; // sent to teammates only
}

/** Trims a message, drops control characters and squeezes long runs of spaces. '' = nothing to send. */
export function cleanChat(text: unknown): string {
  return String(text ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CHAT_MAX_LENGTH)
    .trim();
}

/** Spam limit: a small bucket of messages that refills over time. */
export class ChatLimiter {
  private tokens = CHAT_BURST;
  private last = 0;
  /** True if a message sent at `now` (seconds) is allowed, and uses it up. */
  take(now: number): boolean {
    this.tokens = Math.min(CHAT_BURST, this.tokens + (now - this.last) / CHAT_REFILL);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

/** Should a listener on `listenerTeam` see a message from `senderTeam`? Team chat in free-for-all
 *  has no teammates, so it goes to everyone like a normal message. */
export function hearsChat(teamOnly: boolean, ffa: boolean, senderTeam: number, listenerTeam: number): boolean {
  return !teamOnly || ffa || senderTeam === listenerTeam;
}

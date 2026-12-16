/**
 * Moderator tools: shared rules for the server (and the tests).
 *
 * Only someone who knows the server's secret moderator key (the MOD_KEY setting on Fly.io) becomes a
 * moderator. The browser saves the key once (open the game with ?mod=YOUR_KEY) and sends it each time
 * it connects. Moderators type commands in the chat box, like "/kick Sam". Nobody else sees them.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

/** True if `given` is the moderator key. No key set on the server = nobody is a moderator. */
export function isModKey(given: unknown, secret: string | undefined): boolean {
  if (!secret || typeof given !== 'string' || !given) return false;
  // Compare hashes so the check takes the same time whatever was typed.
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(secret).digest();
  return timingSafeEqual(a, b);
}

export type ModCommand =
  | { cmd: 'help' }
  | { cmd: 'players' }
  | { cmd: 'kick' | 'ban' | 'mute' | 'unmute' | 'unban' | 'host'; who: string }
  | { cmd: 'bans' }
  | { cmd: 'end' }
  | { cmd: 'lobbies' }
  | { cmd: 'goto' | 'close'; code: string }
  | { cmd: 'announce'; text: string }
  | { cmd: 'doors' | 'windows' | 'walls' | 'hotbox' | 'chaos' }
  | { cmd: 'unknown'; word: string };

/** Reads a chat line as a moderator command. null = not a command (no leading slash). */
export function parseModCommand(text: string): ModCommand | null {
  if (!text.startsWith('/')) return null;
  const [word0, ...rest] = text.slice(1).trim().split(/\s+/);
  const word = (word0 ?? '').toLowerCase();
  const arg = rest.join(' ').trim();
  switch (word) {
    case 'help': case '?': return { cmd: 'help' };
    case 'players': case 'who': return { cmd: 'players' };
    case 'kick': case 'ban': case 'mute': case 'unmute': case 'unban': case 'host':
      return { cmd: word, who: arg };
    case 'bans': return { cmd: 'bans' };
    case 'end': return { cmd: 'end' };
    case 'lobbies': return { cmd: 'lobbies' };
    case 'goto': case 'join': return { cmd: 'goto', code: arg.replace(/\D/g, '') };
    case 'close': return { cmd: 'close', code: arg.replace(/\D/g, '') };
    case 'announce': case 'say': return { cmd: 'announce', text: arg };
    case 'doors': case 'windows': case 'walls': case 'hotbox': case 'chaos': return { cmd: word };
    default: return { cmd: 'unknown', word };
  }
}

/** Finds the one name that matches what the moderator typed: an exact name first (any case),
 *  else the only name that starts with it. Returns a reason when it can't pick one. */
export function matchName<T extends { name: string }>(people: T[], typed: string): T | string {
  const t = typed.trim().toLowerCase();
  if (!t) return 'Type a name after the command, like /kick Sam.';
  const exact = people.filter((p) => p.name.toLowerCase() === t);
  if (exact.length === 1) return exact[0];
  const starts = people.filter((p) => p.name.toLowerCase().startsWith(t));
  if (starts.length === 1) return starts[0];
  if (starts.length > 1) return `"${typed}" matches ${starts.map((p) => p.name).join(', ')}. Type more of the name.`;
  return `Nobody called "${typed}" here. Type /players to see names.`;
}

export const MOD_HELP = [
  'Moderator commands (only you see these):',
  '/players  list everyone in this lobby',
  '/kick NAME  send them back to the home screen',
  '/ban NAME  kick them and block them from the game',
  '/bans  list banned players   /unban NAME',
  '/mute NAME  nobody sees their chat   /unmute NAME',
  '/host NAME  make them the lobby host (/host me for you)',
  '/end  end the match in this lobby',
  '/lobbies  list every lobby, private ones too',
  '/goto CODE  jump into any lobby, even private or full',
  '/close CODE  close a lobby and send everyone home',
  '/announce TEXT  a message to every player in every lobby',
  'Fun (in a match): /doors blow every door off  /windows smash every window',
  '/walls blow open every wall  /hotbox smoke the whole map  /chaos all four',
];

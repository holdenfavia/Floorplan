/** Checks for text chat (cleaning, spam limit, team chat), run with: npm test */
import { CHAT_BURST, CHAT_MAX_LENGTH, ChatLimiter, cleanChat, hearsChat } from '../src/sim/chat';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

ok(cleanChat('  hi   there  ') === 'hi there', 'trims and squeezes spaces');
ok(cleanChat('a\nb\tc\u0000d') === 'a b c d', 'control characters become spaces');
ok(cleanChat('   ') === '' && cleanChat(undefined) === '' && cleanChat(42) === '42', 'empty and odd input');
ok(cleanChat('x'.repeat(500)).length === CHAT_MAX_LENGTH, `long messages are cut to ${CHAT_MAX_LENGTH}`);
ok(cleanChat('stack <b>on</b> me') === 'stack <b>on</b> me', 'text is kept as typed (the client shows it as text, never HTML)');

const lim = new ChatLimiter();
let sent = 0;
for (let i = 0; i < 20; i++) if (lim.take(100)) sent++;
ok(sent === CHAT_BURST, `a burst of 20 lets ${CHAT_BURST} through (${sent})`);
ok(!lim.take(100.5) && lim.take(101.6), 'one more after the refill time');
const calm = new ChatLimiter();
let calmSent = 0;
for (let t = 0; t < 60; t += 2) if (calm.take(t)) calmSent++;
ok(calmSent === 30, 'normal chatting (one every 2 s) is never blocked');

ok(hearsChat(false, false, 0, 1), 'everyone hears all-chat');
ok(hearsChat(true, false, 0, 0) && !hearsChat(true, false, 0, 1), 'team chat stays on your team');
ok(hearsChat(true, true, 0, 1), 'free-for-all: team chat goes to everyone');

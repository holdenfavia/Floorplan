/** Checks for the home screen's lobby browser (sorting, filters, labels), run with: npm test */
import { ANY_FILTER, detailLabel, filterListings, lobbyName, mapLabel, sortListings, statusLabel, type LobbyListing } from '../src/sim/lobbylist';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

const base: LobbyListing = { code: '10', name: "A's lobby", mode: 'elimination', mapPick: 'random', mapSize: 'average', timePick: 'day', players: 1, cap: 4, playing: false, round: 0 };
const L = (o: Partial<LobbyListing>): LobbyListing => ({ ...base, ...o });
const full = L({ code: '11', players: 4 });
const playing = L({ code: '12', players: 3, playing: true, round: 2 });
const waitingBig = L({ code: '13', players: 3 });
const waitingSmall = L({ code: '14', players: 1, mode: 'snd', mapPick: 'bank' });

ok(lobbyName('Holden') === "Holden's lobby", 'lobbies are named after their host');
const sorted = sortListings([full, playing, waitingSmall, waitingBig]).map((l) => l.code);
ok(sorted.join() === '13,14,12,11', `lobbies with room first, waiting before playing, busiest first, full last (${sorted})`);
ok(filterListings([full, playing], ANY_FILTER).length === 1, '"Has room" hides full lobbies');
ok(filterListings([full, playing], { ...ANY_FILTER, roomOnly: false }).length === 2, '"All" shows full lobbies');
ok(filterListings([waitingBig, waitingSmall], { ...ANY_FILTER, mode: 'snd' }).map((l) => l.code).join() === '14', 'mode filter');
ok(filterListings([waitingBig, waitingSmall], { ...ANY_FILTER, map: 'bank' }).map((l) => l.code).join() === '14', 'map filter');
ok(statusLabel(full) === 'Full' && statusLabel(playing) === 'Round 2' && statusLabel(waitingBig) === 'In lobby', 'status words');
ok(statusLabel(L({ mode: 'gungame', playing: true, round: 1 })) === 'Playing', 'free-for-all shows Playing, not a round');
ok(mapLabel(L({ mapPick: 'custom', customName: 'Cellar' })) === 'Custom: "Cellar"' && mapLabel(waitingSmall) === 'Bank', 'map names');
ok(detailLabel(L({ timePick: 'night', mapSize: 'large' })) === 'Night · Large', 'time and size line');

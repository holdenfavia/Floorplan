# Stress tests

Tools for measuring lag. Not part of the game or `npm test`.

- `npx tsx bench/server-bench.ts` runs the server's per-tick work for lobbies of 4 to 16 players on different maps, and prints the time per tick, how much of the 60-ticks-a-second budget it uses, and the size of each update sent to players.
- Browser test (needs Playwright, which cloud sessions have): start the server with `npm run build && npm start`, then
  `bench/scenario.sh <bots> <mode> <map> <size> <day|night> <name>`, for example `bench/scenario.sh 15 gungame compound gigantic night ffa`.
  It fills a lobby with fake players (`bots.mjs`), joins it in a headless browser (`client-bench.cjs`) and prints frames per second.
  `node bench/top.cjs /tmp/<name>.cpuprofile` and `node bench/callers.cjs /tmp/<name>.cpuprofile <function>` show where the time went.

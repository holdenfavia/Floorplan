import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // relative paths, so the built game works from any folder or host
  server: {
    host: true, // also reachable from other devices on your Wi-Fi
    open: true,
    // Game traffic goes to the game server (server/index.ts) on port 3000.
    proxy: { '/ws': { target: 'ws://localhost:3000', ws: true } },
  },
});

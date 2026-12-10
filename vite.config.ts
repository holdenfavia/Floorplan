import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // relative paths, so the built game works from any folder or host
  server: { open: true },
});

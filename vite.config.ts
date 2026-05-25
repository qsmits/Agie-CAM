import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  // Relative asset paths so the bundled app loads correctly when opened
  // via file:// (Electron in production).  Vite's default absolute paths
  // ('/assets/...') resolve to the filesystem root under file:// and 404.
  base: './',
  test: {
    globals: false,
    environment: 'node',
  },
});

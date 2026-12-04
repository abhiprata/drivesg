import { defineConfig } from 'vite';

// base './' lets the built site work from any sub-path, such as GitHub Pages.
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 1200 },
});

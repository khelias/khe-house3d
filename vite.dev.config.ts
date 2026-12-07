import { defineConfig } from 'vite';

// The laptop-only dev pages (dev/compiled.html, and dev/pictures.html for the picture tests, dev/flip.html for the flip measurement, dev/runtime.html for the runtime viewer):
// `npm run dev:build -- --outDir DIR --emptyOutDir`.
export default defineConfig({
  root: 'dev',
  build: { outDir: '../dev-dist', emptyOutDir: true, target: 'es2023', rollupOptions: { input: { compiled: 'dev/compiled.html', pictures: 'dev/pictures.html', flip: 'dev/flip.html', runtime: 'dev/runtime.html' } } },
});

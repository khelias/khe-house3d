import { defineConfig } from 'vite';

// The laptop-only dev page (dev/compiled.html): `npm run dev:build -- --outDir DIR --emptyOutDir`.
export default defineConfig({
  root: 'dev',
  build: { outDir: '../dev-dist', emptyOutDir: true, target: 'es2023', rollupOptions: { input: { compiled: 'dev/compiled.html' } } },
});

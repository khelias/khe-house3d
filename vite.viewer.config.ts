import { defineConfig } from 'vite';

// The standalone viewer bundle: the runtime and the viewer page as one ES module with three inside (dist/viewer/viewer.js),
// beside the page's index.html. `house3d viewer MODEL DIR` copies both, the assets and the Basis transcoder into DIR.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist/viewer',
    emptyOutDir: true,
    lib: { entry: 'src/runtime/page.ts', formats: ['es'], fileName: () => 'viewer.js' },
    rolldownOptions: { output: { codeSplitting: false } },
    sourcemap: false,
    target: 'es2023',
    chunkSizeWarningLimit: 4000,
  },
});

// The stills export's page as one module with three.js inside, written into the view folder
// (scripts/house3d-stills.sh: vite build -c scripts/house3d-stills.vite.mjs --outDir VIEW).
import { join } from 'node:path';

export default {
  root: join(import.meta.dirname, '..'),
  publicDir: false,
  logLevel: 'warn',
  build: {
    lib: { entry: 'scripts/house3d-stills-page.js', formats: ['es'], fileName: () => 'stills.js' },
    rolldownOptions: { output: { codeSplitting: false } },
    emptyOutDir: false,
    sourcemap: false,
    target: 'es2023',
    chunkSizeWarningLimit: 4000
  }
};

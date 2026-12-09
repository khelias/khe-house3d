import { defineConfig } from 'vitest/config';

// Library build: ESM and .d.ts into dist/ (the core, the compiler, the themes, the runtime and the CLI), three kept out of the bundle.
// The .d.ts come from `tsc -p tsconfig.build.json` (the runtime needs the DOM lib, the root tsconfig has none), the standalone viewer from vite.viewer.config.ts.
export default defineConfig({
  build: {
    lib: {
      entry: { index: 'src/index.ts', 'core/index': 'src/core/index.ts', 'compiler/index': 'src/compiler/index.ts', 'materials/index': 'src/materials/index.ts', 'runtime/index': 'src/runtime/index.ts', cli: 'src/cli/main.ts' },
      formats: ['es'],
    },
    rollupOptions: { external: ['three', /^three\//, /^node:/] },
    sourcemap: false,
    target: 'es2023',
  },
  test: {
    include: ['src/**/__tests__/**/*.test.ts'],
    testTimeout: 15000,
  },
});

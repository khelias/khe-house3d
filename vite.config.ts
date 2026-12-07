import { defineConfig } from 'vitest/config';
import dts from 'vite-plugin-dts';

// Library build of the framework-free core: ESM and .d.ts into dist/, three kept out of the bundle.
export default defineConfig({
  build: {
    lib: {
      entry: { index: 'src/index.ts', 'core/index': 'src/core/index.ts', 'compiler/index': 'src/compiler/index.ts', 'materials/index': 'src/materials/index.ts' },
      formats: ['es'],
    },
    rollupOptions: { external: ['three', /^three\//] },
    sourcemap: false,
    target: 'es2023',
  },
  plugins: [
    dts({
      include: ['src'],
      exclude: ['src/**/__tests__/**', 'src/runtime/**'],
      entryRoot: 'src',
      tsconfigPath: 'tsconfig.json',
    }),
  ],
  test: {
    include: ['src/**/__tests__/**/*.test.ts'],
    testTimeout: 15000,
  },
});

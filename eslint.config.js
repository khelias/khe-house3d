import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig([
  globalIgnores(['house3d/', 'tests/house3d/', 'scripts/', 'dist/', 'dev-dist/', 'node_modules/', '.venv/', 'src/core/generated/']),
  {
    files: ['**/*.ts'],
    extends: [js.configs.recommended, ...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      globals: globals.node,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    // The core runs in Node, the browser and workers with no WebGL cost: no three.js here.
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['three', 'three/*'], message: 'src/core/ is framework-free: no three.js (ADR-002).' },
            { group: ['**/compiler', '**/compiler/**', '**/materials', '**/materials/**'], message: 'src/core/ depends on neither the compiler nor a theme (ADR-002).' },
          ],
        },
      ],
    },
  },
  {
    // The compiler is renderer- and theme-agnostic: three's core classes only.
    files: ['src/compiler/**/*.ts'],
    ignores: ['src/compiler/**/__tests__/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['three/webgpu', 'three/tsl', 'three/addons/*', '!three/addons/utils'], message: 'src/compiler/ imports three core and BufferGeometryUtils only (ADR-002).' },
            { group: ['**/materials', '**/materials/*'], message: 'src/compiler/ knows no theme (ADR-002).' },
          ],
        },
      ],
    },
  },
  {
    // A theme reads the compiler through its index only, never a builder's internals.
    files: ['src/materials/**/*.ts'],
    ignores: ['src/materials/**/__tests__/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['**/compiler/*', '**/compiler/*/**', '!**/compiler/index.js', '!**/compiler/types.js'], message: 'A theme imports the compiler index (or its types), not builder internals.' }] },
      ],
    },
  },
]);

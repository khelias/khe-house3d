import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

// The picture tests (tests/pictures): `npm run test:pictures` builds the dev bundle into
// .pictures-build/ and runs them; this config only serves that build.
const PORT = 4391;
if (!existsSync('.pictures-build/pictures.html')) throw new Error('no .pictures-build: run `npm run test:pictures` (or `npm run pictures:build` first)');

export default defineConfig({
  testDir: 'tests/pictures',
  // one baseline set for the laptop and CI: no platform in the path
  snapshotPathTemplate: '{testDir}/__snapshots__/{testFilePath}/{arg}{ext}',
  retries: 0,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.02, threshold: 0.2 } },
  use: {
    baseURL: `http://localhost:${PORT}`,
    deviceScaleFactor: 1,
    viewport: { width: 1280, height: 800 },
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: { command: `python3 -m http.server ${PORT} --directory .pictures-build`, url: `http://localhost:${PORT}/pictures.html`, reuseExistingServer: false, stdout: 'ignore' },
});

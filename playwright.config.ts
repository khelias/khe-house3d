import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

// The picture tests (tests/pictures): `npm run test:pictures` builds the dev bundle into
// .pictures-build/ and runs them; this config only serves that build.
const PORT = 4391;
if (!existsSync('.pictures-build/pictures.html')) throw new Error('no .pictures-build: run `npm run test:pictures` (or `npm run pictures:build` first)');

// python's http.server listens with a backlog of 5: the burst of card and texture requests of a Foto page got ERR_CONNECTION_RESET, so serve with a deep one
const SERVE = `python3 -c "import functools, http.server as h; h.ThreadingHTTPServer.request_queue_size = 128; h.test(functools.partial(h.SimpleHTTPRequestHandler, directory='.pictures-build'), port=${PORT})"`;

export default defineConfig({
  testDir: 'tests/pictures',
  // one baseline set for the laptop and CI: no platform in the path
  snapshotPathTemplate: '{testDir}/__snapshots__/{testFilePath}/{arg}{ext}',
  // the runner's browser sometimes needs over 30 s to open a context after a heavy Foto page; a test body normally takes seconds
  timeout: 120_000,
  retries: 0,
  // one test at a time, since SwiftShader takes every core; CI's shards split the list by test, not by file
  fullyParallel: true,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  // 20 s an expectation: SwiftShader draws the foliage slowly, and the 5 s default timed out (no pixel diff) on a loaded laptop
  expect: { timeout: 20_000, toHaveScreenshot: { maxDiffPixelRatio: 0.02, threshold: 0.2 } },
  use: {
    baseURL: `http://localhost:${PORT}`,
    deviceScaleFactor: 1,
    viewport: { width: 1280, height: 800 },
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: { command: SERVE, url: `http://localhost:${PORT}/pictures.html`, reuseExistingServer: false, stdout: 'ignore' },
});

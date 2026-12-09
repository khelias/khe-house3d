import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

// Laptop-only headed measurement config (not in CI or check.sh): runs on a real GPU in a real
// browser window with no SwiftShader. Build the dev bundle first:
//   npm run pictures:build && MEASURE_OUT=/path/to/measure.json npx playwright test -c tests/measure/playwright.measure.config.ts
const PORT = 4392;
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
if (!existsSync(`${ROOT}.pictures-build/runtime.html`)) {
  throw new Error('no .pictures-build: run `npm run pictures:build` first');
}

const CHROME_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
];
const envChannel = process.env.MEASURE_CHANNEL;
const channel = envChannel === 'chromium' ? undefined : (envChannel ?? (CHROME_PATHS.some((p) => existsSync(p)) ? 'chrome' : undefined));

export default defineConfig({
  testDir: '.',
  retries: 0,
  workers: 1,
  timeout: 180_000,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    headless: false,
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  },
  projects: [
    {
      name: channel ?? 'chromium',
      use: { browserName: 'chromium', ...(channel ? { channel } : {}) },
    },
  ],
  webServer: {
    command: `python3 -m http.server ${PORT} --directory .pictures-build`,
    url: `http://localhost:${PORT}/runtime.html`,
    // Playwright runs the command in this config's folder; the bundle sits at the repo root.
    cwd: ROOT,
    reuseExistingServer: false,
    stdout: 'ignore',
  },
});

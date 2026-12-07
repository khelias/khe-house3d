// Real-GPU measurements on a headed browser window (Step 7 of house3d-v2-m3a-finish):
// writes one JSON report to MEASURE_OUT (default: tests/measure/measure-results.json).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

interface RuntimeHandle {
  viewer: {
    backend: string;
    lights: { lights: readonly unknown[] };
    theme: { setDetail?(on: boolean): void };
    setLayer(id: string, on: boolean): void;
    quality(): { level: { index: number; pixelRatio: number; shadowMap: number; detail: boolean; lights: boolean } | null; frameMs: number };
    invalidate(): void;
  } | null;
  measureFrames(count: number, warm?: number): Promise<{ medianRafMs: number | null; medianGpuMs: number | null }>;
  measureNextFrame(action?: () => void): Promise<{ frameMs: number; gpuMs: number | null }>;
}

type MeasureWin = Window & { __ready?: boolean; runtime?: RuntimeHandle };

interface LightsSample {
  mode: string;
  backend: string | null;
  realLights: number;
  medianRafMs: number | null;
  medianGpuMs: number | null;
  errors: string[];
}

interface TulevikSample {
  warmUp: boolean;
  backend: string | null;
  frameMs: number | null;
  gpuMs: number | null;
  errors: string[];
}

interface GovernorSample {
  throttleRate: number;
  startLevel: number | null;
  levelAfter10s: number | null;
  endLevel: number | null;
  transitions: { tMs: number; level: number }[];
  doubleOscillation: boolean;
  errors: string[];
}

interface DetailSample {
  backend: string | null;
  detailOn: { medianRafMs: number | null; medianGpuMs: number | null };
  detailOff: { medianRafMs: number | null; medianGpuMs: number | null };
  gpuSavedPct: number | null;
  errors: string[];
}

const results: {
  timestamp: string;
  a_lights: LightsSample[];
  b_tulevik: TulevikSample[];
  c_governor: GovernorSample[];
  d_detail: DetailSample | null;
} = {
  timestamp: new Date().toISOString(),
  a_lights: [],
  b_tulevik: [],
  c_governor: [],
  d_detail: null,
};

const round2 = (v: number | null): number | null => (v === null ? null : Math.round(v * 100) / 100);

async function openRuntime(page: Page, query: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/runtime.html?${query}`);
  await page.waitForFunction(() => (window as MeasureWin).__ready === true, null, { timeout: 60_000 });
  return errors;
}

test.describe.serial('real-window GPU measurements', () => {
  test.afterAll(() => {
    const outPath = resolve(process.env.MEASURE_OUT ?? 'tests/measure/measure-results.json');
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(results, null, 2)}\n`);
    console.info(`wrote measurements to ${outPath}`);
  });

  test('(a) fixture-demo night with 8 real lights: default vs ClusteredLighting on WebGPU and WebGL2', async ({ context }) => {
    const cases = [
      { mode: 'webgpu-default', q: 'forcewebgl=0&clustered=0' },
      { mode: 'webgpu-clustered', q: 'forcewebgl=0&clustered=1' },
      { mode: 'webgl2-default', q: 'forcewebgl=1&clustered=0' },
      { mode: 'webgl2-clustered', q: 'forcewebgl=1&clustered=1' },
    ];
    for (const c of cases) {
      const page = await context.newPage();
      const errors: string[] = [];
      let backend: string | null = null;
      let realLights = 0;
      let medianRafMs: number | null = null;
      let medianGpuMs: number | null = null;
      try {
        const pageErrors = await openRuntime(page, `theme=real&fixture=fixture-demo&sun=-8&lights=8&governor=0&panel=0&timestamps=1&${c.q}`);
        const data = await page.evaluate(async () => {
          const rt = (window as MeasureWin).runtime!;
          const v = rt.viewer!;
          const m = await rt.measureFrames(60, 15);
          return { backend: v.backend, realLights: v.lights.lights.length, medianRafMs: m.medianRafMs, medianGpuMs: m.medianGpuMs };
        });
        errors.push(...pageErrors);
        backend = data.backend;
        realLights = data.realLights;
        medianRafMs = round2(data.medianRafMs);
        medianGpuMs = round2(data.medianGpuMs);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      } finally {
        await page.close();
      }
      results.a_lights.push({ mode: c.mode, backend, realLights, medianRafMs, medianGpuMs, errors });
    }
    expect(results.a_lights).toHaveLength(4);
  });

  test('(b) Tulevik toggle first-frame time with and without warm-up', async ({ context }) => {
    for (const warmUp of [true, false]) {
      const page = await context.newPage();
      try {
        const errors = await openRuntime(
          page,
          `theme=real&fixture=fixture-demo&sun=-8&off=future&governor=0&panel=0&timestamps=1${warmUp ? '' : '&nowarm=1'}`,
        );
        const data = await page.evaluate(async () => {
          const rt = (window as MeasureWin).runtime!;
          const v = rt.viewer!;
          const m = await rt.measureNextFrame(() => v.setLayer('future', true));
          return { backend: v.backend, frameMs: m.frameMs, gpuMs: m.gpuMs };
        });
        results.b_tulevik.push({
          warmUp,
          backend: data.backend,
          frameMs: round2(data.frameMs),
          gpuMs: round2(data.gpuMs),
          errors,
        });
      } finally {
        await page.close();
      }
    }
    expect(results.b_tulevik).toHaveLength(2);
  });

  test('(c) governor under CPU throttling 4x and 6x: level after 10 s and no double oscillation in 30 s', async ({ context }) => {
    for (const rate of [4, 6]) {
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      try {
        await cdp.send('Emulation.setCPUThrottlingRate', { rate });
        const errors = await openRuntime(page, 'theme=photo&fixture=fixture-demo&sun=40&panel=0');
        const data = await page.evaluate(async () => {
          const v = (window as MeasureWin).runtime!.viewer!;
          const t0 = performance.now();
          const startLevel = v.quality().level?.index ?? null;
          let lastLevel = startLevel;
          let levelAfter10s: number | null = null;
          const transitions: { tMs: number; level: number }[] = [];
          await new Promise<void>((resolveRun) => {
            const step = () => {
              const elapsed = performance.now() - t0;
              const cur = v.quality().level?.index ?? null;
              if (cur !== null && cur !== lastLevel) {
                transitions.push({ tMs: Math.round(elapsed), level: cur });
                lastLevel = cur;
              }
              if (levelAfter10s === null && elapsed >= 10_000) levelAfter10s = cur;
              if (elapsed >= 30_000) {
                resolveRun();
                return;
              }
              v.invalidate();
              requestAnimationFrame(step);
            };
            v.invalidate();
            requestAnimationFrame(step);
          });
          const endLevel = v.quality().level?.index ?? null;
          // count rise-then-fall cycles within the 30 s window (lower index = higher quality)
          let cycles = 0;
          let sawRise = false;
          let prev = startLevel;
          for (const tr of transitions) {
            if (prev !== null) {
              if (tr.level < prev) sawRise = true;
              else if (tr.level > prev && sawRise) {
                cycles++;
                sawRise = false;
              }
            }
            prev = tr.level;
          }
          return { startLevel, levelAfter10s, endLevel, transitions, doubleOscillation: cycles >= 2 };
        });
        results.c_governor.push({ throttleRate: rate, ...data, errors });
      } finally {
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {});
        await page.close();
      }
    }
    expect(results.c_governor).toHaveLength(2);
  });

  test('(d) Foto GPU time with detail normal maps on vs off', async ({ page }) => {
    const errors = await openRuntime(page, 'theme=photo&fixture=fixture-demo&sun=40&governor=0&panel=0&timestamps=1');
    const data = await page.evaluate(async () => {
      const rt = (window as MeasureWin).runtime!;
      const v = rt.viewer!;
      v.theme.setDetail?.(true);
      const on = await rt.measureFrames(60, 15);
      v.theme.setDetail?.(false);
      const off = await rt.measureFrames(60, 15);
      v.theme.setDetail?.(true);
      return { backend: v.backend, on, off };
    });
    const onGpu = round2(data.on.medianGpuMs);
    const offGpu = round2(data.off.medianGpuMs);
    const gpuSavedPct = onGpu && offGpu !== null ? round2(((onGpu - offGpu) / onGpu) * 100) : null;
    results.d_detail = {
      backend: data.backend,
      detailOn: { medianRafMs: round2(data.on.medianRafMs), medianGpuMs: onGpu },
      detailOff: { medianRafMs: round2(data.off.medianRafMs), medianGpuMs: offGpu },
      gpuSavedPct,
      errors,
    };
    expect(results.d_detail).not.toBeNull();
  });
});

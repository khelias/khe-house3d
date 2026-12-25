// Real-GPU measurements on a headed browser window (Step 7 of house3d-v2-m3a-finish):
// writes one JSON report to MEASURE_OUT (default: tests/measure/measure-results.json).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { Level } from '../../src/runtime/governor.js';

interface RuntimeHandle {
  viewer: {
    backend: string;
    lights: { lights: readonly unknown[] };
    setLayer(id: string, on: boolean): void;
    quality(): { level: Level | null; frameMs: number };
    invalidate(): void;
    setSeason(season: 'summer' | 'winter' | 'auto'): void;
    reset(): void;
    assembled: { root: { traverse(f: (o: { isMesh?: boolean; visible: boolean; castShadow: boolean; userData: Record<string, unknown> }) => void): void }; stats(): { triangles: number; drawCalls: number; shadowDraws: number } };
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

interface FoliageSample {
  season: string;
  backend: string | null;
  variant: string;
  triangles: number | null;
  shadowDraws: number | null;
  medianRafMs: number | null;
  medianGpuMs: number | null;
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

const results: {
  timestamp: string;
  a_lights: LightsSample[];
  b_tulevik: TulevikSample[];
  c_governor: GovernorSample[];
  e_foliage: FoliageSample[];
} = {
  timestamp: new Date().toISOString(),
  a_lights: [],
  b_tulevik: [],
  c_governor: [],
  e_foliage: [],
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

  test('(e) Foto foliage: GPU time with the cards shown and hidden, and with their shadows on and off, in both seasons', async ({ context }) => {
    for (const forcewebgl of [0, 1]) {
      const page = await context.newPage();
      try {
        const errors = await openRuntime(page, `theme=photo&fixture=fixture-demo&sun=40&governor=0&panel=0&timestamps=1&instant=1&forcewebgl=${forcewebgl}`);
        const data = await page.evaluate(async () => {
          const rt = (window as MeasureWin).runtime!, v = rt.viewer!;
          const cards = (f: (o: { visible: boolean; castShadow: boolean }) => void): void => v.assembled.root.traverse((o) => { if (o.isMesh && (o.userData.class === 'card' || o.userData.prop === 'card')) f(o); });
          const out: { season: string; variant: string; triangles: number; shadowDraws: number; medianRafMs: number | null; medianGpuMs: number | null }[] = [];
          for (const season of ['summer', 'winter'] as const) {
            v.setSeason(season);
            for (const variant of ['all', 'no-card-shadows', 'cards-hidden'] as const) {
              cards((o) => { o.visible = variant !== 'cards-hidden'; o.castShadow = variant === 'all'; });
              v.invalidate();
              const m = await rt.measureFrames(60, 15), st = v.assembled.stats();
              out.push({ season, variant, triangles: st.triangles, shadowDraws: st.shadowDraws, medianRafMs: m.medianRafMs, medianGpuMs: m.medianGpuMs });
            }
            cards((o) => { o.visible = true; o.castShadow = true; });
          }
          return { backend: v.backend, out };
        });
        for (const r of data.out) results.e_foliage.push({ ...r, backend: data.backend, medianRafMs: round2(r.medianRafMs), medianGpuMs: round2(r.medianGpuMs), errors });
      } finally {
        await page.close();
      }
    }
    expect(results.e_foliage).toHaveLength(12);
  });

  test('(c) governor under CPU throttling 4x and 6x: level after 10 s and no double oscillation in 30 s', async ({ context }) => {
    for (const rate of [4, 6]) {
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      try {
        const errors = await openRuntime(page, 'theme=photo&fixture=fixture-demo&sun=40&panel=0');
        await cdp.send('Emulation.setCPUThrottlingRate', { rate });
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
});

// (f) Moving: an orbit drag and a wheel zoom in winter at night, with the snow falling and not, and with the car driving in; Päris and Foto,
// WebGPU and WebGL2, at phone and desktop width, then the same gesture on v1's build of the same house (V1_URL, served from a
// `house3d_viewer.py` build of a checkout from before 0.2.0 plus its cmp page; skipped when not reachable). Frames over 33 ms, the median and 95th percentile frame time, and
// the renders per frame. SHOTS=DIR also writes the overcast day and the wash under the eaves.
const V1_URL = process.env.V1_URL ?? 'http://localhost:4411/cmp.html?pos=22,14,24&tgt=8,1,5&style=real';
const SHOTS = process.env.SHOTS;
interface MovingSample { who: string; backend: string; width: number; scenario: string; frames: number; over33: number; p50: number; p95: number; maxRenders: number | null }
/** An orbit drag and a wheel zoom on the page's canvas (the car driving in when `drive`): frames over 33 ms, p50 and p95 frame time, renders per frame. */
async function gesture(page: Page, drive: boolean): Promise<Omit<MovingSample, 'who' | 'backend' | 'width' | 'scenario'>> {
  await page.evaluate(() => {
    const w = window as unknown as { __dts: number[]; __run: boolean; runtime?: { viewer: { renderer: { render: (...a: unknown[]) => unknown } } }; __renders: number; __perFrame: number[] };
    w.__dts = []; w.__run = true; w.__renders = 0; w.__perFrame = [];
    const r = w.runtime?.viewer.renderer;
    if (r) { const render = r.render.bind(r); r.render = (...a) => (w.__renders++, render(...a)); }
    let last = performance.now(), seen = 0;
    const tick = (t: number): void => { w.__dts.push(t - last); last = t; w.__perFrame.push(w.__renders - seen); seen = w.__renders; if (w.__run) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  const box = (await page.locator('canvas').first().boundingBox())!;
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 40; i++) {
    await page.mouse.move(cx + i * 6, cy + i * 1.5);
    if (drive && i === 5) await page.evaluate(() => (window as unknown as { runtime: { viewer: { setCar(s: string): void } } }).runtime.viewer.setCar('arrive'));
  }
  await page.mouse.up();
  for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, i < 5 ? -240 : 240); await page.waitForTimeout(40); }
  await page.waitForTimeout(500);
  return page.evaluate(() => {
    const w = window as unknown as { __dts: number[]; __run: boolean; __perFrame: number[]; runtime?: unknown };
    w.__run = false;
    const dts = w.__dts.slice(2), sorted = [...dts].sort((a, b) => a - b);
    const at = (q: number): number => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]! * 10) / 10;
    return { frames: dts.length, over33: dts.filter((d) => d > 33).length, p50: at(0.5), p95: at(0.95), maxRenders: w.runtime ? Math.max(...w.__perFrame.slice(2)) : null };
  });
}

test('(f) moving in winter at night: orbit, wheel zoom and a drive, against v1', async ({ context }) => {
  test.setTimeout(1_800_000);
  const out: MovingSample[] = [];
  for (const width of [390, 1280]) {
    const size = { width, height: width === 390 ? 844 : 800 };
    for (const theme of ['real', 'photo']) for (const gl of ['', '&forcewebgl=1']) for (const scenario of ['orbit', 'orbit+snow', 'drive+snow']) {
      const page = await context.newPage();
      await page.setViewportSize(size);
      try {
        // falling snow keeps the loop drawing, so the page never goes idle: the stats line is the sign it is up
        await page.goto(`/runtime.html?theme=${theme}&fixture=fixture-demo&season=winter&sun=-8&panel=0&governor=0&car=${scenario.startsWith('drive') ? 'away' : 'parked'}${scenario.includes('snow') ? '&snowfall=1' : ''}${gl}`);
        await page.waitForFunction(() => /quality:/.test(document.getElementById('stats')?.textContent ?? ''), null, { timeout: 90_000 });
        await page.waitForTimeout(1500);
        const backend = await page.evaluate(() => (window as MeasureWin).runtime!.viewer!.backend);
        out.push({ who: `v2 ${theme}`, backend, width, scenario, ...(await gesture(page, scenario.startsWith('drive'))) });
      } finally { await page.close(); }
    }
    const v1 = await context.newPage();
    await v1.setViewportSize(size);
    try {
      if ((await v1.goto(V1_URL).catch(() => null))?.ok()) {
        await v1.waitForSelector('canvas', { timeout: 30_000 });
        await v1.waitForTimeout(4000);
        out.push({ who: 'v1 real', backend: 'WebGL2', width, scenario: 'orbit+snow', ...(await gesture(v1, false)) });
      }
    } finally { await v1.close(); }
  }
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await openRuntime(page, 'theme=photo&fixture=fixture-demo&season=winter&sun=40&panel=0&governor=0&instant=1');
    await page.waitForTimeout(1500);
    await page.screenshot({ path: resolve(SHOTS, 'foto-overcast-winter-day.png') });
    await page.evaluate(() => { const v = (window as MeasureWin).runtime!.viewer! as unknown as { setSunAltitude(a: number): void; setSky(s: string | null): void }; v.setSky('clear'); });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: resolve(SHOTS, 'foto-clear-winter-day.png') });
    await page.goto('/runtime.html?theme=real&fixture=fixture-demo&season=winter&sun=-8&panel=0&governor=0&instant=1');
    await page.waitForFunction(() => (window as MeasureWin).__ready === true, null, { timeout: 60_000 });
    await page.evaluate(() => { const v = (window as MeasureWin).runtime!.viewer! as unknown as { camera: { position: { set(...a: number[]): void } }; controls: { target: { set(...a: number[]): void }; update(): void }; invalidate(): void }; v.camera.position.set(8, 3.4, -5.5); v.controls.target.set(8, 2.5, -0.7); v.controls.update(); v.invalidate(); });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: resolve(SHOTS, 'paris-winter-night-eaves-wash.png') });
    await page.close();
  }
  console.info(JSON.stringify(out, null, 1));
  writeFileSync(resolve(process.env.MEASURE_OUT ? dirname(process.env.MEASURE_OUT) : '.', 'measure-moving.json'), JSON.stringify(out, null, 1));
  expect(out.filter((o) => o.who !== 'v1 real').length).toBe(24);
});

// (g) Tulevik as the HA card runs it on a phone or tablet: the light tier (quality=low, no real lights), the governor off (a fixed
// pixel ratio), winter with the snow falling and not (the card lets it fall), CPU throttled 4x and 6x, 2 s standing (the snow keeps
// the loop drawing) and an orbit drag and zoom, with Tulevik off and then switched on in the same page, and the longest frame right
// after the switch. GPU time is the median of 30 still frames at the same camera. MEASURE_MODEL=<url under .pictures-build> adds a real house (laptop only:
// copy it in for the run, delete it after, never commit or quote it).
interface TulevikMoving { house: string; theme: string; snow: boolean; rate: number; future: boolean; switchMs: number | null; idle: { frames: number; over33: number; p95: number }; backend: string; draws: number; triangles: number; gpuMs: number | null; frames: number; over33: number; p50: number; p95: number; futureItems: number }
test('(g) Tulevik on and off in the light tier under CPU throttling, orbiting', async ({ context }) => {
  test.setTimeout(1_800_000);
  const out: TulevikMoving[] = [];
  const houses: [string, string][] = [['fixture-model', 'fixture=fixture-model'], ...(process.env.MEASURE_MODEL ? [['real', `model=${encodeURIComponent(process.env.MEASURE_MODEL)}`] as [string, string]] : [])];
  for (const [house, q] of houses) for (const theme of ['real', 'photo']) for (const snow of [false, true]) for (const rate of [4, 6]) {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    const cdp = await context.newCDPSession(page);
    try {
      // falling snow keeps the loop drawing, so the page never goes idle: the stats line is the sign it is up
      await page.goto(`/runtime.html?theme=${theme}&${q}&season=winter&sun=30&quality=low&governor=0&panel=0&timestamps=1&off=future${snow ? '&snowfall=1' : '&instant=1'}`);
      await page.waitForFunction(() => /quality:/.test(document.getElementById('stats')?.textContent ?? ''), null, { timeout: 90_000 });
      await page.waitForTimeout(1500);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate });
      for (const future of [false, true]) {
        // the longest of the first 12 frames after the switch (a first draw that builds what the warm-up left was the stall)
        let switchMs: number | null = null;
        if (future) {
          switchMs = await page.evaluate(async () => {
            const v = (window as MeasureWin).runtime!.viewer!, frames: number[] = [];
            let last = performance.now();
            v.setLayer('future', true);
            for (let i = 0; i < 12; i++) { v.invalidate(); const t = await new Promise<number>((res) => requestAnimationFrame(res)); frames.push(t - last); last = t; }
            return Math.round(Math.max(...frames));
          });
          await page.waitForTimeout(1500);
        }
        const still = await page.evaluate(async () => {
          const rt = (window as MeasureWin).runtime!, v = rt.viewer!, st = v.assembled.stats();
          let items = 0;
          v.assembled.root.traverse((o) => { if (o.isMesh && o.visible && o.userData.group === 'future') items++; });
          const m = await rt.measureFrames(30, 5);
          return { backend: v.backend, draws: st.drawCalls, triangles: st.triangles, gpuMs: m.medianGpuMs, futureItems: items };
        });
        const idle = await page.evaluate(async () => {
          const dts: number[] = [];
          let last = performance.now();
          const t0 = last;
          await new Promise<void>((res) => { const f = (t: number): void => { dts.push(t - last); last = t; if (t - t0 < 2000) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
          const s = dts.slice(1).sort((a, b) => a - b);
          return { frames: s.length, over33: s.filter((d) => d > 33).length, p95: Math.round(s[Math.floor(s.length * 0.95)]! * 10) / 10 };
        });
        out.push({ house, theme, snow, rate, future, switchMs, idle, ...still, gpuMs: round2(still.gpuMs), ...(await gesture(page, false)) });
        // the gesture leaves the camera where it went: back home for the next run
        await page.evaluate(() => (window as MeasureWin).runtime!.viewer!.reset());
        await page.waitForTimeout(800);
      }
    } finally {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {});
      await page.close();
    }
  }
  console.info(JSON.stringify(out, null, 1));
  writeFileSync(resolve(process.env.MEASURE_OUT ? dirname(process.env.MEASURE_OUT) : '.', 'measure-tulevik.json'), JSON.stringify(out, null, 1));
  expect(out.length).toBe(houses.length * 16);
});

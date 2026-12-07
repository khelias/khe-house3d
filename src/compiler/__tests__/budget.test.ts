import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { loadModel } from '../../core/index.js';
import { compileScene } from '../index.js';
import { FIXTURES, modelOf } from './parity-helpers.js';
import { WIREFRAME } from './options.js';

const compiled = (f: (typeof FIXTURES)[number]) => compileScene(modelOf(f), WIREFRAME);

describe('compiled scene budgets (ADR-002 point 8, fixture-demo)', () => {
  const demo = compileScene(modelOf('fixture-demo.md'), WIREFRAME);
  test('draw calls (fills + edges) <= 100', () => expect(demo.stats.fillBatches + demo.stats.edgeBatches).toBeLessThanOrEqual(100));
  test('shadow draws <= 60', () => expect(demo.stats.shadowBatches).toBeLessThanOrEqual(60));
  test('triangles <= 150000', () => expect(demo.stats.triangles).toBeLessThanOrEqual(150_000));
  // CPU time, not wall time: the suite runs in parallel, so wall time swings. 80 ms is the budget on the reference
  // machine (a laptop); a GitHub runner's cores take about three times as long for the same work (150 ms measured
  // for this compile on 2026-12-07), so CI holds 250 ms, which still catches a compile that has gone slower by far.
  const BUILD_CPU_MS = process.env.CI ? 250 : 80;
  test(`build <= ${BUILD_CPU_MS} ms of CPU (best of 5 warm samples)`, () => {
    const model = modelOf('fixture-demo.md');
    compileScene(model, WIREFRAME);
    // A sample is the mean of 4 builds: Windows counts CPU time in 15.6 ms steps, too coarse for one.
    const cpu = (): number => {
      const before = process.cpuUsage();
      for (let i = 0; i < 4; i++) compileScene(model, WIREFRAME);
      const used = process.cpuUsage(before);
      return (used.user + used.system) / 4000;
    };
    expect(Math.min(...Array.from({ length: 5 }, cpu))).toBeLessThanOrEqual(BUILD_CPU_MS);
  });
  test('prints the counts', () => {
    console.info('fixture-demo', JSON.stringify(demo.stats));
  });
});

describe('bands follow the storeys', () => {
  test.each([
    ['fixture-model.md', 1],
    ['fixture-twostorey.md', 2],
    ['fixture-storeys.md', 3],
    ['fixture-demo.md', 1],
  ] as const)('%s', (f, bands) => {
    const c = compiled(f);
    expect(c.bands).toBeGreaterThanOrEqual(1);
    expect(c.batches.every((b) => b.band >= -1 && b.band < c.bands)).toBe(true);
    expect(c.batches.some((b) => b.band === -1)).toBe(true);
    expect(c.bands).toBe(bands);
  });
});

describe('a model without surroundings', () => {
  test('compiles and holds no surroundings group', () => {
    const model = modelOf('fixture-model.md');
    delete (model as { surroundings?: unknown }).surroundings;
    const c = compileScene(model, WIREFRAME);
    expect(c.groups).not.toContain('surroundings');
  });
});

const REAL = new URL('../../../../../repos/khe-meta/house/house-model.md', import.meta.url);
describe.skipIf(!existsSync(REAL))('the real house, when at hand', () => {
  test('compiles, with its bands and counts in range', () => {
    const c = compileScene(loadModel(readFileSync(REAL, 'utf-8')), WIREFRAME);
    expect(c.bands).toBeGreaterThanOrEqual(1);
    expect(c.stats.triangles).toBeLessThanOrEqual(150_000);
    console.info('real house', JSON.stringify(c.stats));
  });
});

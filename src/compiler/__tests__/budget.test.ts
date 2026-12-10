import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { loadModel } from '../../core/index.js';
import { compileScene, sceneStats } from '../index.js';
import type { CompileOptions, MaterialRole } from '../types.js';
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
  // for this compile), so CI holds 250 ms, which still catches a compile that has gone slower by far.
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

// What a Foto-high theme asks for: the foliage tier (cards, branches, edge tufts) on top of the lit classes. The class per role
// is the role itself here (the theme-free count of fills); a theme's own classes only merge more.
// The roles that share a class in a lit theme take it (the lit table puts snow, the tree, the tyres, the car and the baubles in matt, the lights in glow, the dust and the trampoline's net in sheer).
const LIT_CLASS: Partial<Record<MaterialRole, string>> = { snow: 'matt', farSnow: 'matt', hedgeWinter: 'card', carLampRear: 'glow', spruce: 'matt', tyre: 'matt', car: 'matt', baubleRed: 'matt', baubleGold: 'matt', baubleSilver: 'matt', led: 'glow', halo: 'glow', beam: 'glow', wash: 'glow', cable: 'matt', carLamp: 'glow', fanFill: 'glow', dust: 'sheer', net: 'sheer', cut: 'matt', anthracite: 'matt', trunk: 'matt', cabinet: 'matt', timber: 'matt', frame: 'matt' };
const FOLIAGE: CompileOptions = { classOf: (role) => LIT_CLASS[role] ?? role, decor: true, edges: false, foliage: 'high' };
describe('compiled scene budgets with a foliage tier (ADR-002 point 8, fixture-demo)', () => {
  const foto = compileScene(modelOf('fixture-demo.md'), FOLIAGE);
  const seasons = (['summer', 'winter'] as const).map((s) => [s, sceneStats(foto.batches, foto.edges, 0, s)] as const);
  test.each(seasons)('%s: draw calls <= 100, shadow draws <= 60, triangles <= 150000', (_s, st) => {
    expect(st.fillBatches + st.edgeBatches).toBeLessThanOrEqual(100);
    expect(st.shadowBatches).toBeLessThanOrEqual(60);
    expect(st.triangles).toBeLessThanOrEqual(150_000);
  });
  test('the grass (the tufts) is at most 15000 triangles', () => {
    const grass = foto.batches.filter((b) => b.roles.includes('tuft')).reduce((n, b) => n + b.geometry.attributes.position!.count / 3, 0);
    expect(grass).toBeGreaterThan(0);
    expect(grass).toBeLessThanOrEqual(15_000);
  });
  // The Foto-high build with its cards, branches and tufts took 61 ms of CPU on the reference laptop, so 92 ms
  // (1.5 times) there; a runner's cores take several times as long, so CI holds three times that.
  const FOTO_BUILD_CPU_MS = process.env.CI ? 280 : 92;
  test(`build <= ${FOTO_BUILD_CPU_MS} ms of CPU (best of 5 warm samples)`, () => {
    const model = modelOf('fixture-demo.md');
    compileScene(model, FOLIAGE);
    const cpu = (): number => {
      const before = process.cpuUsage();
      for (let i = 0; i < 4; i++) compileScene(model, FOLIAGE);
      const used = process.cpuUsage(before);
      return (used.user + used.system) / 4000;
    };
    expect(Math.min(...Array.from({ length: 5 }, cpu))).toBeLessThanOrEqual(FOTO_BUILD_CPU_MS);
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
  test('with a foliage tier it stays within the triangle and grass budgets in both seasons', () => {
    const c = compileScene(loadModel(readFileSync(REAL, 'utf-8')), FOLIAGE);
    for (const season of ['summer', 'winter'] as const) expect(sceneStats(c.batches, c.edges, 0, season).triangles).toBeLessThanOrEqual(150_000);
    expect(c.batches.filter((b) => b.roles.includes('tuft')).reduce((n, b) => n + b.geometry.attributes.position!.count / 3, 0)).toBeLessThanOrEqual(15_000);
  });
});

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { compileScene, ROLES, type CompileOptions } from '../../compiler/index.js';
import { loadModel } from '../../core/index.js';
import { FIXTURES, modelOf } from '../../compiler/__tests__/parity-helpers.js';
import { LIT_CLASSES, LIT_CLASS_OF, litClassOf } from '../classes.js';
import { PLAIN_FINISH } from '../../compiler/__tests__/options.js';

const LIT: CompileOptions = { classOf: litClassOf, decor: true, edges: false };
const REAL = new URL('../../../../../repos/khe-meta/house/house-model.md', import.meta.url);

describe('the lit class table', () => {
  test('is total, and every class is used', () => {
    expect(Object.keys(LIT_CLASS_OF).sort()).toEqual([...ROLES].sort());
    expect(new Set(Object.values(LIT_CLASS_OF))).toEqual(new Set(LIT_CLASSES));
  });
  test('a role with its own finish leaves a shared class, a lone class keeps its name', () => {
    const finish = { ...PLAIN_FINISH, surfaces: { oak: { color: '#fff', roughness: 0.2 }, steel: { color: '#fff', metalness: 0.1 } } };
    expect(litClassOf('oak', finish)).toBe('matt:oak');
    expect(litClassOf('steel', finish)).toBe('steel');
    expect(litClassOf('oak', PLAIN_FINISH)).toBe('matt');
  });
});

describe.each(FIXTURES)('classes x bands on %s', (fixture) => {
  const c = compileScene(modelOf(fixture), LIT);
  test('stays within the material budget', () => expect(c.stats.classBands).toBeLessThanOrEqual(40));
  test('prints the arithmetic', () => {
    const perBand: Record<string, string[]> = {};
    for (const b of c.batches) (perBand[b.band] ??= []).push(b.class);
    writeFileSync(`/private/tmp/claude-501/s/541381973110/scratchpad/counts-${fixture}.txt`, `bands=${c.bands} classesXbands=${c.stats.classBands} fills=${c.stats.fillBatches} shadow=${c.stats.shadowBatches} tris=${c.stats.triangles}`);
  });
});

describe.skipIf(!existsSync(REAL))('classes x bands on the real house', () => {
  test('prints the arithmetic, under the draw-call budget', () => {
    const c = compileScene(loadModel(readFileSync(REAL, 'utf-8')), LIT);
    writeFileSync('/private/tmp/claude-501/s/541381973110/scratchpad/real-counts.txt', JSON.stringify(c.stats));
    expect(c.stats.fillBatches + c.stats.edgeBatches).toBeLessThanOrEqual(100);
    expect(c.stats.classBands).toBeLessThanOrEqual(40);
  });
});

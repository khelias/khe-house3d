// Edge tufts (a foliage tier's ground detail): inside the lot, outside every keep-out and the pit, deterministic,
// and within the grass budget of ADR-002 point 8.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { loadModel } from '../../core/index.js';
import { blocked, MAX_TUFTS, shapesOf, tuftPlaces } from '../build/tufts.js';
import { inside } from '../build/outdoor-slabs.js';
import { collectParts, contextOf } from '../index.js';
import { FIXTURES, modelOf } from './parity-helpers.js';

const REAL = new URL('../../../../../repos/khe-meta/house/house-model.md', import.meta.url);
const GRASS_TRIANGLES = 15_000;
const grassTriangles = (model: ReturnType<typeof modelOf>, tier: 'low' | 'high'): number =>
  collectParts(model, 'ground', [], [], tier).filter((p) => p.role === 'tuft').reduce((n, p) => n + p.geometry.attributes.position!.count / 3, 0);

describe.each(FIXTURES)('tufts on %s', (f) => {
  const model = modelOf(f), pit = contextOf(model).pit, places = tuftPlaces(model, pit);
  test('there are some, at most MAX_TUFTS', () => {
    expect(places.length).toBeGreaterThan(0);
    expect(places.length).toBeLessThanOrEqual(MAX_TUFTS);
  });
  test('every one is inside the lot, outside every keep-out and the pit', () => {
    const lot = model.site.lot, shapes = shapesOf(model, pit);
    for (const p of places) {
      if (lot.length >= 3) expect(inside(p, lot), `${p.join()} in the lot`).toBe(true);
      expect(blocked(shapes, p), `${p.join()} in a keep-out`).toBe(false);
    }
  });
  test('the same model gives the same places twice', () => expect(tuftPlaces(model, pit)).toEqual(places));
  test('one tuft part on the high tier, none on the low tier or without one; 4 triangles a tuft within the grass budget', () => {
    expect(grassTriangles(model, 'low')).toBe(0);
    expect(collectParts(model, 'ground').some((p) => p.role === 'tuft')).toBe(false);
    expect(grassTriangles(model, 'high')).toBe(4 * places.length);
    expect(grassTriangles(model, 'high')).toBeLessThanOrEqual(GRASS_TRIANGLES);
  });
});

test('a tuft part is static, receives the shadow, casts none and carries a grey shade, an up normal and a uv', () => {
  const tuft = collectParts(modelOf('fixture-demo.md'), 'ground', [], [], 'high').find((p) => p.role === 'tuft')!;
  const g = tuft.geometry, n = g.attributes.position!.count;
  expect([tuft.group, tuft.receive, tuft.cast, tuft.band]).toEqual(['static', true, false, -1]);
  expect(n % 12).toBe(0);
  expect(g.attributes.normal!.getY(0)).toBe(1);
  expect(g.attributes.color!.count).toBe(n);
  expect(g.attributes.uv!.count).toBe(n);
});

describe.skipIf(!existsSync(REAL))('the real house, when at hand', () => {
  test('its tufts stay in the grass budget', () => {
    expect(grassTriangles(loadModel(readFileSync(REAL, 'utf-8')), 'high')).toBeLessThanOrEqual(GRASS_TRIANGLES);
  });
});

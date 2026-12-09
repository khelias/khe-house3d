// Winter's snow against v1 (v1-stats.json `real.winter` and the winter, trees and future layers): the roofs', garage's, paving's
// and hedges' snow, the crowns' caps and the PV panels' blankets, per fixture, and what Foto and Simple leave out of the season.
import { describe, expect, test } from 'vitest';
import { collectParts, compileScene } from '../index.js';
import type { Part } from '../types.js';
import { WIREFRAME } from './options.js';
import { FIXTURES, expectLayerParity, expectPartParity, modelOf, v1Real, type Fixture } from './parity-helpers.js';

const all = new Map<Fixture, Part[]>();
const partsOf = (f: Fixture): Part[] => (all.has(f) ? all.get(f)! : (all.set(f, collectParts(modelOf(f))), all.get(f)!));
const winterLayer = (f: Fixture): Part[] => partsOf(f).filter((p) => p.layer === 'winter');

// What v2 draws that v1 has no mesh for: the lawn's and the land's snow are sheets here and a colour the ground layer's snow() sets in v1 (the
// theme-free count has no ground to blend), the LEDs are Points in v1 (parity-festive.test.ts) and the cable a line.
const V2_ONLY = new Set(['ground-snow', 'land-snow']);

describe('winter layer parity with v1 (lit, the season on)', () => {
  for (const f of FIXTURES) {
    test(`${f}: the layer's triangles, area and box, the ground's sheets, LEDs and cable apart`, () => {
      expectLayerParity(f, 'winter', winterLayer(f).filter((p) => !V2_ONLY.has(p.tag ?? '')));
    });
  }
  test('the ground and land sheets are v2\'s: one each wherever the winter layer has snow', () => {
    for (const f of FIXTURES) {
      const tags = winterLayer(f).map((p) => p.tag);
      expect(tags.filter((t) => t === 'ground-snow'), f).toHaveLength(1);
      expect(tags.filter((t) => t === 'land-snow'), f).toHaveLength(1);
    }
  });
});

describe('the snow parts, one by one', () => {
  const OF = [['winter', 'roof-snow'], ['winter', 'garage-snow'], ['winter', 'dust'], ['winter', 'cap'], ['trees', 'cap'], ['future', 'pv-snow']] as const;
  for (const f of FIXTURES) {
    test.each(OF)(`${f}: the %s layer's %s`, (layer, tag) => {
      const got = partsOf(f).filter((p) => p.layer === layer && p.tag === tag);
      expectPartParity(`${layer} ${tag}`, got, v1Real(f).winter!.parts[layer]?.[tag]);
      expect(got.every((p) => p.season === 'winter' && p.decor && !p.cast), 'winter only, decor, no shadow').toBe(true);
    });
  }
  test('the demo has each of them (the numbers are not all zero)', () => {
    const w = v1Real('fixture-demo.md').winter!.parts;
    expect([w.winter!['roof-snow']!.triangles, w.winter!['cap']!.triangles, w.trees!['cap']!.triangles, w.future!['pv-snow']!.triangles].every((n) => n > 0)).toBe(true);
  });
});

describe('what each theme leaves out of the season', () => {
  const FOTO = { classOf: (r: string) => r, decor: true, edges: false, foliage: 'high' } as const;
  test('Foto: the crowns are bare (no cap on them), the hedge has its sides only, no tufts, but the hedge caps and thuja tips stay', () => {
    const parts = collectParts(modelOf('fixture-demo.md'), undefined, [], [], 'high');
    // a crown with a tier wears twig cards, not snow
    expect(parts.filter((p) => p.layer === 'trees' && p.tag === 'cap')).toEqual([]);
    // the hedge's top and the tufts are summer's, its sides come again in winter's tint
    expect(parts.filter((p) => p.role === 'hedgeCard' && p.season !== 'summer')).toEqual([]);
    expect(parts.filter((p) => p.role === 'tuft').every((p) => p.season === 'summer')).toBe(true);
    expect(parts.some((p) => p.role === 'hedgeWinter' && p.season === 'winter')).toBe(true);
    expect(parts.filter((p) => p.layer === 'winter' && p.tag === 'cap').length).toBeGreaterThan(0);
    const scene = compileScene(modelOf('fixture-demo.md'), FOTO);
    expect(scene.batches.some((b) => b.season === 'winter' && b.roles.includes('snow'))).toBe(true);
  });
  test('Simple has no winter batch: its parts are all decor, which it leaves out', () => {
    for (const f of FIXTURES) {
      const scene = compileScene(modelOf(f), WIREFRAME);
      expect(scene.batches.filter((b) => b.season !== undefined), f).toEqual([]);
    }
  });
});

// The festive lights against v1 (v1-stats.json): the LED and halo counts (v1's Points, tallied per part), the wall wash under the roof runs
// (its triangles, area and box: v2 finds the wall by casting rays at the building's parts, as v1 does at its meshes), the Christmas
// trees' triangles, and the cable. The differences that are v2's by decision are written where they are checked.
import { describe, expect, test } from 'vitest';
import { collectParts } from '../index.js';
import { icicleLeds } from '../build/winter-lights.js';
import type { Part } from '../types.js';
import { FIXTURES, expectPartParity, geoStats, modelOf, v1Real, type Fixture } from './parity-helpers.js';

const cache = new Map<Fixture, Part[]>();
const winter = (f: Fixture): Part[] => {
  if (!cache.has(f)) cache.set(f, collectParts(modelOf(f)).filter((p) => p.layer === 'winter'));
  return cache.get(f)!;
};
const tag = (f: Fixture, t: string): Part[] => winter(f).filter((p) => p.tag === t);
/** An LED and its halo are one pair of crossing quads in v2: two quads of two triangles each, 12 vertices. */
const leds = (ps: readonly Part[]): number => ps.reduce((n, p) => n + p.geometry.attributes.position!.count / 12, 0);

describe('the LEDs and their halos', () => {
  for (const f of FIXTURES) {
    // v1: a Points object for the LEDs and one for the halos, per part (the roof's icicles, the ground's and the planters' leds, the trees'); v2:
    // one quad pair per light, drawing both (by design: the glow shader sums the LED's sprite and the halo's)
    test(`${f}: one quad pair per v1 point, in each part`, () => {
      const points = v1Real(f).layers.winter?.points ?? {}, role = winter(f).filter((p) => p.role === 'led');
      for (const t of ['icicles', 'leds', 'tree-leds']) {
        expect(leds(role.filter((p) => p.tag === t)), `${t} lights`).toBe(points[t] ?? 0);
        expect(points[`${t}-halo`] ?? 0, `${t} halos are as many as the LEDs`).toBe(points[t] ?? 0);
      }
      expect(role.map((p) => p.tag).filter((t) => !['icicles', 'leds', 'tree-leds'].includes(t ?? ''))).toEqual([]);
    });
    test(`${f}: the icicle paths, the plant strings and the trees add up to the parts' counts`, () => {
      const w = v1Real(f).winter!, points = v1Real(f).layers.winter?.points ?? {};
      expect(w.icicles.filter((i) => i.lift).reduce((n, i) => n + i.leds, 0)).toBe(points.icicles ?? 0);
      expect(w.icicles.filter((i) => !i.lift).reduce((n, i) => n + i.leds, 0) + w.plants).toBe(points.leds ?? 0);
      // the trees' strings and a star each
      expect(w.trees.reduce((n, t) => n + t.leds + 1, 0)).toBe(points['tree-leds'] ?? 0);
    });
  }
  test('the demo has lights on its icicles, its planters and its tree (the counts are not all zero)', () => {
    const p = v1Real('fixture-demo.md').layers.winter!.points!;
    expect([p.icicles, p.leds, p['tree-leds']].every((n) => n! > 0)).toBe(true);
  });
  test('the roof\'s lights hang in the icicles group, the rest stand in the ground group', () => {
    for (const f of FIXTURES) {
      for (const p of winter(f).filter((q) => q.role === 'led')) expect(p.group, `${f} ${p.tag}`).toBe(p.tag === 'icicles' ? 'icicles' : 'static');
      expect(winter(f).filter((p) => p.role === 'led').every((p) => p.season === 'winter' && p.decor && p.drive === 'festive:led')).toBe(true);
    }
  });
});

describe('the wall wash', () => {
  for (const f of FIXTURES) {
    // the rays hit the same building geometry, so the wash comes out as v1's: the same pieces (decision 1's model-wall lookup was not
    // needed; it would have missed the roof steps and the lintels' trims, which are parts of the walls the rays find)
    test(`${f}: the pieces, their area and their box`, () => {
      expectPartParity('wash', tag(f, 'wash'), v1Real(f).winter!.parts.winter?.wash);
    });
  }
  test('the demo\'s wash is not empty, lies in the icicles group and the winter season, in the wash role', () => {
    const wash = tag('fixture-demo.md', 'wash');
    expect(geoStats(wash.map((p) => p.geometry)).triangles).toBeGreaterThan(100);
    expect(wash.every((p) => p.role === 'wash' && p.group === 'icicles' && p.season === 'winter' && p.drive === 'festive:halo')).toBe(true);
  });
});

describe('the Christmas trees', () => {
  for (const f of FIXTURES) {
    // v1 counts the winter layer whole: the tree is what is left of it after the snow parts and the wash
    test(`${f}: triangles and area of the cones, post, stand, star and baubles`, () => {
      const w = v1Real(f), parts = w.winter!.parts.winter!, layer = w.layers.winter!;
      const rest = (k: 'triangles' | 'area'): number => layer[k] - Object.values(parts).reduce((n, p) => n + p[k], 0);
      const trees = winter(f).filter((p) => ['stand', 'post', 'cones', 'star', 'baubles'].includes(p.tag ?? ''));
      const got = geoStats(trees.map((p) => p.geometry));
      expect(got.triangles, 'triangles').toBe(rest('triangles'));
      expect(Math.abs(got.area - rest('area')) / Math.max(rest('area'), 1e-9), 'relative area').toBeLessThan(1e-4);
    });
  }
});

describe('the cable', () => {
  // v1 draws it as LineSegments (no triangles); a lit theme draws no edges, so v2 draws a thin square tube along every segment: 8 triangles each
  for (const f of FIXTURES) {
    test(`${f}: one cable part per v1 line object, 8 triangles a segment, from the icicle paths' wires`, () => {
      const cable = tag(f, 'cable'), model = modelOf(f);
      expect(cable.length, 'a part per group that v1 has a LineSegments in').toBe(v1Real(f).layers.winter?.lines ?? 0);
      const segments = (ics: { path: [number, number, number][]; drop?: number; ground?: boolean }[]): number => ics.reduce((n, ic) => n + icicleLeds(ic.path, ic.drop).wires.length / 2, 0);
      const ics = (model.site?.festive?.icicles ?? []) as { path: [number, number, number][]; drop?: number; ground?: boolean }[];
      const tris = geoStats(cable.map((p) => p.geometry)).triangles;
      expect(tris).toBe(8 * segments(ics));
      expect(cable.every((p) => p.role === 'cable' && !p.cast && p.decor && p.season === 'winter')).toBe(true);
      expect(cable.filter((p) => p.group === 'icicles')).toHaveLength(ics.some((i) => !i.ground) ? 1 : 0);
    });
  }
});

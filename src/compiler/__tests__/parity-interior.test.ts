import { describe, expect, test } from 'vitest';
import { collectParts } from '../index.js';
import { ROLES } from '../types.js';
import { FIXTURES, expectLayerParity, modelOf } from './parity-helpers.js';

describe('interior layer parity with v1 (lit)', () => {
  for (const fixture of FIXTURES) {
    test(`${fixture}: triangles, area and bounding box`, () => {
      expectLayerParity(fixture, 'interior');
    });
  }
});

describe('interior layer facts', () => {
  test('every fixture has skirting, shade and furniture, all in known roles', () => {
    for (const fixture of FIXTURES) {
      const parts = collectParts(modelOf(fixture), 'interior');
      expect(parts.length, fixture).toBeGreaterThan(0);
      const tags = new Set(parts.map((p) => p.tag));
      for (const tag of ['skirting', 'shade', 'furniture']) expect(tags.has(tag), `${fixture} ${tag}`).toBe(true);
      for (const p of parts) {
        expect(ROLES as readonly string[], `${fixture} role ${p.role}`).toContain(p.role);
        expect(p.layer).toBe('interior');
        expect(['static', 'cuts']).toContain(p.group);
      }
    }
  });

  test('skirting receives light, furniture only receives (the shadow budget), the section caps are lit decor on the cut role', () => {
    const parts = collectParts(modelOf('fixture-demo.md'), 'interior');
    const caps = parts.filter((p) => p.tag === 'cap');
    expect(caps.length).toBeGreaterThan(0);
    expect(caps.every((p) => p.role === 'cut' && p.decor && !p.cast && p.receive)).toBe(true);
    expect(caps.every((p) => p.group === 'static' || p.group === 'cuts')).toBe(true);
    expect(parts.filter((p) => p.tag === 'skirting').every((p) => p.role === 'skirting' && p.receive && !p.cast)).toBe(true);
    expect(parts.filter((p) => p.tag === 'furniture').every((p) => !p.cast && p.receive)).toBe(true);
  });

  test('furniture is not decor; solid edges mark only an item\'s own box', () => {
    const parts = collectParts(modelOf('fixture-demo.md'), 'interior');
    const solid = parts.filter((p) => p.edges === 'solid');
    expect(solid.length).toBeGreaterThan(0);
    expect(solid.every((p) => !p.decor)).toBe(true);
    expect(parts.filter((p) => p.tag === 'furniture' || p.tag === 'curtain' || p.tag === 'splashback').every((p) => !p.decor)).toBe(true);
    expect(parts.filter((p) => p.tag === 'skirting' || p.tag === 'shade').every((p) => p.decor && p.edges === 'none')).toBe(true);
  });

  test('fixture-storeys puts its contents in more than one band', () => {
    const parts = collectParts(modelOf('fixture-storeys.md'), 'interior');
    const bands = new Set(parts.map((p) => p.band));
    expect(bands.size).toBeGreaterThan(1);
    expect(bands.has(-1)).toBe(true);
  });

  test('fixture-demo keeps the interior to a few dozen roles', () => {
    const roles = new Set(collectParts(modelOf('fixture-demo.md'), 'interior').map((p) => p.role));
    console.log(`fixture-demo interior: ${roles.size} distinct roles: ${[...roles].sort().join(' ')}`);
    expect(roles.size).toBeLessThanOrEqual(45);
  });
});

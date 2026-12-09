// The studio stage: the house alone on a base, within the Päris budget, with no lot, trees, yard or lights.
import { describe, expect, test } from 'vitest';
import { compileScene } from '../../compiler/index.js';
import { FIXTURES, modelOf } from '../../compiler/__tests__/parity-helpers.js';
import { themeStats } from '../assemble.js';
import { RealTheme } from '../real.js';

describe.each(FIXTURES)('the studio stage on %s', (fixture) => {
  const model = modelOf(fixture), theme = new RealTheme();
  const studio = compileScene(model, { ...theme.compile, stage: 'studio' }), garden = compileScene(model, theme.compile);
  const stats = themeStats(studio, theme);
  test('stays within the Päris budget: 40 materials, 100 draw calls', () => {
    expect(stats.materials).toBeLessThanOrEqual(40);
    expect(stats.drawCalls).toBeLessThanOrEqual(100);
  });
  test('draws fewer triangles than the garden, and no lot, trees, car or lights', () => {
    expect(stats.triangles).toBeLessThan(themeStats(garden, theme).triangles);
    expect(studio.groups.filter((g) => ['surroundings', 'trees', 'future', 'car', 'fans'].includes(g))).toEqual([]);
    expect(studio.anchors).toEqual([]);
  });
  test('records the box of the house and has a base under it', () => {
    expect(studio.studio).toBeDefined();
    const [x0, z0, x1, z1, top] = studio.studio!;
    expect(x1).toBeGreaterThan(x0);
    expect(z1).toBeGreaterThan(z0);
    expect(top).toBeGreaterThan(2);
    const base = studio.batches.flatMap((b) => b.roles.includes('studioBase') ? [b] : []);
    expect(base.length).toBeGreaterThan(0);
  });
  test('the garden scene has no studio box and no base', () => {
    expect(garden.studio).toBeUndefined();
    expect(garden.batches.some((b) => b.roles.includes('studioBase'))).toBe(false);
  });
});

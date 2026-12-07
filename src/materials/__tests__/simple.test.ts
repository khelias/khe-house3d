import { describe, expect, test } from 'vitest';
import { compileScene } from '../../compiler/index.js';
import { FIXTURES, modelOf } from '../../compiler/__tests__/parity-helpers.js';
import { assembleScene, themeStats } from '../assemble.js';
import { SimpleTheme } from '../simple.js';

describe.each(FIXTURES)('SimpleTheme on %s', (fixture) => {
  const compiled = compileScene(modelOf(fixture), new SimpleTheme().compile);
  const theme = new SimpleTheme();
  const stats = themeStats(compiled, theme);

  test('uses at most 40 materials', () => expect(stats.materials).toBeLessThanOrEqual(40));
  test('assembles as many draw calls as it counts', () => {
    const scene = assembleScene(compiled, new SimpleTheme());
    expect(scene.stats()).toEqual(stats);
    scene.dispose();
  });
  if (fixture === 'fixture-demo.md') {
    test('is within the demo budget', () => {
      expect(stats.drawCalls).toBeLessThanOrEqual(100);
      expect(stats.shadowDraws).toBeLessThanOrEqual(60);
      expect(stats.triangles).toBeLessThanOrEqual(150_000);
      console.info('fixture-demo SimpleTheme', JSON.stringify(stats));
    });
  }
});

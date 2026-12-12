// Differences from v1's look that no geometry test sees: how a material draws, not what it is.
import { DoubleSide } from 'three';
import { describe, expect, test } from 'vitest';
import { finishOf } from '../../compiler/index.js';
import { modelOf } from '../../compiler/__tests__/parity-helpers.js';
import { NIGHT_FACTOR } from '../assemble.js';
import { roleColor } from '../finishes.js';
import { RealTheme } from '../real.js';
import { newFade } from '../theme.js';

const finish = finishOf(modelOf('fixture-model.md'));

describe('look parity with v1', () => {
  test('the wire fence is drawn from both sides', () => {
    const theme = new RealTheme();
    expect(theme.material('mesh', 0, newFade(), finish).side).toBe(DoubleSide);
    theme.dispose();
  });

  test('the snow beyond the lot is 0.22 of white at night, not 0.22 of its day colour', () => {
    const c = roleColor('farSnow', finish), mean = (c.r + c.g + c.b) / 3;
    expect(mean * NIGHT_FACTOR.farSnow!).toBeCloseTo(0.22, 2);
  });
});

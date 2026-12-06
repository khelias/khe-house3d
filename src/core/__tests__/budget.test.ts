import { describe, expect, test } from 'vitest';
import { assertSceneBudget, sceneBudgetOverruns } from '../index.js';

describe('scene budget', () => {
  const limits = { drawCalls: 100, triangles: 50_000 };

  test('a scene within its limits passes, at the limit too', () => {
    expect(() => assertSceneBudget({ drawCalls: 99, triangles: 50_000, textures: 400 }, limits)).not.toThrow();
    expect(sceneBudgetOverruns({}, {})).toEqual([]);
  });

  test('every stat over its limit is named in one error', () => {
    expect(() => assertSceneBudget({ drawCalls: 101, triangles: 50_001 }, limits)).toThrow(/drawCalls: 101 is over the limit of 100; triangles: 50001 is over the limit of 50000/);
  });

  test('a limit with no measured value fails, since a missing count cannot show a budget holds', () => {
    expect(sceneBudgetOverruns({ drawCalls: 1 }, limits)).toEqual(['triangles: no value for a limit of 50000']);
  });

  test('a stat without a limit is not held to one', () => {
    expect(sceneBudgetOverruns({ drawCalls: 5, bytes: 1e12 }, { drawCalls: 10 })).toEqual([]);
  });
});

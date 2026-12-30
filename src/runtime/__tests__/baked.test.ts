import { describe, expect, test } from 'vitest';
import { realLight } from '../../core/index.js';
import { bakedNight } from '../baked.js';

describe('the baked night grade', () => {
  test('a winter day holds until the sun is 3 degrees up and is night at the horizon', () => {
    expect([7.4, 4.9, 3, 1.5, 0, -8].map((alt) => bakedNight(alt, true))).toEqual([0, 0, 0, 0.5, 1, 1]);
  });

  test("the other seasons keep the garden's grade", () => {
    for (const alt of [-8, 0, 2, 4.9, 8, 40]) expect(bakedNight(alt, false)).toBe(realLight(alt).night);
  });
});

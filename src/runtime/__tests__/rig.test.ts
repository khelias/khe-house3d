import { describe, expect, test } from 'vitest';
import { Vector3 } from 'three';
import { LOT_FOG, fitFog } from '../rig.js';

describe('fitFog', () => {
  test('matches v1 distances: near is the farthest lot corner, far is LOT_FOG times near', () => {
    const lotBox: readonly [number, number, number, number] = [-4, -2, 24, 14];
    const cam = new Vector3(52, 42, 47);
    const { near, far } = fitFog(cam, lotBox);
    const want = Math.max(
      Math.hypot(52 - -4, 42, 47 - -2),
      Math.hypot(52 - 24, 42, 47 - -2),
      Math.hypot(52 - -4, 42, 47 - 14),
      Math.hypot(52 - 24, 42, 47 - 14),
    );
    expect(near).toBeCloseTo(want, 9);
    expect(far).toBeCloseTo(want * LOT_FOG, 9);
    expect(fitFog([52, 42, 47], lotBox)).toEqual({ near, far });
  });

  test('picks the opposite corner when camera moves to the other side of the lot', () => {
    const lotBox: readonly [number, number, number, number] = [0, 0, 20, 10];
    const { near, far } = fitFog([-10, 5, -10], lotBox);
    expect(near).toBeCloseTo(Math.hypot(30, 5, 20), 9);
    expect(far).toBeCloseTo(near * 1.5, 9);
  });
});

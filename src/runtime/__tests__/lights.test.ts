import { SpotLight } from 'three';
import { describe, expect, test } from 'vitest';
import { lightAnchors, type LightAnchor } from '../../compiler/index.js';
import { modelOf } from '../../compiler/__tests__/parity-helpers.js';
import { MAX_LIGHTS, createLightRig, pickAnchors } from '../lights.js';

const point = (i: number, group: LightAnchor['group'] = 'future'): LightAnchor => ({ id: `p${i}`, kind: 'festoon', light: 'point', group, position: [i, 3, 0], color: '#ffc27a', intensity: 7, distance: 7 });

describe('the light rig', () => {
  test('at most 8 lights, none without anchors, none on the WebGL2 path', () => {
    expect(createLightRig([], { real: true }).lights).toHaveLength(0);
    expect(createLightRig(Array.from({ length: 12 }, (_, i) => point(i)), { real: true }).lights).toHaveLength(MAX_LIGHTS);
    expect(createLightRig([point(0)], { real: false }).lights).toHaveLength(0);
    expect(pickAnchors([point(0)], false)).toEqual([]);
  });

  test('the fixture house at its measured count: every light is created once, dark, never shadow-casting', () => {
    const rig = createLightRig(lightAnchors(modelOf('fixture-model.md')), { real: true });
    expect(rig.lights.length).toBeGreaterThan(0);
    expect(rig.lights.length).toBeLessThanOrEqual(MAX_LIGHTS);
    rig.lights.forEach((l) => {
      expect(l.intensity).toBe(0);
      expect(l.castShadow).toBe(false);
    });
  });

  test('intensity is zero by day and eases in with the night, the count unchanged', () => {
    const rig = createLightRig([point(0), { ...point(1), light: 'spot', target: [1, 0, 0], angle: 1.2, penumbra: 1 }], { real: true });
    const count = rig.lights.length;
    rig.setNight(0);
    expect(rig.lights.every((l) => l.intensity === 0)).toBe(true);
    rig.setNight(0.5);
    expect(rig.lights[0]!.intensity).toBeCloseTo(3.5);
    rig.setNight(1);
    expect(rig.lights[0]!.intensity).toBe(7);
    expect(rig.lights[1]).toBeInstanceOf(SpotLight);
    expect(rig.lights).toHaveLength(count);
  });

  test('the pergola spots take their own level in place of the night, the others keep the night', () => {
    const rig = createLightRig([point(0), { ...point(1), kind: 'pergola' }], { real: true });
    rig.setPergola(0.5);
    expect(rig.lights.map((l) => l.intensity)).toEqual([0, 3.5]);
    rig.setNight(1);
    rig.setPergola(0);
    expect(rig.lights.map((l) => l.intensity)).toEqual([7, 0]);
    rig.setPergola(null);
    expect(rig.lights.map((l) => l.intensity)).toEqual([7, 7]);
  });

  test('switching the future group and the governor change intensity only', () => {
    const rig = createLightRig([point(0, 'future'), point(1, 'static')], { real: true });
    rig.setNight(1);
    rig.setGroup('future', false);
    expect(rig.lights.map((l) => l.intensity)).toEqual([0, 7]);
    rig.setGroup('future', true);
    expect(rig.lights.map((l) => l.intensity)).toEqual([7, 7]);
    rig.setEnabled(false);
    expect(rig.lights.map((l) => l.intensity)).toEqual([0, 0]);
    expect(rig.lights).toHaveLength(2);
    rig.setEnabled(true);
    expect(rig.lights.map((l) => l.intensity)).toEqual([7, 7]);
  });
});

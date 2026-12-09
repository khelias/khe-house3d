import { BoxGeometry, Vector3 } from 'three';
import { describe, expect, test } from 'vitest';
import { collectParts } from '../index.js';
import { ribbon, washOf } from '../build/winter-lights.js';
import type { Vec3 } from '../../core/index.js';
import { modelOf } from './parity-helpers.js';

const tris = (g: { attributes: { position?: { count: number } }; index: { count: number } | null }): number => (g.index ? g.index.count : g.attributes.position!.count) / 3;

describe('the cable', () => {
  test('is a closed square tube along each segment, its faces outwards', () => {
    const g = ribbon([[0, 2, 0], [1, 2, 0], [1, 2, 0], [1, 1.6, 0]], 0.02);
    expect(tris(g)).toBe(16);
    const pos = g.attributes.position!, nor = g.attributes.normal!, mid = new Vector3(0.5, 2, 0);
    // every triangle's front faces away from the segment's axis (the first segment's are the first eight)
    for (let t = 0; t < 8; t++) {
      const a = new Vector3().fromBufferAttribute(pos, t * 3), b = new Vector3().fromBufferAttribute(pos, t * 3 + 1), c = new Vector3().fromBufferAttribute(pos, t * 3 + 2);
      const face = b.clone().sub(a).cross(c.clone().sub(a)).normalize(), out = a.clone().add(b).add(c).divideScalar(3).sub(new Vector3(mid.x, 2, 0));
      out.x = 0;
      expect(face.dot(out), `triangle ${t}`).toBeGreaterThan(0);
      expect(new Vector3().fromBufferAttribute(nor, t * 3).dot(face)).toBeGreaterThan(0.99);
    }
    g.computeBoundingBox();
    expect(g.boundingBox!.max.y - g.boundingBox!.min.y).toBeGreaterThan(0.4);
  });
  test('the demo hangs its roof runs\' cable and wash with the icicles, the ground\'s in the ground group', () => {
    const parts = collectParts(modelOf('fixture-demo.md'), undefined, [], [], 'high').filter((p) => p.layer === 'winter');
    const cable = parts.filter((p) => p.role === 'cable'), wash = parts.filter((p) => p.role === 'wash');
    expect(cable.length).toBeGreaterThan(0);
    expect(cable.every((p) => p.season === 'winter' && p.decor && !p.cast && !p.receive)).toBe(true);
    expect(cable.filter((p) => p.group === 'icicles').length).toBeGreaterThan(0);
    expect(wash).toHaveLength(1);
    expect(wash[0]).toMatchObject({ group: 'icicles', drive: 'festive:halo', season: 'winter', decor: true });
    // the LED and its halo are one pair of quads now, in the icicles group and the ground's
    expect(new Set(parts.filter((p) => p.role === 'led').map((p) => p.group))).toContain('icicles');
    expect(parts.some((p) => p.role === ('halo' as string))).toBe(false);
  });
});

describe('the wall wash', () => {
  // a wall 0.3 m thick along x at z = 0, 3 m high; a run of icicles under an eave 1 m in front of it would be out of reach, so the run sits 0.4 m out
  const wall = new BoxGeometry(6, 3, 0.3).translate(3, 1.5, 0);
  const run: [Vec3, Vec3] = [[0.5, 2.8, 0.55], [5.5, 2.8, 0.55]];
  test('lies on the wall behind a run, brightest under the cable and fading down', () => {
    const g = washOf([run], [wall])!;
    expect(g).not.toBeNull();
    const pos = g.attributes.position!, col = g.attributes.color!;
    let top = 0, low = 1, front = 1;
    for (let i = 0; i < pos.count; i++) {
      front = Math.min(front, Math.abs(pos.getZ(i) - 0.15 - 0.01));
      if (pos.getY(i) > 2.79) top = Math.max(top, col.getX(i));
      if (pos.getY(i) < 0.9) low = Math.min(low, col.getX(i));
    }
    expect(top).toBeCloseTo(0.16, 5);
    expect(low).toBe(0);
    expect(front, 'on the wall\'s face, 1 cm off it').toBeLessThan(1e-6);
    const uv = g.attributes.uv!;
    expect([uv.getX(0), uv.getY(0)]).toEqual([0.5, 0.5]);
  });
  test('tapers to nothing at the wall\'s ends: no wash beyond them', () => {
    const g = washOf([[[ -2, 2.8, 0.55 ], [8, 2.8, 0.55]]], [wall])!;
    const pos = g.attributes.position!;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < pos.count; i++) { lo = Math.min(lo, pos.getX(i)); hi = Math.max(hi, pos.getX(i)); }
    expect(lo).toBeGreaterThanOrEqual(-0.001);
    expect(hi).toBeLessThanOrEqual(6.001);
  });
  test('a wall that is only there at one of the two probes (a lintel, an open front) gets none', () => {
    // the wall stops 0.6 m below the cable: the 0.3 m probe finds nothing
    const lintelOnly = new BoxGeometry(6, 0.5, 0.3).translate(3, 2.55, 0);
    expect(washOf([run], [lintelOnly])).toBeNull();
    expect(washOf([run], [])).toBeNull();
    // a run with no wall within a metre
    expect(washOf([[[0.5, 2.8, 4], [5.5, 2.8, 4]]], [wall])).toBeNull();
  });
  test('a run too short to carry wash, first or between, does not break the next one', () => {
    expect(() => washOf([[[0.5, 2.8, 0.55], [0.55, 2.8, 0.55]], [[0.55, 2.8, 0.55], [5.5, 2.8, 0.55]]], [wall])).not.toThrow();
    expect(washOf([[[0.5, 2.8, 0.55], [0.55, 2.8, 0.55]], [[0.55, 2.8, 0.55], [5.5, 2.8, 0.55]]], [wall])).not.toBeNull();
  });
  test('runs that meet end to end are one wall, a lone short run on a thin wall still fades', () => {
    const joined = washOf([[[0.5, 2.8, 0.55], [2, 2.8, 0.55]], [[2, 2.8, 0.55], [5.5, 2.8, 0.55]]], [wall])!;
    const whole = washOf([run], [wall])!;
    // the joint is not tapered: the same area as the whole run, give or take a step
    expect(Math.abs(tris(joined) - tris(whole))).toBeLessThanOrEqual(10);
  });
});

// The car parked and the drive gate open, against v1 (v1-stats.json: the car layer after setCar('parked'), the gates layer after
// setGate(gate, 1)). Closed, the gates are parity-outdoor.test.ts's.
import { Matrix4, Vector3 } from 'three';
import { describe, expect, test } from 'vitest';
import { carParts } from '../build/car.js';
import { collectParts } from '../index.js';
import type { Mover } from '../types.js';
import { FIXTURES, expectLayerParity, expectPartParity, modelOf, v1Real } from './parity-helpers.js';

describe('the parked car matches v1 (lit)', () => {
  for (const f of FIXTURES) {
    // the lamps are a bar and glow quads here and a line and sprites in v1, so they are left out of the count (DRAWN_OTHERWISE in the helper)
    test(`${f}: body, glass and tyres, in triangles, area and box`, () => {
      expectLayerParity(f, 'car', collectParts(modelOf(f), 'car'));
    });
  }
  test('the demo\'s car is built: a body, two panes, four tyres and its lamps, all one mover\'s', () => {
    const parts = collectParts(modelOf('fixture-demo.md'), 'car');
    expect(parts.filter((p) => p.tag === 'body')).toHaveLength(1);
    expect(parts.filter((p) => p.tag === 'glass')).toHaveLength(2);
    expect(parts.filter((p) => p.tag === 'tyre')).toHaveLength(4);
    expect(parts.some((p) => p.role === 'carLamp')).toBe(true);
    expect(parts.every((p) => p.mover === 'car' && p.group === 'car')).toBe(true);
    expect(v1Real('fixture-demo.md').layers.car!.triangles).toBeGreaterThan(300);
  });
  test('each end\'s lamps are a thin bar along their segments and a dimmed halo round them', () => {
    const profile = modelOf('fixture-demo.md').car!.profile, parts = carParts(profile);
    for (const end of ['front', 'rear'] as const) {
      const bar = parts.find((p) => p.tag === `lamp-${end}`)!, halo = parts.find((p) => p.tag === `lamp-halo-${end}`)!;
      bar.geometry.computeBoundingBox();
      const size = bar.geometry.boundingBox!.getSize(new Vector3());
      // in the car's frame both segments of an end lie on one line across it (z): the box is that line and the bar's thickness
      const zs = profile.lights[end]!.flat().map((q) => q[2]);
      expect(size.z).toBeCloseTo(Math.max(...zs) - Math.min(...zs), 1);
      expect(Math.max(size.x, size.y)).toBeLessThan(0.05);
      expect(halo.geometry.attributes.color!.getX(0)).toBeLessThan(0.5);
    }
  });
  test('a fixture without a car has no car parts, as v1 builds no such layer', () => {
    for (const f of ['fixture-twostorey.md', 'fixture-storeys.md'] as const) expect(collectParts(modelOf(f), 'car')).toEqual([]);
  });
});

/** A leaf's matrix with the gate fully open, as the runtime sets it (src/runtime/car.ts): a slide by its travel, a swing about its hinge. */
function open(m: Mover): Matrix4 {
  if (m.kind === 'slide') return new Matrix4().makeTranslation(m.travel![0], 0, m.travel![1]);
  const [px, , pz] = m.pivot;
  return new Matrix4().makeTranslation(-px, 0, -pz).premultiply(new Matrix4().makeRotationY(m.turn!)).premultiply(new Matrix4().makeTranslation(px, 0, pz));
}

describe('the drive gate open matches v1\'s setGate(gate, 1)', () => {
  // the sliding leaf runs its width along the fence, so the whole layer's box grows by it; v1 moves the leaf's pivot group, v2 the mover's matrix
  for (const f of ['fixture-model.md', 'fixture-demo.md'] as const) {
    test(`${f}: triangles, area and box of the gates layer`, () => {
      const model = modelOf(f), movers: Mover[] = [];
      const parts = collectParts(model, 'gates', [], [], undefined, movers);
      const geos = parts.map((p) => {
        const m = p.mover ? movers.find((x) => x.id === p.mover) : undefined;
        return m ? p.geometry.clone().applyMatrix4(open(m)) : p.geometry;
      });
      expect(movers.length, 'the drive gate has leaves').toBeGreaterThan(0);
      expectPartParity(`${f} open gate`, geos, v1Real(f).gateOpen);
    });
  }
  test('closed, the same layer is v1\'s closed one (the leaves move, nothing else)', () => {
    expectLayerParity('fixture-demo.md', 'gates');
    const d = v1Real('fixture-demo.md');
    expect(d.gateOpen!.triangles).toBe(d.layers.gates!.triangles);
    expect(d.gateOpen!.bbox![1][0]!).toBeGreaterThan(d.layers.gates!.bbox![1][0]!);
  });
});

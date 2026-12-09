// The drive and the gate on a fake frame clock (the car's matrices are read back through a stub scene): the car waits for the
// gate, eases along the path in 3 to 6 seconds, the gate shuts behind it, and `away`, `parked` and `arrive` put it where v1 does.
import { Matrix4, Vector3 } from 'three';
import { describe, expect, test } from 'vitest';
import { compileScene } from '../../compiler/index.js';
import { RealTheme } from '../../materials/index.js';
import { modelFrame } from '../../core/index.js';
import { modelOf } from '../../compiler/__tests__/parity-helpers.js';
import { CarRig, GATE_S } from '../car.js';

function rig(fixture: 'fixture-demo.md' | 'fixture-model.md' = 'fixture-demo.md') {
  const model = modelOf(fixture), compiled = compileScene(model, new RealTheme().compile);
  const matrices = new Map<string, Matrix4>(), groups = new Map<string, boolean>();
  const car = new CarRig(model, compiled, { setMover: (id, m) => { matrices.set(id, m.clone()); return true; }, setGroup: (id, on) => { groups.set(id, on); } });
  const { frame } = modelFrame(model);
  car.setLot(frame.lotCx, frame.lotCz);
  return { car, matrices, groups, model, compiled };
}
const at = (m: Matrix4 | undefined): Vector3 => new Vector3().setFromMatrixPosition(m ?? new Matrix4());

describe('the car', () => {
  test('is away at first, parked at the path\'s end with the identity, away again after parked', () => {
    const { car, matrices, groups } = rig();
    expect(car.state).toBe('away');
    expect(groups.get('car')).toBe(false);
    car.setCar('parked', false);
    expect(car.state).toBe('parked');
    expect(groups.get('car')).toBe(true);
    expect(matrices.get('car')!.elements.every((v, i) => Math.abs(v - new Matrix4().elements[i]!) < 1e-9)).toBe(true);
    car.setCar('away', false);
    expect(groups.get('car')).toBe(false);
  });
  test('arrive drives: waits for the gate, then eases to the identity in 3 to 6 s, and the gate shuts behind it', () => {
    const { car, matrices } = rig();
    car.setCar('arrive', false);
    expect(car.state).toBe('driving');
    const start = at(matrices.get('car'));
    car.update(GATE_S / 2);
    expect(at(matrices.get('car')).distanceTo(start)).toBeLessThan(1e-9);
    let t = GATE_S / 2, moved = 0;
    for (; t < 12 && car.state === 'driving'; t += 0.05) { car.update(0.05); moved = Math.max(moved, at(matrices.get('car')).distanceTo(start)); }
    expect(car.state).toBe('parked');
    expect(t).toBeGreaterThan(GATE_S + 3 - 0.2);
    expect(t).toBeLessThan(GATE_S + 6 + 0.2);
    expect(moved).toBeGreaterThan(1);
    // the gate runs on its own clock: still closing for up to GATE_S after the car parks, then done
    for (let i = 0; i < 40; i++) car.update(0.05);
    expect(car.live).toBe(false);
    expect(at(matrices.get('car')).length()).toBeLessThan(1e-6);
  });
  test('arrive is parked with reduced motion or with the car off', () => {
    const a = rig();
    a.car.setCar('arrive', true);
    expect(a.car.state).toBe('parked');
    const b = rig();
    b.car.setOn(false);
    b.car.setCar('arrive', false);
    expect(b.car.state).toBe('parked');
    expect(b.groups.get('car')).toBe(false);
  });
  test('the drive gate\'s leaves have movers and open and shut with the gate', () => {
    const { car, compiled, matrices } = rig();
    const leaves = compiled.movers.filter((m) => m.kind !== 'car');
    expect(leaves.length).toBeGreaterThan(0);
    car.setCar('arrive', false);
    for (let i = 0; i < 40; i++) car.update(0.05);
    // opened by now (the car has not left the wait): a sliding leaf is off its rest
    const open = leaves.map((m) => matrices.get(m.id)!.elements.some((v, i) => Math.abs(v - new Matrix4().elements[i]!) > 1e-6));
    expect(open.some(Boolean)).toBe(true);
    for (let i = 0; i < 400; i++) car.update(0.05);
    expect(leaves.every((m) => matrices.get(m.id)!.elements.every((v, i) => Math.abs(v - new Matrix4().elements[i]!) < 1e-6))).toBe(true);
  });
});

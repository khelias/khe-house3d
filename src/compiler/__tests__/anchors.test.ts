import { describe, expect, test } from 'vitest';
import { lightAnchors } from '../index.js';
import { FIXTURES, modelOf } from './parity-helpers.js';

describe('light anchors', () => {
  test('fixture-model: the tub, the festoon and the pergola each carry their anchors', () => {
    const model = modelOf('fixture-model.md'), anchors = lightAnchors(model);
    // v1 lights the octagon tub only: a round tub carries no light
    const tubs = (model.future?.items ?? []).filter((i) => i.kind === 'tub');
    expect(anchors.filter((x) => x.kind === 'tub')).toHaveLength(tubs.filter((i) => i.shape === 'octagon').length);
    const oct = { id: 'oct', kind: 'tub' as const, name: 'oct', pos: [33, 9] as [number, number], shape: 'octagon' as const };
    const lit = lightAnchors({ ...model, future: { ...model.future!, items: [oct] } }).find((x) => x.kind === 'tub')!;
    expect(lit.light).toBe('point');
    expect([lit.position[0], lit.position[2]]).toEqual([33, 9]);
    expect(lit.group).toBe('future');
    const pergola = model.site?.pergola;
    if (pergola) {
      const spots = anchors.filter((a) => a.kind === 'pergola');
      expect(spots).toHaveLength(pergola.modules ?? 1);
      spots.forEach((s) => {
        expect(s.light).toBe('spot');
        expect(s.target).toBeDefined();
        expect(s.position[1]).toBeLessThan(pergola.height ?? 0);
      });
    }
  });

  test('a festoon gets a point light every 5 m of wire, at most 4', () => {
    const model = modelOf('fixture-model.md');
    const item = (id: string, x1: number) => ({ id, kind: 'festoon' as const, name: id, pos: [30, 10] as [number, number], path: [[0, 3, 0], [x1 - 30, 3, 0]] as [number, number, number][] });
    const near = lightAnchors({ ...model, future: { ...model.future!, items: [item('short', 36)] } }).filter((a) => a.kind === 'festoon');
    const long = lightAnchors({ ...model, future: { ...model.future!, items: [item('long', 80)] } }).filter((a) => a.kind === 'festoon');
    expect(near).toHaveLength(2);
    expect(long).toHaveLength(4);
    const turned = lightAnchors({ ...model, future: { ...model.future!, items: [{ ...item('turned', 36), rot: 90 }] } }).filter((a) => a.kind === 'festoon');
    // rot 90 turns the wire from along +x to along -z, round the item's position
    expect(turned[0]!.position[0]).toBeCloseTo(30, 5);
    expect(turned[0]!.position[2]).toBeGreaterThan(10);
    near.forEach((a) => {
      expect(a.light).toBe('point');
      expect(a.group).toBe('future');
      expect(a.position[1]).toBeLessThan(3);
    });
  });

  test('every anchor is finite and a light is a point or a spot with an aim', () => {
    for (const f of FIXTURES) {
      for (const a of lightAnchors(modelOf(f))) {
        expect(a.position.every(Number.isFinite), `${f} ${a.id}`).toBe(true);
        expect(a.intensity).toBeGreaterThan(0);
        expect(a.distance).toBeGreaterThan(0);
        if (a.light === 'spot') expect(a.target).toBeDefined();
      }
    }
  });
});

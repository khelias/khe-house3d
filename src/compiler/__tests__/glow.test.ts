import { describe, expect, test } from 'vitest';
import { collectParts, lightAnchors } from '../index.js';
import { modelOf } from './parity-helpers.js';
import { isLight } from '../types.js';

const EXTRA = { as_of: 'x', items: [
  { id: 't', kind: 'tub', name: 't', shape: 'octagon', pos: [30, 12], rot: 0, size: [2, 2] },
  { id: 'f', kind: 'festoon', name: 'f', pos: [10, 10], rot: 0, path: [[0, 2.5, 0], [3, 2.5, 0]], posts: [[0, 0, 2.5]] },
] };

describe('night glows are decor in the glow role, each with its anchor', () => {
  const model = modelOf('fixture-demo.md');
  (model as { future: unknown }).future = EXTRA;
  const future = collectParts(model, 'future'), anchors = lightAnchors(model);

  test('the octagon tub: blue light on the water and on the walls above it, and its point light', () => {
    const glow = future.filter((p) => p.role === 'tubGlow');
    expect(glow.map((p) => p.tag).sort()).toEqual(['glow', 'glow-liner']);
    expect(glow.every((p) => p.decor && !p.cast)).toBe(true);
    // the water's uv runs from wall to wall; the walls' light is full at the water and nearly gone at the rim
    const water = glow.find((p) => p.tag === 'glow')!.geometry.attributes.uv!, walls = glow.find((p) => p.tag === 'glow-liner')!.geometry.attributes.color!;
    const us = Array.from({ length: water.count }, (_, i) => water.getX(i)), lights = Array.from({ length: walls.count }, (_, i) => walls.getX(i));
    expect([Math.min(...us), Math.max(...us)].map((u) => Math.round(u * 100) / 100)).toEqual([0, 1]);
    expect(Math.max(...lights)).toBe(1);
    expect(Math.min(...lights)).toBeLessThan(0.05);
    expect(anchors.some((a) => a.kind === 'tub' && a.id === 't')).toBe(true);
  });

  test('the festoon: a bulb every half metre of its wire, and its point lights', () => {
    const bulbs = future.filter((p) => p.tag === 'bulb');
    expect(bulbs.length).toBe(7);
    expect(bulbs.every((p) => p.role === 'glow' && p.decor && !p.cast)).toBe(true);
    expect(anchors.some((a) => a.kind === 'festoon' && a.id === 'f')).toBe(true);
  });

  test('the pergola: an LED line of four strips and a pool per module, and a spot each', () => {
    const m = modelOf('fixture-demo.md'), parts = collectParts(m, 'pergola'), n = m.site.pergola!.modules ?? 1;
    expect(parts.filter((p) => p.tag === 'led')).toHaveLength(4 * n);
    expect(parts.filter((p) => p.tag === 'pool' && p.role === 'halo')).toHaveLength(n);
    expect(parts.filter((p) => isLight(p.role)).every((p) => p.decor && p.group === 'static')).toBe(true);
    expect(lightAnchors(m).filter((a) => a.kind === 'pergola')).toHaveLength(n);
  });

  test('a pool fades to its edge and is dimmed; a bulb is full light all over', () => {
    const pool = collectParts(modelOf('fixture-demo.md'), 'pergola').find((p) => p.tag === 'pool')!;
    expect(pool.geometry.attributes.color!.getX(0)).toBeLessThan(1);
    expect([pool.geometry.attributes.uv!.getX(0), pool.geometry.attributes.uv!.getX(1)]).not.toEqual([0.5, 0.5]);
    const bulb = future.find((p) => p.tag === 'bulb')!;
    expect(new Set(Array.from({ length: 4 }, (_, i) => bulb.geometry.attributes.uv!.getX(i)))).toEqual(new Set([0.5]));
  });
});

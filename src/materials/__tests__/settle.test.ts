// Overlapping faces in one plane of a baked part are set apart, the smaller over the larger; the rest stays where it is.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { partGeometry, type BakedHead } from '../baked/set.js';
import { settle } from '../baked/settle.js';

/** A rectangle [x0, z0, x1, z1] at a height, looking up, with its own vertices. */
function build(rects: readonly (readonly [number, number, number, number, number])[]): { position: Float32Array; index: Uint32Array; y: () => number[] } {
  const position = new Float32Array(rects.flatMap(([x0, z0, x1, z1, y]) => [x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0]));
  const index = new Uint32Array(rects.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)));
  return { position, index, y: () => rects.map((_, i) => +position[i * 12 + 1]!.toFixed(4)) };
}

describe('settle', () => {
  test("a window frame's top lies on the wall's, in either order", () => {
    const wall = [0, 0, 5, 0.3, 2.6] as const, frame = [1, 0, 2, 0.3, 2.6] as const;
    const a = build([wall, frame]), b = build([frame, wall]);
    expect([settle(a.position, a.index), ...a.y()]).toEqual([1, 2.6, 2.601]);
    expect([settle(b.position, b.index), ...b.y()]).toEqual([1, 2.601, 2.6]);
  });

  test('three in one place lie one over another', () => {
    const g = build([[0, 0, 5, 5, 1], [1, 1, 4, 4, 1], [2, 2, 3, 3, 1]]);
    settle(g.position, g.index);
    expect(g.y()).toEqual([1, 1.001, 1.002]);
  });

  test('faces that only touch, or are a millimetre apart, stay', () => {
    const g = build([[0, 0, 1, 1, 1], [1, 0, 2, 1, 1], [0, 0, 0.5, 0.5, 1.001]]);
    expect(settle(g.position, g.index)).toBe(0);
  });

  test('one that looks down on the same plane goes under, and one it would land on is passed', () => {
    const g = build([[0, 0, 5, 5, 1], [1, 1, 2, 2, 1]]);
    g.index.set([...g.index.slice(6)].reverse(), 6);
    expect([settle(g.position, g.index), ...g.y()]).toEqual([1, 1, 0.999]);
    const on = build([[0, 0, 5, 5, 1], [1, 1, 4, 4, 1], [2, 2, 3, 3, 1.001]]);
    settle(on.position, on.index);
    expect(on.y()).toEqual([1, 1.001, 1.002]);
  });

  test('what a covering hid stays hidden, and a tall stack settles in one go', () => {
    const g = build([[0, 0, 5, 5, 1], [1, 1, 2, 2, 1], [0.5, 0.5, 3.5, 3.5, 1.001]]);
    settle(g.position, g.index);
    expect(g.y()).toEqual([1, 1.001, 1.002]);
    const tall = build([...Array.from({ length: 8 }, (_, i) => [0, 0, 5, 5, 1 + i / 1000] as const), [1, 1, 2, 2, 1]]);
    settle(tall.position, tall.index);
    expect(tall.y()[8]).toBeLessThan(tall.y()[1]!);
    expect(settle(tall.position, tall.index)).toBe(0);
  });

  test('heights half a millimetre apart, and a dozen in one plane with the smallest first, settle without a climb', () => {
    const near = build([[0, 0, 5, 5, 0.9995], [1, 1, 2, 2, 1], [1, 1, 2.2, 2.2, 1.0005], [1, 1, 2.4, 2.4, 1.001]]);
    settle(near.position, near.index);
    expect(Math.max(...near.y())).toBeLessThan(1.004);
    expect(new Set(near.y()).size).toBe(4);
    const dozen = build(Array.from({ length: 12 }, (_, i) => [0, 0, 1 + i / 10, 1 + i / 10, 1] as const));
    settle(dozen.position, dozen.index);
    expect(dozen.y()).toEqual(Array.from({ length: 12 }, (_, i) => +(1 + (11 - i) / 1000).toFixed(4)));
  });

  test('a round plate of small triangles is lifted like any other', () => {
    const slab = build([[0, 0, 1, 1, 1]]), at = (k: number): number[] => [0.5 + 0.05 * Math.cos((k * Math.PI) / 12), 1, 0.5 - 0.05 * Math.sin((k * Math.PI) / 12)];
    const position = new Float32Array([...slab.position, 0.5, 1, 0.5, ...Array.from({ length: 24 }, (_, k) => at(k)).flat()]);
    const index = new Uint32Array([...slab.index, ...Array.from({ length: 24 }, (_, k) => [4, 5 + k, 5 + ((k + 1) % 24)]).flat()]);
    expect(settle(position, index)).toBe(1);
    expect(position[13]).toBeCloseTo(1.001, 5);
  });

  test("the made-up house's set: after it none is left, and nothing moved more than a centimetre", () => {
    const dir = new URL('../../../tests/pictures/baked-demo/', import.meta.url), head = JSON.parse(readFileSync(new URL('geo.json', dir), 'utf8')) as BakedHead;
    const file = readFileSync(new URL('geo.bin', dir)), g = partGeometry(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), head.parts.house!);
    const position = g.attributes.position!.array as Float32Array, index = g.index!.array as Uint32Array, was = position.slice();
    expect(settle(position, index)).toBeGreaterThan(0);
    expect(position.reduce((most, v, i) => Math.max(most, Math.abs(v - was[i]!)), 0)).toBeLessThan(0.0101);
    expect(settle(position, index)).toBe(0);
  });
});

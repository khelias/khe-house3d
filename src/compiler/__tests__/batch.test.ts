import { BoxGeometry, BufferGeometry } from 'three';
import { describe, expect, test } from 'vitest';
import { batchParts } from '../batch.js';
import { box } from '../shapes.js';
import type { Part } from '../types.js';

const part = (over: Partial<Part> = {}, at = 0): Part => ({
  layer: 'building', role: 'cladding', geometry: box([at, 0, at + 1, 1], [0, 1]), band: -1, group: 'static',
  cast: true, receive: true, edges: 'solid', decor: false, ...over,
});

const hash = (g: BufferGeometry): string => {
  let h = 2166136261;
  for (const name of Object.keys(g.attributes).sort()) {
    for (const v of g.attributes[name]!.array) h = Math.imul(h ^ Math.round((v) * 1e6), 16777619);
  }
  return `${g.attributes.position?.count}:${h >>> 0}`;
};

describe('batchParts', () => {
  test('parts with the same key merge into one batch', () => {
    const c = batchParts([part({}, 0), part({}, 2), part({}, 4)], 1);
    expect(c.batches).toHaveLength(1);
    expect(c.batches[0]!.parts).toBe(3);
    expect(c.batches[0]!.geometry.attributes.position!.count).toBe(3 * 36);
    expect(c.batches[0]!.geometry.index).toBeNull();
  });

  test('cast, receive, band, group, role and decor each split a batch', () => {
    const c = batchParts([
      part(), part({ cast: false }), part({ receive: false }), part({ band: 0 }), part({ group: 'trees' }), part({ role: 'roof' }), part({ decor: true }),
    ], 1);
    expect(c.batches).toHaveLength(7);
    expect(c.stats.fillBatches).toBe(7);
    expect(c.stats.shadowBatches).toBe(6);
    expect([...c.groups].sort()).toEqual(['static', 'trees']);
  });

  test('parts with different attribute sets still merge', () => {
    const plain = part({}, 0);
    const indexed = part({ geometry: new BoxGeometry(1, 1, 1) }, 0);
    const bare = new BufferGeometry();
    bare.setAttribute('position', box([0, 0, 1, 1], [0, 1]).toNonIndexed().attributes.position!);
    const coloured = part({}, 3);
    coloured.geometry.setAttribute('color', coloured.geometry.attributes.position!.clone());
    const c = batchParts([plain, indexed, part({ geometry: bare }), coloured, part({ room: 2 })], 1);
    expect(c.batches).toHaveLength(1);
    const g = c.batches[0]!.geometry;
    const n = g.attributes.position!.count;
    for (const name of ['position', 'normal', 'uv', 'color', 'room']) expect(g.attributes[name], name).toBeDefined();
    expect(g.attributes.normal!.count).toBe(n);
    expect(g.attributes.uv!.count).toBe(n);
    expect(g.attributes.color!.count).toBe(n);
    expect(g.attributes.room!.getX(n - 1)).toBe(2);
    expect(g.attributes.room!.getX(0)).toBe(-1);
  });

  test('edges merge per (group, band, decor), not per role', () => {
    const c = batchParts([part({ role: 'cladding' }), part({ role: 'roof' }), part({ band: 0 }), part({ edges: 'none' }), part({ decor: true })], 1);
    expect(c.edges).toHaveLength(3);
    const main = c.edges.find((e) => e.band === -1 && !e.decor)!;
    expect(main.geometry.attributes.position!.count).toBe(2 * 24);
    expect(c.stats.edgeBatches).toBe(3);
  });

  test('a wall keeps its own vertex range through merging', () => {
    const a = part({ ref: { kind: 'wall', id: 4 } }, 0), b = part({ ref: { kind: 'wall', id: 7 } }, 5), filler = part({}, 9);
    const c = batchParts([filler, a, b], 1);
    const batch = c.batches[0]!;
    expect(batch.ranges).toEqual([
      { kind: 'wall', id: 4, start: 36, count: 36 },
      { kind: 'wall', id: 7, start: 72, count: 36 },
    ]);
    const xs = (r: { start: number; count: number }): number[] => Array.from({ length: r.count }, (_, i) => batch.geometry.attributes.position!.getX(r.start + i));
    expect(Math.min(...xs(batch.ranges[0]!))).toBeCloseTo(0);
    expect(Math.max(...xs(batch.ranges[0]!))).toBeCloseTo(1);
    expect(Math.min(...xs(batch.ranges[1]!))).toBeCloseTo(5);
  });

  test('the same input compiled twice gives the same geometry', () => {
    const make = (): Part[] => [part({}, 0), part({ role: 'roof' }, 3), part({ band: 1 }, 6), part({ ref: { kind: 'room', id: 1 }, room: 1 }, 8)];
    const a = batchParts(make(), 2), b = batchParts(make(), 2);
    expect(a.batches.map((x) => hash(x.geometry))).toEqual(b.batches.map((x) => hash(x.geometry)));
    expect(a.edges.map((x) => hash(x.geometry))).toEqual(b.edges.map((x) => hash(x.geometry)));
    expect(a.batches.map((x) => x.key)).toEqual(b.batches.map((x) => x.key));
  });

  test('an empty input, and empty parts, compile to an empty scene', () => {
    for (const parts of [[], [part({ geometry: new BufferGeometry() })]]) {
      const c = batchParts(parts, 1);
      expect(c.batches).toEqual([]);
      expect(c.edges).toEqual([]);
      expect(c.groups).toEqual([]);
      expect(c.stats).toMatchObject({ fillBatches: 0, edgeBatches: 0, triangles: 0, roleBands: 0 });
    }
  });
});

import { BoxGeometry, BufferGeometry } from 'three';
import { describe, expect, test } from 'vitest';
import { batchParts } from '../batch.js';
import { compileScene } from '../index.js';
import { box } from '../shapes.js';
import { ROLES, type Part } from '../types.js';
import { BY_ROLE, PLAIN_FINISH, WIREFRAME } from './options.js';
import { FIXTURES, modelOf } from './parity-helpers.js';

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
    const c = batchParts([part({}, 0), part({}, 2), part({}, 4)], 1, BY_ROLE, PLAIN_FINISH);
    expect(c.batches).toHaveLength(1);
    expect(c.batches[0]!.parts).toBe(3);
    expect(c.batches[0]!.geometry.attributes.position!.count).toBe(3 * 36);
    expect(c.batches[0]!.geometry.index).toBeNull();
  });

  test('cast, receive, band, group and class each split a batch', () => {
    const c = batchParts([
      part(), part({ cast: false }), part({ receive: false }), part({ band: 0 }), part({ group: 'trees' }), part({ role: 'roof' }),
    ], 1, BY_ROLE, PLAIN_FINISH);
    expect(c.batches).toHaveLength(6);
    expect(c.stats.fillBatches).toBe(6);
    expect(c.stats.shadowBatches).toBe(5);
    expect([...c.groups].sort()).toEqual(['static', 'trees']);
  });

  test('the season splits a batch under its own key, and a key without one is as it was', () => {
    const c = batchParts([part(), part({}, 2), part({ season: 'summer' }), part({ season: 'winter' }), part({ season: 'winter' }, 2)], 1, BY_ROLE, PLAIN_FINISH);
    expect(c.batches).toHaveLength(3);
    const key = (season?: string): string => c.batches.find((b) => b.season === season)!.key;
    expect(key(undefined)).toBe('static|-1|cladding|11');
    expect(key('summer')).toBe('static|-1|cladding|11|summer');
    expect(key('winter')).toBe('static|-1|cladding|11|winter');
    expect(c.batches.find((b) => b.season === 'winter')!.parts).toBe(2);
    expect(c.batches.find((b) => b.season === undefined)).not.toHaveProperty('season');
  });

  test('parts with different attribute sets still merge', () => {
    const plain = part({}, 0);
    const indexed = part({ geometry: new BoxGeometry(1, 1, 1) }, 0);
    const bare = new BufferGeometry();
    bare.setAttribute('position', box([0, 0, 1, 1], [0, 1]).toNonIndexed().attributes.position!);
    const coloured = part({}, 3);
    coloured.geometry.setAttribute('color', coloured.geometry.attributes.position!.clone());
    const c = batchParts([plain, indexed, part({ geometry: bare }), coloured, part({ room: 2 })], 1, BY_ROLE, PLAIN_FINISH);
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

  test('edges merge per (group, band), not per role', () => {
    const c = batchParts([part({ role: 'cladding' }), part({ role: 'roof' }), part({ band: 0 }), part({ edges: 'none' })], 1, BY_ROLE, PLAIN_FINISH);
    expect(c.edges).toHaveLength(2);
    const main = c.edges.find((e) => e.band === -1)!;
    expect(main.geometry.attributes.position!.count).toBe(2 * 24);
    expect(c.stats.edgeBatches).toBe(2);
  });

  test('a theme without edges gets no edge batches', () => {
    const c = batchParts([part(), part({ band: 0 })], 1, { ...BY_ROLE, edges: false }, PLAIN_FINISH);
    expect(c.edges).toEqual([]);
    expect(c.stats.edgeBatches).toBe(0);
  });

  test('decor merges into its class batch, and a theme without decor leaves it out', () => {
    const list = (): Part[] => [part(), part({ decor: true }, 2), part({ plain: true }, 4)];
    const lit = batchParts(list(), 1, BY_ROLE, PLAIN_FINISH);
    expect(lit.batches).toHaveLength(1);
    expect(lit.batches[0]!.parts).toBe(2);
    const simple = batchParts(list(), 1, WIREFRAME, PLAIN_FINISH);
    expect(simple.batches).toHaveLength(1);
    expect(simple.batches[0]!.parts).toBe(2);
    expect(simple.edges[0]!.geometry.attributes.position!.count).toBe(2 * 24);
  });

  test('roles of one class share a batch and keep their role index per vertex', () => {
    const c = batchParts([part({ role: 'cladding' }, 0), part({ role: 'roof' }, 2), part({ role: 'glass' }, 4)], 1, { ...BY_ROLE, classOf: (r) => (r === 'glass' ? 'glass' : 'solid') }, PLAIN_FINISH);
    expect(c.batches).toHaveLength(2);
    const solid = c.batches.find((b) => b.class === 'solid')!;
    expect(solid.roles).toEqual(['cladding', 'roof']);
    const role = solid.geometry.attributes.role!;
    expect(role.getX(0)).toBe(ROLES.indexOf('cladding'));
    expect(role.getX(36)).toBe(ROLES.indexOf('roof'));
    expect(c.stats.classBands).toBe(2);
  });

  test('replace drops that kind\'s shapes and keeps its slots; the rest of a scene is untouched', () => {
    const slot = { kind: 'bin', group: 'static', band: -1, cast: true, receive: true, at: [1, 0, 2], turn: 0.5, fit: null } as const;
    const other = { ...slot, kind: 'pot' } as const;
    const list = (): Part[] => [part(), part({ replaces: 'bin', role: 'anthracite' }, 2), part({ replaces: 'pot', role: 'pot' }, 4)];
    const none = batchParts(list(), 1, BY_ROLE, PLAIN_FINISH, [slot, other]);
    expect(none.batches).toHaveLength(3);
    expect(none.slots).toEqual([]);
    const some = batchParts(list(), 1, { ...BY_ROLE, replace: ['bin'] }, PLAIN_FINISH, [slot, other]);
    expect(some.batches.map((b) => b.class).sort()).toEqual(['cladding', 'pot']);
    expect(some.slots).toEqual([slot]);
    expect(some.groups).toContain('static');
  });

  test('a wall keeps its own vertex range through merging', () => {
    const a = part({ ref: { kind: 'wall', id: 4 } }, 0), b = part({ ref: { kind: 'wall', id: 7 } }, 5), filler = part({}, 9);
    const c = batchParts([filler, a, b], 1, BY_ROLE, PLAIN_FINISH);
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
    const a = batchParts(make(), 2, BY_ROLE, PLAIN_FINISH), b = batchParts(make(), 2, BY_ROLE, PLAIN_FINISH);
    expect(a.batches.map((x) => hash(x.geometry))).toEqual(b.batches.map((x) => hash(x.geometry)));
    expect(a.edges.map((x) => hash(x.geometry))).toEqual(b.edges.map((x) => hash(x.geometry)));
    expect(a.batches.map((x) => x.key)).toEqual(b.batches.map((x) => x.key));
  });

  test('an empty input, and empty parts, compile to an empty scene', () => {
    for (const parts of [[], [part({ geometry: new BufferGeometry() })]]) {
      const c = batchParts(parts, 1, BY_ROLE, PLAIN_FINISH);
      expect(c.batches).toEqual([]);
      expect(c.edges).toEqual([]);
      expect(c.groups).toEqual([]);
      expect(c.stats).toMatchObject({ fillBatches: 0, edgeBatches: 0, triangles: 0, classBands: 0 });
    }
  });

  test.each(FIXTURES)('every compiled batch on %s carries `room` in -1..rooms-1 matching floors and glass', (fixture) => {
    const model = modelOf(fixture), roomCount = (model.rooms ?? []).length;
    const compiled = compileScene(model, BY_ROLE);
    expect(compiled.rooms).toBe(roomCount);
    expect(compiled.batches.length).toBeGreaterThan(0);
    let floorVertices = 0, glassWithRoom = 0;
    for (const b of compiled.batches) {
      const room = b.geometry.attributes.room;
      expect(room, b.key).toBeDefined();
      expect(room!.count).toBe(b.geometry.attributes.position!.count);
      for (let i = 0; i < room!.count; i++) {
        const v = room!.getX(i);
        expect(Number.isInteger(v) && v >= -1 && v < roomCount, `${b.key}[${i}]=${v}`).toBe(true);
      }
      for (const r of b.ranges) {
        if (r.kind !== 'room') continue;
        floorVertices += r.count;
        for (let i = r.start; i < r.start + r.count; i++) expect(room!.getX(i)).toBe(r.id);
      }
      if (b.roles.includes('glass')) {
        for (let i = 0; i < room!.count; i++) if (room!.getX(i) >= 0) glassWithRoom++;
      }
    }
    expect(floorVertices).toBeGreaterThan(0);
    expect(glassWithRoom).toBeGreaterThan(0);
  });
});

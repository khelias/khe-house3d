import { describe, expect, test } from 'vitest';
import { storeysOf } from '../../core/index.js';
import { collectParts, finishOf } from '../index.js';
import { ROLES } from '../types.js';
import { FIXTURES, expectLayerParity, modelOf } from './parity-helpers.js';

describe.each(FIXTURES)('structure parity on %s', (fixture) => {
  test('ground matches v1', () => expectLayerParity(fixture, 'ground'));
  test('building matches v1', () => expectLayerParity(fixture, 'building'));

  test('every part has a known role and the layer it came from', () => {
    for (const layer of ['ground', 'building'] as const) {
      const parts = collectParts(modelOf(fixture), layer);
      expect(parts.length).toBeGreaterThan(0);
      for (const p of parts) {
        expect(ROLES, `${layer} ${p.tag}`).toContain(p.role);
        expect(p.layer).toBe(layer);
      }
    }
  });
});

describe('ground', () => {
  test('is the lawn and the outside plane, below the lift bands', () => {
    const parts = collectParts(modelOf('fixture-demo.md'), 'ground');
    expect(parts.map((p) => p.role).sort()).toEqual(['lawn', 'outside']);
    expect(parts.every((p) => p.band === -1 && p.group === 'static' && p.receive && !p.cast)).toBe(true);
  });

  test('leaves the pit open on a house with a basement', () => {
    const open = collectParts(modelOf('fixture-storeys.md'), 'ground');
    const flat = collectParts(modelOf('fixture-demo.md'), 'ground');
    const tris = (ps: typeof open): number => ps.reduce((n, p) => n + p.geometry.attributes.position!.count / 3, 0);
    expect(tris(open)).toBeGreaterThan(tris(flat));
  });
});

describe('building', () => {
  test('wall parts carry the index of their wall', () => {
    for (const fixture of FIXTURES) {
      const model = modelOf(fixture), walls = model.walls ?? [];
      const parts = collectParts(model, 'building').filter((p) => p.tag === 'wall');
      expect(parts.length).toBeGreaterThan(0);
      const seen = new Set<number>();
      for (const p of parts) {
        expect(p.ref?.kind, fixture).toBe('wall');
        expect(p.ref!.id).toBeGreaterThanOrEqual(0);
        expect(p.ref!.id).toBeLessThan(walls.length);
        seen.add(p.ref!.id);
      }
      expect(seen.size, `${fixture}: every wall has a part`).toBe(walls.length);
    }
  });

  test('an exterior wall splits into cladding faces, an interior face and an edge; interior walls are interior', () => {
    const model = modelOf('fixture-demo.md');
    const parts = collectParts(model, 'building').filter((p) => p.tag === 'wall' && p.band === -1);
    const roles = new Set(parts.map((p) => p.role));
    expect(roles).toContain('cladding');
    expect(roles).toContain('interior');
    const thin = (model.walls ?? []).findIndex((w) => w.t < 0.3 && typeof w.top !== 'string' && w.finish !== 'panel');
    expect(thin).toBeGreaterThanOrEqual(0);
    const interior = parts.filter((p) => p.ref?.id === thin);
    expect(interior.length).toBeGreaterThan(0);
    expect(interior.every((p) => p.role === 'interior' && p.edges === 'solid')).toBe(true);
  });

  test('panel walls are frame', () => {
    const model = modelOf('fixture-model.md');
    const panels = new Set((model.walls ?? []).flatMap((w, i) => (w.finish === 'panel' ? [i] : [])));
    expect(panels.size).toBeGreaterThan(0);
    const parts = collectParts(model, 'building').filter((p) => p.tag === 'wall' && p.ref && panels.has(p.ref.id));
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.every((p) => p.role === 'frame')).toBe(true);
  });

  test('glass parts exist and name the room they look into', () => {
    const model = modelOf('fixture-demo.md');
    const glass = collectParts(model, 'building').filter((p) => p.role === 'glass');
    expect(glass.length).toBeGreaterThan(0);
    expect(glass.some((p) => p.room !== undefined)).toBe(true);
    for (const p of glass) if (p.room !== undefined) expect(p.room).toBeLessThan(model.rooms!.length);
  });

  test('each room has a floor part with its index, in the role of its floor', () => {
    for (const fixture of FIXTURES) {
      const model = modelOf(fixture), rooms = model.rooms ?? [];
      const floors = collectParts(model, 'building').filter((p) => p.tag === 'floor');
      rooms.forEach((r, i) => {
        const mine = floors.filter((p) => p.room === i);
        expect(mine.length, `${fixture} ${r.id}`).toBeGreaterThanOrEqual(r.rects.length);
        for (const p of mine) {
          expect(p.ref).toEqual({ kind: 'room', id: i });
          expect(p.role).toBe(r.floor === 'paving' ? 'paving' : r.floor === 'tile' ? 'tile' : 'floor');
        }
      });
    }
  });

  test('bands follow the storeys, and the roofs are in the top band', () => {
    for (const fixture of FIXTURES) {
      const model = modelOf(fixture), storeys = storeysOf(model).list.length;
      const parts = collectParts(model, 'building');
      for (const p of parts) {
        expect(p.band, `${fixture} ${p.tag}`).toBeGreaterThanOrEqual(-1);
        expect(p.band, `${fixture} ${p.tag}`).toBeLessThanOrEqual(storeys - 1);
      }
      const roofs = parts.filter((p) => p.tag === 'roof');
      expect(roofs.length).toBeGreaterThan(0);
      expect(roofs.every((p) => p.role === 'roof' || p.role === 'frame' || p.role === 'trim')).toBe(true);
      expect(roofs.every((p) => p.band === storeys - 1)).toBe(true);
    }
    const bands = new Set(collectParts(modelOf('fixture-storeys.md'), 'building').map((p) => p.band));
    expect([...bands].every((b) => b <= 2)).toBe(true);
    expect(bands.has(-1) && bands.has(2)).toBe(true);
  });

  test('a storey above the ground is lifted with its walls and chimneys, the ground storey is not', () => {
    const model = modelOf('fixture-twostorey.md');
    const parts = collectParts(model, 'building');
    expect(parts.some((p) => p.tag === 'wall' && p.band === -1)).toBe(true);
    expect(parts.some((p) => p.tag === 'wall' && p.band === 0)).toBe(true);
    const chimneys = parts.filter((p) => p.tag === 'chimney');
    expect(chimneys.length).toBeGreaterThan(0);
    expect(chimneys.every((p) => p.role === 'chimney')).toBe(true);
    expect(chimneys.some((p) => p.band === -1)).toBe(true);
  });

  test('the fascia on a roof is in the casings role, the roof itself is not', () => {
    const parts = collectParts(modelOf('fixture-demo.md'), 'building').filter((p) => p.tag === 'roof');
    expect(parts.some((p) => p.role === 'roof')).toBe(true);
    // the fascia is always drawn in `trim`; a theme resolves it to `frame` when the model names no trim surface
    expect(finishOf(modelOf('fixture-demo.md')).surfaces.trim).toBeDefined();
    expect(parts.some((p) => p.role === 'trim')).toBe(true);
    expect(parts.some((p) => p.role === 'frame')).toBe(false);
  });

  test('without the fascia finish a roof edge band is frame', () => {
    const parts = collectParts(modelOf('fixture-model.md'), 'building').filter((p) => p.tag === 'roof');
    expect(parts.some((p) => p.role === 'frame')).toBe(true);
    expect(parts.some((p) => p.role === 'trim')).toBe(false);
  });

  test('a roof step is a wall without a model wall to point to', () => {
    const parts = collectParts(modelOf('fixture-model.md'), 'building').filter((p) => p.tag === 'roof-step');
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.every((p) => p.ref === undefined && p.band === 0)).toBe(true);
  });

  test('the carport roof has its rim and bands', () => {
    const parts = collectParts(modelOf('fixture-demo.md'), 'building');
    expect(parts.filter((p) => p.tag === 'band').length).toBe(3 * 4);
    expect(parts.filter((p) => p.tag === 'rim').length).toBe(4);
    expect(parts.some((p) => p.tag === 'post')).toBe(true);
  });

  test('walls, glass and roofs are outlined in a simple theme; trims and corner boards are decor', () => {
    const parts = collectParts(modelOf('fixture-model.md'), 'building');
    expect(parts.filter((p) => p.tag === 'wall').some((p) => p.edges === 'solid')).toBe(true);
    expect(parts.filter((p) => p.role === 'glass' && !p.decor).every((p) => p.edges === 'solid')).toBe(true);
    expect(parts.filter((p) => p.tag === 'roof').every((p) => p.edges === 'solid')).toBe(true);
    expect(parts.filter((p) => p.tag === 'floor').every((p) => p.edges === 'none')).toBe(true);
    for (const tag of ['trim', 'corner', 'base', 'leaf']) {
      const some = parts.filter((p) => p.tag === tag);
      expect(some.length, tag).toBeGreaterThan(0);
      expect(some.every((p) => p.decor), tag).toBe(true);
    }
  });
});

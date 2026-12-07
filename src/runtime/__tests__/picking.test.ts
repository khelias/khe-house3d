import { Group, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { describe, expect, test } from 'vitest';
import { compileScene } from '../../compiler/index.js';
import { storeysOf } from '../../core/index.js';
import { BY_ROLE } from '../../compiler/__tests__/options.js';
import { modelOf } from '../../compiler/__tests__/parity-helpers.js';
import { pickRoom, roomAt, tapAction } from '../picking.js';

/** The compiled floors as meshes in a group per band, carrying the userData assembleScene gives them. */
function floors(fixture: Parameters<typeof modelOf>[0]): { root: Group; bands: Map<number, Group> } {
  const compiled = compileScene(modelOf(fixture), BY_ROLE), root = new Group(), bands = new Map<number, Group>();
  for (const b of compiled.batches) {
    if (!b.ranges.some((r) => r.kind === 'room')) continue;
    const g = bands.get(b.band) ?? new Group();
    bands.set(b.band, g);
    root.add(g);
    const m = new Mesh(b.geometry, new MeshBasicMaterial());
    m.userData = { group: b.group, band: b.band, ranges: b.ranges };
    g.add(m);
  }
  return { root, bands };
}

const centre = (rect: readonly number[]): [number, number] => [((rect[0] as number) + (rect[2] as number)) / 2, ((rect[1] as number) + (rect[3] as number)) / 2];

describe('picking', () => {
  test('a ray straight down at a house room finds that room', () => {
    const model = modelOf('fixture-model.md'), { root } = floors('fixture-model.md');
    const ray = new Raycaster();
    (model.rooms ?? []).forEach((r, i) => {
      if (r.floor === 'paving') return;
      const [x, z] = centre(r.rects[0]!);
      ray.set(new Vector3(x, 30, z), new Vector3(0, -1, 0));
      expect(pickRoom(root, ray), r.id).toBe(i);
    });
  });

  test('on a house with storeys, the top shown floor wins and a hidden band is skipped', () => {
    const model = modelOf('fixture-storeys.md'), { root, bands } = floors('fixture-storeys.md'), st = storeysOf(model);
    const ray = new Raycaster();
    const ids = (model.rooms ?? []).map((r, i) => ({ r, i })).filter(({ r }) => r.floor !== 'paving');
    expect(st.list.length).toBeGreaterThan(1);
    const upper = ids.find(({ r }) => (r.level ?? st.ground) > st.ground);
    expect(upper).toBeDefined();
    const [x, z] = centre(upper!.r.rects[0]!);
    ray.set(new Vector3(x, 60, z), new Vector3(0, -1, 0));
    expect(pickRoom(root, ray)).toBe(upper!.i);
    bands.forEach((g, b) => { if (b >= 0) g.visible = false; });
    expect(pickRoom(root, ray)).not.toBe(upper!.i);
  });

  test('roomAt reads the ranges, and nothing outside them', () => {
    const ranges = [{ kind: 'wall' as const, id: 1, start: 0, count: 6 }, { kind: 'room' as const, id: 4, start: 6, count: 6 }];
    expect(roomAt(ranges, 7)).toBe(4);
    expect(roomAt(ranges, 2)).toBeNull();
    expect(roomAt(ranges, 12)).toBeNull();
  });

  test("tapAction's order: overlay, car, feature, room, none", () => {
    expect(tapAction('m:lamp', { car: true })).toEqual({ marker: 'lamp' });
    expect(tapAction('c:kitchen', null)).toEqual({ room: 'kitchen' });
    expect(tapAction(null, { car: true, room: 2 })).toEqual({ car: true });
    expect(tapAction(null, { feature: 'tub', room: 2 })).toEqual({ feature: 'tub' });
    expect(tapAction(null, { room: 0 })).toEqual({ room: 0 });
    expect(tapAction(null, null)).toEqual({ none: true });
  });
});

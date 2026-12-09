import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { describe, expect, test } from 'vitest';
import { compileScene } from '../../compiler/index.js';
import { storeysOf } from '../../core/index.js';
import { BY_ROLE } from '../../compiler/__tests__/options.js';
import { modelOf } from '../../compiler/__tests__/parity-helpers.js';
import { carWins, pickRoom, roomAt, tapAction } from '../picking.js';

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

  describe('a tap on the car', () => {
    const piece = (at: [number, number, number], size: [number, number, number], over: Record<string, unknown>): Mesh => {
      const m = new Mesh(new BoxGeometry(...size), new MeshBasicMaterial());
      m.position.set(...at);
      m.updateMatrixWorld();
      m.userData = { class: 'matt', ...over };
      return m;
    };
    // a ray along +z from the origin: a wall 10 m out, the car 5 m out (in front) or 20 m out (behind the house)
    const scene = (carZ: number): { root: Group; car: Mesh[]; ray: Raycaster; wall: Mesh } => {
      const root = new Group(), wall = piece([0, 0, 10], [6, 6, 0.3], {}), car = piece([0, 0, carZ], [2, 1, 2], { mover: 'car' });
      root.add(wall, car);
      return { root, car: [car], ray: new Raycaster(new Vector3(0, 0, 0), new Vector3(0, 0, 1)), wall };
    };
    test('wins when it is nearer than the house, loses when the house stands in front of it', () => {
      const front = scene(5), behind = scene(20);
      expect(carWins(front.root, front.ray, front.car)).toBe(true);
      expect(carWins(behind.root, behind.ray, behind.car)).toBe(false);
    });
    test('a roof that is fading, a hidden band and the car\'s own pieces do not stand in front', () => {
      const s = scene(20);
      (s.wall.material as MeshBasicMaterial).transparent = true;
      expect(carWins(s.root, s.ray, s.car)).toBe(true);
      (s.wall.material as MeshBasicMaterial).transparent = false;
      s.wall.visible = false;
      expect(carWins(s.root, s.ray, s.car)).toBe(true);
    });
    test('a ray that misses the car is no car tap', () => {
      const s = scene(5);
      s.ray.set(new Vector3(30, 0, 0), new Vector3(0, 0, 1));
      expect(carWins(s.root, s.ray, s.car)).toBe(false);
    });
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

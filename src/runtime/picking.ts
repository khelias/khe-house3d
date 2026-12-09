// Tapping a room: a ray against the shown floors, `faceIndex * 3` into the batch's ranges. The
// compiler's batches are non-indexed, so a face's first vertex is its index times three. A tap on the car
// counts only when nothing shown and opaque, a wall or a roof among it, stands nearer.
import { Mesh, Raycaster, type Intersection, type Material, type Object3D } from 'three';
import type { Range } from '../compiler/index.js';

const shown = (o: Object3D): boolean => {
  for (let p: Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
};

/** The room (an index into model.rooms) whose range holds vertex `vertex` of a batch, or null. */
export function roomAt(ranges: readonly Range[], vertex: number): number | null {
  const r = ranges.find((q) => q.kind === 'room' && vertex >= q.start && vertex < q.start + q.count);
  return r ? r.id : null;
}

/** The nearest shown room floor under the ray (restricted to `band` when given), as the room's index in model.rooms. */
export function pickRoom(root: Object3D, ray: Raycaster, band?: number): number | null {
  const floors: Mesh[] = [];
  root.traverse((o) => {
    const ranges = o.userData.ranges as Range[] | undefined;
    if (o instanceof Mesh && ranges?.some((r) => r.kind === 'room') && (band === undefined || o.userData.band === band) && shown(o)) floors.push(o as Mesh);
  });
  const hits: Intersection[] = ray.intersectObjects(floors, false);
  for (const h of hits) {
    if (h.faceIndex == null) continue;
    const id = roomAt((h.object.userData.ranges as Range[]), h.faceIndex * 3);
    if (id !== null) return id;
  }
  return null;
}

/**
 * The nearest shown future item under the ray, as its index in model.future.items; items in `skip` (a house room's, while the
 * roof is on) take no tap, and the ray goes on to what is behind them.
 */
export function pickFeature(root: Object3D, ray: Raycaster, skip: ReadonlySet<number> = new Set()): number | null {
  const meshes: Mesh[] = [];
  root.traverse((o) => {
    const ranges = o.userData.ranges as Range[] | undefined;
    if (o instanceof Mesh && ranges?.some((r) => r.kind === 'feature') && shown(o)) meshes.push(o as Mesh);
  });
  for (const h of ray.intersectObjects(meshes, false)) {
    const face = h.faceIndex;
    if (face == null) continue;
    const r = (h.object.userData.ranges as Range[]).find((q) => q.kind === 'feature' && face * 3 >= q.start && face * 3 < q.start + q.count);
    if (!r || skip.has(r.id)) continue;
    // a wall or a roof nearer than the item hides it
    const blockers: Mesh[] = [];
    root.traverse((o) => {
      if (o instanceof Mesh && o.userData.class !== undefined && !(o.userData.ranges as Range[] | undefined)?.some((q) => q.kind === 'feature') && !(o.material as Material).transparent && (o.material as Material).alphaTest === 0 && shown(o)) blockers.push(o as Mesh);
    });
    const far = ray.far;
    ray.far = h.distance - 0.01;
    const hidden = ray.intersectObjects(blockers, false).length > 0;
    ray.far = far;
    return hidden ? null : r.id;
  }
  return null;
}

/**
 * Whether the car is what a tap's ray meets first: it hits one of `carMeshes` and no shown opaque mesh of the scene (walls and
 * roofs included, the car's own pieces and whatever is transparent or cut out, a fading band, glass or foliage cards, aside) is nearer. v1's car wins by
 * layer order whatever stands in front; here the nearest surface wins.
 */
export function carWins(root: Object3D, ray: Raycaster, carMeshes: readonly Mesh[]): boolean {
  const car = ray.intersectObjects(carMeshes as Mesh[], false)[0];
  if (!car) return false;
  const blockers: Mesh[] = [];
  root.traverse((o) => {
    if (o instanceof Mesh && o.userData.mover !== 'car' && o.userData.class !== undefined && !(o.material as Material).transparent && (o.material as Material).alphaTest === 0 && shown(o)) blockers.push(o as Mesh);
  });
  const far = ray.far;
  ray.far = car.distance;
  const near = ray.intersectObjects(blockers, false)[0];
  ray.far = far;
  return !near;
}

export interface LayerHit { car?: true; feature?: string; room?: number }
export type Tap = { marker: string } | { car: true } | { feature: string } | { room: string | number } | { none: true };

/**
 * What a tap does (v1 tapAction): a marker or chip under it ('m:<id>' or 'c:<room>' from the overlay, which wins), else the
 * scene hit: the car, a feature, a room floor; empty space is none. The car's hit is `carWins`'s.
 */
export function tapAction(overlayHit: string | null, layerHit: LayerHit | null): Tap {
  if (overlayHit) return overlayHit[0] === 'm' ? { marker: overlayHit.slice(2) } : { room: overlayHit.slice(2) };
  if (layerHit?.car) return { car: true };
  if (layerHit?.feature) return { feature: layerHit.feature };
  if (layerHit?.room !== undefined) return { room: layerHit.room };
  return { none: true };
}

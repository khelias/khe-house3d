// Small geometry helpers of the building layer's modules: a geometry cut by vertex range, a box by
// its extents, and a wall's local frame as one matrix.
import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Matrix4, type BufferAttribute } from 'three';

/** Vertices [start, start + count) of a non-indexed geometry, as a geometry of its own. */
export function slice(geo: BufferGeometry, start: number, count: number): BufferGeometry {
  const out = new BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const a = geo.attributes[name] as BufferAttribute | undefined;
    if (a) out.setAttribute(name, new Float32BufferAttribute(a.array.slice(start * a.itemSize, (start + count) * a.itemSize), a.itemSize));
  }
  return out;
}

/** A non-indexed geometry with every triangle wound the other way (vertices 1 and 2 swapped), its groups kept. */
export function flipWinding(geo: BufferGeometry): BufferGeometry {
  for (const a of Object.values(geo.attributes) as BufferAttribute[]) {
    const n = a.itemSize, arr = a.array as Float32Array;
    for (let t = 0; t < a.count; t += 3) {
      for (let k = 0; k < n; k++) {
        const i = (t + 1) * n + k, j = (t + 2) * n + k, tmp = arr[i] as number;
        arr[i] = arr[j] as number;
        arr[j] = tmp;
      }
    }
  }
  return geo;
}

/** Each group of a geometry as a geometry (an indexed one is made non-indexed first). */
export function byGroup(geo: BufferGeometry): { materialIndex: number; geometry: BufferGeometry }[] {
  const flat = geo.index ? geo.toNonIndexed() : geo;
  return geo.groups.map((g) => ({ materialIndex: g.materialIndex ?? 0, geometry: slice(flat, g.start, g.count) }));
}

/** A box over x0..x1, y0..y1 and z0..z1 (a local frame's extents). */
export const lbox = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): BufferGeometry =>
  new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);

/** A group's matrix: at (x, y, z), turned about y. */
export const frameAt = (x: number, y: number, z: number, turn: number): Matrix4 => new Matrix4().makeRotationY(turn).premultiply(new Matrix4().makeTranslation(x, y, z));

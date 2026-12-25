// Small geometry helpers the garden layers (trees, surroundings, future) share: a mesh's
// transform baked into its geometry, and a level slab with holes.
import { ExtrudeGeometry, Euler, Matrix4, Path, Quaternion, Shape, Vector2, Vector3, type BufferGeometry } from 'three';

type P3 = readonly [number, number, number];
type Pt = readonly [number, number];

/** The matrix of a mesh at `pos`, turned by the Euler angles (XYZ order) and scaled. */
export function matrixOf(pos: P3, rot: P3 = [0, 0, 0], scale: P3 = [1, 1, 1]): Matrix4 {
  return new Matrix4().compose(new Vector3(...pos), new Quaternion().setFromEuler(new Euler(...rot, 'XYZ')), new Vector3(...scale));
}

/** The matrix of a mesh at `pos` with an explicit orientation. */
export const matrixQ = (pos: P3, q: Quaternion): Matrix4 => new Matrix4().compose(new Vector3(...pos), q, new Vector3(1, 1, 1));

/** The geometry with the matrices applied, parent first (a child's matrix goes after its parent's), in place. */
export function bakeChain(geo: BufferGeometry, ...chain: Matrix4[]): BufferGeometry {
  const m = new Matrix4();
  for (const c of chain) m.multiply(c);
  return geo.applyMatrix4(m);
}

/** A level outline [[x, z], ...] with holes, from y0 up to y1 (v1 future.js slab). */
export function slab(pts: readonly Pt[], holes: readonly (readonly Pt[])[], y0: number, y1: number): BufferGeometry {
  const sh = new Shape(pts.map(([x, z]) => new Vector2(x, z)));
  holes.forEach((h) => sh.holes.push(new Path(h.map(([x, z]) => new Vector2(x, z)))));
  const geo = new ExtrudeGeometry(sh, { depth: y1 - y0, bevelEnabled: false });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, y1, 0);
  return geo;
}

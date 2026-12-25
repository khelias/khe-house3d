// The geometry helpers v1's layers share (v1 house3d/scene/kit.js), as pure functions returning
// geometry in world space: transforms are baked in, so a part is just its vertices.
import { BoxGeometry, BufferAttribute, BufferGeometry, ExtrudeGeometry, Matrix4, Path, Quaternion, Shape, ShapeGeometry, Vector2, Vector3 } from 'three';

type Pt = readonly [number, number];
type P3 = readonly [number, number, number];

/** A stable pseudo-random sequence 0..1 from a string key: v1 kit.js seeded(), the same sequence. */
export function seeded(key: string): () => number {
  let a = 2166136261;
  for (const ch of key) a = Math.imul(a ^ (ch.codePointAt(0) as number), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A closed range [from, to] of numbers. */
export type Range = readonly [number, number];

/** A point in a range at t, 0 to 1. */
export const lerp = ([a, b]: Range, t: number): number => a + (b - a) * t;

/** The geometry with a matrix baked in, in place (the same geometry back; normals and uvs kept). */
export function bake(geo: BufferGeometry, m: Matrix4): BufferGeometry {
  return geo.applyMatrix4(m);
}

/** Moves the geometry by (x, y, z), in place, and returns it. */
export const at = (geo: BufferGeometry, x: number, y: number, z: number): BufferGeometry => geo.translate(x, y, z);

/** A box over [x0, z0, x1, z1] from y0 to y1 (kit.box and kit.solid). */
export function box([x0, z0, x1, z1]: readonly [number, number, number, number], [y0, y1]: Pt): BufferGeometry {
  const geo = new BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  return geo.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
}

/** An upright prism on an outline [[x, z], ...] from y0 to y1 (kit.prism). */
export function prism(pts: readonly Pt[], y0: number, y1: number): BufferGeometry {
  const geo = new ExtrudeGeometry(new Shape(pts.map(([x, z]) => new Vector2(x, z))), { depth: y1 - y0, bevelEnabled: false });
  // shape y becomes world z, the extrusion runs down from y1
  geo.rotateX(Math.PI / 2);
  geo.translate(0, y1, 0);
  return geo;
}

/** A level outline with holes at height 0, facing up (kit.flatShape). */
export function flatShape(pts: readonly Pt[], holes: readonly (readonly Pt[])[] = []): BufferGeometry {
  const shape = new Shape(pts.map(([x, z]) => new Vector2(x, -z)));
  holes.forEach((h) => shape.holes.push(new Path(h.map(([x, z]) => new Vector2(x, -z)))));
  const geo = new ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

const UP = new Vector3(0, 1, 0);

/** A box from p to q, w wide along `across` (any direction round the axis when not given) and d deep (kit.strut). */
export function strut(p: P3, q: P3, w: number, d: number, across?: P3): BufferGeometry {
  const a = new Vector3(...p), b = new Vector3(...q), dir = b.clone().sub(a), len = dir.length();
  const geo = new BoxGeometry(w, len, d);
  dir.normalize();
  const turn = new Matrix4();
  if (across) {
    const ac = new Vector3(...across);
    const x = ac.clone().addScaledVector(dir, -ac.dot(dir)).normalize();
    turn.makeBasis(x, dir, x.clone().cross(dir));
  } else {
    turn.makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(UP, dir));
  }
  const mid = a.add(b).multiplyScalar(0.5);
  return geo.applyMatrix4(turn.premultiply(new Matrix4().makeTranslation(mid.x, mid.y, mid.z)));
}

/** Geometries as one, non-indexed, with the attributes they all have (kit.merge); the inputs are disposed. */
export function merge(geos: readonly BufferGeometry[]): BufferGeometry {
  if (!geos.length) return new BufferGeometry();
  const flat = geos.map((g) => (g.index ? g.toNonIndexed() : g)), out = new BufferGeometry();
  const first = flat[0] as BufferGeometry;
  Object.keys(first.attributes)
    .filter((name) => flat.every((g) => g.attributes[name]))
    .forEach((name) => {
      const size = (first.attributes[name] as BufferAttribute).itemSize;
      const arr = new Float32Array(flat.reduce((n, g) => n + (g.attributes[name] as BufferAttribute).array.length, 0));
      let pos = 0;
      for (const g of flat) {
        const src = (g.attributes[name] as BufferAttribute).array;
        arr.set(src, pos);
        pos += src.length;
      }
      out.setAttribute(name, new BufferAttribute(arr, size));
    });
  new Set([...geos, ...flat]).forEach((g) => g.dispose());
  return out;
}

/** A colour attribute of grey shades from f(x, y, z, i) per vertex (kit.shade). */
export function shade(geo: BufferGeometry, f: (x: number, y: number, z: number, i: number) => number): BufferGeometry {
  const p = geo.attributes.position as BufferAttribute, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.fill(f(p.getX(i), p.getY(i), p.getZ(i), i), i * 3, i * 3 + 3);
  geo.setAttribute('color', new BufferAttribute(c, 3));
  return geo;
}

/** A bar fence span or gate leaf len long along local +x from the ground up: two rails and a bar every BAR_STEP (kit.bars), as geometries. */
export function bars(len: number, h: number): BufferGeometry[] {
  const BAR_STEP = 0.12, BAR = 0.02, RAIL = 0.04;
  const out: BufferGeometry[] = [];
  [0.05, h].forEach((y) => out.push(new BoxGeometry(len, RAIL, RAIL).translate(len / 2, y, 0)));
  const n = Math.max(1, Math.round(len / BAR_STEP));
  for (let i = 0; i <= n; i++) out.push(new BoxGeometry(BAR, h - 0.05, BAR).translate((len * i) / n, (0.05 + h) / 2, 0));
  return out;
}

/** The geometry with every uv at the middle of the unit square: a glow part is full light all over. */
export function centred(geo: BufferGeometry): BufferGeometry {
  const n = geo.attributes.position!.count;
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(n * 2).fill(0.5), 2));
  return geo;
}

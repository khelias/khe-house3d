// Roof geometry for every kind (shed, hip, gable, flat), as v1 house3d/house3d.js and
// house3d_model.py computed it: the roof line, the faces of a wing roof clipped to where each
// is the surface, its peak and normal, and where a plan segment crosses the faces' edges.
import type { FaceSet, HouseModel, PlaneEq, Rect2D, Roof, RoofKind, ShedRoof, Vec2, Vec3, WingRoof } from './types.js';
import { D2R, inRects, nth } from './util.js';

/** Walls stop just under the roof so the two outlines do not z-fight. */
export const ROOF_GAP = 0.06;

type Half = readonly [number, number, number];
type Poly = Vec2[];

export const roofKind = (r: Roof): RoofKind => r.kind ?? 'shed';
export const roofSlope = (r: Roof): number => r.slope ?? Math.tan((r.pitch_deg ?? 0) * D2R);
export const isShed = (r: Roof): r is ShedRoof => roofKind(r) === 'shed';

interface WingFace {
  plane: PlaneEq;
  halves: Half[];
}

// a wing roof's faces on one wing q: each its plane and the half-planes (a x + b z + c <= 0) of
// where it is the wing's surface, nearer its own edge than the others'; flat is one face
function wingFaces(r: WingRoof, q: Rect2D): WingFace[] {
  const [x0, z0, x1, z1] = q;
  const inside: Half[] = [[-1, 0, x0], [1, 0, -x1], [0, -1, z0], [0, 1, -z1]];
  if (r.kind === 'flat') return [{ plane: [0, 0, r.y], halves: inside }];
  const s = roofSlope(r), e = r.eave_y;
  const ds: Half[] = [[1, 0, -x0], [-1, 0, x1], [0, 1, -z0], [0, -1, z1]];
  const across = r.kind === 'gable' ? (r.ridge === 'x' ? ds.slice(2) : ds.slice(0, 2)) : ds;
  return across.map((d, k) => ({
    plane: [s * d[0], s * d[1], e + s * d[2]] as const,
    halves: [...inside, ...across.filter((_, j) => j !== k).map((o): Half => [d[0] - o[0], d[1] - o[1], d[2] - o[2]])],
  }));
}

/** A roof's plan rects: a wing roof's own, a shed roof's outline box as one (v1 house3d_model.roof_rects). */
export function roofRects(r: Roof): Rect2D[] {
  return isShed(r) ? [roofBbox(r)] : r.rects.map((q): Rect2D => [q[0], q[1], q[2], q[3]]);
}

/** [x0, z0, x1, z1] round a roof's outline or wings (v1 house3d_model.roof_bbox). */
export function roofBbox(r: Roof): Rect2D {
  if (isShed(r)) {
    const xs = r.outline.map((p) => p[0]), zs = r.outline.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
  }
  const q = r.rects;
  return [Math.min(...q.map((w) => w[0])), Math.min(...q.map((w) => w[1])), Math.max(...q.map((w) => w[2])), Math.max(...q.map((w) => w[3]))];
}

/**
 * Per-wing plane equations (A, B, C) for y = A x + B z + C, aligned with roofRects (v1 house3d_model.roof_planes):
 * a shed's one plane, a flat wing's level one, a hip wing's four (x0, x1, z0, z1 edges) and a gable wing's two.
 */
export function roofPlanes(r: Roof): PlaneEq[][] {
  if (isShed(r)) {
    const s = roofSlope(r);
    if (r.falls === 'west') return [[[s, 0, r.high_y - s * (r.high_x ?? 0)]]];
    if (r.falls === 'east') return [[[-s, 0, r.high_y + s * (r.high_x ?? 0)]]];
    if (r.falls === 'north') return [[[0, s, r.high_y - s * (r.high_z ?? 0)]]];
    return [[[0, -s, r.high_y + s * (r.high_z ?? 0)]]];
  }
  if (r.kind === 'flat') return r.rects.map(() => [[0, 0, r.y]]);
  const s = roofSlope(r), e = r.eave_y;
  return r.rects.map(([x0, z0, x1, z1]) => {
    const ds: Half[] = [[1, 0, -x0], [-1, 0, x1], [0, 1, -z0], [0, -1, z1]];
    const across = r.kind === 'gable' ? (r.ridge === 'x' ? ds.slice(2) : ds.slice(0, 2)) : ds;
    return across.map(([a, b, c]): PlaneEq => [s * a, s * b, e + s * c]);
  });
}

const atPlane = ([a, b, c]: PlaneEq, x: number, z: number): number => a * x + b * z + c;

/** The roof line of roof r as (x, z) -> y, for every kind. */
export function roofHeight(r: Roof): (x: number, z: number) => number {
  if (isShed(r)) {
    const slope = roofSlope(r);
    if (r.falls === 'north' || r.falls === 'south') {
      const sign = r.falls === 'north' ? -1 : 1, highZ = r.high_z ?? 0;
      return (_x, z) => r.high_y - sign * (z - highZ) * slope;
    }
    const sign = r.falls === 'west' ? -1 : 1, highX = r.high_x ?? 0;
    return (x) => r.high_y - sign * (x - highX) * slope;
  }
  const wings = r.rects.map((q) => ({ q, planes: wingFaces(r, q).map((f) => f.plane) }));
  const wing = (w: { planes: PlaneEq[] }, x: number, z: number) => Math.min(...w.planes.map((p) => atPlane(p, x, z)));
  return (x, z) => {
    let best = -Infinity, near: [(typeof wings)[number], number, number] | null = null, nearD = Infinity;
    for (const w of wings) {
      const [x0, z0, x1, z1] = w.q;
      if (x >= x0 && x <= x1 && z >= z0 && z <= z1) best = Math.max(best, wing(w, x, z));
      else if (best === -Infinity) {
        const cx = Math.min(Math.max(x, x0), x1), cz = Math.min(Math.max(z, z0), z1), d = Math.hypot(x - cx, z - cz);
        if (d < nearD) { nearD = d; near = [w, cx, cz]; }
      }
    }
    if (best > -Infinity || near === null) return best;
    return wing(near[0], near[1], near[2]);
  };
}

/**
 * The roof line's height at plan point (x, z) as v1 house3d_model.roof_height reads it: a wing's eave (or a flat
 * roof's y) plus the slope times its distance to the nearest edge across the ridge, so a negative slope
 * gives what Python gives, where roofHeight (the min of the planes, as v1 has it) gives the other side.
 */
export function roofHeightAt(r: Roof, x: number, z: number): number {
  if (isShed(r)) return roofHeight(r)(x, z);
  const wing = (q: Rect2D, px: number, pz: number): number => {
    if (r.kind === 'flat') return r.y;
    const [x0, z0, x1, z1] = q;
    const ds = [px - x0, x1 - px, pz - z0, z1 - pz];
    return r.eave_y + roofSlope(r) * Math.min(...(r.kind === 'gable' ? (r.ridge === 'x' ? ds.slice(2) : ds.slice(0, 2)) : ds));
  };
  const inside = r.rects.filter(([x0, z0, x1, z1]) => x0 <= x && x <= x1 && z0 <= z && z <= z1);
  if (inside.length) return Math.max(...inside.map((q) => wing(q, x, z)));
  const at = (q: Rect2D): Vec2 => [Math.min(Math.max(x, q[0]), q[2]), Math.min(Math.max(z, q[1]), q[3])];
  let best = nth(r.rects, 0), bestD = Infinity;
  for (const q of r.rects) {
    const [cx, cz] = at(q), d = Math.hypot(x - cx, z - cz);
    if (d < bestD) { bestD = d; best = q; }
  }
  const [cx, cz] = at(best);
  return wing(best, cx, cz);
}

/** A convex plan polygon cut to where a x + b z + c <= 0. */
export function clipHalf(poly: readonly Vec2[], [a, b, c]: Half): Poly {
  const f = ([x, z]: Vec2) => a * x + b * z + c, out: Poly = [];
  poly.forEach((p, i) => {
    const q = nth(poly, (i + 1) % poly.length), fp = f(p), fq = f(q);
    if (fp <= 0) out.push(p);
    if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) {
      const t = fp / (fp - fq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  });
  return out;
}

export const polyArea = (poly: readonly Vec2[]): number =>
  Math.abs(poly.reduce((a, [x, z], i) => { const [u, v] = nth(poly, (i + 1) % poly.length); return a + x * v - u * z; }, 0)) / 2;
const AREA_EPS = 1e-6, HEIGHT_EPS = 1e-6;
const kept = (p: readonly Vec2[]): boolean => p.length >= 3 && polyArea(p) > AREA_EPS;

// convex polygon poly less the convex region where every half-plane holds: the pieces outside
// each half-plane in turn, all convex
function subtract(poly: Poly, halves: readonly Half[]): Poly[] {
  const out: Poly[] = [];
  let rest = poly;
  for (const h of halves) {
    // a half-plane with no direction is the whole plane or nothing
    if (Math.abs(h[0]) < 1e-12 && Math.abs(h[1]) < 1e-12) {
      if (h[2] > 0) return [...out, rest];
      continue;
    }
    const outside = clipHalf(rest, [-h[0], -h[1], -h[2]]);
    if (kept(outside)) out.push(outside);
    rest = clipHalf(rest, h);
    if (!kept(rest)) return out;
  }
  return out;
}

/**
 * A wing roof's faces: each wing's faces clipped to where that wing is the roof's surface, as
 * convex plan polygons with their plane, and the faces' polygon edges that lie on the roof's outer
 * outline, each with its face's plane. Where two wings stand equally high, the first keeps the face.
 */
export function roofFaces(r: WingRoof): FaceSet {
  const rects = r.rects, wings = rects.map((q) => wingFaces(r, q));
  const faces: FaceSet['faces'] = [];
  wings.forEach((list, wi) => list.forEach((f) => {
    const [x0, z0, x1, z1] = nth(rects, wi);
    let pieces = [f.halves.reduce<Poly>((p, h) => (p.length >= 3 ? clipHalf(p, h) : p), [[x0, z0], [x1, z0], [x1, z1], [x0, z1]])].filter(kept);
    // take away where a face of another wing stands higher, or as high on an earlier wing
    wings.forEach((other, wj) => {
      if (wj === wi) return;
      const eps = wj < wi ? -HEIGHT_EPS : HEIGHT_EPS;
      // g over f: f - g + eps <= 0
      other.forEach((g) => {
        pieces = pieces.flatMap((p) => subtract(p, [...g.halves, [f.plane[0] - g.plane[0], f.plane[1] - g.plane[1], f.plane[2] - g.plane[2] + eps]]));
      });
    });
    pieces.forEach((poly) => faces.push({ poly, plane: f.plane, wing: wi }));
  }));
  const edges: FaceSet['edges'] = [];
  faces.forEach(({ poly, plane }) => poly.forEach((p, i) => {
    const q = nth(poly, (i + 1) % poly.length), L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (L < 1e-6) return;
    const m: Vec2 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], n: Vec2 = [-(q[1] - p[1]) / L, (q[0] - p[0]) / L], k = 1e-4;
    const a: Vec2 = [m[0] + n[0] * k, m[1] + n[1] * k], b: Vec2 = [m[0] - n[0] * k, m[1] - n[1] * k];
    if (inRects(rects, a) !== inRects(rects, b) && !inRects(rects, m, true)) edges.push([p, q, plane]);
  }));
  return { faces, edges };
}

/** The plane of the face plan point [x, z] lies in, the first on a shared edge; null off the roof. */
export function faceAt({ faces }: FaceSet, [x, z]: Vec2): PlaneEq | null {
  const eps = 1e-9;
  const hit = faces.find(({ poly }) => {
    const sides = poly.map((p, i) => { const q = nth(poly, (i + 1) % poly.length); return (q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]); });
    return sides.every((c) => c >= -eps) || sides.every((c) => c <= eps);
  });
  return hit ? hit.plane : null;
}

/** The highest point of roof r's line: a shed's high_y, a flat's y, a hip or gable's highest wing ridge. */
export function roofPeak(r: Roof): number {
  if (isShed(r)) return r.high_y;
  if (r.kind === 'flat') return r.y;
  const s = roofSlope(r), gableX = r.kind === 'gable' && r.ridge === 'x', gableZ = r.kind === 'gable' && r.ridge === 'z';
  return Math.max(...r.rects.map(([x0, z0, x1, z1]) => r.eave_y + (s * (gableX ? z1 - z0 : gableZ ? x1 - x0 : Math.min(x1 - x0, z1 - z0))) / 2));
}

// the card asks for a PV item's normal on every sun tick; a roof's faces are built once
const NORMAL_FACES = new WeakMap<object, FaceSet>();

/**
 * The unit normal of a roof's top, leaning towards the side it falls to: a shed roof's plane, a hip
 * or gable roof's face at plan point `at`; straight up off the roof, without `at` and on a flat roof.
 */
export function roofNormal(model: Pick<HouseModel, 'roofs'>, roofId: string, at?: Vec2 | null): Vec3 {
  const r = model.roofs[roofId];
  if (r === undefined) throw new Error(`roof ${roofId} is not in the model`);
  if (!isShed(r)) {
    let faces = NORMAL_FACES.get(r);
    if (faces === undefined) NORMAL_FACES.set(r, (faces = roofFaces(r)));
    const p = at ? faceAt(faces, at) : null;
    if (!p) return [0, 1, 0];
    const n = Math.hypot(p[0], 1, p[1]);
    return [-p[0] / n, 1 / n, -p[1] / n];
  }
  const slope = roofSlope(r);
  const n = Math.hypot(slope, 1);
  if (r.falls === 'north' || r.falls === 'south') {
    const sign = r.falls === 'north' ? -1 : 1;
    return [0, 1 / n, (sign * slope) / n];
  }
  const sign = r.falls === 'west' ? -1 : 1;
  return [(sign * slope) / n, 1 / n, 0];
}

/** What roofTop needs of modelFrame()'s roof: each roof's line and the gap walls keep under it. */
export interface RoofLines {
  fns: Record<string, (x: number, z: number) => number>;
  gap: number;
}

/** The height of a roof slab's top surface at (x, z): the slab runs up from under the roof line by its thickness. */
export function roofTop(roof: RoofLines, model: Pick<HouseModel, 'roofs'>, roofId: string): (x: number, z: number) => number {
  const fn = roof.fns[roofId], r = model.roofs[roofId];
  if (fn === undefined || r === undefined) throw new Error(`roof ${roofId} is not in the model`);
  const thick = r.thick;
  return (x, z) => fn(x, z) - roof.gap + thick;
}

/**
 * The distances along the plan segment a -> b, strictly inside it, where it crosses one of segs:
 * a wall's top is sampled there too, so it follows a wing roof's ridge, hips and valleys.
 */
export function crossings(a: Vec2, b: Vec2, segs: readonly (readonly [Vec2, Vec2])[]): number[] {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), out: number[] = [];
  segs.forEach(([p, q]) => {
    const ex = q[0] - p[0], ez = q[1] - p[1], den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-12) return;
    const t = ((p[0] - a[0]) * ez - (p[1] - a[1]) * ex) / den, s = ((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / den;
    if (t > 1e-6 && t < 1 - 1e-6 && s >= -1e-9 && s <= 1 + 1e-9) out.push(t * L);
  });
  return out;
}

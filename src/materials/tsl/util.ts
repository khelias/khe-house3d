// Helpers shared by the procedural patterns: the v1 hash, a tiled coordinate, and the
// anti-aliased line and band masks. Every mask takes the pixel's footprint in the coordinate's own
// unit (`fwidth` of the raw, un-wrapped coordinate, which has no seam), and fades to its mean share
// once the pixel covers whole periods, so a far-off surface tends to the pattern's mean shade.
import type { Node } from 'three/webgpu';
import { clamp, dFdx, dFdy, float, fract, fwidth, max, min, mix, mod, positionWorld, normalWorldGeometry, select, sin, smoothstep, uv, vec3, cross, dot } from 'three/tsl';

export type F = Node<'float'>;
type V3 = Node<'vec3'>;
export type Num = F | number;

/** A number or node as a float node. */
const num = (x: Num): F => (typeof x === 'number' ? float(x) : x);

/** The surface's metre UV (v1's textures were repeated at 1 / tile of it). */
export const surfaceUv = (): Node<'vec2'> => uv();

/** A light sprite's radial gradient (v1's canvas textures): `peak` at the middle, `level` at `knee` of the radius `t`, 0 at the edge. */
export const sprite = (t: F, knee: number, level: number, peak: number): F =>
  select(t.lessThan(knee), float(peak).sub(t.div(knee).mul(peak - level)), float(level).mul(float(1).sub(t.sub(knee).div(1 - knee))).max(0));

/** A grey shade as a vec3. */
export const grey = (g: Num): V3 => vec3(num(g));

/** v1's `hash(a, b)`: a stable pseudo-random 0..1 from two whole numbers, the same on every tile. */
export const hash2 = (a: Num, b: Num): F => fract(sin(num(a).mul(12.9898).add(num(b).mul(78.233))).mul(43758.5453));

/** The coordinate wrapped onto a tile of `tile` metres, [0, tile). */
export const wrap = (t: Num, tile: number): F => mod(num(t), tile);

/** Whether a number is odd (for a row's half-bond stagger), 0 or 1. */
export const odd = (r: Num): F => mod(num(r), 2);

/** The pixel's footprint of a coordinate in its own unit, never zero. */
export const footprint = (t: Num): F => max(fwidth(num(t)), 1e-6);

/** Fades `local` to `mean` as the footprint `f` grows from a quarter to three quarters of `period`. */
export const toMean = (local: F, mean: Num, f: F, period: Num): F => mix(local, num(mean), smoothstep(num(period).mul(0.25), num(period).mul(0.75), f));

/**
 * Box-filtered coverage, 0..1, of the interval [lo, hi] by the pixel [t - f/2, t + f/2] (t not
 * wrapped: the caller gives the signed offset from the nearest period edge where a band has a seam).
 */
export function band(t: F, lo: number, hi: number, f: F): F {
  const w = max(f, (hi - lo) * 0.05);
  return clamp(min(t.add(w.mul(0.5)), hi).sub(max(t.sub(w.mul(0.5)), lo)).div(w), 0, 1);
}

/**
 * Coverage, 0..1, of the joints of width `joint` centred on every multiple of `step` (v1's
 * `inJoint`), box-filtered by the footprint `f` and fading to the mean share joint / step.
 */
export function lineMask(t: Num, step: Num, joint: number, f: F): F {
  const s = num(step), m = mod(num(t), s), d = min(m, s.sub(m));
  return toMean(band(d, -joint * 0.5, joint * 0.5, f), s.reciprocal().mul(joint), f, s);
}

/** The signed distance from `t` to the nearest multiple of `step`, in [-step/2, step/2). */
export const nearest = (t: Num, step: number): F => {
  const m = mod(num(t).add(step * 0.5), step);
  return m.sub(step * 0.5);
};

/** A three-way choice of numbers by an index 0, 1 or 2. */
export const pick3 = (i: F, a: number, b: number, c: number): F => select(i.lessThan(0.5), num(a), select(i.lessThan(1.5), num(b), float(c)));

/**
 * Whether the surface's UV mapping is mirrored (a wall's back face, which reuses the front's UVs
 * the other way round). It is the handedness of the UV frame against the geometric normal, both read
 * from screen-space derivatives: the sign of the UV determinant times that of the position's
 * screen-space cross product, so it does not change with the backend's framebuffer y direction.
 */
export function mirrored(): Node<'bool'> {
  const st = uv(), p = positionWorld;
  const dux = dFdx(st), duy = dFdy(st);
  const det = dux.x.mul(duy.y).sub(dux.y.mul(duy.x));
  const h = dot(cross(dFdx(p), dFdy(p)), normalWorldGeometry).mul(det);
  return h.lessThan(0);
}

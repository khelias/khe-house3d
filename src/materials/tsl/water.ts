// The hot tub's soft, organic ripples (v1 kit.js waterNormal()) as a tangent-space normal: six
// cosine waves of the UV tiled at WATER_TILE m, the slope scaled by 0.08, in the form three's
// `normalNode` takes (a normal map's encoded colour through `normalMap`). A wave whose period is
// under a few pixels fades out, so far off the water is flat.
import { cos, float, fwidth, max, normalMap, smoothstep, vec3 } from 'three/tsl';
import type { Pattern } from './types.js';
import { surfaceUv, type F } from './util.js';

const WATER_TILE = 0.55, SLOPE = 0.08;
// [cycles across the tile along u, along v, amplitude, phase]
const WAVES = [
  [2, 1, 0.35, 0.4], [-1, 3, 0.28, 1.7], [3, -2, 0.22, 3.1],
  [4, 3, 0.16, 0.9], [-3, -4, 0.14, 2.3], [6, -1, 0.09, 4.2],
] as const;

/** `scale` the ripples' strength, as v1's normalScale (its octagon tub's 0.22). */
export function water(scale = 1): Pattern {
  const st = surfaceUv(), u = st.x.div(WATER_TILE), v = st.y.div(WATER_TILE), f = max(fwidth(u), fwidth(v));
  let dx: F = float(0), dy: F = float(0);
  for (const [fx, fy, amp, ph] of WAVES) {
    const keep = smoothstep(0.25, 0.5, f.mul(Math.hypot(fx, fy))).oneMinus();
    const c = cos(u.mul(fx).add(v.mul(fy)).mul(2 * Math.PI).add(ph)).mul(keep).mul(amp);
    dx = dx.add(c.mul(fx));
    dy = dy.add(c.mul(fy));
  }
  const n = vec3(dx.mul(-SLOPE * scale), dy.mul(-SLOPE * scale), 1).normalize();
  return { normal: normalMap(n.mul(0.5).add(0.5)) };
}

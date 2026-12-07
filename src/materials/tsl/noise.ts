// The lawn's mottle and the road's asphalt (v1 kit.js noiseTexture()): smooth value noise, octave by
// octave on n x n cells that wrap with the NOISE_TILE m tile, as grey shades from 1 down by DEPTH.
// The lattice's value is v1's hash of the wrapped cell plus the octave's offsets, eased with
// f * f * (3 - 2f). An octave whose cells are smaller than a pixel fades to its mean, 0.5.
import { floor, fwidth, max, mix, mod, smoothstep } from 'three/tsl';
import type { Pattern } from './types.js';
import { grey, hash2, surfaceUv, type F } from './util.js';

const NOISE_TILE = 6;
const LAWN_OCTAVES = [[3, 0.55], [12, 0.3], [48, 0.15]] as const, LAWN_DEPTH = 0.16;
const ASPHALT_OCTAVES = [[4, 0.4], [96, 0.6]] as const, ASPHALT_DEPTH = 0.12;

const ease = (f: F): F => f.mul(f).mul(f.mul(-2).add(3));

function octave(n: number, k: number): F {
  const st = surfaceUv(), x = st.x.mul(n / NOISE_TILE), y = st.y.mul(n / NOISE_TILE);
  const a = floor(x), b = floor(y), sx = ease(x.sub(a)), sy = ease(y.sub(b));
  const at = (ca: F, cb: F): F => hash2(mod(ca, n).add((k + 1) * 131), mod(cb, n).add((k + 1) * 71));
  const top = mix(at(a, b), at(a.add(1), b), sx), bottom = mix(at(a, b.add(1)), at(a.add(1), b.add(1)), sx);
  return mix(mix(top, bottom, sy), 0.5, smoothstep(0.35, 1, max(fwidth(x), fwidth(y))));
}

function mottle(octaves: readonly (readonly [number, number])[], depth: number): Pattern {
  let sum: F | undefined;
  octaves.forEach(([n, w], k) => {
    const o = octave(n, k).mul(w);
    sum = sum ? sum.add(o) : o;
  });
  return { color: grey(sum!.mul(-depth).add(1)) };
}

export const lawn = (): Pattern => mottle(LAWN_OCTAVES, LAWN_DEPTH);
export const road = (): Pattern => mottle(ASPHALT_OCTAVES, ASPHALT_DEPTH);

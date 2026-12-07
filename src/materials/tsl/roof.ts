// The pitched roof's profiles (v1 kit.js roofMap()) on slope-aligned metre UVs: u runs along the
// eave, v uphill. 'seam' is 4 standing-seam sheets per 2 m tile; 'tile' 6 staggered courses of 6
// fluted tiles on a 1.8 m tile. Each sheet and tile varies a little in shade.
import { clamp, floor, fract, fwidth, max, mix, mod, sin } from 'three/tsl';
import type { Node } from 'three/webgpu';
import type { Pattern } from './types.js';
import { band, footprint, grey, hash2, nearest, odd, surfaceUv, toMean, wrap, type F } from './util.js';

const ROOF_SEAM_TILE = 2, ROOF_SEAM_PITCH = 0.5, ROOF_SEAM_SHADOW = 0.015, ROOF_SEAM_HI = 0.03;
const ROOF_TILE_SIZE = 1.8, ROOF_TILE_W = 0.3, ROOF_TILE_H = 0.3, ROOF_TILE_LIP = 0.1, ROOF_TILE_SIDE = 0.06;

const SEAM_BASE = 0.9, SEAM_DARK = 0.48;
// the mean shades the patterns fade to far off: the seam's sheet with its two lines, the tile with its sides and lip
const SEAM_MEAN = (ROOF_SEAM_SHADOW * SEAM_DARK + (ROOF_SEAM_HI - ROOF_SEAM_SHADOW) + (ROOF_SEAM_PITCH - ROOF_SEAM_HI) * SEAM_BASE) / ROOF_SEAM_PITCH;
const TILE_MEAN = 0.88 * (1 - ROOF_TILE_SIDE * 0.28) * (1 - ROOF_TILE_LIP * 0.25);

function seam(): Pattern {
  const st = surfaceUv(), f = footprint(st.x);
  const sheet = floor(wrap(st.x, ROOF_SEAM_TILE).div(ROOF_SEAM_PITCH));
  // the signed distance to the nearest seam: the shadow line follows it, then the lit edge
  const c = nearest(st.x, ROOF_SEAM_PITCH);
  const base = hash2(sheet, 19).sub(0.5).mul(0.05).add(1).mul(SEAM_BASE);
  const shade = mix(mix(base, SEAM_DARK, band(c, 0, ROOF_SEAM_SHADOW, f)), 1, band(c, ROOF_SEAM_SHADOW, ROOF_SEAM_HI, f));
  return { color: grey(toMean(shade, SEAM_MEAN, f, ROOF_SEAM_PITCH)) };
}

function tile(): Pattern {
  const st = surfaceUv(), cols = Math.round(ROOF_TILE_SIZE / ROOF_TILE_W);
  const u = wrap(st.x, ROOF_TILE_SIZE), v = wrap(st.y, ROOF_TILE_SIZE);
  const row = floor(v.div(ROOF_TILE_H)), lv = fract(v.div(ROOF_TILE_H));
  // every other course is shifted half a tile
  const ou = mod(u.add(odd(row).mul(ROOF_TILE_W / 2)), ROOF_TILE_SIZE);
  const col = mod(floor(ou.div(ROOF_TILE_W)), cols), lu = fract(ou.div(ROOF_TILE_W));
  const flute = sin(lu.mul(2 * Math.PI)).mul(0.08).add(1);
  let shade: F = hash2(row, col.add(23)).sub(0.5).mul(0.08).add(1).mul(0.88).mul(flute);
  // the tile's dark side edge, filtered by the footprint in tile widths
  const side = band(nearest(ou.div(ROOF_TILE_W), 1), 0, ROOF_TILE_SIDE, footprint(st.x).div(ROOF_TILE_W));
  shade = shade.mul(mix(1, 0.72, side) as F);
  // the lip's shade ramps up from half over the first ROOF_TILE_LIP of the course
  shade = shade.mul(clamp(lv.div(ROOF_TILE_LIP), 0, 1).mul(0.5).add(0.5));
  const f: Node<'float'> = max(fwidth(st.x), fwidth(st.y));
  return { color: grey(toMean(shade, TILE_MEAN, f, ROOF_TILE_H)) };
}

/** The roof's pattern, or null for a plain roof. */
export function roofPattern(kind: 'plain' | 'seam' | 'tile'): Pattern | null {
  return kind === 'seam' ? seam() : kind === 'tile' ? tile() : null;
}

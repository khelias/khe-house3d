// Floors, walls and the fence as joints on a metre-UV tile (v1 kit.js planks(), tiles(),
// splashTiles(), pavers(), wireMesh()): a joint is a box-filtered line mask (util.ts), so far off
// a surface tends to its mean shade. Each stone, plank or tile varies in shade from a hash of its
// row and column, the same on every tile.
import { floor, max, mix, mod, sin, vec3 } from 'three/tsl';
import type { Pattern } from './types.js';
import { footprint, grey, hash2, lineMask, odd, pick3, surfaceUv, wrap } from './util.js';

const FLOOR_TILE = 2.4;

// the oak floor: rows of planks about PLANK wide along world z (the UV's v), each row of planks one
// of PLANK_LENS long from a staggered start, all dividing the tile; the joint between them darker
const PLANK = 0.18, PLANK_LENS = [0.8, 1.2, 2.4] as const, PLANK_VAR = 0.06, PLANK_JOINT = 0.003, PLANK_JOINT_SHADE = 178 / 255;

export function planks(): Pattern {
  const st = surfaceUv(), rows = Math.round(FLOOR_TILE / PLANK), w = FLOOR_TILE / rows;
  // u runs along the planks (the UV's v), v across the rows (its u)
  const u = wrap(st.y, FLOOR_TILE), v = wrap(st.x, FLOOR_TILE), r = floor(v.div(w));
  const len = pick3(floor(hash2(r, 1).mul(PLANK_LENS.length)), ...PLANK_LENS);
  const start = hash2(r, 2).mul(len);
  const ou = mod(u.add(start), FLOOR_TILE), c = floor(ou.div(len));
  const joint = max(lineMask(v, w, PLANK_JOINT, footprint(st.x)), lineMask(ou, len, PLANK_JOINT, footprint(st.y)));
  const g = hash2(r, c.add(3)).sub(0.5).mul(2 * PLANK_VAR).add(1).mul(0.93);
  return { color: grey(mix(g, PLANK_JOINT_SHADE, joint)) };
}

// the wet rooms' wood-look tile: TILE_W by TILE_L, half-bond, a white grout joint
const TILE_W = 0.2, TILE_L = 1.2, GROUT = 0.004;

export function wetTiles(): Pattern {
  const st = surfaceUv(), u = wrap(st.x, FLOOR_TILE), v = wrap(st.y, FLOOR_TILE), r = floor(v.div(TILE_W));
  const ou = mod(u.add(odd(r).mul(TILE_L / 2)), FLOOR_TILE), c = floor(ou.div(TILE_L));
  const joint = max(lineMask(v, TILE_W, GROUT, footprint(st.y)), lineMask(ou, TILE_L, GROUT, footprint(st.x)));
  const g = hash2(r, c.add(7)).sub(0.5).mul(0.08).add(1).mul(0.86);
  return { color: grey(mix(g, 1, joint)) };
}

// the kitchen wall's tiles: SPLASH_W wide and SPLASH_H high in a straight stack, a soft grey joint
const SPLASH_TILE = 1.2, SPLASH_W = 0.6, SPLASH_H = 0.3, SPLASH_JOINT = 0.003;
const SPLASH_JOINT_COLOR = [196 / 255, 195 / 255, 191 / 255] as const;

export function splash(): Pattern {
  const st = surfaceUv(), u = wrap(st.x, SPLASH_TILE), v = wrap(st.y, SPLASH_TILE);
  const joint = max(lineMask(u, SPLASH_W, SPLASH_JOINT, footprint(st.x)), lineMask(v, SPLASH_H, SPLASH_JOINT, footprint(st.y)));
  const g = hash2(floor(v.div(SPLASH_H)), floor(u.div(SPLASH_W)).add(11)).sub(0.5).mul(0.025).add(1).mul(0.97);
  return { color: mix(grey(g), vec3(...SPLASH_JOINT_COLOR), joint) };
}

// the paving's stones: running-bond rows ROW deep of stones STONE long, the long joints waving WAVE
// either way, on a PAVER_TILE m tile that holds whole rows and stones; joints are white
const PAVER_TILE = 0.9, STONE = 0.225, ROW = 0.1125, WAVE = 0.012, JOINT = 0.005;

export function pavers(): Pattern {
  const st = surfaceUv(), rows = Math.round(PAVER_TILE / ROW), cols = Math.round(PAVER_TILE / STONE);
  const u = wrap(st.x, PAVER_TILE), v = wrap(st.y, PAVER_TILE);
  // the wave runs ROW long along u, so the tile's edges meet
  const rv = mod(v.add(sin(u.mul((2 * Math.PI) / ROW)).mul(WAVE)).add(PAVER_TILE), PAVER_TILE), r = floor(rv.div(ROW));
  const ou = mod(u.add(odd(r).mul(STONE / 2)), PAVER_TILE), c = mod(floor(ou.div(STONE)), cols);
  // the rows' footprint adds the wave's slope (WAVE * 2 pi / ROW) times u's
  const fv = footprint(st.y).add(footprint(st.x).mul((WAVE * 2 * Math.PI) / ROW));
  const joint = max(lineMask(rv, ROW, JOINT, fv), lineMask(ou, STONE, JOINT, footprint(st.x)));
  const g = hash2(mod(r, rows), c).sub(0.5).mul(0.08).add(1).mul(0.88);
  return { color: grey(mix(g, 1, joint)) };
}

// the mesh fence: vertical wires every 5 cm, horizontal ones every 20 cm, 4 mm thick; a faint
// veil between them so the fence still reads from far off
const MESH_TILE = 0.2, MESH_X = 0.05, WIRE = 0.004, MESH_VEIL = 26 / 255;

export function wireMesh(): Pattern {
  const st = surfaceUv();
  const wire = max(lineMask(st.x, MESH_X, WIRE, footprint(st.x)), lineMask(st.y, MESH_TILE, WIRE, footprint(st.y)));
  return { color: grey(1), alpha: mix(MESH_VEIL, 1, wire), transparent: true };
}

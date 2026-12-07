// The terrace's grooved boards and the hot tub's dark staves (v1 kit.js deckBoards(), tubStaves()):
// a dark gap between boards, a bevel at each board's edge, a subtle rib or grain that fades to its
// mean far off, and a shade per board from a hash of its row or column.
import { clamp, cos, floor, mix, sin, vec3 } from 'three/tsl';
import type { Pattern } from './types.js';
import { footprint, grey, hash2, lineMask, surfaceUv, toMean, wrap } from './util.js';

// the deck's boards: DECK_BOARD wide along world x, separated by deep shadow gaps DECK_GAP with
// subtle longitudinal anti-slip ribs (DECK_RIBS across each board) and per-board shade variation
const DECK_TILE = 1.4, DECK_BOARD = 0.14, DECK_GAP = 0.009, DECK_VAR = 0.045, DECK_RIBS = 8;
const DECK_GAP_COLOR = [36 / 255, 32 / 255, 30 / 255] as const, DECK_BEVEL = 0.005, DECK_RIB_DEPTH = 0.055;

export function deckBoards(): Pattern {
  const st = surfaceUv(), rows = Math.round(DECK_TILE / DECK_BOARD), w = DECK_TILE / rows, fv = footprint(st.y);
  const v = wrap(st.y, DECK_TILE), r = floor(v.div(w)), lv = v.sub(r.mul(w));
  const edge = lv.min(lv.negate().add(w));
  const inner = lv.sub(DECK_GAP / 2).div(w - DECK_GAP);
  const bevel = clamp(edge.sub(DECK_GAP / 2).div(DECK_BEVEL), 0, 1).mul(0.18).add(0.82);
  const rib = cos(inner.mul(2 * Math.PI * DECK_RIBS)).mul(-0.5).add(0.5).mul(-DECK_RIB_DEPTH).add(1);
  const ribMean = 1 - DECK_RIB_DEPTH * 0.5;
  const shade = hash2(r, 17).sub(0.5).mul(2 * DECK_VAR).add(1).mul(0.94).mul(bevel).mul(toMean(rib, ribMean, fv, (w - DECK_GAP) / DECK_RIBS));
  return { color: mix(grey(shade), vec3(...DECK_GAP_COLOR), lineMask(v, w, DECK_GAP, fv)) };
}

// the hot tub's vertical dark-stained wood staves: 10 boards per 0.9 m tile with dark grooves
const STAVE_TILE = 0.9, STAVE_W = 0.09, STAVE_GAP = 0.005, STAVE_VAR = 0.07, STAVE_BEVEL = 0.004;
const STAVE_GAP_COLOR = [30 / 255, 27 / 255, 25 / 255] as const, STAVE_GRAIN = 0.03, STAVE_GRAIN_FREQ = 35;

export function tubStaves(): Pattern {
  const st = surfaceUv(), cols = Math.round(STAVE_TILE / STAVE_W), w = STAVE_TILE / cols, fu = footprint(st.x);
  const u = wrap(st.x, STAVE_TILE), v = wrap(st.y, STAVE_TILE), c = floor(u.div(w)), lu = u.sub(c.mul(w));
  const edge = lu.min(lu.negate().add(w));
  const bevel = clamp(edge.sub(STAVE_GAP / 2).div(STAVE_BEVEL), 0, 1).mul(0.2).add(0.8);
  const wave = sin(u.mul(STAVE_GRAIN_FREQ).add(hash2(c, 5).mul(6)).mul(2 * Math.PI));
  const grain = wave.mul(cos(v.div(STAVE_TILE).mul(2 * Math.PI))).mul(STAVE_GRAIN).add(1);
  const shade = hash2(c, 29).sub(0.5).mul(2 * STAVE_VAR).add(1).mul(0.92).mul(bevel).mul(toMean(grain, 1, fu, 1 / STAVE_GRAIN_FREQ));
  return { color: mix(grey(shade), vec3(...STAVE_GAP_COLOR), lineMask(u, w, STAVE_GAP, fu)) };
}

// The cladding's boards (v1 kit.js boards()): grooves between boards of about 12 cm on a 2 m tile
// of the walls' metre UVs, at 0, 45 or 90 degrees, a groove drawn as shade 0.72 and the board as 1.
import { select } from 'three/tsl';
import type { Finish } from '../../compiler/index.js';
import type { Pattern } from './types.js';
import { footprint, grey, lineMask, mirrored, surfaceUv } from './util.js';

const BOARD_TILE = 2, BOARDS = 12, BOARDS_SQUARE = 17, GROOVE = 0.045;
const GROOVE_SHADE = 0.72;

type Boards = Extract<Finish['cladding'], { pattern: 'boards' }>;

export function boardsPattern(c: Boards): Pattern {
  const st = surfaceUv(), groove = c.groove ?? GROOVE, square = c.board ? Math.round(BOARD_TILE / c.board) : BOARDS_SQUARE;
  // the back face reuses the front's UVs the other way round, so u is negated there and the
  // diagonals rise to the right on both faces (v1 flipped the texture's repeat)
  const u = c.angle_deg === 0 ? st.x : select(mirrored(), st.x.negate(), st.x);
  // t counts boards across the tile: along the diagonal at 45, down the rows at 0, along the columns at 90
  const t = c.angle_deg === 45 ? u.sub(st.y).mul(BOARDS / BOARD_TILE) : (c.angle_deg === 0 ? st.y : u).mul(square / BOARD_TILE);
  // the groove is the first `groove` of each board
  const cover = lineMask(t.sub(groove * 0.5), 1, groove, footprint(t));
  return { color: grey(cover.mul(GROOVE_SHADE - 1).add(1)) };
}

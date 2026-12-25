// The future layer's pure helpers (house3d/scene/layers/future.js): a PV panel grid and an item's frame.
import type { Vec2 } from './types.js';
import { D2R } from './util.js';

/** An octagon tub's heights above the ground where its own `heights` say nothing. */
export const TUB_HEIGHTS = { rim: 0.89, deck: 0.295, screen: 2.295, chimney: 3.3 };

/** A PV panel's long and short side, and the gap between panels, as scripts/house3d_model.py's PANEL and PANEL_GAP. */
export const PANEL: Vec2 = [1.72, 1.13];
export const PANEL_GAP = 0.02;

export interface PanelCell {
  u: number;
  v: number;
  long: number;
  short: number;
}

/**
 * The panels' centres in a w x d rectangle's own frame (u along w, v along d, from its centre), in the
 * orientation that holds more (landscape, the long side along w, on a tie), rows filled from -v and
 * each row centred; long is the size along u.
 */
export function panelGrid(w: number, d: number, panels: number): PanelCell[] {
  const n = (size: number, side: number) => Math.floor((size + PANEL_GAP) / (side + PANEL_GAP) + 1e-9);
  const land = n(w, PANEL[0]) * n(d, PANEL[1]), port = n(w, PANEL[1]) * n(d, PANEL[0]);
  const [pu, pv]: Vec2 = land >= port ? PANEL : [PANEL[1], PANEL[0]];
  const cols = n(w, pu), rows = Math.min(n(d, pv), Math.ceil(panels / Math.max(1, cols)));
  const out: PanelCell[] = [];
  for (let r = 0; r < rows; r++) {
    const inRow = Math.min(cols, panels - r * cols);
    for (let c = 0; c < inRow; c++) {
      out.push({ u: (c - (inRow - 1) / 2) * (pu + PANEL_GAP), v: (r - (rows - 1) / 2) * (pv + PANEL_GAP), long: pu, short: pv });
    }
  }
  return out;
}

/** Where a point [dx, dz] of an item's frame lands on the plan: the engine turns the item by -rot. */
export function turned(it: { pos: Vec2; rot?: number }, dx: number, dz: number): Vec2 {
  const a = (it.rot || 0) * D2R, c = Math.cos(a), s = Math.sin(a);
  return [it.pos[0] + dx * c - dz * s, it.pos[1] + dx * s + dz * c];
}

// The fitted kitchen's pieces of the interior layer (v1 house3d/scene/layers/interior.js): a run of
// fronts, a framed leaf, a handle and a flat frame, each as calls of the item's `part`.
import type { Furniture } from '../../core/index.js';

export type R4 = readonly [number, number, number, number];
/** A box in an item's own frame: surface name, along s0..s1, across d0..d1, heights y0..y1. */
export type PartFn = (name: string, s0: number, s1: number, d0: number, d1: number, y0: number, y1: number) => void;

const FRONT_T = 0.02, RECESS = 0.008;
const FRONT_GAP = 0.003, STILE = 0.06, DRAWER_STILE = 0.04, DRAWERS = 3, DRAWER_H = 0.25, HANDLE_L = 0.14, HANDLE_H = 0.012, HANDLE_T = 0.014;
const OVEN_H = 0.6, OVEN_STRIP = 0.09;
/** From the carcass to the outermost face of a front's handle. */
export const FRONT_D = FRONT_T + HANDLE_T;

/** Calls draw(type, s0, s1) for each front, from the run's low end, scaled to fill its length. */
export function frontsOf({ item, L }: { item: Furniture; L: number }, draw: (type: string, s0: number, s1: number) => void): void {
  const fronts = item.fronts ?? [];
  const total = fronts.reduce((a, [, w]) => a + w, 0);
  let at = 0;
  for (const [type, w] of fronts) {
    const len = (w * L) / total;
    draw(type, at + FRONT_GAP / 2, at + len - FRONT_GAP / 2);
    at += len;
  }
}

/** A framed leaf between s0 and s1, y0 and y1, its face at depth d: a raised frame round a recessed panel. */
function leaf(part: PartFn, s0: number, s1: number, y0: number, y1: number, d: number, stile: number, inner?: (s0: number, s1: number, y0: number, y1: number) => void): void {
  const st = Math.min(stile, (s1 - s0) / 3, (y1 - y0) / 3);
  part('kitchen', s0, s0 + st, d - FRONT_T, d, y0, y1);
  part('kitchen', s1 - st, s1, d - FRONT_T, d, y0, y1);
  part('kitchen', s0 + st, s1 - st, d - FRONT_T, d, y0, y0 + st);
  part('kitchen', s0 + st, s1 - st, d - FRONT_T, d, y1 - st, y1);
  if (inner) inner(s0 + st, s1 - st, y0 + st, y1 - st);
  else part('kitchen', s0 + st, s1 - st, d - FRONT_T, d - RECESS, y0 + st, y1 - st);
}

/** A flat frame w wide round the opening inside s0..s1, d0..d1, from y0 to y1. */
export function ring(part: PartFn, name: string, s0: number, s1: number, d0: number, d1: number, w: number, y0: number, y1: number): void {
  part(name, s0, s1, d0, d0 + w, y0, y1);
  part(name, s0, s1, d1 - w, d1, y0, y1);
  part(name, s0, s0 + w, d0 + w, d1 - w, y0, y1);
  part(name, s1 - w, s1, d0 + w, d1 - w, y0, y1);
}

/** A handle across the leaf's middle, level with y, standing proud of face d. */
function handleAt(part: PartFn, s0: number, s1: number, y: number, d: number, name = 'handle', len = HANDLE_L): void {
  const l = Math.min(len, (s1 - s0) * 0.8), c = (s0 + s1) / 2;
  part(name, c - l / 2, c + l / 2, d, d + HANDLE_T, y - HANDLE_H / 2, y + HANDLE_H / 2);
}

/** One front of a run, its handles reaching depth d; `where` says on which edge of a door the handle sits. */
export function front(part: PartFn, type: string, s0: number, s1: number, d: number, y0: number, y1: number, where: 'top' | 'bottom'): void {
  const h = y1 - y0, a = y0 + FRONT_GAP / 2, b = y1 - FRONT_GAP / 2, proud = d - HANDLE_T;
  if (type === 'blank') return part('kitchen', s0, s1, proud - FRONT_T, proud, a, b);
  if (type === 'drawers') {
    // a stack of up to DRAWERS, each about DRAWER_H high
    const n = Math.max(1, Math.min(DRAWERS, Math.round(h / DRAWER_H)));
    for (let k = 0; k < n; k++) {
      const lo = a + (k * (b - a)) / n + FRONT_GAP / 2, hi = a + ((k + 1) * (b - a)) / n - FRONT_GAP / 2;
      leaf(part, s0, s1, lo, hi, proud, DRAWER_STILE);
      handleAt(part, s0, s1, hi - Math.min(0.05, (hi - lo) / 3), proud);
    }
    return;
  }
  if (type === 'oven') {
    const top = Math.max(a, b - Math.min(OVEN_H, h)), strip = Math.min(OVEN_STRIP, (b - top) / 4);
    if (top - a > 0.04) {
      leaf(part, s0, s1, a, top - FRONT_GAP, proud, DRAWER_STILE);
      handleAt(part, s0, s1, top - FRONT_GAP - 0.04, proud);
    }
    part('blackGlass', s0, s1, proud - FRONT_T, proud, top, b - strip);
    part('steel', s0, s1, proud - FRONT_T, proud, b - strip, b);
    handleAt(part, s0, s1, b - strip - 0.05, proud, 'steel', s1 - s0);
    return;
  }
  const y = where === 'top' ? b - 0.06 : a + 0.06;
  if (type === 'glass') {
    leaf(part, s0, s1, a, b, proud, STILE, (p0, p1, q0, q1) => {
      part('linen', p0, p1, proud - FRONT_T, proud - FRONT_T + 0.004, q0, q1);
      part('glass', p0, p1, proud - 0.012, proud - 0.006, q0, q1);
    });
  } else leaf(part, s0, s1, a, b, proud, STILE);
  handleAt(part, s0, s1, y, proud);
}

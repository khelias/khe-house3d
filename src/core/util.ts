import type { Rect2D, Vec2 } from './types.js';

export const D2R = Math.PI / 180;

export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** A list of n finite numbers (a plan point by default). */
export const isPoint = (v: unknown, n = 2): v is number[] => Array.isArray(v) && v.length === n && v.every(isNum);
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const clamp01 = (v: number): number => clamp(v, 0, 1);

/** The element at a valid index: noUncheckedIndexedAccess would type it `T | undefined`. */
export function nth<T>(list: readonly T[], i: number): T {
  return list[i] as T;
}

/** Whether plan point [x, z] is in one of the rects, inside the edges only when strict. */
export function inRects(rects: readonly Rect2D[], [x, z]: Vec2, strict = false): boolean {
  return rects.some((q) =>
    strict ? x > q[0] && x < q[2] && z > q[1] && z < q[3] : x >= q[0] && x <= q[2] && z >= q[1] && z <= q[3],
  );
}

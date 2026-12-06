// The decks and paving as outlines with their tops, for what stands on them (v1's site layer
// api.slabs()): a prop stands on the highest slab it is inside, else on the ground.
import type { Rect2D, Site, Vec2 } from '../../core/index.js';

export const DECK_TOP = 0.12, PAVING_TOP = 0.02;

export const isOutline = (v: Rect2D | readonly Vec2[]): v is readonly Vec2[] => Array.isArray(v[0]);
export const outlineOf = ([x0, z0, x1, z1]: Rect2D): Vec2[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
/** A deck or paving item as an outline, whichever form the model gave it. */
export const asOutline = (v: Rect2D | readonly Vec2[]): readonly Vec2[] => (isOutline(v) ? v : outlineOf(v));

export interface Slab { outline: readonly Vec2[]; top: number }

export const slabsOf = (site: Site): Slab[] => [
  ...(site.paving ?? []).map((v) => ({ outline: asOutline(v), top: PAVING_TOP })),
  ...(site.decks ?? []).map((v) => ({ outline: asOutline(v), top: DECK_TOP })),
];

/** Even-odd point in an outline. */
export function inside([x, z]: Vec2, ring: readonly Vec2[]): boolean {
  let at = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i] as Vec2, [xj, zj] = ring[j] as Vec2;
    if (zi > z !== zj > z && x < xi + ((z - zi) * (xj - xi)) / (zj - zi)) at = !at;
  }
  return at;
}

export const floorAt = (slabs: readonly Slab[], at: Vec2): number => Math.max(0, ...slabs.filter((s) => inside(at, s.outline)).map((s) => s.top));

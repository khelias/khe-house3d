// Openings and wall corners, as v1 house3d/scene/layers/building.js lays them out: an opening's bars
// and sidelights, a lit style's corner boards, the spans of openings along a wall.
import type { Opening, Sidelight, Vec2, Wall } from './types.js';

/** A wide glass door gets a centre mullion from this width, as the engine's MULLION_MIN. */
const MULLION_MIN = 1.2;

/** An opening's bars: v distances along the wall from its a end, h heights over the opening's foot. */
export function barsOf(o: Opening): { v: number[]; h: number[] } {
  if (o.kind === 'door') return { v: [], h: [] };
  if (!o.panes) return { v: o.kind === 'glassdoor' && o.w >= MULLION_MIN ? [o.c] : [], h: [] };
  return { v: (o.panes.v ?? []).map((s) => o.c - o.w / 2 + o.w * s), h: (o.panes.h ?? []).map((s) => o.h * s) };
}

/** A sidelight's two sides along the wall: the opening's end it stands at, and the leaf's side. */
export const sidelightSpan = (o: Pick<Opening, 'c' | 'w'>, s: Sidelight): [number, number] =>
  s.end === 'a' ? [o.c - o.w / 2, o.c - o.w / 2 + s.w] : [o.c + o.w / 2 - s.w, o.c + o.w / 2];

/** One wall's entry for cornerBoards: its index, a end, unit direction, outward normal, length and thickness. */
export interface WallFace {
  i: number;
  a: Vec2;
  u: Vec2;
  n: Vec2;
  L: number;
  t: number;
}

export interface CornerBoard {
  wall: number;
  p: Vec2;
  dir: Vec2;
  from: number;
  to: number;
  filler?: true;
}

/**
 * A lit style's corner boards on an outline of boarded walls. Each board lies on the outer face of
 * wall `wall`, from the outer faces' crossing p along the plan direction dir, between from and to.
 * A convex corner gives each wall a board that runs D past p, over the other's board edge; a concave
 * one a board on each wall from p. A filler covers what is open between a wall's own face and a
 * convex p: the other wall's end cap, or a notch where both stop at the centreline crossing.
 */
export function cornerBoards(faces: readonly WallFace[], W: number, D: number): CornerBoard[] {
  const dot = (p: Vec2, q: Vec2) => p[0] * q[0] + p[1] * q[1];
  const outer = (f: WallFace): Vec2 => [f.a[0] + (f.n[0] * f.t) / 2, f.a[1] + (f.n[1] * f.t) / 2];
  const out: CornerBoard[] = [], seen = new Set<string>();
  const add = (c: CornerBoard) => {
    const key = [c.wall, ...c.p, ...c.dir].map((v) => Math.round(v * 1000)).join(' ') + (c.filler ? ' f' : '');
    if (!seen.has(key)) { seen.add(key); out.push(c); }
  };
  faces.forEach((A) => {
    const oA = outer(A);
    const ends: [number, Vec2][] = [[0, A.u], [A.L, [-A.u[0], -A.u[1]]]];
    ends.forEach(([s, d]) => {
      const e: Vec2 = [oA[0] + A.u[0] * s, oA[1] + A.u[1] * s];
      faces.forEach((B) => {
        if (B === A || Math.abs(dot(A.u, B.u)) >= 0.1) return;
        const oB = outer(B);
        // a wall that stops at the other's inner face ends up to tB short of the crossing
        const k = dot([oB[0] - e[0], oB[1] - e[1]], B.n) / dot(A.u, B.n);
        if (Math.abs(k) > Math.max(A.t, B.t) + 0.05) return;
        const p: Vec2 = [e[0] + A.u[0] * k, e[1] + A.u[1] * k];
        const q = dot([p[0] - oB[0], p[1] - oB[1]], B.u);
        if (q < -A.t - 0.05 || q > B.L + A.t + 0.05) return;
        if (dot(d, B.n) < 0) {
          if (q > A.t + 0.05 && q < B.L - A.t - 0.05) return;
          add({ wall: A.i, p, dir: d, from: -D, to: W });
          const g = dot([e[0] - p[0], e[1] - p[1]], d);
          if (g > 0.005) add({ wall: A.i, p, dir: d, from: 0, to: g, filler: true });
        } else {
          add({ wall: A.i, p, dir: d, from: 0, to: W });
          add({ wall: B.i, p, dir: A.n, from: 0, to: W });
        }
      });
    });
  });
  return out;
}

/** The stretches of [lo, hi] longer than min that no gap [a, b] covers; gaps sorted by a (kit.spans). */
export function spans(lo: number, hi: number, gaps: readonly (readonly [number, number])[], min: number): [number, number][] {
  const out: [number, number][] = [];
  let from = lo;
  [...gaps, [hi, hi] as const].forEach(([a0, b]) => {
    const a = Math.min(a0, hi);
    if (a - from > min) out.push([from, a]);
    from = Math.max(from, b);
  });
  return out;
}

/** An exterior wall: thick or running up to a roof, and not a panel (the carport's walls and posts). */
export const isExteriorWall = (w: Pick<Wall, 'finish' | 't' | 'top'>): boolean => w.finish !== 'panel' && (w.t >= 0.3 || typeof w.top === 'string');

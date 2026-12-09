// Grass tufts along the edges of what stands on the lawn (paving, decks, the porch, steps, the garage, planters, the
// play area, units, walls, hedges, a ring round each trunk): a Foto detail that v1 sows over the whole lot at up to
// 900,000 triangles and v2 keeps to MAX_TUFTS where the eye reads them. Keep-outs are v1's (TUFT_CLEAR), plus the
// pit of the storeys below the ground and the lot's outline. A tuft is two crossed quads (4 triangles), every
// normal straight up, with its own grey shade in `color`.
import { BufferAttribute, BufferGeometry } from 'three';
import type { HouseModel, Rect2D, Vec2 } from '../../core/index.js';
import { lerp, seeded, type Range } from '../shapes.js';
import { asOutline, inside } from './outdoor-slabs.js';

/** The most tufts a scene gets: 4 triangles each, 8,000 of the 15,000 the grass is allowed (ADR-002 point 8). */
export const MAX_TUFTS = 2000;
// a tuft's width and height in metres, its size and height factors, its shade, its foot's height; v1's TUFT
const W = 0.09, H = 0.065, SCALE: Range = [0.6, 1.4], TALL: Range = [0.8, 1.3], SHADE: Range = [0.8, 1.15], FOOT = -0.015;
/** How far from an edge a tuft may stand: past the keep-out by 1 cm and up to BAND further. */
const BAND = 0.22;
// what a tuft keeps clear of, by metres from the thing (v1 TUFT_CLEAR); a hedge's and a trunk's edges are tuft places too
const CLEAR = { room: 0.45, wall: 0.08, hedge: 0.5, trunk: 0.12, built: 0.05 };
/** A trunk's ring counts as this many metres of edge in the weights. */
const RING = 1.5;

export interface Shape {
  pts: readonly Vec2[];
  closed: boolean;
  /** The distance kept clear of it. */
  r: number;
  /** Whether tufts are sown along its edges. */
  edge: boolean;
  box: Rect2D;
}

/** v1's keep-outs, with the pit of the storeys below ground, and which of them are places for tufts. */
export function shapesOf(model: HouseModel, pit: readonly (readonly Vec2[])[]): Shape[] {
  const site = model.site ?? { lot: [] }, out: Shape[] = [];
  const add = (pts: readonly Vec2[], closed: boolean, r: number, edge: boolean): void => {
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
    out.push({ pts, closed, r, edge, box: [Math.min(...xs) - r, Math.min(...zs) - r, Math.max(...xs) + r, Math.max(...zs) + r] });
  };
  const area = (v: Rect2D | readonly Vec2[] | undefined): void => { if (v) add(asOutline(v), true, CLEAR.built, true); };
  for (const room of model.rooms ?? []) for (const r of room.rects) add(asOutline(r), true, CLEAR.room, false);
  for (const w of model.walls ?? []) add([w.a, w.b], false, (w.t || 0.3) / 2 + CLEAR.wall, true);
  const garage = site.garage_roof, fixtures = [...(site.steps ?? []), ...(site.planters ?? []), ...(site.outdoor_units ?? [])];
  [
    ...(site.decks ?? []), ...(site.paving ?? []), site.porch, site.sandpit?.rect, site.swing?.rect, site.trampoline?.rect,
    ...(garage?.rects ?? (garage?.rect ? [garage.rect] : [])), ...fixtures.map((o) => o.rect),
  ].forEach(area);
  (site.hedges ?? []).forEach(([a, b]) => add([a, b], false, CLEAR.hedge, true));
  (site.trees ?? []).forEach((t) => add([t.pos, t.pos], false, CLEAR.trunk, true));
  pit.forEach((p) => add(p, true, CLEAR.built, false));
  return out;
}

const near = (a: Vec2, b: Vec2, [x, z]: Vec2, r: number): boolean => {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0;
  return (x - a[0] - t * dx) ** 2 + (z - a[1] - t * dz) ** 2 <= r * r;
};

/** How many of a shape's segments there are: a closed one's last point joins its first. */
const segments = (s: Shape): number => (s.closed ? s.pts.length : s.pts.length - 1);

/** Whether the point is inside a keep-out or within its distance. */
export function blocked(shapes: readonly Shape[], at: Vec2): boolean {
  return shapes.some((s) => {
    if (at[0] < s.box[0] || at[0] > s.box[2] || at[1] < s.box[1] || at[1] > s.box[3]) return false;
    if (s.closed && inside(at, s.pts)) return true;
    for (let i = 0; i < segments(s); i++) if (near(s.pts[i]!, s.pts[(i + 1) % s.pts.length]!, at, s.r)) return true;
    return false;
  });
}

/**
 * The tufts' places [x, z], at most MAX_TUFTS: along each edge of what stands on the lawn, their number by the edge's
 * share of all the edge length, at the keep-out's distance plus 1 cm plus up to BAND, on a random side; a place that
 * falls outside the lot or inside a keep-out is dropped (the other side is tried first).
 */
export function tuftPlaces(model: HouseModel, pit: readonly (readonly Vec2[])[]): Vec2[] {
  const shapes = shapesOf(model, pit), rand = seeded('tufts'), lot = model.site?.lot, ring = lot && lot.length >= 3 ? lot : null;
  const edges: { a: Vec2; b: Vec2; r: number; len: number; ring: boolean }[] = [];
  for (const s of shapes.filter((v) => v.edge)) {
    if (!s.closed && s.pts[0]![0] === s.pts[1]![0] && s.pts[0]![1] === s.pts[1]![1]) edges.push({ a: s.pts[0]!, b: s.pts[0]!, r: s.r, len: RING, ring: true });
    else for (let i = 0; i < segments(s); i++) {
      const a = s.pts[i]!, b = s.pts[(i + 1) % s.pts.length]!, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len > 0) edges.push({ a, b, r: s.r, len, ring: false });
    }
  }
  const total = edges.reduce((n, e) => n + e.len, 0), out: Vec2[] = [];
  if (!total) return out;
  const keep = (p: Vec2): boolean => (!ring || inside(p, ring)) && !blocked(shapes, p);
  // the tufts are shared out by edge length; a rounding remainder is left unsown, a dropped place is not made up
  for (const e of edges) {
    const count = Math.round((e.len / total) * MAX_TUFTS);
    for (let k = 0; k < count && out.length < MAX_TUFTS; k++) {
      const off = e.r + 0.01 + rand() * BAND, along = rand(), flip = rand() < 0.5 ? -1 : 1;
      let p: Vec2 | undefined;
      if (e.ring) {
        const a = rand() * 2 * Math.PI, at: Vec2 = [e.a[0] + Math.cos(a) * off, e.a[1] + Math.sin(a) * off];
        if (keep(at)) p = at;
      } else {
        const dx = e.b[0] - e.a[0], dz = e.b[1] - e.a[1], nx = -dz / e.len, nz = dx / e.len;
        const side = (s: number): Vec2 => [e.a[0] + dx * along + nx * s * off, e.a[1] + dz * along + nz * s * off];
        p = [side(flip), side(-flip)].find(keep);
      }
      if (p) out.push(p);
    }
  }
  return out;
}

/** The tufts as one geometry: position, normal (up), uv and a grey shade in `color`, non-indexed. */
export function tuftGeometry(places: readonly Vec2[]): BufferGeometry {
  const rand = seeded('tufts shapes');
  const n = places.length, pos = new Float32Array(n * 36), nor = new Float32Array(n * 36), uv = new Float32Array(n * 24), col = new Float32Array(n * 36);
  const corner = [[-1, 0], [1, 0], [1, 1], [-1, 1]] as const, tri = [0, 1, 2, 0, 2, 3] as const;
  places.forEach(([x, z], i) => {
    const s = lerp(SCALE, rand()), tall = lerp(TALL, rand()), turn = rand() * Math.PI, grey = lerp(SHADE, rand());
    [0, 1].forEach((q) => {
      const angle = turn + (q * Math.PI) / 2, c = Math.cos(angle), sn = Math.sin(angle);
      tri.forEach((ci, j) => {
        const [u, v] = corner[ci], o = (i * 12 + q * 6 + j) * 3, w = (u * W * s) / 2;
        pos[o] = x + w * c;
        pos[o + 1] = FOOT + v * H * s * tall;
        pos[o + 2] = z - w * sn;
        nor[o + 1] = 1;
        col.fill(grey, o, o + 3);
        uv[(i * 12 + q * 6 + j) * 2] = (u + 1) / 2;
        // a KTX2 card has its image's top row at v = 0: the blades' tips (top of the card) are at v = 0, their base at v = 1
        uv[(i * 12 + q * 6 + j) * 2 + 1] = 1 - v;
      });
    });
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setAttribute('color', new BufferAttribute(col, 3));
  return g;
}

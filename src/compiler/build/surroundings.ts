// The surroundings layer (v1 house3d/scene/layers/surroundings.js): the neighbours' buildings and the
// street. A neighbour is a block, or where it is house-sized and fills its smallest enclosing
// rectangle, a block under a gable roof (the data has no roofs, so this is a stand-in); each
// building's walls and roof are a seeded shade darker. They take the lot's shadows and cast none.
import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2 } from 'three';
import type { Vec2 } from '../../core/index.js';
import { flatShape, prism, seeded, shade } from '../shapes.js';
import type { Part } from '../types.js';
import { sink, type BuildContext } from './context.js';

const ROOF_MAX_H = 9, ROOF_AREA = [4, 300] as const, ROOF_FILL = 0.95, ROOF_PITCH = Math.tan(Math.PI / 6), ROOF_RISE = 0.4, EAVE = 0.3, SHADE_SPREAD = 0.1;

type P3 = [number, number, number];
interface Rect { area: number; centre: Vec2; axis: Vec2; half: Vec2 }

const area = (ring: readonly Vec2[]): number => Math.abs(ShapeUtils.area(ring.map(([x, z]) => new Vector2(x, z))));

/** The smallest rectangle round a ring among those along one of its edges: its centre, unit axis along its longer side, half sizes [along, across] and area. */
function boundingRect(ring: readonly Vec2[]): Rect | null {
  let best: Rect | null = null;
  ring.forEach(([xa, za], k) => {
    const [xb, zb] = ring[(k + 1) % ring.length]!, len = Math.hypot(xb - xa, zb - za);
    if (len < 1e-6) return;
    const u: Vec2 = [(xb - xa) / len, (zb - za) / len], v: Vec2 = [-u[1], u[0]];
    const su = ring.map(([x, z]) => x * u[0] + z * u[1]), sv = ring.map(([x, z]) => x * v[0] + z * v[1]);
    const [u0, u1, v0, v1] = [Math.min(...su), Math.max(...su), Math.min(...sv), Math.max(...sv)] as [number, number, number, number], a = (u1 - u0) * (v1 - v0);
    if (best && best.area <= a) return;
    const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, long = u1 - u0 >= v1 - v0;
    best = {
      area: a,
      centre: [cu * u[0] + cv * v[0], cu * u[1] + cv * v[1]],
      axis: long ? u : v,
      half: long ? [(u1 - u0) / 2, (v1 - v0) / 2] : [(v1 - v0) / 2, (u1 - u0) / 2],
    };
  });
  return best;
}

const tri = (pts: P3[]): BufferGeometry => new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pts.flat(), 3));

/** A gable over rect from the eaves at y0 to the ridge at y1: the two triangular end walls and the two roof faces, which run EAVE past the walls on every side. */
function gableRoof({ centre: [cx, cz], axis: [ux, uz], half: [a, b] }: Rect, y0: number, y1: number): { ends: BufferGeometry; roof: BufferGeometry } {
  const at = (s: number, t: number, y: number): P3 => [cx + s * ux - t * uz, y, cz + s * uz + t * ux];
  const drop = (EAVE * (y1 - y0)) / b;
  // each end wall wound to face out along the axis: (-b, b, top) faces -axis
  const ends = tri([-1, 1].flatMap((e) => (e < 0 ? [at(-a, -b, y0), at(-a, b, y0), at(-a, 0, y1)] : [at(a, b, y0), at(a, -b, y0), at(a, 0, y1)])));
  const roof = tri([-1, 1].flatMap((k) => {
    const lo0 = at(-a - EAVE, k * (b + EAVE), y0 - drop), lo1 = at(a + EAVE, k * (b + EAVE), y0 - drop);
    const hi0 = at(-a - EAVE, 0, y1), hi1 = at(a + EAVE, 0, y1);
    // each face wound to face up and out: the k = -1 side runs the other way round
    return k > 0 ? [lo0, lo1, hi1, lo0, hi1, hi0] : [lo0, hi1, lo1, lo0, hi0, hi1];
  }));
  [ends, roof].forEach((g) => g.computeVertexNormals());
  return { ends, roof };
}

export function buildSurroundings(ctx: BuildContext): Part[] {
  const sur = ctx.model.surroundings;
  const { parts, add } = sink('surroundings');
  if (!sur) return parts;
  const own = { group: 'surroundings', receive: true } as const;
  (sur.buildings ?? []).forEach((b, i) => {
    const rand = seeded(`neighbour ${i}`), tone = 1 - SHADE_SPREAD * rand(), roofTone = 1 - SHADE_SPREAD * rand();
    const rect = b.height <= ROOF_MAX_H ? boundingRect(b.outline) : null;
    const gable = rect && rect.area >= ROOF_AREA[0] && rect.area <= ROOF_AREA[1] && area(b.outline) >= ROOF_FILL * rect.area ? rect : null;
    const rise = gable ? Math.min(gable.half[1] * ROOF_PITCH, b.height * ROOF_RISE) : 0;
    // a gabled neighbour is the cut block and its roof where a theme draws decor, and v1's wireframe block at full height where it does not
    if (gable) add({ ...own, role: 'neighbour', geometry: shade(prism(b.outline, 0, b.height), () => tone), edges: 'solid', plain: true, tag: 'neighbour' });
    add({ ...own, role: 'neighbour', geometry: shade(prism(b.outline, 0, b.height - rise), () => tone), edges: 'solid', ...(gable && { decor: true }), tag: 'neighbour' });
    if (gable) {
      const { ends, roof } = gableRoof(gable, b.height - rise, b.height);
      add({ ...own, role: 'neighbour', geometry: shade(ends, () => tone), decor: true, tag: 'gable' });
      add({ ...own, role: 'neighbourRoof', geometry: shade(roof, () => roofTone), decor: true, tag: 'roof' });
    }
  });
  (sur.roads ?? []).forEach((r) => add({ ...own, role: 'road', geometry: flatShape(r.outline, r.holes ?? []).translate(0, -0.01, 0), edges: 'solid', tag: 'road' }));
  return parts;
}

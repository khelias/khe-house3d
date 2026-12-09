// The snow (v1 scene/layers/winter.js, its second half): a slab on every roof and on the garage roof, a light dusting over
// the paving and the decks, a cap on every hedge and on each tall planter plant. All of it is winter's, decor, drawn by a lit
// theme; nothing casts a shadow. The lawn's and the land's whitening is the theme's (a uniform the season sets), and the crown
// caps are the trees' (build/trees.ts).
import { BoxGeometry, ExtrudeGeometry, LatheGeometry, Shape, Vector2, type BufferGeometry } from 'three';
import { Color, Float32BufferAttribute } from 'three';
import type { Rect2D, Vec2 } from '../../core/index.js';
import { box, flatShape, merge } from '../shapes.js';
import type { Part } from '../types.js';
import { flipWinding } from './building-geo.js';
import type { BuildContext } from './context.js';
import { LAWN_Y, OUTSIDE_Y, lawnGeometry, outsideGeometry } from './ground.js';
import { slabsOf } from './outdoor-slabs.js';

/** v1's snow and far-snow colours (kit.js REAL snow, farSnow): the land round the lot takes the second, as a ratio on the snow role's colour. */
const SNOW = '#f1f4f7', FAR_SNOW = '#8f9db0';
const COVER = 0.012; // the snow over the lawn and the land lies this far above them
export const ROOF_SNOW = 0.08, ROOF_INSET = 0.05, CAP = 0.12, CAP_OUT = 0.04, TIP = 0.8, DUST_LIFT = 0.004;
/** A clipped hedge's size, as site.ts draws it. */
export const HEDGE_H = 1.6, HEDGE_W = 0.8;
/** A thuja's outline over its planter, [radius, height] from the foot up (site.ts). */
export const THUJA: readonly Vec2[] = [[0, 0], [0.26, 0], [0.3, 0.25], [0.29, 0.7], [0.23, 1.1], [0.13, 1.4], [0.04, 1.58], [0, 1.62]];

export type Add = (p: Pick<Part, 'role' | 'geometry'> & Partial<Part>) => Part;

/** The outline [[x, z], ...] moved d inwards along every edge (winter.js insetOutline). */
function insetOutline(pts: readonly Vec2[], d: number): Vec2[] {
  const n = pts.length;
  let area = 0;
  pts.forEach(([x, z], i) => { const [x2, z2] = pts[(i + 1) % n]!; area += x * z2 - x2 * z; });
  const s = area > 0 ? 1 : -1;
  const inward = ([xa, za]: Vec2, [xb, zb]: Vec2): Vec2 => { const l = Math.hypot(xb - xa, zb - za) || 1; return [(-(zb - za) / l) * s, ((xb - xa) / l) * s]; };
  return pts.map((p, i) => {
    // a corner near 180 degrees would throw the point far out: past 4 d it is cut back
    const n1 = inward(pts[(i - 1 + n) % n]!, p), n2 = inward(p, pts[(i + 1) % n]!), k = d / Math.max(0.25, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
  });
}

/** A plant's radius at height h on its outline [[radius, height], ...] from the foot up. */
export function radiusAt(profile: readonly Vec2[], h: number): number {
  for (let i = 1; i < profile.length; i++) {
    const [r0, h0] = profile[i - 1]!, [r1, h1] = profile[i]!;
    if (h <= h1 && h1 > h0) return r0 + ((r1 - r0) * (Math.max(h, h0) - h0)) / (h1 - h0);
  }
  return 0;
}

/** A slab over each plan polygon of `rings`, its top at (x, z) -> y plus the slab's depth, merged. */
function slab(rings: readonly (readonly Vec2[])[], top: (x: number, z: number) => number): BufferGeometry {
  const geos = rings.map((pts) => {
    const geo = new ExtrudeGeometry(new Shape(pts.map(([x, z]) => new Vector2(x, z))), { depth: ROOF_SNOW, bevelEnabled: false });
    const p = geo.attributes.position!;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getY(i), d = p.getZ(i); p.setXYZ(i, x, top(x, z) + DUST_LIFT + d, z); }
    // the plan's (x, z) went to the extrusion's (x, y): a reflection, so every triangle is turned back
    return flipWinding(geo);
  });
  const geo = geos.length > 1 ? merge(geos) : geos[0]!;
  geo.computeVertexNormals();
  return geo;
}

export function buildSnow(ctx: BuildContext, add: Add): void {
  const { model, roof } = ctx, site = model.site ?? {};
  const top = ctx.storeys.list.length - 1;
  const put = (role: Part['role'], geometry: BufferGeometry, extra: Partial<Part>): void => {
    add({ role, geometry, season: 'winter', decor: true, receive: true, ...extra });
  };
  for (const [id, r] of Object.entries(model.roofs ?? {})) {
    const faces = roof.faces(id);
    if (faces) {
      // a wing roof: its faces, each inside its wing's edges
      const rings = faces.faces.map(({ poly, wing }) => {
        const [x0, z0, x1, z1] = (r as { rects: Rect2D[] }).rects[wing]!, d = ROOF_INSET;
        return ([[-1, 0, x0 + d], [1, 0, -(x1 - d)], [0, -1, z0 + d], [0, 1, -(z1 - d)]] as const).reduce<readonly Vec2[]>((q, h) => (q.length >= 3 ? roof.clip(q, h) : q), poly);
      }).filter((q) => q.length >= 3);
      if (rings.length) put('snow', slab(rings, roof.top(id)), { band: top, tag: 'roof-snow' });
      continue;
    }
    const outline = (r as { outline?: Vec2[] }).outline;
    if (Array.isArray(outline) && outline.length >= 3) put('snow', slab([insetOutline(outline, ROOF_INSET)], roof.top(id)), { band: top, tag: 'roof-snow' });
  }
  // the garage roof, inside its fascia: an edge shared with another of its rects stays, so the snow runs on across the joint
  const gr = site.garage_roof;
  const rects: Rect2D[] = gr ? gr.rects ?? (gr.rect ? [gr.rect] : []) : [];
  rects.forEach((r, i) => {
    const shared = (k: number): boolean => rects.some((o, j) => {
      if (j === i) return false;
      const along = k % 2 ? [0, 2] as const : [1, 3] as const;
      return (o[k % 2]! === r[k]! || o[(k % 2) + 2]! === r[k]!) && Math.min(r[along[1]], o[along[1]]) > Math.max(r[along[0]], o[along[0]]);
    });
    const rect = r.map((v, k) => (shared(k) ? v : v + (k < 2 ? ROOF_INSET : -ROOF_INSET))) as unknown as Rect2D;
    const y = gr!.y[1] + DUST_LIFT;
    put('snow', box(rect, [y, y + ROOF_SNOW]), { band: top, tag: 'garage-snow' });
  });
  // the lawn and the land round the lot whiten: a sheet of snow over each (v1 ground.js api.snow)
  put('snow', lawnGeometry(ctx, LAWN_Y + COVER), { tag: 'ground-snow' });
  const far = outsideGeometry(ctx, OUTSIDE_Y + COVER), tint = new Color(FAR_SNOW), white = new Color(SNOW), n = far.attributes.position!.count;
  far.setAttribute('color', new Float32BufferAttribute(Array.from({ length: n }, () => [tint.r / white.r, tint.g / white.g, tint.b / white.b]).flat(), 3));
  put('snow', far, { tag: 'land-snow' });
  // a light dusting over the paving, the decks and the porch
  slabsOf(site).forEach(({ outline, top: y }) => {
    put('dust', flatShape(outline).translate(0, y + DUST_LIFT, 0), { tag: 'dust' });
  });
  // a cap on every hedge
  (site.hedges ?? []).forEach(([[xa, za], [xb, zb]]) => {
    const geometry = new BoxGeometry(Math.hypot(xb - xa, zb - za) + CAP_OUT, CAP, HEDGE_W + CAP_OUT).rotateY(-Math.atan2(zb - za, xb - xa)).translate((xa + xb) / 2, HEDGE_H + CAP / 2 - 0.02, (za + zb) / 2);
    put('snow', geometry, { tag: 'cap' });
  });
  // a white tip on each thuja
  (site.planters ?? []).forEach((p) => {
    if (p.plant !== 'thuja') return;
    const [x0, z0, x1, z1] = p.rect, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, from = THUJA[THUJA.length - 1]![1] * TIP;
    const tip = [[radiusAt(THUJA, from), from] as Vec2, ...THUJA.filter(([, h]) => h > from)].map(([r, h]) => new Vector2(r && r + CAP_OUT / 2, h + 0.01));
    put('snow', new LatheGeometry(tip, 14).translate(cx, p.y[1], cz), { tag: 'cap' });
  });
}

// The roofs' drawn top must be the slab's top, and no wall cap may be coplanar with it. A shed roof's
// extruded slab once came out wound inside out, so the surface a camera above saw was the slab's
// underside, level with the walls' caps: they z-fought along every parapet.
import { describe, expect, test } from 'vitest';
import { isShed, modelFrame, type HouseModel, type Vec2 } from '../../core/index.js';
import { collectParts } from '../index.js';
import { FIXTURES, modelOf } from './parity-helpers.js';

const CLEARANCE = 0.002;

const inPoly = (poly: readonly Vec2[], [x, z]: Vec2): boolean => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i] as Vec2, [xj, zj] = poly[j] as Vec2;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};

/** Each roof's plan footprint polygons with the height of its slab's top surface. */
function slabs(model: HouseModel): { id: string; polys: Vec2[][]; top: (x: number, z: number) => number }[] {
  const { roof } = modelFrame(model);
  return Object.entries(model.roofs).map(([id, r]) => ({
    id,
    polys: isShed(r) ? [r.outline] : (roof.faces(id)?.faces ?? []).map((f) => f.poly),
    top: roof.top(id),
  }));
}

export interface Tri { v: [number, number, number][]; ny: number }

/** The up-facing and down-facing triangles of the building layer's parts picked by `keep`. */
function triangles(model: HouseModel, keep: (tag: string | undefined, role: string) => boolean): Tri[] {
  const out: Tri[] = [];
  for (const p of collectParts(model, 'building')) {
    if (!keep(p.tag, p.role)) continue;
    const pos = p.geometry.attributes.position!, index = p.geometry.index;
    const n = (index ? index.count : pos.count) / 3;
    for (let t = 0; t < n; t++) {
      const v = [0, 1, 2].map((j) => { const i = index ? index.getX(t * 3 + j) : t * 3 + j; return [pos.getX(i), pos.getY(i), pos.getZ(i)] as [number, number, number]; });
      const [a, b, c] = v as unknown as [number[], number[], number[]];
      const ny = (b[2]! - a[2]!) * (c[0]! - a[0]!) - (b[0]! - a[0]!) * (c[2]! - a[2]!);
      out.push({ v, ny });
    }
  }
  return out;
}

/** The height of the plane of triangle t at plan point (x, z), or null when the point is outside it. */
function heightIn({ v }: Tri, x: number, z: number): number | null {
  const [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] = v as [[number, number, number], [number, number, number], [number, number, number]];
  const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  if (Math.abs(d) < 1e-12) return null;
  const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, l3 = 1 - l1 - l2;
  return l1 >= -1e-9 && l2 >= -1e-9 && l3 >= -1e-9 ? l1 * ay + l2 * by + l3 * cy : null;
}

/** Plan points well inside a roof's footprint, a 0.5 m grid. */
function gridIn(polys: readonly Vec2[][]): Vec2[] {
  const out: Vec2[] = [];
  for (let x = -5; x < 60; x += 0.5) for (let z = -5; z < 60; z += 0.5) {
    const p: Vec2 = [x + 0.013, z + 0.017];
    if (polys.some((poly) => inPoly(poly, p))) out.push(p);
  }
  return out;
}

describe('the roofs draw their slab top, clear of the wall caps', () => {
  for (const fixture of FIXTURES) {
    const model = modelOf(fixture), covers = slabs(model);
    const roofTris = triangles(model, (tag, role) => tag === 'roof' && role === 'roof');
    const caps = triangles(model, (tag) => tag === 'wall');

    test(`${fixture}: the highest up-facing roof triangle is the slab top`, () => {
      const wrong: string[] = [];
      for (const s of covers) {
        // roofs overlap in plan (a wing over another); judge the points where this roof is the highest slab
        const others = covers.filter((o) => o !== s);
        for (const [x, z] of gridIn(s.polys)) {
          const top = s.top(x, z);
          if (others.some((o) => o.polys.some((poly) => inPoly(poly, [x, z])) && o.top(x, z) > top - 0.5)) continue;
          const ups = roofTris.filter((t) => t.ny > 0).map((t) => heightIn(t, x, z)).filter((h): h is number => h !== null && h > top - 0.5);
          const seen = ups.length ? Math.max(...ups) : null;
          if (seen === null || Math.abs(seen - top) > 0.001) wrong.push(`${s.id} at ${x.toFixed(1)},${z.toFixed(1)}: drawn top ${seen?.toFixed(3) ?? 'none'}, slab top ${top.toFixed(3)}`);
        }
      }
      expect(wrong.slice(0, 5), `${fixture}: ${wrong.length} points where the roof's up-facing surface is not the slab top`).toEqual([]);
    });

    test(`${fixture}: no wall cap is level with a roof's drawn top`, () => {
      const level: string[] = [];
      for (const t of caps) {
        if (t.ny <= 0) continue;
        const cx = (t.v[0]![0] + t.v[1]![0] + t.v[2]![0]) / 3, cz = (t.v[0]![2] + t.v[1]![2] + t.v[2]![2]) / 3;
        const y = heightIn(t, cx, cz);
        if (y === null) continue;
        for (const r of roofTris) {
          if (r.ny <= 0) continue;
          const h = heightIn(r, cx, cz);
          if (h !== null && Math.abs(h - y) < CLEARANCE) level.push(`cap at ${cx.toFixed(2)},${cz.toFixed(2)} y ${y.toFixed(3)} against a roof surface at ${h.toFixed(3)}`);
        }
      }
      expect(level.slice(0, 5), `${fixture}: ${level.length} wall-cap triangles level with a roof surface`).toEqual([]);
    });
  }
});

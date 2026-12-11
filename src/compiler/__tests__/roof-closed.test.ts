// A roof is a closed slab and a wall meets its underside. The lit themes draw one side (FrontSide), so a face wound the
// wrong way is not drawn: an edge band or fascia lip wound inwards leaves the roof a sheet with sky under its eave. A wall
// top, corner board or filler flat across its thickness leaves a dark wedge under a sloping eave.
import { describe, expect, test } from 'vitest';
import { isShed, modelFrame, storeysOf, type HouseModel, type Vec2 } from '../../core/index.js';
import { inside } from '../build/outdoor-slabs.js';
import { collectParts } from '../index.js';
import type { Part } from '../types.js';
import { FIXTURES, modelOf } from './parity-helpers.js';

type P3 = [number, number, number];

const onSegment = ([x, z]: Vec2, [ax, az]: Vec2, [bx, bz]: Vec2, tol: number): boolean => {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t)) <= tol;
};

function trianglesOf(p: Part): P3[][] {
  const pos = p.geometry.attributes.position!, index = p.geometry.index, n = (index ? index.count : pos.count) / 3, out: P3[][] = [];
  for (let t = 0; t < n; t++) out.push([0, 1, 2].map((j) => { const i = index ? index.getX(t * 3 + j) : t * 3 + j; return [pos.getX(i), pos.getY(i), pos.getZ(i)] as P3; }));
  return out;
}
const normalOf = ([a, b, c]: P3[]): P3 => {
  const u = [b![0] - a![0], b![1] - a![1], b![2] - a![2]], w = [c![0] - a![0], c![1] - a![1], c![2] - a![2]];
  return [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
};

/** Each roof's footprint polygons and outer edges in plan. */
function roofsOf(model: HouseModel) {
  const { roof } = modelFrame(model);
  return Object.entries(model.roofs).map(([id, r]) => {
    const faces = roof.faces(id);
    const polys = faces ? faces.faces.map((f) => f.poly) : isShed(r) ? [r.outline] : [];
    const edges: [Vec2, Vec2][] = faces ? faces.edges.map(([p, q]) => [p, q]) : isShed(r) ? r.outline.map((p, i) => [p, r.outline[(i + 1) % r.outline.length]!]) : [];
    return { id, polys, edges, under: roof.under(id), top: roof.top(id) };
  });
}

describe('every roof is a closed slab', () => {
  for (const fixture of FIXTURES) {
    test(`${fixture}: its underside faces down, its top up and its edge band and lip out`, () => {
      const model = modelOf(fixture), roofs = roofsOf(model), wrong: string[] = [];
      let bands = 0;
      for (const p of collectParts(model, 'building')) {
        if (p.tag !== 'roof') continue;
        for (const t of trianglesOf(p)) {
          const n = normalOf(t), len = Math.hypot(...n);
          if (!(len > 1e-12)) continue;
          const cx = (t[0]![0] + t[1]![0] + t[2]![0]) / 3, cy = (t[0]![1] + t[1]![1] + t[2]![1]) / 3, cz = (t[0]![2] + t[1]![2] + t[2]![2]) / 3;
          if (Math.abs(n[1]) / len > 0.1) {
            // a cap: the underside or the top of the roof whose surface it lies on
            const r = roofs.find((q) => q.polys.some((poly) => inside([cx, cz], poly)) && (Math.abs(q.under(cx, cz) - cy) < 0.002 || Math.abs(q.top(cx, cz) - cy) < 0.002));
            if (!r) continue;
            const under = Math.abs(r.under(cx, cz) - cy) < 0.002;
            if (under !== n[1] < 0) wrong.push(`${r.id} ${under ? 'underside' : 'top'} at ${cx.toFixed(2)},${cz.toFixed(2)} faces ${n[1] < 0 ? 'down' : 'up'}`);
          } else {
            // a band face: its own roof is the one whose outer edge it stands on, between that roof's underside and top (two
            // roofs can share an edge in plan), and it faces out of that roof
            const plan = t.map(([x, , z]): Vec2 => [x, z]);
            const r = roofs.find((q) => q.edges.some(([a, b]) => plan.every((v) => onSegment(v, a, b, 1e-4))) && t.every(([x, y, z]) => y > q.under(x, z) - 0.002 && y < q.top(x, z) + 0.002));
            if (!r) continue;
            bands++;
            const k = 0.02 / Math.hypot(n[0], n[2]), probe: Vec2 = [cx + n[0] * k, cz + n[2] * k];
            if (r.polys.some((poly) => inside(probe, poly))) wrong.push(`${r.id} band at ${cx.toFixed(2)},${cz.toFixed(2)} faces in`);
          }
        }
      }
      expect(bands, `${fixture}: band faces found`).toBeGreaterThan(0);
      expect(wrong.slice(0, 5), `${fixture}: ${wrong.length} roof faces wound the wrong way`).toEqual([]);
    });
  }
});

describe('a wall under a roof meets its underside', () => {
  for (const fixture of FIXTURES) {
    test(`${fixture}: the tops of its faces, its corner boards and fillers and the roof steps lie within 1 cm of the roof's underside`, () => {
      const model = modelOf(fixture), { roof } = modelFrame(model), st = storeysOf(model), wrong: string[] = [];
      const walls = model.walls ?? [];
      const cuts = st.list.map((s) => s.cut);
      // the roofs a part's top may meet: its wall's, the roofs of the walls a corner piece stands by (at a corner of two
      // walls under two roofs either), the upper roof's for a roof step
      const roofsFor = (p: Part, [x, z]: Vec2): string[] => {
        if (p.tag === 'roof-step') return (model.roof_steps ?? []).filter((q) => onSegment([x, z], q.a, q.b, 0.2)).map((q) => q.top);
        const near = p.ref?.kind === 'wall' ? [walls[p.ref.id]!] : walls.filter((w) => onSegment([x, z], w.a, w.b, w.t / 2 + 0.3));
        return near.flatMap((w) => (typeof w.top === 'string' ? [w.top] : []));
      };
      let checked = 0;
      for (const p of collectParts(model, 'building')) {
        if (p.tag !== 'wall' && p.tag !== 'corner' && p.tag !== 'roof-step') continue;
        // a top vertex is the highest of the part's vertices over its plan point; where it is also the lowest the part has
        // thinned to nothing (a wall's part over its cut, at the face where the roof comes down to the cut)
        const pos = p.geometry.attributes.position!, highest = new Map<string, P3>(), lowest = new Map<string, number>();
        for (let i = 0; i < pos.count; i++) {
          const v: P3 = [pos.getX(i), pos.getY(i), pos.getZ(i)], key = `${v[0].toFixed(3)},${v[2].toFixed(3)}`, h = highest.get(key);
          if (!h || v[1] > h[1]) highest.set(key, v);
          lowest.set(key, Math.min(lowest.get(key) ?? Infinity, v[1]));
        }
        for (const [key, [x, y, z]] of highest) {
          if (y - (lowest.get(key) ?? y) < 0.001) continue;
          const ds = roofsFor(p, [x, z]).map((id) => ({ id, d: roof.under(id)(x, z) - y })).sort((a, b) => Math.abs(a.d) - Math.abs(b.d));
          if (!ds.length) continue;
          const { id, d } = ds[0]!;
          // a window or door head well below the roof, or a top at its storey's cut, is not the roof's
          if (d > 0.3 || cuts.some((c) => Math.abs(c - y) < 0.001 && d > 0)) continue;
          checked++;
          if (Math.abs(d) > 0.01) wrong.push(`${p.tag} (${p.role}) top at ${x.toFixed(2)},${z.toFixed(2)} is ${(d * 100).toFixed(1)} cm ${d > 0 ? 'under' : 'into'} ${id}'s underside`);
        }
      }
      expect(checked, `${fixture}: top vertices checked`).toBeGreaterThan(0);
      expect(wrong.slice(0, 5), `${fixture}: ${wrong.length} wall tops off the roof's underside`).toEqual([]);
    });
  }
});

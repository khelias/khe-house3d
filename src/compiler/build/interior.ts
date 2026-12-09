// The interior layer (house3d/scene/layers/interior.js, lit branch): oak skirting and a soft shade
// on the floor along every wall face that has a house room of its storey in front of it, and the
// furniture (interior-furniture.ts). v1 instances the skirting, shade and furniture; here each
// instance is one baked part. Skirting and the shade are decor: the simple style draws neither;
// it draws every furniture item as its box, so furniture is not decor.
import { BoxGeometry, Matrix4, PlaneGeometry, Quaternion, Vector3, type BufferGeometry } from 'three';
import type { Wall } from '../../core/index.js';
import { bake } from '../shapes.js';
import type { Part } from '../types.js';
import { bandOf, sink, type BuildContext } from './context.js';
import { furnitureParts } from './interior-furniture.js';

const SKIRT_H = 0.07, SKIRT_D = 0.012, FLOOR_Y = 0.02;
const PROBE = 0.25, PROBE_OUT = 0.3; // how often and how far out a face is probed for a room
const SHADE_W = 0.3, SHADE_Y = 0.024;
// section caps: a thin slab on a wall's flat cut top, inset from each face and a free end
const CAP_H = 0.01, CAP_LIFT = 0.002, CAP_INSET = 0.005;

const Y = new Vector3(0, 1, 0), ONE = new Vector3(1, 1, 1);
type Pt = readonly [number, number];

/** The stretches of [lo, hi] longer than min that no gap [a, b] covers; gaps sorted by a (kit.spans). */
function spans(lo: number, hi: number, gaps: readonly Pt[], min: number): Pt[] {
  const out: Pt[] = [];
  let from = lo;
  for (const [a0, b] of [...gaps, [hi, hi] as const]) {
    const a = Math.min(a0, hi);
    if (a - from > min) out.push([from, a]);
    from = Math.max(from, b);
  }
  return out;
}

interface WallFrame { w: Wall; L: number; ux: number; uz: number; m: Matrix4 }

export function buildInterior(ctx: BuildContext): Part[] {
  const { model, storeys: st } = ctx;
  const { parts, add } = sink('interior');
  const rooms = model.rooms ?? [];
  const floorOf = (s: number): number => st.list[s]?.floor ?? 0;
  // building.js's inRoom
  const inRoom = (x: number, z: number, level: number): boolean =>
    rooms.some((r) => ctx.levelOf(r) === level && r.floor !== 'paving' && r.rects.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1));

  // a wall's frame: its group transform in building.js (local +x along the wall, +z is plan (-uz, ux))
  const frames: WallFrame[] = (model.walls ?? []).map((w) => {
    const dx = w.b[0] - w.a[0], dz = w.b[1] - w.a[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    const m = new Matrix4().compose(new Vector3(w.a[0], 0, w.a[1]), new Quaternion().setFromAxisAngle(Y, Math.atan2(-uz, ux)), ONE);
    return { w, L, ux, uz, m };
  });
  // a unit geometry in wall frame f, centre (x, y, z) and size (sx, sy, sz), turned turn radians about y
  const inWall = (geo: BufferGeometry, f: WallFrame, x: number, y: number, z: number, sx: number, sy: number, sz: number, turn = 0): BufferGeometry =>
    bake(geo, f.m.clone().multiply(new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(Y, turn), new Vector3(sx, sy, sz))));

  /* ---------- section caps ---------- */
  // how far a cap runs on past end P of wall f (dir d points away from the wall) over the wall it meets: to that wall's far
  // face, short of it by the inset; 0 where the wall already reaches the far face (an outer corner) or runs on in a straight
  // line, minus the inset at a free end
  function endReach(f: WallFrame, P: Pt, d: Pt): number {
    let reach = -1;
    frames.forEach((g) => {
      if (g === f || g.w.finish === 'panel' || ctx.levelOf(g.w) !== ctx.levelOf(f.w)) return;
      if (Math.abs(f.ux * g.ux + f.uz * g.uz) > 0.9) {
        if ([g.w.a, g.w.b].some((Q) => Math.hypot(Q[0] - P[0], Q[1] - P[1]) < 0.01)) reach = Math.max(reach, 0);
        return;
      }
      const n = [-g.uz, g.ux] as const, nd = n[0] * d[0] + n[1] * d[1];
      const off = n[0] * (P[0] - g.w.a[0]) + n[1] * (P[1] - g.w.a[1]);
      if (Math.abs(off) > (g.w.t + f.w.t) / 2 + 0.02) return;
      const along = g.ux * (P[0] - g.w.a[0]) + g.uz * (P[1] - g.w.a[1]);
      if (along < -f.w.t || along > g.L + f.w.t) return;
      reach = Math.max(reach, -off / nd + g.w.t / 2 / Math.abs(nd) - CAP_INSET);
    });
    return reach < 0 ? -CAP_INSET : Math.min(reach, 1);
  }
  const unit = new BoxGeometry(1, 1, 1);
  const capAt = (geometry: BufferGeometry, level: number, cut: boolean): void => {
    // the cut ones stand in their storey's band as a group of their own, which the runtime shows while the band over the cut is lifted
    add({ role: 'cut', geometry, band: bandOf(ctx, level), group: cut ? 'cuts' : 'static', receive: true, decor: true, tag: 'cap' });
  };
  const cutOf = (w: Wall): number => {
    const cut = st.list[ctx.levelOf(w)]?.cut ?? ctx.ceiling;
    return w.cut ?? (typeof w.top === 'string' || w.top > cut ? cut : 0);
  };
  frames.forEach((f) => {
    const { w, L, ux, uz } = f;
    if (w.finish === 'panel') return;
    // a wall stands up to the lower of its top and its cut (building.js)
    const cut = cutOf(w), wallTop = ctx.roof.topFn(w.top);
    const top = (u: number): number => (cut ? Math.min(cut, wallTop(w.a[0] + ux * u, w.a[1] + uz * u)) : wallTop(w.a[0] + ux * u, w.a[1] + uz * u));
    if (Math.abs(top(0) - top(L)) >= 0.005) return;
    const y = top(0), lo = -endReach(f, w.a, [-ux, -uz]), hi = L + endReach(f, w.b, [ux, uz]);
    const gaps = (w.openings ?? []).filter((o) => (o.sill ?? 0) + o.h > y - 0.01).map((o): Pt => [o.c - o.w / 2, o.c + o.w / 2]).sort((a, b) => a[0] - b[0]);
    spans(lo, hi, gaps, 0.01).forEach(([a, b]) => capAt(inWall(unit.clone(), f, (a + b) / 2, y + CAP_LIFT + CAP_H / 2, 0, b - a, CAP_H, w.t - 2 * CAP_INSET), ctx.levelOf(w), cut !== 0));
  });
  // a chimney cut at its storey's cut is capped like a cut wall
  ctx.roof.chimneys.forEach((c) => {
    if (!c.cut) return;
    const [x0, z0, x1, z1] = c.rect;
    capAt(bake(unit.clone(), new Matrix4().compose(new Vector3((x0 + x1) / 2, c.cut + CAP_LIFT + CAP_H / 2, (z0 + z1) / 2), new Quaternion(), new Vector3(x1 - x0 - 2 * CAP_INSET, CAP_H, z1 - z0 - 2 * CAP_INSET))), c.level, true);
  });

  /* ---------- skirting and floor shade ---------- */
  for (const f of frames) {
    const { w, L, ux, uz } = f;
    if (w.finish === 'panel') continue;
    const s0 = ctx.levelOf(w), fy = floorOf(s0);
    // a window without a sill is no gap: undefined < SKIRT_H is false in v1
    const gaps = (w.openings ?? []).filter((o) => o.kind !== 'window' || (o.sill !== undefined && o.sill < SKIRT_H)).map((o): Pt => [o.c - o.w / 2, o.c + o.w / 2]).sort((a, b) => a[0] - b[0]);
    const n = Math.max(1, Math.ceil(L / PROBE)), k = w.t / 2 + PROBE_OUT;
    for (const s of [1, -1]) {
      // the face's runs with a house room in front, each probe standing for its stretch
      const runs: [number, number][] = [];
      for (let j = 0; j < n; j++) {
        const u = ((j + 0.5) * L) / n, x = w.a[0] + ux * u - uz * k * s, z = w.a[1] + uz * u + ux * k * s;
        if (!inRoom(x, z, s0)) continue;
        const last = runs[runs.length - 1], a = (j * L) / n, b = ((j + 1) * L) / n;
        if (last && Math.abs(last[1] - a) < 1e-9) last[1] = b;
        else runs.push([a, b]);
      }
      for (const [a, b] of runs.flatMap(([lo, hi]) => spans(lo, hi, gaps, 0.02))) {
        const c = (a + b) / 2, len = b - a;
        add({
          role: 'skirting', geometry: inWall(new BoxGeometry(1, 1, 1), f, c, fy + FLOOR_Y + SKIRT_H / 2, s * (w.t / 2 + SKIRT_D / 2), len, SKIRT_H, SKIRT_D),
          band: bandOf(ctx, s0), receive: true, decor: true, tag: 'skirting',
        });
        // dark at the wall fading to nothing: a theme with a gradient reads the plane's uvs
        add({
          role: 'shade', geometry: inWall(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), f, c, fy + SHADE_Y, s * (w.t / 2 + SHADE_W / 2), len, 1, SHADE_W, s > 0 ? 0 : Math.PI),
          band: bandOf(ctx, s0), decor: true, tag: 'shade',
        });
      }
    }
  }

  furnitureParts(ctx, add);
  return parts;
}

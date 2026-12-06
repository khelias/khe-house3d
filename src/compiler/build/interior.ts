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

  // v1's section caps (the walls' and chimneys' flat cut tops, part 'cap') are not emitted: the
  // parity snapshot defers them (v1 shows the cut ones only while the band over the cut is lifted,
  // band state for M3).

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

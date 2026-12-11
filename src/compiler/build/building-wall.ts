// A wall, as house3d/scene/layers/building.js buildWall() and dressWall() draw it: the extruded
// solid split by face (outer, inner, edge), glass, door leaves, frames, bars and, on a clad wall,
// trims, reveals, sill flashings and the base strip. Every piece is in world space.
import { ExtrudeGeometry, Path, PlaneGeometry, Shape, type BufferGeometry } from 'three';
import { barsOf, crossings, sidelightSpan, spans, isExteriorWall, type Opening, type Vec2, type Wall } from '../../core/index.js';
import type { MaterialRole, Part } from '../types.js';
import { frameAt, lbox, slice } from './building-geo.js';
import type { BuildContext, PartInit } from './context.js';

// an opening's frame width and depth
const FRAME = 0.06, FRAME_D = 0.1;
// an opening's trim stands PROUD off the face; a sill's metal flashing; common cladding-trim sizes
const TRIM = 0.1, PROUD = 0.025, REVEAL = 0.015;
const FLASH_T = 0.03, FLASH_OUT = 0.06, FLASH_PAST = 0.03;
// a door with glass: how far its glass strip stops short of the leaf's foot and top
const DOOR_STRIP_END = 0.25;
const LEAF_T = 0.05;

type HeightFn = (x: number, z: number) => number;

/** What a wall's pieces are drawn in: v1's material sets, as roles. */
export interface Roles {
  /** The clad solid's faces, or null for a plain one drawn in `wall`. */
  boarded: { front: MaterialRole; back: MaterialRole; edge: MaterialRole; inner: MaterialRole } | null;
  wall: MaterialRole;
  frame: MaterialRole;
  trim: MaterialRole;
  base: MaterialRole | null;
}

/** What buildWall reads of a wall: the model's wall with its top as a function, or a roof step. */
export interface WallSpec {
  a: Vec2;
  b: Vec2;
  t: number;
  top: HeightFn;
  bot?: HeightFn | undefined;
  y0?: number;
  level?: number;
  openings?: readonly Opening[];
  kinks?: readonly (readonly [Vec2, Vec2])[] | null;
  cross?: { at: number; raw: HeightFn };
  /** The stretch of its length the base strip covers (the corner fillers widen it). */
  strip?: readonly [number, number] | undefined;
}

export type Emit = (p: PartInit) => Part;

export function wallBuilder(ctx: BuildContext, add: Emit) {
  const { model, storeys: st, finish, levelOf } = ctx;
  const rooms = model.rooms ?? [];
  const trimRole = 'trim';

  const clad = { front: 'cladding', back: 'cladding', edge: 'cladding' } as const;
  // the lift's inner faces are never seen, so they keep the cladding's colour
  const lifted: Roles = { boarded: { ...clad, inner: 'cladding' }, wall: 'cladding', frame: 'frame', trim: trimRole, base: null };
  const wallMats = (w: Wall): Roles => {
    if (w.finish === 'panel') return { boarded: null, wall: 'frame', frame: 'frame', trim: trimRole, base: null };
    // an interior wall's frames and door leaves are in the door's colour
    return isExteriorWall(w)
      ? { boarded: { ...clad, inner: 'interior' }, wall: 'cladding', frame: 'frame', trim: trimRole, base: 'base' }
      : { boarded: null, wall: 'interior', frame: 'door', trim: 'door', base: null };
  };
  /** The band's roles for a wall's part above its cut: an upper storey's interior wall plain with white frames. */
  const liftMats = (w: Wall): Roles => {
    if (w.finish === 'panel') return { boarded: null, wall: 'frame', frame: 'frame', trim: 'frame', base: null };
    if (levelOf(w) !== st.ground && !wallMats(w).boarded) return { boarded: null, wall: 'interior', frame: 'door', trim: 'door', base: null };
    return lifted;
  };

  /** A wall up to a roof or above its storey's cut is cut there. */
  const cutOf = (w: Wall): number => {
    const cut = st.list[levelOf(w)]?.cut ?? ctx.ceiling;
    return w.cut ?? (typeof w.top === 'string' || w.top > cut ? cut : 0);
  };
  const inRoom = (x: number, z: number, level: number): boolean =>
    rooms.some((r) => levelOf(r) === level && r.floor !== 'paving' && r.rects.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1));

  /**
   * +1 or -1 for the wall group's local z that faces out, 0 when both or neither side has a room.
   * Probed at the midpoint first, then at a quarter and three quarters, for a wall that is exterior
   * over part of its length only.
   */
  function outerSide(w: Pick<WallSpec, 'a' | 'b' | 't' | 'level'>, L: number): number {
    const ux = (w.b[0] - w.a[0]) / L, uz = (w.b[1] - w.a[1]) / L, k = w.t / 2 + 0.3;
    for (const f of [0.5, 0.25, 0.75]) {
      const mx = w.a[0] + ux * L * f, mz = w.a[1] + uz * L * f;
      // the group's rotation turns local +z to (-uz, ux) on the plan
      const plus = inRoom(mx - uz * k, mz + ux * k, levelOf(w)), minus = inRoom(mx + uz * k, mz - ux * k, levelOf(w));
      if (plus !== minus) return plus ? -1 : 1;
    }
    return 0;
  }

  /** The index of the room a pane at c along wall w looks into: just inside the wall, on the side away from the outer face (either side for a wall with rooms on both). */
  function paneRoom(w: Pick<WallSpec, 'a' | 'b' | 't' | 'level'>, L: number, c: number, side: number): number | undefined {
    const ux = (w.b[0] - w.a[0]) / L, uz = (w.b[1] - w.a[1]) / L, k = w.t / 2 + 0.3;
    const mx = w.a[0] + ux * c, mz = w.a[1] + uz * c;
    for (const s of side ? [-side] : [1, -1]) {
      const x = mx - uz * k * s, z = mz + ux * k * s;
      const i = rooms.findIndex((q) => levelOf(q) === levelOf(w) && q.rects.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1));
      if (i >= 0) return i;
    }
    return undefined;
  }

  /** w.top and w.bot are (x, z) -> y; an upper storey's wall stands on y0, its openings measured from there, and its top is sampled where kinks cross it as well. */
  function buildWall(band: number, w: WallSpec, m: Roles, id?: number): void {
    const dx = w.b[0] - w.a[0], dz = w.b[1] - w.a[1];
    const L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, y0 = w.y0 ?? 0;
    const topAt = (u: number): number => w.top(w.a[0] + ux * u, w.a[1] + uz * u) - y0;
    const bot = (u: number): number => (w.bot ? w.bot(w.a[0] + ux * u, w.a[1] + uz * u) - y0 : 0);
    const shape = new Shape();
    const ops = w.openings ?? [];
    const doors = ops.filter((o) => o.kind !== 'window').sort((p, q) => p.c - q.c);
    const steps = Math.max(1, Math.ceil(L / 0.25));
    // the contour's top and (as a function) bottom points by their u, as the extrusion stores them (float32)
    const tops = new Map<number, number>(), bots = new Map<number, number>();
    const mark = (m: Map<number, number>, u: number, y: number): number => (m.set(Math.fround(u), Math.fround(y)), y);
    shape.moveTo(0, w.bot ? mark(bots, 0, bot(0)) : 0);
    if (w.bot) for (let i = 1; i < steps; i++) shape.lineTo((L * i) / steps, mark(bots, (L * i) / steps, bot((L * i) / steps)));
    doors.forEach((d) => {
      shape.lineTo(d.c - d.w / 2, 0);
      shape.lineTo(d.c - d.w / 2, d.h);
      shape.lineTo(d.c + d.w / 2, d.h);
      shape.lineTo(d.c + d.w / 2, 0);
    });
    shape.lineTo(L, w.bot ? mark(bots, L, bot(L)) : 0);
    const us: number[] = [];
    for (let i = steps; i >= 0; i--) us.push((L * i) / steps);
    const extra: number[] = [];
    if (w.kinks) crossings(w.a, w.b, w.kinks).forEach((u) => { if ([...us, ...extra].every((v) => Math.abs(v - u) > 1e-4)) extra.push(u); });
    // where the roof crosses the cut, so a wall cut under a pitched roof meets it there
    if (w.cross) {
      const { at, raw } = w.cross;
      const f = (u: number): number => raw(w.a[0] + ux * u, w.a[1] + uz * u) - at;
      for (let i = 0; i < us.length - 1; i++) {
        const p = us[i] as number, q = us[i + 1] as number, fp = f(p), fq = f(q);
        if (fp * fq >= 0) continue;
        const u = p + ((q - p) * fp) / (fp - fq);
        if ([...us, ...extra].every((v) => Math.abs(v - u) > 1e-4)) extra.push(u);
      }
    }
    (extra.length ? [...us, ...extra].sort((p, q) => q - p) : us).forEach((u) => shape.lineTo(u, mark(tops, u, topAt(u))));
    ops.filter((o) => o.kind === 'window').forEach((o) => {
      const sill = o.sill ?? 0, h = new Path();
      h.moveTo(o.c - o.w / 2, sill);
      h.lineTo(o.c + o.w / 2, sill);
      h.lineTo(o.c + o.w / 2, sill + o.h);
      h.lineTo(o.c - o.w / 2, sill + o.h);
      h.lineTo(o.c - o.w / 2, sill);
      shape.holes.push(h);
    });
    const solid = new ExtrudeGeometry(shape, { depth: w.t, bevelEnabled: false }).translate(0, 0, -w.t / 2);
    // the top, and a bottom that is a function, follow it across the thickness too: extruded flat at the centreline's
    // height, a wall's outer face would stand 0.106 m under a 28-degree eave and its inner face as far into the roof.
    // A top never goes under the bottom (the part of a wall over its cut thins to nothing where the roof comes down to
    // the cut). Local +z is (-uz, ux) on the plan. The uvs stay in metres: a lid's is its shape point; a side quad's
    // (three's WorldUVGenerator) is its height along a steep contour edge, else its depth, now across a slope
    {
      const p = solid.attributes.position!, uv = solid.attributes.uv!, lidEnd = solid.groups[0]?.count ?? 0, half = w.t / 2;
      const at = (u: number, z: number, f: HeightFn): number => f(w.a[0] + ux * u - uz * z, w.a[1] + uz * u + ux * z) - y0;
      // every vertex is on a face (z = -t/2 or t/2): a contour point's heights there, [-t/2, t/2], once per point
      const topFaces = new Map<number, [number, number]>(), botFaces = new Map<number, [number, number]>();
      const heights = (u: number, top: boolean): [number, number] => {
        const cache = top ? topFaces : botFaces;
        let h = cache.get(u);
        if (!h) {
          const low: [number, number] = w.bot ? [at(u, -half, w.bot), at(u, half, w.bot)] : [0, 0];
          h = top ? [Math.max(at(u, -half, w.top), low[0]), Math.max(at(u, half, w.top), low[1])] : low;
          cache.set(u, h);
        }
        return h;
      };
      let moved = false;
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i), y = p.getY(i), t = tops.get(u), b = bots.get(u);
        const top = t !== undefined && Math.abs(y - t) <= 1e-6;
        if (!top && !(b !== undefined && Math.abs(y - b) <= 1e-6)) continue;
        const z = p.getZ(i), h = heights(u, top), to = z < 0 ? h[0] : h[1];
        if (Math.abs(to - y) < 1e-7) continue;
        moved = true;
        p.setY(i, to);
        if (i < lidEnd) uv.setY(i, to);
        else if (Math.abs(uv.getX(i) - y) <= 1e-6 && Math.abs(uv.getX(i) - u) > 1e-6) uv.setX(i, to);
        else {
          const s = (h[1] - h[0]) / w.t;
          uv.setY(i, 1 - (z + half) * Math.sqrt(1 + s * s));
        }
      }
      if (moved) solid.computeVertexNormals();
    }
    const M = frameAt(w.a[0], y0, w.a[1], Math.atan2(-uz, ux));
    const side = outerSide(w, L);
    const ref = id === undefined ? {} : { ref: { kind: 'wall' as const, id } }, tag = id === undefined ? 'roof-step' : 'wall';
    const put = (geo: BufferGeometry, role: MaterialRole, over: Omit<Partial<Part>, 'role' | 'geometry' | 'layer'>): void => {
      add({ role, geometry: geo.applyMatrix4(M), band, ...over });
    };

    // the first group holds both lids, the -z one first, then the +z one: split it so the outer face
    // is clad and the inner one plain (both clad when side is 0). The outline is the sides' alone:
    // the lids' edges are the sides' boundary
    const [lids, sides] = solid.groups as [{ start: number; count: number }, { start: number; count: number }];
    if (m.boarded) {
      const half = lids.count / 2;
      put(slice(solid, lids.start, half), side === 1 ? m.boarded.inner : m.boarded.back, { cast: true, receive: true, tag, ...ref });
      put(slice(solid, lids.start + half, half), side === -1 ? m.boarded.inner : m.boarded.front, { cast: true, receive: true, tag, ...ref });
      put(slice(solid, sides.start, sides.count), m.boarded.edge, { cast: true, receive: true, edges: 'solid', tag, ...ref });
    } else {
      put(solid, m.wall, { cast: true, receive: true, edges: 'solid', tag, ...ref });
    }

    // the lit-only pieces: a box between local z0 and z1
    const piece = (tag: string, role: MaterialRole, x0: number, x1: number, y0_: number, y1_: number, z0: number, z1: number): void => {
      put(lbox(x0, x1, y0_, y1_, Math.min(z0, z1), Math.max(z0, z1)), role, { cast: true, receive: true, decor: true, tag });
    };
    const bar = (x0: number, x1: number, ya: number, yb: number, d = FRAME_D, role: MaterialRole = m.frame, tag = 'frame'): void =>
      piece(tag, role, x0, x1, ya, yb, -d / 2, d / 2);
    const trims = !!(m.boarded && side && finish.trims.openings);
    const face = side * (w.t / 2), proud = side * (w.t / 2 + PROUD);
    // a pane of glass pw wide centred at c, tagged with the room it looks into; one a simple
    // style also draws is not decor
    const pane = (c: number, pw: number, ya: number, ph: number, tag: string, decor: boolean): void => {
      const room = paneRoom(w, L, c, side);
      put(new PlaneGeometry(pw, ph).translate(c, ya + ph / 2, 0), 'glass', { edges: decor ? 'none' : 'solid', decor, tag, ...(room !== undefined && { room }) });
    };
    ops.forEach((o) => {
      const x0 = o.c - o.w / 2, x1 = o.c + o.w / 2, ya = o.sill ?? 0, yb = ya + o.h;
      if (o.kind === 'door') {
        const leafRole: MaterialRole = o.finish === 'cladding' ? 'cladding' : m.frame, topY = yb - FRAME;
        const leaf = (a: number, b: number, lo: number, hi: number): void => bar(a, b, lo, hi, LEAF_T, leafRole, 'leaf');
        if (o.hinge && o.swing) {
          // turned open by o.open degrees (flat against the wall by default) about the hinge jamb's
          // face on the swing's side; local +z is (-uz, ux) on the plan
          const s = Math.sign(o.swing[0] * -uz + o.swing[1] * ux), lw = o.w - 2 * FRAME;
          const e = o.hinge === 'a' ? 1 : -1, hx = o.c - e * (o.w / 2 - FRAME);
          const t = ((o.open ?? 180) * Math.PI) / 180, cx = e * Math.cos(t), cz = s * Math.sin(t);
          const geo = lbox(-lw / 2, lw / 2, -topY / 2, topY / 2, -LEAF_T / 2, LEAF_T / 2).rotateY(Math.atan2(-cz, cx)).translate(hx + (cx * lw) / 2, topY / 2, s * (w.t / 2 + LEAF_T / 2) + (cz * lw) / 2);
          put(geo, leafRole, { cast: true, receive: true, decor: true, tag: 'leaf' });
        } else if (o.sidelights) {
          // glass beside the leaf at an end of the opening, a post between the two
          let l0 = x0 + FRAME, l1 = x1 - FRAME;
          o.sidelights.forEach((s) => {
            const [s0, s1] = sidelightSpan(o, s), atA = s.end === 'a', p = atA ? s1 : s0;
            if (atA) l0 = p + FRAME / 2;
            else l1 = p - FRAME / 2;
            pane((s0 + s1) / 2, s.w, 0, topY, 'sidelight', false);
            bar(s0 + FRAME / 2, s1 - FRAME / 2, 0, FRAME);
            bar(p - FRAME / 2, p + FRAME / 2, 0, topY, FRAME_D, m.frame, 'mullion');
          });
          leaf(l0, l1, 0, topY);
        } else if (!o.glass) leaf(x0 + FRAME, x1 - FRAME, 0, topY);
        else {
          // a vertical glass strip down the leaf at glass_c (its middle by default), with leaf above and below it
          const gc = o.glass_c ?? o.c;
          const g0 = gc - o.glass / 2, g1 = gc + o.glass / 2, s0 = DOOR_STRIP_END, s1 = topY - DOOR_STRIP_END;
          leaf(x0 + FRAME, g0, 0, topY);
          leaf(g1, x1 - FRAME, 0, topY);
          leaf(g0, g1, 0, s0);
          leaf(g0, g1, s1, topY);
          pane(gc, o.glass, s0, s1 - s0, 'strip', true);
        }
      } else {
        pane(o.c, o.w, ya, o.h, 'pane', false);
        bar(x0 + FRAME, x1 - FRAME, ya, ya + FRAME);
      }
      bar(x0, x0 + FRAME, ya, yb);
      bar(x1 - FRAME, x1, ya, yb);
      bar(x0 + FRAME, x1 - FRAME, yb - FRAME, yb);
      const bars = barsOf(o);
      bars.v.forEach((x) => bar(x - FRAME / 2, x + FRAME / 2, ya + FRAME, yb - FRAME, FRAME_D, m.frame, 'mullion'));
      bars.h.forEach((y) => bar(x0 + FRAME, x1 - FRAME, ya + y - FRAME / 2, ya + y + FRAME / 2, FRAME_D, m.frame, 'transom'));
      if (!trims) return;
      const sillOn = o.kind === 'window' && (o.sill ?? 0) > 0;
      const trimPiece = (tag: string, x0_: number, x1_: number, y0_: number, y1_: number, z0: number, z1: number): void => {
        if (x1_ - x0_ < 0.005 || y1_ - y0_ < 0.005) return;
        piece(tag, m.trim, x0_, x1_, y0_, y1_, z0, z1);
      };
      // never through a cut or a roof
      const yt = Math.min(yb + TRIM, topAt(x0 - TRIM), topAt(x1 + TRIM)), ybTrim = sillOn ? Math.max(0, ya - TRIM) : 0;
      trimPiece('trim', x0 - TRIM, x0, ybTrim, yt, face, proud);
      trimPiece('trim', x1, x1 + TRIM, ybTrim, yt, face, proud);
      trimPiece('trim', x0 - TRIM, x1 + TRIM, yb, yt, face, proud);
      trimPiece('reveal', x0, x0 + REVEAL, ya, yb, 0, face);
      trimPiece('reveal', x1 - REVEAL, x1, ya, yb, 0, face);
      trimPiece('reveal', x0, x1, yb - REVEAL, yb, 0, face);
      if (!sillOn) return;
      trimPiece('trim', x0 - TRIM, x1 + TRIM, ya - TRIM, ya, face, proud);
      trimPiece('sill', x0 - TRIM - FLASH_PAST, x1 + TRIM + FLASH_PAST, ya - FLASH_T, ya, face, side * (w.t / 2 + FLASH_OUT + PROUD));
      trimPiece('reveal', x0, x1, ya, ya + REVEAL, 0, face);
    });
    if (!m.base || !finish.trims.base || w.bot) return;
    // the base strip sits on the outer face, the side with no room just beyond it; when that cannot
    // be told, on both
    const d = side ? 0.02 : w.t + 0.02, zc = side * (w.t / 2 + 0.01);
    // it runs the wall's length and over its corner fillers, broken by every opening that reaches the
    // ground, and meets the opening's trims
    const pad = trims ? TRIM : 0, [lo, hi] = w.strip ?? [0, L], h = finish.base.height;
    const gaps = ops.filter((o) => (o.sill ?? 0) < h).map((o): [number, number] => [o.c - o.w / 2 - pad, o.c + o.w / 2 + pad]).sort((p, q) => p[0] - q[0]);
    spans(lo, hi, gaps, 0.01).forEach(([a, b]) => piece('base', m.base as MaterialRole, a, b, 0, h, zc - d / 2, zc + d / 2));
  }

  return { buildWall, outerSide, cutOf, wallMats, liftMats, lifted };
}

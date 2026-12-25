// The building layer (v1 house3d/scene/layers/building.js): walls with their openings, trims and
// corner boards, the room floors, the roofs and roof steps, the carport roof, posts and chimneys.
// Every storey is drawn: its walls and floors go where its contents go (the ground group for the
// lowest storey, else the band under it); a wall that runs up to a roof or above its storey's cut
// is cut there, standing up to the lower of the roof and the cut, its part above in the band over
// that storey; the roofs and the chimneys' upper parts go in the top band.
import { BoxGeometry, PlaneGeometry, type BufferGeometry } from 'three';
import { cornerBoards, type Rect2D, type Vec2, type Wall, type WallFace } from '../../core/index.js';
import { byGroup, frameAt } from './building-geo.js';
import { buildRoofs } from './building-roof.js';
import { wallBuilder, type WallSpec } from './building-wall.js';
import { bandAbove, bandOf, cutOf, sink, type BuildContext, type LayerBuilder } from './context.js';
import { box, merge, strut } from '../shapes.js';
import type { MaterialRole } from '../types.js';

// a corner board's width, and how far it stands proud off the face
const CORNER = 0.12, PROUD = 0.025;
// site.posts: a post's default size, and its knee braces' drop and reach from the top, their
// section a share of the post's
const POST = 0.15, BRACE = 0.6, BRACE_T = 0.6;
// the carport roof's rim and fascia bands: their thickness proud of the roof's core, and the
// shadow gap between two bands
const BAND_T = 0.03, BAND_GAP = 0.01;
// the farthest a house room's floor edge moves out to meet the wall face it runs along
const SNAP = 0.2;

type Fn = (x: number, z: number) => number;

export const buildBuilding: LayerBuilder = (ctx: BuildContext) => {
  const { model, roof, storeys: st, finish, levelOf } = ctx;
  const { parts, add } = sink('building');
  const site = model.site ?? {};
  const levels = st.list.map((s) => s.floor);
  const rooms = model.rooms ?? [];
  const walls = model.walls ?? [];
  const top = st.list.length - 1;
  const trimRole = 'trim';
  const W = wallBuilder(ctx, add);

  // the carport roof: a fascia and soffit in the casings' role, the roof's on top only; with bands a
  // roof-dark core set back behind them, so the gaps between them read, its soffit light
  (site.garage_roof ? site.garage_roof.rects ?? (site.garage_roof.rect ? [site.garage_roof.rect] : []) : []).forEach((r) => {
    const { y, rim = 0, bands = 1 } = site.garage_roof as NonNullable<typeof site.garage_roof>, [y0, y1] = y, [x0, z0, x1, z1] = r, t = BAND_T;
    // the box's faces by role: the top (BoxGeometry's +y face is third) apart, so the outline is
    // the rest's, whose boundary is the top's
    const solid = (rect: Rect2D, yy: readonly [number, number], faceRole: MaterialRole, topRole: MaterialRole, ofFace: number): void => {
      const pieces = byGroup(box(rect, yy));
      const rest = merge(pieces.filter((p) => p.materialIndex !== ofFace).map((p) => p.geometry));
      const plane = pieces.find((p) => p.materialIndex === ofFace)?.geometry;
      add({ role: faceRole, geometry: rest, band: top, cast: true, receive: true, edges: 'solid', tag: 'garage-roof' });
      if (plane) add({ role: topRole, geometry: plane, band: top, cast: true, receive: true, tag: 'garage-roof' });
    };
    if (bands < 2) solid(r, y, trimRole, 'roof', 2);
    else {
      // the core: roof all round, the soffit (the -y face, fourth) light
      solid([x0 + t, z0 + t, x1 - t, z1 - t], y, 'roof', trimRole, 3);
      const h = (y1 - y0 - (bands - 1) * BAND_GAP) / bands;
      // the four boards t thick round the rect's edge, from a to b
      const ring = (a: number, b: number, tag: string): void => {
        ([[x0, z0, x1, z0 + t], [x0, z1 - t, x1, z1], [x0, z0 + t, x0 + t, z1 - t], [x1 - t, z0 + t, x1, z1 - t]] as const)
          .forEach((q) => add({ role: trimRole, geometry: box(q, [a, b]), band: top, cast: true, receive: true, tag }));
      };
      for (let i = 0; i < bands; i++) {
        const lo = y0 + i * (h + BAND_GAP);
        ring(lo, lo + h, 'band');
      }
    }
    if (rim > 0) {
      ([[x0, z0, x1, z0 + t], [x0, z1 - t, x1, z1], [x0, z0 + t, x0 + t, z1 - t], [x1 - t, z0 + t, x1, z1 - t]] as const)
        .forEach((q) => add({ role: trimRole, geometry: box(q, [y1, y1 + rim]), band: top, cast: true, receive: true, tag: 'rim' }));
    }
  });

  // site.posts: a square post from the ground to its top, each knee brace a 45 degree strut from
  // BRACE below the top out BRACE along its direction, up to the top
  (site.posts ?? []).forEach((p) => {
    const [x, z] = p.at, a = p.size ?? POST, t = a * BRACE_T;
    add({ role: trimRole, geometry: box([x - a / 2, z - a / 2, x + a / 2, z + a / 2], [0, p.top]), cast: true, receive: true, edges: 'solid', tag: 'post' });
    (p.braces ?? []).forEach(([dx, dz]) => {
      const n = Math.hypot(dx, dz);
      add({ role: trimRole, geometry: strut([x, p.top - BRACE, z], [x + (dx / n) * BRACE, p.top, z + (dz / n) * BRACE], t, t), cast: true, receive: true, edges: 'solid', tag: 'brace' });
    });
  });

  // the clad walls' corner boards (with the finish's corner trims), each as a span [lo, hi] along
  // its wall, and how far the fillers take each wall's base strip; the fillers close the walls'
  // corners with or without the boards
  interface Face extends WallFace { side: number }
  interface Corner { wall: number; p: Vec2; dir: Vec2; filler: boolean; f: Face; lo: number; hi: number }
  const corners: Corner[] = [], strips = new Map<number, [number, number]>();
  levels.forEach((_, level) => {
    const list: Face[] = [];
    walls.forEach((w, i) => {
      if (levelOf(w) !== level || !W.wallMats(w).boarded) return;
      const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), u: Vec2 = [(w.b[0] - w.a[0]) / L, (w.b[1] - w.a[1]) / L];
      const side = W.outerSide(w, L);
      if (side) list.push({ i, a: w.a, u, n: [-u[1] * side, u[0] * side], L, t: w.t, side });
    });
    const byWall = new Map(list.map((f) => [f.i, f]));
    cornerBoards(list, CORNER, PROUD).forEach((c) => {
      const f = byWall.get(c.wall) as Face, s = c.dir[0] * f.u[0] + c.dir[1] * f.u[1] > 0 ? 1 : -1;
      const xp = (c.p[0] - f.a[0]) * f.u[0] + (c.p[1] - f.a[1]) * f.u[1];
      let [lo, hi] = s > 0 ? [xp + c.from, xp + c.to] : [xp - c.to, xp - c.from];
      if (c.filler) {
        const [a, b] = strips.get(c.wall) ?? [0, f.L];
        strips.set(c.wall, [Math.min(a, lo), Math.max(b, hi)]);
      } else {
        if (!finish.trims.corners) return;
        // a board runs from the corner up to the first opening in its way
        (walls[c.wall]?.openings ?? []).forEach((o) => {
          const x0 = o.c - o.w / 2, x1 = o.c + o.w / 2;
          if (x0 >= hi || x1 <= lo) return;
          if (s > 0) hi = Math.min(hi, x0);
          else lo = Math.max(lo, x1);
        });
        if (hi - lo < 0.01) return;
      }
      corners.push({ wall: c.wall, p: c.p, dir: c.dir, filler: !!c.filler, f, lo, hi });
    });
  });

  // the stretches [u0, u1] along a wall where its top stands above y, ends where it crosses y found
  // between samples (a knee wall under the roof has none, a gable wall the middle)
  const risesOver = (w: Wall, topFn: Fn, y: number): [number, number][] => {
    const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), n = Math.max(1, Math.ceil(L / 0.25));
    const f = (u: number): number => topFn(w.a[0] + ((w.b[0] - w.a[0]) * u) / L, w.a[1] + ((w.b[1] - w.a[1]) * u) / L) - y;
    const out: [number, number][] = [];
    let from: number | null = f(0) > 0.005 ? 0 : null;
    for (let i = 1; i <= n; i++) {
      const p = (L * (i - 1)) / n, q = (L * i) / n, fp = f(p), fq = f(q);
      const at = fp !== fq ? p + ((q - p) * fp) / (fp - fq) : q;
      if (from === null && fq > 0.005) from = fp > 0 ? p : at;
      else if (from !== null && fq <= 0.005) { out.push([from, fq < 0 ? at : q]); from = null; }
    }
    if (from !== null) out.push([from, L]);
    return out.filter(([u0, u1]) => u1 - u0 > 0.01);
  };
  // the part of wall w from u0 to u1 along it, its own ends exactly where they fall on w's
  const partOf = (w: Wall, u0: number, u1: number): { a: Vec2; b: Vec2 } => {
    const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), at = (u: number): Vec2 => [w.a[0] + ((w.b[0] - w.a[0]) * u) / L, w.a[1] + ((w.b[1] - w.a[1]) * u) / L];
    return { a: u0 === 0 ? w.a : at(u0), b: u1 === L ? w.b : at(u1) };
  };
  walls.forEach((w, i) => {
    const s = levelOf(w);
    const raw = roof.topFn(w.top);
    const base: WallSpec = {
      a: w.a, b: w.b, t: w.t, ...(w.level !== undefined && { level: w.level }), openings: w.openings ?? [],
      top: raw, strip: strips.get(i), kinks: typeof w.top === 'string' ? roof.kinks(w.top) : null, y0: levels[s] ?? 0,
    };
    // a storey over the ground's lifts with the roofs
    const cut = cutOf(ctx, w), mW = s > st.ground ? W.liftMats(w) : W.wallMats(w), here = bandOf(ctx, s);
    if (!cut) return W.buildWall(here, base, mW, i);
    // below the cut up to the lower of the roof and the cut, above it only where the roof is higher
    W.buildWall(here, { ...base, top: (x, z) => Math.min(raw(x, z), cut), cross: { at: cut, raw } }, mW, i);
    risesOver(w, raw, cut).forEach(([u0, u1]) => W.buildWall(bandAbove(ctx, s), { ...base, ...partOf(w, u0, u1), openings: [], bot: roof.flat(cut) }, W.liftMats(w), i));
  });

  // a chimney from its level's floor to its top, with its storey's contents up to its cut and a
  // piece in each band over it
  roof.chimneys.forEach((c) => {
    const pieces: [number, number, number][] = [[bandOf(ctx, c.level), levels[c.level] ?? 0, c.cut || c.top]];
    if (c.cut) {
      for (let k = c.level; k < st.list.length && (st.list[k] as { cut: number }).cut < c.top; k++) {
        const next = st.list[k + 1];
        pieces.push([bandAbove(ctx, k), (st.list[k] as { cut: number }).cut, next && next.cut < c.top ? next.cut : c.top]);
      }
    }
    pieces.forEach(([band, a, b]) => add({ role: 'chimney', geometry: box(c.rect, [a, b]), band, cast: true, receive: true, edges: 'solid', tag: 'chimney' }));
  });

  // a board or filler is split at the wall's cut like the wall, the upper part in the band over it; a
  // filler is cladding with the wall face's metre UVs, so the boards run on from the face
  corners.forEach((c) => {
    const w = walls[c.wall] as Wall, { u, side, t } = c.f;
    const roofAt = roof.topFn(w.top), topAt = roofAt(c.p[0], c.p[1]);
    const s = levelOf(w), cut = cutOf(ctx, w), y0 = levels[s] ?? 0, here = bandOf(ctx, s);
    const spans: [number, number, number][] = cut ? [[here, y0, Math.min(topAt, cut)], [bandAbove(ctx, s), cut, topAt]] : [[here, y0, topAt]];
    const M = frameAt(w.a[0], 0, w.a[1], Math.atan2(-u[1], u[0]));
    // a piece's top, made at the corner's height, follows the roof over its width and depth as the wall's does, under
    // `cap` (a lower piece's cut) and never under its foot; a filler's uv is its point, so it moves with it
    const follow = (geo: BufferGeometry, ya: number, yb: number, cap: number): BufferGeometry => {
      const p = geo.attributes.position!, uv = geo.attributes.uv;
      let moved = false;
      for (let i = 0; i < p.count; i++) {
        if (Math.abs(p.getY(i) - yb) > 1e-6) continue;
        const y = Math.max(ya, Math.min(roofAt(p.getX(i), p.getZ(i)), cap));
        if (Math.abs(y - yb) < 1e-7) continue;
        moved = true;
        if (uv && c.filler) uv.setY(i, uv.getY(i) + y - yb);
        p.setY(i, y);
      }
      if (moved) geo.computeVertexNormals();
      return geo;
    };
    spans.forEach(([band, ya, yb], piece) => {
      const cap = piece === 0 && cut ? cut : Infinity;
      if (yb - ya < 0.01) return;
      const cx = (c.lo + c.hi) / 2, cy = (ya + yb) / 2;
      if (c.filler) {
        const geo = new PlaneGeometry(c.hi - c.lo, yb - ya);
        if (side < 0) geo.rotateY(Math.PI);
        const pos = geo.attributes.position!, uv = geo.attributes.uv!;
        for (let k = 0; k < pos.count; k++) uv.setXY(k, cx + pos.getX(k), cy + pos.getY(k));
        add({ role: 'cladding', geometry: follow(geo.translate(cx, cy, side * (t / 2 + 0.001)).applyMatrix4(M), ya, yb, cap), band, cast: true, receive: true, decor: true, tag: 'corner' });
      } else {
        const geo = new BoxGeometry(c.hi - c.lo, yb - ya, PROUD).translate(cx, cy, side * (t / 2 + PROUD / 2));
        add({ role: trimRole, geometry: follow(geo.applyMatrix4(M), ya, yb, cap), band, cast: true, receive: true, decor: true, tag: 'corner' });
      }
    });
  });

  // the axis-aligned walls as [axis, centre, half thickness, lo, hi], for a wall along x = centre
  // (axis 0) or z = centre (axis 1) spanning lo..hi on the other axis. A house room's rect edge in
  // front of one it runs along, up to SNAP short of its near face, moves out to that face, since
  // rooms are drawn to centrelines and drawings round, and the ground would show between the floor
  // and the wall; an edge already under a wall stays, and so does one whose strip would cover
  // another room's rect (an open plan beside a short wall). Each storey's own walls and rooms.
  st.list.forEach((_, level) => {
    const wallLines = walls.filter((w) => w.finish !== 'panel' && levelOf(w) === level).flatMap((w): [number, number, number, number, number][] => {
      const axis = Math.abs(w.a[0] - w.b[0]) < 1e-6 ? 0 : Math.abs(w.a[1] - w.b[1]) < 1e-6 ? 1 : null;
      if (axis === null) return [];
      const o = 1 - axis;
      return [[axis, w.a[axis], w.t / 2, Math.min(w.a[o] as number, w.b[o] as number), Math.max(w.a[o] as number, w.b[o] as number)]];
    });
    const storeyRooms = rooms.map((r, index) => ({ r, index })).filter(({ r }) => levelOf(r) === level);
    const houseRects = storeyRooms.filter(({ r }) => r.floor !== 'paving').flatMap(({ r }) => r.rects);
    const overlaps = ([a0, b0, a1, b1]: Rect2D): boolean => houseRects.some(([x0, z0, x1, z1]) => Math.min(a1, x1) - Math.max(a0, x0) > 1e-6 && Math.min(b1, z1) - Math.max(b0, z0) > 1e-6);
    const snapRect = (rect: Rect2D): Rect2D => {
      // each edge: its axis, its index in the rect and which way is out
      const out = [...rect] as [number, number, number, number];
      ([[0, 0, -1], [1, 1, -1], [0, 2, 1], [1, 3, 1]] as const).forEach(([axis, k, dir]) => {
        const [lo, hi] = axis === 0 ? [rect[1], rect[3]] : [rect[0], rect[2]];
        let gap = Infinity;
        wallLines.forEach(([wa, c, h, wlo, whi]) => {
          const d = (c - rect[k]) * dir - h;
          if (wa === axis && d > 0.001 && d <= SNAP && d < gap && Math.min(hi, whi) - Math.max(lo, wlo) > 0.01) gap = d;
        });
        if (gap === Infinity) return;
        const to = rect[k] + dir * gap, strip = [...rect] as [number, number, number, number];
        strip[k] = to;
        strip[k ^ 2] = rect[k];
        if (!overlaps(strip)) out[k] = to;
      });
      return out;
    };
    // a room can be several rectangles
    storeyRooms.forEach(({ r, index }) => {
      const stones = r.floor === 'paving';
      r.rects.map((rc) => (stones ? rc : snapRect(rc))).forEach(([x0, z0, x1, z1]) => {
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
        const geo = new PlaneGeometry(x1 - x0, z1 - z0);
        // stones, planks and tiles on world (x, z), so they run on across rooms and from the paving
        // round the carport; the plane's y turns to -z
        const pos = geo.attributes.position!, uv = geo.attributes.uv!;
        for (let k = 0; k < pos.count; k++) uv.setXY(k, cx + pos.getX(k), cz - pos.getY(k));
        // a paved floor lies 5 mm over the paving under it, so a tint never z-fights with it
        add({
          role: stones ? 'paving' : r.floor === 'tile' ? 'tile' : 'floor',
          geometry: geo.rotateX(-Math.PI / 2).translate(cx, (levels[level] ?? 0) + (stones ? 0.025 : 0.02), cz),
          band: bandOf(ctx, level), receive: true, room: index, ref: { kind: 'room', id: index }, tag: 'floor',
        });
      });
    });
  });

  buildRoofs(ctx, add, top, W.lifted, (band, w, m) => W.buildWall(band, w, m));
  return parts;
};

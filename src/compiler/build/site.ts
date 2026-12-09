// The site layer: decks, paving, the porch and steps, the play area, hedges, fences, outdoor units
// and planters (v1 scene/layers/site.js, its lit branch). The lot line, the swing's ropes and the
// simple style's plank lines are lines, which a part has no form for, so they are not drawn.
import { Color, BoxGeometry, BufferGeometry, ExtrudeGeometry, Float32BufferAttribute, LatheGeometry, Matrix4, Path, PlaneGeometry, Shape, TorusGeometry, Vector2 } from 'three';
import type { Rect2D, Vec2 } from '../../core/index.js';
import { hedgeCards } from './foliage.js';
import { box, flatShape, prism, seeded, shade, strut } from '../shapes.js';
import { sink, type BuildContext, type LayerBuilder, type PartInit } from './context.js';
import { placedBars } from './outdoor-bars.js';
import { asOutline, DECK_TOP, PAVING_TOP } from './outdoor-slabs.js';

const FENCE_H = 1.2, POST_STEP = 2.5;
const HEDGE_H = 1.6, HEDGE_W = 0.8;
// Foto's hedge cards: the summer leaf tint and the winter one (photo.js LEAF, HEDGE_WINTER)
const HEDGE_LEAF = '#738e5c', HEDGE_WINTER = '#56644a';
// a clipped hedge: a box cut every HEDGE_STEP along and in HEDGE_ROWS up, its sides pushed in by up
// to HEDGE_JITTER, its long top edges rounded in by HEDGE_ROUND, shaded down to HEDGE_FOOT at the ground
const HEDGE_STEP = 0.4, HEDGE_ROWS = 4, HEDGE_JITTER = 0.05, HEDGE_ROUND = 0.12, HEDGE_FOOT = 0.7;
// a fern clump's width as a multiple of the planter's, and its height
const FERN_SPREAD = 2.75, FERN_H = 0.625;
// a thuja's outline over its planter, [radius, height] from the foot up
const THUJA: readonly Vec2[] = [[0, 0], [0.26, 0], [0.3, 0.25], [0.29, 0.7], [0.23, 1.1], [0.13, 1.4], [0.04, 1.58], [0, 1.62]];

type P3 = [number, number, number];
/** A shadow caster takes none; a surface that only receives casts none (v1's shade()). */
const shadow = (cast: boolean): Pick<PartInit, 'cast' | 'receive'> => ({ cast, receive: !cast });

/** A hedge len long as a segmented box, its side vertices moved in by a seeded amount per column and row, the long top edges rounded. */
function clipped(len: number, rand: () => number): BufferGeometry {
  const cols = Math.max(1, Math.round(len / HEDGE_STEP)), geo = new BoxGeometry(len, HEDGE_H, HEDGE_W, cols, HEDGE_ROWS, 2);
  const p = geo.attributes.position!, hw = HEDGE_W / 2, hh = HEDGE_H / 2;
  // one push per lattice point, so the faces that share an edge move it alike
  const push = new Map<string, number>();
  const pushAt = (x: number, y: number, side: number): number => {
    const key = `${Math.round(x * 1000)} ${Math.round(y * 1000)} ${side}`;
    if (!push.has(key)) push.set(key, HEDGE_JITTER * rand());
    return push.get(key) as number;
  };
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), side = Math.sign(z);
    if (Math.abs(Math.abs(z) - hw) > 1e-6) continue;
    if (y >= hh - 1e-6) p.setXYZ(i, x, hh - HEDGE_ROUND / 3, side * (hw - HEDGE_ROUND));
    else p.setZ(i, side * (hw - pushAt(x, y, side)));
  }
  geo.computeVertexNormals();
  return shade(geo, (_x, y) => HEDGE_FOOT + (1 - HEDGE_FOOT) * Math.min(1, (y + hh) / (HEDGE_H * 0.8)));
}

export const buildSite: LayerBuilder = (ctx: BuildContext) => {
  const site = ctx.model.site;
  const { parts, add } = sink('site');
  if (!site) return parts;
  const slab = (v: Rect2D | readonly Vec2[], role: PartInit['role'], top: number, tag: string): void => {
    add({ role, geometry: prism(asOutline(v), 0, top), edges: 'solid', ...shadow(false), tag });
  };
  (site.decks ?? []).forEach((v) => slab(v, 'deck', DECK_TOP, 'deck'));
  (site.paving ?? []).forEach((v) => slab(v, 'paving', PAVING_TOP, 'paving'));
  if (site.porch) slab(site.porch, 'paving', 0.03, 'porch');
  if (site.sandpit) sandpit(site.sandpit.rect, site.sandpit.height ?? 0);
  if (site.swing) swing(site.swing.rect, site.swing.height ?? 0, site.swing.slide);

  (site.hedges ?? []).forEach(([[xa, za], [xb, zb]], k) => {
    const L = Math.hypot(xb - xa, zb - za);
    const turn = -Math.atan2(zb - za, xb - xa), centre: P3 = [(xa + xb) / 2, HEDGE_H / 2, (za + zb) / 2];
    const geometry = clipped(L, seeded(`hedge ${k}`)).rotateY(turn).translate(...centre);
    add({ role: ctx.foliage ? 'hedgeUnder' : 'hedge', geometry, ...shadow(true), tag: 'hedge' });
    if (ctx.foliage) {
      // leaf cards on its sides and top, in the box's own frame (v1 look.hedge)
      const { sides, top } = hedgeCards(ctx.foliage, L, HEDGE_H, HEDGE_W, new Matrix4().makeRotationY(turn).setPosition(...centre), seeded(`cards hedge ${k}`));
      // v1 shows a hedge's top in summer only, and tints its cards HEDGE_WINTER from LEAF in winter
      const winter = sides.clone(), n = winter.attributes.position!.count, tint = new Color(HEDGE_WINTER), leaf = new Color(HEDGE_LEAF);
      winter.setAttribute('color', new Float32BufferAttribute(Array.from({ length: n }, () => [tint.r / leaf.r, tint.g / leaf.g, tint.b / leaf.b]).flat(), 3));
      add({ role: 'hedgeCard', geometry: sides, cast: true, season: 'summer', tag: 'cards' });
      add({ role: 'hedgeCard', geometry: winter, cast: true, season: 'winter', tag: 'cards-winter' });
      add({ role: 'hedgeCard', geometry: top, cast: true, season: 'summer', tag: 'cards' });
    }
  });
  fences();
  (site.outdoor_units ?? []).forEach((u) => add({ role: 'unit', geometry: box(u.rect, u.y), edges: 'solid', ...shadow(true), tag: 'unit' }));
  if (site.trampoline) trampoline(site.trampoline.rect, site.trampoline.height);
  (site.steps ?? []).forEach((s) => add({ role: 'stone', geometry: box(s.rect, [0, s.height]), edges: 'solid', ...shadow(false), tag: 'step' }));
  planters();
  return parts;

  // a frame of four boards 0.05 thick, a 0.15 wide ledge on top, the sand inset and 0.08 under the frame's top
  function sandpit([x0, z0, x1, z1]: Rect2D, h: number): void {
    const T = 0.05, L = 0.15, LT = 0.03;
    ([[x0, z0, x1, z0 + T], [x0, z1 - T, x1, z1], [x0, z0 + T, x0 + T, z1 - T], [x1 - T, z0 + T, x1, z1 - T]] as Rect2D[])
      .forEach((r) => add({ role: 'timber', geometry: box(r, [0, h - LT]), ...shadow(true), tag: 'frame' }));
    ([[x0, z0, x1, z0 + L], [x0, z1 - L, x1, z1], [x0, z0 + L, x0 + L, z1 - L], [x1 - L, z0 + L, x1, z1 - L]] as Rect2D[])
      .forEach((r) => add({ role: 'timber', geometry: box(r, [h - LT, h]), ...shadow(true), tag: 'ledge' }));
    add({ role: 'sand', geometry: box([x0 + T, z0 + T, x1 - T, z1 - T], [0, h - 0.08]), ...shadow(false), tag: 'sand' });
  }

  // an A-frame swing along the rect's long axis with a nest seat; with slide, a tower past the beam
  // end nearer to it, with a climbing wall on its outer side and a chute to slide
  function swing([x0, z0, x1, z1]: Rect2D, h: number, slide: Vec2 | undefined): void {
    const st = (p: P3, q: P3, w: number, d: number, role: PartInit['role'], tag: string, across?: P3): void => {
      add({ role, geometry: strut(p, q, w, d, across), ...shadow(true), tag });
    };
    const alongX = x1 - x0 >= z1 - z0;
    // plan points from (s along the beam from its first end, t across from its centre line)
    const c = alongX ? (z0 + z1) / 2 : (x0 + x1) / 2, [s0, s1] = alongX ? [x0, x1] : [z0, z1];
    const at = (s: number, t: number): Vec2 => (alongX ? [s, c + t] : [c + t, s]);
    const p3 = (s: number, t: number, y: number): P3 => { const [x, z] = at(s, t); return [x, y, z]; };
    const beam = h - 0.05;
    st(p3(s0, 0, beam), p3(s1, 0, beam), 0.1, 0.1, 'timber', 'beam');
    const spread = 0.9, brace = 0.8, bt = spread * (1 - brace / beam);
    [s0, s1].forEach((s) => {
      [-1, 1].forEach((k) => st(p3(s, 0, beam), p3(s, k * spread, 0), 0.08, 0.08, 'timber', 'leg'));
      st(p3(s, -bt, brace), p3(s, bt, brace), 0.06, 0.06, 'timber', 'brace');
    });
    // the tower end is the beam end nearer to the slide's foot
    const dist = (s: number): number => { const [x, z] = at(s, 0); return slide ? Math.hypot(slide[0] - x, slide[1] - z) : 0; };
    const near = slide && dist(s0) < dist(s1) ? s0 : s1, far = near === s0 ? s1 : s0;
    const ns = far + (near - far) / 3, [nx, nz] = at(ns, 0), seatY = 0.55, R = 0.5;
    add({ role: 'nest', geometry: new TorusGeometry(R, 0.07, 8, 24).rotateX(Math.PI / 2).translate(nx, seatY, nz), ...shadow(true), tag: 'nest' });
    if (!slide) return;
    // the platform stands just past the beam end, its posts at the corners
    const out = Math.sign(near - far), P = 0.9, PY = 1.2, ps = near + out * (spread * 0.1 + P / 2);
    const [px, pz] = at(ps, 0);
    add({ role: 'timber', geometry: box([px - P / 2, pz - P / 2, px + P / 2, pz + P / 2], [PY - 0.05, PY]), ...shadow(true), tag: 'platform' });
    [-1, 1].forEach((i) => [-1, 1].forEach((k) => st([px + (i * P) / 2.2, 0, pz + (k * P) / 2.2], [px + (i * P) / 2.2, PY + 0.6, pz + (k * P) / 2.2], 0.07, 0.07, 'timber', 'leg')));
    // the climbing wall leans from the ground beyond the outer edge up to it
    st(p3(ps + out * (P / 2 + 0.6), 0, 0), p3(ps + out * (P / 2), 0, PY), P, 0.03, 'timber', 'wall', alongX ? [0, 0, 1] : [1, 0, 0]);
    // the chute from the platform's edge towards the foot, with a low side either way
    const dx = slide[0] - px, dz = slide[1] - pz, dl = Math.hypot(dx, dz) || 1, ux = dx / dl, uz = dz / dl;
    const top: P3 = [px + (ux * P) / 2, PY, pz + (uz * P) / 2], foot: P3 = [slide[0], 0.3, slide[1]], W = 0.45, across: P3 = [-uz, 0, ux];
    st(top, foot, W, 0.03, 'slide', 'chute', across);
    [-1, 1].forEach((k) => {
      const o = [-uz * k * (W / 2), 0.08, ux * k * (W / 2)] as P3;
      st(top.map((v, i) => v + o[i]!) as P3, foot.map((v, i) => v + o[i]!) as P3, 0.03, 0.12, 'slide', 'chute-side', across);
    });
  }

  // a rounded rect (semicircular ends) on the rect's long axis, a pad ring at height, the mat inside
  // it, six legs and six net poles, and the net as a see-through ribbon
  function trampoline([x0, z0, x1, z1]: Rect2D, h: number): void {
    const alongX = x1 - x0 >= z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const R = (alongX ? z1 - z0 : x1 - x0) / 2, straight = (alongX ? x1 - x0 : z1 - z0) / 2 - R;
    // each end a semicircle round (+-straight, 0) in (along, across), counter-clockwise; a square
    // rect has no straight part: its two ends meet, so each end drops its last point
    const ring = (inset: number): Vec2[] => [1, -1].flatMap((e) => Array.from({ length: straight > 1e-6 ? 13 : 12 }, (_, i): Vec2 => {
      const r = Math.max(R * 0.2, R - inset), a = (e > 0 ? -Math.PI / 2 : Math.PI / 2) + (i * Math.PI) / 12, s = e * straight + r * Math.cos(a), t = r * Math.sin(a);
      return alongX ? [cx + s, cz + t] : [cx + t, cz + s];
    }));
    const outer = ring(0), inner = ring(0.3);
    const shape = new Shape(outer.map(([x, z]) => new Vector2(x, z)));
    shape.holes.push(new Path(inner.map(([x, z]) => new Vector2(x, z))));
    const pad = new ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, h, 0);
    add({ role: 'pad', geometry: pad, ...shadow(true), tag: 'pad' });
    add({ role: 'mat', geometry: flatShape(inner).translate(0, h - 0.03, 0), ...shadow(true), tag: 'mat' });
    const n = outer.length, posts = [0, 1, 2, 3, 4, 5].map((i) => outer[Math.floor(((i + 0.5) * n) / 6)] as Vec2);
    posts.forEach(([x, z]) => {
      add({ role: 'mat', geometry: strut([x, 0, z], [x, h - 0.05, z], 0.05, 0.05), ...shadow(true), tag: 'leg' });
      add({ role: 'mat', geometry: strut([x, h, z], [x, h + 1.7, z], 0.035, 0.035), ...shadow(true), tag: 'pole' });
    });
    const pos: number[] = [];
    outer.forEach(([xa, za], i) => {
      const [xb, zb] = outer[(i + 1) % n] as Vec2;
      pos.push(xa, h, za, xb, h, zb, xb, h + 1.7, zb, xa, h, za, xb, h + 1.7, zb, xa, h + 1.7, za);
    });
    const net = new BufferGeometry();
    net.setAttribute('position', new Float32BufferAttribute(pos, 3));
    net.computeVertexNormals();
    add({ role: 'net', geometry: net, cast: false, receive: false, tag: 'net' });
  }

  // the mesh fence as posts and a wire plane per segment, the bar fence as posts and bars per span;
  // no post within 5 cm of a gate post (the gate draws its own) or of another post
  function fences(): void {
    const gatePosts = (site.gates ?? []).flatMap((g) => [g.a, g.b]), posts: Vec2[] = [];
    const post = ([x, z]: Vec2, w: number): void => {
      if ([...gatePosts, ...posts].some(([px, pz]) => Math.hypot(px - x, pz - z) < 0.05)) return;
      posts.push([x, z]);
      add({ role: 'fence', geometry: box([x - w / 2, z - w / 2, x + w / 2, z + w / 2], [0, FENCE_H + 0.05]), ...shadow(true), tag: 'post' });
    };
    const spans = ([xa, za]: Vec2, [xb, zb]: Vec2, w: number): Vec2[] => {
      const n = Math.max(1, Math.ceil(Math.hypot(xb - xa, zb - za) / POST_STEP)), pts: Vec2[] = [];
      for (let i = 0; i <= n; i++) pts.push([xa + ((xb - xa) * i) / n, za + ((zb - za) * i) / n]);
      pts.forEach((p) => post(p, w));
      return pts;
    };
    (site.fences ?? []).forEach(([a, b]) => {
      spans(a, b, 0.05);
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), geo = new PlaneGeometry(L, FENCE_H - 0.05);
      const uv = geo.attributes.uv!;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * L, 0.05 + uv.getY(k) * (FENCE_H - 0.05));
      geo.applyMatrix4(new Matrix4().makeRotationY(-Math.atan2(b[1] - a[1], b[0] - a[0])));
      geo.translate((a[0] + b[0]) / 2, (0.05 + FENCE_H) / 2, (a[1] + b[1]) / 2);
      add({ role: 'mesh', geometry: geo, cast: false, receive: false, tag: 'mesh' });
    });
    (site.bar_fences ?? []).forEach(([a, b]) => {
      const pts = spans(a, b, 0.06);
      pts.slice(1).forEach(([xb, zb], i) => {
        const [xa, za] = pts[i] as Vec2;
        placedBars(Math.hypot(xb - xa, zb - za), FENCE_H, xa, za, -Math.atan2(zb - za, xb - xa))
          .forEach((geometry) => add({ role: 'fence', geometry, cast: true, receive: false, tag: 'bars' }));
      });
    });
  }

  // a planter is a box in the frame's colour or the cladding, a thuja a column above it, a low plant a box on it
  function planters(): void {
    (site.planters ?? []).forEach((p, k) => {
      const [x0, z0, x1, z1] = p.rect, top = p.y[1], cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      add({ role: p.finish === 'cladding' ? 'cladding' : 'frame', geometry: box(p.rect, p.y), edges: 'solid', ...shadow(true), tag: 'planter' });
      if (p.plant === 'thuja') {
        const geometry = new LatheGeometry(THUJA.map(([r, h]) => new Vector2(r, h)), 14).translate(cx, top, cz);
        add({ role: 'hedge', geometry, decor: true, replaces: 'thuja', ...shadow(true), tag: 'plant' });
        ctx.slots.push({ kind: 'thuja', group: 'static', band: -1, cast: true, receive: false, at: [cx, top, cz], turn: 0, fit: null });
      } else if (p.plant === 'low') {
        const [a0, b0, a1, b1] = [x0 + 0.08, z0 + 0.08, x1 - 0.08, z1 - 0.08];
        add({ role: 'hedge', geometry: box([a0, b0, a1, b1], [top, top + 0.25]), decor: true, replaces: 'fern', ...shadow(true), tag: 'plant' });
        // clumps wider than the planter, their fronds hanging over its edges, as many as fill its length
        const alongX = a1 - a0 >= b1 - b0, L = Math.max(a1 - a0, b1 - b0), side = Math.min(a1 - a0, b1 - b0) * FERN_SPREAD;
        // a planter too narrow for a clump (inner width under 1 cm) gets none
        const n = side > 0.01 ? Math.max(1, Math.round(L / side)) : 0, rand = seeded(`planter ${k}`);
        for (let i = 0; i < n; i++) {
          const t = -L / 2 + (L * (i + 0.5)) / n;
          ctx.slots.push({ kind: 'fern', group: 'static', band: -1, cast: true, receive: false, at: alongX ? [cx + t, top, cz] : [cx, top, cz + t], turn: rand() * 2 * Math.PI, fit: [side, FERN_H, side] });
        }
      }
    });
  }
};

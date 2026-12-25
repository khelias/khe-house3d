// The future layer (v1 house3d/scene/layers/future.js): the things the house does not have yet
// (model.future), as bodies only: rooftop PV, an EV charger, a home battery, a greenhouse, a
// firewood store, a hot tub (round, or an octagon with a deck, screens, a stove and walks) and a
// festoon's wire, arms and posts. Glows, halos, light pools, bulbs and the winter snow on the panels
// are not drawn here. Whether an item shows is the viewer's: every item v1 builds is built.
import {
  BoxGeometry, BufferGeometry, CircleGeometry, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, LatheGeometry, Matrix4,
  PlaneGeometry, QuadraticBezierCurve3, Quaternion, Shape, TorusGeometry, TubeGeometry, Vector2, Vector3, SphereGeometry } from 'three';
import { D2R, PANEL, TUB_HEIGHTS, panelGrid, turned, type FutureItem, type Rect2D, type Vec2 } from '../../core/index.js';
import { centred, flatShape, merge, seeded, shade } from '../shapes.js';
import type { MaterialRole, Part, Season } from '../types.js';
import { bandOf, sink, type BuildContext } from './context.js';
import { bakeChain, matrixOf, matrixQ, slab } from './garden-geo.js';
import { quads } from './winter-lights.js';

const PANEL_T = 0.04, PANEL_LIFT = 0.05, PANEL_RIM = 0.015;
/** The snow blanket on a panel in winter: its thickness and how far it stops short of the glass's edge (v1 future.js PANEL_SNOW). */
const PANEL_SNOW = { t: 0.045, inset: 0.03 };
const SIZE = { greenhouse: [3, 4], woodstore: [2, 0.75], tub: [2, 2] } as const;
const EAVES = 1.8, RIDGE = 2.4, BAR = 0.05, SILL = [0.15, 0.08] as const;
export const TUB = { h: 1.05, flare: 0.94, wall: 0.06, floor: 0.12, water: 0.87, hoops: [0.22, 0.85], pipe: 0.06, chimney: 1.0, step: [0.7, 0.42, 0.4] } as const;
/** The tub's wall light stands this far in from the wall, with this much of its light at the water, halfway up and at the rim. */
const GLOW_IN = 0.005, WALL_LIGHT = [1, 0.22, 0.02] as const;
export const OCT = { bottom: -0.25, water: 0.16, wall: 0.06, lip: [0.035, 0.03], bench: 0.34, benchDrop: 0.44, floorDrop: 0.82 } as const;
const DECK = { walk: 0.12, step: 0.3, nudge: 0.0005 };
const SCREEN = { post: 0.09, inset: 0.045, every: 1.2, board: [0.095, 0.02], pitch: 0.06, flat: 0.103, cover: 0.06, rail: [0.1, 0.06], panel: 1.5, joint: 0.1 } as const;
const STOVE = { size: [0.4, 0.68, 0.665], out: 0.6, pad: [0.6, 1.15, 0.03], pipe: 0.075, cap: 0.1, flue: 0.12, pipes: [[0.12, 0.45], [-0.12, 0.6]], pipeR: 0.025, underDeck: 0.055 } as const;
const BENCH = [1.2, 0.4, 0.42, 0.3] as const;
/** v1's bulb halo sprite is this wide (HALO) at 0.48 in sRGB; each of the two crossed quads adds, so each gets a little over half. */
const BULB_HALO = 0.45, BULB_HALO_STRENGTH = 0.34;
export const FEST = { sag: 0.025, sag0: 0.08, every: 0.5, bulb: 0.5, wire: 0.01, post: 0.09, arm: 0.5, bar: 0.04 };
const STORE = { post: 0.07, back: 1.95, fall: 0.2, inset: 0.05, sill: 0.15, sillT: 0.05, roofT: 0.04, over: [0.25, 0.1] } as const;
const LOGS = { r: 0.065, under: 0.3 };
/** The warm LED strips (a tub's walks, the firewood store's eave): v1's bar, and its pool of light with its strength in the part's colour. */
const LED = { w: 0.03, h: 0.02, pool: 1.1, poolY: 0.03, poolStrength: 0.4, store: [0.02, 0.03] as const };
/** A pool of light on the ground, `w` by `d`, its strength in the part's colour. */
const poolOf = (w: number, d: number): BufferGeometry => shade(new PlaneGeometry(w, d).rotateX(-Math.PI / 2), () => LED.poolStrength);
const CHARGER = { post: 1.2, w: 0.3, h: 0.45, d: 0.15 };
const BATTERY = [0.6, 1.0, 0.3] as const;

type Pt = readonly [number, number];
type Edge = { axis: 'x' | 'z'; lo: number; hi: number; at: number; inward: number };
type Side = 'n' | 'e' | 's' | 'w';
const OPPOSITE: Record<Side, Side> = { n: 's', s: 'n', e: 'w', w: 'e' };

const box = (w: number, h: number, d: number): BufferGeometry => new BoxGeometry(w, h, d);
const rect = (x0: number, z0: number, x1: number, z1: number): Pt[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
const isPair = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);

/** The octagon of a w x d tub: the corners cut by k, as for the narrower side. */
function octagon(w: number, d: number): Pt[] {
  const s = Math.min(w, d), k = (s - s / (1 + Math.SQRT2)) / 2, x = w / 2, z = d / 2;
  return [[-x + k, -z], [x - k, -z], [x, -z + k], [x, z - k], [x - k, z], [-x + k, z], [-x, z - k], [-x, -z + k]];
}

function edgeOf(e: Side, [x0, z0, x1, z1]: Rect2D): Edge {
  return {
    n: { axis: 'x', lo: x0, hi: x1, at: z0, inward: 1 }, s: { axis: 'x', lo: x0, hi: x1, at: z1, inward: -1 },
    w: { axis: 'z', lo: z0, hi: z1, at: x0, inward: 1 }, e: { axis: 'z', lo: z0, hi: z1, at: x1, inward: -1 },
  }[e] as Edge;
}

/** Vertical cladding round a ring from y0 to y1, with metre UVs running along the perimeter (u) and the height (v). */
function ringWall(pts: readonly Pt[], y0: number, y1: number): BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let perim = 0;
  pts.forEach(([ax, az], i) => {
    const [bx, bz] = pts[(i + 1) % pts.length]!, len = Math.hypot(bx - ax, bz - az), k = pos.length / 3;
    pos.push(ax, y0, az, ax, y1, az, bx, y1, bz, bx, y0, bz);
    uv.push(perim, y0, perim, y1, perim + len, y1, perim + len, y0);
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    perim += len;
  });
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** The instances as one geometry: the base shape at each matrix, shaded grey by its own tone. */
function instances(base: BufferGeometry, list: readonly { m: Matrix4; tone?: number }[]): BufferGeometry {
  const geos = list.map(({ m, tone }) => {
    const g = base.clone().applyMatrix4(m);
    return tone === undefined ? g : shade(g, () => tone);
  });
  base.dispose();
  return merge(geos);
}

interface FPost { it: FutureItem; dx: number; dz: number; h: number; at: Vec2; used: boolean }

export function buildFuture(ctx: BuildContext): Part[] {
  const items = (ctx.model.future?.items ?? []).filter((it) => it && Array.isArray(it.pos));
  const { parts, add: addPart } = sink('future');
  if (!items.length) return parts;
  // every part of an item carries the item's index in model.future.items, so a tap on it can name the item
  let current = -1;
  const add: typeof addPart = (p) => addPart(current < 0 ? p : { ...p, ref: { kind: 'feature', id: current } });
  const { roof, storeys } = ctx;
  const groundBand = bandOf(ctx, storeys.ground), topBand = Math.max(0, storeys.list.length - 1);
  const rooms = ctx.model.rooms ?? [];
  const inHouse = ([x, z]: Vec2): boolean =>
    rooms.some((r) => ctx.levelOf(r) === storeys.ground && r.floor !== 'paving' && r.rects.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1));

  // a body of the item: `m` is the item's frame on the plan, `local` the mesh's own matrix inside it
  type Opts = { band: number; edges?: boolean; decor?: boolean; cast?: boolean; tag?: string; season?: Season };
  const put = (it: FutureItem, m: Matrix4, band: number) => (role: MaterialRole, geo: BufferGeometry, local: Matrix4 | null, o: Omit<Opts, 'band'> = {}): void => {
    if (!geo.attributes.position || geo.attributes.position.count === 0) return;
    if (local) bakeChain(geo, m, local);
    else bakeChain(geo, m);
    add({
      role, geometry: geo, band, group: 'future', cast: o.cast ?? role !== 'glass', receive: true,
      edges: o.edges ? 'solid' : 'none', decor: o.decor ?? false, tag: o.tag ?? it.kind, ...(o.season && { season: o.season }),
    });
  };
  const at3 = (x: number, y: number, z: number): Matrix4 => matrixOf([x, y, z]);

  // the festoons' posts on the plan: a screen post within JOINT of one is that post, drawn once
  const fposts: FPost[] = items.filter((it) => it.kind === 'festoon')
    .flatMap((it) => (it.posts ?? []).map(([dx, dz, h]) => ({ it, dx, dz, h, at: turned(it, dx, dz), used: false })));

  function pv(it: FutureItem): void {
    if (typeof it.roof !== 'string' || !it.size || typeof it.panels !== 'number') return;
    const top = roof.top(it.roof);
    // an item off a hip or gable roof's faces is left out rather than tilted by a slope it does not lie on
    const plane = roof.planeAt(it.roof, it.pos[0], it.pos[1]);
    if (!plane && roof.faces(it.roof)) return;
    const [gx, gz] = plane ?? [top(1, 0) - top(0, 0), top(0, 1) - top(0, 0)];
    const tx = Math.atan(gx), tz = Math.atan(gz);
    const [w, d] = it.size, turnedItem = it.rot === 90 || it.rot === 270;
    // on a face the grid is laid out on the slope's true length and drawn back onto the plan
    const sx = plane ? Math.cos(tx) : 1, sz = plane ? Math.cos(tz) : 1;
    const [su, sv] = turnedItem ? [sz, sx] : [sx, sz];
    const n = [-Math.sin(tx), Math.cos(tx) * Math.cos(tz), -Math.sin(tz)] as const;
    const emit = put(it, new Matrix4(), topBand);
    panelGrid(w / su, d / sv, it.panels).forEach((p) => {
      const a = -(it.rot || 0) * D2R, ca = Math.cos(a), sa = Math.sin(a), u = p.u * su, v = p.v * sv;
      const x = it.pos[0] + u * ca + v * sa, z = it.pos[1] - u * sa + v * ca;
      const alongX = (p.long === PANEL[0]) !== turnedItem;
      const [pl, ps] = alongX ? [PANEL[0], PANEL[1]] : [PANEL[1], PANEL[0]];
      const px = x + n[0] * (PANEL_T / 2), py = top(x, z) + PANEL_LIFT + n[1] * (PANEL_T / 2), pz = z + n[2] * (PANEL_T / 2);
      const m = matrixOf([px, py, pz], [-tz, 0, tx]);
      emit('blackGlass', box(pl, PANEL_T, ps), m, { edges: true, tag: 'panel' });
      // the steel frame is a slightly wider, thinner box under the glass, so a rim of it shows
      emit('steel', box(pl + PANEL_RIM, PANEL_T - 0.012, ps + PANEL_RIM), m.clone().multiply(at3(0, -0.004, 0)), { edges: true, tag: 'rim' });
      // winter's snow lies on the glass, a little inside its edge, as v1's pv-snow does
      const lift = PANEL_T / 2 + PANEL_SNOW.t / 2 - 0.002;
      emit('snow', box(pl - PANEL_SNOW.inset, PANEL_SNOW.t, ps - PANEL_SNOW.inset), matrixOf([px + n[0] * lift, py + n[1] * lift, pz + n[2] * lift], [-tz, 0, tx]), { decor: true, cast: false, season: 'winter', tag: 'pv-snow' });
    });
  }

  function charger(e: ReturnType<typeof put>): void {
    e('steel', box(0.08, CHARGER.post, 0.08), at3(0, CHARGER.post / 2, 0), { edges: true });
    e('anthracite', box(CHARGER.w, CHARGER.h, CHARGER.d), at3(0, CHARGER.post - CHARGER.h / 2 + 0.1, -(0.04 + CHARGER.d / 2)), { edges: true });
    e('steel', new TorusGeometry(0.11, 0.015, 6, 20), at3(0, CHARGER.post - CHARGER.h + 0.05, -(0.04 + CHARGER.d + 0.02)), { edges: true, tag: 'coil' });
  }

  function battery(e: ReturnType<typeof put>): void {
    const [w, h, d] = BATTERY;
    e('cabinet', box(w, h, d), at3(0, h / 2, 0), { edges: true });
  }

  // a gable profile across x, extruded along z: the glass hull; the frame posts, eaves, ridge and rafters, on a timber sill
  function greenhouse(e: ReturnType<typeof put>, it: FutureItem): void {
    const [w, d] = it.size ?? SIZE.greenhouse;
    const prof: Pt[] = [[-w / 2, 0], [w / 2, 0], [w / 2, EAVES], [0, RIDGE], [-w / 2, EAVES]];
    const hull = new ExtrudeGeometry(new Shape(prof.map(([x, y]) => new Vector2(x, y))), { depth: d, bevelEnabled: false });
    hull.translate(0, 0, -d / 2);
    e('glass', hull, null, { edges: true });
    const extra = { decor: true };
    for (const x of [-w / 2, w / 2]) e('timber', box(SILL[1], SILL[0], d + SILL[1]), at3(x, SILL[0] / 2, 0), extra);
    for (const z of [-d / 2, d / 2]) e('timber', box(w, SILL[0], SILL[1]), at3(0, SILL[0] / 2, z), extra);
    for (const z of [-d / 2, 0, d / 2]) for (const x of [-w / 2, w / 2]) e('frame', box(BAR, EAVES, BAR), at3(x, EAVES / 2, z), extra);
    for (const x of [-w / 2, w / 2]) e('frame', box(BAR, BAR, d), at3(x, EAVES, 0), extra);
    e('frame', box(BAR, BAR, d), at3(0, RIDGE, 0), extra);
    const len = Math.hypot(w / 2, RIDGE - EAVES), slope = Math.atan2(RIDGE - EAVES, w / 2);
    for (const z of [-d / 2, d / 2]) for (const s of [-1, 1]) e('frame', box(len, BAR, BAR), matrixOf([(s * w) / 4, (EAVES + RIDGE) / 2, z], [0, 0, -s * slope]), extra);
  }

  // the round tub of staves and hoops, with its internal chimney and a step
  function roundTub(e: ReturnType<typeof put>, it: FutureItem): void {
    const r = (it.size ?? SIZE.tub)[0] / 2, foot = r * TUB.flare, rad = (y: number): number => foot + ((r - foot) * y) / TUB.h;
    const wall = [[foot, 0], [r, TUB.h], [r - TUB.wall, TUB.h], [foot - TUB.wall, TUB.floor]].map(([x, y]) => new Vector2(x, y));
    e('timber', new LatheGeometry(wall, 16), null, { edges: true, tag: 'staves' });
    TUB.hoops.forEach((y) => e('steel', new TorusGeometry(rad(y) + 0.01, 0.014, 4, 32), matrixOf([0, y, 0], [Math.PI / 2, 0, 0]), { edges: true, tag: 'hoop' }));
    e('water', new CircleGeometry(rad(TUB.water) - TUB.wall, 32), matrixOf([0, TUB.water, 0], [-Math.PI / 2, 0, 0]), { edges: true, tag: 'water' });
    // the stove sits inside at the back, its pipe standing above the rim
    const back = r - TUB.wall - TUB.pipe - 0.12;
    e('steel', new CylinderGeometry(TUB.pipe, TUB.pipe, TUB.chimney + TUB.h - TUB.water, 12), at3(0, (TUB.water + TUB.h + TUB.chimney) / 2, back), { edges: true, tag: 'chimney' });
    const [sw, sh, sd] = TUB.step;
    e('timber', box(sw, sh, sd), at3(0, sh / 2, -(foot + sd / 2 + 0.03)), { edges: true, tag: 'step' });
  }

  function octagonTub(e: ReturnType<typeof put>, it: FutureItem): void {
    const [w, d] = it.size ?? SIZE.tub, deck = it.deck;
    const [ox, oz] = deck && Array.isArray(deck.offset) ? deck.offset : [0, 0], H = { ...TUB_HEIGHTS, ...it.heights }, rimY = H.rim, y0 = deck ? OCT.bottom : 0;
    const outer = octagon(w, d), inner = octagon(w - 2 * OCT.wall, d - 2 * OCT.wall);
    // outer dark stained wood vertical staves + vertical corner trims
    e('tubWood', ringWall(outer, y0, rimY), null, { edges: true, tag: 'shell' });
    const trimY0 = deck ? H.deck : 0, trimH = rimY - trimY0;
    outer.forEach(([cx, cz]) => e('handle', box(0.032, trimH, 0.032), at3(cx, trimY0 + trimH / 2, cz), { decor: true, tag: 'corner' }));
    // the dark interior shell, the submerged bench and the floor
    e('tubLiner', slab(octagon(w - OCT.wall, d - OCT.wall), [inner], y0, rimY), null, { tag: 'liner' });
    const seatInner = octagon(Math.max(0.4, w - 2 * (OCT.wall + OCT.bench)), Math.max(0.4, d - 2 * (OCT.wall + OCT.bench)));
    const benchY = rimY - OCT.benchDrop, floorY = rimY - OCT.floorDrop;
    e('tubLiner', slab(inner, [seatInner], floorY, benchY), null, { tag: 'bench' });
    e('tubLiner', slab(inner, [], floorY - 0.04, floorY), null, { tag: 'floor' });
    // the rim lip
    e('tubLiner', slab(octagon(w + 2 * OCT.lip[0], d + 2 * OCT.lip[0]), [inner], rimY, rimY + OCT.lip[1]), null, { edges: true, tag: 'lip' });
    // a flat sheet inside the walls, its uv the plan position scaled and shifted
    const sheet = (sx: number, sz: number, shift: number): BufferGeometry => {
      const geo = flatShape(inner), p = geo.attributes.position!, uv = geo.attributes.uv!;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) * sx + shift, p.getZ(i) * sz + shift);
      return geo;
    };
    e('tubWater', sheet(1, 1, 0), at3(0, rimY - OCT.water, 0), { edges: true, cast: false, tag: 'water' });
    // the blue night glow of the water, a hair over it, its uv from wall to wall
    e('tubGlow', sheet(1 / (w - 2 * OCT.wall), 1 / (d - 2 * OCT.wall), 0.5), at3(0, rimY - OCT.water + 0.003, 0), { decor: true, cast: false, tag: 'glow' });
    // and the same light on the inner walls from the water up, nearly gone at the rim: two bands, as it falls off fast at first
    const inside = octagon(w - 2 * (OCT.wall + GLOW_IN), d - 2 * (OCT.wall + GLOW_IN)), low = rimY - OCT.water, high = rimY - GLOW_IN, mid = (low + high) / 2;
    const walls = centred(merge([ringWall(inside, low, mid), ringWall(inside, mid, high)]));
    e('tubGlow', shade(walls, (_x, y) => WALL_LIGHT[Math.round((2 * (y - low)) / (high - low))]!), null, { decor: true, cast: false, tag: 'glow-liner' });
    if (!deck) return;
    if (!isPair(deck.size) || !isPair(deck.offset)) return;
    const [dw, dd] = deck.size, rectD: Rect2D = [ox - dw / 2, oz - dd / 2, ox + dw / 2, oz + dd / 2];
    // shift deck and walk UVs by the item's position when unrotated so board seams align with the house decks
    const worldUv = (geo: BufferGeometry): BufferGeometry => {
      if ((it.rot || 0) === 0 && geo.attributes.uv) {
        const uv = geo.attributes.uv, [px, pz] = it.pos;
        for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) + px, uv.getY(k) + pz);
      }
      return geo;
    };
    e('deck', worldUv(slab(rect(...rectD), [outer], 0, H.deck)), null, { edges: true, tag: 'deck' });
    // each walk a slab at the house deck's height, a step up to the deck where one meets it; the later of two overlapping walks stands a hair higher
    (it.walks ?? []).forEach(([x0, z0, x1, z1], i) => {
      const top = DECK.walk + i * DECK.nudge;
      e('deck', worldUv(slab(rect(x0, z0, x1, z1), [], 0, top)), null, { edges: true, tag: 'walk' });
      const [dx0, dz0, dx1, dz1] = rectD, near = (a: number, b: number): boolean => Math.abs(a - b) < 0.01;
      const lapX = Math.min(x1, dx1) - Math.max(x0, dx0), lapZ = Math.min(z1, dz1) - Math.max(z0, dz0), sh = (H.deck + DECK.walk) / 2;
      const step = (cx: number, cz: number, sx: number, sz: number): void => e('deck', worldUv(slab(rect(cx - sx / 2, cz - sz / 2, cx + sx / 2, cz + sz / 2), [], 0, sh)), null, { edges: true, tag: 'step' });
      if (lapZ > 0 && near(x1, dx0)) step(x1 - DECK.step / 2, (Math.max(z0, dz0) + Math.min(z1, dz1)) / 2, DECK.step, lapZ);
      if (lapZ > 0 && near(x0, dx1)) step(x0 + DECK.step / 2, (Math.max(z0, dz0) + Math.min(z1, dz1)) / 2, DECK.step, lapZ);
      if (lapX > 0 && near(z1, dz0)) step((Math.max(x0, dx0) + Math.min(x1, dx1)) / 2, z1 - DECK.step / 2, lapX, DECK.step);
      if (lapX > 0 && near(z0, dz1)) step((Math.max(x0, dx0) + Math.min(x1, dx1)) / 2, z0 + DECK.step / 2, lapX, DECK.step);
    });
    // an LED strip under both long edges of each walk in walk_leds, and a narrow pool of light beside it (v1 strips)
    (it.walk_leds ?? []).filter((i) => it.walks?.[i]).forEach((i) => {
      const [x0, z0, x1, z1] = it.walks![i]!, alongX = x1 - x0 >= z1 - z0, len = alongX ? x1 - x0 : z1 - z0, mid = alongX ? (x0 + x1) / 2 : (z0 + z1) / 2;
      // a point in (along, across) as plan x and z
      const xz = (along: number, across: number): [number, number] => (alongX ? [along, across] : [across, along]);
      ([-1, 1] as const).forEach((side) => {
        // on the slab's face, just outside its long edge; the pool's middle is a little under half its width out from it
        const edge = alongX ? (side < 0 ? z0 : z1) : (side < 0 ? x0 : x1), inset = edge + side * (LED.w / 2 + 0.002), out = edge + (side * LED.pool) / 2.2;
        const [bx, bz] = xz(len, LED.w), [lx, lz] = xz(mid, inset), [pw, pd] = xz(len + 0.6, LED.pool), [px, pz] = xz(mid, out);
        e('glow', centred(box(bx, LED.h, bz)), at3(lx, DECK.walk - 0.025, lz), { decor: true, cast: false, tag: 'led' });
        e('halo', poolOf(pw, pd), at3(px, LED.poolY, pz), { decor: true, cast: false, tag: 'pool' });
      });
    });
    // a point of an edge's frame: along it, and out from the deck's edge (negative is inside)
    const put2 = (E: Edge, along: number, out: number): Pt => (E.axis === 'x' ? [along, E.at - E.inward * out] : [E.at - E.inward * out, along]);
    const stoveEdge = it.stove ? edgeOf(it.stove, rectD) : null, stoveAt = 0; // centred on the tub
    const bar = (E: Edge, along: number, out: number, len: number, h: number, thick: number, y: number): void => {
      const sx = E.axis === 'x' ? len : thick, sz = E.axis === 'x' ? thick : len, [x, z] = put2(E, along, out);
      e('anthracite', box(sx, h, sz), at3(x, y, z), { tag: 'rail' });
    };
    const posts = new Set<string>();
    (it.screens ?? []).forEach((side) => {
      const E = edgeOf(side, rectD), lo = E.lo + SCREEN.inset, hi = E.hi - SCREEN.inset, top = H.screen, line0 = -SCREEN.inset;
      // posts at the ends and every 1.2 m; one under a festoon post is that post, as tall as it
      const along: number[] = [];
      for (let a = lo; a < hi - 0.3; a += SCREEN.every) along.push(a);
      along.push(hi);
      along.forEach((a) => {
        const [x, z] = put2(E, a, line0), key = `${x.toFixed(2)},${z.toFixed(2)}`, p = turned(it, x, z);
        const shared = fposts.find((f) => Math.hypot(f.at[0] - p[0], f.at[1] - p[1]) <= SCREEN.joint);
        if (shared) shared.used = true;
        const h = shared ? Math.max(shared.h, top) : top;
        // two screens meeting at a corner share the post there
        if (posts.has(key)) return;
        posts.add(key);
        e('anthracite', box(SCREEN.post, h, SCREEN.post), at3(x, h / 2, z), { tag: 'post' });
      });
      const hasPanel = stoveEdge !== null && side === it.stove;
      const flat = it.boards === 'flat';
      const gap = hasPanel && !flat ? [stoveAt - SCREEN.panel / 2, stoveAt + SCREEN.panel / 2] as const : null;
      bar(E, (lo + hi) / 2, line0, hi - lo + SCREEN.post, SCREEN.rail[1], SCREEN.rail[0], top - SCREEN.rail[1] / 2);
      if (hasPanel) bar(E, flat ? (lo + hi) / 2 : stoveAt, flat ? line0 + SCREEN.cover : line0, flat ? hi - lo + SCREEN.post : SCREEN.panel, H.screen - H.deck - SCREEN.rail[1], 0.02, (H.deck + H.screen - SCREEN.rail[1]) / 2);
      // the boards, flat or 45 degrees about the vertical, as one geometry per run
      const bh = H.screen - H.deck - SCREEN.rail[1], list: { m: Matrix4 }[] = [];
      for (let a = lo; a <= hi + 1e-9; a += flat ? SCREEN.flat : SCREEN.pitch) {
        if (gap && a >= gap[0] && a <= gap[1]) continue;
        const [x, z] = put2(E, a, line0);
        list.push({ m: matrixOf([x, H.deck + bh / 2, z], [0, flat ? (E.axis === 'x' ? 0 : Math.PI / 2) : Math.PI / 4, 0]) });
      }
      e('anthracite', instances(box(SCREEN.board[0], bh, SCREEN.board[1]), list), null, { tag: 'boards' });
    });
    if (stoveEdge) {
      const E = stoveEdge, [sw, sd, sh] = STOVE.size, near = STOVE.out, mid = near + sd / 2;
      const padTop = STOVE.pad[2], [pw, pd] = STOVE.pad;
      const flat = (role: MaterialRole, len: number, depth: number, h: number, along: number, out: number, y: number, tag: string): void => {
        const [x, z] = put2(E, along, out);
        e(role, box(E.axis === 'x' ? len : depth, h, E.axis === 'x' ? depth : len), at3(x, y, z), { edges: true, tag });
      };
      flat('paving', pw, pd, padTop, stoveAt, near - 0.05 + pd / 2, padTop / 2, 'pad');
      flat('anthracite', sw, sd, sh, stoveAt, mid, padTop + sh / 2, 'stove');
      const [fx, fz] = put2(E, stoveAt, near + STOVE.flue), top = H.chimney, capY = top - STOVE.cap;
      e('steel', new CylinderGeometry(STOVE.pipe, STOVE.pipe, capY - padTop - sh, 14), at3(fx, (capY + padTop + sh) / 2, fz), { edges: true, tag: 'chimney' });
      e('steel', new ConeGeometry(STOVE.pipe * 1.8, STOVE.cap, 14), at3(fx, capY + STOVE.cap / 2, fz), { edges: true, tag: 'cap' });
      // two pipes from the stove's near face through the screen to the tub, under the boards of a deck too high for them to cross
      const tubEdge = { n: -d / 2, s: d / 2, w: -w / 2, e: w / 2 }[it.stove as Side], length = Math.abs(tubEdge - E.at) + near;
      const sunk = H.deck > STOVE.pipes[0][1] - STOVE.pipeR ? Math.min(0, H.deck - STOVE.underDeck - STOVE.pipes[1][1]) : 0;
      STOVE.pipes.forEach(([off, y]) => {
        const [px, pz] = put2(E, stoveAt + off, near - length / 2);
        e('steel', new CylinderGeometry(STOVE.pipeR, STOVE.pipeR, length, 8), matrixOf([px, y + sunk, pz], [E.axis === 'x' ? Math.PI / 2 : 0, 0, E.axis === 'x' ? 0 : Math.PI / 2]), { edges: true, tag: 'pipe' });
      });
      // a bench on the deck against the opposite edge, at its low end
      if (it.bench === false) return;
      const F = edgeOf(OPPOSITE[it.stove as Side], rectD), [bl, bd, bh2, off] = BENCH, a0 = F.lo + off + bl / 2;
      const [bx, bz] = put2(F, a0, -bd / 2);
      e('deck', box(F.axis === 'x' ? bl : bd, bh2, F.axis === 'x' ? bd : bl), at3(bx, H.deck + bh2 / 2, bz), { edges: true, tag: 'bench' });
    }
  }

  // a firewood store (front to -z, its back edge against what it leans on): a sill on bearers, posts at the front corners and middle
  // and the back corners, a lean-to roof overhanging the front and the ends, and the logs as two geometries
  function woodstore(e: ReturnType<typeof put>, it: FutureItem): void {
    // a size under the posts' and the logs' margins would break the shape: drawn at least this big
    const [w, d] = (it.size ?? SIZE.woodstore).map((v, i) => Math.max(v, [0.4, 0.3][i]!)) as [number, number], z0 = -d / 2, z1 = d / 2;
    const fz = z0 + STORE.inset, bz = z1 - STORE.inset, back = it.height ?? STORE.back, front = back - STORE.fall, slope = STORE.fall / (bz - fz), ang = Math.atan(slope);
    const zA = z0 - STORE.over[0], cz = (zA + z1) / 2, len = (z1 - zA) / Math.cos(ang), height = (z: number): number => front + (z - fz) * slope;
    e('anthracite', box(w + 2 * STORE.over[1], STORE.roofT, len), matrixOf([0, height(cz) + STORE.roofT / (2 * Math.cos(ang)), cz], [-ang, 0, 0]), { edges: true, tag: 'roof' });
    const post = (x: number, z: number, h: number): void => e('timber', box(STORE.post, h, STORE.post), at3(x, h / 2, z), { tag: 'post' });
    const px = w / 2 - STORE.post / 2;
    [-px, 0, px].forEach((x) => post(x, fz, front));
    [-px, px].forEach((x) => post(x, bz, back));
    e('timber', box(w, STORE.sillT, d), at3(0, STORE.sill - STORE.sillT / 2, 0), { tag: 'sill' });
    [-w / 2 + 0.1, 0, w / 2 - 0.1].forEach((x) => e('timber', box(0.08, STORE.sill - STORE.sillT, d - 0.1), at3(x, (STORE.sill - STORE.sillT) / 2, 0), { tag: 'bearer' }));
    // the logs: rows of them lengthwise, every other row half a log along, lengths and radii jittered
    const rand = seeded(`woodstore-${it.id}`), xLo = -px + STORE.post / 2, xHi = px - STORE.post / 2, step = LOGS.r * 2, rows: [number, number][] = [];
    for (let k = 0, y = STORE.sill + LOGS.r; y + LOGS.r <= front - LOGS.under; k++, y += step * 0.9) {
      for (let x = xLo + LOGS.r + (k % 2) * LOGS.r; x + LOGS.r <= xHi + 1e-9; x += step) rows.push([x, y]);
    }
    const base = d - 0.14, sides: { m: Matrix4; tone: number }[] = [], ends: { m: Matrix4; tone: number }[] = [];
    rows.forEach(([x, y]) => {
      const r = LOGS.r * (0.85 + 0.3 * rand()), l = base * (0.85 + 0.15 * rand()), face = z0 + 0.06 + 0.04 * rand();
      const jx = x + (rand() - 0.5) * 0.006;
      sides.push({ m: matrixOf([jx, y, face + l / 2], [0, 0, 0], [r, r, l]), tone: 0.8 + 0.35 * rand() });
      ends.push({ m: matrixOf([jx, y, face - 0.002], [0, 0, 0], [r, r, 1]), tone: 0.85 + 0.3 * rand() });
    });
    if (!rows.length) return;
    // the LED strip under the roof's front edge, its halo and its pool on the ground (v1: only the lit styles draw it)
    const ly = height(zA) - 0.03, lz = zA + 0.06;
    e('glow', centred(box(w - 0.3, LED.store[0], LED.store[1])), at3(0, ly, lz), { decor: true, cast: false, tag: 'led' });
    e('bulbHalo', shade(quads([[0, ly - 0.05, lz]], BULB_HALO), () => BULB_HALO_STRENGTH), null, { decor: true, cast: false, tag: 'bulb-halo' });
    e('halo', poolOf(w + 0.4, 1.2), at3(0, LED.poolY, zA - 0.35), { decor: true, cast: false, tag: 'pool' });
    e('timber', instances(new CylinderGeometry(1, 1, 1, 10).rotateX(Math.PI / 2), sides), null, { tag: 'logs' });
    e('timber', instances(new CircleGeometry(1, 10).rotateY(Math.PI), ends), null, { tag: 'logs' });
  }

  function festoon(e: ReturnType<typeof put>, it: FutureItem): void {
    const path = it.path ?? [];
    if (path.length < 2) return;
    const P = path.map(([x, y, z]) => new Vector3(x, y, z));
    const bulbs: [number, number, number][] = [];
    for (let i = 0; i + 1 < P.length; i++) {
      const a = P[i]!, b = P[i + 1]!, span = a.distanceTo(b), sag = FEST.sag * span + FEST.sag0;
      const c = a.clone().add(b).multiplyScalar(0.5);
      c.y -= 2 * sag; // a quadratic Bezier's middle is the control point's half way down
      e('handle', new TubeGeometry(new QuadraticBezierCurve3(a, c, b), 16, FEST.wire, 4), null, { edges: true, cast: false, tag: 'wire' });
      // a warm bulb every FEST.bulb metres along the wire, merged into one glow part
      const wire = new QuadraticBezierCurve3(a, c, b), n = Math.max(1, Math.round(span / FEST.bulb));
      for (let k = i === 0 ? 0 : 1; k <= n; k++) {
        const p = wire.getPointAt(k / n);
        e('glow', centred(new SphereGeometry(0.035, 6, 4)), at3(p.x, p.y - 0.035, p.z), { decor: true, cast: false, tag: 'bulb' });
        bulbs.push([p.x, p.y - 0.035, p.z]);
      }
    }
    // v1 gave every bulb a halo sprite; two crossed quads show it from the side too
    if (bulbs.length) e('bulbHalo', shade(quads(bulbs, BULB_HALO), () => BULB_HALO_STRENGTH), null, { decor: true, cast: false, tag: 'bulb-halo' });
    // a path point within ARM of a post hangs from a short arm from the post's top
    (it.posts ?? []).forEach(([px, pz, h]) => {
      P.filter((p) => Math.hypot(p.x - px, p.z - pz) <= FEST.arm).forEach((p) => {
        const top = new Vector3(px, h, pz), len = top.distanceTo(p);
        if (len < 1e-3) return;
        const mid = top.clone().add(p).multiplyScalar(0.5), q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), p.clone().sub(top).normalize());
        e('handle', box(FEST.bar, FEST.bar, len), matrixQ([mid.x, mid.y, mid.z], q), { edges: true, tag: 'arm' });
      });
    });
    fposts.filter((p) => p.it === it && !p.used).forEach((p) => e('anthracite', box(FEST.post, p.h, FEST.post), at3(p.dx, p.h / 2, p.dz), { edges: true, tag: 'post' }));
  }

  // the tubs first, so a festoon knows which of its posts a screen already stands on
  [...items.filter((it) => it.kind !== 'festoon'), ...items.filter((it) => it.kind === 'festoon')].forEach((it) => {
    current = (ctx.model.future?.items ?? []).indexOf(it);
    if (it.kind === 'pv') return pv(it);
    // rot turns the item's front from the street side (-z) towards +x
    const frame = matrixOf([it.pos[0], 0, it.pos[1]], [0, -(it.rot || 0) * D2R, 0]);
    const e = put(it, frame, inHouse(it.pos) ? groundBand : -1);
    switch (it.kind) {
      case 'charger': return charger(e);
      case 'battery': return battery(e);
      case 'greenhouse': return greenhouse(e, it);
      case 'woodstore': return woodstore(e, it);
      case 'tub': return it.shape === 'octagon' ? octagonTub(e, it) : roundTub(e, it);
      case 'festoon': return festoon(e, it);
      default:
    }
  });
  return parts;
}

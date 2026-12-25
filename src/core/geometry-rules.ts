// The cross-field rules of scripts/house3d_model.py's validate() that a schema cannot say and that
// are cheap to state: ranges between two numbers (a rect's corners, a y pair, a wall's top over its
// floor), a point inside the lot, an outline that does not cross itself, and the references between
// layers (a device's room, a PV item's roof), unique prop and tree ids, a door's glass strip, a
// wall-hung item over its floor, a post's braces, gates that share a stretch of their line, the
// winter layer's icicles and Christmas trees and the surroundings' outline areas. The Python
// validator was the reference; what is not ported is listed in the CLI's mutation test.
import { TUB_HEIGHTS } from './future.js';
import { isObj, isRect, list } from './rule-util.js';
import type { Obj } from './rule-util.js';
import { storeyOfItem, storeysOf } from './storeys.js';
import type { HouseModel } from './types.js';
import { isNum, isPoint } from './util.js';

/** How far a door's glass strip stays inside its opening on each side (house3d_model.DOOR_GLASS_MARGIN). */
const DOOR_GLASS_MARGIN = 0.2;
const WALL_HUNG = ['mirror', 'picture'];

export type Report = (path: string, message: string) => void;

const yPair = (v: unknown): boolean => isPoint(v) && (v[0] ?? 0) < (v[1] ?? 0);
type P = readonly number[];

/** An outline's polygon area (shoelace), m2. */
function area(ring: readonly P[]): number {
  return Math.abs(ring.reduce((s, [x0 = 0, z0 = 0], i) => { const [x1 = 0, z1 = 0] = ring[(i + 1) % ring.length] as P; return s + (x0 * z1 - x1 * z0); }, 0)) / 2;
}

const cross = (o: P, a: P, b: P): number => ((a[0] ?? 0) - (o[0] ?? 0)) * ((b[1] ?? 0) - (o[1] ?? 0)) - ((a[1] ?? 0) - (o[1] ?? 0)) * ((b[0] ?? 0) - (o[0] ?? 0));

/** Whether segment p-q meets segment a-b, touching counts. */
function segmentsCross(p: P, q: P, a: P, b: P): boolean {
  const d1 = cross(a, b, p), d2 = cross(a, b, q), d3 = cross(p, q, a), d4 = cross(p, q, b);
  if ((d1 > 0) !== (d2 > 0) || d1 === 0 || d2 === 0) {
    if ((d3 > 0) !== (d4 > 0) || d3 === 0 || d4 === 0) {
      return Math.min(p[0] ?? 0, q[0] ?? 0) <= Math.max(a[0] ?? 0, b[0] ?? 0) && Math.min(a[0] ?? 0, b[0] ?? 0) <= Math.max(p[0] ?? 0, q[0] ?? 0)
        && Math.min(p[1] ?? 0, q[1] ?? 0) <= Math.max(a[1] ?? 0, b[1] ?? 0) && Math.min(a[1] ?? 0, b[1] ?? 0) <= Math.max(p[1] ?? 0, q[1] ?? 0);
    }
  }
  return false;
}

/** The first pair of non-adjacent edges of a closed ring that meet, or null. */
function crossing(ring: readonly P[]): [number, number] | null {
  const n = ring.length, edge = (i: number): [P, P] => [ring[i] as P, ring[(i + 1) % n] as P];
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if ((i !== 0 || j !== n - 1) && segmentsCross(...edge(i), ...edge(j))) return [i, j];
    }
  }
  return null;
}

/** Whether a plan point is inside a closed ring (even-odd rule). */
function inside([x, z]: P, ring: readonly P[]): boolean {
  let inn = false;
  ring.forEach((a, i) => {
    const [x0 = 0, z0 = 0] = a, [x1 = 0, z1 = 0] = ring[(i + 1) % ring.length] as P;
    if ((z0 > (z ?? 0)) !== (z1 > (z ?? 0)) && (x ?? 0) < x0 + (((z ?? 0) - z0) * (x1 - x0)) / (z1 - z0)) inn = !inn;
  });
  return inn;
}

const same = (a: P, b: P): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/** The site's lot when it is valid (three or more [x, z] points), else null. */
function lotOf(site: Obj): P[] | null {
  const lot = site.lot;
  return Array.isArray(lot) && lot.length >= 3 && lot.every((p) => isPoint(p)) ? (lot) : null;
}

export interface Context {
  /** Each storey's floor height, [0] when the levels are not usable. */
  floors: readonly number[];
  ground: number;
  /** The roofs by id, and the height of one at a plan point when it can be read. */
  roofs: Obj;
  roofHeight: (id: string, x: number, z: number) => number | null;
}

export function geometryRules(model: Obj, ctx: Context, bad: Report): void {
  const { floors, ground, roofs } = ctx;
  // Python's rect(): a missing or malformed one is a problem too
  const rect = (path: string, v: unknown): void => {
    if (!isRect(v)) bad(path, `rect ${JSON.stringify(v)} is not [x0, z0, x1, z1] with x0 < x1 and z0 < z1`);
  };
  const levelIndex = (item: Obj): number => {
    const lv = item.level ?? ground;
    return Number.isInteger(lv) && (lv as number) >= 0 && (lv as number) < floors.length ? (lv as number) : 0;
  };
  const site = isObj(model.site) ? model.site : {};
  const lot = lotOf(site);
  // Python's item_level reads the storeys; a model too broken to give them places every item on the ground storey
  let storeys: ReturnType<typeof storeysOf> | null = null;
  try {
    storeys = storeysOf(model as unknown as HouseModel);
  } catch {
    // as Python's falls back
  }

  list(model.furniture).forEach((f, i) => {
    if (!isObj(f)) return;
    const p = `/furniture/${i}`;
    if (WALL_HUNG.includes(f.kind as string) && yPair(f.y)) {
      // Python's item_level: its level, else the room under it, else the highest floor at or below y0
      let lv = ground;
      try {
        if (storeys) lv = storeyOfItem(model, storeys, f);
      } catch {
        // an item too broken to place reads as on the ground storey, as Python's falls back
      }
      const floor = floors[lv] ?? floors[ground] ?? 0;
      if (((f.y as number[])[0] ?? 0) <= floor) bad(`${p}/y`, `a ${String(f.kind)} hangs on the wall, its y0 above its floor ${floor}`);
    }
    if (!('rect' in f) && !(isPoint(f.circle, 3) && (f.circle[2] ?? 0) > 0)) bad(p, 'needs rect [x0, z0, x1, z1] or circle [x, z, r]');
    if (['base_units', 'wall_units', 'tall_units', 'vanity'].includes(f.kind as string) && (f.along === 'x' || f.along === 'z') && isRect(f.rect) && Array.isArray(f.fronts) && f.fronts.length) {
      // a run of units: its fronts fill its size on that axis
      const widths = f.fronts.map((fr) => (Array.isArray(fr) && fr.length === 2 && isNum(fr[1]) && fr[1] > 0 ? fr[1] : null));
      if (widths.every((w) => w !== null)) {
        const axis = f.along === 'x' ? 0 : 1, size = f.rect[axis + 2]! - f.rect[axis];
        const total = (widths).reduce((a, b) => a + b, 0);
        if (Math.abs(total - size) > 0.01 + 1e-9) bad(`${p}/fronts`, `fronts sum to ${total.toFixed(3)} m, the item is ${size.toFixed(3)} m on ${f.along}`);
      }
    }
    if (!yPair(f.y)) bad(`${p}/y`, 'y must be [y0, y1] with y0 < y1');
    else if ((f.y as number[])[0] as number < (floors[0] ?? 0) - 1e-6) bad(`${p}/y`, `y0 ${String((f.y as number[])[0])} is below the lowest floor ${String(floors[0])}`);
  });

  list(model.walls).forEach((w, i) => {
    if (!isObj(w)) return;
    list(w.openings).forEach((o, j) => {
      if (!isObj(o) || !isNum(o.c) || !isNum(o.w) || !('glass' in o || 'glass_c' in o)) return;
      const g = o.glass, gc = 'glass_c' in o ? o.glass_c : o.c;
      const ok = o.kind === 'door' && isNum(g) && isNum(gc) && g > 0 && Math.abs(gc - o.c) + g / 2 <= o.w / 2 - DOOR_GLASS_MARGIN + 1e-9;
      if (!ok) bad(`/walls/${i}/openings/${j}/glass`, `glass is a door's strip, wider than 0 and at least ${DOOR_GLASS_MARGIN} inside the opening on each side, at glass_c if given`);
    });
    if (!isPoint(w.a) || !isPoint(w.b)) return;
    const floor = floors[levelIndex(w)] ?? 0, top = w.top;
    if (isNum(top)) {
      if (top <= floor) bad(`/walls/${i}/top`, `top ${top} is not above its level's floor ${floor}`);
    } else if (typeof top === 'string' && Object.hasOwn(roofs, top)) {
      const [ax = 0, az = 0] = w.a, [bx = 0, bz = 0] = w.b;
      const ha = ctx.roofHeight(top, ax, az), hb = ctx.roofHeight(top, bx, bz);
      if (ha !== null && hb !== null && Math.min(ha, hb) <= floor) bad(`/walls/${i}/top`, `roof ${top} runs below its level's floor ${floor}`);
    }
  });

  list(model.chimneys).forEach((c, i) => {
    if (!isObj(c)) return;
    const floor = floors[levelIndex(c)] ?? 0;
    if (!isNum(c.top) || c.top < floor + 0.5) bad(`/chimneys/${i}/top`, `top ${JSON.stringify(c.top)} is not 0.5 or more above its floor ${floor}`);
  });

  // an item is a rect [x0, z0, x1, z1] or an outline [[x, z], ...]
  for (const key of ['decks', 'paving']) {
    list(site[key]).forEach((v, i) => {
      const path = `/site/${key}/${i}`;
      if (!(Array.isArray(v) && v.length > 0 && Array.isArray(v[0]))) return rect(path, v);
      if (!(v.length >= 3 && v.every((p) => isPoint(p)))) return;
      const ring = v as P[];
      if (area(ring) < 1) bad(path, `outline area ${area(ring).toFixed(2)} m2 is under 1 m2`);
      else if (ring.some((p, k) => same(p, ring[(k + 1) % ring.length] as P))) bad(path, 'outline repeats a point (it closes by itself, do not repeat the first point)');
      else {
        const c = crossing(ring);
        if (c) bad(path, `outline edges ${c[0]} and ${c[1]} cross`);
      }
    });
  }
  if ('porch' in site) rect('/site/porch', site.porch);
  for (const key of ['sandpit', 'swing', 'pergola', 'trampoline']) {
    const v = site[key];
    if (isObj(v)) rect(`/site/${key}/rect`, v.rect);
  }
  list(site.planters).forEach((p, i) => {
    if (!isObj(p)) return;
    rect(`/site/planters/${i}/rect`, p.rect);
    if (!yPair(p.y)) bad(`/site/planters/${i}/y`, 'y must be [y0, y1] with y0 < y1');
  });
  list(site.steps).forEach((s, i) => isObj(s) && rect(`/site/steps/${i}/rect`, s.rect));
  list(site.outdoor_units).forEach((u, i) => {
    if (!isObj(u)) return;
    rect(`/site/outdoor_units/${i}/rect`, u.rect);
    if (!yPair(u.y)) bad(`/site/outdoor_units/${i}/y`, 'y must be [y0, y1] with y0 < y1');
  });
  const gr = site.garage_roof;
  if (isObj(gr)) {
    if ('rect' in gr && !('rects' in gr)) rect('/site/garage_roof/rect', gr.rect);
    else if ('rects' in gr && !('rect' in gr) && Array.isArray(gr.rects)) gr.rects.forEach((q, i) => rect(`/site/garage_roof/rects/${i}`, q));
    if (!yPair(gr.y)) bad('/site/garage_roof/y', 'y must be [y0, y1] with y0 < y1');
  }

  for (const key of ['props', 'trees']) {
    const seen = new Set<string>();
    list(site[key]).forEach((v, i) => {
      if (!isObj(v) || typeof v.id !== 'string') return;
      if (seen.has(v.id)) bad(`/site/${key}/${i}/id`, `id ${JSON.stringify(v.id)} is not unique`);
      seen.add(v.id);
    });
  }
  list(site.posts).forEach((po, i) => {
    if (!isObj(po)) return;
    const braces = po.braces ?? [];
    if (!(Array.isArray(braces) && braces.every((d) => isPoint(d) && Math.hypot(d[0] ?? 0, d[1] ?? 0) > 0))) bad(`/site/posts/${i}/braces`, 'braces must be a list of [dx, dz] directions');
  });
  // two gates on one line may share a post, not a stretch of the line
  const gates = list(site.gates).map((g, i) => [i, g] as const).filter((e): e is readonly [number, Obj & { a: number[]; b: number[] }] => isObj(e[1]) && isPoint(e[1].a) && isPoint(e[1].b));
  gates.forEach(([i, g], k) => {
    const [ax = 0, az = 0] = g.a, [bx = 0, bz = 0] = g.b;
    const w = Math.hypot(bx - ax, bz - az);
    if (!(w > 0)) return;
    const ux = (bx - ax) / w, uz = (bz - az) / w;
    const off = (p: number[]): number => Math.abs((bx - ax) * ((p[1] ?? 0) - az) - (bz - az) * ((p[0] ?? 0) - ax)) / w;
    for (const [j, h] of gates.slice(k + 1)) {
      if (off(h.a) > 0.01 || off(h.b) > 0.01) continue;
      const [lo = 0, hi = 0] = [h.a, h.b].map((p) => ((p[0] ?? 0) - ax) * ux + ((p[1] ?? 0) - az) * uz).sort((x, y) => x - y);
      if (Math.min(w, hi) - Math.max(0, lo) > 1e-6) bad(`/site/gates/${j}`, `site.gates[${i}] and site.gates[${j}] overlap along their line`);
    }
  });
  // the winter layer's lights: icicle paths above the ground and trees on the lot, a tree's base no wider than it is tall
  const festive = isObj(site.festive) ? site.festive : {};
  list(festive.icicles).forEach((ic, i) => {
    if (!isObj(ic) || !Array.isArray(ic.path) || ic.path.length < 2 || !ic.path.every((p) => isPoint(p, 3))) return;
    for (const pt of ic.path) {
      if ((pt[1] ?? 0) <= 0) return bad(`/site/festive/icicles/${i}/path`, "a point's y is not above 0");
      if (lot && !inside([pt[0] ?? 0, pt[2] ?? 0], lot)) return bad(`/site/festive/icicles/${i}/path`, 'a point is outside the lot');
    }
  });
  list(festive.christmas_trees).forEach((t, i) => {
    if (!isObj(t)) return;
    const p = `/site/festive/christmas_trees/${i}`;
    if (isPoint(t.pos, 2) && lot && !inside(t.pos, lot)) bad(`${p}/pos`, 'pos is outside the lot');
    if (!(isNum(t.height) && t.height >= 0.5 && t.height <= 4)) bad(`${p}/height`, 'height must be from 0.5 to 4');
    else if (!(isNum(t.base) && t.base > 0 && t.base <= t.height)) bad(`${p}/base`, 'base must be above 0 and at most the height');
  });
  const sur = isObj(model.surroundings) ? model.surroundings : {};
  for (const key of ['buildings', 'roads']) {
    list(sur[key]).forEach((b, i) => {
      if (!isObj(b) || !Array.isArray(b.outline) || b.outline.length < 3 || !b.outline.every((p) => isPoint(p))) return;
      const a = area(b.outline);
      if (a < 1) bad(`/surroundings/${key}/${i}/outline`, `area ${a.toFixed(2)} m2 is under 1 m2`);
    });
  }

  if (lot) {
    list(site.lights).forEach((li, i) => {
      if (isObj(li) && isPoint(li.pos, 3) && !inside([li.pos[0] ?? 0, li.pos[2] ?? 0], lot)) bad(`/site/lights/${i}/pos`, 'pos is outside the lot');
    });
    list(site.props).forEach((pr, i) => {
      if (isObj(pr) && isPoint(pr.at) && !inside(pr.at, lot)) bad(`/site/props/${i}/at`, 'at is outside the lot');
    });
    list(site.posts).forEach((po, i) => {
      if (isObj(po) && isPoint(po.at) && !inside(po.at, lot)) bad(`/site/posts/${i}/at`, 'at is outside the lot');
    });
  }

  // the references between layers
  const rooms = list(model.rooms).filter(isObj);
  const known = new Set(rooms.map((r) => r.id));
  if (known.has('oues')) bad('/rooms', "'oues' is reserved for outdoor devices");
  if (isObj(model.room_names)) for (const rid of Object.keys(model.room_names)) if (!known.has(rid)) bad(`/room_names/${rid}`, `${JSON.stringify(rid)} is not a room`);
  list(model.devices).forEach((d, i) => {
    if (isObj(d) && d.room !== 'oues' && !known.has(d.room)) bad(`/devices/${i}/room`, `room ${JSON.stringify(d.room)} does not exist`);
  });
  if (isObj(model.car) && !(typeof model.car.room === 'string' && known.has(model.car.room))) bad('/car/room', `room ${JSON.stringify(model.car.room)} does not exist`);
  const show = isObj(model.showcase) ? model.showcase : {};
  if (isObj(show.rooms)) for (const rid of Object.keys(show.rooms)) if (!known.has(rid)) bad(`/showcase/rooms/${rid}`, `${JSON.stringify(rid)} is not a room`);

  // the future items: where they stand and what a PV item lies on
  const fut = isObj(model.future) ? model.future : null;
  if (fut) {
    let ring: P[] | null = lot;
    if (!ring) {
      const ends = list(model.walls).flatMap((w) => (isObj(w) ? [w.a, w.b] : [])).filter((p): p is number[] => isPoint(p));
      if (ends.length) {
        const xs = ends.map((p) => p[0] as number), zs = ends.map((p) => p[1] as number);
        const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
        ring = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
      }
    }
    list(fut.items).forEach((it, i) => {
      if (!isObj(it)) return;
      const p = `/future/items/${i}`;
      if (isPoint(it.pos) && ring && !inside(it.pos, ring)) bad(`${p}/pos`, 'pos is outside the lot');
      const sized = isPoint(it.size) && Math.min(...it.size) > 0;
      if (('size' in it || it.kind === 'pv') && !sized && it.kind !== 'festoon') bad(`${p}/size`, 'size must be [w, d], both positive');
      if (it.kind === 'tub' && isObj(it.heights)) {
        const { rim = TUB_HEIGHTS.rim, deck = TUB_HEIGHTS.deck, screen = TUB_HEIGHTS.screen } = it.heights as Partial<typeof TUB_HEIGHTS>;
        if (isObj(it.deck) && !(deck < rim && deck < screen - 0.1)) bad(`${p}/heights`, 'the deck must be lower than the rim, and than the screens by over 0.1 m');
      }
      if (it.kind === 'pv') {
        const roof = typeof it.roof === 'string' && Object.hasOwn(roofs, it.roof) ? roofs[it.roof] : undefined;
        if (!isObj(roof)) bad(`${p}/roof`, `roof ${JSON.stringify(it.roof)} is not a roof`);
        else if (roof.kind === 'flat') bad(`${p}/roof`, `roof ${String(it.roof)} is flat; PV lies on a shed, hip or gable roof`);
      }
    });
  }
}

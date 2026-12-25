// More of v1 house3d_model.py's validate(): the storeys' cuts against the floors over them, a
// room below ground inside the ground storey's box, and geometry.fixtures' places (in a room, between
// the storey's floor and cut, with its back against a wall face). The mutation test holds them to
// that validator's frozen verdicts.
import type { Report } from './geometry-rules.js';
import { isObj, isRect, list } from './rule-util.js';
import type { Obj } from './rule-util.js';
import type { Rect2D } from './types.js';
import { inRects, isNum, isPoint } from './util.js';

type Rect = Rect2D;

const isIndex = (v: unknown, n: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < n;

const CEILING_GAP = 0.1, FOOTPRINT_SLACK = 0.5, FIXTURE_REACH = 0.2, PENDANT_HALF = 0.175;
const FIXTURE_BACK: Record<string, number> = { wall_updown: 0.09, wall_spot: 0.13 };

interface Storey {
  floor: number;
  cut: number;
}

/** v1 house3d_model.storeys(): each storey's floor and cut, absolute, from levels that are usable (else one storey). */
export function storeysPy(model: Obj, floors: readonly number[]): { ground: number; list: Storey[] } {
  const ground = Math.max(0, floors.indexOf(0));
  const ceiling = isNum(model.ceiling) ? model.ceiling : 0;
  const ceilings = Array.isArray(model.ceilings) ? model.ceilings : [];
  return { ground, list: floors.map((floor, i) => ({ floor, cut: i === ground ? ceiling : floor + (isNum(ceilings[i]) ? ceilings[i] : ceiling) })) };
}

const overlap = (a: Rect, b: Rect): boolean => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 1e-6 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 1e-6;

export interface StoreyContext {
  floors: readonly number[];
  roofHeight: (id: string, x: number, z: number) => number | null;
  roofs: Obj;
}

/** An item's level, the ground storey's when it names none. */
const levelIn = (ground: number) => (o: Obj): unknown => (Object.hasOwn(o, 'level') ? o.level : ground);

export function storeyRules(model: Obj, { floors, roofHeight, roofs }: StoreyContext, bad: Report): void {
  const { ground, list: st } = storeysPy(model, floors);
  const rooms = list(model.rooms).filter(isObj);
  const levelOf = levelIn(ground);

  // a storey's cut stays under the floor of a higher storey whose rooms overlap its own in plan
  const by = new Map<number, Rect[]>();
  for (const r of rooms) {
    const lv = levelOf(r);
    if (isIndex(lv, floors.length)) by.set(lv, [...(by.get(lv) ?? []), ...list(r.rects).filter(isRect)]);
  }
  const lvs = [...by.keys()].sort((a, b) => a - b);
  lvs.forEach((lo, i) => lvs.slice(i + 1).forEach((hi) => {
    const gap = (st[hi] as Storey).floor - (st[lo] as Storey).cut;
    if (gap < CEILING_GAP - 1e-6 && (by.get(lo) as Rect[]).some((a) => (by.get(hi) as Rect[]).some((b) => overlap(a, b)))) {
      bad('/levels', `level ${lo}'s cut ${(st[lo] as Storey).cut.toFixed(2)} is not ${CEILING_GAP} under level ${hi}'s floor ${(st[hi] as Storey).floor} over it`);
    }
  }));

  // a room below 0 lies inside the box round the ground storey's rooms, grown by their walls
  const above = rooms.filter((r) => levelOf(r) === ground && r.floor !== 'paving').flatMap((r) => list(r.rects).filter(isRect));
  const box = above.length
    ? [Math.min(...above.map((q) => q[0])) - FOOTPRINT_SLACK, Math.min(...above.map((q) => q[1])) - FOOTPRINT_SLACK, Math.max(...above.map((q) => q[2])) + FOOTPRINT_SLACK, Math.max(...above.map((q) => q[3])) + FOOTPRINT_SLACK]
    : null;
  list(model.rooms).forEach((r, i) => {
    if (!isObj(r)) return;
    const lv = levelOf(r);
    const below = isIndex(lv, floors.length) && (floors[lv] as number) < 0;
    const inside = box !== null && list(r.rects).filter(isRect).every((q) => (box[0] as number) <= q[0] && (box[1] as number) <= q[1] && q[2] <= (box[2] as number) && q[3] <= (box[3] as number));
    if (below && !inside) bad(`/rooms/${i}`, "a room below ground must lie inside the ground storey's rooms' box");
  });

  fixtureRules(model, { ground, st, rooms, roofHeight, roofs }, bad);
}

interface FixtureContext {
  ground: number;
  st: readonly Storey[];
  rooms: readonly Obj[];
  roofHeight: StoreyContext['roofHeight'];
  roofs: Obj;
}

function fixtureRules(model: Obj, { ground, st, rooms, roofHeight, roofs }: FixtureContext, bad: Report): void {
  const levelOf = levelIn(ground);
  const walls = list(model.walls).filter(isObj).filter((w) => isPoint(w.a) && isPoint(w.b) && isNum(w.t) && w.t > 0) as (Obj & { a: number[]; b: number[]; t: number })[];

  /** v1 house3d_model.item_level for a fixture: its level, else the room under it whose floor is at or below its y. */
  const itemLevel = (f: Obj, pos: readonly number[]): number => {
    if (typeof f.level === 'number' && Number.isInteger(f.level)) return f.level;
    const [x = 0, y0 = 0, z = 0] = pos, eps = 0.01;
    let best: number | undefined;
    for (const r of rooms) {
      const lv = levelOf(r);
      if (!isIndex(lv, st.length) || (st[lv] as Storey).floor > y0 + eps) continue;
      if (!list(r.rects).filter(isRect).some((q) => inRects([q], [x, z]))) continue;
      if (best === undefined || (st[lv] as Storey).floor > (st[best] as Storey).floor) best = lv;
    }
    if (best !== undefined) return best;
    st.forEach((s, i) => { if (s.floor <= y0 + eps && (best === undefined || s.floor > (st[best] as Storey).floor)) best = i; });
    return best ?? 0;
  };
  const roomAt = (lv: number, x: number, z: number): boolean =>
    rooms.some((r) => levelOf(r) === lv && r.id !== undefined && list(r.rects).filter(isRect).some((q) => inRects([q], [x, z])));

  const foot = (w: { a: number[]; b: number[] }, x: number, z: number): [number, number] => {
    const [ax = 0, az = 0] = w.a, [bx = 0, bz = 0] = w.b, dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    return [ax + t * dx, az + t * dz];
  };
  const gapTo = (w: { a: number[]; b: number[]; t: number }, x: number, z: number): number => {
    const [fx, fz] = foot(w, x, z);
    return Math.max(0, Math.hypot(x - fx, z - fz) - w.t / 2);
  };
  const wallTop = (w: Obj, x: number, z: number): number => {
    if (isNum(w.top)) return w.top;
    return typeof w.top === 'string' && Object.hasOwn(roofs, w.top) ? (roofHeight(w.top, x, z) ?? -Infinity) : -Infinity;
  };

  list(model.fixtures).forEach((f, i) => {
    if (!isObj(f)) return;
    const p = `/fixtures/${i}`;
    if ('level' in f && !isIndex(f.level, st.length)) return;
    const kind = typeof f.kind === 'string' ? f.kind : '';
    const wallKind = Object.hasOwn(FIXTURE_BACK, kind);
    const face = f.face;
    const n = isPoint(face) ? Math.hypot(face[0] ?? 0, face[1] ?? 0) : 0;
    if (!isPoint(f.pos, 3)) return;
    const [x = 0, y = 0, z = 0] = f.pos;
    const storey = itemLevel(f, f.pos);
    if (!roomAt(storey, x, z)) return bad(`${p}/pos`, `pos (${x}, ${z}) is in no room of storey ${storey}`);
    const { floor, cut } = (st[storey] ?? { floor: 0, cut: 0 });
    if (wallKind && !(floor < y && y < cut)) bad(`${p}/pos`, `pos y ${y} is not between its storey's floor ${floor} and ceiling ${cut}`);
    if (wallKind && n > 0 && isPoint(face)) {
      const back = FIXTURE_BACK[kind] as number, [fx = 0, fz = 0] = face;
      const bx = x - (fx / n) * back, bz = z - (fz / n) * back;
      let gap = Infinity, near: (typeof walls)[number] | undefined;
      for (const w of walls) {
        const lv = levelOf(w);
        if (lv === storey || (typeof lv === 'number' && lv < storey && wallTop(w, bx, bz) >= y)) {
          const g = gapTo(w, bx, bz);
          if (g < gap) { gap = g; near = w; }
        }
      }
      if (gap > FIXTURE_REACH || near === undefined) bad(p, `its back (${bx.toFixed(3)}, ${bz.toFixed(3)}) is ${gap.toFixed(3)} m from the nearest wall face, more than ${FIXTURE_REACH}`);
      else {
        const [cx, cz] = foot(near, bx, bz);
        if ((x - cx) * fx + (z - cz) * fz <= 0) bad(`${p}/face`, `face ${JSON.stringify(face)} points into its wall, not out of it`);
      }
    }
    if (kind === 'pendant' && y - PENDANT_HALF <= floor) bad(`${p}/pos`, `its shade's bottom ${(y - PENDANT_HALF).toFixed(3)} is not above its storey's floor ${floor}`);
    if (kind === 'pendant' && y + PENDANT_HALF > cut + 1e-6) bad(`${p}/pos`, `its shade's top ${(y + PENDANT_HALF).toFixed(3)} is above its storey's ceiling ${cut}`);
  });
}

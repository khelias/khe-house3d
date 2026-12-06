// Storeys, the pit under the ground, chimneys and the house's top, as house3d/house3d.js and
// scripts/house3d_model.py's storeys(), item_level() read them.
import type { ChimneyPlaced, HouseModel, Rect2D, Storeys, Vec2, Vec3 } from './types.js';
import { roofPeak } from './roofs.js';
import { inRects, nth } from './util.js';

type StoreyModel = Pick<HouseModel, 'levels' | 'ceiling' | 'ceilings'>;

/**
 * The ground storey's index (the level at 0) and each storey's floor and cut, absolute: the ground
 * storey's cut is ceiling, any other's its floor plus its ceilings entry, else plus ceiling.
 */
export function storeysOf(model: StoreyModel): Storeys {
  const levels = Array.isArray(model.levels) && model.levels.length ? model.levels : [0];
  const ground = Math.max(0, levels.indexOf(0)), ceiling = model.ceiling || 0;
  const cs = Array.isArray(model.ceilings) ? model.ceilings : [];
  return {
    ground,
    list: levels.map((floor, index) => {
      const c = cs[index];
      return { index, floor, cut: index === ground ? ceiling : floor + (Number.isFinite(c) ? (c as number) : ceiling) };
    }),
  };
}

/** A wall's, room's or chimney's storey: its level, else the ground's. */
export const levelOf = (o: { level?: number }, storeys: Storeys): number => (Number.isInteger(o.level) ? (o.level as number) : storeys.ground);

/** What storeyOfItem reads of a piece of furniture or a fixture. */
export interface ItemLike {
  level?: number;
  pos?: Vec3;
  y?: readonly number[];
  rect?: Rect2D;
  circle?: Vec3;
}

/**
 * A piece of furniture's or a fixture's storey: its level, else the room under its centre whose
 * floor is at or below its foot, the highest such, else the highest storey whose floor is.
 */
export function storeyOfItem(model: Pick<HouseModel, 'rooms'>, storeys: Storeys, f: ItemLike): number {
  if (Number.isInteger(f.level)) return f.level as number;
  const levels = storeys.list.map((s) => s.floor), rooms = model.rooms ?? [];
  const y0 = f.pos ? f.pos[1] : (f.y ?? [0])[0] ?? 0;
  const [x, z]: Vec2 = f.pos
    ? [f.pos[0], f.pos[2]]
    : f.rect
      ? [(f.rect[0] + f.rect[2]) / 2, (f.rect[1] + f.rect[3]) / 2]
      : f.circle
        ? [f.circle[0], f.circle[1]]
        : [0, 0];
  const under = rooms
    .map((r) => levelOf(r, storeys))
    .filter((lv, i) => levels[lv] !== undefined && (levels[lv]) <= y0 + 0.01 && inRects(nth(rooms, i).rects, [x, z]));
  const pick = (list: number[]): number | null => list.reduce<number | null>((a, b) => (a === null || (levels[b] as number) > (levels[a] as number) ? b : a), null);
  return pick(under) ?? pick(levels.map((_, i) => i).filter((i) => (levels[i] as number) <= y0 + 0.01)) ?? 0;
}

/** The picker's name for a storey: names[index], else "N. korrus" counted from the ground as 1, below it "Kelder". */
export function storeyName({ ground }: { ground: number }, index: number, names: Record<number | string, string> = {}): string {
  const given = names[index];
  if (given) return given;
  return index < ground ? 'Kelder' : `${index - ground + 1}. korrus`;
}

/**
 * The outer outlines of the storeys below the ground: the union of their rooms' and stairs' rects
 * grown by half their thickest wall, so it reaches the walls' outer face; [] for a house with none.
 */
export function pitOf(model: Pick<HouseModel, 'walls' | 'furniture' | 'rooms'>, storeys: Storeys): Vec2[][] {
  const below = (i: number | undefined): boolean => Number.isInteger(i) && (i as number) < storeys.ground;
  const g = Math.max(0, ...(model.walls ?? []).filter((w) => below(w.level)).map((w) => (w.t || 0) / 2));
  // a stair down is often in no room of its own
  const flights = (model.furniture ?? [])
    .filter((f) => (f.kind === 'stair' || f.kind === 'landing') && below(storeyOfItem(model, storeys, f)))
    .map((f) => f.rect)
    .filter((r): r is Rect2D => r !== undefined);
  const rects = (model.rooms ?? [])
    .filter((r) => below(r.level))
    .flatMap((r) => r.rects)
    .concat(flights)
    .map(([x0, z0, x1, z1]): Rect2D => [x0 - g, z0 - g, x1 + g, z1 + g]);
  if (!rects.length) return [];
  const xs = [...new Set(rects.flatMap((r) => [r[0], r[2]]))].sort((a, b) => a - b);
  const zs = [...new Set(rects.flatMap((r) => [r[1], r[3]]))].sort((a, b) => a - b);
  const cells = xs.slice(1).map((x, i) => zs.slice(1).map((z, j) => inRects(rects, [(nth(xs, i) + x) / 2, (nth(zs, j) + z) / 2], true)));
  const on = (i: number, j: number): boolean => !!cells[i]?.[j];
  // the boundary's edges between grid corners, each with the covered cell on its one side
  const next = new Map<string, [number, number]>(), key = (i: number, j: number) => `${i},${j}`;
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < zs.length - 1; j++) {
      if (!on(i, j)) continue;
      if (!on(i, j - 1)) next.set(key(i, j), [i + 1, j]);
      if (!on(i + 1, j)) next.set(key(i + 1, j), [i + 1, j + 1]);
      if (!on(i, j + 1)) next.set(key(i + 1, j + 1), [i, j + 1]);
      if (!on(i - 1, j)) next.set(key(i, j + 1), [i, j]);
    }
  }
  const loops: Vec2[][] = [];
  while (next.size) {
    const [start] = next.keys(), loop: Vec2[] = [];
    for (let k = start as string; next.has(k); ) {
      const [i, j] = k.split(',').map(Number) as [number, number], to = next.get(k) as [number, number];
      next.delete(k);
      const prev = loop[loop.length - 2], last = loop[loop.length - 1], p: Vec2 = [nth(xs, i), nth(zs, j)];
      // corners only: a point in line with the two before it is dropped
      if (prev && last && ((prev[0] === last[0] && last[0] === p[0]) || (prev[1] === last[1] && last[1] === p[1]))) loop.pop();
      loop.push(p);
      k = key(...to);
    }
    // walked with the covered side on the right in x-z, so an outer outline turns one way and a
    // courtyard inside the pit the other; only outer outlines are kept, so a courtyard opens with it
    const area = loop.reduce((s, [x, z], n) => { const [x2, z2] = nth(loop, (n + 1) % loop.length); return s + x * z2 - x2 * z; }, 0);
    if (area > 0) loops.push(loop);
  }
  return loops;
}

/** What storey `level` shows for each of n lift bands: 1 for a band shown, 0 for one lifted away. */
export const bandTargets = (level: number | null, n: number): number[] => Array.from({ length: n }, (_, i) => (level === null || i < level ? 1 : 0));

/**
 * geometry.chimneys with the ground's level filled in and cut, its storey's cut where the chimney
 * runs above it, else 0; an entry without a name, or not a rect on a level of the model with its top
 * above that floor, is left out rather than drawn (the card's model is not validated).
 */
export function chimneysOf(model: Pick<HouseModel, 'levels' | 'ceiling' | 'ceilings' | 'chimneys'>): ChimneyPlaced[] {
  const st = storeysOf(model), levels = st.list.map((s) => s.floor);
  return (Array.isArray(model.chimneys) ? model.chimneys : [])
    .filter(Boolean)
    .map((c) => ({ id: c.id, rect: c.rect, top: c.top, level: c.level ?? st.ground }))
    .filter(
      ({ id, rect: r, top, level }) =>
        typeof id === 'string' && id && Array.isArray(r) && r.length === 4 && r.every(Number.isFinite) && r[0] < r[2] && r[1] < r[3] &&
        Number.isInteger(level) && level >= 0 && level < levels.length && Number.isFinite(top) && top > (levels[level] as number),
    )
    .map((c) => ({ ...c, cut: c.top > nth(st.list, c.level).cut ? nth(st.list, c.level).cut : 0 }));
}

/** The highest of the ceiling, the roofs with their thickness and the chimneys' tops (0 without any). */
export function houseTop(model: Pick<HouseModel, 'levels' | 'ceiling' | 'ceilings' | 'chimneys' | 'roofs'>): number {
  return Math.max(model.ceiling || 0, ...Object.values(model.roofs ?? {}).map((r) => roofPeak(r) + (r.thick || 0)), ...chimneysOf(model).map((c) => c.top));
}

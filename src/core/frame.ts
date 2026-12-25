// The model's frame: every roof's line and faces, the lot's box and scale, the home view's box
// (v1 house3d/house3d.js modelFrame(), homeBox(), roomArea()).
import type { ChimneyPlaced, FaceSet, HouseModel, PlaneEq, Rect2D, Room, Vec2, WingRoof } from './types.js';
import { ROOF_GAP, clipHalf, faceAt, isShed, roofFaces, roofHeight, roofKind, roofTop } from './roofs.js';
import { chimneysOf, houseTop } from './storeys.js';
import { nth } from './util.js';

type HeightFn = (x: number, z: number) => number;

export interface RoofFrame {
  fns: Record<string, HeightFn>;
  flat: (h: number) => HeightFn;
  under: (id: string) => HeightFn;
  topFn: (top: string | number) => HeightFn;
  gap: number;
  faces: (id: string) => FaceSet | null;
  planeAt: (id: string, x: number, z: number) => PlaneEq | null;
  kinks: (id: string) => [Vec2, Vec2][];
  clip: typeof clipHalf;
  chimneys: ChimneyPlaced[];
  top: (id: string) => HeightFn;
}

export interface PlanFrame {
  lotBox: Rect2D;
  wallBox: Rect2D;
  ext: number;
  E: number;
  lotCx: number;
  lotCz: number;
}

const bbox = (pts: readonly Vec2[]): Rect2D =>
  pts.reduce<[number, number, number, number]>(
    (b, [x, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)],
    [Infinity, Infinity, -Infinity, -Infinity],
  );

const wallPoints = (model: Pick<HouseModel, 'walls'>): Vec2[] => (model.walls ?? []).flatMap((w): Vec2[] => [w.a, w.b]);

/** The roofs' lines and faces and the lot's frame: the lot sets the scale, the fog and the shadow box. */
export function modelFrame(model: Pick<HouseModel, 'roofs' | 'site' | 'walls' | 'levels' | 'ceiling' | 'ceilings' | 'chimneys'>): { roof: RoofFrame; frame: PlanFrame } {
  const site = model.site ?? {};
  const fns: Record<string, HeightFn> = {}, faceCache: Record<string, FaceSet> = {};
  for (const [id, r] of Object.entries(model.roofs ?? {})) fns[id] = roofHeight(r);
  const fn = (id: string): HeightFn => {
    const f = fns[id];
    if (f === undefined) throw new Error(`roof ${id} is not in the model`);
    return f;
  };
  const flat = (h: number): HeightFn => () => h;
  const under = (id: string): HeightFn => (x, z) => fn(id)(x, z) - ROOF_GAP;
  const topFn = (top: string | number): HeightFn => (typeof top === 'string' ? under(top) : flat(top));
  const faces = (id: string): FaceSet | null => {
    const r = (model.roofs ?? {})[id];
    if (!r || roofKind(r) === 'shed') return null;
    return (faceCache[id] ??= roofFaces(r as WingRoof));
  };
  // every face edge once: a ridge, hip or valley is two faces' edge
  const kinkCache: Record<string, [Vec2, Vec2][]> = {};
  const kinks = (id: string): [Vec2, Vec2][] =>
    (kinkCache[id] ??= (() => {
      const seen = new Map<string, [Vec2, Vec2]>();
      for (const { poly } of faces(id)?.faces ?? []) {
        poly.forEach((p, i) => {
          const q = nth(poly, (i + 1) % poly.length);
          const key = [p, q].map((v) => v.map((c) => c.toFixed(4)).join()).sort().join(' ');
          if (!seen.has(key)) seen.set(key, [p, q]);
        });
      }
      return [...seen.values()];
    })());
  const planeAt = (id: string, x: number, z: number): PlaneEq | null => {
    const f = faces(id);
    return f ? faceAt(f, [x, z]) : null;
  };
  const roof: RoofFrame = { fns, flat, under, topFn, gap: ROOF_GAP, faces, planeAt, kinks, clip: clipHalf, chimneys: chimneysOf(model), top: (id) => roofTop(roof, model, id) };

  const wallPts = wallPoints(model);
  const lotBox = bbox(site.lot?.length ? site.lot : wallPts);
  const wallBox = bbox(wallPts);
  const lotCx = (lotBox[0] + lotBox[2]) / 2, lotCz = (lotBox[1] + lotBox[3]) / 2;
  const ext = Math.max(lotBox[2] - lotBox[0], lotBox[3] - lotBox[1]);
  const E = ext / 41; // the prototype's framing was tuned on a 41 m lot
  return { roof, frame: { lotBox, wallBox, ext, E, lotCx, lotCz } };
}

/** [x0, z0, x1, z1, top]: the box round the home, which the home view frames. */
export function homeBox(model: Pick<HouseModel, 'rooms' | 'walls' | 'roofs' | 'levels' | 'ceiling' | 'ceilings' | 'chimneys'>): [number, number, number, number, number] {
  const rects = (model.rooms ?? []).filter((r) => r.floor !== 'paving').flatMap((r) => r.rects);
  const corners = (qs: readonly Rect2D[]): Vec2[] => qs.flatMap(([x0, z0, x1, z1]): Vec2[] => [[x0, z0], [x1, z1]]);
  const pts: Vec2[] = (rects.length ? corners(rects) : wallPoints(model))
    .concat(Object.values(model.roofs ?? {}).flatMap((r) => (isShed(r) ? (r.outline ?? []) : corners(r.rects))))
    .concat(corners(chimneysOf(model).map((c) => c.rect)));
  const b = bbox(pts);
  return [b[0], b[1], b[2], b[3], houseTop(model) || 3];
}

/** A room's floor area: the sum of its rects. */
export const roomArea = (room: Pick<Room, 'rects'>): number => room.rects.reduce((a, q) => a + (q[2] - q[0]) * (q[3] - q[1]), 0);

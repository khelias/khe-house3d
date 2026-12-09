// `house3d roofs FILE` and `house3d roofs height FILE`: what khe-makett reads of house3d_model.py
// (roof_planes, roof_slope, roof_rects, roof_bbox, _kind, storeys, GROUND, BRACE_DROP) as one JSON
// document, and roof_height as a batched point query.
import { loadModel, roofBbox, roofHeightAt, roofKind, roofPlanes, roofRects, roofSlope, storeysOf } from '../core/index.js';
import type { HouseModel, Roof } from '../core/index.js';
import { Failure, UsageError } from './io.js';
import type { Io } from './io.js';
import { readText } from './layers.js';

/** geometry.ground when it is not 0 (house3d_model.GROUND). */
export const GROUND: readonly [number, number] = [-1.5, -0.2];
/** How far below a post's top its knee braces start (house3d_model.BRACE_DROP). */
export const BRACE_DROP = 0.6;

function geometry(path: string): HouseModel {
  try {
    return loadModel(readText(path), ['geometry']);
  } catch (e) {
    throw new Failure(`${path}: ${(e as Error).message}`);
  }
}

/** A roof's slope, null for a roof that has none (a flat one, where Python's roof_slope raises). */
const slopeOf = (r: Roof): number | null => (typeof r.slope === 'number' || typeof r.pitch_deg === 'number' ? roofSlope(r) : null);

export function runRoofs(args: readonly string[], io: Io): Promise<number> | number {
  if (args[0] === 'height') return runHeight(args.slice(1), io);
  const [path, ...extra] = args;
  if (path === undefined || extra.length) throw new UsageError('roofs FILE');
  const model = geometry(path);
  const roofs = Object.fromEntries(
    Object.entries(model.roofs).map(([id, r]) => [id, { kind: roofKind(r), planes: roofPlanes(r), slope: slopeOf(r), rects: roofRects(r), bbox: roofBbox(r) }]),
  );
  const st = storeysOf(model);
  io.out(`${JSON.stringify({ roofs, storeys: { ground: st.ground, list: st.list.map(({ floor, cut }) => ({ floor, cut })) }, GROUND, BRACE_DROP })}\n`);
  return 0;
}

const triples = (text: string): unknown[] => {
  const t = text.trim();
  if (t.startsWith('[')) {
    try {
      const all = JSON.parse(t) as unknown;
      if (Array.isArray(all) && all.every(Array.isArray)) return all;
    } catch {
      // one triple per line, below
    }
  }
  return t.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => (l.startsWith('[') ? (JSON.parse(l) as unknown) : l.split(/\s+/)));
};

const coordinate = (v: unknown): number => (typeof v === 'number' || (typeof v === 'string' && v !== '') ? Number(v) : NaN);

/** Points as [roofId, x, z]: a JSON array of them, or one per line (a JSON triple or `id x z`). */
export function readPoints(text: string): [string, number, number][] {
  return triples(text).map((p) => {
    const [id, x, z] = Array.isArray(p) ? (p as unknown[]) : [];
    const nx = coordinate(x), nz = coordinate(z);
    if (typeof id !== 'string' || (p as unknown[]).length !== 3 || !Number.isFinite(nx) || !Number.isFinite(nz)) throw new Failure(`not a point [roofId, x, z]: ${JSON.stringify(p)}`);
    return [id, nx, nz];
  });
}

async function runHeight(args: readonly string[], io: Io): Promise<number> {
  const [path, ...extra] = args;
  if (path === undefined || extra.length) throw new UsageError('roofs height FILE  (points [roofId, x, z] on stdin)');
  const model = geometry(path);
  const heights = readPoints(await io.stdin()).map(([id, x, z]) => {
    const roof = Object.hasOwn(model.roofs, id) ? model.roofs[id] : undefined;
    if (roof === undefined) throw new Failure(`${path}: roof ${id} is not in the model`);
    return roofHeightAt(roof, x, z);
  });
  io.out(`${JSON.stringify(heights)}\n`);
  return 0;
}

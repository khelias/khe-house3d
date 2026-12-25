// `house3d roofs FILE` and `house3d roofs height FILE`: what khe-makett read of v1 house3d_model.py
// (roof_planes, roof_slope, roof_rects, roof_bbox, _kind, storeys, GROUND, BRACE_DROP) as one JSON
// document, and roof_height as a batched point query. `house3d roofs serve` answers the same per
// request with the roof or model inline, since khe-makett asks about raised copies and models built
// in code that are in no file.
import { loadModel, roofBbox, roofHeightAt, roofKind, roofPlanes, roofRects, roofSlope, storeysOf } from '../core/index.js';
import type { HouseModel, Roof } from '../core/index.js';
import { isObj } from '../core/rule-util.js';
import { Failure, UsageError } from './io.js';
import type { Io } from './io.js';
import { readText } from './layers.js';

/** geometry.ground when it is not 0 (v1 house3d_model.GROUND). */
export const GROUND: readonly [number, number] = [-1.5, -0.2];
/** How far below a post's top its knee braces start (v1 house3d_model.BRACE_DROP). */
export const BRACE_DROP = 0.6;

function geometry(path: string): HouseModel {
  try {
    return loadModel(readText(path), ['geometry']);
  } catch (e) {
    throw new Failure(`${path}: ${(e as Error).message}`);
  }
}

/** The ground storey's index and each storey's floor and cut (v1 house3d_model.storeys). */
function storeyList(model: HouseModel): { ground: number; list: { floor: number; cut: number }[] } {
  const st = storeysOf(model);
  return { ground: st.ground, list: st.list.map(({ floor, cut }) => ({ floor, cut })) };
}

/** A roof's slope, null for a roof that has none (a flat one, where Python's roof_slope raises). */
const slopeOf = (r: Roof): number | null => (typeof r.slope === 'number' || typeof r.pitch_deg === 'number' ? roofSlope(r) : null);

export function runRoofs(args: readonly string[], io: Io): Promise<number> | number {
  if (args[0] === 'height') return runHeight(args.slice(1), io);
  if (args[0] === 'serve') return runServe(args.slice(1), io);
  const [path, ...extra] = args;
  if (path === undefined || extra.length) throw new UsageError('roofs FILE');
  const model = geometry(path);
  const roofs = Object.fromEntries(
    Object.entries(model.roofs).map(([id, r]) => [id, { kind: roofKind(r), planes: roofPlanes(r), slope: slopeOf(r), rects: roofRects(r), bbox: roofBbox(r) }]),
  );
  const st = storeyList(model);
  io.out(`${JSON.stringify({ roofs, storeys: { ground: st.ground, list: st.list }, GROUND, BRACE_DROP })}\n`);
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

type Request = { op?: unknown; roof?: unknown; model?: unknown; x?: unknown; z?: unknown; points?: unknown };

function roofOf(q: Request): Roof {
  if (!isObj(q.roof)) throw new Error('needs "roof", an object');
  return q.roof as unknown as Roof;
}

function point(x: unknown, z: unknown): [number, number] {
  if (typeof x !== 'number' || typeof z !== 'number' || !Number.isFinite(x) || !Number.isFinite(z)) throw new Error(`not a point: ${JSON.stringify([x, z])}`);
  return [x, z];
}

/** One request's answer. A roof Python would raise on (a missing key, a slope-less roof's slope) raises here too. */
function answer(q: Request): unknown {
  switch (q.op) {
    case 'height': {
      const r = roofOf(q);
      if (q.points !== undefined) {
        if (!Array.isArray(q.points)) throw new Error('"points" is not a list of [x, z]');
        return q.points.map((p) => {
          if (!Array.isArray(p) || p.length !== 2) throw new Error(`not a point: ${JSON.stringify(p)}`);
          return roofHeightAt(r, ...point(p[0], p[1]));
        });
      }
      return roofHeightAt(r, ...point(q.x, q.z));
    }
    case 'planes':
      return roofPlanes(roofOf(q));
    case 'slope': {
      const r = roofOf(q);
      if (slopeOf(r) === null) throw new Error('the roof has no slope or pitch_deg');
      return roofSlope(r);
    }
    case 'rects':
      return roofRects(roofOf(q));
    case 'bbox':
      return roofBbox(roofOf(q));
    case 'kind':
      return roofKind(roofOf(q));
    case 'storeys': {
      if (!isObj(q.model)) throw new Error('needs "model", an object');
      const st = storeyList(q.model as unknown as HouseModel);
      return [st.ground, st.list];
    }
    case 'constants':
      return { GROUND, BRACE_DROP };
    default:
      throw new Error(`unknown op ${JSON.stringify(q.op)}`);
  }
}

/**
 * JSON-lines requests on stdin, one `{"ok": value}` or `{"error": message}` line each, in order, until
 * stdin ends. A malformed line or a failing request answers with its error and the process goes on.
 */
async function runServe(args: readonly string[], io: Io): Promise<number> {
  if (args.length) throw new UsageError('roofs serve  (JSON-lines requests on stdin)');
  for await (const line of io.lines()) {
    if (!line.trim()) continue;
    let reply: string;
    try {
      const q = JSON.parse(line) as unknown;
      if (!isObj(q)) throw new Error('a request is a JSON object');
      reply = JSON.stringify({ ok: answer(q) });
    } catch (e) {
      reply = JSON.stringify({ error: e instanceof Error ? e.message : String(e) });
    }
    io.out(`${reply}\n`);
  }
  return 0;
}

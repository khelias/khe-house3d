// The batcher: parts that share a (group, band, role, cast, receive, decor) key become one
// non-indexed geometry, and the outlines of every `edges: 'solid'` part of one (group, band,
// decor) become one line geometry. A wall's or room's vertices stay addressable as a range.
import { BufferAttribute, BufferGeometry, EdgesGeometry, Float32BufferAttribute } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sceneStats } from './stats.js';
import { batchKey, type Batch, type CompiledScene, type EdgeBatch, type GroupId, type Part, type Range } from './types.js';

/** Where v1's `EdgesGeometry` threshold sits: faces turning less than this draw no line. */
export const EDGE_THRESHOLD_DEG = 15;

function flat(geo: BufferGeometry): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(g.attributes.position!.count * 2), 2));
  return g;
}

/** mergeGeometries returns null when attributes disagree in size or type: say which batch. */
function merged(geos: BufferGeometry[], key: string): BufferGeometry {
  const g = mergeGeometries(geos, false);
  if (!g) throw new Error(`batch ${key}: its parts' attributes do not agree (size or type)`);
  return g;
}

function fill(count: number, size: number, value: number): BufferAttribute {
  return new Float32BufferAttribute(new Float32Array(count * size).fill(value), size);
}

/** One part's geometry with exactly the attributes the batch carries. */
function shaped(part: Part, withColor: boolean, withRoom: boolean): BufferGeometry {
  const src = flat(part.geometry), count = src.attributes.position!.count;
  const g = new BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) g.setAttribute(name, src.attributes[name]!);
  if (withColor) g.setAttribute('color', src.attributes.color ?? fill(count, 3, 1));
  if (withRoom) g.setAttribute('room', fill(count, 1, part.room ?? -1));
  return g;
}

const vertices = (g: BufferGeometry): number => g.attributes.position!.count;

export function batchParts(parts: readonly Part[], bands: number, started = performance.now()): CompiledScene {
  const byKey = new Map<string, Part[]>();
  for (const p of parts) {
    if (!p.geometry.attributes.position || vertices(p.geometry) === 0) continue;
    const k = batchKey(p);
    const list = byKey.get(k);
    if (list) list.push(p);
    else byKey.set(k, [p]);
  }
  const batches: Batch[] = [];
  for (const [key, list] of byKey) {
    const first = list[0]!;
    const withColor = list.some((p) => p.geometry.attributes.color), withRoom = list.some((p) => p.room !== undefined);
    const geos = list.map((p) => shaped(p, !!withColor, withRoom));
    const ranges: Range[] = [];
    let start = 0;
    list.forEach((p, i) => {
      const count = vertices(geos[i]!);
      if (p.ref) ranges.push({ kind: p.ref.kind, id: p.ref.id, start, count });
      start += count;
    });
    batches.push({
      key, group: first.group, band: first.band, role: first.role,
      cast: first.cast, receive: first.receive, decor: first.decor,
      geometry: merged(geos, key), ranges, parts: list.length,
    });
  }
  const outlines = new Map<string, { group: GroupId; band: number; decor: boolean; geos: BufferGeometry[] }>();
  for (const p of parts) {
    if (p.edges !== 'solid' || !p.geometry.attributes.position || vertices(p.geometry) === 0) continue;
    const key = `${p.group}|${p.band}|${p.decor ? 'd' : ''}`;
    const e = outlines.get(key) ?? { group: p.group, band: p.band, decor: p.decor, geos: [] };
    const edges = new EdgesGeometry(p.geometry, EDGE_THRESHOLD_DEG);
    if (vertices(edges)) e.geos.push(edges);
    outlines.set(key, e);
  }
  const edges: EdgeBatch[] = [];
  for (const [key, e] of outlines) if (e.geos.length) edges.push({ key, group: e.group, band: e.band, decor: e.decor, geometry: merged(e.geos, key) });
  for (const p of parts) p.geometry.dispose();
  const groups = [...new Set([...batches.map((b) => b.group), ...edges.map((e) => e.group)])];
  return { batches, edges, bands, groups, stats: sceneStats(batches, edges, performance.now() - started) };
}

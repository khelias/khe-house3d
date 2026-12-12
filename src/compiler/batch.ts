// The batcher: parts that share a (group, band, material class, cast, receive) key become one
// non-indexed geometry, and the outlines of every `edges: 'solid'` part of one (group, band)
// become one line geometry. A vertex keeps its role as an index attribute, since roles of one
// class share a material, and a wall's or room's vertices stay addressable as a range.
import { BufferAttribute, BufferGeometry, EdgesGeometry, Float32BufferAttribute } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Finish } from './finish.js';
import { sceneStats } from './stats.js';
import { ROLES, batchKey, edgeKey, isLight, type Batch, type CompileOptions, type CompiledScene, type DoorRef, type EdgeBatch, type GroupId, type LightAnchor, type MaterialRole, type Mover, type Part, type Range, type Season, type Slot } from './types.js';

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
function shaped(part: Part, withColor: boolean, driveSlot: number | null): BufferGeometry {
  const src = flat(part.geometry), count = src.attributes.position!.count;
  const g = new BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) g.setAttribute(name, src.attributes[name]!);
  if (withColor) g.setAttribute('color', src.attributes.color ?? fill(count, 3, 1));
  g.setAttribute('room', fill(count, 1, part.room ?? -1));
  g.setAttribute('role', fill(count, 1, ROLE_INDEX.get(part.role)!));
  if (driveSlot !== null) g.setAttribute('drive', fill(count, 1, driveSlot));
  return g;
}

const ROLE_INDEX = new Map(ROLES.map((r, i) => [r, i] as const));

const vertices = (g: BufferGeometry): number => g.attributes.position!.count;

/** Whether the theme's options draw the part. */
export const drawn = (p: Pick<Part, 'decor' | 'plain' | 'replaces'>, o: Pick<CompileOptions, 'decor' | 'replace'>): boolean =>
  (o.decor || !p.decor) && (!o.decor || !p.plain) && !(p.replaces !== undefined && o.replace?.includes(p.replaces));

export function batchParts(
  all: readonly Part[], bands: number, options: CompileOptions, finish: Finish, slots: readonly Slot[] = [], started = performance.now(), anchors: readonly LightAnchor[] = [], rooms = 0, doors: readonly DoorRef[] = [], movers: readonly Mover[] = [],
): CompiledScene {
  const parts = all.filter((p) => drawn(p, options));
  const byKey = new Map<string, Part[]>(), classes = new Map<MaterialRole, string>();
  const classOf = (role: MaterialRole): string => {
    let c = classes.get(role);
    if (c === undefined) classes.set(role, (c = options.classOf(role, finish)));
    return c;
  };
  const drivers: string[] = ['night'];
  const driverIndex = new Map<string, number>([['night', 0]]);
  const driverOf = (ref: string): number => {
    let i = driverIndex.get(ref);
    if (i === undefined) {
      i = drivers.length;
      drivers.push(ref);
      driverIndex.set(ref, i);
    }
    return i;
  };
  let maxRoom = rooms - 1;
  for (const p of parts) {
    if (p.room !== undefined && p.room > maxRoom) maxRoom = p.room;
    if (!p.geometry.attributes.position || vertices(p.geometry) === 0) continue;
    const k = batchKey(p, classOf(p.role)), list = byKey.get(k);
    if (list) list.push(p);
    else byKey.set(k, [p]);
  }
  const batches: Batch[] = [];
  for (const [key, list] of byKey) {
    const first = list[0]!, cls = classOf(first.role);
    const withColor = list.some((p) => p.geometry.attributes.color);
    const withDrive = list.some((p) => isLight(p.role) || p.drive !== undefined);
    const geos = list.map((p) => shaped(p, !!withColor, withDrive ? driverOf(p.drive ?? 'night') : null));
    const ranges: Range[] = [];
    let start = 0;
    list.forEach((p, i) => {
      const count = vertices(geos[i]!);
      if (p.ref) ranges.push({ kind: p.ref.kind, id: p.ref.id, start, count });
      start += count;
    });
    const roles = [...new Set<MaterialRole>(list.map((p) => p.role))];
    batches.push({
      key, group: first.group, band: first.band, class: cls, roles,
      cast: first.cast, receive: first.receive, ...(first.season && { season: first.season }), ...(first.mover && { mover: first.mover }),
      geometry: merged(geos, key), ranges, parts: list.length,
    });
  }
  const edges: EdgeBatch[] = [];
  if (options.edges) {
    const outlines = new Map<string, { group: GroupId; band: number; season?: Season; mover?: string; geos: BufferGeometry[] }>();
    for (const p of parts) {
      if (p.edges !== 'solid' || !p.geometry.attributes.position || vertices(p.geometry) === 0) continue;
      const key = edgeKey(p);
      const e = outlines.get(key) ?? { group: p.group, band: p.band, ...(p.season && { season: p.season }), ...(p.mover && { mover: p.mover }), geos: [] };
      const lines = new EdgesGeometry(p.geometry, EDGE_THRESHOLD_DEG);
      if (vertices(lines)) e.geos.push(lines);
      outlines.set(key, e);
    }
    for (const [key, e] of outlines) if (e.geos.length) edges.push({ key, group: e.group, band: e.band, ...(e.season && { season: e.season }), ...(e.mover && { mover: e.mover }), geometry: merged(e.geos, key) });
  }
  for (const p of all) p.geometry.dispose();
  const kept = slots.filter((s) => options.replace?.includes(s.kind));
  const groups = [...new Set([...batches.map((b) => b.group), ...edges.map((e) => e.group), ...kept.map((s) => s.group)])];
  // every exterior door keeps a driver, so a theme without the red panes (Simple) still eases the runtime's warning
  for (const d of doors) driverOf(d.ref);
  return { batches, edges, bands, rooms: maxRoom + 1, finish, slots: kept, anchors: [...anchors], drivers, doors: [...doors], movers: movers.filter((m) => batches.some((b) => b.mover === m.id) || edges.some((e) => e.mover === m.id)), groups, stats: sceneStats(batches, edges, performance.now() - started) };
}

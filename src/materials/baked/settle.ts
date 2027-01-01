// Faces of a baked part that lie in one plane and overlap, as a window's frame does with the top of the wall it reaches:
// the depth cannot tell them apart, so they take turns as the view moves. They are set a hair apart, the smaller, which is the
// detail, over the larger, and one that looks up over one that looks down: a baked part is drawn from both sides, and the underside of
// what the cut took away shows on the wall's top. All that lay one over another stays so. The pictures stay as they are; a
// set made before the builders keep such faces apart needs no new bake.

/** Planes this near are one: a stored position is up to some 0.5 mm off. A corner's cladding, 1 mm proud, is left alone. */
const SAME = 0.0007;
/** How far apart two faces of one plane are set, metres. */
const LIFT = 0.001;
/** How far off a face still has to be kept in its order: more than any moves. */
const NEAR = 0.01;
/** Less overlap than this, square metres, is not seen. */
const SEEN = 0.0005;

type Box = [number, number, number, number];
/** `tris`: its triangles; `rings`: those in its plane, once they are asked for; `to`: where it goes. */
interface Face { axis: number; side: 1 | -1; at: number; to: number; area: number; corners: Set<number>; tris: number[]; box: Box; rings?: { ring: Ring; box: Box }[] }

/** Sets the faces apart in place; returns how many moved. Only faces square to an axis, which a house's are. */
export function settle(position: Float32Array, index: Uint32Array): number {
  const overlap = overlaps(position, index), faces = facesOf(position, index);
  let moved = 0;
  for (const axis of [0, 1, 2]) {
    const list = inOrder(faces.filter((f) => f.axis === axis)), pairs: { low: Face; high: Face }[] = [], tied = new Set<Face>();
    // each face against those before it, which have found their places by then
    list.forEach((high, i) => {
      for (let j = i - 1; j >= 0 && high.at - list[j]!.at < NEAR; j--) {
        const low = list[j]!, off = high.at - low.at;
        // nobody looks from under the ground, so two that both look down may share a plane
        if ((axis === 1 && low.side < 0 && high.side < 0) || !overlap(low, high)) continue;
        pairs.push({ low, high });
        if (off < SAME) tied.add(low).add(high);
        high.to = Math.max(high.to, low.to + (off < SAME ? LIFT : Math.min(off, LIFT)));
      }
    });
    for (const group of groups(pairs)) {
      if (!group.some((f) => tied.has(f))) continue;
      // the largest stays where it is, and the rest move about it
      const still = group.reduce((a, b) => (b.area > a.area ? b : a)), back = still.to - still.at;
      for (const f of group) {
        const by = f.to - f.at - back;
        if (Math.abs(by) < SAME / 10) continue;
        moved++;
        for (const v of f.corners) position[v * 3 + axis]! += by;
      }
    }
  }
  return moved;
}

/** Plane by plane from the lowest. In a plane first what looks down, the largest last, then what looks up, the largest first. */
function inOrder(faces: readonly Face[]): Face[] {
  const plane = new Map<Face, number>();
  let start = -Infinity;
  for (const f of [...faces].sort((a, b) => a.at - b.at)) plane.set(f, (start = f.at - start < SAME ? start : f.at));
  return [...faces].sort((a, b) => plane.get(a)! - plane.get(b)! || a.side - b.side || (b.area - a.area) * a.side);
}

/** The faces that pairs tie together, a group each. */
function groups(pairs: readonly { low: Face; high: Face }[]): Face[][] {
  const of = new Map<Face, Face[]>();
  for (const { low, high } of pairs) {
    const a = of.get(low) ?? [low], b = of.get(high) ?? [high];
    if (a === b) continue;
    const [big, small] = a.length < b.length ? [b, a] : [a, b];
    big.push(...small);
    for (const f of [...small, low, high]) of.set(f, big);
  }
  return [...new Set(of.values())];
}

/** The two axes a face square to `axis` spreads along. */
const across = (axis: number): [number, number] => [axis === 0 ? 1 : 0, axis === 2 ? 1 : 2];

/** Triangles of one direction that share a vertex, as one face. The pictures' seams part every two that meet at an edge. */
function facesOf(position: Float32Array, index: Uint32Array): Face[] {
  const tris = index.length / 3, plane = new Int8Array(tris), parent = Uint32Array.from({ length: tris }, (_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  const p = (t: number, corner: number, axis: number): number => position[index[t * 3 + corner]! * 3 + axis]!;
  const area = new Float64Array(tris);
  const owner = [1, 2, 3, 4, 5, 6].map(() => new Int32Array(position.length / 3).fill(-1));
  for (let t = 0; t < tris; t++) {
    const ax = p(t, 1, 0) - p(t, 0, 0), ay = p(t, 1, 1) - p(t, 0, 1), az = p(t, 1, 2) - p(t, 0, 2);
    const bx = p(t, 2, 0) - p(t, 0, 0), by = p(t, 2, 1) - p(t, 0, 1), bz = p(t, 2, 2) - p(t, 0, 2);
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, size = Math.sqrt(nx * nx + ny * ny + nz * nz);
    const axis = [nx, ny, nz].findIndex((c) => Math.abs(c) > 0.9999 * size);
    if (axis < 0 || size === 0) continue;
    area[t] = size / 2;
    const dir = (plane[t] = axis * 2 + ([nx, ny, nz][axis]! > 0 ? 2 : 1)), at = owner[dir - 1]!;
    for (let c = 0; c < 3; c++) {
      const v = index[t * 3 + c]!, seen = at[v]!;
      if (seen < 0) at[v] = t;
      else parent[root(t)] = root(seen);
    }
  }
  const faces = new Map<number, Face>();
  for (let t = 0; t < tris; t++) {
    if (!plane[t]) continue;
    const r = root(t), axis = (plane[t]! - 1) >> 1, [u, v] = across(axis);
    let f = faces.get(r);
    if (!f) faces.set(r, (f = { axis, side: plane[t]! % 2 ? -1 : 1, at: p(t, 0, axis), to: p(t, 0, axis), area: 0, corners: new Set(), tris: [], box: [Infinity, Infinity, -Infinity, -Infinity] }));
    f.area += area[t]!;
    f.tris.push(t);
    for (let c = 0; c < 3; c++) {
      f.corners.add(index[t * 3 + c]!);
      f.box[0] = Math.min(f.box[0], p(t, c, u)); f.box[1] = Math.min(f.box[1], p(t, c, v));
      f.box[2] = Math.max(f.box[2], p(t, c, u)); f.box[3] = Math.max(f.box[3], p(t, c, v));
    }
  }
  return [...faces.values()].filter((f) => f.area >= SEEN);
}

const apart = (a: Box, b: Box): boolean => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) < 1e-3 || Math.min(a[3], b[3]) - Math.max(a[1], b[1]) < 1e-3;

/** Whether two faces of one axis cover one place. */
function overlaps(position: Float32Array, index: Uint32Array): (a: Face, b: Face) => boolean {
  const ringsOf = (f: Face): { ring: Ring; box: Box }[] => (f.rings ??= f.tris.map((t) => {
    const ring = [0, 1, 2].map((c) => across(f.axis).map((x) => position[index[t * 3 + c]! * 3 + x]!)), us = ring.map((q) => q[0]!), vs = ring.map((q) => q[1]!);
    return { ring, box: [Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)] };
  }));
  return (a, b) => {
    if (apart(a.box, b.box)) return false;
    let sum = 0;
    for (const s of ringsOf(a)) {
      if (apart(s.box, b.box)) continue;
      for (const t of ringsOf(b)) {
        if (!apart(s.box, t.box) && (sum += common(s.ring, t.ring)) > SEEN) return true;
      }
    }
    return false;
  };
}

type Ring = readonly (readonly number[])[];
const turned = (r: Ring): number => r.reduce((s, a, i) => { const b = r[(i + 1) % r.length]!; return s + a[0]! * b[1]! - b[0]! * a[1]!; }, 0) / 2;

/** The area two triangles share: the first cut by each side of the second. */
function common(a: Ring, b: Ring): number {
  let ring = turned(a) < 0 ? [...a].reverse() : a;
  const by = turned(b) < 0 ? [...b].reverse() : b;
  for (let i = 0; i < 3 && ring.length > 2; i++) {
    const s = by[i]!, e = by[(i + 1) % 3]!, in_ = (q: readonly number[]): number => (e[0]! - s[0]!) * (q[1]! - s[1]!) - (e[1]! - s[1]!) * (q[0]! - s[0]!);
    const next: (readonly number[])[] = [];
    ring.forEach((q, j) => {
      const r = ring[(j + 1) % ring.length]!, iq = in_(q), ir = in_(r);
      if (iq >= 0) next.push(q);
      if (iq * ir < 0) { const k = iq / (iq - ir); next.push([q[0]! + k * (r[0]! - q[0]!), q[1]! + k * (r[1]! - q[1]!)]); }
    });
    ring = next;
  }
  return ring.length > 2 ? Math.abs(turned(ring)) : 0;
}

// The Christmas lights and the tree (v1 scene/layers/winter.js, its first half), drawn by a lit theme in winter only. An LED
// and its halo are one pair of crossing quads in the `led` role, in `glow` with the driver `festive:led` (0.35 by day, 1 at night);
// v1's points are sprites, which WebGPU has no size for, so the quads are the size v1's halo shows on screen and the glow shader
// draws the LED's sharp core and the halo's soft one in them, as v1's two sprites sum.
// Icicles under a roof path hang in the `icicles` group, which the runtime hides while the roof is not fully shown, with the
// cable (a thin ribbon: a lit theme draws no edges) and the warm wash on the wall behind each run, found by casting rays at
// the building's parts as v1 does.
import { Box3, BufferGeometry, ConeGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Raycaster, Shape, SphereGeometry, Vector3 } from 'three';
import { D2R, clamp, type Vec2, type Vec3 } from '../../core/index.js';
import { box, merge } from '../shapes.js';
import type { Part } from '../types.js';
import { bandOf, type BuildContext } from './context.js';
import { radiusAt, THUJA, type Add } from './winter-snow.js';

const STRAND_STEP = 0.18, LED_GAP = 0.07, DROP = 0.4, DROPS = [1, 0.55, 0.8, 0.35, 0.65];
const NEAR_VERTICAL = 0.5; // a segment rising more than this share of its length
const WRAP_OUT = 0.03, WRAP_TURNS = 9, WRAP_GAP = 0.06; // the string round a tall plant
// v1's halo sprite is 0.45 "size" in point units, which three draws as size x tan(fov / 2) metres at the viewer's 38 degrees field of view;
// the quad is that size in metres (the glow shader sizes the LED inside it: 0.11 of 0.45 at night, 0.05 by day).
const SPRITE = Math.tan((38 / 2) * D2R), HALO_SIZE = 0.45 * SPRITE;
const CABLE_W = 0.015;
// the wall wash under a roof path (v1 winter.js): its top's share of the LED colour, its share down the wall by depth in metres,
// how far behind the cable a wall may stand, the step between the rays, the rays' two depths below the cable, the wash's gap
// off the wall, how far in from a run's end its first ray goes, and how much the wall's distance may change across one piece
const WASH_LEVEL = 0.16, WASH_REACH = 1, WASH_STEP = 0.25, WASH_PROBE = [0.3, 1] as const, WASH_OFF = 0.01, WASH_EDGE = 0.03, WASH_FLAT = 0.05;
const WASH_FADE = [[0, 1], [0.2, 0.72], [0.5, 0.42], [0.9, 0.2], [1.4, 0.07], [2, 0]] as const;
/** The building's parts a ray may hit for a wall: v1 takes every mesh of its building layer but the floors, the roofs and the chimneys. */
const NOT_WALL = new Set(['floor', 'roof', 'chimney']);
/** A ray meets a part from either side. */
const WALL_HIT = new MeshBasicMaterial({ side: DoubleSide });
const STAND = [0.5, 0.03, 0.1] as const, POST_R = 0.035, SKIRT = 0.22, TIERS = 6, LAST_RIM = 0.8, REACH = 2.2;
const SPRUCE_TURNS = 7, SPRUCE_GAP = 0.09, BAUBLE_STEP = 0.26, BAUBLE_R = [0.032, 0.045] as const;
const BAUBLES = ['baubleRed', 'baubleGold', 'baubleSilver'] as const, STAR = [0.1, 0.045, 0.02] as const;

const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** v1's seeded 0..1 sequence (mulberry32), so a build places every light and bauble as v1 does. */
export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Icicles { leds: Vec3[]; wires: Vec3[]; runs: [Vec3, Vec3][]; length: number }

/** One icicle path's LEDs, its cable and strand wires as segment pairs, its segments that carry strands and its length (v1 winter.js icicleLeds). */
export function icicleLeds(path: readonly Vec3[], drop = DROP): Icicles {
  const leds: Vec3[] = [], wires: Vec3[] = [], runs: [Vec3, Vec3][] = [];
  let strand = 0, length = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!, d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = Math.hypot(d[0]!, d[1]!, d[2]!);
    if (!len) continue;
    length += len;
    wires.push(a, b);
    const at = (t: number): Vec3 => lerp3(a, b, t);
    if (Math.abs(d[1]!) >= NEAR_VERTICAL * len) {
      const m = Math.max(1, Math.round(len / LED_GAP));
      for (let j = 0; j < m; j++) leds.push(at((j + 0.5) / m));
      continue;
    }
    runs.push([a, b]);
    const k = Math.max(1, Math.round(len / STRAND_STEP));
    for (let j = 0; j < k; j++) {
      const [x, y, z] = at((j + 0.5) / k), s = drop * DROPS[strand++ % DROPS.length]!, m = Math.max(1, Math.round(s / LED_GAP));
      wires.push([x, y, z], [x, y - s, z]);
      for (let q = 0; q < m; q++) leds.push([x, y - (s * (q + 1)) / m, z]);
    }
  }
  return { leds, wires, runs, length };
}

export interface Tier { y: number; r: number; h: number }
export interface Spruce { pos: Vec2; tiers: Tier[]; radius: (y: number) => number; leds: Vec3[]; baubles: { at: Vec3; r: number; colour: (typeof BAUBLES)[number] }[]; star: Vec3 }

/** A Christmas tree on the floor at `pos`, its tip at `height`, its lowest rim `base` wide: tiers, LED string, baubles, star (v1 winter.js spruce, seeded by pos). */
export function spruce({ pos: [x, z], height: H, base }: { pos: Vec2; height: number; base: number }): Spruce {
  const rand = mulberry(Math.round(x * 1000) * 7919 + Math.round(z * 1000)), R = base / 2, span = H - SKIRT;
  const step = (LAST_RIM * span) / (TIERS - 1);
  const tiers: Tier[] = Array.from({ length: TIERS }, (_, i) => {
    const y = SKIRT + i * step;
    return { y, r: R * (1 - (y - SKIRT) / span) * (i ? 0.94 + 0.08 * rand() : 1), h: i === TIERS - 1 ? H - y : Math.min(H - y, REACH * step) };
  });
  const radius = (y: number): number => tiers.reduce((m, t) => (y >= t.y && y <= t.y + t.h ? Math.max(m, t.r * (1 - (y - t.y) / t.h)) : m), 0);
  const leds: Vec3[] = [], low = SKIRT + 0.04, high = H - 0.12, pitch = (high - low) / SPRUCE_TURNS;
  let a = 0, y = low;
  while (y < high) {
    const r = radius(y) + 0.01;
    leds.push([x + r * Math.cos(a), y, z + r * Math.sin(a)]);
    // one SPRUCE_GAP along the string: round the outline and up by the turns' pitch
    const da = SPRUCE_GAP / Math.hypot(Math.max(r, 0.05), pitch / (2 * Math.PI));
    a += da;
    y += (da / (2 * Math.PI)) * pitch;
  }
  const baubles: Spruce['baubles'] = [];
  tiers.forEach((t) => {
    const n = Math.max(3, Math.round((2 * Math.PI * t.r) / BAUBLE_STEP)), off = rand() * 2 * Math.PI;
    for (let k = 0; k < n; k++) {
      const ang = off + (k * 2 * Math.PI) / n, br = BAUBLE_R[0] + rand() * (BAUBLE_R[1] - BAUBLE_R[0]), r = t.r * 0.9;
      baubles.push({ at: [x + r * Math.cos(ang), t.y - br * 0.6, z + r * Math.sin(ang)], r: br, colour: BAUBLES[Math.floor(rand() * BAUBLES.length)]! });
    }
  });
  return { pos: [x, z], tiers, radius, leds, baubles, star: [x, H + STAR[0] * 0.8, z] };
}

/** Two crossing vertical quads of edge `size` at each point, uv over 0..1 so a glow fades to the quad's edge. */
export function quads(points: readonly Vec3[], size: number): BufferGeometry {
  const h = size / 2, pos = new Float32Array(points.length * 12 * 3), uv = new Float32Array(points.length * 12 * 2);
  const corner: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
  points.forEach(([x, y, z], i) => {
    [0, 1].forEach((q) => corner.forEach(([u, v], k) => {
      const at = i * 12 + q * 6 + k;
      pos.set(q ? [x, y + v * h, z + u * h] : [x + u * h, y + v * h, z], at * 3);
      uv.set([(u + 1) / 2, (v + 1) / 2], at * 2);
    }));
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** A thin square tube of side `w` along each segment pair of `points` (a, b, a, b, ...), merged: the cable, which a lit theme cannot draw as a line. */
export function ribbon(points: readonly Vec3[], w: number): BufferGeometry {
  const n = Math.floor(points.length / 2), pos: number[] = [], nor: number[] = [];
  const h = w / 2, u = new Vector3(), p = new Vector3(), q = new Vector3();
  for (let i = 0; i < n; i++) {
    const a = new Vector3(...points[2 * i]!), b = new Vector3(...points[2 * i + 1]!);
    u.subVectors(b, a);
    if (u.lengthSq() < 1e-12) continue;
    u.normalize();
    // two directions across the cable: the horizontal one, or x for a vertical segment
    p.set(-u.z, 0, u.x);
    if (p.lengthSq() < 1e-6) p.set(1, 0, 0);
    p.normalize();
    q.crossVectors(u, p).normalize();
    for (const [s, t, sn] of [[p, q, 1], [q, p, -1], [p, q, -1], [q, p, 1]] as const) {
      // one side: the face on the s side of the axis, running along t
      const face = (k: number): Vector3 => a.clone().addScaledVector(s, h * sn).addScaledVector(t, h * k);
      const e = [face(-1), face(1), face(1).add(b).sub(a), face(-1).add(b).sub(a)], nn = s.clone().multiplyScalar(sn);
      // wound so the face's front is the outward normal, whichever way the axes happened to turn
      const front = new Vector3().crossVectors(e[1]!.clone().sub(e[0]!), e[2]!.clone().sub(e[0]!)).dot(nn) > 0;
      (front ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).forEach((k) => { pos.push(e[k]!.x, e[k]!.y, e[k]!.z); nor.push(nn.x, nn.y, nn.z); });
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new Float32BufferAttribute(new Float32Array((pos.length / 3) * 2).fill(0.5), 2));
  return g;
}

/**
 * The warm wash on the wall behind each roof run (v1 winter.js wash): along each run every WASH_STEP a ray goes out either way
 * from WASH_PROBE[0] and WASH_PROBE[1] below the cable, and a piece of wash needs the same wall at both depths, flat to
 * WASH_FLAT, so an open front, a lintel or a window gets none; the wash is brightest under the cable and fades down WASH_FADE,
 * tapering to nothing where the wall behind it starts or ends, and runs that meet end to end are one wall. The quads lie on the
 * wall WASH_OFF in front of it; their colour is the share of WASH_LEVEL, and their uv at the middle of a glow so they are full.
 */
export function washOf(runs: readonly [Vec3, Vec3][], walls: readonly BufferGeometry[]): BufferGeometry | null {
  if (!runs.length || !walls.length) return null;
  const probe = new Raycaster(), from = new Vector3(), dir = new Vector3();
  // a run's rays reach WASH_REACH sideways and the deepest probe WASH_PROBE below it: only the parts near that stretch can be hit
  const bounds = walls.map((g) => g.boundingBox ?? (g.computeBoundingBox(), g.boundingBox!));
  const meshes = new Map<number, Mesh>();
  const reach = new Box3();
  let near: Mesh[] = [];
  const wallBehind = (x: number, y: number, z: number, nx: number, nz: number): { d: number; s: number } | null => {
    let best: { d: number; s: number } | null = null;
    probe.far = WASH_REACH;
    for (const s of [1, -1]) {
      probe.set(from.set(x, y, z), dir.set(nx * s, 0, nz * s));
      const hit = probe.intersectObjects(near, false)[0];
      if (hit) { best = { d: hit.distance, s }; probe.far = hit.distance; }
    }
    return best;
  };
  type Edge = { x: number; y: number; z: number; s: number; d: number } | null;
  const pos: number[] = [], col: number[] = [];
  const quad = (p: NonNullable<Edge>, q: NonNullable<Edge>, fp: number, fq: number): void => {
    for (let i = 1; i < WASH_FADE.length; i++) {
      const [h0, v0] = WASH_FADE[i - 1]!, [h1, v1] = WASH_FADE[i]!;
      const p0 = [p.x, p.y - h0, p.z, v0 * fp], q0 = [q.x, q.y - h0, q.z, v0 * fq], q1 = [q.x, q.y - h1, q.z, v1 * fq], p1 = [p.x, p.y - h1, p.z, v1 * fp];
      [p0, q0, q1, p0, q1, p1].forEach(([x, y, z, c]) => { pos.push(x!, y!, z!); col.push(c! * WASH_LEVEL, c! * WASH_LEVEL, c! * WASH_LEVEL); });
    }
  };
  const pieces: { p: Edge; q: Edge; ok: boolean; joined: boolean }[] = [];
  let last: Vec3 | null = null;
  runs.forEach(([a, b]) => {
    const dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz), joined = !!last && a.every((v, k) => v === last![k]);
    last = b;
    if (len < WASH_STEP / 2) return;
    reach.setFromPoints([new Vector3(...a), new Vector3(...b)]).expandByScalar(WASH_REACH + WASH_EDGE);
    reach.min.y -= WASH_PROBE[1];
    near = [];
    walls.forEach((g, i) => {
      if (!bounds[i]!.intersectsBox(reach)) return;
      let m = meshes.get(i);
      if (!m) meshes.set(i, (m = new Mesh<BufferGeometry, MeshBasicMaterial>(g, WALL_HIT)));
      near.push(m);
    });
    const n = Math.round(len / WASH_STEP), nx = -dz / len, nz = dx / len, e = WASH_EDGE / len;
    const edges: Edge[] = Array.from({ length: n + 1 }, (_, i) => {
      const [x, y, z] = lerp3(a, b, clamp(i / n, e, 1 - e));
      const h = wallBehind(x, y - WASH_PROBE[0], z, nx, nz), low = h && wallBehind(x, y - WASH_PROBE[1], z, nx, nz);
      if (!h || !low || low.s !== h.s || Math.abs(low.d - h.d) > WASH_FLAT) return null;
      const d = (h.d - WASH_OFF) * h.s;
      return { x: x + nx * d, y, z: z + nz * d, s: h.s, d: h.d };
    });
    // a piece needs the same wall at both its ends, so the end face of a thin wall takes none
    for (let i = 0; i < n; i++) {
      const p = edges[i]!, q = edges[i + 1]!;
      pieces.push({ p, q, ok: !!(p && q && p.s === q.s && Math.abs(p.d - q.d) < WASH_FLAT), joined: i > 0 || joined });
    }
  });
  pieces.forEach((pc, i) => {
    const next = pieces[i + 1], fp = i > 0 && pc.joined && pieces[i - 1]!.ok ? 1 : 0, fq = next && next.joined && next.ok ? 1 : 0;
    if (pc.ok && (fp || fq)) quad(pc.p!, pc.q!, fp, fq);
  });
  if (!pos.length) return null;
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new Float32BufferAttribute(new Float32Array((pos.length / 3) * 2).fill(0.5), 2));
  g.computeVertexNormals();
  return g;
}

export function buildFestive(ctx: BuildContext, add: Add): void {
  const festive = ctx.model.site?.festive;
  if (!festive) return;
  const lights = (points: readonly Vec3[], extra: Partial<Part>, tag: string): void => {
    if (!points.length) return;
    add({ role: 'led', geometry: quads(points, HALO_SIZE), drive: 'festive:led', season: 'winter', decor: true, tag, ...extra });
  };
  const onRoof: Icicles = { leds: [], wires: [], runs: [], length: 0 }, onGround: Icicles = { leds: [], wires: [], runs: [], length: 0 };
  (festive.icicles ?? []).forEach((ic) => {
    const one = icicleLeds(ic.path, ic.drop ?? DROP), to = ic.ground ? onGround : onRoof;
    to.leds.push(...one.leds);
    to.wires.push(...one.wires);
    to.runs.push(...one.runs);
  });
  // the cable on the roof's runs hangs with the icicles, the ground's stays; the wash lies on the wall behind a roof run
  const cable = (wires: readonly Vec3[], extra: Partial<Part>): void => {
    if (wires.length) add({ role: 'cable', geometry: ribbon(wires, CABLE_W), season: 'winter', decor: true, tag: 'cable', ...extra });
  };
  cable(onRoof.wires, { group: 'icicles' });
  cable(onGround.wires, {});
  const walls = onRoof.runs.length ? ctx.built.filter((p) => p.layer === 'building' && !NOT_WALL.has(p.tag ?? '')).map((p) => p.geometry) : [];
  const wash = washOf(onRoof.runs, walls);
  if (wash) add({ role: 'wash', geometry: wash, drive: 'festive:halo', season: 'winter', decor: true, group: 'icicles', tag: 'wash' });
  lights(onRoof.leds, { group: 'icicles' }, 'icicles');
  const wrap: Vec3[] = [];
  if (festive.planters) {
    (ctx.model.site?.planters ?? []).forEach((p) => {
      if (p.plant !== 'thuja') return;
      const [x0, z0, x1, z1] = p.rect, x = (x0 + x1) / 2, z = (z0 + z1) / 2, y = p.y[1];
      const height = THUJA[THUJA.length - 1]![1] * 0.95, n = Math.round((WRAP_TURNS * 2 * Math.PI * THUJA[1]![0]) / WRAP_GAP);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n, h = t * height, a = t * WRAP_TURNS * 2 * Math.PI, r = radiusAt(THUJA, h) + WRAP_OUT;
        wrap.push([x + r * Math.cos(a), y + h, z + r * Math.sin(a)]);
      }
    });
  }
  lights([...onGround.leds, ...wrap], {}, 'leds');

  // the trees stand indoors, with the ground storey's contents
  const trees = (festive.christmas_trees ?? []).map(spruce), band = bandOf(ctx, ctx.storeys.ground);
  if (!trees.length) return;
  const put = (role: Part['role'], geometry: BufferGeometry, tag: string): void => {
    add({ role, geometry, band, receive: true, season: 'winter', decor: true, tag });
  };
  const q = new Quaternion(), Y = new Vector3(0, 1, 0), at = (p: readonly number[], turn = 0, scale: readonly number[] = [1, 1, 1]): Matrix4 =>
    new Matrix4().compose(new Vector3(p[0], p[1], p[2]), q.setFromAxisAngle(Y, turn), new Vector3(scale[0], scale[1], scale[2]));
  const baked = (geo: BufferGeometry, list: Matrix4[]): BufferGeometry => merge(list.map((m) => geo.clone().applyMatrix4(m)));
  const star = new Shape();
  for (let k = 0; k < 10; k++) {
    const ang = Math.PI / 2 + (k * Math.PI) / 5, r = STAR[k % 2]!;
    if (k) star.lineTo(r * Math.cos(ang), r * Math.sin(ang));
    else star.moveTo(r * Math.cos(ang), r * Math.sin(ang));
  }
  const cone = new ConeGeometry(1, 1, 11), post = new CylinderGeometry(POST_R, POST_R, 1, 8), starGeo = new ExtrudeGeometry(star, { depth: STAR[2], bevelEnabled: false }).translate(0, 0, -STAR[2] / 2), ball = new SphereGeometry(1, 12, 8);
  const cross = [0, Math.PI / 2];
  put('anthracite', baked(box([-STAND[0] / 2, -STAND[1] / 2, STAND[0] / 2, STAND[1] / 2], [-STAND[2] / 2, STAND[2] / 2]), trees.flatMap(({ pos: [x, z] }) => cross.map((t) => at([x, STAND[2] / 2, z], t)))), 'stand');
  put('trunk', baked(post, trees.map(({ pos: [x, z], tiers: [t] }) => at([x, t!.y / 2, z], 0, [1, t!.y, 1]))), 'post');
  // each tier turned against the last, so the cones' facets do not line up
  put('spruce', baked(cone, trees.flatMap(({ pos: [x, z], tiers }) => tiers.map((t, k) => at([x, t.y + t.h / 2, z], k * 0.9, [t.r, t.h, t.r])))), 'cones');
  put('baubleGold', baked(starGeo, trees.flatMap((s) => cross.map((t) => at(s.star, t)))), 'star');
  BAUBLES.forEach((colour) => {
    const list = trees.flatMap((s) => s.baubles.filter((b) => b.colour === colour).map((b) => at(b.at, 0, [b.r, b.r, b.r])));
    if (list.length) put(colour, baked(ball, list), 'baubles');
  });
  lights(trees.flatMap((s) => [...s.leds, s.star]), { band }, 'tree-leds');
}

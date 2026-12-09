// The Christmas lights and the tree (v1 scene/layers/winter.js, its first half), drawn by a lit theme in winter only. An LED
// is two small crossing quads in the `led` role and its halo a larger dim one, both in `glow` with their own drivers
// (`festive:led`, 0.35 by day and 1 at night; `festive:halo`, 0 by day); v1's points are sprites, which WebGPU has no size for.
// Icicles under a roof path hang in the `icicles` group, which the runtime hides while the roof is not fully shown; the cable
// and the wall wash are not drawn (the wash needs the walls' geometry to probe, the cable is a hairline).
import { BufferGeometry, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Matrix4, Quaternion, Shape, SphereGeometry, Vector3 } from 'three';
import type { Vec2, Vec3 } from '../../core/index.js';
import { box, merge } from '../shapes.js';
import type { Part } from '../types.js';
import { bandOf, type BuildContext } from './context.js';
import { radiusAt, THUJA, type Add } from './winter-snow.js';

const STRAND_STEP = 0.18, LED_GAP = 0.07, DROP = 0.4, DROPS = [1, 0.55, 0.8, 0.35, 0.65];
const NEAR_VERTICAL = 0.5; // a segment rising more than this share of its length
const WRAP_OUT = 0.03, WRAP_TURNS = 9, WRAP_GAP = 0.06; // the string round a tall plant
const LED_SIZE = 0.07, HALO_SIZE = 0.45, HALO_LEVEL = 0.13;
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

/** One icicle path's LEDs, its cable and strand wires as segment pairs, its segments that carry strands and its length (winter.js icicleLeds). */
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

/** A Christmas tree on the floor at `pos`, its tip at `height`, its lowest rim `base` wide: tiers, LED string, baubles, star (winter.js spruce, seeded by pos). */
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

const shaded = (g: BufferGeometry, level: number): BufferGeometry => {
  const n = g.attributes.position!.count;
  g.setAttribute('color', new Float32BufferAttribute(new Float32Array(n * 3).fill(level), 3));
  return g;
};

export function buildFestive(ctx: BuildContext, add: Add): void {
  const festive = ctx.model.site?.festive;
  if (!festive) return;
  const lights = (points: readonly Vec3[], extra: Partial<Part>, tag: string): void => {
    if (!points.length) return;
    add({ role: 'led', geometry: shaded(quads(points, HALO_SIZE), HALO_LEVEL), drive: 'festive:halo', season: 'winter', decor: true, tag: `${tag}-halo`, ...extra });
    add({ role: 'led', geometry: quads(points, LED_SIZE), drive: 'festive:led', season: 'winter', decor: true, tag, ...extra });
  };
  const onRoof: Vec3[] = [], onGround: Vec3[] = [];
  (festive.icicles ?? []).forEach((ic) => (ic.ground ? onGround : onRoof).push(...icicleLeds(ic.path, ic.drop ?? DROP).leds));
  lights(onRoof, { group: 'icicles' }, 'icicles');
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
  lights([...onGround, ...wrap], {}, 'leds');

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

// Leaf and twig cards, bare crowns and hedge cards (v1 house3d/scene/photo.js leafCards, crown,
// bareCrown and hedge), as geometry in world space with v1's seeds and draw order, so the counts
// and the shapes match v1's Foto. A card is two triangles with its own shade in `color`; what a
// card looks like is a theme's. The builders call these only when the theme asks for a foliage tier.
import { BufferAttribute, BufferGeometry, CylinderGeometry, Matrix3, Matrix4, Quaternion, Vector3 } from 'three';
import { clamp01 } from '../../core/index.js';
import { lerp, merge, type Range } from '../shapes.js';
import type { FoliageTier } from '../types.js';

/** Sets a card's centre and outward normal. */
type Place = (p: Vector3, nrm: Vector3) => void;
/** One lobe of a crown in its unit sphere: the centre and radius. */
export type Lobe = readonly [centre: Vector3, radius: number];

// per tier: cards per m2 of a crown's ellipsoid and their size in metres (a birch's BIRCH_CARD of it, the
// crown's width over 4 m at most 1); a hedge's cards per m2 of its sides and top, halved in the low tier,
// and their size; the crown's shrink under its cards
const CARDS = { high: 50, low: 11 } as const, CARD = { high: 0.55, low: 1.0 } as const;
const BIRCH_CARD = 0.75, HEDGE_CARDS = 28, HEDGE_CARD = 0.55;
export const CROWN_SHRINK = 0.8;
const TILT = 1.2, PLACE: Range = [0.85, 1.12], GROW: Range = [0.75, 1.25], TINT: Range = [0.85, 1.05];
const CROWN_SHADE: Range = [0.55, 1], HEDGE_SHADE: Range = [0.5, 1];
// a bare crown: per kind its limbs (count, from where up the trunk to the crown's centre, their lean from
// upright in radians, length as a share of the crown's half height), each forking into FORKS children LEVELS
// times (one less in the low tier), each child SHORTEN as long and THIN as thick, turned SPREAD off its parent
// and lifted by rise (a birch's last ones droop); all of it inside REACH of the crown's ellipsoid. Twig cards
// on the lobes like the leaf cards, TWIGS per m2, TWIG metres.
interface Habit { limbs: number; from: Range; lean: Range; length: number; rise: number; droop?: number }
const BARE: Record<string, Habit> = {
  maple: { limbs: 5, from: [0, 0.15], lean: [0.4, 0.7], length: 0.7, rise: 0.25 },
  apple: { limbs: 5, from: [0, 0.1], lean: [0.75, 1.05], length: 0.65, rise: 0.08 },
  birch: { limbs: 9, from: [0.1, 1.7], lean: [0.55, 0.9], length: 0.5, rise: 0.3, droop: -0.6 },
};
const LEVELS = { high: 4, low: 3 } as const, FORKS: Range = [2, 3], SHORTEN = 0.62, THIN = 0.6, SPREAD: Range = [0.35, 0.75], REACH = 0.8, BRANCH_SIDES = 5;
const TWIGS = 2, TWIG = 1.6, TWIG_PLACE: Range = [0.7, 1.0];

const up = (y: number, y0: number, h: number, range: Range): number => lerp(range, clamp01((y - y0) / h));
const crownArea = ([a, b]: Range): number => 4 * Math.PI * ((a * a + 2 * a * b) / 3);
/** How many cards an area in m2 gets, half in the low tier. */
const cardCount = (perM2: number, area: number, tier: FoliageTier): number => Math.round(perM2 * area * (tier === 'low' ? 0.5 : 1));

/** k drawn from weights w (their sum total) by rand. */
function pick(w: readonly number[], total: number, rand: () => number): number {
  let t = rand() * total, k = 0;
  while (k < w.length - 1 && (t -= w[k]!) > 0) k++;
  return k;
}

/**
 * n cards of size s, placed by `at`, each turned to its normal tilted by TILT and about it, grown by GROW,
 * shaded by shade(p) times a tint: one non-indexed geometry (position, normal, uv, color), two triangles a card.
 */
function cardSheet(n: number, size: number, at: Place, shade: (p: Vector3) => number, rand: () => number): BufferGeometry {
  const pos = new Float32Array(n * 18), nor = new Float32Array(n * 18), uvs = new Float32Array(n * 12), col = new Float32Array(n * 18);
  const q = new Quaternion(), roll = new Quaternion(), z = new Vector3(0, 0, 1), d = new Vector3();
  const m4 = new Matrix4(), p = new Vector3(), nrm = new Vector3(), sc = new Vector3(), v = new Vector3();
  const corner = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]] as const, tri = [0, 1, 2, 0, 2, 3] as const;
  for (let i = 0; i < n; i++) {
    at(p, nrm);
    d.set(nrm.x + (rand() - 0.5) * TILT, nrm.y + (rand() - 0.5) * TILT, nrm.z + (rand() - 0.5) * TILT).normalize();
    q.setFromUnitVectors(z, d);
    q.premultiply(roll.setFromAxisAngle(d, rand() * 2 * Math.PI));
    const k = size * (GROW[0] + (GROW[1] - GROW[0]) * rand());
    m4.compose(p, q, sc.set(k, k, k));
    const grey = shade(p) * (TINT[0] + (TINT[1] - TINT[0]) * rand());
    tri.forEach((c, j) => {
      const [cx, cy] = corner[c], o = (i * 6 + j) * 3;
      v.set(cx, cy, 0).applyMatrix4(m4).toArray(pos, o);
      d.toArray(nor, o);
      col.fill(grey, o, o + 3);
      uvs[(i * 6 + j) * 2] = cx + 0.5;
      uvs[(i * 6 + j) * 2 + 1] = cy + 0.5;
    });
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setAttribute('uv', new BufferAttribute(uvs, 2));
  g.setAttribute('color', new BufferAttribute(col, 3));
  return g;
}

/** A tree as the foliage builders read it. */
export interface CrownSpec {
  kind: string;
  lobes: readonly Lobe[];
  /** The crown ellipsoid's centre. */
  centre: readonly [number, number, number];
  /** Its radii: across (x and z) and up. */
  radii: readonly [number, number];
}

/** A point on a crown: one of its lobes (by their size), out from its centre by place. */
function onLobes({ lobes, centre: [x, cy, z], radii: [a, b] }: CrownSpec, place: Range, rand: () => number): Place {
  const w = lobes.map(([, r]) => r * r), total = w.reduce((s, v) => s + v, 0), u = new Vector3();
  return (p, nrm) => {
    const [c, r] = lobes[pick(w, total, rand)]!;
    u.set(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize();
    nrm.copy(c).addScaledVector(u, r * lerp(place, rand()));
    p.set(x + nrm.x * a, cy + nrm.y * b, z + nrm.z * a);
    nrm.normalize();
  };
}

/** A card's shade by its height on the crown: darker underneath. */
const crownShade = ({ centre: [, cy], radii: [, b] }: CrownSpec) => (p: Vector3): number => up(p.y, cy - b, 2 * b, CROWN_SHADE);

/** A crown's leaf cards (v1 look.crown, its seed `cards ${id}`). */
export function crownCards(tier: FoliageTier, tree: CrownSpec, crown: number, rand: () => number): BufferGeometry {
  const size = CARD[tier] * Math.min(1, crown / 4) * (tree.kind === 'birch' ? BIRCH_CARD : 1);
  return cardSheet(Math.round(CARDS[tier] * crownArea(tree.radii)), size, onLobes(tree, PLACE, rand), crownShade(tree), rand);
}

/** What v1's look.bareCrown reads of a tree besides its crown: the trunk's top and end, its width. */
interface BareSpec extends CrownSpec {
  top: number;
  end: number;
  width: number;
}

/** A bare crown (v1 look.bareCrown, its seed `bare ${id}`): its forked branches, a birch's leader and the twig cards. */
export function bareCrown(tier: FoliageTier, tree: BareSpec, rand: () => number): { branches: BufferGeometry | null; leader: BufferGeometry | null; twigs: BufferGeometry } {
  const { kind, top, end, width, centre: [x, cy, z], radii: [a, b] } = tree;
  const habit = BARE[kind] ?? BARE.maple!, geos: BufferGeometry[] = [], levels = LEVELS[tier];
  const yUp = new Vector3(0, 1, 0), q = new Vector3(), axis = new Vector3();
  // the point p pulled inside REACH of the crown's ellipsoid
  const inside = (p: Vector3): Vector3 => {
    q.set((p.x - x) / a, (p.y - cy) / b, (p.z - z) / a);
    const r = q.length();
    if (r > REACH) p.set(x + ((q.x * REACH) / r) * a, cy + ((q.y * REACH) / r) * b, z + ((q.z * REACH) / r) * a);
    return p;
  };
  const piece = (p: Vector3, e: Vector3, w0: number, w1: number): BufferGeometry | null => {
    const len = p.distanceTo(e);
    if (len < 0.02) return null;
    const g = new CylinderGeometry(w1, w0, len, BRANCH_SIDES, 1, true);
    g.applyQuaternion(new Quaternion().setFromUnitVectors(yUp, e.clone().sub(p).normalize()));
    g.translate((p.x + e.x) / 2, (p.y + e.y) / 2, (p.z + e.z) / 2);
    g.deleteAttribute('uv');
    return g;
  };
  const grow = (p: Vector3, dir: Vector3, len: number, w: number, level: number): void => {
    const e = inside(p.clone().addScaledVector(dir, len)), g = piece(p, e, w, w * THIN);
    if (g) geos.push(g);
    if (level >= levels) return;
    const n = FORKS[0] + Math.floor(rand() * (FORKS[1] - FORKS[0] + 1)), last = level + 1 === levels;
    for (let i = 0; i < n; i++) {
      axis.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(dir).normalize();
      const d = dir.clone().applyAxisAngle(axis, lerp(SPREAD, rand()));
      d.y += last && habit.droop ? habit.droop : habit.rise;
      grow(e, d.normalize(), len * SHORTEN, w * THIN, level + 1);
    }
  };
  const h = b * habit.length, turn = rand() * 2 * Math.PI;
  for (let i = 0; i < habit.limbs; i++) {
    const t = (i + rand() * 0.6) / habit.limbs, from = top + (end - top) * lerp(habit.from, t);
    const az = turn + i * 2 * Math.PI * 0.618 + (rand() - 0.5) * 0.5, lean = lerp(habit.lean, rand());
    const dir = new Vector3(Math.sin(lean) * Math.cos(az), Math.cos(lean), Math.sin(lean) * Math.sin(az));
    grow(new Vector3(x, from, z), dir, h * (1 - 0.3 * t), width * 0.45 * (1 - 0.4 * t), 1);
  }
  // a crown too small for a branch piece (under 2 cm) has none
  const branches = geos.length ? merge(geos) : null;
  const leader = kind === 'birch' ? piece(new Vector3(x, end, z), inside(new Vector3(x, cy + b, z)), width * 0.3, width * 0.08) : null;
  const twigs = cardSheet(cardCount(TWIGS, crownArea(tree.radii), tier), TWIG, onLobes(tree, TWIG_PLACE, rand), crownShade(tree), rand);
  return { branches, leader, twigs };
}

/** The leaf cards of one hedge's sides and top (v1 look.hedge, its seed `cards hedge ${k}`): `matrix` places its box (length L, height H, width W) in the world. */
export function hedgeCards(tier: FoliageTier, L: number, H: number, W: number, matrix: Matrix4, rand: () => number): { sides: BufferGeometry; top: BufferGeometry } {
  const nm = new Matrix3().getNormalMatrix(matrix);
  const place = (side: boolean): Place => (p, nrm) => {
    const along = (rand() - 0.5) * L;
    if (side) {
      const s = rand() < 0.5 ? -1 : 1;
      p.set(along, -H / 2 + rand() * Math.max(0, H - (HEDGE_CARD * GROW[1]) / 2), s * (W / 2 - 0.02));
      nrm.set(0, 0, s);
    } else {
      p.set(along, H / 2 - 0.05, (rand() - 0.5) * W * 0.9);
      nrm.set(0, 1, 0);
    }
    p.applyMatrix4(matrix);
    nrm.applyMatrix3(nm).normalize();
  };
  const shade = (p: Vector3): number => up(p.y, 0, H, HEDGE_SHADE);
  const sides = cardSheet(cardCount(HEDGE_CARDS, 2 * L * H, tier), HEDGE_CARD, place(true), shade, rand);
  const top = cardSheet(cardCount(HEDGE_CARDS, L * W, tier), HEDGE_CARD, place(false), shade, rand);
  return { sides, top };
}

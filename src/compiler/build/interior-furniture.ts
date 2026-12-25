// The interior layer's furniture (v1 house3d/scene/layers/interior.js): every item as boxes and
// cylinders shaped by its kind, one baked part each (v1 instances them; batching replaces that).
// The simple style draws every item as its own box or cylinder with an outline: the part that
// equals that box is edges 'solid'; the rest of a shaped item is its detail, not decor.
import { BoxGeometry, CylinderGeometry, Matrix4, PlaneGeometry, Quaternion, Vector3, type BufferGeometry } from 'three';
import type { Furniture } from '../../core/index.js';
import { box, bake } from '../shapes.js';
import type { MaterialRole, Part } from '../types.js';
import { bandOf, type BuildContext, type PartInit } from './context.js';
import { FRONT_D, frontsOf, front, ring, type PartFn, type R4 } from './interior-units.js';

// each kind's main surface; a circle item is a cylinder in it, except a table
const MAIN: Record<string, string> = {
  bed: 'oak', headboard: 'fabric', wardrobe: 'cabinet', sofa: 'sofa', table: 'oak', desk: 'oak',
  counter: 'cabinet', cabinet: 'oak', bath: 'sanitary', bench: 'oak', appliance: 'unit', rug: 'rug',
  toilet: 'sanitary', mirror: 'mirror', washer: 'white', bookcase: 'kitchen', chair: 'shell', office_chair: 'sofa',
  plant: 'leaf', picture: 'canvas', stair: 'oak', landing: 'oak',
};
// an item's finish other than the kitchen's: the surfaces its kitchen and kitchenTop parts and its
// handles take, a 'role:surface' keeping the part's role under another surface
const FINISHES: Record<string, Record<string, string>> = {
  anthracite: { kitchen: 'anthracite', kitchenTop: 'kitchenTop:anthracite', handle: 'steel' },
  white: { kitchen: 'white', kitchenTop: 'kitchenTop:white' },
  dark_oak: { oak: 'darkOak', kitchen: 'darkOak', kitchenTop: 'darkOak' },
  medium_oak: { oak: 'mediumOak', kitchen: 'mediumOak', kitchenTop: 'mediumOak' },
};
// the kinds whose rect edge nearest a wall carries their head (the toilet) or their back (the washer)
const WALL_SIDE: Record<string, 'head' | 'back'> = { toilet: 'head', washer: 'back' };
const TOP = 0.04, LEG = 0.05, LEG_IN = 0.03, PANEL = 0.03; // tables and desks
const PILLOW_PER = 0.9, PILLOW_L = 0.38, GROOVE = 0.01, DOOR_W = 0.55;
const SLAT = 0.09, SLAT_GAP = 0.02, SLAT_T = 0.03, SUPPORT = 0.05;
const PLINTH = 0.1, PLINTH_BACK = 0.06, WORKTOP = 0.04, OVERHANG = 0.02, TALL_SPLIT = 0.9;
const HOOD_T = 0.04;
const PLEAT = 0.12, PLEAT_DEPTH = 0.02, PLEAT_SEGMENTS = 8, PLEAT_SHADE = 0.3;
const SEAT_W = 0.8, CUSHION_GAP = 0.012;
const BASIN_TOP = 0.08, TAP_H = 0.14, TAP = 0.025, SPOUT = 0.1, BASIN_W = 0.42, BASIN_D = 0.3, BASIN_RIM = 0.05;
const BOWL_H = 0.22, SEAT_T = 0.02, FLUSH_W = 0.22, FLUSH_H = 0.15, FLUSH_T = 0.012;
const MIRROR_EDGE = 0.02, BOOK_T = 0.02, BOOK_STEP = 0.35;
const CHAIR_SEAT = 0.46, CHAIR_SEAT_T = 0.04, CHAIR_LEG = 0.035, CHAIR_BACK = 0.03, CHAIR_BRACE = 0.012, CHAIR_BRACE_Y = 0.25;
const OFFICE_SEAT = 0.5, OFFICE_CUSHION = 0.09, OFFICE_BACK = 0.12, OFFICE_INSET = 0.05, OFFICE_ARM = 0.05, OFFICE_BASE = 0.05;
const POT_H = 0.3, VASE_H = 0.5, PICTURE_FRAME = 0.03;
const ART: readonly (readonly [string, string, string])[] = [['artA', 'artB', 'artC'], ['artD', 'artC', 'artA'], ['artB', 'artD', 'bloom']];
const BRUSH_ART = ART.length, STROKE_T = 0.006, STROKE_STEP = 0.0007;
const STROKES: readonly (readonly [number, number, number, number, string])[] = [
  [0, 0.72, 0.62, 1, 'brushB'], [0.3, 1, 0.7, 0.9, 'brushA'], [0, 0.55, 0.38, 0.6, 'brushA'],
  [0.4, 1, 0.3, 0.52, 'brushD'], [0.08, 0.86, 0.12, 0.3, 'brushB'], [0.5, 0.95, 0.05, 0.16, 'brushD'],
  [0.15, 0.6, 0.78, 0.86, 'brushC'], [0.62, 0.9, 0.44, 0.48, 'brushC'], [0.05, 0.38, 0.2, 0.24, 'brushC'],
];
const DOOR_R = 0.33, STRIP_H = 0.07, BAR_T = 0.012, BAR_STEP = 0.1, LUMPS = 3;
const STAIR_RISE = 0.18, TREAD = 0.04;
const CYLINDER_SEGMENTS = 16;
const NEAR = 1e-6;

interface ItemFrame {
  L: number;
  D: number;
  /** A part given in the item's frame as a world rect. */
  box: (s0: number, s1: number, d0: number, d1: number) => R4;
  alongX: boolean;
  frontSign: 1 | -1;
}

type Lean = (name: string, s0: number, s1: number, d0: number, d1: number, y0: number, y1: number, t: number) => void;
interface ShapeArgs {
  part: PartFn;
  world: (name: string, rect: R4, y0: number, y1: number) => void;
  cyl: (name: string, x: number, z: number, r: number, y0: number, y1: number) => void;
  lean: Lean;
  L: number;
  D: number;
  y0: number;
  y1: number;
  h: number;
  floor: number;
  item: Furniture;
  rect: R4;
  frame: ItemFrame;
}
type Shape = (a: ShapeArgs) => void;

// the strip w wide along a rect's edge x0, x1, z0 or z1
const band = (r: R4, edge: string, w: number): R4 =>
  ((
    { x0: [r[0], r[1], r[0] + w, r[3]], x1: [r[2] - w, r[1], r[2], r[3]], z0: [r[0], r[1], r[2], r[1] + w], z1: [r[0], r[3] - w, r[2], r[3]] } as Record<string, R4>
  )[edge] ?? r);
// a sofa's or chair's back edge without one named: the side nearer a wall
const backOf = (item: Furniture, { alongX, frontSign }: ItemFrame): string[] => item.back ?? [alongX ? (frontSign > 0 ? 'z0' : 'z1') : frontSign > 0 ? 'x0' : 'x1'];
// a rect pulled in by w on each of its named edges
const shrink = (r: R4, edges: readonly string[], w: number): R4 => [r[0] + (edges.includes('x0') ? w : 0), r[1] + (edges.includes('z0') ? w : 0), r[2] - (edges.includes('x1') ? w : 0), r[3] - (edges.includes('z1') ? w : 0)];
const ALL_EDGES = ['x0', 'x1', 'z0', 'z1'];
// two bars t thick crossing at a rect's centre, end inset in from its edges, centred on height y
function cross(world: ShapeArgs['world'], name: string, r: R4, end: number, t: number, y: number): void {
  const cx = (r[0] + r[2]) / 2, cz = (r[1] + r[3]) / 2;
  world(name, [r[0] + end, cz - t / 2, r[2] - end, cz + t / 2], y - t / 2, y + t / 2);
  world(name, [cx - t / 2, r[1] + end, cx + t / 2, r[3] - end], y - t / 2, y + t / 2);
}
// a table's or desk's top: the item's own slab when it floats over its floor, else TOP at y1
const underTop = (y0: number, y1: number, floor: number): number => (y0 > floor ? y0 : y1 - TOP);
// a table's or desk's top on four legs or, for a desk, two side panels down to its floor
function legs({ part, L, D, y0, y1, floor }: ShapeArgs, panels: boolean): void {
  const under = underTop(y0, y1, floor);
  part('oak', 0, L, 0, D, under, y1);
  if (panels) {
    part('oak', LEG_IN, LEG_IN + PANEL, LEG_IN, D - LEG_IN, floor, under);
    part('oak', L - LEG_IN - PANEL, L - LEG_IN, LEG_IN, D - LEG_IN, floor, under);
    return;
  }
  for (const [s0, s1] of [[LEG_IN, LEG_IN + LEG], [L - LEG_IN - LEG, L - LEG_IN]] as const)
    for (const [d0, d1] of [[LEG_IN, LEG_IN + LEG], [D - LEG_IN - LEG, D - LEG_IN]] as const) part('oak', s0, s1, d0, d1, floor, under);
}

// the shapes, each from its frame: part(name, s0, s1, d0, d1, y0, y1), with L the length, D the
// depth, y0 and y1 the item's own heights
const SHAPES: Record<string, Shape> = {
  bed({ part, L, D, y0, h }) {
    // a light grey sheet, white pillows at the head, the cover over the rest
    const base = y0 + 0.45 * h, top = y0 + 0.8 * h, m = 0.03;
    part('oak', 0, L, 0, D, y0, base);
    part('interior', m, L - m, m, D - m, base, top);
    part('fabric', 0.42 * L, L - 0.02, 0.02, D - 0.02, base + 0.02, top + 0.01);
    const n = Math.max(1, Math.round(D / PILLOW_PER)), gap = 0.05, w = (D - 2 * m - (n + 1) * gap) / n;
    for (let k = 0; k < n; k++) part('linen', m + 0.04, m + 0.04 + PILLOW_L, m + gap + k * (w + gap), m + gap + k * (w + gap) + w, top, y0 + h);
  },
  headboard({ part, L, D, y0, h }) { part('fabric', 0, L, 0, D, y0, y0 + h); },
  wardrobe({ part, L, D, y0, y1 }) {
    const plinth = 0.08;
    part('worktop', 0, L, 0, D - 0.05, y0, y0 + plinth);
    part('cabinet', 0, L, 0, D - 0.003, y0 + plinth, y1);
    const n = Math.max(1, Math.round(L / DOOR_W));
    for (let k = 1; k < n; k++) part('worktop', (k * L) / n - GROOVE / 2, (k * L) / n + GROOVE / 2, D - 0.006, D, y0 + plinth + 0.02, y1 - 0.02);
  },
  sofa({ world, item, rect, frame, y0, h }) {
    // back and arm name the rect's edges that carry one, so two items can join into a corner
    // sofa; without them the back is on the side nearer a wall and an arm on each end
    const short = Math.min(rect[2] - rect[0], rect[3] - rect[1]);
    const backs = backOf(item, frame);
    const arms = item.arm ?? (frame.alongX ? ['x0', 'x1'] : ['z0', 'z1']);
    const armW = Math.min(0.22, short / 4), backW = Math.min(0.14, short / 3), cushion = Math.min(0.14, short / 4), foot = 0.04, inset = 0.03;
    const under = y0 + 0.12 * h, base = y0 + 0.34 * h, seat = y0 + 0.55 * h, armTop = y0 + 0.72 * h, top = y0 + h;
    // cushions side by side along the rect's longer side, a small gap between them
    const cushions = (r: R4, a: number, b: number): void => {
      const onX = r[2] - r[0] >= r[3] - r[1], lo = onX ? r[0] : r[1], len = (onX ? r[2] : r[3]) - lo, n = Math.max(1, Math.round(len / SEAT_W));
      for (let k = 0; k < n; k++) {
        const c0 = lo + (k * len) / n + CUSHION_GAP / 2, c1 = lo + ((k + 1) * len) / n - CUSHION_GAP / 2;
        world('sofa', onX ? [c0, r[1], c1, r[3]] : [r[0], c0, r[2], c1], a, b);
      }
    };
    for (const [x, z] of [[rect[0] + inset, rect[1] + inset], [rect[2] - inset - foot, rect[1] + inset], [rect[0] + inset, rect[3] - inset - foot], [rect[2] - inset - foot, rect[3] - inset - foot]] as const)
      world('handle', [x, z, x + foot, z + foot], y0, under);
    world('sofa', rect, under, base);
    for (const e of backs) world('sofa', band(rect, e, backW), base, y0 + 0.86 * h);
    for (const e of arms) world('sofa', band(rect, e, armW), base, armTop);
    const inner = shrink(shrink(rect, arms, armW), backs, backW), seats = shrink(inner, backs, cushion);
    cushions(seats, base, seat);
    // the back cushions along z take the corner, those along x stop at them
    for (const e of backs) cushions(band(e.startsWith('z') ? inner : [inner[0], seats[1], inner[2], seats[3]], e, cushion), base, top);
  },
  chair({ world, item, rect: r, frame, y0, y1 }) {
    // a moulded plastic shell, its seat and a back along the back edge up to y1, on four wooden
    // legs braced by a steel cross
    const back = backOf(item, frame)[0] ?? 'z0', seat = y0 + CHAIR_SEAT, l = CHAIR_LEG;
    for (const [x, z] of [[r[0], r[1]], [r[2] - l, r[1]], [r[0], r[3] - l], [r[2] - l, r[3] - l]] as const) world('oak', [x, z, x + l, z + l], y0, seat - CHAIR_SEAT_T);
    cross(world, 'steel', r, l, CHAIR_BRACE, y0 + CHAIR_BRACE_Y);
    world('shell', r, seat - CHAIR_SEAT_T, seat);
    world('shell', band(r, back, CHAIR_BACK), seat, y1);
  },
  office_chair({ world, item, rect: r, frame, y0, y1 }) {
    // a cross of a base, a steel column, a cushion, a tall back and two arms
    const back = backOf(item, frame)[0] ?? 'z0', seat = y0 + OFFICE_SEAT;
    const cx = (r[0] + r[2]) / 2, cz = (r[1] + r[3]) / 2, b = OFFICE_BASE / 4;
    cross(world, 'handle', r, 0, OFFICE_BASE, y0 + OFFICE_BASE / 2);
    world('steel', [cx - b, cz - b, cx + b, cz + b], y0 + OFFICE_BASE, seat - OFFICE_CUSHION);
    const top = shrink(r, ALL_EDGES, OFFICE_INSET);
    world('sofa', top, seat - OFFICE_CUSHION, seat);
    world('sofa', band(top, back, OFFICE_BACK), seat, y1);
    const sides = back.startsWith('z') ? ['x0', 'x1'] : ['z0', 'z1'];
    for (const e of sides) world('handle', band(top, e, OFFICE_ARM), seat + 0.18, seat + 0.22);
  },
  plant({ cyl, item, rect, y0, y1 }) {
    // a pot, a short stem and a rounded crown of three offset cylinders; with bloom a taller
    // vase, a smaller crown and flower heads above it
    const [x0, z0, x1, z1] = rect, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, R = Math.min(x1 - x0, z1 - z0) / 2, h = y1 - y0;
    const at = (f: number): number => y0 + f * h, pot = at(item.bloom ? VASE_H : POT_H);
    cyl('pot', cx, cz, (item.bloom ? 0.4 : 0.62) * R, y0, pot);
    if (item.bloom) {
      cyl('leaf', cx, cz, 0.6 * R, pot, at(0.78));
      for (const [dx, dz] of [[0.3, 0], [-0.2, 0.25], [-0.15, -0.3]] as const) cyl('bloom', cx + dx * R, cz + dz * R, 0.3 * R, at(0.72), y1);
      return;
    }
    cyl('trunk', cx, cz, Math.min(0.02, 0.08 * R), pot, at(0.5));
    cyl('leaf', cx, cz, 0.85 * R, at(0.42), at(0.74));
    cyl('leaf', cx + 0.15 * R, cz - 0.1 * R, 0.7 * R, at(0.62), at(0.9));
    cyl('leaf', cx - 0.15 * R, cz + 0.12 * R, 0.55 * R, at(0.82), y1);
  },
  picture({ part, item, L, D, y0, y1 }) {
    // a black frame round a canvas with three colour fields, a ground, a sky and a sun, each in
    // a layer of its own a little prouder than the last, so none fight for the same plane
    const h = y1 - y0, f = Math.min(PICTURE_FRAME, L / 6, h / 6);
    const inner = h - 2 * f, s = Math.min(L, h) * 0.18, d = (k: number): number => D * (0.4 + 0.2 * k);
    part('handle', 0, L, 0, d(0), y0, y1);
    if (item.art === BRUSH_ART) {
      // each stroke a slab off the ground, the later ones a hair prouder, so no two faces share a plane
      const w = L - 2 * f, front = (k: number): number => Math.min(D, d(1) + STROKE_T + STROKE_STEP * k);
      part('brushGround', f, L - f, d(0), d(1), y0 + f, y1 - f);
      STROKES.forEach(([s0, s1, lo, hi, colour], k) => part(colour, f + s0 * w, f + s1 * w, d(1), front(k), y0 + f + lo * inner, y0 + f + hi * inner));
      return;
    }
    const [a, b, c] = ART[item.art || 0] ?? (['artA', 'artB', 'artC'] as const);
    part('canvas', f, L - f, d(0), d(1), y0 + f, y1 - f);
    part(a, f, L - f, d(1), d(2), y0 + f, y0 + f + 0.4 * inner);
    part(b, f, L - f, d(1), d(2), y0 + f + 0.55 * inner, y1 - f);
    part(c, 0.62 * L, 0.62 * L + s, d(2), D, y1 - f - 0.12 * h - s, y1 - f - 0.12 * h);
  },
  table(o) { legs(o, false); },
  desk(o) { legs(o, true); },
  counter({ part, L, D, y0, y1 }) {
    const kick = 0.1;
    part('worktop', 0, L, 0, D - 0.07, y0, y0 + kick);
    part('cabinet', 0, L, 0, D - 0.02, y0 + kick, y1 - TOP);
    part('worktop', 0, L, 0, D, y1 - TOP, y1);
  },
  cabinet({ part, L, D, y0, y1 }) {
    const plinth = 0.05;
    part('worktop', 0, L, 0, D - 0.04, y0, y0 + plinth);
    part('oak', 0, L, 0, D, y0 + plinth, y1);
  },
  bath({ part, L, D, y0, y1 }) {
    const rim = 0.08, low = 0.04;
    part('sanitary', 0, L, 0, D, y0, y1 - low);
    ring(part, 'sanitary', 0, L, 0, D, rim, y1 - low, y1);
    part('interior', rim, L - rim, rim, D - rim, y1 - low, y1 - low + 0.005);
  },
  bench({ part, L, D, y0, y1 }) {
    const n = Math.max(1, Math.floor((D + SLAT_GAP) / (SLAT + SLAT_GAP))), off = (D - (n * SLAT + (n - 1) * SLAT_GAP)) / 2;
    for (let k = 0; k < n; k++) part('oak', 0, L, off + k * (SLAT + SLAT_GAP), off + k * (SLAT + SLAT_GAP) + SLAT, y1 - SLAT_T, y1);
    part('oak', 0, SUPPORT, 0, D, y0, y1 - SLAT_T);
    part('oak', L - SUPPORT, L, 0, D, y0, y1 - SLAT_T);
  },
  appliance({ part, L, D, y0, y1 }) { part('unit', 0, L, 0, D, y0, y1); },
  base_units(o) {
    const { part, L, D, y0, y1 } = o, top = y1 - WORKTOP, face = D - OVERHANG;
    part('kitchen', 0, L, 0, face - PLINTH_BACK, y0, y0 + PLINTH);
    part('kitchen', 0, L, 0, face - FRONT_D, y0 + PLINTH, top);
    part('kitchenTop', 0, L, 0, D, top, y1);
    frontsOf(o, (type, a, b) => front(part, type, a, b, face, y0 + PLINTH, top, 'top'));
  },
  wall_units(o) {
    const { part, L, D, y0, y1 } = o;
    part('kitchen', 0, L, 0, D - FRONT_D, y0, y1);
    frontsOf(o, (type, a, b) => front(part, type, a, b, D, y0, y1, 'bottom'));
  },
  tall_units(o) {
    const { part, L, D, y0, y1 } = o, split = Math.min(y1, y0 + TALL_SPLIT);
    part('kitchen', 0, L, 0, D - PLINTH_BACK, y0, y0 + PLINTH);
    part('kitchen', 0, L, 0, D - FRONT_D, y0 + PLINTH, y1);
    frontsOf(o, (type, a, b) => {
      // doors divide at the split; an oven or a stack of drawers is one front
      if (type !== 'door' && type !== 'glass') return front(part, type, a, b, D, y0 + PLINTH, y1, 'top');
      front(part, type, a, b, D, y0 + PLINTH, split, 'top');
      if (y1 > split) front(part, type, a, b, D, split, y1, 'bottom');
    });
  },
  vanity(o) {
    // hung on the wall: the carcass and fronts with no plinth, a porcelain top with its basins
    // sunk in it, evenly along, and a tap behind each
    const { part, item, L, D, y0, y1 } = o, face = D - OVERHANG, n = item.basins ?? 1;
    const sink = y1 - Math.min(TAP_H, (y1 - y0) / 3), top = sink - Math.min(BASIN_TOP, (sink - y0) / 3);
    part('kitchen', 0, L, 0, face - FRONT_D, y0, top);
    frontsOf(o, (type, a, b) => front(part, type, a, b, face, y0, top, 'top'));
    // a basin keeps a rim round it, however small the vanity, and stays over the carcass
    const bw = Math.min(BASIN_W, Math.max(L / n - 2 * BASIN_RIM, (0.6 * L) / n));
    const bd = Math.min(BASIN_D, Math.max(D - 3 * BASIN_RIM, 0.5 * D));
    const d0 = Math.min(Math.max(2 * BASIN_RIM, (D - bd) / 2 + BASIN_RIM / 2), D / 4), d1 = Math.min(d0 + bd, face - FRONT_D);
    // the top around the basins: strips behind and in front of them, and the rims between
    part('sanitary', 0, L, 0, d0, top, sink);
    part('sanitary', 0, L, d1, D, top, sink);
    let at = 0;
    for (let k = 0; k < n; k++) {
      const c = ((k + 0.5) * L) / n, s0 = c - bw / 2, s1 = c + bw / 2;
      part('sanitary', at, s0, d0, d1, top, sink);
      at = s1;
      // the bowl's floor on the carcass top, and its drain
      part('sanitary', s0, s1, d0, d1, top, top + 0.004);
      part('steel', c - 0.02, c + 0.02, (d0 + d1) / 2 - 0.02, (d0 + d1) / 2 + 0.02, top + 0.004, top + 0.007);
      // the tap: a post on the top behind the basin and a spout reaching over it
      const tb = Math.max(0, d0 - BASIN_RIM - TAP / 2);
      part('steel', c - TAP / 2, c + TAP / 2, tb, tb + TAP, sink, y1);
      part('steel', c - TAP / 2, c + TAP / 2, tb + TAP, Math.min(d1, tb + TAP + SPOUT), y1 - TAP, y1);
    }
    part('sanitary', at, L, d0, d1, top, sink);
  },
  toilet({ part, L, D, y0, y1 }) {
    // hung on the wall: a bowl tapering from the wall to its front, a seat ring and, higher up
    // the wall, the flush plate; s runs from the wall
    const bowl = Math.min(y1, y0 + BOWL_H), seat = bowl - SEAT_T, back = Math.min(0.16, L / 3);
    part('sanitary', 0, back, 0, D, y0, seat);
    part('sanitary', back, L - 0.06, 0.05 * D, 0.95 * D, y0 + 0.04, seat);
    part('sanitary', L - 0.06, L - 0.01, 0.2 * D, 0.8 * D, y0 + 0.08, seat);
    // the seat: a ring round the opening, the bowl's inside a little below it
    const r = Math.min(0.06, D / 5), s0 = Math.max(0, back - 0.04), s1 = L;
    ring(part, 'sanitary', s0, s1, 0, D, r, seat, bowl);
    part('interior', s0 + r, s1 - r, r, D - r, seat - 0.03, seat - 0.026);
    if (y1 - bowl > FLUSH_H + 0.1) {
      const w = Math.min(FLUSH_W, D * 0.8);
      part('sanitary', 0, FLUSH_T, (D - w) / 2, (D + w) / 2, y1 - FLUSH_H, y1);
      part('steel', FLUSH_T, FLUSH_T + 0.004, D / 2 - w / 4, D / 2 + w / 4, y1 - FLUSH_H * 0.7, y1 - FLUSH_H * 0.3);
    }
  },
  mirror({ part, L, D, y0, y1 }) {
    // the glass in a lit edge, flush with it
    const e = Math.min(MIRROR_EDGE, L / 4, (y1 - y0) / 4);
    part('mirror', e, L - e, 0, D, y0 + e, y1 - e);
    part('sanitary', 0, L, 0, D, y0, y0 + e);
    part('sanitary', 0, L, 0, D, y1 - e, y1);
    part('sanitary', 0, e, 0, D, y0 + e, y1 - e);
    part('sanitary', L - e, L, 0, D, y0 + e, y1 - e);
  },
  washer({ part, L, D, y0, y1 }) {
    // a white box, the control strip along its top front and a dark round door below it, the
    // door's round drawn as two crossed slabs inside a steel ring
    const h = y1 - y0, face = D - 0.01, r = DOOR_R * Math.min(L, h), cy = y0 + 0.45 * h, c = L / 2;
    part('white', 0, L, 0, face, y0, y1);
    part('handle', 0.04, L - 0.04, face, D, y1 - STRIP_H - 0.02, y1 - 0.02);
    part('steel', c - r, c + r, face, D - 0.004, cy - 0.7 * r, cy + 0.7 * r);
    part('steel', c - 0.7 * r, c + 0.7 * r, face, D - 0.004, cy - r, cy + r);
    part('blackGlass', c - 0.85 * r, c + 0.85 * r, face, D, cy - 0.55 * r, cy + 0.55 * r);
    part('blackGlass', c - 0.55 * r, c + 0.55 * r, face, D, cy - 0.85 * r, cy + 0.85 * r);
  },
  stove({ part, L, D, y0, y1 }) {
    // a dark steel cage on a base, filled with stones heaped a little at the top
    const base = y0 + Math.min(0.12, (y1 - y0) / 5), heap = Math.max(base, y1 - 0.06), t = BAR_T;
    part('handle', 0, L, 0, D, y0, base);
    part('stones', t, L - t, t, D - t, base, heap);
    for (let a = 0; a < LUMPS; a++)
      for (let b = 0; b < LUMPS; b++) {
        const s0 = t + (a * (L - 2 * t)) / LUMPS, d0 = t + (b * (D - 2 * t)) / LUMPS;
        const rise = 0.02 + 0.04 * (((a * 7 + b * 3) % 5) / 4);
        part('stones', s0 + 0.01, s0 + (L - 2 * t) / LUMPS - 0.01, d0 + 0.01, d0 + (D - 2 * t) / LUMPS - 0.01, heap, Math.min(y1, heap + rise));
      }
    // upright bars round all four sides, about BAR_STEP apart, the corners' bars on the s sides
    const bars = (len: number): number[] => {
      const n = Math.max(1, Math.round((len - t) / BAR_STEP));
      return Array.from({ length: n + 1 }, (_, k) => (k * (len - t)) / n);
    };
    for (const s of bars(L)) {
      part('handle', s, s + t, 0, t, base, y1);
      part('handle', s, s + t, D - t, D, base, y1);
    }
    for (const d of bars(D).slice(1, -1)) {
      part('handle', 0, t, d, d + t, base, y1);
      part('handle', L - t, L, d, d + t, base, y1);
    }
  },
  bookcase({ part, L, D, y0, y1 }) {
    // open shelves: a back, two sides and a shelf every BOOK_STEP from the bottom board to the top
    const t = Math.min(BOOK_T, L / 6);
    part('kitchen', 0, L, 0, t, y0, y1);
    part('kitchen', 0, t, t, D, y0, y1);
    part('kitchen', L - t, L, t, D, y0, y1);
    const n = Math.max(1, Math.round((y1 - y0 - t) / BOOK_STEP));
    for (let k = 0; k <= n; k++) {
      const y = y0 + (k * (y1 - y0 - t)) / n;
      part('kitchen', t, L - t, t, D, y, y + t);
    }
  },
  hood({ part, lean, L, D, y0, y1 }) {
    // the glass leans out from the wall as it falls, its low edge at the front
    const slab = y0 + Math.min(0.42, 0.5 * (y1 - y0)), chimney = Math.min(0.28, L / 2), deep = Math.min(0.26, D);
    lean('blackGlass', 0, L, deep, D, y0, slab, HOOD_T);
    part('steel', (L - chimney) / 2, (L + chimney) / 2, 0, deep, y0 + 0.5 * (slab - y0), y1);
  },
  shelf({ part, L, D, y0, y1 }) {
    const board = Math.min(0.04, y1 - y0), bracket = 0.02, inset = Math.min(0.12, L / 5);
    part('oak', 0, L, 0, D, y1 - board, y1);
    for (const s of [inset, L - inset - bracket]) part('handle', s, s + bracket, 0, D * 0.75, y0, y1 - board);
  },
  tv({ part, L, D, y0, y1 }) {
    const foot = Math.min(0.05, (y1 - y0) / 6), panel = Math.min(0.05, D / 2), at = (D - panel) / 2;
    part('handle', L * 0.3, L * 0.7, 0, D, y0, y0 + 0.012);
    part('handle', L * 0.46, L * 0.54, at, at + panel, y0 + 0.012, y0 + foot);
    part('blackGlass', 0, L, at, at + panel * 0.7, y0 + foot, y1);
    part('screen', 0.008, L - 0.008, at + panel * 0.7, at + panel, y0 + foot + 0.008, y1 - 0.008);
  },
  rug({ part, L, D, y0, y1 }) {
    const edge = Math.min(0.03, Math.min(L, D) / 4);
    part('rug', 0, L, 0, D, y0, y0 + 0.6 * (y1 - y0));
    part('rug', edge, L - edge, edge, D - edge, y0, y1);
  },
  stair({ world, item, rect, y0, y1, floor }) {
    // n steps from y0 to y1 along the rect towards its edge up, each a white block from the
    // floor under an oak tread
    const [x0, z0, x1, z1] = rect, up = item.up ?? 'x1', alongX = up.startsWith('x'), rising = up.endsWith('1');
    const lo = alongX ? x0 : z0, hi = alongX ? x1 : z1, n = Math.max(1, Math.round((y1 - y0) / STAIR_RISE));
    const run = (hi - lo) / n, rise = (y1 - y0) / n;
    for (let k = 0; k < n; k++) {
      const a = rising ? lo + k * run : hi - (k + 1) * run, top = y0 + (k + 1) * rise;
      const r: R4 = alongX ? [a, z0, a + run, z1] : [x0, a, x1, a + run];
      world('white', r, floor, top - TREAD);
      world('oak', r, top - TREAD, top);
    }
  },
  landing({ world, rect, y1, floor }) {
    world('white', rect, floor, y1 - TREAD);
    world('oak', rect, y1 - TREAD, y1);
  },
};

const IDENTITY = new Quaternion();
const near = (a: number, b: number): boolean => Math.abs(a - b) < NEAR;

/** The furniture of every storey, plus the splashbacks and curtains, as parts through `add`. */
export function furnitureParts(ctx: BuildContext, add: (p: PartInit) => Part): void {
  const walls = ctx.model.walls ?? [];
  const items = ctx.model.furniture ?? [];
  // every non-panel wall's two face segments, for which way an item faces
  const faces = walls.filter((w) => w.finish !== 'panel').flatMap((w) => {
    const dx = w.b[0] - w.a[0], dz = w.b[1] - w.a[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    return ([1, -1] as const).map((s): [[number, number], [number, number]] => {
      const ox = -uz * s * (w.t / 2), oz = ux * s * (w.t / 2);
      return [[w.a[0] + ox, w.a[1] + oz], [w.b[0] + ox, w.b[1] + oz]];
    });
  });
  const faceDist = ([x, z]: readonly [number, number]): number =>
    Math.min(...faces.map(([a, b]) => {
      const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
    }));

  // item f's own frame: s along its long side from the head end, d across from the back side
  function frameOf(f: Furniture, [x0, z0, x1, z1]: R4): ItemFrame {
    let alongX = f.along ? f.along === 'x' : x1 - x0 >= z1 - z0, wallLo = true;
    const side = f.kind ? WALL_SIDE[f.kind] : undefined;
    if (side) {
      // the edge nearest a wall: x0, x1, z0 or z1; a head on an x edge runs the item along x,
      // a back on one runs it along z
      const mids = ([[x0, (z0 + z1) / 2], [x1, (z0 + z1) / 2], [(x0 + x1) / 2, z0], [(x0 + x1) / 2, z1]] as const).map(faceDist);
      const edge = mids.indexOf(Math.min(...mids));
      alongX = edge < 2 === (side === 'head');
      wallLo = edge % 2 === 0;
    }
    const [l0, l1, c0, c1] = alongX ? [x0, x1, z0, z1] : [z0, z1, x0, x1];
    const pt = (l: number, c: number): [number, number] => (alongX ? [l, c] : [c, l]);
    const backLo = faceDist(pt((l0 + l1) / 2, c0)) <= faceDist(pt((l0 + l1) / 2, c1));
    let headLo = true;
    if (side === 'head') headLo = wallLo;
    else if (f.kind === 'bed') {
      // a headboard touching a short end, else the end nearer a wall face, the lower on a tie
      const touches = (l: number): boolean => items.some((h) => {
        if (h.kind !== 'headboard' || !h.rect) return false;
        const [hl0, hl1, hc0, hc1] = alongX ? [h.rect[0], h.rect[2], h.rect[1], h.rect[3]] : [h.rect[1], h.rect[3], h.rect[0], h.rect[2]];
        return hc0 < c1 && hc1 > c0 && Math.min(Math.abs(hl0 - l), Math.abs(hl1 - l)) < 0.05;
      });
      const lo = touches(l0), hi = touches(l1);
      headLo = lo !== hi ? lo : faceDist(pt(l0, (c0 + c1) / 2)) <= faceDist(pt(l1, (c0 + c1) / 2)) + 1e-9;
    }
    const boxIn = (s0: number, s1: number, d0: number, d1: number): R4 => {
      const [la, lb] = headLo ? [l0 + s0, l0 + s1] : [l1 - s1, l1 - s0];
      const [ca, cb] = backLo ? [c0 + d0, c0 + d1] : [c1 - d1, c1 - d0];
      return alongX ? [la, ca, lb, cb] : [ca, la, cb, lb];
    };
    return { L: l1 - l0, D: c1 - c0, box: boxIn, alongX, frontSign: backLo ? 1 : -1 };
  }

  items.forEach((f) => {
    const [y0, y1] = f.y;
    const storey = ctx.storeyOf(f), floor = ctx.storeys.list[storey]?.floor ?? 0, band0 = bandOf(ctx, storey);
    const surf = (name: string): string => (f.finish ? FINISHES[f.finish]?.[name] : undefined) ?? name;
    // a theme that draws a plant's model takes this slot, fitted to the plant's box, and drops its shapes
    const replaces = f.kind === 'plant' ? (f.bloom ? 'plant-bloom' : 'plant') : undefined;
    const plantBox = f.circle ? [f.circle[0] - f.circle[2], f.circle[1] - f.circle[2], f.circle[0] + f.circle[2], f.circle[1] + f.circle[2]] as const : f.rect;
    if (replaces && plantBox) {
      const [px0, pz0, px1, pz1] = plantBox;
      ctx.slots.push({ kind: replaces, group: 'static', band: band0, cast: false, receive: true, at: [(px0 + px1) / 2, y0, (pz0 + pz1) / 2], turn: 0, fit: [px1 - px0, y1 - y0, pz1 - pz0] });
    }
    const roleOf = (name: string): MaterialRole => name.split(':')[0] as MaterialRole;
    // a furniture part: the item's own box or cylinder is what the simple style outlines
    const emit = (name: string, geometry: BufferGeometry, whole: boolean, tag = 'furniture'): void => {
      add({ role: roleOf(name), geometry, band: band0, cast: false, receive: true, edges: whole ? 'solid' : 'none', tag, ...(replaces && { replaces }) });
    };
    const rectBox = (name: string, rect: R4, a: number, b: number): void => {
      if (rect[2] - rect[0] < 0.005 || rect[3] - rect[1] < 0.005 || b - a < 0.002) return;
      const r = f.rect;
      emit(surf(name), box(rect, [a, b]), !!r && rect.every((v, k) => near(v, r[k] as number)) && near(a, y0) && near(b, y1));
    };
    const cylinder = (name: string, x: number, z: number, r: number, a: number, b: number, whole = false): void => {
      const geo = new CylinderGeometry(1, 1, 1, CYLINDER_SEGMENTS);
      emit(surf(name), bake(geo, new Matrix4().compose(new Vector3(x, (a + b) / 2, z), IDENTITY, new Vector3(r, b - a, r))), whole);
    };
    if (f.circle) {
      const [x, z, r] = f.circle;
      if (f.kind !== 'table') return cylinder((f.kind && MAIN[f.kind]) || 'furniture', x, z, r, y0, y1, true);
      const under = underTop(y0, y1, floor);
      cylinder('oak', x, z, r, under, y1);
      cylinder('oak', x, z, Math.min(0.06, r / 3), floor, under);
      return;
    }
    const rect = f.rect;
    if (!rect) return;
    if (f.kind === 'splashback') {
      // a thin slab on its rect, its UVs in metres along the wall and up it
      const alongX = rect[2] - rect[0] >= rect[3] - rect[1], geo = box(rect, [y0, y1]), pos = geo.attributes.position!, uv = geo.attributes.uv!;
      for (let k = 0; k < pos.count; k++) uv.setXY(k, alongX ? pos.getX(k) : pos.getZ(k), pos.getY(k));
      add({ role: 'splash', geometry: geo, band: band0, receive: true, edges: 'solid', tag: 'splashback' });
      return;
    }
    if (f.kind === 'curtain') {
      // one sheet waved in pleats across the rect's short side, hung along its long side
      const [x0, z0, x1, z1] = rect, alongX = x1 - x0 >= z1 - z0;
      const len = alongX ? x1 - x0 : z1 - z0, deep = alongX ? z1 - z0 : x1 - x0, amp = Math.min(PLEAT_DEPTH, Math.max(0, deep / 2 - 0.002));
      const pleats = Math.max(1, Math.round(len / PLEAT)), segs = pleats * PLEAT_SEGMENTS;
      const geo = new PlaneGeometry(len, y1 - y0, segs, 1), pos = geo.attributes.position!;
      for (let k = 0; k < pos.count; k++) pos.setZ(k, amp * Math.sin((pos.getX(k) / len + 0.5) * pleats * 2 * Math.PI));
      geo.computeVertexNormals();
      // a sheer scatters the light, so its folds shade softly
      const nor = geo.attributes.normal!;
      for (let k = 0; k < nor.count; k++) nor.setXYZ(k, nor.getX(k) * PLEAT_SHADE, nor.getY(k) * PLEAT_SHADE, nor.getZ(k));
      geo.normalizeNormals();
      if (!alongX) geo.rotateY(Math.PI / 2);
      geo.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      add({ role: 'sheer', geometry: geo, band: band0, tag: 'curtain' });
      return;
    }
    const shape = f.kind ? SHAPES[f.kind] : undefined;
    if (!shape) return rectBox('furniture', rect, y0, y1);
    const frame = frameOf(f, rect), { L, D, box: boxIn, alongX, frontSign } = frame;
    // a slab t thick across the item, its high edge at depth d0 and height y1, its low edge at
    // depth d1 and height y0, kept inside that box
    const lean: Lean = (name, s0, s1, d0, d1, a, b, t) => {
      const [x0, z0, x1, z1] = boxIn(s0, s1, d0, d1), run = d1 - d0, rise = b - a, angle = Math.atan2(rise, run);
      // too shallow or too low to lean inside its box: an upright slab
      if (run <= t || rise <= t) return rectBox(name, [x0, z0, x1, z1], a, b);
      const len = Math.min((run - t * Math.sin(angle)) / Math.cos(angle), (rise - t * Math.cos(angle)) / Math.sin(angle));
      const axis = alongX ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1), turn = (alongX ? frontSign : -frontSign) * angle;
      const m = new Matrix4().compose(new Vector3((x0 + x1) / 2, (a + b) / 2, (z0 + z1) / 2), new Quaternion().setFromAxisAngle(axis, turn), alongX ? new Vector3(x1 - x0, t, len) : new Vector3(len, t, z1 - z0));
      emit(surf(name), bake(new BoxGeometry(1, 1, 1), m), false);
    };
    shape({
      part: (name, s0, s1, d0, d1, a, b) => rectBox(name, boxIn(s0, s1, d0, d1), a, b),
      world: rectBox,
      cyl: (name, x, z, r, a, b) => cylinder(name, x, z, r, a, b),
      lean, L, D, y0, y1, h: y1 - y0, floor, item: f, rect, frame,
    });
  });
}

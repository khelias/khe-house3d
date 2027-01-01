// A wall's length and what its openings may be: inside the wall along it, under its top and its cut, of a
// positive size with the sill at or over the storey's floor, clear of each other (a window over a door
// is fine), and a door's sidelights as docs/model-format.md says (v1 house3d_model._sidelights_ok).
import type { Report } from './geometry-rules.js';
import { isObj, list } from './rule-util.js';
import type { Obj } from './rule-util.js';
import { isNum } from './util.js';

/** A sidelight's width at least: its frame and some glass. */
const SIDELIGHT_MIN = 0.1;
/** The leaf a door's sidelights leave, at least. */
const DOOR_LEAF_MIN = 0.6;
const EPS = 1e-6;
/** How far apart, at most, a wall's top is read over an opening: a roof may dip between two wings. */
const TOP_STEP = 0.1;
/** A wall shorter than this has no direction to lay it out along. */
const LENGTH_MIN = 0.001;

interface Span { j: number; kind: string; x0: number; x1: number; y0: number; y1: number }

/**
 * `a` and `b` are the wall's ends, `floor` its storey's, `topAt` its top at a plan point as the wall
 * is drawn (absolute, null when it cannot be read), `cut` the height the wall is cut at (building.ts
 * draws no opening across or over it), 0 for none.
 */
export function openingRules(path: string, w: Obj, a: readonly number[], b: readonly number[], floor: number, topAt: (x: number, z: number) => number | null, cut: number, bad: Report): void {
  const [ax = 0, az = 0] = a, [bx = 0, bz = 0] = b;
  const length = Math.hypot(bx - ax, bz - az);
  if (length < LENGTH_MIN) return bad(path, `the wall has no length: a ${JSON.stringify(a)} and b ${JSON.stringify(b)} are the same point`);
  const ux = (bx - ax) / length, uz = (bz - az) / length, half = isNum(w.t) ? w.t / 2 : 0;
  // the lowest the top comes over a stretch, on both faces: under a roof it follows the slope across the thickness
  const lowest = (x0: number, x1: number): number => {
    const steps = Math.max(1, Math.ceil((x1 - x0) / TOP_STEP));
    let low = Infinity;
    for (let i = 0; i <= steps; i++) {
      const u = x0 + ((x1 - x0) * i) / steps;
      for (const z of [-half, half]) low = Math.min(low, topAt(ax + ux * u - uz * z, az + uz * u + ux * z) ?? Infinity);
    }
    return low;
  };
  const placed: Span[] = [];
  list(w.openings).forEach((o, j) => {
    if (!isObj(o)) return;
    const at = `${path}/openings/${j}`, kind = typeof o.kind === 'string' ? o.kind : 'opening';
    sidelightRules(`${at}/sidelights`, o, kind, bad);
    if (!isNum(o.c) || !isNum(o.w) || !isNum(o.h)) return; // the schema's to report
    const sill = isNum(o.sill) ? o.sill : 0;
    if (o.w <= 0) bad(at, `${kind}: width ${o.w} must be above 0`);
    if (o.h <= 0) bad(at, `${kind}: height ${o.h} must be above 0`);
    if (sill < 0) bad(at, `${kind}: sill ${sill} is below the floor, it must be 0 or more`);
    if (o.w <= 0 || o.h <= 0 || sill < 0) return;
    // a door's hole is cut from the floor whatever its sill, so it covers that much of the wall
    const s: Span = { j, kind, x0: o.c - o.w / 2, x1: o.c + o.w / 2, y0: kind === 'window' ? sill : 0, y1: sill + o.h };
    if (s.x0 < -EPS || s.x1 > length + EPS) bad(at, `${kind}: span ${s.x0.toFixed(3)}..${s.x1.toFixed(3)} is outside the wall (length ${length.toFixed(3)})`);
    else {
      const top = lowest(s.x0, s.x1);
      const cuts = cut !== 0 && cut < top - EPS, limit = cuts ? cut : top;
      if (floor + s.y1 > limit + EPS) bad(at, `${kind}: its top ${(floor + s.y1).toFixed(2)} (floor ${floor} + sill ${sill} + height ${o.h}) is above the ${cuts ? "storey's cut" : "wall's top"} ${limit.toFixed(2)}`);
    }
    const other = placed.find((p) => Math.min(p.x1, s.x1) - Math.max(p.x0, s.x0) > EPS && Math.min(p.y1, s.y1) - Math.max(p.y0, s.y0) > EPS);
    if (other) bad(at, `${kind} overlaps openings[${other.j}] (a ${other.kind}) of the same wall`);
    placed.push(s);
  });
}

function sidelightRules(path: string, o: Obj, kind: string, bad: Report): void {
  if (!Array.isArray(o.sidelights)) return;
  if (kind !== 'door') return bad(path, `${kind}: only a door may have sidelights`);
  if (['glass', 'glass_c', 'hinge', 'swing', 'open'].some((k) => Object.hasOwn(o, k))) bad(path, 'door: sidelights are not for a door with glass, hinge, swing or open');
  const lights = o.sidelights.filter(isObj);
  if (new Set(lights.map((s) => s.end)).size !== lights.length) bad(path, 'door: at most one sidelight at each end');
  for (const s of lights) {
    if (isNum(s.w) && s.w < SIDELIGHT_MIN) bad(path, `door: sidelight width ${s.w} is under ${SIDELIGHT_MIN} m`);
  }
  if (!isNum(o.w) || !lights.every((s) => isNum(s.w))) return;
  const leaf = lights.reduce((rest, s) => rest - (s.w as number), o.w);
  if (leaf < DOOR_LEAF_MIN - EPS) bad(path, `door: sidelights leave the leaf ${leaf.toFixed(2)} m of its width ${o.w}, it needs ${DOOR_LEAF_MIN}`);
}

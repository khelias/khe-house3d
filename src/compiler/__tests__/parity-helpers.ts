// Parity of a compiled layer with v1's lit geometry: summed triangles, summed world-space
// surface area and bounding box against v1's real style (v1-stats.json, from
// scripts/house3d-v1-stats.mjs, parts the compiler defers already left out), before batching
// and after merging.
import { Box3, BufferGeometry, Vector3 } from 'three';
import { expect } from 'vitest';
import { loadModel, storeysOf, type HouseModel } from '../../core/index.js';
import { fixtureText } from '../../core/__tests__/helpers.js';
import { batchParts, drawn } from '../batch.js';
import { collectParts } from '../index.js';
import { ROLES, isLight, type LayerId, type Part } from '../types.js';
import { BY_ROLE, PLAIN_FINISH } from './options.js';
import stats from './v1-stats.json';

// float32 positions baked at build against v1's matrices applied in double: a few 1e-6 m of drift
export const AREA_REL = 1e-5, BBOX_M = 1e-4;
/**
 * The building's area against v1's: v2's wall tops, corner boards and fillers follow the roof across their thickness and v1's are flat
 * (roof-closed.test.ts), which moved the fixtures' building area by 0.005 to 0.2 %; its triangles and bounding box still match.
 */
export const BUILDING_AREA_REL = 2.5e-3;

/** Roles whose v1 counterparts are Points, lines or sprites, so no mesh parity: the glows, the festive LEDs, the cable and the car's lamps. */
const DRAWN_OTHERWISE = new Set<string>([...ROLES.filter(isLight), 'led', 'cable', 'carLamp', 'carLampRear']);

export const FIXTURES = ['fixture-model.md', 'fixture-twostorey.md', 'fixture-storeys.md', 'fixture-demo.md'] as const;
export type Fixture = (typeof FIXTURES)[number];

export interface V1Layer { objects: number; lines: number; triangles: number; area: number; bbox: [number[], number[]] | null; points?: Record<string, number> }
/** One named part of a layer, as v1 counts it: meshes (an instanced mesh once), triangles, area and box. */
export interface V1Part { count: number; triangles: number; area: number; bbox: [number[], number[]] | null }
/** What the stats script records of winter: the layer's icicle paths, plant strings and trees, and the snow parts by layer. */
export interface V1Winter { icicles: { leds: number; length: number; lift: boolean }[]; plants: number; trees: { leds: number; baubles: number }[]; parts: Record<string, Record<string, V1Part>> }
interface V1Real { layers: Record<string, V1Layer>; winter?: V1Winter; gateOpen?: V1Layer }
const v1 = stats as unknown as Record<string, { real: V1Real }>;

/** v1's real-style record of a fixture: its layers, winter block and open drive gate. */
export const v1Real = (fixture: Fixture): V1Real => v1[fixture]!.real;

/** Parts equal v1's part in triangles, area and box (a part v1 has none of is empty). */
export function expectPartParity(label: string, got: readonly Part[] | readonly BufferGeometry[], want: V1Part | V1Layer | undefined): void {
  const g = geoStats(got.map((p) => ('geometry' in p ? p.geometry : p)));
  expect(g.triangles, `${label} triangles`).toBe(want?.triangles ?? 0);
  if (!want?.bbox) {
    expect(g.bbox.isEmpty(), `${label} bbox`).toBe(true);
    return;
  }
  expect(Math.abs(g.area - want.area) / Math.max(want.area, 1e-9), `${label} relative area`).toBeLessThan(AREA_REL);
  [g.bbox.min, g.bbox.max].forEach((p, k) => p.toArray().forEach((v, d) => expect(Math.abs(v - want.bbox![k]![d]!), `${label} bbox ${k}:${d}`).toBeLessThan(BBOX_M)));
}

export const modelOf = (fixture: Fixture): HouseModel => loadModel(fixtureText(fixture));

export interface GeoStats { triangles: number; area: number; bbox: Box3 }

export function geoStats(geos: readonly BufferGeometry[]): GeoStats {
  const bbox = new Box3();
  let triangles = 0, area = 0;
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), ab = new Vector3(), ac = new Vector3();
  for (const g of geos) {
    const pos = g.attributes.position!, index = g.index;
    const n = (index ? index.count : pos.count) / 3;
    triangles += n;
    for (let k = 0; k < pos.count; k++) bbox.expandByPoint(a.fromBufferAttribute(pos, k));
    for (let t = 0; t < n; t++) {
      const i = (j: number): number => (index ? index.getX(t * 3 + j) : t * 3 + j);
      a.fromBufferAttribute(pos, i(0)); b.fromBufferAttribute(pos, i(1)); c.fromBufferAttribute(pos, i(2));
      area += ab.subVectors(b, a).cross(ac.subVectors(c, a)).length() / 2;
    }
  }
  return { triangles, area, bbox };
}

/** The layer's compiled parts equal v1's real-style layer, and so do they once merged. */
export function expectLayerParity(fixture: Fixture, layer: LayerId, all: Part[] = collectParts(modelOf(fixture), layer)): void {
  // v1's real style is the one with decor, so the parts a decor-drawing theme draws. What v2 draws another way is left out here and
  // compared in its own suite: the festive LEDs and halos (v1's Points, counted by the `points` tally: parity-festive.test.ts), the
  // cable (a LineSegments in v1, a ribbon in v2), the car's lamps and the fans' outline ribbon (lines in v1), and the other `glow`
  // parts the fixtures, lights and doorglow layers hide by day (v1's stats leave them out, a layer's `wash` and `halo` with them).
  // v1's stats are taken with every roof on, where its cut walls' caps are not counted (they show while the band over the cut is lifted): the `cuts` group
  const parts = all.filter((p) => drawn(p, BY_ROLE) && !DRAWN_OTHERWISE.has(p.role) && p.tag !== 'fan-line' && p.group !== 'cuts');
  const want = v1[fixture]!.real.layers[layer];
  if (!want) {
    expect(parts, `${fixture} ${layer}: v1 builds no such layer`).toEqual([]);
    return;
  }
  const bands = storeysOf(modelOf(fixture)).list.length;
  const check = (label: string, got: GeoStats): void => {
    expect(got.triangles, `${fixture} ${layer} ${label} triangles`).toBe(want.triangles);
    expect(Math.abs(got.area - want.area) / Math.max(want.area, 1e-9), `${fixture} ${layer} ${label} relative area`).toBeLessThan(layer === 'building' ? BUILDING_AREA_REL : AREA_REL);
    if (want.bbox) {
      expect(got.bbox.isEmpty(), `${fixture} ${layer} ${label} bbox`).toBe(false);
      [got.bbox.min, got.bbox.max].forEach((p, k) => p.toArray().forEach((v, d) => expect(Math.abs(v - want.bbox![k]![d]!), `${fixture} ${layer} ${label} bbox ${k}:${d}`).toBeLessThan(BBOX_M)));
    } else expect(got.bbox.isEmpty()).toBe(true);
  };
  check('parts', geoStats(parts.map((p) => p.geometry)));
  const scene = batchParts(parts, bands, BY_ROLE, PLAIN_FINISH);
  check('merged', geoStats(scene.batches.map((b) => b.geometry)));
}

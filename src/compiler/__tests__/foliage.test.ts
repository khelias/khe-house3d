// A foliage tier (what Foto asks for): leaf cards on the crowns and hedges, bare crowns' branches and twig cards,
// against v1's Foto (v1-stats.json `foliage`, from scripts/house3d-v1-stats.mjs) in counts, area and bounding box.
import { Box3, Vector3 } from 'three';
import { describe, expect, test } from 'vitest';
import { collectParts } from '../index.js';
import type { FoliageTier, Part } from '../types.js';
import stats from './v1-stats.json';
import { AREA_REL, BBOX_M, FIXTURES, geoStats, modelOf, type Fixture } from './parity-helpers.js';

interface V1Part { count: number; triangles: number; area: number; bbox: [number[], number[]] | null }
type V1Foliage = Record<FoliageTier, Record<'crownCards' | 'hedgeCards' | 'twigCards' | 'branches', V1Part>>;
const v1 = (f: Fixture, tier: FoliageTier): V1Foliage[FoliageTier] => (stats as unknown as Record<string, { foliage: V1Foliage }>)[f]!.foliage[tier];

const TIERS: readonly FoliageTier[] = ['high', 'low'];
const parts = (f: Fixture, tier: FoliageTier): Part[] => collectParts(modelOf(f), undefined, [], [], tier);

function matches(label: string, got: Part[], want: V1Part, cards: boolean): void {
  const g = geoStats(got.map((p) => p.geometry));
  expect(g.triangles, `${label} triangles`).toBe(want.triangles);
  if (cards) expect(got.reduce((n, p) => n + p.geometry.attributes.position!.count / 6, 0), `${label} cards`).toBe(want.count);
  if (!want.bbox) {
    expect(g.bbox.isEmpty(), `${label} bbox`).toBe(true);
    return;
  }
  expect(Math.abs(g.area - want.area) / Math.max(want.area, 1e-9), `${label} area`).toBeLessThan(AREA_REL);
  [g.bbox.min, g.bbox.max].forEach((p, k) => p.toArray().forEach((v, d) => expect(Math.abs(v - want.bbox![k]![d]!), `${label} bbox ${k}:${d}`).toBeLessThan(BBOX_M)));
}

describe.each(TIERS)('foliage tier %s', (tier) => {
  test.each(FIXTURES)('cards, twigs and branches match v1 on %s', (f) => {
    const all = parts(f, tier), want = v1(f, tier);
    matches('crown cards', all.filter((p) => p.role === 'leafCard'), want.crownCards, true);
    matches('hedge cards', all.filter((p) => p.role === 'hedgeCard'), want.hedgeCards, true);
    matches('twig cards', all.filter((p) => p.role === 'bareCard' || p.role === 'birchCard'), want.twigCards, true);
    matches('branches', all.filter((p) => p.layer === 'trees' && p.tag === 'branch'), want.branches, false);
  });
});

describe('what the tier draws on fixture-demo', () => {
  const all = parts('fixture-demo.md', 'high'), trees = modelOf('fixture-demo.md').site.trees!;
  const of = (role: string): Part[] => all.filter((p) => p.role === role);
  test('the crown is a dark body at 0.8 in summer, its cards summer-only, the twig cards winter-only, all casting', () => {
    expect(of('crown')).toEqual([]);
    expect(of('hedge').filter((p) => p.tag === 'hedge')).toEqual([]);
    expect(of('crownUnder')).toHaveLength(trees.length);
    expect(of('crownUnder').every((p) => p.season === 'summer' && p.cast)).toBe(true);
    expect(of('leafCard').every((p) => p.season === 'summer' && p.cast)).toBe(true);
    expect([...of('bareCard'), ...of('birchCard')].every((p) => p.season === 'winter' && p.cast)).toBe(true);
    expect(of('birchCard')).toHaveLength(trees.filter((t) => t.kind === 'birch').length);
    expect(of('bareCard')).toHaveLength(trees.filter((t) => t.kind !== 'birch').length);
    // a hedge's top is summer's, its sides come twice, in the leaf tint and in winter's own role
    expect(of('hedgeCard').every((p) => p.cast && p.season === 'summer')).toBe(true);
    expect(of('hedgeWinter').length).toBeGreaterThan(0);
    expect(of('hedgeWinter').every((p) => p.cast && p.season === 'winter' && p.tag === 'cards-winter')).toBe(true);
    expect(of('hedgeUnder').every((p) => p.season === undefined && p.cast)).toBe(true);
  });
  test('the dark body is the crown shrunk to 0.8 about its centre', () => {
    const plain = collectParts(modelOf('fixture-demo.md'), 'trees').filter((p) => p.tag === 'crown');
    const size = (ps: Part[]): number[] => ps.map((p) => new Box3().setFromBufferAttribute(p.geometry.attributes.position as never).getSize(new Vector3()).toArray()).flat();
    const a = size(plain), b = size(of('crownUnder'));
    a.forEach((v, i) => expect(b[i]! / v).toBeCloseTo(0.8, 4));
  });
  test('branches stand in every season, forked (a birch has its leader in bark), in place of the struts', () => {
    const branches = all.filter((p) => p.layer === 'trees' && p.tag === 'branch');
    expect(branches.every((p) => p.season === undefined && p.cast && !p.decor)).toBe(true);
    expect(branches.filter((p) => p.role === 'bark')).toHaveLength(trees.filter((t) => t.kind === 'birch').length);
    expect(branches.filter((p) => p.role === 'trunk')).toHaveLength(trees.length);
  });
  test('the cards come with a grey shade, a uv and a normal, two triangles each', () => {
    for (const p of of('leafCard')) {
      const g = p.geometry, n = g.attributes.position!.count;
      expect(n % 6).toBe(0);
      expect(g.attributes.color!.count).toBe(n);
      expect(g.attributes.uv!.count).toBe(n);
      expect(g.attributes.normal!.count).toBe(n);
    }
  });
});

describe('without a tier', () => {
  test("no card, twig, branch or tuft is built and no part has a season but the winter layer's", () => {
    const all = collectParts(modelOf('fixture-demo.md'));
    expect(all.some((p) => p.season !== undefined && p.layer !== 'winter' && p.role !== 'snow' && p.role !== 'hedgeWinter')).toBe(false);
    expect(all.some((p) => ['leafCard', 'hedgeCard', 'bareCard', 'birchCard', 'crownUnder', 'hedgeUnder', 'tuft'].includes(p.role))).toBe(false);
  });
  test('the same model gives the same cards twice', () => {
    const cards = (): number[] => parts('fixture-demo.md', 'high').filter((p) => p.role === 'leafCard').flatMap((p) => [...(p.geometry.attributes.position!.array as Float32Array).slice(0, 30)]);
    expect(cards()).toEqual(cards());
  });
});

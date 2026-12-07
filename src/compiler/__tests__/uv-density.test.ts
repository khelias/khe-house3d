// UV density parity: for every patterned surface v1 draws (v1-uvs.json, from scripts/house3d-v1-uvs.mjs),
// the compiler's parts of that role carry UVs at the same density, summed |uv area| over summed world
// area, so a theme's texture repeat reads the same on v2's geometry as on v1's. Before batching.
import { Vector3, type BufferGeometry } from 'three';
import { describe, expect, test } from 'vitest';
import { collectParts } from '../index.js';
import type { Part } from '../types.js';
import { FIXTURES, modelOf, type Fixture } from './parity-helpers.js';
import v1json from './v1-uvs.json';

interface Density { world: number; uv: number; ratio: number }
const v1 = v1json as unknown as Record<Fixture, Record<string, Density>>;

// the roles v1 draws a kit pattern on (scripts/house3d-v1-uvs.mjs TEXTURES), the cladding and the roof included
// whether or not the fixture's look patterns them
const PATTERNED = ['cladding', 'roof', 'deck', 'paving', 'floor', 'tile', 'splash', 'mesh', 'lawn', 'road', 'tubWood', 'water'];
const REL = 1e-3;

// patterned roles v2 gives UVs that v1 does not texture in the fixture: the round hot tub's water plane
// (v1 puts the water's normal map on the octagonal tub's plane only; the plane's UVs are the shape's)
const UNTEXTURED_IN_V1: Partial<Record<Fixture, string[]>> = {
  'fixture-model.md': ['water'],
  'fixture-demo.md': ['water'],
};

function areas(g: BufferGeometry): { world: number; uv: number } {
  const pos = g.attributes.position!, uv = g.attributes.uv, index = g.index;
  const n = (index ? index.count : pos.count) / 3;
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), ab = new Vector3(), ac = new Vector3();
  let world = 0, uvArea = 0;
  for (let t = 0; t < n; t++) {
    const i = [0, 1, 2].map((j) => (index ? index.getX(t * 3 + j) : t * 3 + j)) as [number, number, number];
    a.fromBufferAttribute(pos, i[0]); b.fromBufferAttribute(pos, i[1]); c.fromBufferAttribute(pos, i[2]);
    world += ab.subVectors(b, a).cross(ac.subVectors(c, a)).length() / 2;
    if (!uv) continue;
    const [u0, v0, u1, v1_, u2, v2] = i.flatMap((k) => [uv.getX(k), uv.getY(k)]) as [number, number, number, number, number, number];
    uvArea += Math.abs((u1 - u0) * (v2 - v0) - (u2 - u0) * (v1_ - v0)) / 2;
  }
  return { world, uv: uvArea };
}

function densityByRole(parts: Part[]): Record<string, Density> {
  const sums: Record<string, { world: number; uv: number }> = {};
  for (const p of parts) {
    const s = areas(p.geometry), t = (sums[p.role] ||= { world: 0, uv: 0 });
    t.world += s.world;
    t.uv += s.uv;
  }
  return Object.fromEntries(Object.entries(sums).map(([role, s]) => [role, { ...s, ratio: s.uv / s.world }]));
}

describe.each(FIXTURES)('uv density on %s', (fixture) => {
  const got = densityByRole(collectParts(modelOf(fixture)));
  const want = v1[fixture];

  test.each(Object.keys(want))('%s matches v1', (role) => {
    expect(got[role], `${fixture}: v2 emits no ${role} part`).toBeDefined();
    expect(Math.abs(got[role]!.ratio - want[role]!.ratio) / want[role]!.ratio, `${role}: v2 ${got[role]!.ratio} against v1 ${want[role]!.ratio}`).toBeLessThan(REL);
  });

  test('the patterned roles v2 has UVs on that v1 does not texture are the listed ones', () => {
    const extra = PATTERNED.filter((role) => !(role in want) && (got[role]?.uv ?? 0) > 0);
    expect(extra).toEqual(UNTEXTURED_IN_V1[fixture] ?? []);
  });
});

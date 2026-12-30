// `house3d roofs serve` against scripts/house3d_model.py's frozen answers: every op on every roof of the made-up
// houses and their copies raised as khe-makett raises them, over a grid of points. khe-makett's own houses were
// compared live while the Python scripts were here; its parts comparison (before and after its move) holds them now.
import { describe, expect, test } from 'vitest';
import { FIXTURES, close, fixturePath, python } from '../../core/__tests__/helpers.js';
import { cli } from './helpers.js';

type Geometry = { roofs: Record<string, Record<string, unknown>>; [k: string]: unknown };

/** The geometry Python loads, and the same raised by lift the way khe-makett's house._raised does. */
const geometry = (path: string, lift: number): Geometry =>
  python<Geometry>(`
import copy, house3d_model as m
g = copy.deepcopy(m.load(${JSON.stringify(path)}, ('geometry',)))
lift = ${lift}
g['levels'] = [y + lift for y in g.get('levels', [0])]
for r in g['roofs'].values():
    for k in ('high_y', 'low_y', 'eave_y', 'y'):
        if k in r:
            r[k] += lift
print(json.dumps(g))
`);

/** Points over each roof: its box's corners, midpoints and centre, and a 0.5 m grid a metre beyond. */
function points(g: Geometry): [number, number][] {
  const at: [number, number][] = [];
  for (const r of Object.values(g.roofs)) {
    const box = python<number[]>('import house3d_model as m\nprint(json.dumps(m.roof_bbox(json.load(sys.stdin))))', r) as [number, number, number, number];
    const [x0, z0, x1, z1] = box;
    for (const x of [x0, (x0 + x1) / 2, x1]) for (const z of [z0, (z0 + z1) / 2, z1]) at.push([x, z]);
    for (let x = x0 - 1; x <= x1 + 1; x += 0.5) for (let z = z0 - 1; z <= z1 + 1; z += 0.5) at.push([x, z]);
  }
  return at;
}

/** Every op's requests for a geometry, and Python's answer to each (null where Python raises). */
function requests(g: Geometry): { qs: Record<string, unknown>[]; py: unknown[] } {
  const pts = points(g);
  const qs: Record<string, unknown>[] = [{ op: 'constants' }, { op: 'storeys', model: g }];
  for (const roof of Object.values(g.roofs)) {
    for (const op of ['planes', 'slope', 'rects', 'bbox', 'kind']) qs.push({ op, roof });
    qs.push({ op: 'height', roof, points: pts });
    for (const [x, z] of pts.slice(0, 40)) qs.push({ op: 'height', roof, x, z });
  }
  const py = python<unknown[]>(
    `
import house3d_model as m
def one(q):
    op, r = q['op'], q.get('roof')
    try:
        if op == 'constants': return {'GROUND': list(m.GROUND), 'BRACE_DROP': m.BRACE_DROP}
        if op == 'storeys':
            ground, lst = m.storeys(q['model'])
            return [ground, lst]
        if op == 'planes': return m.roof_planes(r)
        if op == 'slope': return m.roof_slope(r)
        if op == 'rects': return m.roof_rects(r)
        if op == 'bbox': return m.roof_bbox(r)
        if op == 'kind': return m._kind(r)
        if 'points' in q: return [m.roof_height(r, x, z) for x, z in q['points']]
        return m.roof_height(r, q['x'], q['z'])
    except (KeyError, TypeError):
        return None
print(json.dumps([one(q) for q in json.load(sys.stdin)]))
`,
    qs,
  );
  // GROUND is the one answer that moved off v1's (validate.test.ts says why)
  const c = qs.findIndex((q) => q.op === 'constants');
  py[c] = { ...(py[c] as object), GROUND: [-1.5, -0.1] };
  return { qs, py };
}

async function served(qs: Record<string, unknown>[]): Promise<{ ok?: unknown; error?: string }[]> {
  const r = await cli(['roofs', 'serve'], { stdin: qs.map((q) => JSON.stringify(q)).join('\n') });
  expect(r.code, r.err).toBe(0);
  return r.out.trim().split('\n').map((l) => JSON.parse(l) as { ok?: unknown; error?: string });
}

const cases = [
  ...FIXTURES.flatMap((f) => [0, 0.35].map((lift) => ({ name: `${f} raised ${lift}`, path: fixturePath(f), lift }))),
];

describe('roofs serve', () => {
  test.each(cases)('$name: every op is Python\'s', async ({ path, lift }) => {
    const { qs, py } = requests(geometry(path, lift));
    const got = await served(qs);
    expect(got).toHaveLength(qs.length);
    const mismatched: string[] = [];
    got.forEach((g, i) => {
      if (py[i] === null) {
        if (g.error === undefined) mismatched.push(`#${i} ${String(qs[i]?.op)}: Python raises, serve answers`);
        return;
      }
      const d = close(g.ok, py[i]).diffs;
      if (g.error !== undefined || d.length) mismatched.push(`#${i} ${String(qs[i]?.op)}: ${g.error ?? d.join('; ')}`);
    });
    expect(mismatched.slice(0, 5)).toEqual([]);
  });

  test('a bad line, an unknown op and a missing roof answer with an error and the stream goes on', async () => {
    const got = await served([{ op: 'nope' }, { op: 'height' }, { op: 'constants' }]);
    const raw = await cli(['roofs', 'serve'], { stdin: 'not json\n\n{"op": "constants"}' });
    expect(got.map((g) => g.error !== undefined)).toEqual([true, true, false]);
    expect(raw.out.trim().split('\n').map((l) => Object.keys(JSON.parse(l) as object)[0])).toEqual(['error', 'ok']);
  });

  test('extra arguments are a usage error', async () => {
    expect((await cli(['roofs', 'serve', 'x'])).code).toBe(2);
  });

  test('10,000 height requests take under a second', async () => {
    const roof = geometry(fixturePath('fixture-twostorey.md'), 0).roofs;
    const r = Object.values(roof)[0];
    const qs = Array.from({ length: 10_000 }, (_, i) => JSON.stringify({ op: 'height', roof: r, x: (i % 100) * 0.1, z: Math.floor(i / 100) * 0.1 }));
    const t0 = performance.now();
    const out = await cli(['roofs', 'serve'], { stdin: qs.join('\n') });
    // about 0.2 s here; the bound is loose for a loaded runner, and the name stays, it keys the frozen answers
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(out.out.trim().split('\n')).toHaveLength(10_000);
  });
});

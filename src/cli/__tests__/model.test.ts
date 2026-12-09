// `house3d model`, `validate` and `roofs` against scripts/house3d_model.py: the same JSON (floats
// within 1e-9), the card model's hash and its text byte for byte.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { FIXTURES, close, fixturePath, python } from '../../core/__tests__/helpers.js';
import { cli, pythonText, realHouse, tmp } from './helpers.js';

const json = <T>(text: string): T => JSON.parse(text) as T;
const REAL = realHouse();

/** Python's own card model text (compact, insertion order) and its hash for a file, the validated way ha-dashboard.py reads it. */
const pythonCard = (path: string): { text: string; hash: string } =>
  json(pythonText(`
import house3d_model as m
layers = m.read_layers(sys.argv[1])
assert not m.validate(layers)
model = m.card_model(layers)
print(json.dumps({'text': json.dumps(model, ensure_ascii=False, separators=(',', ':')), 'hash': m.card_model_hash(model)}))
`, [path]));

describe.each(FIXTURES)('model on %s', (name) => {
  const path = fixturePath(name);

  test.each(['all', 'public', 'card'])('--layers %s is Python\'s merge', async (set) => {
    const py = python<unknown>(
      `
import house3d_model as m
layers = m.read_layers('${path}')
names = {'all': tuple(n for n in m.LAYERS if n in m.REQUIRED or n in layers), 'public': m.PUBLIC, 'card': m.CARD}['${set}']
print(json.dumps(m.merge(layers, names)))
`,
    );
    const r = await cli(['model', '--layers', set, path]);
    expect(r.code, r.err).toBe(0);
    expect(close(json(r.out), py)).toEqual({ max: 0, diffs: [] });
  });

  test('--card is card_model, byte for byte, and --hash its card_model_hash', async () => {
    const py = pythonCard(path);
    const card = await cli(['model', '--card', path]);
    expect(card.code, card.err).toBe(0);
    expect(card.out).toBe(`${py.text}\n`);
    const hash = await cli(['model', '--card', '--hash', path]);
    expect(hash.out).toBe(`${py.hash}\n`);
  });
});

test('--demo is house3d-build.py\'s demo_model: the made-up house\'s card model', async () => {
  const py = pythonCard(fixturePath('fixture-demo.md'));
  const r = await cli(['model', '--demo']);
  expect(r.code, r.err).toBe(0);
  expect(r.out).toBe(`${py.text}\n`);
  expect((await cli(['model', '--demo', '--hash'])).out).toBe(`${py.hash}\n`);
});

test('a named layer list insists on the layers, a set takes what is there', async () => {
  const path = fixturePath('fixture-twostorey.md');
  const named = await cli(['model', '--layers', 'geometry,surroundings', path]);
  expect(named.code).toBe(1);
  expect(named.err).toContain('layer(s) not in the file: surroundings');
  expect((await cli(['model', '--layers', 'geometry,nope', path])).code).toBe(2);
  const card = await cli(['model', '--layers', 'ha', path]);
  expect(card.code, card.err).toBe(0);
  expect(Object.keys(json<object>(card.out))).not.toContain('showcase');
});

describe('card_model_hash is Python\'s on text the JSON of JavaScript cannot carry', () => {
  // x.0 floats, exponents either side of Python's switch, -0.0, big ints, astral keys and strings
  const text = [
    '# crafted',
    '```json house3d:geometry',
    // JSON.stringify would lose the very things under test: write the literals by hand
    `{"ceiling": 2.0, "flat": 1.0, "tiny": 1e-5, "small": 0.0001, "huge": 1e16, "below": 1e15, "negzero": -0.0, "e21": 1E21, "whole": 100.0,`,
    ` "expo": 5e-324, "big": 12345678901234567890123456789, "neg": -9007199254740993, "third": 0.30000000000000004,`,
    // eslint-disable-next-line no-irregular-whitespace
    ` "nested": [1.0, [2.50, {"z": 1.0e2}]], "\\ud83d\\ude00": "astral key", "～": "bmp key", "B": 1, "a": 2, "é": "é ü õ \u{1F600}   \u007f \\u0001 \\"q\\" \\\\"}`,
    '```',
    '```json house3d:rooms',
    '{"rooms": [{"id": "r1", "name": "Neutral", "x": 1.0}, {"id": "r2", "name": "Neutral two"}]}',
    '```',
    '```json house3d:private',
    '{"room_names": {"r1": "Perenaise tuba 🏠"}, "' + 'dev' + 'ices": []}',
    '```',
    '',
  ].join('\n');
  test('the card model\'s text and hash are Python\'s, byte for byte', async () => {
    const file = join(tmp('hash'), 'crafted.md');
    writeFileSync(file, text);
    const py = json<{ text: string; sorted: string; hash: string }>(pythonText(`
import house3d_model as m
model = m.card_model(m.read_layers(sys.argv[1]))
print(json.dumps({'text': json.dumps(model, ensure_ascii=False, separators=(',', ':')), 'sorted': json.dumps(model, sort_keys=True, separators=(',', ':'), ensure_ascii=False), 'hash': m.card_model_hash(model)}))
`, [file]));
    const args = ['model', '--layers', 'card', '--room-names', file];
    const out = await cli(args);
    expect(out.code, out.err).toBe(0);
    expect(out.out).toBe(`${py.text}\n`);
    expect(out.out).toContain('"flat":1.0');
    expect(out.out).toContain('1e-05');
    expect(out.out).toContain('1e+16');
    expect(out.out).toContain('"negzero":-0.0');
    const hash = await cli([...args, '--hash']);
    expect(hash.out).toBe(`${py.hash}\n`);
    // the sorted text puts the astral key after the BMP ones, which a UTF-16 sort would not
    expect(py.sorted.indexOf('"\uFF5E":')).toBeLessThan(py.sorted.indexOf('"\u{1F600}":'));
  });
});

describe('validate', () => {
  test.each(FIXTURES)('%s has no problems', async (name) => {
    const r = await cli(['validate', fixturePath(name)]);
    expect(r.code, r.out).toBe(0);
    expect(json(r.out)).toEqual([]);
  });

  test('a refused model lists its problems as JSON and exits 1', async () => {
    const file = join(tmp('validate'), 'bad.md');
    writeFileSync(file, '```json house3d:geometry\n{"ceiling": 2.5, "levels": [3, 0]}\n```\n');
    const r = await cli(['validate', file]);
    expect(r.code).toBe(1);
    const problems = json<{ source: string; path: string; message: string }[]>(r.out);
    expect(problems.length).toBeGreaterThan(0);
    expect(problems[0]).toHaveProperty('message');
  });

  test('a file that is not there, and no file, are refusals of their own', async () => {
    expect((await cli(['validate', '/no/such/file.md'])).code).toBe(1);
    expect((await cli(['validate'])).code).toBe(2);
  });
});

describe('roofs', () => {
  const pyRoofs = (path: string): Record<string, unknown> =>
    python(
      `
import house3d_model as m
g = m.load('${path}', ('geometry',))
st = m.storeys(g)
print(json.dumps({
  'roofs': {k: {'kind': m._kind(r), 'planes': m.roof_planes(r),
                'slope': m.roof_slope(r) if ('slope' in r or 'pitch_deg' in r) else None,
                'rects': m.roof_rects(r), 'bbox': m.roof_bbox(r)} for k, r in g['roofs'].items()},
  'storeys': {'ground': st[0], 'list': st[1]}, 'GROUND': list(m.GROUND), 'BRACE_DROP': m.BRACE_DROP}))
`,
    );

  test.each(FIXTURES)('%s: planes, slope, rects, bbox, kind, storeys and the constants', async (name) => {
    const r = await cli(['roofs', fixturePath(name)]);
    expect(r.code, r.err).toBe(0);
    expect(close(json(r.out), pyRoofs(fixturePath(name))).diffs).toEqual([]);
  });

  /** Plan points like the ones khe-makett's generators ask roof_height at: a roof's and a chimney's rect corners, edge midpoints and centre, wall ends, and a dense grid. */
  function points(model: Record<string, unknown>): [string, number, number][] {
    const roofs = model.roofs as Record<string, { rects?: number[][]; outline?: number[][] }>;
    const at = new Set<string>();
    const add = (x: number, z: number): void => void at.add(`${x},${z}`);
    const box = (q: number[]): void => {
      const [x0, z0, x1, z1] = q as [number, number, number, number];
      for (const x of [x0, (x0 + x1) / 2, x1]) for (const z of [z0, (z0 + z1) / 2, z1]) add(x, z);
    };
    for (const r of Object.values(roofs)) {
      if (r.rects) r.rects.forEach(box);
      if (r.outline) for (const [x, z] of r.outline) add(x as number, z as number);
    }
    for (const c of (model.chimneys ?? []) as { rect: number[] }[]) box(c.rect);
    for (const w of (model.walls ?? []) as { a: number[]; b: number[] }[]) {
      add(w.a[0] as number, w.a[1] as number);
      add(w.b[0] as number, w.b[1] as number);
      add(((w.a[0] as number) + (w.b[0] as number)) / 2, ((w.a[1] as number) + (w.b[1] as number)) / 2);
    }
    const xs = [...at].map((s) => Number(s.split(',')[0])), zs = [...at].map((s) => Number(s.split(',')[1]));
    const [x0, x1, z0, z1] = [Math.min(...xs) - 2, Math.max(...xs) + 2, Math.min(...zs) - 2, Math.max(...zs) + 2];
    for (let x = x0; x <= x1; x += 0.25) for (let z = z0; z <= z1; z += 0.25) add(x, z);
    return Object.keys(roofs).flatMap((id) => [...at].map((s): [string, number, number] => [id, Number(s.split(',')[0]), Number(s.split(',')[1])]));
  }

  test.each(FIXTURES)('%s: roofs height is roof_height at every point', async (name) => {
    const model = python<Record<string, unknown>>(`import house3d_model as m\nprint(json.dumps(m.load('${fixturePath(name)}', ('geometry',))))`);
    const pts = points(model);
    expect(pts.length).toBeGreaterThan(100);
    const py = python<number[]>(
      `
import house3d_model as m
g = m.load('${fixturePath(name)}', ('geometry',))
print(json.dumps([m.roof_height(g['roofs'][i], x, z) for i, x, z in json.load(sys.stdin)]))
`,
      pts,
    );
    const r = await cli(['roofs', 'height', fixturePath(name)], { stdin: JSON.stringify(pts) });
    expect(r.code, r.err).toBe(0);
    const ts = json<number[]>(r.out);
    expect(ts).toHaveLength(py.length);
    expect(close(ts, py).diffs).toEqual([]);
    // the line form reads the same points
    const lines = await cli(['roofs', 'height', fixturePath(name)], { stdin: pts.map((p) => `${p[0]} ${p[1]} ${p[2]}`).join('\n') });
    expect(json<number[]>(lines.out)).toEqual(ts);
  });

  test('a roof that is not in the model is a refusal', async () => {
    const r = await cli(['roofs', 'height', fixturePath('fixture-demo.md')], { stdin: '[["nowhere", 1, 2]]' });
    expect(r.code).toBe(1);
    expect(r.err).toContain('roof nowhere');
  });
});

describe.skipIf(REAL === undefined)('the real house', () => {
  test('card model, hash and roofs agree with Python (counts only, nothing printed)', async () => {
    const path = REAL as string;
    const py = pythonCard(path);
    const card = await cli(['model', '--card', path]);
    expect(card.code).toBe(0);
    expect(card.out === `${py.text}\n`).toBe(true);
    expect((await cli(['model', '--card', '--hash', path])).out === `${py.hash}\n`).toBe(true);
    const roofs = python<{ roofs: Record<string, Record<string, unknown>> }>(
      `
import house3d_model as m
g = m.load(${JSON.stringify(path)}, ('geometry',))
print(json.dumps({'roofs': {k: {'kind': m._kind(r), 'planes': m.roof_planes(r), 'rects': m.roof_rects(r), 'bbox': m.roof_bbox(r)} for k, r in g['roofs'].items()}}))
`,
    );
    const r = await cli(['roofs', path]);
    const ts = json<{ roofs: Record<string, Record<string, unknown>> }>(r.out);
    for (const [id, want] of Object.entries(roofs.roofs)) {
      const got = ts.roofs[id] as Record<string, unknown>;
      expect(close({ kind: got.kind, planes: got.planes, rects: got.rects, bbox: got.bbox }, want).diffs.length === 0, `roof ${id}`).toBe(true);
    }
    for (const set of ['all', 'public']) {
      const want = json<unknown>(pythonText(`
import house3d_model as m
layers = m.read_layers(sys.argv[1])
names = tuple(n for n in m.LAYERS if n in m.REQUIRED or n in layers) if '${set}' == 'all' else m.PUBLIC
print(json.dumps(m.merge(layers, names)))
`, [path]));
      const got = await cli(['model', '--layers', set, path]);
      expect(close(json(got.out), want).diffs.length === 0, `--layers ${set}`).toBe(true);
    }
    // roofs height: every roof at its rects' corners, centres and a point outside, against Python
    const pts = Object.entries(ts.roofs).flatMap(([id, r]) => (r.rects as number[][]).flatMap(([x0, z0, x1, z1]) => [[id, x0, z0], [id, x1, z1], [id, ((x0 as number) + (x1 as number)) / 2, ((z0 as number) + (z1 as number)) / 2], [id, (x0 as number) - 3, (z1 as number) + 2]]));
    const wantH = python<number[]>(`
import house3d_model as m
g = m.load(${JSON.stringify(path)}, ('geometry',))
print(json.dumps([m.roof_height(g['roofs'][i], x, z) for i, x, z in json.load(sys.stdin)]))
`, pts);
    const gotH = await cli(['roofs', 'height', path], { stdin: JSON.stringify(pts) });
    expect(close(json(gotH.out), wantH).diffs.length === 0, 'roofs height').toBe(true);
    const v = await cli(['validate', path]);
    expect(v.code === 0, 'the real house validates').toBe(true);
  });
});

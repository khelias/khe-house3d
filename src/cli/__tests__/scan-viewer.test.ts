// `house3d scan`, `viewer` and `assets` against scripts/house3d_viewer.py: the same scan output,
// the same model.json, and the viewer's privacy rules held.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { FIXTURES, ROOT, fixturePath, fixtureText } from '../../core/__tests__/helpers.js';
import { cli, distFolder, pythonText, realHouse, tmp } from './helpers.js';

const REAL = realHouse();

/** house3d_viewer.py's exit code and stdout for a command line, run from the repo root. */
function pyViewer(args: string[]): { code: number; out: string; err: string } {
  const r = spawnSync('python3', ['-I', 'scripts/house3d_viewer.py', ...args], { cwd: ROOT, encoding: 'utf-8', maxBuffer: 256 * 1024 * 1024 });
  return { code: r.status ?? -1, out: r.stdout, err: r.stderr };
}

const MODEL = fixturePath('fixture-model.md');
const DEVICE = /"entity":\s*"([^"]+)"/.exec(fixtureText('fixture-model.md'))?.[1] as string;

/** Files with what the fixture house keeps private, in the places the scan looks. */
function planted(): string {
  const dir = tmp('plant');
  const model = fixtureText('fixture-model.md');
  const entity = DEVICE;
  const name = /"entity":\s*"[^"]+",\s*"name":\s*"([^"]+)"/.exec(model)?.[1] as string;
  const device = /"entity":[^}]*"pos":\s*\[([^\]]+)\]/.exec(model)?.[1] as string;
  writeFileSync(join(dir, 'a.txt'), `nothing here\nthe entity ${entity} is named ${name}\n{"${'dev' + 'ices'}": []}\n`);
  writeFileSync(join(dir, 'b.js'), `const at = [${device}];\r\nconst x = 1;\r\n`);
  writeFileSync(join(dir, 'binary.bin'), Buffer.from([0xff, 0xfe, 0x00, 0x80]));
  mkdirSync(join(dir, 'sub'));
  writeFileSync(join(dir, 'sub', 'c.txt'), `${entity}\n\n${entity}`);
  // a glTF: only its JSON chunk is read, and a hit sits in its extras
  const json = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, extras: { note: entity } }));
  const head = Buffer.alloc(20);
  head.write('glTF', 0, 'latin1');
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(json.length + 20, 8);
  head.writeUInt32LE(json.length, 12);
  head.write('JSON', 16, 'latin1');
  writeFileSync(join(dir, 'model.glb'), Buffer.concat([head, json, Buffer.from('\u0000binary not read')]));
  return dir;
}

describe('scan', () => {
  const dir = planted();
  const allowKeys = FIXTURES.flatMap((f) => ['--allow-devices-key', fixturePath(f)]);
  // [label, flags before the model, paths after it]
  const cases: [string, string[], string[]][] = [
    ['a planted tree', [], [dir]],
    ['--count', ['--count'], [dir]],
    ['a single file', [], [join(dir, 'a.txt')]],
    ['the test houses, their devices keys allowed', allowKeys, FIXTURES.map(fixturePath)],
    ['the test houses with nothing allowed', [], FIXTURES.map(fixturePath)],
    ['a device name allowed in one planted file', ['--allow-device-name', DEVICE, join(dir, 'a.txt')], [dir]],
    ['the engine\'s assets, binary files skipped', [], [join(ROOT, 'house3d', 'assets')]],
  ];

  test.each(cases)('%s: same lines and exit code as the Python scan', async (_, flags, paths) => {
    const want = pyViewer(['--scan', ...flags, MODEL, ...paths]);
    const got = await cli(['scan', ...flags, MODEL, ...paths]);
    expect(got.out).toBe(want.out);
    expect(got.code).toBe(want.code);
  });

  test('the planted tree has hits of each kind, so the comparison means something', async () => {
    const r = await cli(['scan', '--count', MODEL, dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/^scan: [1-9]\d* hit\(s\) in 5 file\(s\): private strings [1-9]/);
    expect(r.out).toMatch(/devices keys [1-9]/);
    expect(r.out).toMatch(/coordinates [1-9]/);
  });

  test('a path that is not there is a refusal, a clean tree exits 0, no paths is usage', async () => {
    expect((await cli(['scan', MODEL, '/no/such/place'])).code).toBe(1);
    const clean = tmp('clean');
    writeFileSync(join(clean, 'x.txt'), 'nothing private\n');
    const r = await cli(['scan', MODEL, clean]);
    expect(r.code).toBe(0);
    expect(r.out).toBe('scan: 0 hit(s) in 1 file(s)\n');
    expect((await cli(['scan', MODEL])).code).toBe(2);
  });

  test.skipIf(REAL === undefined)('the real house over the repo agrees with Python (as check.sh runs it)', async () => {
    const allow = FIXTURES.flatMap((f) => ['--allow-devices-key', `tests/house3d/${f}`]);
    const targets = ['--allow-devices-key', 'schema/house3d.schema.json', '--allow-devices-key', 'src/core/generated/schema-validator.js'];
    const paths = ['house3d', ...FIXTURES.map((f) => `tests/house3d/${f}`), 'schema'];
    const args = ['--count', ...allow, ...targets, REAL as string, ...paths];
    const want = pyViewer(['--scan', ...args]);
    // the CLI resolves paths against the process's directory, the repo root under vitest
    const got = await cli(['scan', ...args]);
    expect(got.out === want.out, `scan output: ${got.out.trim()} vs ${want.out.trim()}`).toBe(true);
    expect(got.code).toBe(want.code);
  }, 60_000);
});

describe('viewer', () => {
  const build = async (model: string, dir = tmp('viewer')) => ({ dir, r: await cli(['viewer', model, dir]) });
  // house3d_viewer.build() with only the copy of the engine (megabytes of three.js) left out
  const pyModelJson = (model: string): string => {
    const out = tmp('pyviewer');
    pythonText(
      `
from pathlib import Path
import house3d_viewer as v
v.copy_engine = lambda outdir: (Path(outdir).mkdir(parents=True, exist_ok=True), Path(outdir))[1]
v.build(sys.argv[1], sys.argv[2])
`,
      [model, out],
    );
    const text = readFileSync(join(out, 'model.json'), 'utf-8');
    rmSync(out, { recursive: true, force: true });
    return text;
  };

  test.each(FIXTURES)('%s: the folder holds the viewer, the assets and the public model, and the scan is clean', async (name) => {
    // the made-up houses carry a devices layer by design, so the scan finds it nowhere in the output
    const { dir, r } = await build(fixturePath(name));
    expect(r.code, r.out + r.err).toBe(0);
    expect(r.out).toContain('scan: 0 hit(s)');
    expect(readdirSync(dir).sort()).toEqual(['assets', 'index.html', 'model.json', 'viewer.css', 'viewer.js']);
    expect(existsSync(join(dir, 'assets', 'sources.json'))).toBe(true);
    const model = JSON.parse(readFileSync(join(dir, 'model.json'), 'utf-8')) as Record<string, unknown>;
    for (const k of ['devices', 'room_names', 'car', 'future', 'surroundings', 'georef']) expect(model, k).not.toHaveProperty(k);
    // a house with a georeference keeps its bearing, in whole degrees
    if (fixtureText(name).includes('"georef"')) expect(Object.keys(model.orientation as object)).toEqual(['x_axis_bearing_deg']);
    else expect(model).not.toHaveProperty('orientation');
  });

  test.each(FIXTURES)('%s: model.json is what house3d_viewer.py writes, byte for byte', async (name) => {
    const { dir, r } = await build(fixturePath(name));
    expect(r.code).toBe(0);
    expect(readFileSync(join(dir, 'model.json'), 'utf-8')).toBe(pyModelJson(fixturePath(name)));
  });

  test('the bearing is rounded to whole degrees, halves to the even one, as Python rounds', async () => {
    const text = fixtureText('fixture-model.md');
    expect(text).toContain('"x_axis_bearing_deg": 354');
    for (const [written, whole] of [['353.5', 354], ['354.5', 354], ['90.5', 90], ['91.5', 92], ['-0.5', 0], ['12.4999', 12], ['12.51', 13], ['354.0', 354]] as const) {
      const file = join(tmp('bearing'), 'house.md');
      writeFileSync(file, text.replace('"x_axis_bearing_deg": 354', `"x_axis_bearing_deg": ${written}`));
      const { dir, r } = await build(file);
      expect(r.code, r.err).toBe(0);
      const got = readFileSync(join(dir, 'model.json'), 'utf-8');
      expect(got, written).toBe(pyModelJson(file));
      expect(got, written).toContain(`"orientation":{"x_axis_bearing_deg":${whole}}`);
    }
  });

  test('a private string planted in an extra file of the folder fails the scan', async () => {
    const dir = tmp('plantedviewer');
    writeFileSync(join(dir, 'stale.txt'), `left behind: ${DEVICE}\n`);
    const { r } = await build(MODEL, dir);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/stale\.txt:1: private string/);
  });

  test('a private string in the public layers fails the scan', async () => {
    const text = fixtureText('fixture-model.md');
    const entity = DEVICE;
    const file = join(tmp('leak'), 'house.md');
    // a room's neutral name becomes a device's entity id, which the rooms layer ships
    writeFileSync(file, text.replace(/("rooms":\s*\[\s*\{[^}]*?"name":\s*")[^"]+(")/, `$1${entity}$2`));
    const { dir, r } = await build(file);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain('model.json');
    expect(r.out).toContain('private string');
    expect(readFileSync(join(dir, 'model.json'), 'utf-8')).toContain(entity);
  });

  test('the engine code may name the devices key, no other file may', async () => {
    const key = '{ ' + 'dev' + 'ices: !0 }';
    const dist = tmp('keydist');
    for (const f of ['assets', 'fixtures']) symlinkSync(join(distFolder(), f), join(dist, f));
    mkdirSync(join(dist, 'viewer'));
    for (const f of ['index.html', 'viewer.css', 'viewer.js']) writeFileSync(join(dist, 'viewer', f), f === 'viewer.js' ? `const known = ${key};\n` : `/* ${f} */\n`);
    const ok = await cli(['viewer', MODEL, tmp('keyok')], { env: { HOUSE3D_DIST: dist } });
    expect(ok.code, ok.out).toBe(0);
    writeFileSync(join(dist, 'viewer', 'viewer.css'), `/* ${key} */\n`);
    const bad = await cli(['viewer', MODEL, tmp('keybad')], { env: { HOUSE3D_DIST: dist } });
    expect(bad.code).toBe(1);
    expect(bad.out).toMatch(/viewer\.css:1: a devices key/);
  });

  test('a model the validator refuses builds nothing', async () => {
    const file = join(tmp('invalid'), 'house.md');
    writeFileSync(file, fixtureText('fixture-model.md').replace('"ceiling"', '"ceilingx"'));
    const dir = tmp('nothing');
    const r = await cli(['viewer', file, dir]);
    expect(r.code).toBe(1);
    expect(r.err).toContain('model problems');
    expect(readdirSync(dir)).toEqual([]);
  });

  test('an incomplete dist folder says so', async () => {
    const r = await cli(['viewer', MODEL, tmp('nodist')], { env: { HOUSE3D_DIST: tmp('empty') } });
    expect(r.code).toBe(1);
    expect(r.err).toContain('dist folder is incomplete');
  });

  test.skipIf(REAL === undefined)('the real house: no private layer, georef cut, no surroundings, scan clean (counts only)', async () => {
    const out = tmp('realviewer');
    try {
      const r = await cli(['viewer', REAL as string, out]);
      expect(r.code === 0, `viewer exit ${r.code}, ${r.out.split('\n').filter((l) => l.startsWith('scan:')).join('')}`).toBe(true);
      const model = JSON.parse(readFileSync(join(out, 'model.json'), 'utf-8')) as Record<string, unknown>;
      for (const k of ['devices', 'room_names', 'car', 'future', 'surroundings', 'georef']) expect(k in model, k).toBe(false);
      expect(Object.keys(model.orientation as object)).toEqual(['x_axis_bearing_deg']);
      expect(pyModelJson(REAL as string) === readFileSync(join(out, 'model.json'), 'utf-8'), "model.json equals the Python build's").toBe(true);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});

describe('assets', () => {
  test('copies the packaged assets into the folder', async () => {
    const dir = tmp('assets');
    const r = await cli(['assets', dir]);
    expect(r.code, r.err).toBe(0);
    expect(readdirSync(dir).length).toBeGreaterThan(10);
    expect(existsSync(join(dir, 'sources.json'))).toBe(true);
  });

  test('needs a folder', async () => {
    expect((await cli(['assets'])).code).toBe(2);
  });
});

describe('the command line', () => {
  test('no arguments and --help print usage on stderr and exit 2; an unknown command too', async () => {
    for (const argv of [[], ['--help'], ['nope']]) {
      const r = await cli(argv);
      expect(r.code, argv.join(' ')).toBe(2);
      expect(r.out).toBe('');
      expect(r.err).toContain('usage: house3d');
    }
  });

  test('--version prints the package version', async () => {
    const pkg = JSON.parse(readFileSync(`${ROOT}package.json`, 'utf-8')) as { version: string };
    const r = await cli(['--version']);
    expect(r).toEqual({ code: 0, out: `${pkg.version}\n`, err: '' });
  });
});


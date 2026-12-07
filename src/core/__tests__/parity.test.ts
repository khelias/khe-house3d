/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
// The v2 core against the engine it replaces: v1's own functions (house3d/), called on the same
// made-up houses, must agree with the TypeScript ones to 1e-9; the layer merge must be exactly
// scripts/house3d_model.py's; the privacy scan must find what house3d_viewer.py --scan finds.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import * as core from '../index.js';
import type { HouseModel, Layers, Roof, Vec2 } from '../index.js';
import { FIXTURES, ROOT, close, fixturePath, fixtureText, python } from './helpers.js';

type Fn = (...args: any[]) => any;
const url = (p: string) => new URL(`../../../house3d/${p}`, import.meta.url).href;
// house3d.js starts loading its layers when imported, which Node's resolution cannot do through vite and says so
const noise = vi.spyOn(console, 'error').mockImplementation(() => undefined);
const [v1, sun1, building1, future1] = (await Promise.all(
  ['house3d.js', 'scene/sun.js', 'scene/layers/building.js', 'scene/layers/future.js'].map((p) => import(/* @vite-ignore */ url(p))),
)) as Record<string, Fn>[] as [Record<string, Fn>, Record<string, Fn>, Record<string, Fn>, Record<string, Fn>];
noise.mockRestore();

const worst = { value: 0, where: '' };
/** v1's and v2's answers on separate copies of the input: they agree, and neither changed it. */
function agree(label: string, a: unknown, b: unknown): void {
  const r = close(a, b);
  if (r.diffs.length) expect(r.diffs, label).toEqual([]);
  if (r.max > worst.value) Object.assign(worst, { value: r.max, where: label });
}
function both(label: string, input: unknown, f1: Fn, f2: Fn, ...rest: unknown[]): void {
  const i1 = structuredClone(input), i2 = structuredClone(input);
  agree(label, f1(i1, ...structuredClone(rest)), f2(i2, ...structuredClone(rest)));
  const touched = close(i2, input);
  if (touched.diffs.length || touched.max) expect(touched, `${label} left its input alone`).toEqual({ max: 0, diffs: [] });
}
// kit.js's `exterior`, copied verbatim
const v1Exterior = (w: { finish?: string; t: number; top: number | string }): boolean => w.finish !== 'panel' && (w.t >= 0.3 || typeof w.top === 'string');

afterAll(() => console.log(`parity: largest numeric difference ${worst.value} (${worst.where || 'none'})`));

const layerSets = python<Record<string, { all: unknown; public: unknown; card: unknown }>>(
  `
import house3d_model as m
out = {}
for name in ${JSON.stringify(FIXTURES)}:
    layers = m.read_layers('tests/house3d/' + name)
    names = tuple(n for n in m.LAYERS if n in m.REQUIRED or n in layers)
    out[name] = {'all': m.merge(layers, names), 'public': m.merge(layers, m.PUBLIC), 'card': m.card_model(layers)}
print(json.dumps(out))
`,
);

const roofsOf = (m: HouseModel) => Object.entries(m.roofs);
const wings = (m: HouseModel) => roofsOf(m).filter(([, r]) => r.kind !== undefined && r.kind !== 'shed') as [string, Exclude<Roof, { kind?: 'shed' }>][];

/** A sampling of plan points that covers the frame regularly and every roof edge exactly, with their midpoints. */
function samplePoints(m: HouseModel): Vec2[] {
  const xs = new Set<number>(), zs = new Set<number>();
  const frame = core.modelFrame(m).frame;
  for (let x = frame.lotBox[0] - 2; x <= frame.lotBox[2] + 2; x += 0.37) xs.add(x);
  for (let z = frame.lotBox[1] - 2; z <= frame.lotBox[3] + 2; z += 0.37) zs.add(z);
  const edges = (v: number[], to: Set<number>) => v.forEach((c, i) => { to.add(c); to.add(c + 1e-7); to.add(c - 1e-7); const n = v[i + 1]; if (n !== undefined) to.add((c + n) / 2); });
  for (const [, r] of roofsOf(m)) {
    if ('outline' in r) {
      edges(r.outline.map((p) => p[0]), xs);
      edges(r.outline.map((p) => p[1]), zs);
    } else {
      edges(r.rects.flatMap((q) => [q[0], q[2]]).sort((a, b) => a - b), xs);
      edges(r.rects.flatMap((q) => [q[1], q[3]]).sort((a, b) => a - b), zs);
    }
  }
  const out: Vec2[] = [];
  for (const x of xs) for (const z of zs) out.push([x, z]);
  return out;
}

describe('layers', () => {
  test.each(FIXTURES)('%s merges as house3d_model.py does', (name) => {
    const layers = core.parseLayers(fixtureText(name));
    const py = layerSets[name]!;
    expect(core.mergeLayers(layers, core.selectLayers(layers, core.ALL))).toStrictEqual(py.all);
    expect(core.mergeLayers(layers, core.PUBLIC)).toStrictEqual(py.public);
    expect(core.cardModel(layers)).toStrictEqual(py.card);
    expect(core.loadModel(fixtureText(name))).toStrictEqual(py.all);
  });
});

describe.each(FIXTURES)('geometry of %s against v1', (name) => {
  const model = core.loadModel(fixtureText(name));
  const pts = samplePoints(model);
  const storeys = core.storeysOf(model);

  test('roof lines, faces and normals', () => {
    for (const [id, r] of roofsOf(model)) {
      const f1 = v1.roofHeight!(structuredClone(r)), f2 = core.roofHeight(structuredClone(r));
      let max = 0;
      for (const [x, z] of pts) max = Math.max(max, Math.abs(f1(x, z) - f2(x, z)));
      expect(max, `roofHeight ${id}`).toBeLessThanOrEqual(1e-9);
      both(`roofPeak ${id}`, r, v1.roofPeak!, core.roofPeak);
      const m1 = structuredClone(model), m2 = structuredClone(model);
      for (const at of [undefined, ...pts.filter((_, i) => i % 7 === 0)]) agree(`roofNormal ${id} ${String(at)}`, v1.roofNormal!(m1, id, at), core.roofNormal(m2, id, at));
      agree(`roofNormal ${id} left the model alone`, m2, model);
    }
    for (const [id, r] of wings(model)) {
      both(`roofFaces ${id}`, r, v1.roofFaces!, core.roofFaces);
      const fs1 = v1.roofFaces!(structuredClone(r)), fs2 = core.roofFaces(structuredClone(r));
      for (const p of pts) {
        const a = v1.faceAt!(fs1, p) as number[] | null, b = core.faceAt(fs2, p);
        expect(b === null, `faceAt ${id} ${p.join()} is found by both`).toBe(a === null);
        if (a && b) agree(`faceAt ${id} ${p.join()}`, a, b);
      }
    }
  });

  test('model frame, roof tops, kinks and crossings', () => {
    const f1 = v1.modelFrame!(structuredClone(model)), f2 = core.modelFrame(structuredClone(model));
    agree('frame', f1.frame, f2.frame);
    agree('chimneys', f1.roof.chimneys, f2.roof.chimneys);
    expect(f2.roof.gap).toBe(f1.roof.gap);
    for (const id of Object.keys(model.roofs)) {
      let max = 0;
      for (const [x, z] of pts) {
        max = Math.max(max, Math.abs(f1.roof.fns[id](x, z) - f2.roof.fns[id]!(x, z)), Math.abs(f1.roof.top(id)(x, z) - f2.roof.top(id)(x, z)), Math.abs(f1.roof.under(id)(x, z) - f2.roof.under(id)(x, z)));
        const p1 = f1.roof.planeAt(id, x, z), p2 = f2.roof.planeAt(id, x, z);
        expect(p2 === null, `planeAt ${id}`).toBe(p1 === null);
        if (p1 && p2) agree(`planeAt ${id}`, p1, p2);
      }
      expect(max, `roof functions of ${id}`).toBeLessThanOrEqual(1e-9);
      agree(`faces ${id}`, f1.roof.faces(id), f2.roof.faces(id));
      agree(`kinks ${id}`, f1.roof.kinks(id), f2.roof.kinks(id));
      const segs = f1.roof.kinks(id);
      for (const w of model.walls ?? []) agree(`crossings ${id}`, building1.crossings!(w.a, w.b, segs), core.crossings(w.a, w.b, segs));
    }
    const half: [number, number, number] = [1, 0.5, -3];
    agree('clip', f1.roof.clip([[0, 0], [8, 0], [8, 6], [0, 6]], half), f2.roof.clip([[0, 0], [8, 0], [8, 6], [0, 6]], half));
  });

  test('storeys, pit, chimneys, house top and the home view', () => {
    both('storeysOf', model, v1.storeysOf!, core.storeysOf);
    both('pitOf', model, (m: HouseModel) => v1.pitOf!(m, storeys), (m: HouseModel) => core.pitOf(m, storeys));
    both('chimneysOf', model, v1.chimneysOf!, core.chimneysOf);
    both('houseTop', model, v1.houseTop!, core.houseTop);
    both('homeBox', model, v1.homeBox!, core.homeBox);
    for (const r of model.rooms ?? []) both(`roomArea ${r.id}`, r, v1.roomArea!, core.roomArea);
    for (const [kind, items] of [['furniture', model.furniture ?? []], ['fixtures', model.fixtures ?? []], ['devices', model.devices ?? []]] as const) {
      items.forEach((f, i) => both(`storeyOfItem ${kind}[${i}]`, f, (it: unknown) => v1.storeyOfItem!(model, storeys, it), (it: unknown) => core.storeyOfItem(model, storeys, it as never)));
    }
    for (const o of [...(model.walls ?? []), ...(model.rooms ?? [])]) agree('levelOf', v1.levelOf!(o, storeys), core.levelOf(o, storeys));
    for (let i = 0; i < storeys.list.length; i++) {
      agree(`storeyName ${i}`, v1.storeyName!(storeys, i, model.showcase?.level_names), core.storeyName(storeys, i, model.showcase?.level_names));
      for (const level of [null, ...storeys.list.map((_, k) => k)]) agree(`bandTargets ${level}`, v1.bandTargets!(level, storeys.list.length), core.bandTargets(level, storeys.list.length));
    }
  });

  test('openings and corner boards', () => {
    for (const w of model.walls ?? []) {
      for (const o of w.openings ?? []) {
        both('barsOf', o, building1.barsOf!, core.barsOf);
        for (const s of o.sidelights ?? []) agree('sidelightSpan', building1.sidelightSpan!(o, s), core.sidelightSpan(o, s));
      }
      agree('isExteriorWall', v1Exterior(w), core.isExteriorWall(w));
    }
    const walls = (model.walls ?? []).filter(v1Exterior);
    const cx = walls.reduce((a, w) => a + (w.a[0] + w.b[0]) / 2, 0) / Math.max(1, walls.length), cz = walls.reduce((a, w) => a + (w.a[1] + w.b[1]) / 2, 0) / Math.max(1, walls.length);
    const faces = walls.map((w, i) => {
      const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), u: Vec2 = [(w.b[0] - w.a[0]) / L, (w.b[1] - w.a[1]) / L];
      const out = (w.a[0] + w.b[0]) / 2 - cx, outz = (w.a[1] + w.b[1]) / 2 - cz;
      let n: Vec2 = [u[1], -u[0]];
      if (n[0] * out + n[1] * outz < 0) n = [-n[0], -n[1]];
      return { i, a: w.a, u, n, L, t: w.t };
    });
    both('cornerBoards', faces, (f: unknown) => building1.cornerBoards!(f, 0.05, 0.03), (f: unknown) => core.cornerBoards(f as never, 0.05, 0.03));
    expect(faces.length).toBeGreaterThan(0);
  });

  test('the future items', () => {
    for (const it of model.future?.items ?? []) {
      for (const rot of [0, 90, 180, 270]) for (const [dx, dz] of [[0, 0], [1.25, -0.5], [-2, 3.75]] as const) agree(`turned ${it.id}`, future1.turned!({ ...it, rot }, dx, dz), core.turned({ ...it, rot }, dx, dz));
    }
  });
});

describe('panels', () => {
  test('panelGrid over sizes and counts', () => {
    for (let w = 0.5; w <= 9; w += 0.37) for (let d = 0.5; d <= 6; d += 0.41) for (const n of [1, 2, 5, 8, 20, 60]) agree(`panelGrid ${w} ${d} ${n}`, future1.panelGrid!(w, d, n), core.panelGrid(w, d, n));
  });
});

describe('the sun', () => {
  const places: [number, number][] = [[59.4, 24.7], [69, 24]];
  test('position, grid bearing, direction and glow over a year', () => {
    const start = Date.UTC(2026, 0, 1);
    for (const [lat, lon] of places) {
      for (let h = 0; h < 366 * 24; h += 5) {
        const t = new Date(start + h * 3600000 + 1234567);
        const a = sun1.sunPosition!(t, lat, lon), b = core.sunPosition(t, lat, lon);
        agree(`sunPosition ${t.toISOString()}`, a, b);
        agree('gridBearing', sun1.gridBearing!(a.azimuth, lon), core.gridBearing(b.azimuth, lon));
        agree('sunDirection', sun1.sunDirection!(a.altitude, a.azimuth, 354), core.sunDirection(b.altitude, b.azimuth, 354));
        agree('sunGlow', sun1.sunGlow!(a.altitude), core.sunGlow(b.altitude));
      }
    }
  });
  test('real light over every altitude', () => {
    for (let alt = -20; alt <= 90; alt += 0.25) agree(`realLight ${alt}`, sun1.realLight!(alt), core.realLight(alt));
    expect(core.LOW_SUN).toBe(sun1.LOW_SUN);
  });
  test('season and PV output', () => {
    for (const [y, mo, d] of [[2026, 9, 31], [2026, 10, 1], [2026, 2, 31], [2026, 3, 1], [2027, 0, 1], [2026, 11, 31]] as const) {
      const t = new Date(y, mo, d, 12);
      agree(`seasonOn ${t.toDateString()}`, v1.seasonOn!(t), core.seasonOn(t));
      agree(`seasonWindow ${t.toDateString()}`, v1.seasonWindow!(t), core.seasonWindow(t));
    }
    for (let alt = -5; alt <= 90; alt += 5) {
      for (const az of [0, 90, 180, 270]) {
        const dir = core.sunDirection(alt, az, 0);
        for (const normal of [[0, 1, 0], [0.3, 0.9, 0], [-0.3, 0.9, 0.1], [0, 0, 1]] as const) for (const kwp of [0, 1, 6.5]) agree(`pvNow ${alt} ${az}`, v1.pvNow!(kwp, normal, { alt, dir }), core.pvNow(kwp, normal, { alt, dir }));
      }
    }
    expect(core.pvNow(5, [0, 1, 0], null)).toBe(v1.pvNow!(5, [0, 1, 0], null));
  });
});

describe('privacy scan against house3d_viewer.py --scan', () => {
  const dir = mkdtempSync(join(tmpdir(), 'house3d-scan-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const block = (name: string, body: unknown) => `\`\`\`json house3d:${name}\n${JSON.stringify(body, null, 1)}\n\`\`\`\n`;
  const writeModel = (file: string, layers: Layers) => {
    writeFileSync(file, Object.entries(layers).map(([n, b]) => block(n, b)).join('\n'));
    return file;
  };

  /** What the Python scan reports for a model file over a text, as sorted "line: label" strings. */
  function pythonScan(modelFile: string, text: string): string[] {
    const target = join(dir, 'text.txt');
    writeFileSync(target, text);
    let out: string;
    try {
      out = execFileSync('python3', ['-I', 'scripts/house3d_viewer.py', '--scan', modelFile, target], { cwd: ROOT, encoding: 'utf-8' });
    } catch (e) {
      out = (e as { stdout: string }).stdout;
    }
    return out.split(/\r?\n/).filter((l) => l.startsWith(`${target}:`)).map((l) => l.slice(target.length + 1)).sort();
  }
  const tsScan = (model: HouseModel, text: string) => core.scanTextForPrivateData(model, text).map((h) => `${h.line}: ${h.label}`).sort();

  // a variant of the one-storey house whose georef origins end in .5, one above an odd whole metre and one above an even,
  // with a device named with a quote
  const layers = core.parseLayers(fixtureText('fixture-model.md')) as Record<string, any>;
  layers.geometry.georef = { ...layers.geometry.georef, origin_E: 135797.5, origin_N: 197530.5 };
  layers.private.devices[0].name = "Kati's lamp";
  const variant = writeModel(join(dir, 'variant.md'), layers as Layers);
  const model = core.loadModel(readFileSync(variant, 'utf-8'));

  function leaks(m: HouseModel): string {
    const f = (v: number) => String(v);
    const lines: string[] = [];
    const d = m.devices![0]!, d1 = m.devices![1]!;
    for (const s of core.extractPrivateStrings(m)) lines.push(`say ${s} here`, `${s}s inside a word`, `x${s}`, `(${s})`);
    lines.push(`${'dev' + 'ices'}: 1`, `"${'dev' + 'ices'}" : []`, `'${'dev' + 'ices'}':`, `my${'dev' + 'ices'}: no`);
    lines.push(`pos [${d.pos.join(', ')}] and ${d.pos.join(',')} and ${d.pos.map((v) => `${v}.0`).join(' , ')}`);
    lines.push(`ground ${d.pos[0]}, ${d.pos[2]} and 1${d.pos[0]}, ${d.pos[2]}`);
    if (d1.look) lines.push(`look ${d1.look.join(', ')}`);
    for (const p of m.car?.path ?? []) lines.push(`car ${p.join(', ')}`);
    for (const p of m.car?.profile.side ?? []) lines.push(`side ${p.join(',')}`);
    for (const b of m.surroundings?.buildings ?? []) for (const p of b.outline) lines.push(`b ${p.join(', ')}`, `b ${p.map((v) => `${f(v)}0`).join(', ')}`);
    for (const r of m.surroundings?.roads ?? []) for (const p of r.outline) lines.push(`r ${p.join(' , ')}`);
    for (const it of m.future?.items ?? []) lines.push(`item ${it.pos.join(', ')}`, `item ${it.pos.map((v) => v.toFixed(1)).join(', ')}`);
    const g = m.georef!;
    lines.push(`E ${g.origin_E}`, `N ${g.origin_N}`, `whole ${Math.floor(g.origin_E!)} ${Math.round(g.origin_E!)} ${Math.floor(g.origin_N!)} ${Math.round(g.origin_N!)}`, `near ${g.origin_E! + 1}`, `ten ${g.origin_E}0`, `big 1${Math.floor(g.origin_N!)}`, `dot .${Math.floor(g.origin_E!)}`);
    // near misses that must not hit
    lines.push('0.5, 0.5', '11.3, 4', '1.35, 2', '3.0.1, 4', 'a, b');
    return lines.join('\n') + '\n';
  }

  test.each([
    ['the fixture house with leaks of every kind', fixturePath('fixture-model.md'), core.loadModel(fixtureText('fixture-model.md'))],
    ['a variant with half-metre origins and a quoted name', variant, model],
  ] as const)('%s', (_, file, m) => {
    const text = leaks(m);
    const py = pythonScan(file, text);
    const ts = tsScan(m, text);
    expect(py.length, 'the text leaks').toBeGreaterThan(10);
    expect(ts).toEqual(py);
    expect(new Set(ts.map((h) => core.hitKind({ line: 0, label: h.slice(h.indexOf(': ') + 2) }))).size, 'all three kinds appear').toBe(3);
  });

  test('a text with nothing to find is clean for both', () => {
    const text = 'nothing here\n0.5, 0.5\n';
    expect(pythonScan(variant, text)).toEqual([]);
    expect(tsScan(model, text)).toEqual([]);
  });
});

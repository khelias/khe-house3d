// Foto's glTF props at the compiler's slots, in Node: the .glb geometry parsed from house3d/assets
// (no textures), merged per (group, band, kind, part), fitted and turned as v1's placeModel.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { Box3, Mesh, Texture, Vector3, type BufferGeometry, type Material, type Object3D } from 'three';
import { MeshStandardNodeMaterial, type WebGPURenderer } from 'three/webgpu';
import { compileScene, type CompiledScene, type Slot } from '../../compiler/index.js';
import { loadModel, type HouseModel } from '../../core/index.js';
import { FIXTURES, modelOf } from '../../compiler/__tests__/parity-helpers.js';
import { assembleScene, themeStats, type ThemeStats } from '../assemble.js';
import { MODELS, PROP_KINDS, PhotoTheme, mapFile, parseModels } from '../photo/index.js';
import { RealTheme } from '../real.js';
import type { PropModel } from '../theme.js';

const ASSETS = new URL('../../../house3d/assets/', import.meta.url);
const REAL = new URL('../../../../../repos/khe-meta/house/house-model.md', import.meta.url);
const BUDGET_OUT = process.env.PROPS_BUDGET_OUT;

const glb = (): Record<string, ArrayBuffer> => Object.fromEntries(PROP_KINDS.map((k) => {
  const b = readFileSync(new URL(`${k}.glb`, ASSETS));
  return [k, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)];
}));
const tris = (g: BufferGeometry): number => (g.index ? g.index.count : g.attributes.position!.count) / 3;
const propMeshes = (root: Object3D): Mesh[] => {
  const out: Mesh[] = [];
  root.traverse((o) => { if (o instanceof Mesh && o.userData.kinds) out.push(o as Mesh); });
  return out;
};

let theme: PhotoTheme, models: Record<string, PropModel>;
beforeAll(async () => {
  theme = await PhotoTheme.layout({ glb: glb() });
  models = await parseModels(glb());
});

test('every model parses in Node, one part per MODELS entry, standing on its foot', () => {
  expect(Object.keys(models).sort()).toEqual([...PROP_KINDS].sort());
  for (const [kind, m] of Object.entries(models)) {
    expect(m.parts.map((p) => p.name).sort(), kind).toEqual(Object.keys(MODELS[kind]!).sort());
    expect(Math.abs(m.box.min.y), kind).toBeLessThan(1e-3);
  }
  expect(theme.compile.replace).toEqual(Object.keys(models));
});

describe.each(FIXTURES)('props on %s', (fixture) => {
  const model = modelOf(fixture);
  test('every slot reaches a drawn prop, its parts all baked in', () => {
    const compiled = compileScene(model, theme.compile), scene = assembleScene(compiled, theme), meshes = propMeshes(scene.root);
    const all = compileScene(model, { ...theme.compile, replace: PROP_KINDS }).slots;
    expect(compiled.slots.length).toBe(all.length);
    for (const kind of new Set(compiled.slots.map((s) => s.kind))) expect(meshes.some((m) => (m.userData.kinds as string[]).includes(kind)), kind).toBe(true);
    const want = compiled.slots.reduce((n, s) => n + models[s.kind]!.parts.reduce((k, p) => k + tris(p.geometry), 0), 0);
    expect(meshes.reduce((n, m) => n + tris(m.geometry), 0)).toBe(want);
    expect(scene.stats()).toEqual(themeStats(compiled, theme));
    scene.dispose();
  });
  test('assets that fail to load leave the shapes: Päris\'s triangles, no prop', () => {
    const plain = new PhotoTheme(), compiled = compileScene(model, plain.compile);
    expect(plain.compile.replace).toEqual([]);
    expect(compiled.slots).toEqual([]);
    const real = new RealTheme();
    expect(themeStats(compiled, plain).triangles).toBe(themeStats(compileScene(model, real.compile), real).triangles);
    const scene = assembleScene(compiled, plain);
    expect(propMeshes(scene.root)).toEqual([]);
    scene.dispose();
  });
});

describe('a thuja\'s needles and a fern\'s fronds', () => {
  test('are drawn by the card class, in the card material of the foliage, with the role attribute written', () => {
    const demo = modelOf('fixture-demo.md'), compiled = compileScene(demo, theme.compile), scene = assembleScene(compiled, theme);
    const cards: Mesh[] = [];
    scene.root.traverse((o) => { if (o instanceof Mesh && (o.userData.prop === 'card' || o.userData.class === 'card')) cards.push(o as Mesh); });
    const props = cards.filter((m) => m.userData.prop === 'card');
    expect(props.length).toBeGreaterThan(0);
    for (const m of props) expect(m.geometry.attributes.role).toBeDefined();
    expect(new Set(cards.map((m) => m.material)).size).toBe(1);
    // no prop material of their own: the thuja has only its core, the fern none
    expect(compiled.slots.some((s) => s.kind === 'thuja')).toBe(true);
    expect(themeStats(compiled, theme).materials).toBeLessThanOrEqual(39);
    scene.dispose();
  });
});

describe('which kinds are replaced', () => {
  test('a kind whose colour map is missing keeps its shapes; plain kinds need none (v1 whole)', () => {
    expect(new PhotoTheme({ models }).compile.replace!.slice().sort()).toEqual(['bin', 'lamp-post', 'mailbox']);
    const textures = Object.fromEntries(PROP_KINDS.flatMap((k) => Object.keys(MODELS[k]!).map((p) => [mapFile(k, p), new Texture()])));
    // a thuja's needles and a fern's fronds are layers of the card array: without it those two kinds keep their shapes
    expect(new PhotoTheme({ models, textures }).compile.replace!.slice().sort()).toEqual(PROP_KINDS.filter((k) => k !== 'thuja' && k !== 'fern').sort());
    expect(new PhotoTheme({ models, textures, cards: new Texture() }).compile.replace!.slice().sort()).toEqual([...PROP_KINDS].sort());
    delete textures[mapFile('plant', 'leaves')];
    expect(new PhotoTheme({ models, textures, cards: new Texture() }).compile.replace).not.toContain('plant');
  });
  test('the maps dress the parts: colour times tint, cut by alpha, normal maps on the high tier', () => {
    const textures = Object.fromEntries(PROP_KINDS.flatMap((k) => Object.keys(MODELS[k]!).flatMap((p) => [mapFile(k, p), mapFile(k, p, '-normal')]).map((f) => [f, new Texture()])));
    const demo = modelOf('fixture-demo.md');
    for (const quality of ['high', 'low'] as const) {
      const t = new PhotoTheme({ models, textures, quality }), scene = assembleScene(compileScene(demo, t.compile), t);
      const own = propMeshes(scene.root).filter((m) => !(m.material as Material).vertexColors).map((m) => m.material as MeshStandardNodeMaterial);
      expect(own.length).toBeGreaterThan(0);
      for (const m of own) expect(m.colorNode).not.toBeNull();
      expect(own.some((m) => m.alphaTest === 0.5)).toBe(true);
      expect(own.some((m) => m.normalNode), quality).toBe(quality === 'high');
      scene.dispose();
    }
  });
  test('PhotoTheme.load with nothing reachable replaces nothing', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
    const renderer = { isWebGPURenderer: true, hasFeature: () => false } as unknown as WebGPURenderer;
    const t = await PhotoTheme.load('http://localhost/assets', { quality: 'low', renderer });
    vi.unstubAllGlobals();
    expect(t.compile.replace).toEqual([]);
  });
});

describe('placement (v1 placeModel)', () => {
  const at = [3, 0.5, -2] as const;
  const one = (slot: Partial<Slot>, kind = 'bin'): Box3 => {
    const base = compileScene(modelOf('fixture-twostorey.md'), theme.compile);
    const compiled: CompiledScene = { ...base, slots: [{ kind, group: 'static', band: -1, cast: true, receive: true, at, turn: 0, fit: null, ...slot }] };
    const scene = assembleScene(compiled, theme), box = new Box3();
    for (const m of propMeshes(scene.root)) box.union((m.geometry.computeBoundingBox(), m.geometry.boundingBox!));
    scene.dispose();
    return box;
  };
  const size = (b: Box3): Vector3 => b.getSize(new Vector3());
  test('without a fit box the model keeps its size, its foot at the slot', () => {
    const b = one({}), own = size(models.bin!.box);
    expect(size(b).y).toBeCloseTo(own.y, 4);
    expect(b.min.y).toBeCloseTo(at[1], 4);
    expect(b.getCenter(new Vector3()).x).toBeCloseTo(at[0] + models.bin!.box.getCenter(new Vector3()).x, 3);
  });
  test('a fit box scales it uniformly to the tightest axis, never stretched', () => {
    const fit = [0.3, 5, 5] as const, b = one({ fit }), own = size(models.bin!.box), k = fit[0] / own.x;
    expect(size(b).x).toBeCloseTo(fit[0], 4);
    expect(size(b).y).toBeCloseTo(own.y * k, 4);
    expect(b.min.y).toBeCloseTo(at[1], 4);
  });
  test('turn rotates about y as Object3D.rotation.y does', () => {
    const own = size(models.bin!.box), b = one({ turn: Math.PI / 2 });
    expect(size(b).x).toBeCloseTo(own.z, 3);
    expect(size(b).z).toBeCloseTo(own.x, 3);
  });
});

describe('per band', () => {
  test('a prop part gets a material per band reading that band\'s fade, opaque at rest, transparent only while fading; groups toggle it', () => {
    const base = compileScene(modelOf('fixture-storeys.md'), theme.compile);
    const slot = (band: number): Slot => ({ kind: 'garden-table', group: 'static', band, cast: true, receive: true, at: [0, 0, 0], turn: 0, fit: null });
    const scene = assembleScene({ ...base, slots: [slot(0), slot(1), slot(1)] }, theme);
    const meshes = propMeshes(scene.root), inBand = (b: number) => meshes.filter((m) => m.userData.band === b);
    expect(inBand(0)).toHaveLength(2);
    expect(inBand(1)).toHaveLength(2);
    const m0 = inBand(0).map((m) => m.material as MeshStandardNodeMaterial), m1 = inBand(1).map((m) => m.material as MeshStandardNodeMaterial);
    expect(m0.filter((m) => m1.includes(m))).toEqual([]);
    expect(m1.every((m) => m.opacityNode === scene.fade(1))).toBe(true);
    expect([...m0, ...m1].every((m) => !m.transparent)).toBe(true);
    scene.setBandFade(1, 0.5);
    expect(m1.every((m) => m.transparent)).toBe(true);
    expect(m0.every((m) => !m.transparent)).toBe(true);
    scene.setBandFade(1, 1);
    expect(m1.every((m) => !m.transparent)).toBe(true);
    const before = scene.stats().drawCalls;
    scene.setGroup('static', false);
    expect(scene.stats().drawCalls).toBeLessThan(before);
    expect(meshes.every((m) => !m.visible)).toBe(true);
    scene.dispose();
  });
});

describe('budgets with props counted', () => {
  const rows: string[] = [];
  // the layout asks for the foliage tier, so the cards, branches and tufts are counted, in each season
  const check = (name: string, model: HouseModel): ThemeStats[] => (['summer', 'winter'] as const).map((season) => {
    const s = themeStats(compileScene(model, theme.compile), theme, season);
    rows.push(`${name} ${season}: ${JSON.stringify(s)}`);
    expect(s.drawCalls, `${name} ${season} draws`).toBeLessThanOrEqual(100);
    expect(s.materials, `${name} ${season} materials`).toBeLessThanOrEqual(40);
    expect(s.triangles, `${name} ${season} triangles`).toBeLessThanOrEqual(150_000);
    return s;
  });
  test('fixture-demo', () => {
    for (const s of check('fixture-demo', modelOf('fixture-demo.md'))) expect(s.shadowDraws).toBeLessThanOrEqual(60);
  });
  test.skipIf(!existsSync(REAL))('the real house, when at hand', () => {
    for (const s of check('real house', loadModel(readFileSync(REAL, 'utf-8')))) expect(s.shadowDraws).toBeLessThanOrEqual(60);
  });
  test('records them when asked', () => {
    if (!BUDGET_OUT) return;
    mkdirSync(dirname(BUDGET_OUT), { recursive: true });
    writeFileSync(BUDGET_OUT, `${rows.join('\n')}\n`);
  });
});

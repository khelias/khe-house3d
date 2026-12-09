import {existsSync, readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import { Mesh, Texture, type BufferGeometry, type Material } from 'three';
import { MeshStandardNodeMaterial, type WebGPURenderer } from 'three/webgpu';
import { compileScene, finishOf, type CompiledScene } from '../../compiler/index.js';
import { loadModel, type HouseModel } from '../../core/index.js';
import { FIXTURES, modelOf } from '../../compiler/__tests__/parity-helpers.js';
import { assembleScene, themeStats, type ThemeStats } from '../assemble.js';
import { PhotoTheme, photoClassOf, photoFiles } from '../photo/index.js';
import { HAZE, V1_REFERENCE } from '../photo/generated/haze.js';
import { HAZE_BINS, SKIES, type SkyName } from '../photo/skies.js';

const SKY_NAMES = Object.keys(SKIES) as SkyName[];
const channel = (lut: readonly number[], k: number) => Array.from({ length: HAZE_BINS }, (_, i) => lut[i * 3 + k]!).sort((a, b) => a - b);

describe('the baked haze', () => {
  test.each(SKY_NAMES)('%s has HAZE_BINS bins of finite, non-negative linear RGB', (sky) => {
    expect(HAZE[sky]).toHaveLength(HAZE_BINS * 3);
    expect(HAZE[sky].every((v) => Number.isFinite(v) && v >= 0)).toBe(true);
  });
  // SKIES' horizon is the median 0 to 3 degrees up; the haze is the row at the clean edge (3.4 degrees),
  // blurred, so its colour is a little brighter, and the dusk sun sits in it: the horizon colour lies
  // between the haze's darkest bin and its median, and away from the dusk sun the median is within 10% of it
  test.each(SKY_NAMES)('%s matches the horizon colour photo.js measured', (sky) => {
    for (let k = 0; k < 3; k++) {
      const sorted = channel(HAZE[sky], k), h = SKIES[sky].horizon[k]!, median = sorted[HAZE_BINS >> 1]!;
      expect(sorted[0]!).toBeLessThanOrEqual(h);
      expect(h).toBeLessThanOrEqual(median);
      if (sky !== 'dusk') expect(median / h).toBeLessThan(1.1);
    }
  });
  // V1_REFERENCE is v1's 9-tap horizonAt over the same source (the script's header): the bin the same
  // u falls in agrees within 0.03, or 10% beside the dusk sun, where 9 taps and the box blur part
  test.each(SKY_NAMES)('%s is oriented as v1 sampled it', (sky) => {
    for (const { u, rgb } of V1_REFERENCE[sky]) {
      const i = Math.floor(u * HAZE_BINS);
      rgb.forEach((v, k) => expect(Math.abs(HAZE[sky][i * 3 + k]! - v), `u ${u} channel ${k}`).toBeLessThanOrEqual(Math.max(0.03, 0.1 * v)));
    }
  });
});

const compile = (model: HouseModel, theme: PhotoTheme) => compileScene(model, theme.compile);
const within = (s: ThemeStats) => {
  expect(s.materials).toBeLessThanOrEqual(40);
  expect(s.drawCalls).toBeLessThanOrEqual(100);
  expect(s.edges).toBe(0);
};

describe.each(FIXTURES)('PhotoTheme without assets on %s', (fixture) => {
  const theme = new PhotoTheme(), compiled = compile(modelOf(fixture), theme), stats = themeStats(compiled, theme);
  test('stays within 40 materials and 100 draw calls', () => within(stats));
  test('assembles what it counts', () => {
    const scene = assembleScene(compiled, theme);
    expect(scene.stats()).toEqual(stats);
    scene.dispose();
  });
});

describe('PhotoTheme on fixture-demo', () => {
  const textures = Object.fromEntries(photoFiles(true).map((f) => [f, new Texture()]));
  const demo = modelOf('fixture-demo.md');
  test('is within the demo budget, with or without its maps', () => {
    for (const theme of [new PhotoTheme(), new PhotoTheme({ textures })]) {
      const s = themeStats(compile(demo, theme), theme);
      within(s);
      expect(s.shadowDraws).toBeLessThanOrEqual(60);
      expect(s.triangles).toBeLessThanOrEqual(150_000);
    }
  });
  const materialsOf = (compiled: CompiledScene, theme: PhotoTheme) => {
    const scene = assembleScene(compiled, theme), out = new Map<string, Material>();
    scene.root.traverse((o) => { if (o instanceof Mesh) out.set(o.userData.class as string, o.material as Material); });
    return { out, dispose: () => scene.dispose() };
  };
  test('dresses the photographed classes when the maps are in, normal maps on the high tier only', () => {
    for (const quality of ['high', 'low'] as const) {
      const theme = new PhotoTheme({ quality, textures });
      const { out, dispose } = materialsOf(compile(demo, theme), theme);
      const photographed = [...out].filter(([c]) => c.includes('+'));
      expect(photographed.length).toBeGreaterThan(3);
      for (const [cls, m] of photographed) {
        expect(m, cls).toBeInstanceOf(MeshStandardNodeMaterial);
        expect((m as MeshStandardNodeMaterial).colorNode, cls).not.toBeNull();
      }
      const normals = photographed.filter(([, m]) => (m as MeshStandardNodeMaterial).normalNode);
      expect(normals.length > 0, quality).toBe(quality === 'high');
      dispose();
    }
  });
  test('without maps the photographed classes stay plain', () => {
    const theme = new PhotoTheme();
    const { out, dispose } = materialsOf(compile(demo, theme), theme);
    for (const [cls, m] of out) if (/\+(?:boards|render|metal|clay|masonry|timber|oak|fabric|linen|stone)$/.test(cls)) expect((m as MeshStandardNodeMaterial).normalNode, cls).toBeNull();
    dispose();
  });
  test('keeps the per-vertex night factor in a photographed class (matt+meadow)', () => {
    const theme = new PhotoTheme({ textures });
    const compiled = compile(demo, theme);
    const scene = assembleScene(compiled, theme);
    let meadowMat: MeshStandardNodeMaterial | null = null;
    let meadowFactor: number | null = null;
    scene.root.traverse((o) => {
      if (!(o instanceof Mesh) || o.userData.class !== 'matt+meadow') return;
      meadowMat = o.material as MeshStandardNodeMaterial;
      meadowFactor = (o.geometry as BufferGeometry).attributes.night?.getX(0) ?? null;
    });
    expect(meadowFactor).toBeCloseTo(0.22, 5);
    expect(meadowMat).toBeInstanceOf(MeshStandardNodeMaterial);
    let hasNightAttr = false;
    const walk = (n: unknown, seen = new Set<unknown>()): void => {
      if (!n || typeof n !== 'object' || seen.has(n)) return;
      seen.add(n);
      if ((n as { _attributeName?: string })._attributeName === 'night') hasNightAttr = true;
      for (const v of Object.values(n)) walk(v, seen);
    };
    walk((meadowMat as unknown as MeshStandardNodeMaterial).colorNode);
    expect(hasNightAttr).toBe(true);
    scene.dispose();
  });
  test('wires room tint into a Foto floor class (planks+oak) without adding materials', () => {
    const theme = new PhotoTheme({ textures });
    const compiled = compile(demo, theme);
    const scene = assembleScene(compiled, theme);
    let floorMat: MeshStandardNodeMaterial | null = null;
    scene.root.traverse((o) => {
      if (o instanceof Mesh && o.userData.class === 'planks+oak') floorMat = o.material as MeshStandardNodeMaterial;
    });
    expect(floorMat).toBeInstanceOf(MeshStandardNodeMaterial);
    let hasRoomAttr = false;
    const walk = (n: unknown, seen = new Set<unknown>()): void => {
      if (!n || typeof n !== 'object' || seen.has(n)) return;
      seen.add(n);
      if ((n as { _attributeName?: string })._attributeName === 'room') hasRoomAttr = true;
      for (const v of Object.values(n)) walk(v, seen);
    };
    walk((floorMat as unknown as MeshStandardNodeMaterial).colorNode);
    expect(hasRoomAttr).toBe(true);
    expect((floorMat as unknown as MeshStandardNodeMaterial).emissiveNode).not.toBeNull();
    expect(scene.stats().materials).toBeLessThanOrEqual(40);
    scene.dispose();
  });
});

describe('the class split', () => {
  const finish = finishOf(modelOf('fixture-demo.md'));
  test('roles under different photographs never share a class, the same photograph and strength do', () => {
    expect(photoClassOf('base', finish)).not.toBe(photoClassOf('timber', finish));
    expect(photoClassOf('oak', finish)).toBe(photoClassOf('skirting', finish));
    expect(photoClassOf('fabric', finish)).not.toBe(photoClassOf('linen', finish));
    expect(photoClassOf('frame', finish)).toBe('matt');
    expect(photoClassOf('outside', finish)).toBe('matt+meadow');
  });
  test('the cladding and roof follow the model pattern', () => {
    const model = structuredClone(modelOf('fixture-demo.md'));
    model.look = { cladding: { pattern: 'boards', angle_deg: 90 }, roof: { pattern: 'tile' } };
    const f = finishOf(model);
    expect(photoClassOf('cladding', f)).toBe('cladding+boards');
    expect(photoClassOf('roof', f)).toBe('roof+clay');
  });
});

describe('PhotoTheme.load', () => {
  test('comes back plain when nothing loads', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
    const renderer = { isWebGPURenderer: true, hasFeature: () => false } as unknown as WebGPURenderer;
    const theme = await PhotoTheme.load('http://localhost/assets', { quality: 'low', renderer });
    vi.unstubAllGlobals();
    expect(theme).toBeInstanceOf(PhotoTheme);
    expect(themeStats(compile(modelOf('fixture-demo.md'), theme), theme).materials).toBeGreaterThan(0);
  });
});

const REAL = new URL('../../../../../repos/khe-meta/house/house-model.md', import.meta.url);
describe.skipIf(!existsSync(REAL))('the real house, when at hand', () => {
  test('stays within 40 materials and 100 draw calls', () => {
    const theme = new PhotoTheme(), s = themeStats(compile(loadModel(readFileSync(REAL, 'utf-8')), theme), theme);
    console.info('real house, Foto', JSON.stringify(s));
    within(s);
  });
});

describe('the card class', () => {
  const textures = Object.fromEntries(photoFiles(true).map((f) => [f, new Texture()]));
  const demo = modelOf('fixture-demo.md');
  const withCards = (quality: 'high' | 'low' = 'high'): PhotoTheme => new PhotoTheme({ quality, textures, cards: new Texture() });
  const cardMesh = (scene: ReturnType<typeof assembleScene>): Mesh[] => {
    const out: Mesh[] = [];
    scene.root.traverse((o) => { if (o instanceof Mesh && o.userData.class === 'card') out.push(o as Mesh); });
    return out;
  };
  test('the theme asks for the foliage tier only with its card array, the light tier at low', () => {
    expect(new PhotoTheme({ textures }).compile.foliage).toBeUndefined();
    expect(withCards().compile.foliage).toBe('high');
    expect(withCards('low').compile.foliage).toBe('low');
    expect(new PhotoTheme({ foliage: true }).compile.foliage).toBe('high');
  });
  test('card, twig and tuft batches exist before any budget is read, in both seasons', () => {
    const theme = withCards(), compiled = compile(demo, theme);
    const roles = (season?: string): string[] => compiled.batches.filter((b) => b.season === season && b.class === 'card').flatMap((b) => b.roles);
    // a hedge's top and the tufts are summer's, its sides come in both tints, a crown's twigs are winter's
    expect(roles('summer')).toEqual(expect.arrayContaining(['leafCard', 'hedgeCard', 'tuft']));
    expect(roles('winter')).toEqual(expect.arrayContaining(['bareCard', 'birchCard', 'hedgeWinter']));
    expect(roles('winter')).not.toContain('tuft');
  });
  test('stays within 40 materials in both seasons, the cards and the tufts and the needles in one material', () => {
    const theme = withCards(), compiled = compile(demo, theme);
    for (const season of ['summer', 'winter'] as const) within(themeStats(compiled, theme, season));
    const scene = assembleScene(compiled, theme);
    expect(new Set(cardMesh(scene).map((m) => m.material)).size).toBe(1);
    for (const season of ['summer', 'winter'] as const) {
      scene.setSeason(season);
      expect(scene.stats().materials).toBeLessThanOrEqual(40);
      expect(scene.stats()).toEqual(themeStats(compiled, theme, season));
    }
    scene.dispose();
  });
  test('the card material keeps its alpha, cuts at 0.5 with alpha to coverage on both faces; a tuft stays up', () => {
    const theme = withCards(), scene = assembleScene(compile(demo, theme), theme), m = cardMesh(scene)[0]!.material as MeshStandardNodeMaterial;
    expect(m).toBeInstanceOf(MeshStandardNodeMaterial);
    expect([m.alphaTest, m.alphaToCoverage, m.side, m.vertexColors, m.roughness]).toEqual([0.5, true, 2, true, 0.85]);
    expect(m.normalNode).not.toBeNull();
    let reads = 0;
    const walk = (n: unknown, seen = new Set<unknown>()): void => {
      if (!n || typeof n !== 'object' || seen.has(n)) return;
      seen.add(n);
      if ((n as { _attributeName?: string })._attributeName === 'role') reads++;
      for (const v of Object.values(n)) walk(v, seen);
    };
    walk(m.colorNode);
    expect(reads).toBeGreaterThan(0);
    // the colour node's alpha (its last component) is the cut alpha, cut by the role, not applyFinal's constant 1
    reads = 0;
    walk((m.colorNode as unknown as { nodes: unknown[] }).nodes.at(-1));
    expect(reads, 'the alpha reads the role').toBeGreaterThan(0);
    scene.dispose();
  });
  test('without the array a card is its tint, whole, and no card is asked for', () => {
    const theme = new PhotoTheme({ textures, foliage: true }), scene = assembleScene(compile(demo, theme), theme), m = cardMesh(scene)[0]!.material as MeshStandardNodeMaterial;
    expect(m.alphaTest).toBe(0);
    scene.dispose();
  });
  test('a thuja\'s needles take the hedge colour with the map\'s mean divided out', () => {
    const theme = new PhotoTheme(), finish = finishOf(demo), hedge = theme.roleColor('hedge', finish), c = theme.roleColor('needleCard', finish);
    expect(c.r).toBeCloseTo(hedge.r / 0.0099, 4);
    expect(theme.roleColor('leafCard', finish).getHexString()).toBe('738e5c');
  });
});

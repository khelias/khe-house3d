import { Color, Mesh } from 'three';
import { MeshBasicNodeMaterial, LineBasicNodeMaterial, type Material } from 'three/webgpu';
import { describe, expect, test, vi } from 'vitest';
import { batchParts } from '../../compiler/batch.js';
import { box } from '../../compiler/shapes.js';
import { BY_ROLE, PLAIN_FINISH } from '../../compiler/__tests__/options.js';
import type { MaterialRole, Part } from '../../compiler/types.js';
import { RISE, assembleScene, themeStats, type ThemeStats } from '../assemble.js';
import { SimpleTheme } from '../simple.js';
import type { Fade, Theme } from '../theme.js';

const part = (role: MaterialRole, over: Partial<Part> = {}, at = 0): Part => ({
  layer: 'building', role, geometry: box([at, 0, at + 1, 1], [0, 1]), band: -1, group: 'static', cast: true, receive: true, edges: 'solid', decor: false, ...over,
});
const parts = (): Part[] => [
  part('cladding'), part('roof', { band: 1 }, 2), part('cladding', { band: 0 }, 4), part('glass', { band: 0, cast: false }, 5),
  part('hedge', { group: 'trees', layer: 'trees' }, 7), part('lawn', { group: 'trees', layer: 'trees' }, 9), part('furniture', { decor: true }, 11),
];

/** An opaque-at-rest theme: one material per (role, band), transparent only while it fades. */
class OpaqueTheme implements Theme {
  readonly opaqueAtRest = true;
  made: Material[] = [];
  compile = BY_ROLE;
  materialKey = (cls: string, band: number): string => `${cls}|${band}`;
  edgeKey = (band: number): string => `edge|${band}`;
  material(_: string, __: number, fade: Fade): Material {
    const m = new MeshBasicNodeMaterial({ color: new Color('#888888'), transparent: false });
    m.opacityNode = fade;
    this.made.push(m);
    return m;
  }
  edgeMaterial(_: number, fade: Fade): Material {
    const m = new LineBasicNodeMaterial({ transparent: false });
    m.opacityNode = fade;
    this.made.push(m);
    return m;
  }
  dispose(): void {
    this.made.forEach((m) => m.dispose());
  }
}

describe('themeStats and assembleScene with SimpleTheme', () => {
  test('the assembled scene draws what themeStats says, and decor parts are left out', () => {
    const compiled = batchParts(parts(), 2, new SimpleTheme().compile, PLAIN_FINISH);
    const theme = new SimpleTheme();
    const stats = themeStats(compiled, theme);
    const scene = assembleScene(compiled, theme);
    expect(scene.stats()).toEqual(stats);
    expect(stats.fills).toBe(compiled.batches.length);
    // the furniture part is decor, which SimpleTheme's options leave out
    expect(compiled.batches.flatMap((b) => b.roles)).not.toContain('furniture');
    expect(stats.drawCalls).toBe(stats.fills + stats.edges);
    expect(stats.materials).toBeLessThan(stats.drawCalls);
    scene.dispose();
  });

  test('one theme dresses two scenes, each on its own fade, and disposing one leaves the other', () => {
    const theme = new SimpleTheme();
    const a = assembleScene(batchParts(parts(), 2, new SimpleTheme().compile, PLAIN_FINISH), theme), b = assembleScene(batchParts(parts(), 2, new SimpleTheme().compile, PLAIN_FINISH), theme);
    const matOf = (s: ReturnType<typeof assembleScene>): Material => (s.root.getObjectByProperty('isMesh', true) as Mesh).material as Material;
    expect(matOf(a)).not.toBe(matOf(b));
    const disposed = vi.spyOn(matOf(b), 'dispose');
    a.dispose();
    expect(disposed).not.toHaveBeenCalled();
    b.setBandFade(0, 0.25);
    expect(b.fade(0).value).toBe(0.25);
    expect(a.fade(0).value).toBe(1);
    b.dispose();
    expect(disposed).toHaveBeenCalled();
  });

  test('setBandFade moves one shared uniform, rises the band and hides it when gone', () => {
    const scene = assembleScene(batchParts(parts(), 2, new SimpleTheme().compile, PLAIN_FINISH), new SimpleTheme());
    const band0 = scene.root.children.find((c) => c.name === 'band 0')!;
    const before = scene.stats();
    scene.setBandFade(0, 0.5);
    expect(scene.fade(0).value).toBe(0.5);
    expect(scene.fade(1).value).toBe(1);
    expect(band0.position.y).toBeCloseTo(0.5 * RISE);
    scene.setBandFade(0, 0);
    expect(band0.visible).toBe(false);
    expect(scene.stats().drawCalls).toBeLessThan(before.drawCalls);
    scene.setBandFade(0, 1);
    expect(scene.stats()).toEqual(before);
    scene.setBandFade(-1, 0);
    expect(scene.stats()).toEqual(before);
    scene.dispose();
  });

  test('a band casts shadows only while fully on, and only the batches that cast', () => {
    const scene = assembleScene(batchParts(parts(), 2, new SimpleTheme().compile, PLAIN_FINISH), new SimpleTheme());
    const meshes = (band: number): Mesh[] => {
      const out: Mesh[] = [];
      scene.root.children.find((c) => c.name === `band ${band}`)!.traverse((o) => { if (o instanceof Mesh) out.push(o as Mesh); });
      return out;
    };
    const casting = (band: number): number => meshes(band).filter((m) => m.castShadow).length;
    const full = casting(0), can = meshes(0).filter((m) => m.userData.cast === true).length;
    expect(full).toBe(can);
    expect(full).toBeGreaterThan(0);
    scene.setBandFade(0, 0.5);
    expect(casting(0)).toBe(0);
    expect(casting(1)).toBeGreaterThan(0);
    scene.setBandFade(0, 0.995);
    expect(casting(0)).toBe(full);
    scene.setBandFade(0, 0);
    scene.setBandFade(0, 1);
    expect(casting(0)).toBe(full);
    scene.dispose();
  });

  test('setGroup hides only that group', () => {
    const compiled = batchParts(parts(), 2, new SimpleTheme().compile, PLAIN_FINISH);
    const scene = assembleScene(compiled, new SimpleTheme());
    const before = scene.stats();
    scene.setGroup('trees', false);
    const trees = compiled.batches.filter((b) => b.group === 'trees').length + compiled.edges.filter((e) => e.group === 'trees').length;
    expect(scene.stats().drawCalls).toBe(before.drawCalls - trees);
    expect(trees).toBeGreaterThan(0);
    scene.setGroup('trees', true);
    expect(scene.stats()).toEqual(before);
    scene.dispose();
  });

  test('dispose frees every geometry and material', () => {
    const compiled = batchParts(parts(), 2, new SimpleTheme().compile, PLAIN_FINISH);
    const geos = [...compiled.batches.map((b) => b.geometry), ...compiled.edges.map((e) => e.geometry)];
    const spies = geos.map((g) => vi.spyOn(g, 'dispose'));
    const scene = assembleScene(compiled, new SimpleTheme());
    const mats = new Set<Material>();
    scene.root.traverse((o) => { if (o instanceof Mesh || 'isLineSegments' in o) mats.add((o as Mesh).material as Material); });
    const matSpies = [...mats].map((m) => vi.spyOn(m, 'dispose'));
    scene.dispose();
    spies.forEach((s) => expect(s).toHaveBeenCalled());
    expect(matSpies.length).toBeGreaterThan(0);
    matSpies.forEach((s) => expect(s).toHaveBeenCalled());
    expect(scene.root.children).toHaveLength(0);
  });
});

describe('an opaque-at-rest theme', () => {
  test('warmFades compiles with the fading twins made and sets the materials back', async () => {
    const theme = new OpaqueTheme();
    const scene = assembleScene(batchParts(parts(), 2, theme.compile, PLAIN_FINISH), theme);
    const seen: boolean[][] = [];
    const all: Material[] = [], lifting: Material[] = [];
    scene.root.traverse((o) => {
      if (!('material' in o)) return;
      all.push(o.material as Material);
      // the ground band never fades, so it has no fading twin to build
      if (o.parent?.name !== 'ground') lifting.push(o.material as Material);
    });
    await scene.warmFades(() => { seen.push([...lifting, ...all.filter((m) => !lifting.includes(m))].map((m) => m.transparent)); return Promise.resolve(); });
    expect(seen[0]!.slice(0, lifting.length).every(Boolean)).toBe(true);
    expect(all.every((m) => !m.transparent)).toBe(true);
    scene.dispose();
  });

  test('is transparent only while its band fades between 0 and 1', () => {
    const theme = new OpaqueTheme();
    const scene = assembleScene(batchParts(parts(), 2, theme.compile, PLAIN_FINISH), theme);
    const inBand = (band: number): Material[] => {
      const out: Material[] = [];
      scene.root.children.find((c) => c.name === `band ${band}`)!.traverse((o) => { if ('material' in o) out.push(o.material as Material); });
      return out;
    };
    expect(inBand(0).length).toBeGreaterThan(0);
    expect(inBand(0).every((m) => !m.transparent)).toBe(true);
    for (const [f, want] of [[0.4, true], [0.99, true], [1, false], [0, false], [0.5, true], [1, false]] as const) {
      scene.setBandFade(0, f);
      expect(inBand(0).every((m) => m.transparent === want), `fade ${f}`).toBe(true);
    }
    expect(inBand(1).every((m) => !m.transparent)).toBe(true);
    scene.dispose();
  });
});

describe('seasons', () => {
  const seasonal = (): Part[] => [
    part('cladding'), part('hedge', { group: 'trees', layer: 'trees', season: 'summer' }, 2), part('hedge', { group: 'trees', layer: 'trees', season: 'winter' }, 4),
    part('lawn', { group: 'trees', layer: 'trees' }, 6),
  ];
  const meshes = (root: Mesh | { traverse: (f: (o: unknown) => void) => void }): Mesh[] => {
    const out: Mesh[] = [];
    root.traverse((o) => { if (o instanceof Mesh) out.push(o as Mesh); });
    return out;
  };
  test('summer is shown at first, setSeason swaps the batches, stats() follows themeStats of the season', () => {
    const compiled = batchParts(seasonal(), 1, BY_ROLE, PLAIN_FINISH), theme = new OpaqueTheme(), scene = assembleScene(compiled, theme);
    const visible = (): string[] => meshes(scene.root).filter((m) => { for (let p: unknown = m; p; p = (p as Mesh).parent) if (!(p as Mesh).visible) return false; return true; }).map((m) => String(m.userData.season ?? 'all')).sort();
    expect(scene.season).toBe('summer');
    expect(visible()).toEqual(['all', 'all', 'summer']);
    // (this theme makes a material per mesh, so its material count is not themeStats's)
    const counts = (s: ThemeStats): Omit<ThemeStats, 'materials'> => ({ drawCalls: s.drawCalls, fills: s.fills, edges: s.edges, shadowDraws: s.shadowDraws, triangles: s.triangles });
    expect(counts(scene.stats())).toEqual(counts(themeStats(compiled, theme, 'summer')));
    scene.setSeason('winter');
    expect(scene.season).toBe('winter');
    expect(visible()).toEqual(['all', 'all', 'winter']);
    expect(counts(scene.stats())).toEqual(counts(themeStats(compiled, theme, 'winter')));
    scene.dispose();
  });
  test('a group switch never shows the off season', () => {
    const scene = assembleScene(batchParts(seasonal(), 1, BY_ROLE, PLAIN_FINISH), new OpaqueTheme());
    scene.setGroup('trees', false);
    scene.setGroup('trees', true);
    expect(scene.stats().fills).toBe(3);
    scene.setSeason('winter');
    scene.setGroup('trees', false);
    scene.setGroup('trees', true);
    expect(scene.stats().fills).toBe(3);
    scene.dispose();
  });
});

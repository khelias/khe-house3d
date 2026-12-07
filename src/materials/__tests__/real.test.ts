import { describe, expect, test, vi } from 'vitest';
import { Mesh, type BufferGeometry, type Material } from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { compileScene, finishOf, ROLES } from '../../compiler/index.js';
import type { HouseModel } from '../../core/index.js';
import { FIXTURES, modelOf } from '../../compiler/__tests__/parity-helpers.js';
import { assembleScene, themeStats } from '../assemble.js';
import { REAL_COLORS, roleHex, sheenOf } from '../finishes.js';
import { RealTheme } from '../real.js';

const compile = (fixture: (typeof FIXTURES)[number], theme = new RealTheme(), model: HouseModel = modelOf(fixture)) => compileScene(model, theme.compile);

describe.each(FIXTURES)('RealTheme on %s', (fixture) => {
  const compiled = compile(fixture), stats = themeStats(compiled, new RealTheme());
  test('stays within 40 materials and 100 draw calls', () => {
    expect(stats.materials).toBeLessThanOrEqual(40);
    expect(stats.drawCalls).toBeLessThanOrEqual(100);
    expect(stats.edges).toBe(0);
  });
  test('assembles what it counts', () => {
    const scene = assembleScene(compiled, new RealTheme());
    expect(scene.stats()).toEqual(stats);
    scene.dispose();
  });
});

describe('RealTheme on fixture-demo', () => {
  const compiled = compile('fixture-demo.md'), theme = new RealTheme(), stats = themeStats(compiled, theme);
  test('is within the demo budget', () => {
    expect(stats.shadowDraws).toBeLessThanOrEqual(60);
    expect(stats.triangles).toBeLessThanOrEqual(150_000);
  });
  test('draws at most 25 permanently transparent batches', () => {
    const scene = assembleScene(compiled, theme);
    let n = 0;
    scene.root.traverse((o) => { if (o instanceof Mesh && (o.material as Material).userData.alwaysTransparent) n++; });
    expect(n).toBeLessThanOrEqual(25);
    expect(n).toBeGreaterThan(0);
    scene.dispose();
  });
  test('flips transparent only while 0 < fade < 1, glass and the shade stay transparent', () => {
    const scene = assembleScene(compiled, new RealTheme());
    const mats: Material[] = [];
    scene.root.children.find((c) => c.name === 'band 0')!.traverse((o) => { if (o instanceof Mesh) mats.push(o.material as Material); });
    const normal = mats.filter((m) => !m.userData.alwaysTransparent), kept = mats.filter((m) => m.userData.alwaysTransparent);
    expect(normal.length).toBeGreaterThan(0);
    for (const [f, want] of [[1, false], [0.5, true], [0.99, true], [0, false], [1, false]] as const) {
      scene.setBandFade(0, f);
      expect(normal.every((m) => m.transparent === want), `fade ${f}`).toBe(true);
      expect(kept.every((m) => m.transparent)).toBe(true);
    }
    scene.dispose();
  });
});

describe('role colours', () => {
  test('a look surface reaches its role, the base and trim follow the frame unless named', () => {
    const model = structuredClone(modelOf('fixture-model.md'));
    model.look = { surfaces: { cladding: '#112233', oak: { color: '#445566', roughness: 0.3 }, frame: '#aabbcc' } };
    const finish = finishOf(model);
    expect(roleHex('cladding', finish)).toBe('#112233');
    expect(roleHex('base', finish)).toBe('#aabbcc');
    expect(roleHex('trim', finish)).toBe('#aabbcc');
    expect(roleHex('roof', finish)).toBe(REAL_COLORS.roof);
    expect(roleHex('splash', finish)).toBe(REAL_COLORS.linen);
    expect(roleHex('base', finishOf({ ...model, look: { surfaces: { base: '#010203', frame: '#aabbcc' } } }))).toBe('#010203');
    expect(sheenOf('matt:oak', finish).roughness).toBe(0.3);
    expect(sheenOf('matt', finish).roughness).toBe(0.85);
  });
  test('the vertex colours carry the role colour times the shade', () => {
    const model = structuredClone(modelOf('fixture-model.md'));
    model.look = { surfaces: { cladding: '#336699' } };
    const theme = new RealTheme(), compiled = compile('fixture-model.md', theme, model);
    const scene = assembleScene(compiled, theme);
    const want = theme.roleColor('cladding', compiled.finish);
    let seen = false;
    scene.root.traverse((o) => {
      if (!(o instanceof Mesh) || o.userData.class !== 'cladding') return;
      const g = o.geometry as BufferGeometry, c = g.attributes.color!, role = g.attributes.role!;
      for (let i = 0; i < c.count; i++) {
        if (ROLES[role.getX(i)] !== 'cladding') continue;
        seen = true;
        expect(c.getX(i)).toBeCloseTo(want.r, 5);
        expect(c.getZ(i)).toBeCloseTo(want.b, 5);
        return;
      }
    });
    expect(seen).toBe(true);
    scene.dispose();
  });
  test('a shaded part keeps its shade ratio', () => {
    const theme = new RealTheme(), compiled = compile('fixture-demo.md', theme);
    const scene = assembleScene(compiled, theme);
    const ratios = new Set<number>();
    const neighbour = theme.roleColor('neighbour', compiled.finish);
    scene.root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry, role = g.attributes.role!, c = g.attributes.color!;
      for (let i = 0; i < c.count; i++) if (ROLES[role.getX(i)] === 'neighbour') ratios.add(Math.round((c.getX(i) / neighbour.r) * 1e4) / 1e4);
    });
    expect(ratios.size).toBeGreaterThan(1);
    expect([...ratios].every((r) => r > 0.85 && r <= 1.0001)).toBe(true);
    scene.dispose();
  });
  test('writes per-vertex night factor (outside 0.22, neighbour 0.45, cladding 1) and wires it into lit colorNode', () => {
    const theme = new RealTheme(), compiled = compile('fixture-demo.md', theme);
    const scene = assembleScene(compiled, theme);
    const seen = new Map<string, Set<number>>();
    let hasNightAttrNode = false;
    const walk = (n: unknown, visited = new Set<unknown>()): void => {
      if (!n || typeof n !== 'object' || visited.has(n)) return;
      visited.add(n);
      if ((n as { _attributeName?: string })._attributeName === 'night') hasNightAttrNode = true;
      for (const v of Object.values(n)) walk(v, visited);
    };
    scene.root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry, role = g.attributes.role, night = g.attributes.night;
      if (role && night) {
        for (let i = 0; i < role.count; i++) {
          const r = ROLES[role.getX(i)]!;
          let set = seen.get(r);
          if (!set) seen.set(r, (set = new Set()));
          set.add(Math.round(night.getX(i) * 100) / 100);
        }
      }
      if (o.material instanceof MeshStandardNodeMaterial) walk(o.material.colorNode);
    });
    expect([...(seen.get('outside') ?? [])]).toEqual([0.22]);
    expect([...(seen.get('neighbour') ?? [])]).toEqual([0.45]);
    expect([...(seen.get('cladding') ?? [])]).toEqual([1]);
    expect(hasNightAttrNode).toBe(true);
    scene.dispose();
  });
  test('wires room tint and emissive glow into floor classes and rejects models exceeding roomCap', () => {
    const theme = new RealTheme(), compiled = compile('fixture-demo.md', theme);
    const scene = assembleScene(compiled, theme);
    let floorMat: MeshStandardNodeMaterial | null = null;
    scene.root.traverse((o) => {
      if (o instanceof Mesh && o.userData.class === 'planks') floorMat = o.material as MeshStandardNodeMaterial;
    });
    expect(floorMat).toBeInstanceOf(MeshStandardNodeMaterial);
    let hasRoomAttr = false;
    const walk = (n: unknown, visited = new Set<unknown>()): void => {
      if (!n || typeof n !== 'object' || visited.has(n)) return;
      visited.add(n);
      if ((n as { _attributeName?: string })._attributeName === 'room') hasRoomAttr = true;
      for (const v of Object.values(n)) walk(v, visited);
    };
    walk((floorMat as unknown as MeshStandardNodeMaterial).colorNode);
    expect(hasRoomAttr).toBe(true);
    expect((floorMat as unknown as MeshStandardNodeMaterial).emissiveNode).not.toBeNull();
    scene.dispose();

    const tiny = new RealTheme({ roomCap: 2 });
    expect(() => assembleScene(compiled, tiny)).toThrow(/roomCap/);
  });
});

describe('src/materials loads no asset', () => {
  test('building and assembling RealTheme fetches nothing and loads no image', () => {
    const f = vi.fn(() => { throw new Error('fetch'); });
    vi.stubGlobal('fetch', f);
    vi.stubGlobal('Image', class { constructor() { throw new Error('Image'); } });
    const theme = new RealTheme();
    const scene = assembleScene(compile('fixture-demo.md', theme), theme);
    scene.dispose();
    vi.unstubAllGlobals();
    expect(f).not.toHaveBeenCalled();
  });
});

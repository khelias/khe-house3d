import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { Mesh, type Material } from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { vec4 } from 'three/tsl';
import { compileScene } from '../../compiler/index.js';
import type { Finish } from '../../compiler/index.js';
import { FIXTURES, modelOf } from '../../compiler/__tests__/parity-helpers.js';
import { PLAIN_FINISH } from '../../compiler/__tests__/options.js';
import { assembleScene } from '../assemble.js';
import { RealTheme } from '../real.js';
import { patternFor, type Pattern } from '../tsl/index.js';

const boards = (angle_deg: 0 | 45 | 90, extra: { board?: number; groove?: number } = {}): Finish => ({ ...PLAIN_FINISH, cladding: { pattern: 'boards', angle_deg, ...extra } });
const roof = (pattern: 'plain' | 'seam' | 'tile'): Finish => ({ ...PLAIN_FINISH, roof: { pattern } });

const COLOR_CLASSES = ['deck', 'staves', 'pavers', 'planks', 'tiles', 'splash', 'lawn', 'road'];
const PLAIN_CLASSES = ['matt', 'matt:oak', 'glass', 'sheer', 'shade', 'kitchenTop', 'sofa', 'polish', 'steel', 'liner', 'sanitary', 'mirror', 'nothing'];

const all: [string, Finish][] = [
  ...COLOR_CLASSES.map((c): [string, Finish] => [c, PLAIN_FINISH]),
  ['cladding', boards(45)], ['cladding', boards(0)], ['cladding', boards(90, { board: 0.15, groove: 0.1 })],
  ['roof', roof('seam')], ['roof', roof('tile')], ['mesh', PLAIN_FINISH], ['water', PLAIN_FINISH],
];

describe('patternFor', () => {
  test('gives the patterned classes a pattern and the rest none', () => {
    for (const [cls, finish] of all) expect(patternFor(cls, finish), `${cls}`).not.toBeNull();
    for (const cls of PLAIN_CLASSES) expect(patternFor(cls, PLAIN_FINISH), cls).toBeNull();
    expect(patternFor('cladding', PLAIN_FINISH)).toBeNull();
    expect(patternFor('roof', roof('plain'))).toBeNull();
  });
  test('gives each class the nodes it is for', () => {
    for (const c of COLOR_CLASSES) expect(patternFor(c, PLAIN_FINISH)!.color, c).toBeDefined();
    expect(patternFor('cladding', boards(45))!.color).toBeDefined();
    const mesh = patternFor('mesh', PLAIN_FINISH)!;
    expect(mesh.color).toBeDefined();
    expect(mesh.alpha).toBeDefined();
    expect(mesh.transparent).toBe(true);
    const water = patternFor('water', PLAIN_FINISH)!;
    expect(water.normal).toBeDefined();
    expect(water.color).toBeUndefined();
  });
  test('each pattern builds a node material', () => {
    for (const [cls, finish] of all) {
      const p: Pattern = patternFor(cls, finish)!;
      const m = new MeshStandardNodeMaterial();
      m.vertexColors = true;
      if (p.color) m.colorNode = vec4(p.color, 1);
      if (p.normal) m.normalNode = p.normal;
      if (p.alpha) m.opacityNode = p.alpha;
      if (p.color) expect(m.colorNode, cls).toBeTruthy();
      m.dispose();
    }
  });
});

describe('src/materials draws no texture and patches no shader', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === '__tests__' ? [] : files(join(dir, e.name))) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []));
  const sources = files(fileURLToPath(new URL('..', import.meta.url))).map((f) => readFileSync(f, 'utf8'));
  const banned = ['Data' + 'Texture', 'onBefore' + 'Compile'];
  test('reads the sources it greps', () => expect(sources.length).toBeGreaterThan(8));
  test.each(banned)('has no %s', (word) => {
    expect(sources.filter((s) => s.includes(word))).toHaveLength(0);
  });
});

describe('RealTheme on fixture-demo', () => {
  test('dresses its patterned classes with a colour node', () => {
    const theme = new RealTheme(), scene = assembleScene(compileScene(modelOf(FIXTURES.find((f) => f === 'fixture-demo.md')!), theme.compile), theme);
    const seen = new Set<string>();
    scene.root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const cls = String(o.userData.class).split(':')[0]!, m = o.material as Material & { colorNode?: unknown; normalNode?: unknown };
      if (COLOR_CLASSES.includes(cls) || cls === 'mesh') {
        seen.add(cls);
        expect(m.colorNode, cls).toBeTruthy();
      }
      if (cls === 'water') {
        seen.add(cls);
        expect(m.normalNode).toBeTruthy();
      }
    });
    expect(seen.size).toBeGreaterThan(2);
    scene.dispose();
  });
});

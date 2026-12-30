/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any */
// The model validator: it accepts what scripts/house3d_model.py accepts on the made-up houses and
// refuses each malformed model listed here, as Python does. It is stricter in one place: the schema
// requires an id on a room and a showcase feature, which Python's validate() does not. It is looser
// in one: geometry.ground may be -0.2 to -0.1 (a floor 10-15 cm above the ground), which Python refused. v2 checks a subset of Python's rules
// (the schema's shape plus the cross-field rules in validate.ts), so Python stays the reference and
// the cases here are ones both must refuse.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { loadModel, parseLayers, validateLayers, validateModel } from '../index.js';
import { FIXTURES, ROOT, fixtureText, python } from './helpers.js';

type Any = Record<string, any>;
const layersOf = (name: string): Any => structuredClone(parseLayers(fixtureText(name)));

interface Case {
  name: string;
  layers: Any;
  /** Python's and v2's verdicts: accepted or refused. */
  ok: boolean;
}
const cases: Case[] = [];
const accepts = (name: string, layers: Any) => cases.push({ name, layers, ok: true });
const refuses = (name: string, layers: Any) => cases.push({ name, layers, ok: false });
const mutated = (fixture: string, f: (l: Any) => void): Any => {
  const l = layersOf(fixture);
  f(l);
  return l;
};
const firstWith = <T>(list: T[], pred: (t: T) => boolean): T => list.find(pred) as T;

for (const f of FIXTURES) accepts(f, layersOf(f));
accepts('a model carrying ground', mutated('fixture-model.md', (l) => { l.geometry.ground = -0.5; }));
accepts('ground 0', mutated('fixture-model.md', (l) => { l.geometry.ground = 0; }));

refuses('hip wing with x0 past x1', mutated('fixture-twostorey.md', (l) => { l.geometry.roofs.main.rects[0] = [9, 0, 1, 5]; }));
refuses('hip wing without eave_y', mutated('fixture-twostorey.md', (l) => { delete l.geometry.roofs.main.eave_y; }));
refuses('gable wing with a ridge on y', mutated('fixture-twostorey.md', (l) => { l.geometry.roofs.garage.ridge = 'y'; }));
refuses('flat wing without rects', mutated('fixture-twostorey.md', (l) => { delete l.geometry.roofs.porch.rects; }));
refuses('levels not ascending', mutated('fixture-twostorey.md', (l) => { l.geometry.levels = [3, 0]; }));
refuses('levels without 0', mutated('fixture-twostorey.md', (l) => { l.geometry.levels = [1, 3]; }));
refuses('ceilings of the wrong length', mutated('fixture-storeys.md', (l) => { l.geometry.ceilings = [2.5, 2.5]; }));
refuses('furniture on a level that does not exist', mutated('fixture-twostorey.md', (l) => { l.geometry.furniture[0].level = 7; }));
refuses('opening past the wall end', mutated('fixture-model.md', (l) => {
  const w = firstWith<Any>(l.geometry.walls, (x) => (x.openings ?? []).length > 0);
  w.openings[0].c = 500;
}));
refuses('unknown fixture finish', mutated('fixture-model.md', (l) => { l.geometry.fixtures[0].finish = 'gold'; }));
refuses('woodstore with a path', mutated('fixture-model.md', (l) => {
  l.private.future.items.push({ id: 'wood', kind: 'woodstore', name: 'Wood', pos: [34.013, 13.013], path: [[0, 1, 0], [1, 1, 1]] });
}));
refuses('ground out of range', mutated('fixture-model.md', (l) => { l.geometry.ground = 1; }));
refuses('duplicate room ids', mutated('fixture-model.md', (l) => { l.rooms.rooms.push(structuredClone(l.rooms.rooms[0])); }));
refuses('roof step naming a roof that is not there', mutated('fixture-model.md', (l) => { l.geometry.roof_steps[0].top = 'nowhere'; }));
refuses('no ceiling', mutated('fixture-model.md', (l) => { delete l.geometry.ceiling; }));
const piece = { rect: [1, 1, 2, 2], y: [0, 1] };
const furnished = (item: Any) => mutated('fixture-model.md', (l) => { l.geometry.furniture.push(item); });
refuses('a window without a sill', mutated('fixture-model.md', (l) => {
  const isWindow = (o: Any): boolean => o.kind === 'window';
  const w = firstWith<Any>(l.geometry.walls, (x) => ((x.openings ?? []) as Any[]).some(isWindow));
  const win = firstWith<Any>(w.openings, isWindow);
  delete win.sill;
}));
refuses('a sliding gate without slide', mutated('fixture-model.md', (l) => {
  (l.geometry.site.gates ??= []).push({ a: [0, 0], b: [3, 0], height: 1.5, kind: 'sliding' });
}));
refuses('a swing gate without opens', mutated('fixture-model.md', (l) => {
  (l.geometry.site.gates ??= []).push({ a: [0, 0], b: [3, 0], height: 1.5, kind: 'swing1' });
}));
refuses('a wall light without face', mutated('fixture-model.md', (l) => {
  (l.geometry.site.lights ??= []).push({ pos: [1, 2, 1], kind: 'wall' });
}));
refuses('a wall fixture without face', mutated('fixture-model.md', (l) => {
  l.geometry.fixtures.push({ id: 'wash', kind: 'wall_spot', pos: [1, 2, 1], finish: 'black' });
}));
refuses('a PV item without kwp', mutated('fixture-model.md', (l) => {
  l.private.future.items.push({ id: 'pv-x', kind: 'pv', name: 'PV', pos: [30.013, 10.013], roof: Object.keys(l.geometry.roofs)[0], size: [3, 2], panels: 4 });
}));
refuses('a stair without up', furnished({ kind: 'stair', ...piece }));
refuses('base units without along and fronts', furnished({ kind: 'base_units', ...piece }));
refuses('a vanity without basins', furnished({ kind: 'vanity', along: 'x', fronts: [['door', 1]], ...piece }));
refuses('a pendant with a face', mutated('fixture-model.md', (l) => {
  l.geometry.fixtures.push({ id: 'drop', kind: 'pendant', pos: [1, 2, 1], face: [1, 0], finish: 'black' });
}));
refuses('a wall fixture facing nowhere', mutated('fixture-model.md', (l) => {
  l.geometry.fixtures.push({ id: 'wash', kind: 'wall_spot', pos: [1, 2, 1], face: [0, 0], finish: 'black' });
}));
refuses('a wall light facing nowhere', mutated('fixture-model.md', (l) => {
  (l.geometry.site.lights ??= []).push({ pos: [1, 2, 1], kind: 'wall', face: [0, 0] });
}));
refuses('a chair with two backs', furnished({ kind: 'chair', back: ['x0', 'x1'], ...piece }));
refuses('a sofa back on a circle', furnished({ kind: 'sofa', back: ['x0'], circle: [1, 1, 1], y: [0, 1] }));
refuses('a back on a bed', furnished({ kind: 'bed', back: ['x0'], ...piece }));
refuses('art on a table', furnished({ kind: 'table', art: 1, ...piece }));
refuses('a plant without a rect', furnished({ kind: 'plant', circle: [1, 1, 0.3], y: [0, 1] }));
refuses('a table in a kitchen finish', furnished({ kind: 'table', finish: 'kitchen', ...piece }));
refuses('the surroundings layer with another key', mutated('fixture-model.md', (l) => {
  l.surroundings = { surroundings: { source: 'made up', buildings: [], roads: [] }, extra: 1 };
}));
refuses('a device naming a fixture that is not one', mutated('fixture-model.md', (l) => {
  const d = firstWith<Any>(l.private.devices, (x) => x.type === 'light');
  d.fixture = 'nowhere';
}));
refuses('a missing layer', mutated('fixture-model.md', (l) => { delete l.showcase; }));
refuses('a layer that is not an object', mutated('fixture-model.md', (l) => { l.showcase = []; }));
refuses('a key in two layers', mutated('fixture-model.md', (l) => { l.rooms.ceiling = 2.5; }));

const pythonVerdicts = python<number[]>(
  `
import house3d_model as m
print(json.dumps([len(m.validate(c)) for c in json.load(sys.stdin)]))
`,
  cases.map((c) => c.layers),
);

describe('model validation against house3d_model.py', () => {
  test.each(cases.map((c, i) => [c.name, c, pythonVerdicts[i]] as const))('%s', (_, c, pyProblems) => {
    const problems = validateLayers(c.layers);
    expect(pyProblems === 0, `python says ${pyProblems} problems`).toBe(c.ok);
    expect(problems.length === 0, JSON.stringify(problems.slice(0, 3))).toBe(c.ok);
  });

  test('a refusal says where and why', () => {
    const m = loadModel(fixtureText('fixture-model.md')) as unknown as Any;
    m.fixtures[0].finish = 'gold';
    const [p] = validateModel(m);
    expect(p).toMatchObject({ source: 'schema', path: '/fixtures/0/finish' });
    m.fixtures[0].finish = 'black';
    m.walls[0].openings = [{ kind: 'window', c: 50, w: 1, h: 1, sill: 1 }];
    expect(validateModel(m).map((x) => x.source)).toEqual(['semantic']);
  });

  test('a non-object model is refused, not thrown at', () => {
    expect(validateModel(null).length).toBeGreaterThan(0);
    expect(validateModel([]).length).toBeGreaterThan(0);
  });
});

describe('the ground limit', () => {
  const groundAt = (ground: number) => mutated('fixture-model.md', (l) => { l.geometry.ground = ground; });
  test.each([-0.1, -0.15, -1.5])('ground %s is accepted', (g) => {
    expect(validateLayers(groundAt(g))).toEqual([]);
  });
  test.each([-0.05, -1.6])('ground %s is refused', (g) => {
    expect(validateLayers(groundAt(g)).map((p) => p.path)).toContain('/ground');
  });
});

describe('the generated schema validator', () => {
  const generated = readFileSync(new URL('../generated/schema-validator.js', import.meta.url), 'utf-8');

  test('has no import, require or new Function, so a strict CSP can load it', () => {
    expect(generated).not.toMatch(/\brequire\s*\(/);
    expect(generated).not.toMatch(/^\s*import[\s{(]/m);
    expect(generated).not.toMatch(/new Function|\beval\s*\(/);
  });

  test('is what gen:validator makes of the schema now', async () => {
    const gen = (await import(/* @vite-ignore */ `${ROOT}scripts/gen-schema-validator.mjs`)) as { generate: () => { js: string; dts: string } };
    const { js, dts } = gen.generate();
    expect(js === generated, 'schema-validator.js is stale: run npm run gen:validator').toBe(true);
    expect(dts === readFileSync(new URL('../generated/schema-validator.d.ts', import.meta.url), 'utf-8'), 'schema-validator.d.ts is stale').toBe(true);
  });
});

describe('a planned item\'s own heights', () => {
  const says = (item: Record<string, unknown>): string[] => {
    const m = loadModel(fixtureText('fixture-demo.md'));
    (m as { future: unknown }).future = { as_of: '2026-12-25', items: [{ id: 'i', name: 'i', pos: [20.913, 10.013], ...item }] };
    return validateModel(m).map((x) => x.path);
  };
  const tub = (heights: Record<string, number>): string[] => says({ kind: 'tub', shape: 'octagon', deck: { size: [4, 4], offset: [0, 0] }, heights });

  test('a tub deck under its rim and screens passes; one too near either, a chimney inside the stove or a rim over a sunk floor does not', () => {
    expect(tub({ rim: 0.92, deck: 0.583, screen: 2.38, chimney: 3.72 })).toEqual([]);
    for (const heights of [{ deck: 1 }, { deck: 0.5, screen: 0.55 }, { chimney: 0.7 }, { rim: 0.6 }] as Record<string, number>[]) expect(tub(heights).length, JSON.stringify(heights)).toBeGreaterThan(0);
  });

  test('only a firewood store has a height, and room for logs under its roof', () => {
    expect(says({ kind: 'woodstore', height: 0.95 })).toEqual([]);
    expect(says({ kind: 'woodstore', height: 0.7 })).not.toEqual([]);
    expect(says({ kind: 'greenhouse', height: 2 })).not.toEqual([]);
  });
});

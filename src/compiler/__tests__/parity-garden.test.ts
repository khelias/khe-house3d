import { describe, expect, test } from 'vitest';
import { Box3, Vector3, type BufferAttribute } from 'three';
import { drawn } from '../batch.js';
import { collectParts } from '../index.js';
import { isLight, ROLES, type GroupId, type LayerId, type Part } from '../types.js';
import { WIREFRAME } from './options.js';
import stats from './v1-stats.json';
import { AREA_REL, BBOX_M, expectLayerParity, FIXTURES, geoStats, modelOf } from './parity-helpers.js';

const v1stats = stats as unknown as Record<string, { simple: { layers: Record<string, { bbox: [number[], number[]] | null }> } }>;

// v1's numbers for the synthetic future list below, which no fixture matches (float32 against double drift)
type V1 = { triangles: number; area: number; bbox: [number[], number[]] };

const GARDEN: readonly [LayerId, GroupId][] = [['trees', 'trees'], ['surroundings', 'surroundings'], ['future', 'future']];

describe.each(GARDEN)('%s layer', (layer, group) => {
  test.each(FIXTURES)('matches v1 on %s', (f) => expectLayerParity(f, layer));

  test('fixture-demo has parts, each in its group with a known role', () => {
    const parts = collectParts(modelOf('fixture-demo.md'), layer);
    expect(parts.length).toBeGreaterThan(0);
    for (const p of parts) {
      expect(p.layer).toBe(layer);
      expect(p.group).toBe(group);
      expect(ROLES).toContain(p.role);
    }
  });
});

const rolesOf = (parts: Part[]): string[] => [...new Set(parts.map((p) => p.role))].sort();
const tagsOf = (parts: Part[]): string[] => [...new Set(parts.map((p) => p.tag ?? ''))].sort();

describe('trees', () => {
  const parts = collectParts(modelOf('fixture-demo.md'), 'trees'), trees = modelOf('fixture-demo.md').site.trees!;
  test('one crown and one trunk per tree, no cards or bare crowns', () => {
    expect(parts.filter((p) => p.tag === 'crown')).toHaveLength(trees.length);
    expect(parts.filter((p) => p.tag === 'trunk')).toHaveLength(trees.length);
    expect(tagsOf(parts)).toEqual(['branch', 'cap', 'crown', 'trunk']);
  });
  test('a birch has a bark trunk and no branches, the others a plain trunk and three', () => {
    const kinds = trees.map((t) => t.kind);
    expect(parts.filter((p) => p.role === 'bark')).toHaveLength(kinds.filter((k) => k === 'birch').length);
    expect(parts.filter((p) => p.tag === 'branch')).toHaveLength(3 * kinds.filter((k) => k !== 'birch').length);
    expect(parts.filter((p) => p.tag === 'crown').every((p) => p.role === 'crown' && p.cast && !p.geometry.attributes.uv && !!p.geometry.attributes.color)).toBe(true);
  });
  test('the two fixtures without trees give none', () => {
    for (const f of ['fixture-twostorey.md', 'fixture-storeys.md'] as const) expect(collectParts(modelOf(f), 'trees')).toEqual([]);
  });
});

describe('surroundings', () => {
  const parts = collectParts(modelOf('fixture-demo.md'), 'surroundings');
  test('neighbours, their stand-in roofs and the street, in v1 order of roles', () => {
    expect(rolesOf(parts)).toEqual(['neighbour', 'neighbourRoof', 'road']);
    expect(parts.every((p) => p.receive && !p.cast && p.band === -1)).toBe(true);
  });
  test('the street lies a hair under the ground and gable roofs are lit-only decor', () => {
    const roads = parts.filter((p) => p.role === 'road');
    expect(roads.length).toBeGreaterThan(0);
    roads.forEach((p) => {
      const { bbox } = geoStats([p.geometry]);
      expect(bbox.min.y).toBeCloseTo(-0.01, 6);
      expect(bbox.max.y).toBeCloseTo(-0.01, 6);
    });
    expect(parts.filter((p) => p.tag === 'roof').every((p) => p.decor)).toBe(true);
    expect(parts.filter((p) => p.tag === 'neighbour').every((p) => p.edges === 'solid')).toBe(true);
  });
  test('a gabled neighbour is a full-height block for a theme without decor, and the cut block, ends and roof for one with', () => {
    const gabled = parts.filter((p) => p.tag === 'neighbour' && (p.plain || p.decor));
    expect(gabled.length).toBeGreaterThan(0);
    expect(gabled.filter((p) => p.plain)).toHaveLength(gabled.filter((p) => p.decor).length);
    expect(parts.some((p) => p.tag === 'gable' && p.decor)).toBe(true);
  });
  test('the wireframe style draws the surroundings as v1 does: full height, the same bounding box', () => {
    const drawnParts = parts.filter((p) => drawn(p, WIREFRAME));
    const want = v1stats['fixture-demo.md']!.simple.layers.surroundings!.bbox!;
    const { bbox } = geoStats(drawnParts.map((p) => p.geometry));
    expect(drawnParts.some((p) => p.tag === 'roof' || p.tag === 'gable')).toBe(false);
    // the street lies 1 cm under the ground in both styles here (v1's wireframe draws it at 0): the lowest point is the one difference
    [bbox.min, bbox.max].forEach((pt, k) => pt.toArray().forEach((v, d) => { if (!(k === 0 && d === 1)) expect(Math.abs(v - want[k]![d]!)).toBeLessThan(1e-4); }));
    expect(bbox.max.y).toBeCloseTo(7.1, 4);
  });
});

describe('future', () => {
  const all = collectParts(modelOf('fixture-demo.md'), 'future');
  // winter's snow on the panels is counted apart (parity-winter.test.ts)
  const parts = all.filter((p) => p.tag !== 'pv-snow');
  test('panels, charger, battery, greenhouse and tub, as bodies with no glow or snow', () => {
    expect(rolesOf(parts)).toEqual(['anthracite', 'blackGlass', 'cabinet', 'frame', 'glass', 'steel', 'timber', 'water']);
    expect(parts.filter((p) => p.tag === 'panel')).toHaveLength(20);
  });
  test('each panel has winter\'s snow blanket on its glass: decor, no shadow, in the panel\'s band, a little smaller and thicker than the glass', () => {
    const snow = all.filter((p) => p.tag === 'pv-snow');
    expect(snow).toHaveLength(20);
    expect(snow.every((p) => p.role === 'snow' && p.season === 'winter' && p.decor && !p.cast && p.group === 'future')).toBe(true);
    expect(snow.map((p) => p.band)).toEqual(all.filter((p) => p.tag === 'panel').map((p) => p.band));
    // the first panel's blanket lies over its glass, inside its outline
    const box = (p: Part): Box3 => new Box3().setFromBufferAttribute(p.geometry.attributes.position as BufferAttribute);
    const glass = box(all.find((p) => p.tag === 'panel')!), blanket = box(snow[0]!);
    expect(blanket.getCenter(new Vector3()).y).toBeGreaterThan(glass.getCenter(new Vector3()).y);
    expect(glass.containsPoint(blanket.getCenter(new Vector3()).setY(glass.getCenter(new Vector3()).y))).toBe(true);
  });
  test('the panels ride the top band, the rest stand on the ground group, glass casts no shadow', () => {
    const top = (modelOf('fixture-demo.md').levels?.length ?? 1) - 1;
    expect(parts.filter((p) => p.tag === 'panel' || p.tag === 'rim').every((p) => p.band === Math.max(top, 0))).toBe(true);
    expect(parts.filter((p) => p.role === 'glass').every((p) => !p.cast)).toBe(true);
    expect(parts.every((p) => p.receive)).toBe(true);
  });
});

// What no fixture has: an octagon tub with a deck, screens, a stove and walks (also undecked and turned), firewood stores,
// festoons that share posts with the screens, and a shed-roof-free PV array turned a quarter. The numbers are v1's real style
// on the same items (scripts/house3d-v1-stats.mjs with the deferred parts as above, plus the glow parts it hides by day).
const EXTRA = {"as_of":"x","items":[
{"id":"pvs","kind":"pv","name":"p","pos":[3,3],"roof":"main","size":[4,2.5],"panels":4,"rot":90},
{"id":"t2","kind":"tub","name":"t","shape":"octagon","pos":[30,12],"rot":0,"size":[2,2],"deck":{"size":[5,5],"offset":[0,0]},"screens":["n","w"],"stove":"n","walks":[[2.5,-1,5,1],[-3,2,0,4]],"walk_leds":[0]},
{"id":"t3","kind":"tub","name":"t","shape":"octagon","pos":[30,20],"rot":90,"size":[2,2]},
{"id":"t4","kind":"tub","name":"t","shape":"octagon","pos":[34,20],"rot":30,"size":[2.4,2],"deck":{"size":[5,4],"offset":[0.3,0]},"screens":["e","s"],"stove":"e","walks":[[-2,-3,2,-2]]},
{"id":"w1","kind":"woodstore","name":"w","pos":[25,20],"rot":90,"size":[2,0.75]},
{"id":"w2","kind":"woodstore","name":"w","pos":[25,24],"rot":0},
{"id":"f1","kind":"festoon","name":"f","pos":[30,12],"rot":0,"path":[[-2.5,2.6,-2.5],[0,2.4,-2.5],[2.5,2.5,0],[2.5,2.6,2.5]],"posts":[[-2.5,-2.5,2.6],[2.5,2.5,2.6],[2.5,-2.5,2.4],[-2.2,-2.2,2.3]]},
{"id":"f2","kind":"festoon","name":"f","pos":[10,10],"rot":0,"path":[[0,2.5,0],[3,2.5,0]],"posts":[[0,0,2.5]]}
]};
const EXTRA_V1: V1 = { triangles: 20766, area: 560.51169, bbox: [[1.8525, -0.25, 1.451794], [38.047114, 5.954829, 24.380882]] };

describe('future items no fixture has', () => {
  const model = modelOf('fixture-demo.md');
  (model as { future: unknown }).future = EXTRA;
  const parts = collectParts(model, 'future').filter((p) => p.tag !== 'pv-snow');
  // v1's numbers leave the glows out (it hides them by day)
  test('match v1 in triangles, area and box', () => {
    const got = geoStats(parts.filter((p) => !isLight(p.role)).map((p) => p.geometry));
    expect(got.triangles).toBe(EXTRA_V1.triangles);
    expect(Math.abs(got.area - EXTRA_V1.area) / EXTRA_V1.area).toBeLessThan(AREA_REL);
    [got.bbox.min, got.bbox.max].forEach((p, k) => p.toArray().forEach((v, d) => expect(Math.abs(v - EXTRA_V1.bbox[k]![d]!)).toBeLessThan(BBOX_M)));
  });
  test('every kind is built, with its bodies and the glows apart', () => {
    const tags = new Set(parts.map((p) => p.tag));
    for (const t of ['shell', 'liner', 'deck', 'walk', 'boards', 'stove', 'pad', 'logs', 'roof', 'sill', 'wire', 'arm', 'post']) expect(tags, t).toContain(t);
    expect(parts.every((p) => p.group === 'future' && ROLES.includes(p.role))).toBe(true);
    expect(rolesOf(parts)).toEqual(expect.arrayContaining(['tubWood', 'tubLiner', 'deck', 'paving', 'timber', 'handle', 'anthracite', 'steel']));
  });
  test('the festoon wire does not cast a shadow, the firewood bark and ends are timber', () => {
    expect(parts.filter((p) => p.tag === 'wire').every((p) => !p.cast)).toBe(true);
    expect(parts.filter((p) => p.tag === 'logs').every((p) => p.role === 'timber' && !!p.geometry.attributes.color)).toBe(true);
  });
});

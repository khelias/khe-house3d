// The rules for openings and walls that v1's Python validator never had or that v2 had not ported:
// each case is one wall added to a made-up house, and what the validator says about it.
import { describe, expect, test } from 'vitest';
import { loadModel, validateModel } from '../index.js';
import { fixtureText } from './helpers.js';

type Any = Record<string, unknown>;

/** What is said about one more wall, 6 m long and 2.7 m high unless told otherwise, as "path: message". */
function says(wall: Any, fixture = 'fixture-model.md', roofs: Any = {}): string[] {
  const m = loadModel(fixtureText(fixture)) as unknown as { walls: Any[]; roofs: Any };
  Object.assign(m.roofs, roofs);
  const i = m.walls.push({ a: [0, 0], b: [6, 0], t: 0.2, top: 2.7, ...wall }) - 1;
  return validateModel(m).map((p) => `${p.path.replace(`/walls/${i}`, 'wall')}: ${p.message}`);
}

const win = (o: Any = {}): Any => ({ kind: 'window', c: 2, w: 1.2, h: 1.3, sill: 0.9, ...o });
const door = (o: Any = {}): Any => ({ kind: 'door', c: 2, w: 1.5, h: 2.1, ...o });
const openings = (...list: Any[]): string[] => says({ openings: list });
const one = (found: string[], path: string, message: RegExp): void => {
  expect(found, JSON.stringify(found)).toHaveLength(1);
  expect(found[0]).toMatch(new RegExp(`^${path}: `));
  expect(found[0]).toMatch(message);
};

describe('an opening\'s size and height', () => {
  test('a window and a door that fit pass', () => {
    expect(openings(win(), door({ c: 4.5 }))).toEqual([]);
  });

  test.each([
    ['a height of 9 for 0.9', win({ h: 9 }), /window.*9\.90.*above the wall's top 2\.70/],
    ['a sill of 13 for 1.3', win({ sill: 13 }), /window.*14\.30.*above the wall's top 2\.70/],
    ['a door taller than its wall', door({ h: 3 }), /door.*3\.00.*above the wall's top 2\.70/],
  ])('%s is refused', (_, o, message) => {
    one(openings(o), 'wall/openings/0', message);
  });

  test.each([
    ['a width of 0', win({ w: 0 }), /width 0 .*above 0/],
    ['a negative width', win({ w: -1.2 }), /width -1\.2 .*above 0/],
    ['a height of 0', win({ h: 0 }), /height 0 .*above 0/],
    ['a negative height', win({ h: -1.3 }), /height -1\.3 .*above 0/],
    ['a sill below the floor', win({ sill: -0.5 }), /sill -0\.5 .*below the floor/],
  ])('%s is refused', (_, o, message) => {
    one(openings(o), 'wall/openings/0', message);
  });

  const under = (roof: Any, o: Any): string[] => says({ top: 'r', openings: [o] }, 'fixture-model.md', { r: { thick: 0.2, ...roof } });

  test.each([
    // drawn 6 cm under the roof
    ['just under the roof line', { kind: 'flat', y: 2.7, rects: [[-1, -1, 7, 1]] }, win({ sill: 1.4, h: 1.28 }), 2.64],
    // the roof is 2.7 high over the wall's middle and 2.6 over its outer face
    ['over an eave wall\'s outer face', { kind: 'gable', ridge: 'x', eave_y: 2.4, slope: 1, rects: [[-1, -0.3, 7, 5]] }, win({ h: 1.7 }), 2.54],
    // 4 high at both of the window's edges, 2.5 in the middle of it
    ['through the valley between two wings', { kind: 'gable', ridge: 'z', eave_y: 2, slope: 1, rects: [[-1, -1, 3.5, 5], [2.5, -1, 7, 5]] }, win({ c: 3, w: 3, h: 1.7 }), 2.44],
  ])('an opening %s is refused', (_, roof, o, top) => {
    one(under(roof, o), 'wall/openings/0', new RegExp(`above the wall's top ${top.toFixed(2)}`));
    expect(under(roof, { ...o, h: (o.h as number) - 0.9 })).toEqual([]);
  });

  test('no opening reaches over the storey\'s cut, where the view cuts the wall in two', () => {
    // the gable runs up to 4.4 there, the ground storey's cut is 2.7
    one(says({ a: [31, 4], b: [37, 4], top: 'wingN', openings: [win({ c: 3, h: 3 })] }), 'wall/openings/0', /above the storey's cut 2\.70/);
    one(says({ top: 4, cut: 1.5, openings: [win()] }), 'wall/openings/0', /above the storey's cut 1\.50/);
  });

  test('an upper storey\'s openings are measured from its own floor', () => {
    const upper = (o: Any): string[] => says({ level: 1, top: 5.4, openings: [o] }, 'fixture-twostorey.md');
    expect(upper(win())).toEqual([]);
    one(upper(win({ h: 2 })), 'wall/openings/0', /above the wall's top 5\.40/);
  });
});

describe('two openings of one wall', () => {
  test.each([
    ['a window twice', win(), win()],
    ['a window half over another', win(), win({ c: 2.6, sill: 1.4, h: 1 })],
    ['a window in a door', door(), win({ c: 2.5 })],
    ['a window under a raised door\'s leaf', door({ sill: 0.5 }), win({ sill: 0, h: 0.4 })],
  ])('%s is refused', (_, a, b) => {
    one(openings(a, b), 'wall/openings/1', /overlaps openings\[0\]/);
  });

  test('a window above a door and openings side by side pass', () => {
    expect(openings(door(), win({ sill: 2.2, h: 0.4 }), win({ c: 3.35 }))).toEqual([]);
  });
});

describe('a door\'s sidelights', () => {
  const lit = (sidelights: Any[], o: Any = {}): string[] => openings(door({ sidelights, ...o }));

  test('one at each end with a leaf between pass', () => {
    expect(lit([{ end: 'a', w: 0.4 }, { end: 'b', w: 0.4 }])).toEqual([]);
  });

  test.each([
    ['one wider than its door', [{ end: 'a', w: 2 }], {}, /leave the leaf -0\.50 m.*0\.6/],
    ['two that leave no leaf', [{ end: 'a', w: 0.5 }, { end: 'b', w: 0.5 }], {}, /leave the leaf 0\.50 m.*0\.6/],
    ['one thinner than its frame', [{ end: 'a', w: 0.05 }], {}, /width 0\.05 .*0\.1/],
    ['two at one end', [{ end: 'a', w: 0.3 }, { end: 'a', w: 0.3 }], {}, /at most one sidelight at each end/],
    ['one beside a glass strip', [{ end: 'a', w: 0.3 }], { glass: 0.2 }, /not .*glass, hinge, swing or open/],
  ])('%s is refused', (_, sidelights, o, message) => {
    one(lit(sidelights, o), 'wall/openings/0/sidelights', message);
  });

  test('a window has none', () => {
    one(openings(win({ sidelights: [{ end: 'a', w: 0.3 }] })), 'wall/openings/0/sidelights', /only a door/);
  });
});

describe('a wall\'s length', () => {
  test('a wall that ends where it starts is refused', () => {
    one(says({ a: [1, 1], b: [1, 1] }), 'wall', /no length/);
  });
});

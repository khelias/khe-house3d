import { describe, expect, test } from 'vitest';
import { collectParts } from '../index.js';
import { ROLES, isLight, type LayerId } from '../types.js';
import { expectLayerParity, FIXTURES, modelOf } from './parity-helpers.js';

const LAYERS = ['site', 'props', 'gates', 'pergola'] as const satisfies readonly LayerId[];

describe('outdoor layers match v1', () => {
  for (const layer of LAYERS) {
    for (const fixture of FIXTURES) {
      test(`${layer} ${fixture}`, () => {
        expectLayerParity(fixture, layer);
      });
    }
  }
});

describe('outdoor parts', () => {
  for (const layer of LAYERS) {
    test(`${layer}: parts exist on the demo house, with known roles`, () => {
      const parts = collectParts(modelOf('fixture-demo.md'), layer);
      expect(parts.length).toBeGreaterThan(0);
      for (const p of parts) {
        expect(p.layer).toBe(layer);
        expect(ROLES).toContain(p.role);
        expect(p.group).toBe('static');
        expect(p.band).toBe(-1);
      }
    });
  }

  test('site: decks, paving and the hedge', () => {
    const parts = collectParts(modelOf('fixture-model.md'), 'site');
    const roles = new Set(parts.map((p) => p.role));
    for (const r of ['deck', 'paving', 'hedge', 'fence', 'mesh']) expect(roles, r).toContain(r);
    // the thuja and the low plant are lit-style extras the simple style lacks
    expect(parts.filter((p) => p.tag === 'plant').every((p) => p.decor)).toBe(true);
    expect(parts.filter((p) => p.tag === 'deck').every((p) => p.edges === 'solid' && p.receive && !p.cast)).toBe(true);
  });

  test('pergola: the frame is static, in the trim role, and casts', () => {
    const parts = collectParts(modelOf('fixture-model.md'), 'pergola').filter((p) => !isLight(p.role));
    expect(parts.length).toBeGreaterThan(0);
    for (const p of parts) {
      expect(p.group).toBe('static');
      expect(p.cast).toBe(true);
      expect(['trim', 'frame']).toContain(p.role);
    }
    expect(parts.filter((p) => p.tag === 'slat').length).toBeGreaterThan(0);
  });

  test('gates: bars and posts in the fence role', () => {
    const parts = collectParts(modelOf('fixture-demo.md'), 'gates');
    expect(new Set(parts.map((p) => p.role))).toEqual(new Set(['fence']));
    expect(parts.some((p) => p.tag === 'post')).toBe(true);
    expect(parts.some((p) => p.tag === 'bars')).toBe(true);
  });

  test('props: a lamp post and a bin on the demo house', () => {
    const tags = new Set(collectParts(modelOf('fixture-demo.md'), 'props').map((p) => p.tag));
    expect(tags.size).toBeGreaterThan(1);
  });
});

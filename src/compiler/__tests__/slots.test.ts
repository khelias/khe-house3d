import { describe, expect, test } from 'vitest';
import { collectParts, compileScene } from '../index.js';
import type { Slot } from '../types.js';
import { BY_ROLE } from './options.js';
import { FIXTURES, modelOf } from './parity-helpers.js';

const KINDS = ['bin', 'garden-table', 'pot', 'mailbox', 'lamp-post', 'thuja', 'fern', 'plant', 'plant-bloom'];

describe.each(FIXTURES)('slots on %s', (fixture) => {
  const model = modelOf(fixture);
  const slots: Slot[] = [];
  const parts = collectParts(model, undefined, slots);
  const count = (kind: string): number => slots.filter((s) => s.kind === kind).length;

  test('one slot per v1 look.model caller', () => {
    const props = model.site?.props ?? [];
    for (const k of ['bin', 'garden_table', 'pot', 'mailbox', 'lamp_post']) expect(count(k.replace('_', '-')), k).toBe(props.filter((p) => p.kind === k).length);
    const planters = model.site?.planters ?? [];
    expect(count('thuja')).toBe(planters.filter((p) => p.plant === 'thuja').length);
    expect(count('fern') > 0).toBe(planters.some((p) => p.plant === 'low'));
    const plants = (model.furniture ?? []).filter((f) => f.kind === 'plant');
    expect(count('plant') + count('plant-bloom')).toBe(plants.length);
    expect(count('plant-bloom')).toBe(plants.filter((f) => f.bloom).length);
    expect(slots.every((s) => KINDS.includes(s.kind))).toBe(true);
  });

  test('a replaced kind has no shapes and its slot is kept; others are untouched', () => {
    const none = compileScene(model, BY_ROLE), all = compileScene(model, { ...BY_ROLE, replace: KINDS });
    expect(none.slots).toEqual([]);
    expect(all.slots.length).toBe(slots.length);
    expect(parts.filter((p) => p.replaces !== undefined).length > 0 || slots.length === 0).toBe(true);
    expect(all.stats.triangles).toBeLessThanOrEqual(none.stats.triangles);
    if (slots.length) expect(all.stats.triangles).toBeLessThan(none.stats.triangles);
  });

  test('slots sit on their group and a real band', () => {
    for (const s of slots) {
      expect(s.band).toBeGreaterThanOrEqual(-1);
      expect(s.band).toBeLessThan(compileScene(model, BY_ROLE).bands);
      expect(s.at.every(Number.isFinite)).toBe(true);
    }
  });
});

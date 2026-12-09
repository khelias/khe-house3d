// A future item's parts carry its index in model.future.items, so a tap can name it; `tufts: false` leaves the lawn's tufts out.
import { describe, expect, test } from 'vitest';
import { collectParts, compileScene } from '../index.js';
import { FIXTURES, modelOf } from './parity-helpers.js';
import { BY_ROLE } from './options.js';

describe.each(FIXTURES)('feature refs on %s', (f) => {
  const model = modelOf(f), items = model.future?.items ?? [];
  test('every future part names its item, and every item with a body is named', () => {
    const parts = collectParts(model, 'future');
    expect(parts.every((p) => p.ref?.kind === 'feature' && p.ref.id >= 0 && p.ref.id < items.length)).toBe(true);
    const named = new Set(parts.map((p) => p.ref?.id));
    for (const [i, it] of items.entries()) if (Array.isArray(it.pos)) expect(named.has(i), `${it.id} has parts`).toBe(true);
  });
  test('the batches keep the refs as ranges', () => {
    const scene = compileScene(model, BY_ROLE);
    const ids = new Set(scene.batches.filter((b) => b.group === 'future').flatMap((b) => b.ranges.filter((r) => r.kind === 'feature').map((r) => r.id)));
    expect(ids.size).toBe(new Set(collectParts(model, 'future').map((p) => p.ref?.id)).size);
  });
});

describe('tufts: false', () => {
  const model = modelOf('fixture-demo.md');
  test('leaves out every tuft and nothing else of the foliage tier', () => {
    const on = compileScene(model, { ...BY_ROLE, foliage: 'high' }), off = compileScene(model, { ...BY_ROLE, foliage: 'high', tufts: false });
    const tufts = (s: typeof on): number => s.batches.filter((b) => b.roles.includes('tuft')).length;
    expect(tufts(on)).toBeGreaterThan(0);
    expect(tufts(off)).toBe(0);
    expect(off.batches.some((b) => b.roles.includes('leafCard'))).toBe(on.batches.some((b) => b.roles.includes('leafCard')));
  });
});

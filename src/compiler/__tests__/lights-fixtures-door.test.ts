import { describe, expect, test } from 'vitest';
import { compileScene, collectParts } from '../index.js';
import { BY_ROLE } from './options.js';
import { FIXTURES, expectLayerParity, modelOf } from './parity-helpers.js';
import { isLight } from '../types.js';

describe.each(FIXTURES)('lights and fixtures parity on %s', (fixture) => {
  test('lights matches v1', () => expectLayerParity(fixture, 'lights'));
  test('fixtures matches v1', () => expectLayerParity(fixture, 'fixtures'));
});

describe.each(['fixture-demo.md', 'fixture-model.md'] as const)('per-kind lights, fixtures and door glow on %s', (fixture) => {
  const model = modelOf(fixture);
  const compiled = compileScene(model, BY_ROLE);
  const glowBatches = compiled.batches.filter((b) => b.roles.some(isLight));
  const driveSlots = new Set<number>();
  for (const b of glowBatches) {
    const d = b.geometry.attributes.drive!;
    expect(d, b.key).toBeDefined();
    for (let i = 0; i < d.count; i++) driveSlots.add(d.getX(i));
  }

  test('wall light, ceiling light and lamp head each emit body and night-driven glows', () => {
    const parts = collectParts(model, 'lights');
    const siteLights = model.site.lights ?? [];
    const wallCount = siteLights.filter((l) => l.kind === 'wall').length;
    const ceilCount = siteLights.filter((l) => l.kind !== 'wall').length;
    const lampCount = (model.site.props ?? []).filter((p) => p.kind === 'lamp_post').length;

    expect(parts.filter((p) => p.role === 'frame' && p.tag === 'fixture')).toHaveLength(wallCount + ceilCount + lampCount);
    if (wallCount > 0) {
      expect(parts.filter((p) => p.role === 'beam' && p.tag === 'wash').length).toBeGreaterThanOrEqual(wallCount * 2);
    }
    if (ceilCount > 0) {
      expect(parts.filter((p) => p.role === 'glow' && p.tag === 'lens').length).toBeGreaterThanOrEqual(ceilCount);
    }
    if (lampCount > 0) {
      const heads = parts.filter((p) => p.role === 'glow' && p.tag === 'lamp-head');
      expect(heads).toHaveLength(lampCount);
      // lamp heads stay drawn over Foto's glTF lamp-post slot
      expect(heads.every((p) => p.replaces === undefined)).toBe(true);
    }
    expect(parts.filter((p) => p.tag === 'halo' || p.tag === 'pool').every((p) => p.role === 'halo')).toBe(true);
    expect(parts.filter((p) => isLight(p.role)).every((p) => p.drive === 'night' && p.decor)).toBe(true);
    expect(compiled.drivers[0]).toBe('night');
    expect(driveSlots.has(0)).toBe(true);
  });

  test('each pendant has a shade glow dome on its own lamp drive, decor, at full strength over the shade', () => {
    const parts = collectParts(model, 'fixtures');
    for (const f of (model.fixtures ?? []).filter((x) => x.kind === 'pendant')) {
      const glows = parts.filter((p) => p.role === 'shadeGlow' && p.drive === `fixture:${f.id}`);
      expect(glows, f.id).toHaveLength(1);
      expect(glows[0]!.decor).toBe(true);
      expect(glows[0]!.geometry.attributes.color, 'no dimming: v1 lit the whole shade').toBeUndefined();
    }
  });

  test('wall_updown, wall_spot and pendant each emit bodies and fixture-driven glows', () => {
    const parts = collectParts(model, 'fixtures');
    for (const kind of ['wall_updown', 'wall_spot', 'pendant'] as const) {
      const items = (model.fixtures ?? []).filter((f) => f.kind === kind);
      expect(items.length, `${fixture} ${kind}`).toBeGreaterThan(0);
      for (const f of items) {
        const ref = `fixture:${f.id}`;
        const glows = parts.filter((p) => isLight(p.role) && p.drive === ref);
        expect(glows.length, `${fixture} ${ref} glows`).toBeGreaterThan(0);
        const slot = compiled.drivers.indexOf(ref);
        expect(slot, `${fixture} ${ref} driver slot`).toBeGreaterThan(0);
        expect(driveSlots.has(slot), `${fixture} ${ref} vertex drive`).toBe(true);
      }
    }
    expect(parts.filter((p) => !isLight(p.role) && p.tag === 'fixture').length).toBeGreaterThan(0);
    expect(parts.some((p) => p.tag === 'cord')).toBe(true);
  });

  test('exterior doors emit red glow panes with door:<wall>.<opening> driver slots and DoorRefs', () => {
    const parts = collectParts(model, 'doorglow');
    expect(compiled.doors.length).toBeGreaterThan(0);
    expect(parts).toHaveLength(compiled.doors.length * 2);
    for (const d of compiled.doors) {
      expect(d.ref).toMatch(/^door:\d+\.\d+$/);
      const slot = compiled.drivers.indexOf(d.ref);
      expect(slot, d.ref).toBeGreaterThan(0);
      expect(driveSlots.has(slot), d.ref).toBe(true);
      const mine = parts.filter((p) => p.drive === d.ref);
      expect(mine).toHaveLength(2);
      expect(mine.every((p) => p.role === 'glow' && p.decor && p.tag === 'doorglow')).toBe(true);
    }
    // without the panes (Simple) the doors and their drivers stay, for the runtime's warning
    const simple = compileScene(model, { ...BY_ROLE, decor: false });
    expect(simple.doors.map((d) => d.ref)).toEqual(compiled.doors.map((d) => d.ref));
    for (const d of simple.doors) expect(simple.drivers.indexOf(d.ref), d.ref).toBeGreaterThan(0);
    expect(collectParts(model, 'doorglow').every((p) => p.decor)).toBe(true);
  });
});

import { describe, expect, test } from 'vitest';
import { compileScene, collectParts } from '../index.js';
import { BY_ROLE } from './options.js';
import { FIXTURES, expectLayerParity, geoStats, modelOf } from './parity-helpers.js';
import type { HouseModel } from '../../core/index.js';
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
    expect(parts.filter((p) => isLight(p.role)).every((p) => (p.drive === 'night' || (p.tag !== 'pool' && p.drive === 'band:0')) && p.decor)).toBe(true);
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

describe('a ceiling light', () => {
  const on = (pos: [number, number, number], fixture: 'fixture-demo.md' | 'fixture-twostorey.md' = 'fixture-demo.md') => {
    const model = modelOf(fixture);
    model.site.lights = [{ kind: 'ceiling', pos }];
    model.site.props = [];
    return collectParts(model, 'lights').map((p) => `${p.tag} ${p.band} ${p.drive ?? '-'}`);
  };
  test('goes with the roof it hangs under, its light on the ground stays', () => {
    expect(on([-2, 2.42, 2.9])).toEqual(['fixture 0 -', 'lens -1 band:0', 'halo -1 band:0', 'pool -1 night']);
  });
  test('stays under the pergola, but not on the eave over it', () => {
    expect(on([13, 2.6, 12])).toEqual(['fixture -1 -', 'lens -1 night', 'halo -1 night', 'pool -1 night']);
    expect(on([13, 2.8, 10.45])[0]).toBe('fixture 0 -');
  });
  test('on two storeys goes with the storey over it, else with the roof', () => {
    expect(on([6, 2.5, 4], 'fixture-twostorey.md')[1]).toBe('lens -1 band:0');
    expect(on([13.5, 2.5, 4], 'fixture-twostorey.md')[1]).toBe('lens -1 band:1');
  });
});

describe('a wall light on a wall its storey cuts', () => {
  const at = (model: HouseModel, light: { pos: [number, number, number]; face: [number, number] }) => {
    model.site.lights = [{ kind: 'wall', ...light }];
    return collectParts(model, 'lights').filter((p) => p.tag === 'wash').map((p) => (
      { on: `${p.band} ${p.drive}`, box: geoStats([p.geometry]).bbox, uv: Array.from(p.geometry.attributes.uv!.array) }
    ));
  };
  // the made-up house's east gable, cut at its 2.7 m ceiling
  test('its up wash is split at the cut, the upper part lit while the roof is on', () => {
    const [down, low, high] = at(modelOf('fixture-demo.md'), { pos: [16.22, 2.1, 6.7], face: [1, 0] });
    expect([down!.on, low!.on, high!.on]).toEqual(['-1 night', '-1 night', '-1 band:0']);
    expect(low!.box.max.y).toBeCloseTo(2.7, 5);
    expect(high!.box.min.y).toBeCloseTo(2.7, 5);
    // one cone over the two parts, faded out at its far end
    const v = (uv: number[]): number[] => uv.filter((_, i) => i % 2 === 1);
    expect(Math.max(...v(low!.uv))).toBeCloseTo(Math.min(...v(high!.uv)), 5);
    expect(Math.max(...v(high!.uv))).toBeCloseTo(1, 5);
  });
  test('a light above the cut sends no light up from the cut wall', () => {
    const washes = at(modelOf('fixture-demo.md'), { pos: [16.22, 2.75, 5.2], face: [1, 0] });
    expect(washes.map((w) => w.on)).toEqual(['-1 night', '-1 band:0']);
  });
  // two storeys, cut at 2.6 and 5.6 m, their north walls in one plane, the upper one under an eave below its cut
  test('on two storeys each light stays with its own storey', () => {
    const ground = at(modelOf('fixture-twostorey.md'), { pos: [6, 2, -0.22], face: [0, -1] });
    expect(ground.map((w) => w.on)).toEqual(['-1 night', '-1 night', '-1 band:0']);
    const upper = at(modelOf('fixture-twostorey.md'), { pos: [6, 4.6, -0.22], face: [0, -1] });
    expect(upper.map((w) => w.on)).toEqual(['0 night', '0 night']);
    // over the porch, a room of the ground storey
    const porch = at(modelOf('fixture-twostorey.md'), { pos: [12.22, 4.6, 4], face: [1, 0] });
    expect(porch.map((w) => w.on).slice(0, 2)).toEqual(['0 night', '0 night']);
  });
  test('a light turned a little off its wall still ends with it', () => {
    const washes = at(modelOf('fixture-demo.md'), { pos: [15.7, 2.1, 10.22], face: [0.1, 1] });
    expect(Math.max(...washes.map((w) => w.box.max.x))).toBeLessThan(16.25);
    expect(Math.max(...washes.map((w) => w.box.max.y))).toBeLessThan(3.4);
  });
  test('its washes end at the house corner, with the cone still centred on the light', () => {
    for (const w of at(modelOf('fixture-demo.md'), { pos: [15.7, 2.1, 10.22], face: [0, 1] })) {
      expect(w.box.max.x).toBeCloseTo(16.2, 3);
      expect(w.box.min.x).toBeCloseTo(14.3, 3);
      const u = w.uv.filter((_, i) => i % 2 === 0);
      expect(Math.max(...u)).toBeCloseTo(0.5 + 0.5 / 2.8, 3);
    }
  });
  test('a wall that ends at the outer corner is not lengthened by the wall it meets', () => {
    const model = modelOf('fixture-demo.md');
    // the same corner written the other way: the south wall runs to the east wall's outer face
    for (const w of model.walls!) if (w.a[0] === 16 && w.a[1] === 10) w.a = [16.2, 10];
    for (const w of at(model, { pos: [15.7, 2.1, 10.22], face: [0, 1] })) expect(w.box.max.x).toBeCloseTo(16.2, 3);
  });
});

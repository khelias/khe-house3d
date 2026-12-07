import { describe, expect, test } from 'vitest';
import { DETAIL_NORMAL, PhotoTheme, SURFACE_NORMAL } from '../../materials/index.js';
import { Governor, levelTable, startLevel, type Level } from '../governor.js';

interface Change {
  t: number;
  level: Level;
}

/** Feeds frames of a given length for `seconds` of simulated time; `t0` is the clock at the start. */
function run(g: Governor, frame: (t: number) => number, seconds: number, t0 = 0): Change[] {
  const changes: Change[] = [];
  let t = t0;
  while (t < t0 + seconds * 1000) {
    const dt = frame(t);
    t += dt;
    const next = g.update(dt);
    if (next) changes.push({ t, level: next });
  }
  return changes;
}

const FRAME_60 = 1000 / 60;
const FRAME_30 = 1000 / 30;

// deterministic LCG in [0, 1)
const rng = (seed: number) => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

describe('levelTable', () => {
  test('pixel ratio steps from the device ratio to 1, then the effects', () => {
    const t = levelTable(3);
    expect(t.map((l) => l.pixelRatio)).toEqual([3, 2.5, 2, 1.5, 1, 1, 1, 1, 1]);
    expect(t.map((l) => l.index)).toEqual(t.map((_, i) => i));
    expect(t.slice(4).map((l) => [l.shadowMap, l.detail, l.lights])).toEqual([
      [2048, true, true],
      [1024, true, true],
      [512, true, true],
      [512, false, true],
      [512, false, false],
    ]);
  });

  test('a device ratio of 1 or less has one pixel step', () => {
    expect(levelTable(1).filter((l) => l.pixelRatio === 1)).toHaveLength(levelTable(1).length);
    expect(levelTable(0.5)[0]?.pixelRatio).toBe(1);
    expect(levelTable(2).map((l) => l.pixelRatio).slice(0, 4)).toEqual([2, 1.5, 1, 1]);
  });
});

describe('startLevel', () => {
  test('keeps v1: ratio capped at 2 normally, 1.5 on a weak or touch device', () => {
    expect(startLevel(3, {}).pixelRatio).toBe(2);
    expect(startLevel(3, { cores: 8, memory: 8 }).pixelRatio).toBe(2);
    expect(startLevel(1.5, {}).pixelRatio).toBe(1.5);
    expect(startLevel(3, { coarse: true }).pixelRatio).toBe(1.5);
    expect(startLevel(3, { mobile: true }).pixelRatio).toBe(1.5);
    expect(startLevel(3, { cores: 4 }).pixelRatio).toBe(1.5);
    expect(startLevel(3, { memory: 2 }).pixelRatio).toBe(1.5);
    expect(startLevel(2, { cores: 6 }).pixelRatio).toBe(2);
    expect(startLevel(1, { mobile: true }).pixelRatio).toBe(1);
  });

  test('is a level of the same table, with full effects', () => {
    const l = startLevel(3, { mobile: true });
    expect(levelTable(3)[l.index]).toEqual(l);
    expect([l.shadowMap, l.detail, l.lights]).toEqual([2048, true, true]);
  });
});

describe('Governor', () => {
  test('starts at the best level, or at startIndex', () => {
    expect(new Governor({ deviceRatio: 2 }).level.index).toBe(0);
    expect(new Governor({ deviceRatio: 3, startIndex: 3 }).level.pixelRatio).toBe(1.5);
  });

  test('steady 60 fps never drops', () => {
    const g = new Governor({ deviceRatio: 2 });
    expect(run(g, () => FRAME_60, 60)).toEqual([]);
    expect(g.level.index).toBe(0);
  });

  test('steady 30 fps drops within 2 s and never rises', () => {
    const g = new Governor({ deviceRatio: 2 });
    const changes = run(g, () => FRAME_30, 60);
    expect(changes.length).toBeGreaterThan(0);
    expect(changes[0]!.t).toBeLessThanOrEqual(2000);
    changes.reduce((prev, c) => {
      expect(c.level.index).toBe(prev + 1);
      return c.level.index;
    }, 0);
    expect(g.level.index).toBe(changes.length);
  });

  test('stops at the worst level', () => {
    const g = new Governor({ deviceRatio: 1 });
    run(g, () => 80, 120);
    const last = g.level;
    expect(last.index).toBe(g.levels.length - 1);
    expect(last.lights).toBe(false);
    expect(run(g, () => 80, 10)).toEqual([]);
  });

  test('ignores zero, NaN and tab-switch frames', () => {
    const g = new Governor({ deviceRatio: 2 });
    for (let i = 0; i < 200; i++) {
      expect(g.update(0)).toBeNull();
      expect(g.update(Number.NaN)).toBeNull();
      expect(g.update(2000)).toBeNull();
    }
    expect(run(g, () => FRAME_60, 10)).toEqual([]);
  });

  test('a 5 s spike drops, and recovery rises exactly once after the comfortable period', () => {
    const g = new Governor({ deviceRatio: 3 });
    expect(run(g, () => FRAME_60, 3)).toEqual([]);
    const drops = run(g, () => 40, 5, 3000);
    expect(drops.length).toBeGreaterThan(0);
    const low = g.level.index;
    expect(low).toBe(drops.length);

    const rises = run(g, () => FRAME_60, 12, 8000);
    expect(rises).toHaveLength(1);
    expect(rises[0]!.level.index).toBe(low - 1);
    // not before the comfortable period (6 s) plus the cooldown
    expect(rises[0]!.t - 8000).toBeGreaterThan(6000);
  });

  test('a noisy 45 to 55 fps run does not oscillate', () => {
    const g = new Governor({ deviceRatio: 2 });
    const rand = rng(7);
    const changes = run(g, () => 1000 / (45 + rand() * 10), 60);
    expect(changes.length).toBeLessThanOrEqual(3);
    for (let i = 1; i < changes.length; i++) {
      expect(changes[i]!.t - changes[i - 1]!.t).toBeGreaterThanOrEqual(20000);
    }
  });

  test('borderline noise around the budget changes at most once per 20 s', () => {
    const g = new Governor({ deviceRatio: 2 });
    const rand = rng(11);
    // 40 to 50 fps: the median hovers around the budget (45 fps)
    const changes = run(g, () => 1000 / (40 + rand() * 10), 120);
    expect(changes.length).toBeLessThanOrEqual(120 / 20);
  });

  test('a level it rose into and dropped back from is held for 30 s', () => {
    const g = new Governor({ deviceRatio: 2, startIndex: 1 });
    let t = 0;
    const rises = run(g, () => FRAME_60, 9);
    t += 9000;
    expect(rises).toHaveLength(1);
    expect(g.level.index).toBe(0);

    // the better level is too heavy: it drops straight back
    const back = run(g, () => FRAME_30, 4, t);
    t += 4000;
    expect(back[0]!.level.index).toBe(1);
    const dropAt = back[0]!.t;

    // recovery is comfortable again, but level 0 stays held until 30 s after the drop
    const later = run(g, () => FRAME_60, 60, t);
    const next = later.find((c) => c.level.index === 0);
    expect(next).toBeDefined();
    expect(next!.t - dropAt).toBeGreaterThan(29999);
  });

  test('reset returns to the start level and forgets holds', () => {
    const g = new Governor({ deviceRatio: 2, startIndex: 1 });
    run(g, () => FRAME_30, 10);
    expect(g.level.index).toBeGreaterThan(1);
    g.reset();
    expect(g.level.index).toBe(1);
    expect(run(g, () => FRAME_60, 9)).toHaveLength(1);
  });

  test('dropping into detail: false zeroes Foto normal uniforms and rising one level restores them', () => {
    const table = levelTable(1);
    const detailOffIndex = table.findIndex((l) => !l.detail);
    expect(detailOffIndex).toBeGreaterThan(0);
    const g = new Governor({ deviceRatio: 1, startIndex: detailOffIndex - 1 });
    const theme = new PhotoTheme();
    const apply = (l: Level) => theme.setDetail(l.detail);
    apply(g.level);
    expect(theme.surfaceNormal.value).toBe(SURFACE_NORMAL);
    expect(theme.detailNormal.value).toBe(DETAIL_NORMAL);

    const drops = run(g, () => FRAME_30, 2);
    expect(drops[0]?.level.detail).toBe(false);
    apply(drops[0]!.level);
    expect(theme.surfaceNormal.value).toBe(0);
    expect(theme.detailNormal.value).toBe(0);

    const rises = run(g, () => FRAME_60, 10, 2000);
    expect(rises[0]?.level.detail).toBe(true);
    apply(rises[0]!.level);
    expect(theme.surfaceNormal.value).toBe(SURFACE_NORMAL);
    expect(theme.detailNormal.value).toBe(DETAIL_NORMAL);
    theme.dispose();
  });
});

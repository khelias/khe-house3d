import { describe, expect, test } from 'vitest';
import { Governor, fitRatio, levelTable, sharpGovernor, sharpRatio, startLevel, type Level } from '../governor.js';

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
    expect(t.map((l) => l.pixelRatio)).toEqual([3, 2.5, 2, 1.5, 1, 1, 1, 1]);
    expect(t.map((l) => l.index)).toEqual(t.map((_, i) => i));
    expect(t.slice(4).map((l) => [l.shadowMap, l.lights])).toEqual([
      [2048, true],
      [1024, true],
      [512, true],
      [512, false],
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
    expect([l.shadowMap, l.lights]).toEqual([2048, true]);
  });
});

describe('sharpRatio', () => {
  test('a weak or touch device keeps to its screen, any other draws past it', () => {
    expect(sharpRatio(2, { coarse: true })).toBe(2);
    expect(sharpRatio(1.5, { mobile: true })).toBe(1.5);
    expect(sharpRatio(3, { mobile: true })).toBe(3);
    expect(sharpRatio(4, { mobile: true })).toBe(3);
    expect(sharpRatio(1, { cores: 4 })).toBe(1);
    expect(sharpRatio(1)).toBe(2);
    expect(sharpRatio(1.8)).toBeCloseTo(2.7);
    expect(sharpRatio(2)).toBe(3);
    expect(sharpRatio(3)).toBe(3);
    expect(sharpRatio(0)).toBe(2);
  });

  test('its governor starts there, a weak or touch device at 2 at most, and comes down where frames are slow', () => {
    expect(sharpGovernor(2).level.pixelRatio).toBe(3);
    expect(sharpGovernor(1.8).level.pixelRatio).toBeCloseTo(2.7);
    expect(sharpGovernor(1, { mobile: true }).level.pixelRatio).toBe(1);
    const phone = sharpGovernor(3, { mobile: true });
    expect([phone.level.pixelRatio, phone.levels[0]!.pixelRatio]).toEqual([2, 3]);
    const g = sharpGovernor(2, { coarse: true });
    expect(g.level.pixelRatio).toBe(2);
    for (let t = 0; t < 2000 && g.level.index === 0; t += 40) g.update(40);
    expect(g.level.pixelRatio).toBe(1.5);
  });
});

describe('a governor of a look drawn finely', () => {
  const run = (g: Governor, ms: number, dt: number): number[] => {
    const seen: number[] = [];
    for (let t = 0; t < ms; t += dt) { const l = g.update(dt); if (l) seen.push(l.pixelRatio); }
    return seen;
  };

  test('a phone or tablet of a ratio between the half steps starts at 2 all the same', () => {
    for (const dpr of [2.25, 2.625, 2.75]) {
      const g = sharpGovernor(dpr, { mobile: true });
      expect([g.level.pixelRatio, g.levels[0]!.pixelRatio]).toEqual([2, dpr]);
      expect(g.levels.map((l) => l.pixelRatio)).toEqual([...g.levels.map((l) => l.pixelRatio)].sort((a, b) => b - a));
    }
  });

  test('levels a large view draws alike are passed over, down and up', () => {
    const fit = (r: number): number => fitRatio(r, 2, 3008, 1692), g = sharpGovernor(2, {}, fit);
    expect(fit(g.level.pixelRatio)).toBe(2);
    // 3, 2.5 and 2 are all drawn at 2 here: the first drop is to 1.5
    expect(run(g, 2000, 40)).toEqual([1.5]);
    // back up by one that differs, and no further: nothing above it draws finer
    expect(run(g, 60_000, 10)).toEqual([2]);
  });
});

describe('fitRatio', () => {
  test('a view of a common size keeps its level', () => {
    expect(fitRatio(2, 1, 1920, 1080)).toBe(2);
    expect(fitRatio(3, 3, 430, 932)).toBe(3);
    expect(fitRatio(2, 2, 1480, 924)).toBe(2);
  });

  test('a large one is not drawn past the screen for more pixels than it can hold, and never under the screen for that', () => {
    expect(fitRatio(2, 1, 2560, 1440)).toBeCloseTo(Math.sqrt(12e6 / (2560 * 1440)));
    expect(fitRatio(3, 2, 3008, 1692)).toBe(2);
    expect(fitRatio(1, 2, 3008, 1692)).toBe(1);
  });

  test('no side is longer than the graphics take', () => {
    expect(fitRatio(2, 2, 5120, 400) * 5120).toBe(8192);
    expect(fitRatio(3, 1, 200, 6000) * 6000).toBeLessThanOrEqual(8192);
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
});

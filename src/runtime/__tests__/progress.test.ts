import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { EXPECTED_MS, TRICKLE_CAP, createProgress, mountStages, type Stage } from '../progress.js';

// the stage sets the viewer plans: the Foto garden with its season compile, and the studio stage in Päris
const garden = mountStages({ theme: 'photo', files: true, studio: false, warm: true, seasonal: true });
const studio = mountStages({ theme: 'real', files: false, studio: true, warm: true, seasonal: false });
const weight = (list: readonly Stage[]): number => list.reduce((a, s) => a + s.ms, 0);

function make(stages: readonly Stage[]) {
  const seen: number[] = [];
  const p = createProgress((d) => seen.push(d));
  p.plan(stages);
  return { p, seen };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});
afterEach(() => {
  vi.useRealTimers();
});

/** Runs every stage in order, each taking its expected time, and returns what was reported. */
function runAll(stages: readonly Stage[]) {
  const { p, seen } = make(stages);
  for (const s of stages) {
    p.begin(s.id);
    vi.advanceTimersByTime(s.ms);
    p.end(s.id);
  }
  p.finish();
  return seen;
}

describe('createProgress', () => {
  test('is monotonic, bounded to 1 and ends on exactly one 1', () => {
    for (const stages of [garden, studio]) {
      const seen = runAll(stages);
      expect(seen.length).toBeGreaterThan(3);
      for (let i = 1; i < seen.length; i++) expect(seen[i]!).toBeGreaterThan(seen[i - 1]!);
      expect(seen.filter((v) => v === 1)).toHaveLength(1);
      expect(seen.at(-1)).toBe(1);
      expect(seen.every((v) => v >= 0 && v <= 1)).toBe(true);
    }
  });

  test('each stage set shares the whole by its weights', () => {
    for (const stages of [garden, studio]) {
      const { p, seen } = make(stages);
      const sum = stages.reduce((a, s) => a + s.ms, 0);
      let done = 0;
      for (const s of stages) {
        p.begin(s.id);
        vi.advanceTimersByTime(s.ms);
        p.end(s.id);
        done += s.ms;
        // the value after each stage ends is the share of the weight so far (a last stage stays under 1 until finish)
        expect(seen.at(-1)).toBeCloseTo(Math.min(0.99, done / sum), 6);
      }
    }
  });

  test('a stage that does not run is left out and the others take its share', () => {
    const { p, seen } = make(garden);
    p.begin('graphics');
    p.end('graphics');
    // no files (no KTX2 support): the files stage is dropped, so the build is 150 of what remains
    const sum = weight(garden), graphics = 60 / sum;
    expect(seen.at(-1)).toBeCloseTo(graphics, 6);
    p.drop('files');
    p.begin('build');
    p.end('build');
    expect(seen.at(-1)).toBeCloseTo(graphics + (1 - graphics) * (150 / (sum - 60 - 150)), 6);
    // the warm-up is off: nothing after the build, so it ends at the cap, not at a jump
    p.plan([]);
    p.finish();
    expect(seen.at(-1)).toBe(1);
    for (let i = 1; i < seen.length; i++) expect(seen[i]!).toBeGreaterThan(seen[i - 1]!);
  });

  test('beginning a stage leaves out the ones ahead of it', () => {
    const { p, seen } = make(studio);
    p.begin('compile');
    p.end('compile');
    expect(seen.at(-1)).toBeCloseTo(400 / (400 + 10 + 10), 6);
  });

  test('the files are counted as each settles', () => {
    const { p, seen } = make(garden);
    p.begin('graphics');
    p.end('graphics');
    p.begin('files');
    const before = seen.at(-1)!;
    p.set('files', 0);
    p.set('files', 10 / 55);
    p.set('files', 1);
    const sum = weight(garden);
    expect(seen.at(-1)).toBeCloseTo((60 + 150) / sum, 6);
    expect(seen.at(-1)!).toBeGreaterThan(before);
    // a count that goes back is not reported
    const n = seen.length;
    p.set('files', 0.2);
    expect(seen).toHaveLength(n);
  });

  test('a timer stage moves on its own to 90% of its share and no further', () => {
    const { p, seen } = make(garden);
    p.begin('graphics');
    p.end('graphics');
    p.begin('files');
    p.end('files');
    p.begin('build');
    p.end('build');
    const start = seen.at(-1)!;
    p.begin('compile-season');
    const sum = weight(garden);
    const share = 400 / sum;
    vi.advanceTimersByTime(200);
    expect(seen.at(-1)).toBeCloseTo(start + share * TRICKLE_CAP * 0.5, 3);
    const n = seen.length;
    vi.advanceTimersByTime(60_000);
    const end = start + share;
    // it stops under the stage's end however long the await takes
    expect(seen.at(-1)!).toBeCloseTo(start + share * TRICKLE_CAP, 3);
    expect(seen.at(-1)!).toBeLessThan(end);
    const stuck = seen.length;
    vi.advanceTimersByTime(60_000);
    expect(seen).toHaveLength(stuck);
    expect(stuck).toBeGreaterThan(n);
    // and the stage's end then takes it the rest of the way
    p.end('compile-season');
    expect(seen.at(-1)).toBeCloseTo(end, 6);
  });

  test('the timer is cleared on stop and on finish', () => {
    for (const stop of ['stop', 'finish'] as const) {
      const { p, seen } = make(studio);
      p.begin('graphics');
      p.end('graphics');
      p.begin('build');
      p.end('build');
      p.begin('compile');
      vi.advanceTimersByTime(100);
      expect(vi.getTimerCount()).toBe(1);
      const n = seen.length;
      p[stop]();
      expect(vi.getTimerCount()).toBe(0);
      vi.advanceTimersByTime(10_000);
      // a finish reports its 1; a stop reports nothing
      expect(seen).toHaveLength(stop === 'finish' ? n + 1 : n);
      p.begin('draw');
      p.end('draw');
      p.set('draw', 1);
      expect(seen).toHaveLength(stop === 'finish' ? n + 1 : n);
    }
  });

  test('a timer runs only for a stage on a timer, and only until its cap', () => {
    const { p } = make(studio);
    p.begin('graphics');
    expect(vi.getTimerCount()).toBe(1);
    // graphics is expected in 60 ms: its timer reaches the cap at the first tick and goes
    vi.advanceTimersByTime(100);
    expect(vi.getTimerCount()).toBe(0);
    p.end('graphics');
    p.begin('build');
    p.end('build');
    p.begin('compile');
    expect(vi.getTimerCount()).toBe(1);
    // at its cap the stage has nothing more to report, so the timer goes
    vi.advanceTimersByTime(400);
    expect(vi.getTimerCount()).toBe(0);
    p.end('compile');
    p.begin('draw');
    expect(vi.getTimerCount()).toBe(0);
  });

  test('a re-plan keeps what is done and shares the rest', () => {
    const { p, seen } = make(garden);
    p.begin('graphics');
    p.end('graphics');
    const done = seen.at(-1)!;
    // the scene has no seasonal batch: the season compile goes, the first compile takes its weight
    p.plan([{ id: 'files', ms: 150 }, { id: 'build', ms: 150 }, { id: 'compile', ms: EXPECTED_MS.compileFirst, trickle: true }, { id: 'draw', ms: 150 }]);
    p.begin('files');
    p.end('files');
    expect(seen.at(-1)!).toBeGreaterThan(done);
    expect(seen.at(-1)).toBeCloseTo(done + (1 - done) * (150 / 850), 6);
  });

  test('a callback that throws does not break the tracker', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const p = createProgress(() => { throw new Error('bar is null'); });
    p.plan(studio);
    p.begin('graphics');
    vi.advanceTimersByTime(300);
    p.end('graphics');
    p.finish();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  test('without a callback it does nothing and starts no timer', () => {
    const p = createProgress(undefined);
    p.plan(garden);
    p.begin('graphics');
    p.begin('compile-season');
    expect(vi.getTimerCount()).toBe(0);
    p.finish();
    p.stop();
  });
});

import { describe, expect, test } from 'vitest';
import { frameStep } from '../frame.js';
import { Levels } from '../levels.js';

const stub = (): { fades: Map<number, number>; calls: number; setBandFade(b: number, f: number): void } => {
  const s = { fades: new Map<number, number>(), calls: 0, setBandFade(b: number, f: number) { s.fades.set(b, f); s.calls++; } };
  return s;
};

describe('Levels', () => {
  test('the roof on shows every band; a level lifts the bands from it up, easing there', () => {
    const scene = stub(), levels = new Levels(scene, 3);
    expect([...scene.fades.values()]).toEqual([1, 1, 1]);
    levels.setLevel(1);
    expect(levels.level).toBe(1);
    expect(scene.fades.get(0)).toBe(1);
    expect(scene.fades.get(1)).toBe(1);
    const { k } = frameStep(1016, 1000, false);
    let moving = levels.update(k);
    expect(moving).toBe(true);
    expect(scene.fades.get(1)).toBeLessThan(1);
    expect(scene.fades.get(1)).toBeGreaterThan(0);
    expect(scene.fades.get(0)).toBe(1);
    for (let i = 0; i < 400 && moving; i++) moving = levels.update(k);
    expect(moving).toBe(false);
    expect(scene.fades.get(1)).toBe(0);
    expect(scene.fades.get(2)).toBe(0);
  });

  test('instant jumps to the goal and a settled level writes nothing more', () => {
    const scene = stub(), levels = new Levels(scene, 2);
    levels.setLevel(0, true);
    expect([scene.fades.get(0), scene.fades.get(1)]).toEqual([0, 0]);
    const calls = scene.calls;
    expect(levels.update(0.2)).toBe(false);
    expect(scene.calls).toBe(calls);
  });

  test('modes: open is the top storey, roof is null; an out-of-range level is ignored', () => {
    const scene = stub(), levels = new Levels(scene, 3);
    levels.setMode('open', true);
    expect(levels.level).toBe(2);
    expect(levels.mode).toBe('open');
    levels.setLevel(9);
    levels.setLevel(-1);
    levels.setLevel(1.5);
    expect(levels.level).toBe(2);
    levels.setMode('roof', true);
    expect(levels.level).toBeNull();
    expect(levels.mode).toBe('roof');
    expect(scene.fades.get(2)).toBe(1);
  });

  test('reduced motion (k = 1) reaches the goal in one frame', () => {
    const scene = stub(), levels = new Levels(scene, 2);
    levels.setLevel(0);
    expect(levels.update(1)).toBe(false);
    expect(scene.fades.get(0)).toBe(0);
  });
});

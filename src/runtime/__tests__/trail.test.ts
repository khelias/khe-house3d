import { expect, test } from 'vitest';
import { trailPath } from '../trail.js';

test('a path starts at the first point, ends at the last and bends at the ones between', () => {
  const p = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 20 }, { x: 40, y: 20 }];
  expect(trailPath(p)).toBe('M0.0 0.0Q10.0 0.0 10.0 10.0Q10.0 20.0 40.0 20.0');
  expect(trailPath(p.slice(0, 2))).toBe('M0.0 0.0L10.0 0.0');
  expect(trailPath(p.slice(0, 1))).toBe('');
  expect(trailPath([])).toBe('');
});

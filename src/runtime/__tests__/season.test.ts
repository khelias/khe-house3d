import { describe, expect, test } from 'vitest';
import { seasonOf } from '../season.js';

describe('seasonOf', () => {
  test("'auto' follows seasonOn on the pinned dates: winter 1 November to 31 March", () => {
    expect(seasonOf('auto', new Date(2027, 2, 31))).toBe('winter');
    expect(seasonOf('auto', new Date(2027, 3, 1))).toBe('summer');
    expect(seasonOf('auto', new Date(2026, 9, 31))).toBe('summer');
    expect(seasonOf('auto', new Date(2026, 10, 1))).toBe('winter');
    expect(seasonOf('auto', new Date(2027, 0, 15))).toBe('winter');
    expect(seasonOf('auto', new Date(2027, 6, 15))).toBe('summer');
  });
  test('a named season ignores the date', () => {
    expect(seasonOf('summer', new Date(2027, 0, 15))).toBe('summer');
    expect(seasonOf('winter', new Date(2027, 6, 15))).toBe('winter');
  });
});

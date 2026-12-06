import { describe, expect, test } from 'vitest';
import { mergeLayers, parseLayers, validateLayers, withRoomNames } from '../index.js';
import { fixtureText } from './helpers.js';

describe('markdown layers', () => {
  test('a CRLF file parses as its LF twin does', () => {
    const lf = fixtureText('fixture-model.md');
    const crlf = lf.replace(/\n/g, '\r\n');
    expect(Object.keys(parseLayers(crlf)).sort()).toEqual(Object.keys(parseLayers(lf)).sort());
  });

  test('names that Object.prototype owns are plain keys', () => {
    expect(mergeLayers({ geometry: { toString: 1 } }, ['geometry'])).toEqual({ toString: 1 });
    const out = withRoomNames({ rooms: [{ id: 'constructor', name: 'Neutral' }] });
    expect((out.rooms as { name: string }[])[0]?.name).toBe('Neutral');
  });

  test('two entries without an id are the schema\'s to report, not a duplicate', () => {
    const layers = parseLayers(fixtureText('fixture-model.md'));
    const geometry = { ...layers.geometry, chimneys: [{ rect: [0, 0, 1, 1], top: 4 }, { rect: [2, 0, 3, 1], top: 4 }] };
    const problems = validateLayers({ ...layers, geometry });
    expect(problems.some((p) => p.message.includes('is not unique'))).toBe(false);
  });
});

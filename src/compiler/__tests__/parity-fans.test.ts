// The camera fans against v1 (v1-stats.json: the fans layer with the markers of the devices that look somewhere): the 60 degree
// wedge's fill in triangles, area and box. The outline is a line in v1 and a thin ribbon in v2, which a lit theme draws as no edge.
import { describe, expect, test } from 'vitest';
import { collectParts } from '../index.js';
import { FIXTURES, expectLayerParity, geoStats, modelOf, v1Real } from './parity-helpers.js';

describe('the fans match v1', () => {
  for (const f of FIXTURES) {
    test(`${f}: the fills' triangles, area and box (the ribbons apart)`, () => {
      expectLayerParity(f, 'fans', collectParts(modelOf(f), 'fans'));
    });
  }
  test('one fill and one outline ribbon per device that has a look, one outline line each in v1', () => {
    for (const f of FIXTURES) {
      const looks = (modelOf(f) as { devices?: { look?: unknown }[] }).devices?.filter((d) => d.look).length ?? 0, parts = collectParts(modelOf(f), 'fans');
      expect(parts.filter((p) => p.tag === 'fan'), f).toHaveLength(looks);
      expect(parts.filter((p) => p.tag === 'fan-line'), f).toHaveLength(looks);
      expect(v1Real(f).layers.fans!.lines, `${f} v1 lines`).toBe(looks);
    }
  });
  test("the ribbon runs round the rim's 14 points, 4 cm wide, 2 triangles a segment, v2's by decision; a 60 degree wedge is 12 triangles", () => {
    const parts = collectParts(modelOf('fixture-demo.md'), 'fans');
    const fill = geoStats(parts.filter((p) => p.tag === 'fan').map((p) => p.geometry)), ribbon = geoStats(parts.filter((p) => p.tag === 'fan-line').map((p) => p.geometry));
    expect(fill.triangles).toBe(2 * 12);
    expect(ribbon.triangles).toBe(2 * 14 * 2);
    expect(parts.every((p) => p.group === 'fans' && p.drive === 'on')).toBe(true);
  });
});

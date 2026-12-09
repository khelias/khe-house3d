/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
// What a picture is rendered from and picked by: the sun's direction at a place and time, and the home camera. v1's own
// functions (house3d/) called on the same made-up houses must agree with v2's: the stills are rendered from the home
// camera and chosen by the sun's direction.
import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import { homeBox, loadModel } from '../../core/index.js';
import { homeCamera } from '../frame.js';
import { sunAt } from '../viewer.js';

type Fn = (...args: any[]) => any;
const url = (p: string) => new URL(`../../../house3d/${p}`, import.meta.url).href;
// house3d.js starts loading its layers when imported, which Node's resolution cannot do through vite and says so
const noise = vi.spyOn(console, 'error').mockImplementation(() => undefined);
const [v1, sun1] = (await Promise.all(['house3d.js', 'scene/sun.js'].map((p) => import(/* @vite-ignore */ url(p))))) as [Record<string, Fn>, Record<string, Fn>];
noise.mockRestore();

const FIXTURES = ['fixture-model.md', 'fixture-demo.md', 'fixture-twostorey.md', 'fixture-storeys.md'];
const text = (name: string) => readFileSync(new URL(`../../../tests/house3d/${name}`, import.meta.url), 'utf-8');

describe('the sun at a place and time', () => {
  const place = { lat: 58.4, lon: 24.9, bearing: 214.3 };
  const times = ['2026-01-15T10:30:00Z', '2026-03-20T07:00:00Z', '2026-06-21T12:00:00Z', '2026-06-21T22:30:00Z', '2026-12-21T09:20:00Z'].map((t) => new Date(t));

  test('altitude and direction are v1 setSun`s, to 1e-9', () => {
    for (const time of times) {
      const p = sun1.sunPosition!(time, place.lat, place.lon);
      const dir = sun1.sunDirection!(p.altitude, sun1.gridBearing!(p.azimuth, place.lon), place.bearing);
      const now = sunAt(place, time);
      expect(now.alt).toBeCloseTo(p.altitude, 9);
      dir.forEach((c: number, i: number) => expect(now.dir[i]).toBeCloseTo(c, 9));
      expect(now.time).toBe(time);
    }
  });

  test('the direction is a unit vector, and its height is the altitude`s sine', () => {
    for (const time of times) {
      const { alt, dir } = sunAt(place, time);
      expect(Math.hypot(...dir)).toBeCloseTo(1, 9);
      expect(dir[1]).toBeCloseTo(Math.sin((alt * Math.PI) / 180), 9);
    }
  });
});

describe('the home camera against v1', () => {
  for (const name of FIXTURES) {
    test(`${name}: position and target within 1 mm at phone, square and wide aspects`, () => {
      const model = loadModel(text(name));
      const box = homeBox(model), box1 = v1.homeBox!(structuredClone(model));
      for (const aspect of [0.46, 1, 1.6]) {
        for (const margin of [0.12, 0.15, 0.3]) {
          const a = homeCamera(box, aspect, 38, margin, [20, 400]), b = v1.homeCamera!(box1, aspect, 38, margin, [20, 400]);
          expect(a.position.distanceTo(b.position), `${name} ${aspect} ${margin} position`).toBeLessThan(1e-3);
          expect(a.target.distanceTo(b.target), `${name} ${aspect} ${margin} target`).toBeLessThan(1e-3);
        }
      }
    });
  }
});

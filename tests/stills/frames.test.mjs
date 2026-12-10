// The frames of a winter set of stills (scripts/house3d-stills-frames.mjs): every winter sun is
// near a frame, overcast frames have no azimuth, and, with STILLS_INDEX set to a set's index.json,
// that the set holds what its frame list asks for. The frames read the sun from the built core, so
// scripts/check.sh runs this after `npm run build`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  AZ_STEP, ALT_STEP, CARS, stillsFrames, winterSuns, sunAngles, cellOf, azGap, spread, frameName, indexGaps
} from '../../scripts/house3d-stills-frames.mjs';
import { realLight } from '../../dist/core/index.js';

// a house in Tallinn on the grid's axes and one in Tartu turned off them
const PLACES = [{ lat: 59.4, lon: 24.7, bearing: 90 }, { lat: 58.4, lon: 26.7, bearing: 17 }];

for (const place of PLACES) {
  test(`stillsFrames at ${place.lat}: every winter sun every 10 minutes is within half a cell of a frame`, () => {
    const frames = stillsFrames(place), clear = frames.filter(f => f.sky === 'clear'), overcast = frames.filter(f => f.sky === 'overcast');
    const suns = winterSuns(place, 10);
    assert.ok(suns.length > 1000);
    for (const s of suns) {
      assert.ok(clear.some(f => azGap(f.az, s.az) <= AZ_STEP / 2 && Math.abs(f.alt - s.alt) <= ALT_STEP / 2), `clear ${s.az} ${s.alt}`);
      assert.ok(overcast.some(f => Math.abs(f.alt - s.alt) <= ALT_STEP / 2), `overcast ${s.alt}`);
    }
    assert.ok(frames.every(f => f.alt >= 0), 'no frame under the horizon');
  });
}

test('stillsFrames: overcast frames have no azimuth, one per altitude; each frame its night and direction', () => {
  const frames = stillsFrames(PLACES[0]), overcast = frames.filter(f => f.sky === 'overcast');
  assert.ok(overcast.every(f => !('az' in f)));
  assert.equal(new Set(overcast.map(f => f.alt)).size, overcast.length);
  assert.ok(frames.filter(f => f.sky === 'clear').every(f => f.az % AZ_STEP === 0 && f.alt % ALT_STEP === 0));
  for (const f of frames) {
    assert.equal(f.night, Math.round(realLight(f.alt).night * 1e4) / 1e4);
    const a = sunAngles(f.dir);
    assert.ok(Math.abs(a.alt - f.alt) < 0.01);
    if (f.sky === 'clear') assert.ok(azGap(a.az, f.az) < 0.01);
  }
  assert.equal(new Set(frames.map(frameName)).size, frames.length, 'one file name each');
});

test('cellOf and azGap wrap round north of the model', () => {
  assert.deepEqual(cellOf(358, 3.1), { az: 0, alt: 4 });
  assert.deepEqual(cellOf(2.4, 0.9), { az: 0, alt: 0 });
  assert.equal(azGap(359, 1), 2);
  assert.equal(azGap(90, 270), 180);
});

test('spread keeps the first and the last', () => {
  assert.deepEqual(spread([1, 2, 3, 4, 5], 2), [1, 5]);
  assert.deepEqual(spread([1, 2, 3, 4, 5], 3), [1, 3, 5]);
  assert.deepEqual(spread([1, 2], 5), [1, 2]);
  assert.deepEqual(spread([1, 2, 3], 0), [1, 2, 3]);
});

test('indexGaps names a frame or a car the set is missing', () => {
  const frames = spread(stillsFrames(PLACES[0]), 2);
  const index = { format: 1, cars: CARS, frames: CARS.flatMap(car => frames.map(f => ({ ...f, car, file: frameName({ ...f, car }) }))) };
  assert.deepEqual(indexGaps(index, frames), []);
  assert.deepEqual(indexGaps({ ...index, frames: index.frames.slice(1) }, frames), [`missing ${frameName({ ...frames[0], car: 'parked' })}`]);
  assert.deepEqual(indexGaps({ ...index, format: 2 }, frames), ['format 2, not 1']);
});

test('a rendered set (STILLS_INDEX) holds every frame its list asks for', { skip: !process.env.STILLS_INDEX && 'STILLS_INDEX not set' }, () => {
  const path = process.env.STILLS_INDEX, index = JSON.parse(readFileSync(path, 'utf8'));
  const frames = stillsFrames(index.place).filter(f => !index.only || f.sky === index.only);
  assert.deepEqual(indexGaps(index, spread(frames, index.limit || 0)), []);
  for (const f of index.frames) {
    const file = join(dirname(path), f.file);
    assert.ok(existsSync(file), f.file);
    const head = readFileSync(file).subarray(0, 3);
    assert.deepEqual([...head], [0xff, 0xd8, 0xff], `${f.file} is a JPEG`);
  }
});

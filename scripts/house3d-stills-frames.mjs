// The frames of a winter set of stills (scripts/house3d-stills.sh): where the winter sun stands
// over a place from 1 November to 31 March while it is at or above the horizon, as cells of a grid
// in the model's axes. A clear frame is a cell AZ_STEP degrees of azimuth by ALT_STEP of altitude,
// an overcast frame a band of ALT_STEP of altitude alone, since the overcast dome does not follow
// the sun. Azimuth is the sun's direction in the model's plan, atan2(z, x) in degrees from +x
// towards +z, 0 to 360, so a consumer picks a frame from the engine's sun direction alone.
//
// Usage: node scripts/house3d-stills-frames.mjs --place LAT,LON --bearing DEG [--frames N]
//        [--only clear|overcast]   prints { cars, frames } as JSON, each frame with its file
//        name per car state in files. The sun is the engine's built core (npm run build).
import { sunPosition, gridBearing, sunDirection, realLight } from '../dist/core/index.js';
import { pathToFileURL } from 'node:url';
import { realpathSync } from 'node:fs';

export const AZ_STEP = 5, ALT_STEP = 2;
// the car states a set holds, each frame once in each: the car parked and the car away
export const CARS = ['parked', 'away'];
// the season, in a year that stands for every year, and the step its days are walked at in minutes
const SEASON = ['2026-11-01T00:00:00Z', '2027-04-01T00:00:00Z'], WALK = 2;
// the first guess at a frame's exposure, which scripts/house3d_stills.py fits to the snow
const EXPOSURE = { clear: -1.2, overcast: 1 };
const D2R = Math.PI / 180;
const mod = (a, n) => ((a % n) + n) % n;
const r4 = v => Math.round(v * 1e4) / 1e4;

/** sunAngles(dir) -> { az, alt } in degrees of a direction in the model's axes */
export function sunAngles([x, y, z]) {
  const h = Math.hypot(x, z);
  return { az: mod(Math.atan2(z, x) / D2R, 360), alt: Math.atan2(y, h) / D2R };
}

/** cellOf(az, alt) -> { az, alt }: the grid cell holding a sun at az, alt */
export function cellOf(az, alt) {
  return { az: mod(Math.round(az / AZ_STEP) * AZ_STEP, 360), alt: Math.round(alt / ALT_STEP) * ALT_STEP };
}

/** azGap(a, b) -> the angle between two azimuths in degrees, 0 to 180 */
export const azGap = (a, b) => Math.abs(mod(a - b + 180, 360) - 180);

/** winterSuns({ lat, lon, bearing }, step) -> [{ az, alt }] the season's sun every step minutes while it is up */
export function winterSuns({ lat, lon, bearing }, step) {
  const out = [], end = Date.parse(SEASON[1]);
  for (let t = Date.parse(SEASON[0]); t < end; t += step * 60000) {
    const p = sunPosition(new Date(t), lat, lon);
    if (p.altitude < 0) continue;
    out.push(sunAngles(sunDirection(p.altitude, gridBearing(p.azimuth, lon), bearing)));
  }
  return out;
}

const dirOf = (az, alt) => sunDirection(alt, az, 0).map(r4);
const frame = (sky, az, alt) => ({ sky, ...(sky === 'clear' && { az }), alt, dir: dirOf(az, alt), night: r4(realLight(alt).night), exposure: EXPOSURE[sky] });

/**
 * stillsFrames(place) -> [{ sky, az?, alt, dir, night, exposure }]: the clear frames by azimuth,
 * then altitude, then the overcast ones by altitude; an overcast frame's dir stands at the
 * azimuth the season's sun reaches its highest. place is { lat, lon, bearing } in degrees, bearing
 * the grid azimuth of the model's +x (georef.x_axis_bearing_deg).
 */
export function stillsFrames(place) {
  const clear = new Map(), overcast = new Set();
  let top = { alt: -90 };
  for (const s of winterSuns(place, WALK)) {
    const c = cellOf(s.az, s.alt);
    clear.set(`${c.az}/${c.alt}`, c);
    overcast.add(c.alt);
    if (s.alt > top.alt) top = s;
  }
  const cells = [...clear.values()].sort((a, b) => a.az - b.az || a.alt - b.alt);
  const south = cellOf(top.az, 0).az;
  return [
    ...cells.map(c => frame('clear', c.az, c.alt)),
    ...[...overcast].sort((a, b) => a - b).map(alt => frame('overcast', south, alt))
  ];
}

/** spread(list, n) -> n entries of list evenly apart, its first and last among them */
export function spread(list, n) {
  if (!(n > 0) || n >= list.length) return list;
  if (n === 1) return [list[0]];
  return Array.from({ length: n }, (_, i) => list[Math.round((i * (list.length - 1)) / (n - 1))]);
}

/** frameName({ car, sky, az?, alt }) -> the frame's file name in a set */
export const frameName = ({ car, sky, az, alt }) => `${[car, sky, ...(sky === 'clear' ? [az] : []), alt].join('-')}.jpg`;

/** indexGaps(index, frames) -> what a set's index.json lacks of frames in each of CARS, [] for none */
export function indexGaps(index, frames) {
  if (index.format !== 1) return [`format ${index.format}, not 1`];
  const have = new Set((index.frames || []).map(f => f.file));
  return CARS.flatMap(car => frames.map(f => frameName({ ...f, car }))).filter(n => !have.has(n)).map(n => `missing ${n}`);
}

function main(argv) {
  const arg = name => { const i = argv.indexOf(name); return i < 0 ? null : argv[i + 1]; };
  const [lat, lon] = (arg('--place') || '').split(',').map(Number), bearing = Number(arg('--bearing'));
  if (![lat, lon, bearing].every(Number.isFinite)) {
    console.error('usage: house3d-stills-frames.mjs --place LAT,LON --bearing DEG [--frames N] [--only clear|overcast]');
    process.exit(2);
  }
  const only = arg('--only');
  const frames = stillsFrames({ lat, lon, bearing }).filter(f => !only || f.sky === only);
  const files = f => Object.fromEntries(CARS.map(car => [car, frameName({ ...f, car })]));
  console.log(JSON.stringify({ cars: CARS, frames: spread(frames, Number(arg('--frames')) || 0).map(f => ({ ...f, files: files(f) })) }));
}

// Node gives the module's real path, argv the path as typed, which may go through a symlink
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main(process.argv.slice(2));

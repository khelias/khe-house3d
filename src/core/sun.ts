// The sun for the real style: where it stands at a time and place, that direction in the model's
// axes, how its disc shows, the light it gives, the season and a PV system's output. Pure functions
// (v1 house3d/scene/sun.js and house3d/house3d.js).
import type { Sun, Vec3 } from './types.js';
import { D2R, clamp, clamp01 } from './util.js';

// L-EST97 is a Lambert conformal projection with its central meridian at 24 E; true north turns
// from grid north by the cone constant, this many degrees per degree of longitude from there
const CONVERGENCE = 0.854;
const CENTRAL_MERIDIAN = 24;

const sin = (d: number) => Math.sin(d * D2R), cos = (d: number) => Math.cos(d * D2R), tan = (d: number) => Math.tan(d * D2R);
const mod = (a: number, n: number) => ((a % n) + n) % n;

/**
 * The sun's altitude and azimuth in degrees (azimuth clockwise from true north) at a time and place:
 * NOAA's solar position equations, without atmospheric refraction.
 */
export function sunPosition(date: Date, lat: number, lon: number): { altitude: number; azimuth: number } {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const T = (jd - 2451545) / 36525;
  const L0 = mod(280.46646 + T * (36000.76983 + T * 0.0003032), 360);
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = sin(M) * (1.914602 - T * (0.004817 + 0.000014 * T)) + sin(2 * M) * (0.019993 - 0.000101 * T) + sin(3 * M) * 0.000289;
  const omega = 125.04 - 1934.136 * T;
  const lambda = L0 + C - 0.00569 - 0.00478 * sin(omega);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * cos(omega);
  const decl = Math.asin(sin(eps) * sin(lambda)) / D2R;
  const y = tan(eps / 2) ** 2;
  const eqTime = (4 / D2R) * (y * sin(2 * L0) - 2 * e * sin(M) + 4 * e * y * sin(M) * cos(2 * L0) - 0.5 * y * y * sin(4 * L0) - 1.25 * e * e * sin(2 * M));
  const minutes = mod(date.getTime() / 60000, 1440);
  const solar = mod(minutes + eqTime + 4 * lon, 1440);
  const hour = solar / 4 - 180;
  const cz = clamp(sin(lat) * sin(decl) + cos(lat) * cos(decl) * cos(hour), -1, 1);
  const zenith = Math.acos(cz) / D2R;
  const sz = sin(zenith);
  let azimuth: number;
  if (Math.abs(sz) < 1e-9) azimuth = 180;
  else {
    const a = Math.acos(clamp((sin(lat) * cz - sin(decl)) / (cos(lat) * sz), -1, 1)) / D2R;
    azimuth = hour > 0 ? mod(a + 180, 360) : mod(540 - a, 360);
  }
  return { altitude: 90 - zenith, azimuth };
}

/** The same direction as an L-EST97 grid azimuth. */
export function gridBearing(trueAzimuth: number, lon: number): number {
  return trueAzimuth - CONVERGENCE * (lon - CENTRAL_MERIDIAN);
}

/** The unit vector towards the sun in the model's axes, bearing being the grid azimuth of the model's +x axis. */
export function sunDirection(altitude: number, gridAzimuth: number, bearing: number): Vec3 {
  const a = gridAzimuth - bearing, h = cos(altitude);
  return [cos(a) * h, sin(altitude), sin(a) * h];
}

/**
 * The sun's disc in the sky shows from 1 degree under the horizon, fades in up to 2 degrees above it,
 * and is fully warm below 3 degrees, white above 12.
 */
export function sunGlow(altitude: number): { visible: boolean; opacity: number; warm: number } {
  return { visible: altitude > -1, opacity: clamp01((altitude + 1) / 3), warm: clamp01((12 - altitude) / 9) };
}

type Rgb = [number, number, number];

// the real style's look, tuned by eye on renders of 12 November and 21 June. Each sky is
// [zenith, horizon]; the sky and hemisphere colours are blended in linear light
const SKY = { day: ['#3d84d6', '#b9d3ea'], dusk: ['#3f5f96', '#f1b98a'], night: ['#03050c', '#141c33'] } as const;
const DUSK_ALT = 8, TWILIGHT = 6, SUN_FULL = 3, WARM_ALT = 22;
const SUN = 4;
/** The low sun's warm white, for its light and its disc. */
export const LOW_SUN = '#ffcf9e';
// the moon is not the real one: it shines from the home view's side ([-x, -z], high)
const MOON = { dir: [-0.6, 0.8, -0.35] as Vec3, color: '#d3dcff', intensity: 2 };
// by day a soft warm light from the home view's side, without shadows
const FILL = { dir: [-0.55, 0.55, -0.65] as Vec3, color: '#fff4e6', intensity: 1.2 };
const HEMI = { day: ['#c9dcf2', '#8c8670'], night: ['#9aa5c2', '#2e3138'], dayI: 0.7, highI: 0.4, duskI: 0.4, nightI: 0.5 } as const;
// the environment (the sky as an image) is half desaturated; the hemisphere fills in beside it
const ENV = { day: 0.6, night: 0.6, desat: 0.5, ground: 0.5 }, ENV_HEMI = 0.45;

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255)) as Rgb;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => v + ((b[i] as number) - v) * t) as Rgb;
const grey = (c: Rgb, t: number): Rgb => {
  const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return mix(c, [l, l, l], t);
};
const pair = (v: readonly [string, string]): [Rgb, Rgb] => [rgb(v[0]), rgb(v[1])];
const SKY_LIN = { day: pair(SKY.day), dusk: pair(SKY.dusk), night: pair(SKY.night) };
const HEMI_LIN = { day: pair(HEMI.day), night: pair(HEMI.night) };
const LOW_SUN_LIN = rgb(LOW_SUN), MOON_LIN = rgb(MOON.color), FILL_LIN = rgb(FILL.color);

export interface RealLight {
  zenith: Rgb;
  horizon: Rgb;
  key: { intensity: number; color: Rgb; dir: Vec3 | null };
  fill: { intensity: number; color: Rgb; dir: Vec3 };
  hemi: { intensity: number; sky: Rgb; ground: Rgb };
  env: { intensity: number; zenith: Rgb; horizon: Rgb; ground: Rgb };
  night: number;
}

/**
 * The real style's light at a sun altitude in degrees, colours as linear [r, g, b]: the sky (day above
 * 8 degrees, dusk to the horizon, night 6 degrees under it), key the one shadow-casting light (the sun
 * with dir null while it is up, else the moon), fill the day's shadowless light, hemi, env and night,
 * 0 by day to 1 from the horizon down.
 */
export function realLight(alt: number): RealLight {
  const dark = clamp01(-alt / TWILIGHT), up = clamp01(alt / SUN_FULL);
  const [from, to, t] = (alt >= DUSK_ALT ? ['day', 'day', 0] : alt >= 0 ? ['dusk', 'day', alt / DUSK_ALT] : ['dusk', 'night', dark]) as ['day' | 'dusk' | 'night', 'day' | 'dusk' | 'night', number];
  const a = SKY_LIN[from], b = SKY_LIN[to];
  const zenith = mix(a[0], b[0], t), horizon = mix(a[1], b[1], t);
  const key = alt > 0
    ? { intensity: SUN * up, color: mix([1, 1, 1], LOW_SUN_LIN, clamp01(1 - alt / WARM_ALT)), dir: null }
    : { intensity: MOON.intensity * dark, color: MOON_LIN, dir: MOON.dir };
  const hemiI = alt > 0
    ? HEMI.dayI + HEMI.highI * clamp01(alt / 25) + HEMI.duskI * (1 - clamp01(alt / DUSK_ALT))
    : HEMI.nightI + (HEMI.dayI - HEMI.nightI) * (1 - dark);
  const hemi = {
    intensity: hemiI * (1 - (1 - ENV_HEMI) * (1 - dark)),
    sky: mix(HEMI_LIN.day[0], HEMI_LIN.night[0], dark),
    ground: mix(HEMI_LIN.day[1], HEMI_LIN.night[1], dark),
  };
  const env = {
    intensity: ENV.night + (ENV.day - ENV.night) * up,
    zenith: grey(zenith, ENV.desat),
    horizon: grey(horizon, ENV.desat),
    ground: hemi.ground.map((v) => v * ENV.ground) as Rgb,
  };
  const night = alt >= DUSK_ALT ? 0 : alt <= 0 ? 1 : 1 - alt / DUSK_ALT;
  const fill = { intensity: FILL.intensity * up, color: FILL_LIN, dir: FILL.dir };
  return { zenith, horizon, key, fill, hemi, env, night };
}

/** True from 1 November to 31 March inclusive, by the local calendar date: the winter layer's default. */
export function seasonOn(date: Date): boolean {
  const m = date.getMonth();
  return m >= 10 || m <= 2;
}

/**
 * The season window or the gap between two the date is in: 'YYYY-11' for the winter that starts in
 * November of YYYY, 'gap-YYYY' for April to October of YYYY.
 */
export function seasonWindow(date: Date): string {
  const y = date.getFullYear(), m = date.getMonth();
  if (!seasonOn(date)) return `gap-${y}`;
  return `${m >= 10 ? y : y - 1}-11`;
}

// pvNow(): clear-sky beam by Meinel's formula, the diffuse share of it, the system's losses and the
// peak kW per kWp at the roofs' low slope
const SOLAR_CONSTANT = 1353, DIFFUSE = 0.1, PV_LOSSES = 0.86, PV_PEAK = 0.8;

/**
 * kW from kwp of panels facing `normal` under a clear sky, for sun { alt, dir } (degrees, unit vector
 * towards the sun); 0 without a sun or below the horizon. Beam normal irradiance 1353 * 0.7^(AM^0.678)
 * W/m2 with AM = 1 / sin(alt), diffuse a tenth of it, 0.86 of the irradiance on the panel per kWp,
 * never above 0.8 kW per kWp.
 */
export function pvNow(kwp: number, normal: Vec3, sun: Sun | null | undefined): number {
  if (!sun || !(sun.alt > 0)) return 0;
  const beam = SOLAR_CONSTANT * Math.pow(0.7, Math.pow(1 / Math.sin(sun.alt * D2R), 0.678));
  const [nx, ny, nz] = normal, [sx, sy, sz] = sun.dir;
  const cosine = (nx * sx + ny * sy + nz * sz) / (Math.hypot(nx, ny, nz) * Math.hypot(sx, sy, sz));
  const onPanel = beam * Math.max(0, cosine) + DIFFUSE * beam;
  return Math.min(PV_PEAK * kwp, (kwp * PV_LOSSES * onPanel) / 1000);
}

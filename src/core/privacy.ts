// The privacy scan of v1 house3d_viewer.py (patterns(), scan()) in TypeScript: what a public
// file must not contain, taken from a model that includes the private layer, and the lines of a
// text where it does. Seven kinds: private strings, a `devices` key, the devices' coordinates,
// the car's path and outline, the surroundings' vertices, the future items' positions and the
// georeference's origin.
import type { HouseModel } from './types.js';
import { isNum, isPoint } from './util.js';

export const DEVICES_KEY_LABEL = 'a devices key';
const devicesKey = (): RegExp => /["']?\bdevices["']?\s*:/g;

export interface PrivatePattern {
  label: string;
  rx: RegExp;
}
export interface PrivateHit {
  line: number;
  label: string;
}

const escapeRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** The shortest exact decimal of a finite number, never in exponent form (Python's format(Decimal(repr(v)), 'f')). */
function plain(v: number): string {
  const s = String(v);
  const m = /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/.exec(s);
  if (!m) return s;
  const [, sign, int, frac = '', exp] = m as unknown as [string, string, string, string | undefined, string];
  const digits = int + frac, point = int.length + Number(exp);
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return `${sign}${digits}${'0'.repeat(point - digits.length)}`;
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

/** Regex for a number as JS or JSON might write it: 5 matches 5 and 5.0, 1.3 matches 1.30. */
function num(v: number): string {
  const [whole = '', rawFrac = ''] = plain(v === 0 ? 0 : v).split('.');
  const frac = rawFrac.replace(/0+$/, '');
  return '(?<![\\d.])' + escapeRx(whole) + (frac ? `\\.${frac}0*` : '(?:\\.0+)?') + '(?![\\d])';
}

const seq = (values: readonly number[]): RegExp => new RegExp(values.map((v) => num(v)).join('\\s*,\\s*'), 'g');

/** How many decimals a number is written with. */
function decimals(v: number): number {
  return (plain(v).split('.')[1] ?? '').replace(/0+$/, '').length;
}

/** Entity ids, device names, family room names and the car's entity and name, sorted. */
export function extractPrivateStrings(model: Partial<HouseModel>): string[] {
  const out = new Set<string>();
  for (const d of model.devices ?? []) {
    for (const s of [d.entity, d.name]) if (s) out.add(s);
  }
  for (const s of Object.values(model.room_names ?? {})) if (s) out.add(s);
  const car = model.car;
  if (car) for (const s of [car.entity, car.name]) if (typeof s === 'string' && s) out.add(s);
  return [...out].sort();
}

/** (label, regex) pairs for everything a public file must not contain (v1 house3d_viewer.patterns). */
export function privatePatterns(model: Partial<HouseModel>): PrivatePattern[] {
  const out: PrivatePattern[] = extractPrivateStrings(model).map((s) => ({
    label: `private string ${pyRepr(s)}`,
    // \w in Python is Unicode: letters and digits of any script
    rx: new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRx(s)}(?![\\p{L}\\p{N}_])`, 'gu'),
  }));
  out.push({ label: DEVICES_KEY_LABEL, rx: devicesKey() });
  for (const d of model.devices ?? []) {
    const [x, y, z] = d.pos;
    out.push({ label: `position of ${d.entity}`, rx: seq([x, y, z]) });
    out.push({ label: `ground position of ${d.entity}`, rx: seq([x, z]) });
    if (d.look && !d.look.every((v) => Number.isInteger(v))) out.push({ label: `view direction of ${d.entity}`, rx: seq(d.look) });
  }
  const car = model.car;
  const pairs: [string, readonly number[]][] = [];
  (car?.path ?? []).forEach((p, i) => pairs.push([`car path point ${i}`, p]));
  (car?.profile?.side ?? []).forEach((p, i) => pairs.push([`car outline point ${i}`, p]));
  const sur = model.surroundings;
  (sur?.buildings ?? []).forEach((b, i) => (b.outline ?? []).forEach((p) => pairs.push([`surroundings building ${i}`, p])));
  (sur?.roads ?? []).forEach((r, i) => {
    for (const ring of [r.outline ?? [], ...(r.holes ?? [])]) for (const p of ring) pairs.push([`surroundings road ${i}`, p]);
  });
  for (const [label, p] of pairs) if (p.some((v) => decimals(v) >= 2)) out.push({ label, rx: seq(p) });
  // the future items' places, written with decimals so a whole-metre pair cannot hit three.js
  (model.future?.items ?? []).forEach((it, i) => {
    const p: unknown = it?.pos;
    if (isPoint(p) && p.some((v) => decimals(v) >= 1)) out.push({ label: `future item ${i} position`, rx: seq(p) });
  });
  const geo = model.georef;
  for (const k of ['origin_E', 'origin_N'] as const) {
    const v = geo?.[k];
    if (isNum(v)) {
      out.push({ label: `georef ${k}`, rx: new RegExp(num(v), 'g') });
      // Python's round() is half-to-even; the set of round and floor covers the same whole metres
      for (const whole of [...new Set([roundHalfEven(v), Math.floor(v)])].sort((a, b) => a - b)) {
        out.push({ label: `georef ${k} in whole metres`, rx: new RegExp(num(whole), 'g') });
      }
    }
  }
  return out;
}

/** Python's round(): to the nearest whole number, halves to the even one. */
export function roundHalfEven(v: number): number {
  const f = Math.floor(v), d = v - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}

/** Python's repr of a string: single quotes unless it holds one and no double quote. */
function pyRepr(s: string): string {
  const q = s.includes("'") && !s.includes('"') ? '"' : "'";
  const body = s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t');
  return q + (q === "'" ? body.replace(/'/g, "\\'") : body) + q;
}

/**
 * Where a text holds private data of the model: one hit per occurrence, with its line and label.
 * `allow` labels are not reported (a file that may carry a `devices` key, say).
 */
export function scanTextForPrivateData(model: Partial<HouseModel>, text: string, allow: readonly string[] = []): PrivateHit[] {
  const hits: PrivateHit[] = [];
  for (const { label, rx } of privatePatterns(model)) {
    if (allow.includes(label)) continue;
    rx.lastIndex = 0;
    for (const m of text.matchAll(rx)) {
      let line = 1;
      for (let i = text.indexOf('\n'); i !== -1 && i < m.index; i = text.indexOf('\n', i + 1)) line++;
      hits.push({ line, label });
    }
  }
  return hits;
}

/** The three kinds the scan's --count reports (v1 house3d_viewer._kind). */
export function hitKind(hit: PrivateHit): 'private strings' | 'devices keys' | 'coordinates' {
  if (hit.label.startsWith('private string')) return 'private strings';
  return hit.label === DEVICES_KEY_LABEL ? 'devices keys' : 'coordinates';
}

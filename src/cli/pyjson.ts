// JSON the way Python reads and writes it, for the output that must match scripts/house3d_model.py
// byte for byte (the card model's hash, the viewer's model.json). JSON.parse loses the difference
// between 1 and 1.0 and JSON.stringify writes numbers by other rules than float.__repr__, so the
// text is tokenised here: an integer stays an arbitrary-size bigint, a number written with a point
// or an exponent stays a PyFloat, and an object is a Map in the order of its first key.

/** A number the source wrote as a float (with a point or an exponent), kept apart from an integer. */
export class PyFloat {
  constructor(readonly value: number) {}
}
export type PyObject = Map<string, PyValue>;
export type PyValue = null | boolean | string | bigint | PyFloat | PyValue[] | PyObject;

export const isPyObject = (v: unknown): v is PyObject => v instanceof Map;

const NUMBER = /-?(?:0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y;
const WHITE = /[ \t\n\r]*/y;

/** json.loads: the text as a PyValue tree; throws a SyntaxError on text Python's loads refuses (NaN and Infinity it accepts). */
export function parsePy(text: string): PyValue {
  let i = 0;
  const fail = (what: string): never => {
    throw new SyntaxError(`${what} at position ${i}`);
  };
  const ws = (): void => {
    WHITE.lastIndex = i;
    WHITE.test(text);
    i = WHITE.lastIndex;
  };
  const word = (w: string): boolean => {
    if (!text.startsWith(w, i)) return false;
    i += w.length;
    return true;
  };
  const string = (): string => {
    const start = i++;
    while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    if (i >= text.length) fail('unterminated string');
    i++;
    return JSON.parse(text.slice(start, i)) as string;
  };
  const value = (): PyValue => {
    ws();
    const c = text[i];
    if (c === '{') {
      i++;
      const out: PyObject = new Map();
      ws();
      if (text[i] === '}') return (i++, out);
      for (;;) {
        ws();
        if (text[i] !== '"') fail('expected a key');
        const key = string();
        ws();
        if (text[i++] !== ':') fail('expected ":"');
        out.set(key, value());
        ws();
        const d = text[i++];
        if (d === '}') return out;
        if (d !== ',') fail('expected "," or "}"');
      }
    }
    if (c === '[') {
      i++;
      const out: PyValue[] = [];
      ws();
      if (text[i] === ']') return (i++, out);
      for (;;) {
        out.push(value());
        ws();
        const d = text[i++];
        if (d === ']') return out;
        if (d !== ',') fail('expected "," or "]"');
      }
    }
    if (c === '"') return string();
    if (word('true')) return true;
    if (word('false')) return false;
    if (word('null')) return null;
    if (word('NaN')) return new PyFloat(NaN);
    if (word('Infinity')) return new PyFloat(Infinity);
    if (word('-Infinity')) return new PyFloat(-Infinity);
    NUMBER.lastIndex = i;
    const m = NUMBER.exec(text);
    if (!m) return fail('unexpected character');
    i = NUMBER.lastIndex;
    return m[1] !== undefined || m[2] !== undefined ? new PyFloat(Number(m[0])) : BigInt(m[0]);
  };
  const v = value();
  ws();
  if (i < text.length) fail('extra data');
  return v;
}

/** repr(float): the shortest digits that read back the same, in exponent form below 1e-4 and from 1e16. */
export function pyFloat(v: number): string {
  if (Number.isNaN(v)) return 'NaN';
  if (!Number.isFinite(v)) return v > 0 ? 'Infinity' : '-Infinity';
  if (v === 0) return Object.is(v, -0) ? '-0.0' : '0.0';
  const [mant = '', exp = '0'] = Math.abs(v).toExponential().split('e');
  const digits = mant.replace('.', ''), e = Number(exp), sign = v < 0 ? '-' : '';
  if (e < -4 || e >= 16) {
    const frac = digits.length > 1 ? `.${digits.slice(1)}` : '';
    return `${sign}${digits[0]}${frac}e${e < 0 ? '-' : '+'}${String(Math.abs(e)).padStart(2, '0')}`;
  }
  if (e < 0) return `${sign}0.${'0'.repeat(-e - 1)}${digits}`;
  if (digits.length <= e + 1) return `${sign}${digits}${'0'.repeat(e + 1 - digits.length)}.0`;
  return `${sign}${digits.slice(0, e + 1)}.${digits.slice(e + 1)}`;
}

/** Python's order for sort_keys: by code point (JS sorts by UTF-16 unit, which differs above U+FFFF). */
export function byCodePoint(a: string, b: string): number {
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    const x = a.codePointAt(i) as number, y = b.codePointAt(j) as number;
    if (x !== y) return x < y ? -1 : 1;
    i += x > 0xffff ? 2 : 1;
    j += y > 0xffff ? 2 : 1;
  }
  return i < a.length ? 1 : j < b.length ? -1 : 0;
}

/** json.dumps(v, ensure_ascii=False, separators=(",", ":"), sort_keys=sortKeys). */
export function dumpPy(v: PyValue, sortKeys = false): string {
  if (v === null) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'bigint') return v.toString();
  if (v instanceof PyFloat) return pyFloat(v.value);
  if (Array.isArray(v)) return `[${v.map((x) => dumpPy(x, sortKeys)).join(',')}]`;
  const entries = [...v.entries()];
  if (sortKeys) entries.sort(([a], [b]) => byCodePoint(a, b));
  return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${dumpPy(x, sortKeys)}`).join(',')}}`;
}

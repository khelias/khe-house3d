// The Python-faithful JSON of pyjson.ts against Python's own json.dumps: floats, big ints, key order, strings.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { byCodePoint, dumpPy, parsePy, pyFloat } from '../pyjson.js';
import { pythonText, tmp } from './helpers.js';

const FLOATS = [
  0, -0, 1, -1, 1.5, 0.1, 0.5, 100, 1e15, 1e16, 1.5e16, 123456789012345680, 1e21, 1e22, 1e-4, 1e-5, 0.00012345, 1.2345e-7, 5e-324, 1.7976931348623157e308, 2.2250738585072014e-308,
  0.30000000000000004, 1 / 3, 2 / 3, 123456.789, 1e100, 0.1 + 0.2, 4.35, 1e-7, 9.999999999999999e22,
];

describe('float repr', () => {
  test('matches Python for a spread of values', () => {
    const lits = FLOATS.map((v) => Object.is(v, -0) ? '-0.0' : v.toExponential()); // JS shortest digits, read by Python
    const py = pythonText('print(json.dumps([repr(float(s)) for s in json.load(sys.stdin)]))', [], JSON.stringify(lits));
    expect(FLOATS.map(pyFloat)).toEqual(JSON.parse(py));
  });

  test('exponent form from 1e16 and below 1e-4, as Python writes it', () => {
    expect(pyFloat(1e16)).toBe('1e+16');
    expect(pyFloat(1e15)).toBe('1000000000000000.0');
    expect(pyFloat(1e-5)).toBe('1e-05');
    expect(pyFloat(0.0001)).toBe('0.0001');
    expect(pyFloat(-0)).toBe('-0.0');
    expect(pyFloat(1.5e300)).toBe('1.5e+300');
  });
});

describe('the tokenised tree', () => {
  test('keeps x.0, exponents, big ints and key order from the text', () => {
    const text = '{"b":1.0,"a":[1,2.50,1E5,-0.0,12345678901234567890123],"c":{"z":1e-5,"y":true,"x":null}}';
    expect(dumpPy(parsePy(text))).toBe('{"b":1.0,"a":[1,2.5,100000.0,-0.0,12345678901234567890123],"c":{"z":1e-05,"y":true,"x":null}}');
  });

  test('sorts keys by code point, not by UTF-16 unit', () => {
    // U+1F600 is the surrogate pair D83D DE00, which a UTF-16 sort puts before U+FF5E
    const keys = ['\u{1F600}', '～', 'b', 'B', 'é', 'a'];
    expect([...keys].sort(byCodePoint)).toEqual(['B', 'a', 'b', 'é', '～', '\u{1F600}']);
    expect([...keys].sort()).not.toEqual([...keys].sort(byCodePoint));
  });

  test('writes strings as json.dumps does with ensure_ascii off', () => {
    const s = 'tab\t nl\n q" bs\\ \u0001 \u007f é ü   \u{1F600}';
    const dir = tmp('str');
    writeFileSync(join(dir, 'in.json'), JSON.stringify(s));
    const py = pythonText('print(json.dumps(json.load(open(sys.argv[1], encoding="utf-8")), ensure_ascii=False))', [join(dir, 'in.json')]);
    expect(dumpPy(parsePy(JSON.stringify(s))) + '\n').toBe(py);
  });

  test('refuses what json.loads refuses', () => {
    for (const bad of ['{"a":1,}', '[1 2]', '{"a"}', '01', '"\t"', '{"a":1} x', '']) expect(() => parsePy(bad), bad).toThrow(SyntaxError);
  });
});

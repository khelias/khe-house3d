/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
// What v1 and the Python scripts answered, recorded per test file (frozen/*.json.gz) at khe-house3d's last commit
// that had them, so the parity tests keep their reference after both left. Each test's answers are kept in the order
// it asked for them, so a frozen test must ask the same questions in the same order; a new question has no answer.
import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { expect } from 'vitest';
import { ROOT } from './helpers.js';

type Store = Record<string, unknown[]>;
const stores = new Map<string, Store>();
const counters = new Map<string, number>();

function fileOf(): string {
  const test = expect.getState().testPath;
  if (!test) throw new Error('frozen values are read from a test file');
  return `${ROOT}src/core/__tests__/frozen/${relative(ROOT, test).replaceAll('\\', '/').replace(/^src\//, '').replace(/\.test\.ts$/, '').replaceAll('/', '.')}.json.gz`;
}

function storeOf(file: string): Store {
  let s = stores.get(file);
  if (!s) {
    s = existsSync(file) ? (JSON.parse(gunzipSync(readFileSync(file)).toString('utf-8'), revive) as Store) : {};
    stores.set(file, s);
  }
  return s;
}

// the checkout's path, kept as <ROOT>/, and a function v1 returned ({ $f: 1 }), whose each call is the next frozen answer
function revive(_key: string, v: any): unknown {
  if (typeof v === 'string' && v.includes('<ROOT>/')) return v.replaceAll('<ROOT>/', ROOT);
  if (v && typeof v === 'object' && !Array.isArray(v) && v.$f === 1 && Object.keys(v).length === 1) return () => frozen();
  return v;
}

/** The next frozen answer of the running test (or of the file's top level). */
export function frozen<T>(): T {
  const file = fileOf();
  const store = storeOf(file);
  const name = expect.getState().currentTestName ?? '';
  const ck = `${file}\0${name}`;
  const i = counters.get(ck) ?? 0;
  counters.set(ck, i + 1);
  const list = store[name] ?? [];
  if (i >= list.length) throw new Error(`no frozen answer #${i} for "${name}" in ${relative(ROOT, file)}: the test asks something it did not ask when v1 and Python were here`);
  return list[i] as T;
}

type Fn = (...args: any[]) => any;

/** A v1 module (house3d/ until 0.2.0) whose every function call is the next frozen answer. */
export function frozenModule(): Record<string, Fn> {
  // not a thenable, so a caller that awaits it gets the proxy itself
  return new Proxy({} as Record<string, Fn>, { get: (_t, name) => (typeof name !== 'string' || name === 'then' ? undefined : () => frozen()) });
}

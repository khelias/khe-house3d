// Shared by the parity and validate tests: the fixtures, a Python call and a deep numeric comparison.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { frozen } from './frozen.js';

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const FIXTURES = ['fixture-model.md', 'fixture-demo.md', 'fixture-twostorey.md', 'fixture-storeys.md'] as const;
export const fixturePath = (name: string): string => `${ROOT}tests/house3d/${name}`;
export const fixtureText = (name: string): string => readFileSync(fixturePath(name), 'utf-8');

/**
 * What scripts/house3d_model.py answered to a snippet (run with scripts/ importable, the input as JSON on stdin) when
 * the Python scripts were here, frozen (frozen.ts). The snippet and input say what was asked; the answer is read back
 * in order.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const python = <T>(snippet: string, input: unknown = null): T => frozen<T>();

export const TOL = 1e-9;

export class Closeness {
  /** The largest numeric difference seen. */
  max = 0;
  /** What differs: path and the two values, empty when the two agree. */
  diffs: string[] = [];

  compare(a: unknown, b: unknown, path = '$'): void {
    if (typeof a === 'number' && typeof b === 'number') {
      if (Number.isNaN(a) && Number.isNaN(b)) return;
      if (a === b) return;
      const d = Math.abs(a - b);
      if (Number.isFinite(d)) this.max = Math.max(this.max, d);
      if (!(d <= TOL)) this.diffs.push(`${path}: ${a} vs ${b}`);
      return;
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) this.diffs.push(`${path}: length ${a.length} vs ${b.length}`);
      for (let i = 0; i < Math.min(a.length, b.length); i++) this.compare(a[i], b[i], `${path}[${i}]`);
      return;
    }
    if (typeof a === 'object' && typeof b === 'object' && a !== null && b !== null && !Array.isArray(a) && !Array.isArray(b)) {
      const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
      if (ka.join() !== kb.join()) this.diffs.push(`${path}: keys ${ka.join()} vs ${kb.join()}`);
      for (const k of ka) if (k in b) this.compare((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
      return;
    }
    if (a !== b) this.diffs.push(`${path}: ${String(a)} vs ${String(b)}`);
  }
}

/** Both values compared, the first few differences shown when they differ; returns the largest numeric difference. */
export function close(a: unknown, b: unknown): { max: number; diffs: string[] } {
  const c = new Closeness();
  c.compare(a, b);
  return { max: c.max, diffs: c.diffs.slice(0, 5) };
}

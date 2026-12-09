/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unnecessary-type-assertion */
// Deterministic mutations of the made-up houses' layers: every node of every fixture is deleted,
// given another type, and, by its own type, pushed out of range (numbers), emptied or unknown
// (strings), shortened, doubled or swapped (arrays) or given a stray key (objects). The same layers
// go to Python's validate() and to the CLI's validateLayers() and the verdicts are compared.
import { parseLayers } from '../../core/index.js';
import type { Layers } from '../../core/index.js';
import { FIXTURES, fixtureText } from '../../core/__tests__/helpers.js';

type Any = any;
type Path = (string | number)[];

const typeOf = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

/** Each way a value can be changed: [label, the replacement, or undefined to delete it]. */
function changes(v: unknown): [string, unknown][] {
  const out: [string, unknown][] = [['delete', undefined]];
  const wrong: [string, unknown][] = [['to-string', 'x'], ['to-number', 7], ['to-null', null], ['to-array', []], ['to-object', {}], ['to-bool', true]];
  for (const [label, w] of wrong) if (typeOf(w) !== typeOf(v)) out.push([label, w]);
  if (typeof v === 'number') {
    if (v !== 0) out.push(['zero', 0], ['negate', -v]);
    out.push(['plus-1000', v + 1000], ['plus-fraction', v + 0.37], ['million', 1e6]);
  } else if (typeof v === 'boolean') out.push(['flip', !v]);
  else if (typeof v === 'string') out.push(['empty', ''], ['unknown', 'zz-unknown']);
  else if (Array.isArray(v)) {
    out.push(['empty-array', []]);
    if (v.length) out.push(['drop-first', v.slice(1)], ['double-last', [...v, structuredClone(v[v.length - 1])]]);
    if (v.length >= 2) out.push(['swap-first-two', [v[1], v[0], ...v.slice(2)]]);
  } else if (v !== null && typeof v === 'object') out.push(['stray-key', { ...v, zz_extra: 1 }]);
  return out;
}

function walk(v: unknown, path: Path, visit: (path: Path, v: unknown) => void): void {
  visit(path, v);
  if (Array.isArray(v)) v.forEach((x, i) => walk(x, [...path, i], visit));
  else if (v !== null && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, [...path, k], visit);
}

function apply(layers: Any, path: Path, value: unknown): void {
  let parent = layers;
  for (const k of path.slice(0, -1)) parent = parent[k];
  const last = path[path.length - 1] as string | number;
  if (value !== undefined) parent[last] = value;
  else if (Array.isArray(parent)) parent.splice(last as number, 1);
  else delete parent[last];
}

/** One mutation, named by its fixture, the JSON pointer of the node it changes and what it does to it. */
export interface Mutation {
  name: string;
  fixture: string;
  path: Path;
  /** The node's new value; undefined removes it. */
  replacement: unknown;
}

const layersCache = new Map<string, Any>();
const layersOf = (fixture: string): Any => {
  let l = layersCache.get(fixture);
  if (l === undefined) layersCache.set(fixture, (l = structuredClone(parseLayers(fixtureText(fixture)))));
  return l;
};

/** Every mutation of one fixture, in a fixed order (nothing is cloned until `layersOf` asks). */
export function mutationsOf(fixture: string): Mutation[] {
  const out: Mutation[] = [];
  walk(layersOf(fixture), [], (path, v) => {
    if (!path.length) return;
    for (const [label, replacement] of changes(v)) out.push({ name: `${fixture} /${path.join('/')} ${label}`, fixture, path, replacement });
  });
  return out;
}

export const allMutations = (): Mutation[] => FIXTURES.flatMap(mutationsOf);

/** The fixture's layers with the mutation applied. */
export function mutate(m: Mutation): Layers {
  const copy = structuredClone(layersOf(m.fixture)) as Any;
  apply(copy, m.path, m.replacement === undefined ? undefined : structuredClone(m.replacement));
  return copy as Layers;
}

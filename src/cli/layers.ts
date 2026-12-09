// A house file's layers read the way scripts/house3d_model.py does (read_layers, merge,
// card_model, with_room_names), on the tokenised tree of pyjson.ts so the output keeps what Python's
// json.dumps would write; and the same file read for checking (JSON.parse) in `readPlain`.
import { readFileSync } from 'node:fs';
import { parseLayers, validateLayers } from '../core/index.js';
import type { Layers, Problem } from '../core/index.js';
import { Failure } from './io.js';
import { isPyObject, parsePy } from './pyjson.js';
import type { PyObject, PyValue } from './pyjson.js';

const BLOCK = /^```json house3d:(\w+)[ \t]*\n([\s\S]*?)^```[ \t]*$/gm;

export function readText(path: string): string {
  try {
    // text mode as Python reads it: universal newlines
    return readFileSync(path, 'utf-8').replace(/\r\n?/g, '\n');
  } catch (e) {
    throw new Failure(`${path}: ${(e as Error).message}`);
  }
}

/** The house3d blocks of a Markdown text as a tree per layer, in file order. */
export function parsePyLayers(text: string): Map<string, PyValue> {
  const layers = new Map<string, PyValue>();
  for (const [, name, body] of text.matchAll(BLOCK)) {
    if (name === undefined || body === undefined) continue;
    if (layers.has(name)) throw new Failure(`layer ${name} appears twice`);
    layers.set(name, parsePy(body));
  }
  return layers;
}

/** merge(): the named layers' keys in one object; a key in two layers is an error. */
export function mergePy(layers: ReadonlyMap<string, PyValue>, names: readonly string[]): PyObject {
  const out: PyObject = new Map();
  for (const name of names) {
    const layer = layers.get(name) ?? new Map();
    if (!isPyObject(layer)) throw new Failure(`layer ${name} is not a JSON object`);
    for (const [key, value] of layer) {
      if (out.has(key)) throw new Failure(`key ${key} is in more than one layer`);
      out.set(key, value);
    }
  }
  return out;
}

/** with_room_names(): the family room names in place of the neutral ones, room_names removed. */
export function withRoomNamesPy(model: PyObject): PyObject {
  const out: PyObject = new Map(model);
  const names = out.get('room_names') ?? new Map<string, PyValue>();
  out.delete('room_names');
  const rooms = out.get('rooms');
  if (!Array.isArray(rooms)) throw new Failure('rooms is missing');
  out.set('rooms', rooms.map((r) => {
    if (!isPyObject(r)) throw new Failure('a room is not an object');
    const id = r.get('id'), name = r.get('name');
    if (typeof id !== 'string' || name === undefined) throw new Failure('a room has no id or no name');
    return new Map(r).set('name', isPyObject(names) && names.has(id) ? (names.get(id) as PyValue) : name);
  }));
  return out;
}

export interface Checked {
  layers: Layers;
  problems: Problem[];
}

/** A text read for checking: its layers as JSON.parse gives them, and the validator's problems. */
export function check(text: string): Checked {
  let layers: Layers;
  try {
    layers = parseLayers(text);
  } catch (e) {
    return { layers: {}, problems: [{ source: 'semantic', path: '', message: (e as Error).message }] };
  }
  return { layers, problems: validateLayers(layers) };
}

/** The refusal that lists a model's problems. */
export function refusal(problems: readonly Problem[]): Failure {
  return new Failure(`model problems:\n${problems.map((p) => `${p.path || '/'}: ${p.message}`).join('\n')}`);
}

/** full_model(): the file's layers as a tree, after the validator found nothing wrong; `plain` is the same layers as JSON.parse reads them. */
export function loadChecked(path: string): { tree: Map<string, PyValue>; plain: Layers } {
  const text = readText(path);
  const { layers, problems } = check(text);
  if (problems.length) throw refusal(problems);
  return { tree: parsePyLayers(text), plain: layers };
}

export const fullModel = (path: string): Map<string, PyValue> => loadChecked(path).tree;

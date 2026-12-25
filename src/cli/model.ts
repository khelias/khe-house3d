// `house3d model [--layers SET | --card | --demo] [--room-names] [--validate] [--hash] [FILE]`: the
// merged model of v1 house3d_model.py (--layers, merge, with_room_names), the HA card's model
// (card_model) and its hash (card_model_hash), written as Python's json.dumps writes them.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { HA, LAYER_NAMES, PUBLIC, REQUIRED } from '../core/index.js';
import { Failure, UsageError, distDir } from './io.js';
import type { Io } from './io.js';
import { fullModel, mergePy, parsePyLayers, readText, withRoomNamesPy } from './layers.js';
import { dumpPy } from './pyjson.js';
import type { PyValue } from './pyjson.js';

const SETS: Record<string, readonly string[]> = { card: HA, ha: HA, public: PUBLIC };

/** The layers a --layers value names: a comma list, `all` (the required ones and any optional one the file has) or a set. */
export function layerSet(spec: string, present: ReadonlySet<string>): string[] {
  const names = spec === 'all' ? LAYER_NAMES.filter((n) => REQUIRED.includes(n) || present.has(n)) : (Object.hasOwn(SETS, spec) ? (SETS[spec] as readonly string[]) : spec.split(','));
  const unknown = names.filter((n) => !(LAYER_NAMES as readonly string[]).includes(n));
  if (unknown.length) throw new UsageError(`unknown layer(s): ${unknown.join(', ')}`);
  return [...names];
}

export const hashOf = (model: PyValue): string => createHash('sha256').update(dumpPy(model, true), 'utf8').digest('hex');

const parseOptions = (args: readonly string[]) =>
  parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      layers: { type: 'string' },
      card: { type: 'boolean' },
      demo: { type: 'boolean' },
      'room-names': { type: 'boolean' },
      validate: { type: 'boolean' },
      hash: { type: 'boolean' },
    },
  });

export function runModel(args: readonly string[], io: Io): number {
  let parsed: ReturnType<typeof parseOptions>;
  try {
    parsed = parseOptions(args);
  } catch (e) {
    throw new UsageError((e as Error).message);
  }
  const { values, positionals } = parsed;
  if (positionals.length > 1) throw new UsageError('model takes one FILE');
  const modes = [values.layers !== undefined, values.card === true, values.demo === true].filter(Boolean).length;
  if (modes !== 1) throw new UsageError('model needs one of --layers SET, --card or --demo');
  let path = positionals[0];
  if (values.demo) {
    if (path !== undefined) throw new UsageError('--demo takes no FILE');
    path = join(distDir(io), 'fixtures', 'fixture-demo.md');
  } else if (path === undefined) throw new UsageError('model needs a FILE');

  // the card model and the demo are full_model()s: validated first, as ha-dashboard.py and house3d-build.py read them
  const full = values.card === true || values.demo === true || values.validate === true;
  const layers = full ? fullModel(path) : parsePyLayers(readText(path));
  const spec = values.layers ?? 'card';
  const names = layerSet(spec, new Set(layers.keys()));
  // a named list, and `all`'s required layers, must be in the file, as v1 house3d_model.py --layers insists; card, ha and public merge what they find, as merge() does
  const missing = Object.hasOwn(SETS, spec) ? [] : names.filter((n) => !layers.has(n));
  if (missing.length) throw new Failure(`${path}: layer(s) not in the file: ${missing.join(', ')}`);
  let model: PyValue = mergePy(layers, names);
  if (values.card === true || values.demo === true || values['room-names'] === true) model = withRoomNamesPy(model);
  io.out(`${values.hash ? hashOf(model) : dumpPy(model)}\n`);
  return 0;
}

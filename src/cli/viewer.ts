// `house3d viewer MODEL DIR` and `house3d assets DIR`: the standalone viewer as a static folder, and
// the assets alone. The viewer carries v1 house3d_viewer.py build()'s privacy rules: the public layers
// only, `georef` cut to its bearing in whole degrees, no `surroundings`, and a scan of the folder
// against every layer of the model that exits 1 on any hit.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEVICES_KEY_LABEL, LAYER_NAMES, PUBLIC, mergeLayers, roundHalfEven } from '../core/index.js';
import { Failure, UsageError, distDir } from './io.js';
import type { Io } from './io.js';
import { loadChecked, mergePy } from './layers.js';
import { PyFloat, dumpPy, isPyObject } from './pyjson.js';
import type { PyObject, PyValue } from './pyjson.js';
import { printScan, scanPaths } from './scan.js';

const VIEWER_FILES = ['index.html', 'viewer.css', 'viewer.js'] as const;

/** The model a public page may carry: the public layers, `georef` replaced by the bearing in whole degrees, never `surroundings`. */
export function publicModel(layers: ReadonlyMap<string, PyValue>): PyObject {
  const out = mergePy(layers, PUBLIC);
  const geo = out.get('georef');
  out.delete('georef');
  const bearing = isPyObject(geo) ? geo.get('x_axis_bearing_deg') : undefined;
  if (typeof bearing === 'bigint') out.set('orientation', new Map([['x_axis_bearing_deg', bearing]]));
  else if (bearing instanceof PyFloat) out.set('orientation', new Map([['x_axis_bearing_deg', BigInt(roundHalfEven(bearing.value))]]));
  if (out.has('surroundings')) throw new Failure('the surroundings layer fixes the location; it never goes public');
  return out;
}

function packaged(io: Io, ...parts: string[]): string {
  const p = join(distDir(io), ...parts);
  if (!existsSync(p)) throw new Failure(`${p} does not exist: the package's dist folder is incomplete (HOUSE3D_DIST names it)`);
  return p;
}

const copy = (from: string, to: string): void => cpSync(from, to, { recursive: true, dereference: true });

export function runViewer(args: readonly string[], io: Io): number {
  const [modelPath, outdir, ...extra] = args;
  if (modelPath === undefined || outdir === undefined || extra.length) throw new UsageError('viewer MODEL DIR');
  const { tree, plain } = loadChecked(modelPath);
  const model = publicModel(tree);
  const files = VIEWER_FILES.map((f) => packaged(io, 'viewer', f));
  const assets = packaged(io, 'assets');
  mkdirSync(outdir, { recursive: true });
  files.forEach((f, i) => copy(f, join(outdir, VIEWER_FILES[i] as string)));
  copy(assets, join(outdir, 'assets'));
  writeFileSync(join(outdir, 'model.json'), dumpPy(model), 'utf-8');
  io.out(`built ${outdir}\n`);
  // the scan reads every layer of the model, the surroundings and the georeference included
  // viewer.js is the engine's code, whose schema validator and known-keys list name the `devices` key
  // without carrying one; that one label is allowed there and nowhere else, every other hit stands
  const allow = [[join(outdir, 'viewer.js'), DEVICES_KEY_LABEL]] as const;
  return printScan(io, scanPaths(mergeLayers(plain, LAYER_NAMES), [outdir], allow), false);
}

export function runAssets(args: readonly string[], io: Io): number {
  const [outdir, ...extra] = args;
  if (outdir === undefined || extra.length) throw new UsageError('assets DIR');
  mkdirSync(outdir, { recursive: true });
  copy(packaged(io, 'assets'), outdir);
  io.out(`assets in ${outdir}\n`);
  return 0;
}

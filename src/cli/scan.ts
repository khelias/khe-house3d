// `house3d scan [--count] [--allow-devices-key FILE]... [--allow-device-name ENTITY FILE]... MODEL PATH...`:
// scripts/house3d_viewer.py --scan. Scans the files and trees for the model's private data and
// exits 1 on any hit; the lines and the --count line are Python's.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DEVICES_KEY_LABEL, LAYER_NAMES, hitKind, mergeLayers, privatePatterns, scanTextForPrivateData } from '../core/index.js';
import type { HouseModel } from '../core/index.js';
import { Failure, UsageError, distDir } from './io.js';
import type { Io } from './io.js';
import { check, readText, refusal } from './layers.js';
import { byCodePoint } from './pyjson.js';

type Allow = readonly [file: string, label: string];

/** A binary glTF's JSON chunk (its names and any extras), the part of it a scan can read; nothing for a file that is not one. */
function glbJson(raw: Buffer): string {
  if (raw.subarray(0, 4).toString('latin1') !== 'glTF') return '';
  const length = raw.readUInt32LE(12);
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw.subarray(20, 20 + length));
}

/** Path.rglob("*") files, sorted as Python's Path sorts: component by component. */
function filesUnder(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = d === '.' ? e.name : join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (statSync(p).isFile()) out.push(p);
    }
  };
  walk(dir);
  return out.sort((a, b) => {
    const x = a.split('/'), y = b.split('/');
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      const c = byCodePoint(x[i] as string, y[i] as string);
      if (c) return c;
    }
    return x.length - y.length;
  });
}

const real = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};

/** Python's str(Path(p)): no trailing slash, no leading "./". */
const pathText = (p: string): string => join(p).replace(/(.)\/+$/, '$1');

export interface ScanResult {
  /** `file:line: label` lines in Python's order. */
  lines: string[];
  hits: { label: string }[];
  files: number;
}

/** scan(): every hit of the model's private data in the paths' files; allow lists the (file, label) pairs that are not hits. */
export function scanPaths(model: Partial<HouseModel>, paths: readonly string[], allow: readonly Allow[] = []): ScanResult {
  const allowed = allow.map(([f, label]) => [real(f), label] as const);
  const files: string[] = [];
  for (const raw of paths) {
    const p = pathText(raw);
    if (!existsSync(p)) throw new Failure(`scan: ${p} does not exist`);
    if (statSync(p).isDirectory()) files.push(...filesUnder(p));
    else files.push(p);
  }
  const lines: string[] = [];
  const hits: { label: string }[] = [];
  const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  for (const f of files) {
    let text: string;
    try {
      const raw = readFileSync(f);
      text = f.endsWith('.glb') ? glbJson(raw) : utf8.decode(raw);
    } catch {
      continue;
    }
    // text mode, as Python reads it: universal newlines
    text = text.replace(/\r\n?/g, '\n');
    const here = allowed.length ? real(f) : '';
    const skip = allowed.filter(([a]) => a === here).map(([, label]) => label);
    for (const h of scanTextForPrivateData(model, text, skip)) {
      lines.push(`${f}:${h.line}: ${h.label}`);
      hits.push({ label: h.label });
    }
  }
  return { lines, hits, files: files.length };
}

/** The `private string 'name'` label of a device name, as the scan words it. */
const privateStringLabel = (name: string): string => (privatePatterns({ room_names: { _: name } })[0] as { label: string }).label;

/** The model a scan reads: every layer of the validated file, as the scan's patterns want it. */
export function scanModel(path: string): Partial<HouseModel> {
  const { layers, problems } = check(readText(path));
  if (problems.length) throw refusal(problems);
  return mergeLayers(layers, LAYER_NAMES);
}

export function printScan(io: Io, r: ScanResult, count: boolean): number {
  if (count) {
    const kinds = { 'private strings': 0, 'devices keys': 0, coordinates: 0 };
    for (const h of r.hits) kinds[hitKind({ line: 0, label: h.label })]++;
    const detail = Object.entries(kinds).map(([k, v]) => `${k} ${v}`).join(', ');
    io.out(`scan: ${r.hits.length} hit(s) in ${r.files} file(s): ${detail}\n`);
  } else {
    for (const l of r.lines) io.out(`${l}\n`);
    io.out(`scan: ${r.hits.length} hit(s) in ${r.files} file(s)\n`);
  }
  return r.hits.length ? 1 : 0;
}

export function runScan(args: readonly string[], io: Io): number {
  let rest = [...args];
  const count = rest[0] === '--count';
  if (count) rest = rest.slice(1);
  const allow: Allow[] = [];
  let fixtureModel: Partial<HouseModel> | undefined;
  for (;;) {
    if (rest[0] === '--allow-devices-key' && rest.length >= 2) {
      allow.push([rest[1] as string, DEVICES_KEY_LABEL]);
      rest = rest.slice(2);
    } else if (rest[0] === '--allow-device-name' && rest.length >= 3) {
      fixtureModel ??= scanModel(join(distDir(io), 'fixtures', 'fixture-model.md'));
      const names = (fixtureModel.devices ?? []).filter((d) => d.entity === rest[1]).map((d) => d.name);
      if (!names.length) throw new Failure(`scan: the test house has no device ${rest[1]}`);
      allow.push([rest[2] as string, privateStringLabel(names[0] as string)]);
      rest = rest.slice(3);
    } else break;
  }
  const [modelPath, ...paths] = rest;
  if (modelPath === undefined || !paths.length) throw new UsageError('scan [--count] [--allow-devices-key FILE]... [--allow-device-name ENTITY FILE]... MODEL PATH...');
  return printScan(io, scanPaths(scanModel(modelPath), paths, allow), count);
}


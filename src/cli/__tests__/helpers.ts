// Shared by the CLI tests: the CLI run in-process with its output captured, a fake dist folder
// (what the package ships beside dist/cli.js, with the viewer's three files as stubs so the tests
// need no build), and the real house when it is at hand.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { frozen } from '../../core/__tests__/frozen.js';
import { ROOT, fixturePath } from '../../core/__tests__/helpers.js';
import { run } from '../run.js';

export interface Ran {
  code: number;
  out: string;
  err: string;
}

/** The CLI in-process: its exit code and what it wrote to stdout and stderr. */
export async function cli(argv: string[], opts: { stdin?: string; env?: Record<string, string> } = {}): Promise<Ran> {
  let out = '', err = '';
  const code = await run(argv, {
    out: (t) => void (out += t),
    err: (t) => void (err += t),
    stdin: () => Promise.resolve(opts.stdin ?? ''),
    lines: () => (async function* () {
      await Promise.resolve();
      yield* (opts.stdin ?? '').split('\n');
    })(),
    env: { HOUSE3D_DIST: distFolder(), ...opts.env },
  });
  return { code, out, err };
}

export const tmp = (prefix: string): string => mkdtempSync(join(tmpdir(), `house3d-${prefix}-`));

let fake: string | undefined;
/** dist/: the engine's assets and the made-up houses linked in, the viewer's three files as stubs. */
export function distFolder(): string {
  if (fake) return fake;
  fake = tmp('dist');
  symlinkSync(`${ROOT}assets`, join(fake, 'assets'));
  mkdirSync(join(fake, 'fixtures'));
  for (const f of readdirSync(`${ROOT}tests/house3d`)) if (/^fixture-.*\.md$/.test(f)) symlinkSync(fixturePath(f), join(fake, 'fixtures', f));
  mkdirSync(join(fake, 'viewer'));
  for (const f of ['index.html', 'viewer.css', 'viewer.js']) writeFileSync(join(fake, 'viewer', f), `/* stub ${f} */\n`);
  return fake;
}

/** The real house's model when it is at hand (check.sh's way: HOUSE3D_MODEL, else khe-meta beside the main checkout); never in CI. */
export function realHouse(): string | undefined {
  const given = process.env.HOUSE3D_MODEL;
  if (given && existsSync(given)) return given;
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: ROOT, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const beside = resolve(dirname(common), '..', 'khe-meta', 'house', 'house-model.md');
    return existsSync(beside) ? beside : undefined;
  } catch {
    return undefined;
  }
}

/** Python's stdout (text, not parsed) for a snippet run with scripts/ importable, when the scripts were here: frozen. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const pythonText = (snippet: string, args: string[] = [], input = ''): string => frozen<string>();

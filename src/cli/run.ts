// The house3d command line: routes a subcommand and turns what it throws into an exit code
// (0 ok, 1 findings or problems, 2 usage). JSON goes to stdout, everything else to stderr.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UsageError, distDir } from './io.js';
import type { Io } from './io.js';
import { runModel } from './model.js';
import { runRoofs } from './roofs.js';
import { runScan } from './scan.js';
import { runValidate } from './validate.js';
import { runAssets, runViewer } from './viewer.js';

export const USAGE = `usage: house3d <command> [args]

  validate FILE                    the file's problems as JSON; exit 1 on any
  scan [--count] [--allow-devices-key FILE]... [--allow-device-name ENTITY FILE]... MODEL PATH...
                                   files and trees holding the model's private data; exit 1 on any
  model --layers SET FILE          the merged model as JSON; SET is a comma list of layers,
                                   all, card (geometry,rooms,private,surroundings), ha or public
  model --card FILE                the HA card's model (validated, family room names in)
  model --demo                     the made-up house's card model
        [--room-names] [--validate] [--hash]   family room names in; validated first; the sha-256
                                   of the card model's canonical JSON instead of the model
  roofs FILE                       roof planes, slopes, rects, bboxes and kinds, storeys, GROUND, BRACE_DROP
  roofs height FILE                heights for [roofId, x, z] points on stdin
  roofs serve                      JSON-lines requests on stdin, the roof or model inline, one answer a line
  assets DIR                       the engine's assets and the Basis transcoder
  viewer MODEL DIR                 a static viewer folder of the public layers, scanned for private data

  --version, --help
`;

function version(io: Io): string {
  // beside dist/ in the package; two folders up from src/cli/ in the repo (a `new URL(..., import.meta.url)` is an asset to Vite, so a path)
  const candidates = [join(distDir(io), '..', 'package.json'), join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'package.json')];
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    const pkg = JSON.parse(readFileSync(p, 'utf-8')) as { name?: string; version?: string };
    if (pkg.name === '@khelias/house3d' && pkg.version) return pkg.version;
  }
  return 'unknown';
}

/** Runs one command line and returns the exit code. */
export async function run(argv: readonly string[], io: Io): Promise<number> {
  const [command, ...args] = argv;
  try {
    switch (command) {
      case undefined:
      case '--help':
      case '-h':
      case 'help':
        io.err(USAGE);
        return 2;
      case '--version':
        io.out(`${version(io)}\n`);
        return 0;
      case 'validate':
        return runValidate(args, io);
      case 'scan':
        return runScan(args, io);
      case 'model':
        return runModel(args, io);
      case 'roofs':
        return await runRoofs(args, io);
      case 'assets':
        return runAssets(args, io);
      case 'viewer':
        return runViewer(args, io);
      default:
        throw new UsageError(`unknown command ${command}`);
    }
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(`house3d: ${e.message}\n\n${USAGE}`);
      return 2;
    }
    io.err(`house3d: ${e instanceof Error ? e.message : String(e)}\n`);
    return 1;
  }
}

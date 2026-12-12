// What a subcommand talks to, so the tests can run the CLI in-process with the output captured.
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
  /** All of standard input. */
  stdin: () => Promise<string>;
  /** Standard input line by line as it arrives, for a long-lived command (`roofs serve`). */
  lines: () => AsyncIterable<string>;
  env: Readonly<Record<string, string | undefined>>;
}

/** A wrong command line: usage on stderr, exit 2. */
export class UsageError extends Error {}
/** A refusal the user can act on: its message on stderr, exit 1. */
export class Failure extends Error {}

/**
 * The folder holding what the package ships beside the CLI: `assets/`, `fixtures/` and `viewer/`. The
 * CLI is dist/cli.js, so it is its own folder; HOUSE3D_DIST overrides it (the tests run from src).
 */
export function distDir(io: Pick<Io, 'env'>): string {
  return io.env.HOUSE3D_DIST ?? dirname(fileURLToPath(import.meta.url));
}

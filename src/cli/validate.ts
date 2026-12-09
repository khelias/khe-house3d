// `house3d validate FILE`: the file's problems as a JSON array of { source, path, message }, exit 1 on any.
import { UsageError } from './io.js';
import type { Io } from './io.js';
import { check, readText } from './layers.js';

export function runValidate(args: readonly string[], io: Io): number {
  const [path, ...extra] = args;
  if (path === undefined || extra.length) throw new UsageError('validate FILE');
  const { problems } = check(readText(path));
  io.out(`${JSON.stringify(problems)}\n`);
  return problems.length ? 1 : 0;
}

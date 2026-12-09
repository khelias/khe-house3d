// Makes the standalone viewer folder the way a consumer does: packs the package, unpacks the tarball and runs its `house3d viewer`
// on a made-up house into OUT/viewer-bundle (the picture tests serve it as a static page, no dev server). Run by `npm run pictures:build`.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const out = resolve(process.argv[2] ?? '.pictures-build', 'viewer-bundle');
const tmp = mkdtempSync(join(tmpdir(), 'house3d-pack-'));
try {
  // prepack builds the package, so the tarball is what npm would publish
  execFileSync('npm', ['pack', '--pack-destination', tmp, '--silent'], { stdio: ['ignore', 'ignore', 'inherit'], shell: process.platform === 'win32' });
  const tgz = readdirSync(tmp).find((f) => f.endsWith('.tgz'));
  if (!tgz) throw new Error('npm pack wrote no tarball');
  execFileSync('tar', ['-xzf', join(tmp, tgz), '-C', tmp]);
  rmSync(out, { recursive: true, force: true });
  execFileSync('node', [join(tmp, 'package', 'dist', 'cli.js'), 'viewer', 'tests/house3d/fixture-demo.md', out], { stdio: 'inherit' });
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

// Foto's assets (house3d/assets): the normal maps at 512 px, every .ktx2 listed in sources.json at its size,
// the card layers one size and level count (so they join into one array texture), the tuft card drawn
// deterministically by scripts/house3d-tuft.mjs.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const ASSETS = new URL('../../../house3d/assets/', import.meta.url);
const SCRIPT = new URL('../../../scripts/house3d-tuft.mjs', import.meta.url).pathname;
const files = readdirSync(ASSETS).filter((f) => f.endsWith('.ktx2'));
const sources = (JSON.parse(readFileSync(new URL('sources.json', ASSETS), 'utf-8')) as { files: Record<string, { bytes: number }> }).files;

/** A KTX2 header's size and level count. */
function header(file: string): { width: number; height: number; levels: number } {
  const b = readFileSync(new URL(file, ASSETS));
  expect(b.toString('latin1', 1, 7), file).toBe('KTX 20');
  return { width: b.readUInt32LE(20), height: b.readUInt32LE(24), levels: b.readUInt32LE(40) };
}

/** The maps one card array joins, one layer each. */
const CARD_FILES = ['twig.ktx2', 'hedge-twig.ktx2', 'bare-twig.ktx2', 'thuja-needles.ktx2', 'fern-fronds.ktx2', 'tuft.ktx2'];

test('every normal map is at most 512 px', () => {
  const normals = files.filter((f) => f.endsWith('-normal.ktx2'));
  expect(normals.length).toBeGreaterThan(8);
  for (const f of normals) expect(Math.max(header(f).width, header(f).height), f).toBeLessThanOrEqual(512);
});

test('every .ktx2 is listed in sources.json at its byte size', () => {
  for (const f of files) {
    expect(sources[f], f).toBeDefined();
    expect(sources[f]!.bytes, f).toBe(statSync(new URL(f, ASSETS)).size);
  }
});

test('the card layers share a size and a level count', () => {
  const first = header(CARD_FILES[0]!);
  for (const f of CARD_FILES) expect(header(f), f).toEqual(first);
});

test('house3d-tuft.mjs draws the same bytes twice', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tuft-test-'));
  try {
    const run = (name: string): Buffer => {
      execFileSync('node', [SCRIPT, '--png', join(dir, name)]);
      return readFileSync(join(dir, name));
    };
    const a = run('a.png');
    expect(a.equals(run('b.png'))).toBe(true);
    expect(a.readUInt32BE(16)).toBe(512);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

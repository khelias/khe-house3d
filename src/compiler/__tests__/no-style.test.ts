import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

// The compiler's builders say what a thing is, never how it looks: no style or lit switch, no
// surface call; the model's finish data is read in one file (finish.ts) and nowhere else.
const root = fileURLToPath(new URL('..', import.meta.url));
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === '__tests__' ? [] : files(p);
    return n.endsWith('.ts') ? [p] : [];
  });
const code = (path: string): string => readFileSync(path, 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('src/compiler holds no style switch', () => {
  const sources = files(root).map((p) => [relative(root, p), code(p)] as const);
  test('there are sources to scan', () => expect(sources.length).toBeGreaterThan(8));
  test.each([
    ['lit', /\blit\b/],
    ['style', /\bstyle\b/],
    ['kit.surface', /\bkit\.surface\b/],
    ['three/webgpu or src/materials', /three\/webgpu|\.\.\/materials|materials\//],
  ])('no %s', (_, re) => {
    expect(sources.filter(([, c]) => re.test(c)).map(([n]) => n)).toEqual([]);
  });
  test('`look` is read as model.look in finish.ts only', () => {
    // (fans.ts reads a device's `look`, the direction a camera faces: data, not style)
    const offenders = sources.filter(([n, c]) => !n.endsWith('fans.ts') && /\blook\b/.test(n === 'finish.ts' ? c.replace(/\bmodel\.look\b/g, '') : c)).map(([n]) => n);
    expect(offenders).toEqual([]);
    expect(sources.find(([n]) => n === 'finish.ts')![1]).toMatch(/\bmodel\.look\b/);
  });
});

// Run by `npm run build` after the bundles: puts what the package ships beside them in dist/ (the cli
// and the viewer find these by their own path): Foto's assets with the Basis transcoder in `assets/basis/`
// (PhotoTheme.load takes the transcoder from `basis/` beside the assets), the viewer page, and the
// made-up houses.
import { cpSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dist = 'dist';
mkdirSync(dist, { recursive: true });
cpSync('house3d/assets', join(dist, 'assets'), { recursive: true });
cpSync('node_modules/three/examples/jsm/libs/basis', join(dist, 'assets', 'basis'), { recursive: true });
cpSync('src/runtime/page.html', join(dist, 'viewer', 'index.html'));
cpSync('src/runtime/page.css', join(dist, 'viewer', 'viewer.css'));
mkdirSync(join(dist, 'fixtures'), { recursive: true });
for (const f of readdirSync('tests/house3d')) if (/^fixture-.*\.md$/.test(f)) cpSync(join('tests/house3d', f), join(dist, 'fixtures', f));

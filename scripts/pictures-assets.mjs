// Copies what the picture page may load into the dev bundle (.pictures-build/): Foto's assets, the
// made-up houses' small baked sets and three's Basis transcoder. Run by `npm run pictures:build` after the bundle is built.
import { cpSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2] ?? '.pictures-build';
mkdirSync(out, { recursive: true });
cpSync('assets', join(out, 'photo-assets'), { recursive: true });
cpSync('node_modules/three/examples/jsm/libs/basis', join(out, 'basis'), { recursive: true });
// PhotoTheme.load takes the transcoder from `basis/` beside the assets
cpSync('node_modules/three/examples/jsm/libs/basis', join(out, 'photo-assets', 'basis'), { recursive: true });
cpSync('tests/pictures/baked-demo', join(out, 'baked'), { recursive: true });
cpSync('tests/pictures/baked-demo-summer', join(out, 'baked-summer'), { recursive: true });
cpSync('tests/pictures/baked-yard-summer', join(out, 'baked-yard'), { recursive: true });

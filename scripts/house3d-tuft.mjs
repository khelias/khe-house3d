// Draws Foto's grass tuft card: 120 tapered blades on a 512 x 512 RGBA map, the colour a gradient from
// the tip (#525f2e) down to the base (#2e391c) everywhere (so a mip never bleeds a black fringe into the
// blades), the alpha the blades' coverage. v1's tuft (house3d/scene/photo.js tuftTextures) paints the same
// 120 blades on a 256 x 128 canvas; the blade sizes here are v1's scaled 2 across and 4 up, so on the same
// 0.09 x 0.065 m quad they read as v1's do. Seeded: two runs write the same bytes.
//
//   node scripts/house3d-tuft.mjs --png OUT.png        the PNG only (no basisu needed)
//   node scripts/house3d-tuft.mjs --ktx2 house3d/assets/tuft.ktx2   the PNG, then `basisu -ktx2 -mipmap` (ETC1S, like the other cards)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

const SIZE = 512, BLADES = 120, SAMPLES = 4, SEED = 0x7a17f5;
const BASE = [0x2e, 0x39, 0x1c], TIP = [0x52, 0x5f, 0x2e];
// v1's canvas is 256 x 128; the card is 512 x 512
const SX = SIZE / 256, SY = SIZE / 128;

/** mulberry32: a small seeded generator. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A quadratic Bezier flattened to `n` points after `from`. */
const curve = (from, ctrl, to, n) => Array.from({ length: n }, (_, i) => {
  const t = (i + 1) / n, u = 1 - t;
  return [u * u * from[0] + 2 * u * t * ctrl[0] + t * t * to[0], u * u * from[1] + 2 * u * t * ctrl[1] + t * t * to[1]];
});

/** The blades as polygons in card pixels, drawn from v1's sequence of random numbers. */
function blades() {
  const rand = seeded(SEED), out = [];
  for (let i = 0; i < BLADES; i++) {
    const x = 8 + rand() * 240, w = 3 + rand() * 4, h = 50 + rand() * 76, lean = (rand() - 0.5) * 36;
    const left = [x - w / 2, 128], tip = [x + lean, 128 - h], right = [x + w / 2, 128];
    const poly = [left, ...curve(left, [x - w / 4 + lean / 2, 128 - h / 2], tip, 12), ...curve(tip, [x + w / 4 + lean / 2, 128 - h / 2], right, 12)];
    out.push(poly.map(([px, py]) => [px * SX, py * SY]));
  }
  return out;
}

/** The x of every edge of the polygon that crosses the horizontal line at y. */
function crossings(poly, y) {
  const xs = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y) xs.push(((xj - xi) * (y - yi)) / (yj - yi) + xi);
  }
  return xs;
}

/** The RGBA bytes: the gradient in colour, the blades' supersampled coverage in alpha. */
function raster() {
  const cover = new Float32Array(SIZE * SIZE);
  const hits = new Uint8Array(SIZE);
  for (const poly of blades()) {
    const ys = poly.map((p) => p[1]), xsAll = poly.map((p) => p[0]);
    const x0 = Math.max(0, Math.floor(Math.min(...xsAll))), x1 = Math.min(SIZE - 1, Math.ceil(Math.max(...xsAll)));
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(SIZE - 1, Math.ceil(Math.max(...ys))); y++) {
      hits.fill(0, x0, x1 + 1);
      // a sample is inside when an odd number of the row's crossings lie right of it (even-odd)
      for (let sy = 0; sy < SAMPLES; sy++) {
        const xs = crossings(poly, y + (sy + 0.5) / SAMPLES);
        if (xs.length === 0) continue;
        for (let x = x0; x <= x1; x++) {
          for (let sx = 0; sx < SAMPLES; sx++) {
            const sample = x + (sx + 0.5) / SAMPLES;
            let right = 0;
            for (const cx of xs) if (sample < cx) right++;
            if (right & 1) hits[x]++;
          }
        }
      }
      for (let x = x0; x <= x1; x++) cover[y * SIZE + x] = Math.max(cover[y * SIZE + x], hits[x] / (SAMPLES * SAMPLES));
    }
  }
  const px = Buffer.alloc(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    const t = y / (SIZE - 1);
    for (let x = 0; x < SIZE; x++) {
      const o = (y * SIZE + x) * 4;
      for (let k = 0; k < 3; k++) px[o + k] = Math.round(TIP[k] + (BASE[k] - TIP[k]) * t);
      px[o + 3] = Math.round(cover[y * SIZE + x] * 255);
    }
  }
  return px;
}

/** An 8-bit RGBA PNG. */
function png(px) {
  const chunk = (type, data) => {
    const head = Buffer.alloc(8), body = Buffer.concat([Buffer.from(type), data]), crc = Buffer.alloc(4);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'latin1');
    crc.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.alloc((SIZE * 4 + 1) * SIZE);
  for (let y = 0; y < SIZE; y++) px.copy(rows, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const [mode, out] = process.argv.slice(2);
if (!['--png', '--ktx2'].includes(mode ?? '') || !out) {
  console.error('usage: house3d-tuft.mjs --png OUT.png | --ktx2 OUT.ktx2');
  process.exit(2);
}
const bytes = png(raster());
if (mode === '--png') {
  writeFileSync(out, bytes);
} else {
  const dir = mkdtempSync(join(tmpdir(), 'tuft-'));
  try {
    writeFileSync(join(dir, 'tuft.png'), bytes);
    execFileSync('basisu', ['-ktx2', '-mipmap', '-output_file', out, join(dir, 'tuft.png')], { stdio: ['ignore', 'ignore', 'inherit'] });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

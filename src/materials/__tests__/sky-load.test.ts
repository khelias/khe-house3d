import { afterEach, describe, expect, test, vi } from 'vitest';
import type { WebGPURenderer } from 'three/webgpu';
import { Texture } from 'three';

// the loader's fetches, by file: a sky resolves when the test says so, everything else is missing
const asked: string[] = [];
const waiting = new Map<string, (t: Texture) => void>();
let hold = false;
let supported = true;
vi.mock('three/addons/loaders/KTX2Loader.js', () => ({
  KTX2Loader: class {
    setTranscoderPath(): this { return this; }
    detectSupport(): this {
      if (!supported) throw new Error('no compressed formats');
      return this;
    }
    dispose(): void { /* nothing to free */ }
    loadAsync(url: string): Promise<Texture> {
      const file = url.slice(url.lastIndexOf('/') + 1);
      asked.push(file);
      if (!file.startsWith('sky-')) return Promise.reject(new Error('missing'));
      if (hold && file === 'sky-winter.ktx2') return new Promise((res) => waiting.set(file, res));
      return Promise.resolve(new Texture());
    }
  },
}));
vi.mock('three/addons/loaders/GLTFLoader.js', () => ({ GLTFLoader: class { loadAsync(): Promise<never> { return Promise.reject(new Error('missing')); } } }));

const { PhotoTheme, PROP_KINDS } = await import('../photo/index.js');
const renderer = { isWebGPURenderer: true, hasFeature: () => false } as unknown as WebGPURenderer;

afterEach(() => { asked.length = 0; waiting.clear(); hold = false; supported = true; });

describe('PhotoTheme skies', () => {
  test('a summer load fetches the day and dusk panoramas only', async () => {
    const t = await PhotoTheme.load('http://localhost/assets', { quality: 'low', renderer });
    expect(asked.filter((f) => f.startsWith('sky-')).sort()).toEqual(['sky-day.ktx2', 'sky-dusk.ktx2']);
    expect([t.hasSky('day'), t.hasSky('dusk'), t.hasSky('overcast')]).toEqual([true, true, false]);
  });

  test('the overcast panorama comes late on a loader of its own, once for two askers, and the theme has it afterwards', async () => {
    const t = await PhotoTheme.load('http://localhost/assets', { quality: 'low', renderer });
    asked.length = 0;
    hold = true;
    const a = t.loadSky('overcast', renderer), b = t.loadSky('overcast', renderer);
    expect(a, 'the load in flight is shared').toBe(b);
    expect(t.hasSky('overcast')).toBe(false);
    waiting.get('sky-winter.ktx2')!(new Texture());
    expect(await a).toBe(true);
    expect(asked).toEqual(['sky-winter.ktx2']);
    expect(t.hasSky('overcast')).toBe(true);
    expect(await t.loadSky('overcast', renderer)).toBe(true);
    expect(asked).toHaveLength(1);
  });

  test('a winter load asks for it with the others; a flat theme and one built by hand never fetch', async () => {
    const w = await PhotoTheme.load('http://localhost/assets', { quality: 'low', renderer, skies: ['day', 'dusk', 'overcast'] });
    expect(asked).toContain('sky-winter.ktx2');
    expect(w.hasSky('overcast')).toBe(true);
    asked.length = 0;
    const flat = await PhotoTheme.load('http://localhost/assets', { quality: 'low', renderer, flatSky: true });
    expect(await flat.loadSky('overcast', renderer)).toBe(false);
    expect(await new PhotoTheme().loadSky('overcast', renderer)).toBe(false);
    expect(asked.filter((f) => f.startsWith('sky-'))).toEqual([]);
  });
});

describe('PhotoTheme load progress', () => {
  test('counts every file once, the ones that fail too, and is told the total before the first', async () => {
    const seen: [number, number][] = [];
    await PhotoTheme.load('http://localhost/assets', { quality: 'low', renderer, onFile: (settled, total) => seen.push([settled, total]) });
    const total = seen[0]![1];
    // the textures asked for, and one model per prop, which the other loader fetches
    expect(total).toBe(asked.length + PROP_KINDS.length);
    expect(seen).toEqual(Array.from({ length: total + 1 }, (_, i) => [i, total]));
  });

  test('without the compressed formats it says there is nothing to load', async () => {
    supported = false;
    const seen: [number, number][] = [];
    await PhotoTheme.load('http://localhost/assets', { quality: 'low', renderer, onFile: (settled, total) => seen.push([settled, total]) });
    expect(seen).toEqual([[0, 0]]);
    expect(asked).toEqual([]);
  });
});

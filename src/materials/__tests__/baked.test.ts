// The baked theme over a compiled made-up house and a small set written here: what it draws, what still answers a tap,
// what lifts, moves and lights, and what it fetches first.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Box3, Matrix4, Mesh, type Material, Raycaster, Texture, Vector3 } from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import { compileScene, ROLES, type MaterialRole } from '../../compiler/index.js';
import { loadModel } from '../../core/index.js';
import { carWins, pickRoom } from '../../runtime/picking.js';
import { assembleScene, type AssembledScene } from '../assemble.js';
import { BakedTheme, checkHead, partGeometry, type BakedPart } from '../baked/index.js';
import { FLOOR_FADE } from '../baked/theme.js';
import { PICK_LAYER } from '../theme.js';

const fixture = (name: string): string => readFileSync(new URL(`../../../tests/house3d/${name}.md`, import.meta.url), 'utf8');
const demo = fixture('fixture-demo'), yard = fixture('baked-yard'), twostorey = fixture('fixture-twostorey');
const loaded: string[] = [], lost = new Set<string>();
vi.mock('three/addons/loaders/KTX2Loader.js', () => ({
  KTX2Loader: class {
    setTranscoderPath(): this { return this; }
    detectSupport(): this { return this; }
    dispose(): void { /* nothing held */ }
    loadAsync(url: string): Promise<Texture> { loaded.push(url); return lost.delete(url) ? Promise.reject(new Error('offline')) : Promise.resolve(new Texture()); }
  },
}));

const NAMES = ['house', 'glass-house', 'lid', 'land', 'trees', 'car', 'gate-gate0.0', 'floor'];

/** One triangle per part, its corners at 0, 1 and 2 metres, the last in room 1. */
function set(): { head: object; bin: ArrayBuffer } {
  const one = 48, bin = new ArrayBuffer(one * NAMES.length);
  const parts = Object.fromEntries(NAMES.map((name, i): [string, BakedPart] => {
    const at = i * one;
    new Uint16Array(bin, at, 12).set([0, 0, 0, 0, 65535, 0, 0, 0, 65535, 65535, 65535, 0]);
    new Uint16Array(bin, at + 24, 6).set([0, 0, 65535, 0, 65535, 65535]);
    new Int8Array(bin, at + 36, 3).set([-1, 0, 1]);
    new Uint8Array(bin, at + 39, 1).set([0]);
    return [name, { n: 3, lo: [0, 0, 0], hi: [2, 2, 2], pos: at, uv: at + 24, room: at + 36, idx: 0, idxN: 0, baked: !name.startsWith('glass-') }];
  }));
  return { head: { format: 1, model: 'abc', parts, plinth: [-2, 22, -3, 27], bg: { day: [0.6, 0.7, 0.8], night: [0, 0.02, 0.08] } }, bin };
}

const files = set();
beforeEach(() => {
  loaded.length = 0;
  vi.stubGlobal('fetch', (url: string) => Promise.resolve(url.endsWith('.json') ? Response.json(files.head) : url.endsWith('.bin') ? new Response(files.bin) : new Response(null, { status: 404 })));
});
afterEach(() => { vi.unstubAllGlobals(); });

const load = (first = { night: false, open: false }): Promise<BakedTheme> => BakedTheme.load('set', { renderer: {} as WebGPURenderer, transcoder: 'basis/', first: { ...first, night: () => first.night } });
async function dressed(text = demo): Promise<{ theme: BakedTheme; scene: AssembledScene; model: ReturnType<typeof loadModel>; compiled: ReturnType<typeof compileScene> }> {
  const theme = await load(), model = loadModel(text), compiled = compileScene(model, theme.compile), scene = assembleScene(compiled, theme);
  scene.setSeason('winter');
  scene.root.updateMatrixWorld(true);
  return { theme, scene, model, compiled };
}
const meshes = (s: AssembledScene): Mesh[] => { const out: Mesh[] = []; s.root.traverse((o) => { if (o instanceof Mesh) out.push(o as Mesh); }); return out; };
const down = (x: number, z: number): Raycaster => { const r = new Raycaster(new Vector3(x, 30, z), new Vector3(0, -1, 0)); r.layers.enable(PICK_LAYER); return r; };

describe('a baked set', () => {
  it('is refused when it is not one', () => {
    expect(() => checkHead(null)).toThrow('not a baked set');
    expect(() => checkHead({ ...files.head, format: 2 })).toThrow('not a baked set');
    expect(checkHead(files.head).model).toBe('abc');
  });

  it('comes back in metres, its pictures top row first', () => {
    const g = partGeometry(files.bin, (files.head as { parts: Record<string, BakedPart> }).parts.house!);
    expect([...g.attributes.position!.array]).toEqual([0, 0, 0, 2, 0, 0, 2, 2, 2]);
    expect([...g.attributes.uv!.array]).toEqual([0, 1, 1, 1, 1, 0]);
    expect([...g.attributes.room!.array]).toEqual([-1, 0, 1]);
  });
});

describe('the baked theme', () => {
  it('waits only for the state the first frame shows, then fetches the rest once', async () => {
    const theme = await load({ night: true, open: true });
    expect(loaded).toContain('set/house-dark-open.ktx2');
    expect(loaded.every((f) => f.includes('-dark'))).toBe(true);
    assembleScene(compileScene(loadModel(demo), theme.compile), theme);
    const changed = vi.fn();
    await theme.afterFirstFrame(changed);
    expect(changed).toHaveBeenCalled();
    // six for the house, three for each other baked part, none twice
    expect(new Set(loaded).size).toBe(6 + 3 * 6);
    expect(loaded).toHaveLength(new Set(loaded).size);
  });

  it("asks whether it is night by the set's own season: a snowless winter is winter", async () => {
    vi.stubGlobal('fetch', (url: string) => Promise.resolve(url.endsWith('.json') ? Response.json({ ...files.head, season: 'bare' }) : new Response(files.bin)));
    const night = vi.fn(() => false);
    await BakedTheme.load('set', { renderer: {} as WebGPURenderer, transcoder: 'basis/', first: { night, open: false } });
    expect(night.mock.calls).toEqual([['winter']]);
  });

  it('asks again for a picture lost after the first frame', async () => {
    const theme = await BakedTheme.load((f) => f, { renderer: {} as WebGPURenderer, transcoder: 'basis/', first: { night: () => false, open: false } });
    assembleScene(compileScene(loadModel(demo), theme.compile), theme);
    lost.add('house-dark.ktx2');
    vi.useFakeTimers();
    try {
      const done = theme.afterFirstFrame(() => undefined);
      await vi.advanceTimersByTimeAsync(6_000);
      await done;
    } finally {
      vi.useRealTimers();
    }
    expect(loaded.filter((f) => f === 'house-dark.ktx2')).toHaveLength(2);
  });

  it('asks a consumer for each address', async () => {
    const source = vi.fn((f: string) => Promise.resolve(`signed/${f}`));
    await BakedTheme.load(source, { renderer: {} as WebGPURenderer, transcoder: 'basis/', first: { night: () => false, open: false } });
    expect(source).toHaveBeenCalledWith('geo.json');
    expect(loaded).toContain('signed/house-day.ktx2');
  });

  it('draws its own parts and the lights, and nothing else of the compiled scene', async () => {
    const { scene } = await dressed();
    const drawn = meshes(scene).filter((m) => m.layers.isEnabled(0));
    expect(drawn.filter((m) => m.name.startsWith('baked ')).map((m) => m.name.slice(6)).sort()).toEqual([...NAMES, 'car-shade', 'lid-depth'].sort());
    expect(drawn.filter((m) => !m.name.startsWith('baked ')).every((m) => (m.userData.class as string).startsWith('glow'))).toBe(true);
    expect(scene.stats().shadowDraws).toBe(0);
  });

  it.each([[undefined, 'winter'], ['winter', 'winter'], ['bare', 'winter'], ['spring', 'summer'], ['summer', 'summer'], ['autumn', 'summer']] as const)('a set of %s goes with the scene in %s, and only winter, with its snow or without, has festive lights', async (season, scenes) => {
    vi.stubGlobal('fetch', (url: string) => Promise.resolve(url.endsWith('.json') ? Response.json({ ...files.head, season }) : new Response(files.bin)));
    const { theme, scene } = await dressed(), led = ROLES.indexOf('led');
    expect([theme.season, theme.snowless]).toEqual([scenes, season === 'bare']);
    scene.setSeason(theme.season);
    const lit: Mesh[] = [];
    scene.root.traverseVisible((o) => { if (o instanceof Mesh && o.layers.isEnabled(0) && (o.userData.class as string | undefined)?.startsWith('glow')) lit.push(o as Mesh); });
    // the lamps stay
    expect(lit.length).toBeGreaterThan(0);
    expect(lit.some((m) => m.geometry.attributes.role?.array.includes(led))).toBe(scenes === 'winter');
  });

  it('holds every light a hair off the surface it lies on, but not the LEDs, which would show through the roof', async () => {
    const { scene } = await dressed(), led = ROLES.indexOf('led');
    const lit = meshes(scene).filter((m) => m.layers.isEnabled(0) && (m.userData.class as string | undefined)?.startsWith('glow'));
    const leds = lit.filter((m) => m.geometry.attributes.role!.array.includes(led));
    expect(leds.length).toBeGreaterThan(0);
    for (const m of leds) expect(m.geometry.attributes.role!.array.every((r) => r === led)).toBe(true);
    for (const m of lit) expect((m.material as Material).polygonOffset).toBe(!leds.includes(m));
  });

  it("draws Tulevik's bulbs, strips and tub live, not the light they throw on the ground, which is in the pictures", async () => {
    const { scene } = await dressed(yard), at = (r: MaterialRole): number => ROLES.indexOf(r), peak = new Map<number, number>();
    const lit = meshes(scene).filter((m) => m.userData.group === 'future' && m.layers.isEnabled(0));
    expect(lit.length).toBeGreaterThan(0);
    for (const { geometry: g } of lit) g.attributes.role!.array.forEach((r, i) => peak.set(r, Math.max(peak.get(r) ?? 0, ...[0, 1, 2].map((k) => g.attributes.color!.array[i * 3 + k]!))));
    for (const r of ['glow', 'bulbHalo', 'tubGlow'] as const) expect(peak.get(at(r)), r).toBeGreaterThan(0);
    expect(peak.get(at('halo'))).toBe(0);
  });

  it("a neighbour in the set stands in a tap's way, the set's other parts do not", async () => {
    const parts = files.head as { parts: Record<string, BakedPart> };
    vi.stubGlobal('fetch', (url: string) => Promise.resolve(url.endsWith('.json') ? Response.json({ ...files.head, parts: { ...parts.parts, blocks: parts.parts.land } }) : new Response(files.bin)));
    const { scene } = await dressed();
    expect(meshes(scene).filter((m) => m.name.startsWith('baked ') && m.userData.class !== undefined).map((m) => m.name)).toEqual(['baked blocks']);
  });

  it('names the layers its set holds, none in a set that says nothing', async () => {
    expect((await load()).holds).toEqual([]);
    vi.stubGlobal('fetch', (url: string) => Promise.resolve(url.endsWith('.json') ? Response.json({ ...files.head, holds: ['future'] }) : new Response(files.bin)));
    expect((await load()).holds).toEqual(['future']);
  });

  it('fades the floor from where the bake expects it to', () => {
    const bake = readFileSync(new URL('../../../scripts/house3d_bake_light.py', import.meta.url), 'utf8');
    expect(Number(/^FADE = ([\d.]+)/m.exec(bake)?.[1])).toBe(FLOOR_FADE[0]);
  });

  it('answers a tap on a room and on the car from the scene it does not draw', async () => {
    const { scene, model } = await dressed();
    scene.setBandFade(0, 0);
    const i = model.rooms!.findIndex((r) => r.floor !== 'paving'), [x0, z0, x1, z1] = model.rooms![i]!.rects[0]!;
    expect(pickRoom(scene.root, down((x0 + x1) / 2, (z0 + z1) / 2))).toBe(i);
    const car = meshes(scene).filter((m) => m.userData.mover === 'car' && m.userData.class !== undefined);
    expect(car.length).toBeGreaterThan(0);
    const box = new Box3();
    for (const m of car) box.expandByObject(m);
    // straight down from just over the car, under the carport's roof; then from the yard, where there is none
    const at = box.getCenter(new Vector3()), over = down(at.x, at.z), aside = down(at.x, at.z);
    over.ray.origin.y = box.max.y + 0.05;
    aside.ray.origin.set(box.max.x + 30, box.max.y + 0.05, at.z);
    expect(carWins(scene.root, over, car)).toBe(true);
    expect(carWins(scene.root, aside, car)).toBe(false);
  });

  it('lifts the lid with the roof and leaves the house', async () => {
    const { scene } = await dressed(), part = (n: string): Mesh => meshes(scene).find((m) => m.name === `baked ${n}`)!;
    scene.setBandFade(0, 0);
    expect(part('lid').parent!.visible).toBe(false);
    expect(part('house').parent!.visible).toBe(true);
    expect(scene.fade(0).value).toBe(0);
  });

  it('moves the car with its mover and hides it with its group', async () => {
    const { scene } = await dressed(), car = meshes(scene).find((m) => m.name === 'baked car')!;
    expect(scene.setMover('car', new Matrix4().makeTranslation(3, 0, 0))).toBe(true);
    expect(car.matrix.elements[12]).toBe(3);
    scene.setGroup('car', false);
    expect(car.visible).toBe(false);
  });

  it('keeps every door its glow and lights a room by its own number', async () => {
    const { theme, compiled } = await dressed();
    expect(compiled.doors.length).toBeGreaterThan(0);
    for (const d of compiled.doors) expect(compiled.drivers).toContain(d.ref);
    theme.setRoomState(1, 0, 0, 0, 0.5);
    expect(theme.roomStates[1]!.w).toBe(0.5);
    expect(theme.roomStates[0]!.w).toBe(0);
  });

  it('refuses a house of several storeys', async () => {
    const theme = await load();
    expect(() => assembleScene(compileScene(loadModel(twostorey), theme.compile), theme)).toThrow('one-storey');
  });
});

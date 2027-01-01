// The baked theme (ADR-003) over the made-up house's small set in tests/pictures/baked-demo, made by
// scripts/house3d-bake-light.sh tests/house3d/fixture-demo.md tests/pictures/baked-demo --res 256 --samples 64 --trees off,
// and in baked-demo-summer the same with --season summer; baked-yard-summer is tests/house3d/baked-yard.md with
// --season summer --with future,surroundings
import { expect, test, type Page } from '@playwright/test';

type Point = { clone(): Point; set(x: number, y: number, z: number): Point; project(camera: unknown): { x: number; y: number } };
type Win = {
  __ready?: boolean;
  runtime: {
    events: string[];
    viewer: {
      camera: { position: Point };
      carScreen(): { x: number; y: number } | null;
      season(): string;
      setSeason(season: string): void;
      setMode(mode: 'roof' | 'open', instant: boolean): void;
      assembled: { stats(): { drawCalls: number; shadowDraws: number } };
      model: { rooms: { id: string; rects: [number, number, number, number][] }[]; future?: { items: { id: string; pos: [number, number] }[] } };
      layers(): { id: string; on: boolean }[];
      setLayer(id: string, on: boolean): void;
    };
  };
};

/** Where a point of the model (metres) is on the page. */
const screenOf = (page: Page, at: readonly [number, number, number]): Promise<{ x: number; y: number }> => page.evaluate((q) => {
  const { camera } = (window as unknown as Win).runtime.viewer, p = camera.position.clone().set(...q).project(camera);
  return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
}, at);

const YARD = 'fixture=baked-yard&baked=baked-yard/';

/** `moves` keeps the camera's flights, which the pictures land at once. */
async function open(page: Page, query: string, moves = false, theme = 'baked'): Promise<string[]> {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/runtime.html?theme=${theme}&forcewebgl=1&governor=0&instant=${moves ? 0 : 1}&panel=0&car=parked&${query}&fixture=fixture-demo`);
  await page.waitForFunction(() => (window as unknown as Win).__ready === true, null, { timeout: 60_000 });
  // the states not shown load after the first frame
  await page.waitForLoadState('networkidle');
  return errors;
}

for (const [name, query] of [
  ['day', 'sun=20'],
  ['night', 'sun=-9'],
  ['one-room-lit', 'sun=-9&level=0&warm=r1'],
  ['door-open', 'sun=20&level=0&door=1'],
  ['yard-day', `sun=20&${YARD}`],
  ['yard-night', `sun=-9&${YARD}`],
  ['yard-night-open', `sun=-9&level=0&${YARD}`],
] as const) {
  test(`baked picture ${name}`, async ({ page }) => {
    const errors = await open(page, query);
    await expect(page).toHaveScreenshot(`baked-${name}.png`);
    expect(errors, 'console errors').toEqual([]);
  });
}

for (const [name, query] of [['day', 'sun=20'], ['night', 'sun=-9']] as const) {
  test(`baked picture summer-${name}, with no festive lights whatever season is asked for`, async ({ page }) => {
    const errors = await open(page, `${query}&baked=baked-summer/&season=winter`);
    const season = (): Promise<string> => page.evaluate(() => (window as unknown as Win).runtime.viewer.season());
    expect(await season()).toBe('summer');
    await page.evaluate(() => { (window as unknown as Win).runtime.viewer.setSeason('winter'); });
    expect(await season()).toBe('summer');
    await expect(page).toHaveScreenshot(`baked-summer-${name}.png`);
    expect(errors, 'console errors').toEqual([]);
  });
}

test('what a set holds is on for good, and only its future items answer a tap', async ({ page }) => {
  const held = (): Promise<{ id: string; on: boolean }[]> => page.evaluate(() => (window as unknown as Win).runtime.viewer.layers().filter((l) => l.id === 'future' || l.id === 'surroundings'));
  await open(page, `sun=20&off=future&${YARD}`);
  const both = [{ id: 'future', on: true }, { id: 'surroundings', on: true }];
  expect(await held()).toEqual(both);
  const before = await page.screenshot();
  await page.evaluate(() => { const v = (window as unknown as Win).runtime.viewer; v.setLayer('future', false); v.setLayer('surroundings', false); });
  await frames(page);
  expect((await held()).every((l) => l.on)).toBe(true);
  expect((await page.screenshot()).equals(before), 'nothing leaves the picture').toBe(true);
  const [x, z] = await page.evaluate(() => (window as unknown as Win).runtime.viewer.model.future!.items.find((i) => i.id === 'woodstore')!.pos), store = await screenOf(page, [x, 0.8, z]);
  await page.mouse.click(store.x, store.y);
  expect(await page.evaluate(() => [...(window as unknown as Win).runtime.events])).toContain('feature:woodstore');

  // the plain set of a house whose model has both: neither is in the scene
  await open(page, 'sun=20');
  expect(await held()).toEqual([]);
});

test('the baked house lifts its roof and takes taps on the car and a room', async ({ page }) => {
  await open(page, 'sun=20');
  const events = () => page.evaluate(() => [...(window as unknown as Win).runtime.events]);
  const closed = await page.screenshot();
  await page.evaluate(() => (window as unknown as Win).runtime.viewer.setMode('open', true));
  await page.waitForTimeout(500);
  expect((await page.screenshot()).equals(closed), 'the roof is off').toBe(false);

  // with the roof on, the carport covers the car's middle in every theme
  const car = await page.evaluate(() => (window as unknown as Win).runtime.viewer.carScreen());
  await page.mouse.click(car!.x, car!.y);
  expect(await events()).toContain('car');

  const room = await page.evaluate(() => {
    const { viewer: v } = (window as unknown as Win).runtime, r = v.model.rooms[0]!, [x0, z0, x1, z1] = r.rects[0]!;
    const p = v.camera.position.clone().set((x0 + x1) / 2, 0.02, (z0 + z1) / 2).project(v.camera);
    return { id: r.id, x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
  });
  await page.mouse.click(room.x, room.y);
  expect(await events()).toContain(`room:${room.id}`);
});

/** 400 ms and at least four frames: a software GPU may take longer than that for one. */
const frames = (page: Page): Promise<unknown> => page.evaluate(async () => { await new Promise((r) => setTimeout(r, 400)); for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame); });

test('a flight frames the house beside a panel, taps land, a resize on the way and a turn back are followed, and the trail shows with the roof off', async ({ page }) => {
  const errors = await open(page, 'sun=-8');
  await page.setViewportSize({ width: 1280, height: 800 });
  type Fly = { flyTo(t: unknown, o?: unknown): void; setInset(i: unknown): void; setTrail(p: unknown): void };
  const at = (): Promise<{ x: number; y: number }> => page.evaluate(() => {
    const { viewer: v } = (window as unknown as Win).runtime, xs = v.model.rooms.flatMap((r) => r.rects.flatMap((q) => [q[0], q[2]])), zs = v.model.rooms.flatMap((r) => r.rects.flatMap((q) => [q[1], q[3]]));
    const p = v.camera.position.clone().set((Math.min(...xs) + Math.max(...xs)) / 2, 0, (Math.min(...zs) + Math.max(...zs)) / 2).project(v.camera);
    return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
  });
  const settle = async (): Promise<{ x: number; y: number }> => { let a = await at(); for (;;) { await frames(page); const b = await at(); if (Math.hypot(a.x - b.x, a.y - b.y) < 0.2) return b; a = b; } };
  await page.evaluate(() => { const v = (window as unknown as Win).runtime.viewer as unknown as Fly & { setMode(m: string, i: boolean): void }; v.setMode('open', true); v.flyTo({ azimuth: 20, elevation: 60 }, { inset: { right: 500 } }); });
  await page.waitForTimeout(120);
  // the window changes while it flies: it lands where the place is now
  await page.setViewportSize({ width: 1100, height: 700 });
  const side = await settle();
  expect(Math.abs(side.x - 300), 'in the middle of what the panel leaves').toBeLessThan(90);

  const room = await page.evaluate(() => {
    const { viewer: v } = (window as unknown as Win).runtime, r = v.model.rooms[0]!, [x0, z0, x1, z1] = r.rects[0]!;
    const p = v.camera.position.clone().set((x0 + x1) / 2, 0.02, (z0 + z1) / 2).project(v.camera);
    return { id: r.id, x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
  });
  await page.mouse.click(room.x, room.y);
  expect(await page.evaluate(() => [...(window as unknown as Win).runtime.events])).toContain(`room:${room.id}`);

  await page.evaluate(() => { const v = (window as unknown as Win).runtime.viewer, a = v.model.rooms[0]!.rects[0]!, b = v.model.rooms.at(-1)!.rects[0]!; (v as unknown as Fly).setTrail([[(a[0] + a[2]) / 2, 0, (a[1] + a[3]) / 2], [(b[0] + b[2]) / 2, 0, (b[1] + b[3]) / 2]]); });
  await expect(page.locator('.h3d-trail')).toBeVisible();
  const dot = (await page.locator('.h3d-trail circle').getAttribute('cx'))!;
  expect(Number(dot)).toBeGreaterThan(0);

  // home again, sent off and called back on the way
  await page.evaluate(() => { const v = (window as unknown as Win).runtime.viewer as unknown as Fly; v.flyTo('home', { inset: {} }); });
  await page.waitForTimeout(100);
  await page.evaluate(() => { const v = (window as unknown as Win).runtime.viewer as unknown as Fly; v.flyTo({ azimuth: 200, elevation: 30 }); });
  await page.waitForTimeout(100);
  await page.evaluate(() => { const v = (window as unknown as Win).runtime.viewer as unknown as Fly & { setMode(m: string, i: boolean): void }; v.setMode('roof', true); v.flyTo('home'); });
  await settle();
  const [now, home] = await page.evaluate(() => { const v = (window as unknown as Win).runtime.viewer as unknown as { view(): { position: number[] }; homeCamera(): { position: number[] } }; return [v.view().position, v.homeCamera().position]; });
  expect(Math.hypot(...now.map((x, i) => x - home[i]!))).toBeLessThan(0.05);
  await expect(page.locator('.h3d-trail')).toBeHidden();
  expect(errors, 'console errors').toEqual([]);
});

test('a room is framed in what a sheet leaves free, a tap keeps the view at its place, a drag keeps it where the finger left it, and nothing is left behind', async ({ page }) => {
  const errors = await open(page, 'sun=20');
  type Api = { flyTo(t: unknown, o?: unknown): void; setInset(i: unknown): void; focusRoom(id: string | null): void; setMode(m: string, i: boolean): void; dispose(): void; view(): { position: number[]; target: number[] } };
  // the page's own copy of each call, by name: a function cannot cross into the page
  const run = (...calls: [keyof Api, ...unknown[]][]): Promise<unknown> => page.evaluate((list) => {
    const v = (window as unknown as Win).runtime.viewer as unknown as Record<string, (...a: unknown[]) => unknown>;
    return list.map(([name, ...args]) => v[name]!(...args)).at(-1);
  }, calls as [string, ...unknown[]][]);
  const pos = async (): Promise<number[]> => ((await run(['view'])) as { position: number[] }).position;
  const settle = async (): Promise<number[]> => { let a = await pos(); for (;;) { await frames(page); const b = await pos(); if (Math.hypot(...a.map((x, i) => x - b[i]!)) < 0.02) return b; a = b; } };
  const off = (a: number[], b: number[]): number => Math.hypot(...a.map((x, i) => x - b[i]!));
  const { width, height } = page.viewportSize()!;
  const room = await page.evaluate(() => { const r = (window as unknown as Win).runtime.viewer.model.rooms[0]!; return { id: r.id, rect: r.rects[0]! }; });
  const middle = (): Promise<{ x: number; y: number }> => page.evaluate(([x0, z0, x1, z1]) => {
    const { viewer: v } = (window as unknown as Win).runtime, p = v.camera.position.clone().set((x0 + x1) / 2, 0, (z0 + z1) / 2).project(v.camera);
    return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
  }, room.rect);

  // the room and the sheet that comes with it, in one go
  await run(['setMode', 'open', true], ['focusRoom', room.id], ['setInset', { bottom: 300 }]);
  await settle();
  const m = await middle();
  expect(Math.abs(m.x - width / 2)).toBeLessThan(60);
  expect(Math.abs(m.y - (height - 300) / 2)).toBeLessThan(60);

  // a tap is no move: the place is framed again for a wider panel
  await run(['flyTo', 'home', { inset: {} }]);
  const wide = await settle();
  await page.mouse.click(5, 5);
  await run(['setInset', { right: 500 }]);
  expect(off(await settle(), wide), 'further off beside the panel').toBeGreaterThan(5);

  // a drag is: the camera stays
  await page.mouse.move(200, 200);
  await page.mouse.down();
  await page.mouse.move(320, 220, { steps: 6 });
  await page.mouse.up();
  const left = await settle();
  await run(['setInset', {}]);
  expect(off(await settle(), left)).toBeLessThan(0.05);

  await run(['dispose']);
  expect(await page.locator('.h3d-overlay, .h3d-trail').count()).toBe(0);
  expect(errors, 'console errors').toEqual([]);
});

// a small picture: on a software GPU a flight takes as many frames as anywhere, and each its time
const SMALL = { width: 480, height: 320 }, NARROW = { width: 260, height: 320 }, SIDE = { azimuth: 200, elevation: 30 };
type Api = { flyTo(t: unknown, o?: unknown): void; view(): { position: number[] }; homeCamera(): { position: number[] } };
const fly = (page: Page, to: unknown): Promise<void> => page.evaluate((t) => ((window as unknown as Win).runtime.viewer as unknown as Api).flyTo(t), to);
const pos = (page: Page): Promise<number[]> => page.evaluate(() => ((window as unknown as Win).runtime.viewer as unknown as Api).view().position);
const home = (page: Page): Promise<number[]> => page.evaluate(() => ((window as unknown as Win).runtime.viewer as unknown as Api).homeCamera().position);
const off = (a: number[], b: number[]): number => Math.hypot(...a.map((x, i) => x - b[i]!));
const rests = async (page: Page): Promise<number[]> => { let a = await pos(page); for (;;) { await frames(page); const b = await pos(page); if (off(a, b) < 0.02) return b; a = b; } };
/** Waits until the camera has left `from`, and says where it is. */
const leaves = async (page: Page, from: number[]): Promise<number[]> => { let p = from; await expect.poll(async () => off((p = await pos(page)), from)).toBeGreaterThan(0.3); return p; };

test('with reduced motion a flight lands at once', async ({ page }) => {
  await open(page, 'sun=20');
  const start = await pos(page);
  await fly(page, SIDE);
  const there = await pos(page);
  expect(off(there, start)).toBeGreaterThan(1);
  await frames(page);
  expect(off(await pos(page), there)).toBeLessThan(0.05);
});

test('a flight under way lands where its place is at a new size', async ({ page }) => {
  // the runner's software GPU is five times slower than a laptop's
  test.slow();
  // where that is, without a flight
  await open(page, 'sun=20');
  await page.setViewportSize(SMALL);
  await fly(page, SIDE);
  const wide = await rests(page);
  await page.setViewportSize(NARROW);
  const narrow = await rests(page);
  expect(off(narrow, wide)).toBeGreaterThan(1);

  const errors = await open(page, 'sun=20', true);
  await page.setViewportSize(SMALL);
  const start = await rests(page);
  await fly(page, SIDE);
  expect(off(await leaves(page, start), wide), 'still on its way').toBeGreaterThan(0.3);
  await page.setViewportSize(NARROW);
  expect(off(await rests(page), narrow)).toBeLessThan(0.1);
  expect(errors, 'console errors').toEqual([]);
});

test('a flight is called back on its way, and stops where a finger takes it', async ({ page }) => {
  // the runner's software GPU is five times slower than a laptop's
  test.slow();
  await open(page, 'sun=20', true);
  await page.setViewportSize(SMALL);
  const start = await rests(page);
  await fly(page, SIDE);
  await leaves(page, start);
  await fly(page, 'home');
  expect(off(await rests(page), start)).toBeLessThan(0.1);

  await fly(page, SIDE);
  await leaves(page, start);
  await page.mouse.move(240, 160);
  await page.mouse.down();
  await page.mouse.move(246, 162);
  await page.mouse.up();
  const left = await rests(page);
  expect(off(left, await home(page)), 'not back').toBeGreaterThan(0.2);
  await fly(page, SIDE);
  expect(off(await rests(page), left), 'not there either').toBeGreaterThan(1);
});

for (const theme of ['baked', 'photo', 'real', 'simple']) {
  test(`a lifted roof fades in ${theme}: almost gone, it hides next to nothing`, async ({ page }) => {
    await open(page, 'sun=20', false, theme);
    type Scene = { setBandFade(band: number, fade: number): void };
    // the levels write a fade only as it changes, so one set here stays
    const at = async (fade: number): Promise<string> => {
      await page.evaluate((f) => { const v = (window as unknown as Win).runtime.viewer as unknown as { assembled: Scene; setInset(i: unknown): void; setMode(m: string, i: boolean): void }; if (f === 0) v.setMode('open', true); v.assembled.setBandFade(0, f); v.setInset({ top: f }); }, fade);
      await frames(page);
      return (await page.screenshot()).toString('base64');
    };
    const gone = await at(0), nearly = await at(0.03);
    // how many of a hundred pixels differ plainly
    const differ = await page.evaluate(async ([a, b]) => {
      const read = async (src: string): Promise<Uint8ClampedArray> => { const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${src}`)).blob()), c = new OffscreenCanvas(i.width, i.height).getContext('2d')!; c.drawImage(i, 0, 0); return c.getImageData(0, 0, i.width, i.height).data; };
      const [p, q] = [await read(a!), await read(b!)];
      let n = 0;
      for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i]! - q[i]!) + Math.abs(p[i + 1]! - q[i + 1]!) + Math.abs(p[i + 2]! - q[i + 2]!) > 60) n++;
      return (n / (p.length / 4)) * 100;
    }, [gone, nearly]);
    // Foto and Päris fade each surface of the roof by itself, so a thin white veil is left of it; opaque it differs by over 20
    expect(differ).toBeLessThan(theme === 'baked' ? 1 : 4);
  });
}

test('the lamps under the baked roof come through it as it goes', async ({ page }) => {
  await open(page, 'sun=-9');
  // the pergola's lights and the lamps in the rooms: how many pixels are bright and warm
  const warm = async (fade: number): Promise<number> => {
    await page.evaluate((f) => { const v = (window as unknown as Win).runtime.viewer as unknown as { assembled: { setBandFade(b: number, f: number): void }; setInset(i: unknown): void; setMode(m: string, i: boolean): void }; if (f === 0) v.setMode('open', true); v.assembled.setBandFade(0, f); v.setInset({ top: f }); }, fade);
    await frames(page);
    const shot = (await page.screenshot()).toString('base64');
    return page.evaluate(async (src) => {
      const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${src}`)).blob()), c = new OffscreenCanvas(i.width, i.height).getContext('2d')!;
      c.drawImage(i, 0, 0);
      const d = c.getImageData(0, 0, i.width, i.height).data;
      let n = 0;
      for (let k = 0; k < d.length; k += 4) if (d[k]! > 150 && d[k]! > d[k + 2]! + 30) n++;
      return n;
    }, shot);
  };
  const gone = await warm(0);
  expect(gone).toBeGreaterThan(50);
  expect(await warm(0.03)).toBeGreaterThan(gone * 0.9);
});

// the camera's near plane follows how far the scene is, a frame at a time; a picture taken before that frame must not be cut off by the old place's
test('a picture taken right after the camera came close is whole', async ({ page }) => {
  await open(page, 'sun=40');
  const [now, settled] = await page.evaluate(async () => {
    interface View { camera: { near: number; position: { sub: (t: unknown) => { multiplyScalar: (k: number) => { add: (t: unknown) => void } } } }; controls: { target: unknown; update: () => void }; invalidate: () => void; snapshot: (w: number) => string | null }
    const v = (window as unknown as { runtime: { viewer: View } }).runtime.viewer;
    v.camera.position.sub(v.controls.target).multiplyScalar(0.12).add(v.controls.target);
    v.controls.update();
    const first = v.snapshot(400);
    await new Promise((r) => setTimeout(r, 600));
    return [first, v.snapshot(400)];
  });
  expect(now).not.toBeNull();
  expect(now === settled).toBe(true);
});

// two faces in one plane take turns as the view moves. Here the view stands still and the near plane moves, which changes nothing else:
// a pixel that differs is one the depth cannot settle. A real house shows it at its windows, the made-up one at its own joints
for (const [name, query] of [['the made-up house', 'sun=40'], ['the yard', `sun=40&${YARD}`]] as const) {
  for (const mode of ['roof', 'open'] as const) {
    test(`nothing flickers on ${name} from any side, ${mode}`, async ({ page }) => {
      await open(page, query);
      const most = await page.evaluate(async (m) => {
        interface V { clone(): V; set(x: number, y: number, z: number): V; x: number; y: number; z: number }
        interface View { scene: unknown; camera: { near: number; position: V; updateProjectionMatrix(): void }; controls: { target: V; update(): void }; renderer: { domElement: HTMLCanvasElement; render(s: unknown, c: unknown): void }; invalidate(): void; setMode(m: string, instant: boolean): void }
        const v = (window as unknown as { runtime: { viewer: View } }).runtime.viewer, { camera, controls, renderer } = v, t = controls.target, from = camera.position.clone();
        const { width, height } = renderer.domElement, g = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
        v.setMode(m, true);
        const drawn = (near: number): Uint8ClampedArray => {
          camera.near = near;
          camera.updateProjectionMatrix();
          renderer.render(v.scene, camera);
          g.drawImage(renderer.domElement, 0, 0);
          return g.getImageData(0, 0, width, height).data;
        };
        let worst = 0;
        for (const turn of [0, 1.6, 3.2, 4.8]) {
          const x = from.x - t.x, z = from.z - t.z, s = Math.sin(turn), c = Math.cos(turn), k = 0.3;
          camera.position.set(t.x + (x * c + z * s) * k, t.y + (from.y - t.y) * k, t.z + (z * c - x * s) * k);
          controls.update();
          v.invalidate();
          await new Promise((r) => setTimeout(r, 300));
          for (let k = 0; k < 2; k++) await new Promise((r) => requestAnimationFrame(r));
          const own = camera.near, a = drawn(own), others = [1.13, 0.87].map((f) => drawn(own * f));
          camera.near = own;
          camera.updateProjectionMatrix();
          // a pixel among others: an edge or a twig moves by one alone, a face shows as a patch
          const off = Uint8Array.from({ length: width * height }, (_, p) => +others.some((b) => Math.abs(a[p * 4]! - b[p * 4]!) + Math.abs(a[p * 4 + 1]! - b[p * 4 + 1]!) + Math.abs(a[p * 4 + 2]! - b[p * 4 + 2]!) > 45));
          const around = [-1, 1, -width, width, -width - 1, -width + 1, width - 1, width + 1], n = off.reduce((sum, on, p) => sum + +(on === 1 && around.filter((d) => off[p + d]).length >= 4), 0);
          worst = Math.max(worst, n);
        }
        return worst;
      }, mode);
      expect(most).toBeLessThan(10);
    });
  }
}

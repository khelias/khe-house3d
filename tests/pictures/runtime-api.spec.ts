// The runtime viewer's API in a browser (dev/runtime.html through WebGL2 on SwiftShader): the parts that need a DOM and a canvas:
// snapshot, setPicture, focusRoom, the tap callbacks, the markers layer, the sun and time, ao and bake ignored, and the
// no-graphics stub. The pure parts (the sun's direction, the home camera against v1) are Vitest's (src/runtime/__tests__/v1-view.test.ts).
import { expect, test, type Page } from '@playwright/test';
import { sunPosition } from '../../src/core/sun.js';

const DESKTOP = { width: 1280, height: 800 };
type V = {
  snapshot(w: number): string | null; setPicture(u: string | null): Promise<boolean>; focusRoom(id: string | null): void; view(): { target: number[] };
  setLayer(id: string, on: boolean): void; layers(): { id: string; on: boolean }[]; setMode(m: string, instant?: boolean): void; mode(): string; level(): number | null; storeys(): { index: number; name: string }[];
  setSun(p: unknown): void; sun(): { alt: number; dir: number[]; time: Date } | null; setSunAltitude(a: number): void; setTime(t: Date | null): void; time(): Date; reset(): void; homeCamera(): { position: number[]; target: number[]; fov: number; aspect: number } | null;
  failed: boolean; busy(): boolean; setMarkers(l: unknown[]): void; model: { rooms: { id: string; rects: number[][] }[] };
};
type Win = { __ready?: boolean; runtime: { viewer: V | null; events: string[] } };

async function open(page: Page, query = '', size = DESKTOP): Promise<string[]> {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize(size);
  // the query first: the page reads a key's first value, so the test's own wins
  await page.goto(`/runtime.html?${query}&theme=real&fixture=fixture-demo&forcewebgl=1&governor=0&instant=1&panel=0&season=summer`);
  await page.waitForFunction(() => (window as unknown as Win).__ready === true, null, { timeout: 60_000 });
  return errors;
}
const call = <T, A = undefined>(page: Page, f: (v: V, arg: A) => T | Promise<T>, arg?: A): Promise<T> => page.evaluate<T>(`(${f.toString()})(window.runtime.viewer, ${JSON.stringify(arg ?? null)})`);
const events = (page: Page): Promise<string[]> => page.evaluate(() => [...(window as unknown as Win).runtime.events]);

test('snapshot is a PNG of the scene, not blank', async ({ page }) => {
  const errors = await open(page);
  const png = await call(page, (v) => v.snapshot(400));
  expect(png?.startsWith('data:image/png;base64,')).toBe(true);
  const distinct = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src as string;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height).data;
    const seen = new Set<number>();
    for (let i = 0; i < px.length; i += 4) seen.add(((px[i]! >> 4) << 8) | ((px[i + 1]! >> 4) << 4) | (px[i + 2]! >> 4));
    return { w: img.width, colours: seen.size };
  }, png);
  expect(distinct.w).toBeLessThanOrEqual(400);
  expect(distinct.colours, 'a drawn house has many colours').toBeGreaterThan(30);
  expect(errors).toEqual([]);
});

test('setPicture shows a picture over the scene and takes it away', async ({ page }) => {
  await open(page);
  const png = (await call(page, (v) => v.snapshot(300)))!;
  expect(await page.evaluate(async (u) => (window as unknown as Win).runtime.viewer!.setPicture(u), png)).toBe(true);
  await expect(page.locator('img.h3d-picture.on')).toHaveCount(1);
  expect(await page.evaluate(async () => (window as unknown as Win).runtime.viewer!.setPicture(null))).toBe(true);
  await expect(page.locator('img.h3d-picture')).toHaveCount(0, { timeout: 5000 });
  // a picture that does not load resolves false and leaves none behind
  expect(await page.evaluate(async () => (window as unknown as Win).runtime.viewer!.setPicture('data:image/png;base64,AAAA'))).toBe(false);
  await expect(page.locator('img.h3d-picture')).toHaveCount(0, { timeout: 5000 });
});

test('focusRoom moves the camera in on the room and selects it; null keeps the camera', async ({ page }) => {
  await open(page, 'level=0');
  const room = await call(page, (v) => { const r = v.model.rooms.find((x) => x.rects.length)!; return { id: r.id, c: [(r.rects[0]![0]! + r.rects[0]![2]!) / 2, (r.rects[0]![1]! + r.rects[0]![3]!) / 2] }; });
  const before = await call(page, (v) => v.view().target);
  await call(page, (v, id) => v.focusRoom(id), room.id);
  await page.waitForTimeout(900);
  const after = await call(page, (v) => v.view().target);
  expect(Math.hypot(after[0]! - room.c[0]!, after[2]! - room.c[1]!), 'looks at the room').toBeLessThan(Math.hypot(before[0]! - room.c[0]!, before[2]! - room.c[1]!) + 1e-6);
  expect(Math.hypot(after[0]! - room.c[0]!, after[2]! - room.c[1]!)).toBeLessThan(1.5);
  await call(page, (v) => v.focusRoom(null));
  const kept = await call(page, (v) => v.view().target);
  expect(kept).toEqual(after);
  const home = await call(page, (v) => { v.reset(); return v.homeCamera()!.target; });
  await page.waitForTimeout(200);
  expect((await call(page, (v) => v.view().target)).map((x) => +x.toFixed(3))).toEqual(home.map((x) => +x.toFixed(3)));
});

test('a tap on empty space calls onRoom(null); a mode change calls onMode', async ({ page }) => {
  await open(page);
  await page.mouse.click(8, 8);
  expect(await events(page)).toContain('room:null');
  await call(page, (v) => v.setMode('open', true));
  expect((await events(page)).some((e) => e.startsWith('mode:open:'))).toBe(true);
  expect(await call(page, (v) => v.mode())).toBe('open');
  expect(await call(page, (v) => v.level())).not.toBeNull();
  expect((await call(page, (v) => v.storeys())).length).toBeGreaterThan(0);
});

test('the markers layer hides the markers, and is listed', async ({ page }) => {
  await open(page, 'markers=1&level=0');
  expect((await call(page, (v) => v.layers())).find((l) => l.id === 'markers')?.on).toBe(true);
  const shown = () => page.locator('.h3d-marker').evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent !== null && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden').length);
  await expect.poll(shown).toBeGreaterThan(0);
  const all = await shown();
  await call(page, (v) => v.setLayer('markers', false));
  // an alert marker stays (v1: a door left open must be seen); the others go
  await expect.poll(shown).toBe(1);
  await call(page, (v) => v.setLayer('markers', true));
  await expect.poll(shown).toBe(all);
});

test('setSun with a place gives the real sun at the fixed time, setSunAltitude drops the place', async ({ page }) => {
  await open(page);
  const place = { lat: 58.4, lon: 24.9, bearing: 214.3 }, at = new Date('2026-06-21T12:00:00Z');
  await page.evaluate(([p, t]) => { const v = (window as unknown as Win).runtime.viewer!; v.setTime(new Date(t as string)); v.setSun(p); }, [place, at.toISOString()]);
  const sun = await call(page, (v) => v.sun());
  expect(sun!.alt).toBeCloseTo(sunPosition(at, place.lat, place.lon).altitude, 9);
  expect(await call(page, (v) => v.time().toISOString())).toBe(at.toISOString());
  await call(page, (v) => v.setSunAltitude(10));
  expect(await call(page, (v) => v.sun())).toBeNull();
  await call(page, (v) => v.setTime(null));
  expect(Math.abs((await call(page, (v) => v.time().getTime())) - Date.now())).toBeLessThan(60_000);
});

test('ao and bake are accepted and change nothing', async ({ page, browser }) => {
  await open(page);
  const plain = await call(page, (v) => v.snapshot(300));
  const other = await browser.newPage();
  await open(other, 'legacy=1');
  const legacy = await call(other, (v) => v.snapshot(300));
  expect(legacy).toBe(plain);
  await other.close();
});

test('with neither WebGPU nor WebGL2 the viewer is the failed stub with the message', async ({ page }) => {
  await page.addInitScript(() => {
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind === 'webgl2' || kind === 'webgl' || kind === 'webgpu' ? null : (orig as (...a: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(navigator, 'gpu', { value: undefined, configurable: true });
  });
  await page.setViewportSize(DESKTOP);
  await page.goto('/runtime.html?theme=real&fixture=fixture-demo&forcewebgl=1&panel=0');
  await expect(page.locator('.h3d-fallback')).toContainText('WebGL');
  expect(await page.evaluate(() => (window as unknown as Win).runtime.viewer)).toBeNull();
  // the failed start reports 1 once, and the first frame never comes; on a slow machine the start has time for a guess before it
  const told = await page.evaluate(() => (window as unknown as { runtime: { progress: string[] } }).runtime.progress);
  expect(told.filter((p) => !p.startsWith('p:0.'))).toEqual(['p:1']);
  expect(told.at(-1)).toBe('p:1');
});

// the marker overlay's hit rectangles, seen in a browser: a tap on a marker's own rectangle is a marker tap, not a room's or nothing's
test('a tap on a marker takes its rectangle', async ({ page }) => {
  await open(page, 'markers=1&level=0');
  const marker = page.locator('.h3d-marker').first();
  await expect(marker).toBeVisible();
  const box = (await marker.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  expect((await events(page)).some((e) => e.startsWith('marker:'))).toBe(true);
  // and a tap on bare sky is not one
  const before = (await events(page)).filter((e) => e.startsWith('marker:')).length;
  await page.mouse.click(8, 8);
  expect((await events(page)).filter((e) => e.startsWith('marker:')).length).toBe(before);
});

test('onProgress rises to 1 just before the first frame, on the studio stage and in Foto', async ({ page }) => {
  test.setTimeout(240_000);
  for (const query of ['theme=real&stage=studio', 'theme=photo']) {
    // `open` fixes the theme to Päris, so the page is opened here
    await page.setViewportSize(DESKTOP);
    await page.goto(`/runtime.html?fixture=fixture-demo&forcewebgl=1&governor=0&instant=1&panel=0&season=summer&${query}`);
    await page.waitForFunction(() => (window as unknown as Win).__ready === true, null, { timeout: 90_000 });
    const order = await page.evaluate(() => [...(window as unknown as { runtime: { progress: string[] } }).runtime.progress]);
    const values = order.filter((e) => e.startsWith('p:')).map((e) => Number(e.slice(2)));
    expect(values.length, query).toBeGreaterThan(3);
    for (let i = 1; i < values.length; i++) expect(values[i]!, query).toBeGreaterThan(values[i - 1]!);
    expect(values.at(-1), query).toBe(1);
    expect(values.filter((v) => v === 1), query).toHaveLength(1);
    // the 1 is the last report and comes just before the first frame, which is the last entry
    expect(order.at(-2), query).toBe('p:1');
    expect(order.at(-1), query).toBe('first');
    expect(order.filter((e) => e === 'first'), query).toHaveLength(1);
  }
});

test('a mount that throws reports nothing afterwards, though its files still settle, and leaves no canvas', async ({ page }) => {
  // the pictures fail at once, which throws; the geometry comes after it and settles into the thrown mount
  let late = false;
  const threw = page.waitForEvent('pageerror', { timeout: 90_000 });
  await page.route('**/baked/*.ktx2', (route) => route.abort());
  await page.route('**/baked/geo.bin', async (route) => {
    await threw;
    await route.continue();
    late = true;
  });
  await page.goto('/runtime.html?theme=baked&fixture=fixture-demo&forcewebgl=1&governor=0&instant=1&panel=0&season=winter');
  await threw;
  const progress = (): Promise<string[]> => page.evaluate(() => [...(window as unknown as { runtime: { progress: string[] } }).runtime.progress]);
  const order = await progress();
  expect(order.length, 'it threw after the first reports').toBeGreaterThan(0);
  await expect.poll(() => late).toBe(true);
  await page.waitForTimeout(1000);
  expect(await progress()).toEqual(order);
  expect(order).not.toContain('p:1');
  await expect(page.locator('canvas')).toHaveCount(0);
});

// A house of two storeys names the rooms of the storey seen from inside, and below it only those it does not cover.
test('room names show on their own storey only', async ({ page }) => {
  const names = (): Promise<string[]> =>
    page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.h3d-label')].filter((l) => l.style.display !== 'none').map((l) => l.textContent ?? '').sort());
  const ground = ['Elutuba', 'Garaaž', 'Tuulekoda'], upper = ['Lastetuba', 'Magamistuba'], beside = ['Garaaž', 'Tuulekoda'];
  const cases: [number, string[], string[]][] = [[0, ground, upper], [1, [...upper, ...beside], ['Elutuba']]];
  for (const [level, own, other] of cases) {
    const errors = await open(page, `fixture=fixture-twostorey&level=${level}`);
    await expect.poll(names).not.toEqual([]);
    const shown = await names();
    expect(shown.every((n) => own.includes(n)), `level ${level}: ${shown.join(', ')}`).toBe(true);
    expect(shown.some((n) => other.includes(n))).toBe(false);
    if (level === 1) expect(shown, 'the garage and porch have no storey over them').toEqual(expect.arrayContaining(beside));
    expect(errors).toEqual([]);
  }
});

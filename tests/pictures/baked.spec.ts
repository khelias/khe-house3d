// The baked theme (ADR-003) over the made-up house's small set in tests/pictures/baked-demo, made by
// scripts/house3d-bake-light.sh tests/house3d/fixture-demo.md tests/pictures/baked-demo --res 256 --samples 64 --trees off
import { expect, test, type Page } from '@playwright/test';

type Point = { clone(): Point; set(x: number, y: number, z: number): Point; project(camera: unknown): { x: number; y: number } };
type Win = {
  __ready?: boolean;
  runtime: {
    events: string[];
    viewer: {
      camera: { position: Point };
      carScreen(): { x: number; y: number } | null;
      setMode(mode: 'roof' | 'open', instant: boolean): void;
      assembled: { stats(): { drawCalls: number; shadowDraws: number } };
      model: { rooms: { id: string; rects: [number, number, number, number][] }[] };
    };
  };
};

async function open(page: Page, query: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/runtime.html?theme=baked&fixture=fixture-demo&forcewebgl=1&governor=0&instant=1&panel=0&car=parked&${query}`);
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
] as const) {
  test(`baked picture ${name}`, async ({ page }) => {
    const errors = await open(page, query);
    await expect(page).toHaveScreenshot(`baked-${name}.png`);
    expect(errors, 'console errors').toEqual([]);
  });
}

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

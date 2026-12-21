// Picture tests: fixed frames of the fixtures in each theme (dev/pictures.ts), compared with
// baselines in __snapshots__/.
import { expect, test, type Page } from '@playwright/test';

const PHONE = { width: 390, height: 844 }, DESKTOP = { width: 1280, height: 800 };
const THEMES = ['simple', 'real'] as const;

interface Stats {
  theme: { drawCalls: number; materials: number; shadowDraws: number; triangles: number };
  info: object;
}
type Win = { __ready?: boolean; __error?: string; __stats?: Stats; __tileMean?: [number, number, number] };

// A test in a browser of its own, for a page that is still compiling Foto's shaders or drawing snow when it closes: in a shared
// browser SwiftShader finishes that work first, and on the runner the next test's page timed out behind it.
const alone = test.extend({
  context: async ({ playwright, launchOptions, contextOptions, baseURL, viewport, deviceScaleFactor }, use) => {
    const browser = await playwright.chromium.launch(launchOptions);
    await use(await browser.newContext({ ...contextOptions, baseURL: baseURL!, viewport, deviceScaleFactor: deviceScaleFactor! }));
    await browser.close();
  },
});

/** Opens the page and waits for its frame; returns the console errors seen. */
async function open(page: Page, query: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/pictures.html?${query}`);
  await page.waitForFunction(() => (window as Win).__ready === true || (window as Win).__error !== undefined, null, { timeout: 60_000 });
  const failed = await page.evaluate(() => (window as Win).__error);
  expect(failed, 'page error').toBeUndefined();
  return errors;
}

const shots: { name: string; fixture: string; viewport: { width: number; height: number }; fade?: number; view?: string }[] = [
  { name: 'demo-phone', fixture: 'fixture-demo', viewport: PHONE },
  { name: 'demo-desktop', fixture: 'fixture-demo', viewport: DESKTOP },
  { name: 'model-desktop', fixture: 'fixture-model', viewport: DESKTOP },
  // the low roofs beside the roof step: the wall caps once z-fought with a shed roof's drawn surface here
  { name: 'model-annex', fixture: 'fixture-model', viewport: DESKTOP, view: 'annex' },
  { name: 'twostorey-desktop', fixture: 'fixture-twostorey', viewport: DESKTOP },
  { name: 'storeys-desktop', fixture: 'fixture-storeys', viewport: DESKTOP },
  { name: 'demo-desktop-fade-half', fixture: 'fixture-demo', viewport: DESKTOP, fade: 0.5 },
  { name: 'demo-desktop-fade-off', fixture: 'fixture-demo', viewport: DESKTOP, fade: 0 },
  // a lifted storey shows the section caps of its cut walls
  { name: 'storeys-desktop-fade-off', fixture: 'fixture-storeys', viewport: DESKTOP, fade: 0 },
];

// The octagon tub up close at night: its blue light on the water and the walls, which once came out in the lamps' warm yellow.
test('real picture tub-night', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  const errors = await open(page, 'theme=real&fixture=fixture-demo&view=tub&tub=octagon&sun=-8');
  await expect(page).toHaveScreenshot('real-tub-night.png');
  expect(errors, 'console errors').toEqual([]);
});

// Night (the sun 8 degrees under the horizon): the moon, the night sky and hemisphere. Through WebGL2 there are no real
// lights, so the glows (outdoor lamps, fixtures, pergola, tub) are the night look.
for (const theme of THEMES) {
  test(`${theme} picture demo-desktop-night`, async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const errors = await open(page, `theme=${theme}&fixture=fixture-demo&view=iso&sun=-8`);
    await expect(page).toHaveScreenshot(`${theme}-demo-desktop-night.png`);
    expect(errors, 'console errors').toEqual([]);
  });
}

for (const theme of THEMES) {
  test.describe(theme, () => {
    for (const s of shots) {
      test(`picture ${s.name}`, async ({ page }) => {
        await page.setViewportSize(s.viewport);
        const errors = await open(page, `theme=${theme}&fixture=${s.fixture}&view=${s.view ?? 'iso'}${s.fade === undefined ? '' : `&fade=${s.fade}`}`);
        await expect(page).toHaveScreenshot(`${theme}-${s.name}.png`);
        expect(errors, 'console errors').toEqual([]);
      });
    }
  });
}

// Foto: the demo at phone and desktop width, day and dusk, in summer (every Foto shot names its season: the page never
// reads the clock, so a picture does not flip with the calendar), and in winter (bare crowns with twig cards); a close view
// of a deck's edge for the grass tufts. The panoramas are KTX2 HDR; where SwiftShader cannot decode them the page is
// opened with flat=1 (the baked haze for sky and environment).
const FLAT = process.env.PICTURES_FLAT === '1' ? '&flat=1' : '';
test.describe('photo', () => {
  for (const [name, viewport, sky] of [['demo-phone-day', PHONE, 'day'], ['demo-desktop-day', DESKTOP, 'day'], ['demo-phone-dusk', PHONE, 'dusk'], ['demo-desktop-dusk', DESKTOP, 'dusk']] as const) {
    test(`picture ${name}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const errors = await open(page, `theme=photo&fixture=fixture-demo&view=iso&sky=${sky}&season=summer${FLAT}`);
      await expect(page).toHaveScreenshot(`photo-${name}.png`);
      expect(errors, 'console errors').toEqual([]);
    });
  }
  test('picture demo-desktop-night', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const errors = await open(page, `theme=photo&fixture=fixture-demo&view=iso&sky=dusk&sun=-8&season=summer${FLAT}`);
    await expect(page).toHaveScreenshot('photo-demo-desktop-night.png');
    expect(errors, 'console errors').toEqual([]);
  });
  test('picture model-annex-day', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const errors = await open(page, `theme=photo&fixture=fixture-model&view=annex&sky=day&season=summer${FLAT}`);
    await expect(page).toHaveScreenshot('photo-model-annex-day.png');
    expect(errors, 'console errors').toEqual([]);
  });
  for (const [name, viewport] of [['demo-phone-winter', PHONE], ['demo-desktop-winter', DESKTOP]] as const) {
    test(`picture ${name}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const errors = await open(page, `theme=photo&fixture=fixture-demo&view=iso&sky=day&season=winter${FLAT}`);
      await expect(page).toHaveScreenshot(`photo-${name}.png`);
      expect(errors, 'console errors').toEqual([]);
    });
  }
  test('picture demo-deck-edge (the tufts)', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const errors = await open(page, `theme=photo&fixture=fixture-demo&view=edge&sky=day&season=summer${FLAT}`);
    await expect(page).toHaveScreenshot('photo-demo-deck-edge.png');
    expect(errors, 'console errors').toEqual([]);
  });
  // ADR-002 point 8's budgets, counted in the browser for what the season draws
  for (const season of ['summer', 'winter']) {
    test(`stats demo ${season}`, async ({ page }) => {
      await open(page, `theme=photo&fixture=fixture-demo&view=iso&season=${season}${FLAT}`);
      const s = (await page.evaluate(() => (window as Win).__stats))!;
      expect(s.theme.materials).toBeLessThanOrEqual(40);
      expect(s.theme.drawCalls).toBeLessThanOrEqual(100);
      expect(s.theme.triangles).toBeLessThanOrEqual(150_000);
      expect(s.theme.shadowDraws).toBeLessThanOrEqual(60);
    });
  }
});

// The runtime viewer's dev page (and so the governor's readout) only has to load and draw.
alone('runtime page loads', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/runtime.html?theme=real&fixture=fixture-demo&forcewebgl=1&sun=-8&season=summer');
  await page.waitForFunction(() => /quality:/.test(document.getElementById('stats')?.textContent ?? ''), null, { timeout: 60_000 });
  expect(errors, 'console errors').toEqual([]);
});

// Foto's overcast panorama (sky-winter.ktx2) is fetched only when winter or the overcast weather can show it: a summer load never
// asks for it, a winter load asks once, and a summer viewer asks when winter arrives late.
test.describe('the overcast panorama download', () => {
  // the runner's SwiftShader is slow to bring a Foto page up: the default 30 s timed out there
  test.describe.configure({ timeout: 150_000 });
  const asked = async (page: Page, query: string, then?: () => Promise<void>): Promise<string[]> => {
    const files: string[] = [];
    page.on('request', (r) => { if (/sky-[a-z]+\.ktx2/.test(r.url())) files.push(r.url().slice(r.url().lastIndexOf('/') + 1)); });
    await page.goto(`/runtime.html?theme=photo&fixture=fixture-demo&forcewebgl=1&governor=0&panel=0&nowarm=1&${query}`);
    // the stats line is up once the viewer is mounted (the idle flag comes later, and slowly on the runner)
    await page.waitForFunction(() => /quality:/.test(document.getElementById('stats')?.textContent ?? ''), null, { timeout: 120_000 });
    await page.waitForTimeout(2000);
    await then?.();
    return files;
  };
  alone('a summer load does not fetch it', async ({ page }) => {
    expect(await asked(page, 'season=summer')).not.toContain('sky-winter.ktx2');
  });
  alone('a winter load fetches it with the others, once', async ({ page }) => {
    expect((await asked(page, 'season=winter')).filter((f) => f === 'sky-winter.ktx2')).toHaveLength(1);
  });
  alone('winter arriving late fetches it then', async ({ page }) => {
    const files = await asked(page, 'season=summer', async () => {
      await page.evaluate(() => (window as unknown as { runtime: { viewer: { setSeason(s: string): void } } }).runtime.viewer.setSeason('winter'));
      await page.waitForTimeout(3000);
    });
    expect(files.filter((f) => f === 'sky-winter.ktx2')).toHaveLength(1);
  });
});

// An orbit draws once a frame: the controls' 'change' fires inside every moving frame, and once that
// scheduled a second frame the draws doubled each frame (2, 3, 5, 9, ... 121). Simple has no shadow pass.
test('an orbit draws once a frame', async ({ page }) => {
  await page.goto('/runtime.html?theme=simple&fixture=fixture-demo&forcewebgl=1&governor=0&panel=0&season=summer');
  await page.waitForFunction(() => (window as Win).__ready === true, null, { timeout: 60_000 });
  await page.evaluate(() => {
    const w = window as unknown as { runtime: { viewer: { renderer: { render: (...a: unknown[]) => unknown } } }; __draws: number; __perFrame: number[]; __count: boolean };
    const r = w.runtime.viewer.renderer, render = r.render.bind(r);
    w.__draws = 0;
    w.__perFrame = [];
    w.__count = true;
    r.render = (...a) => (w.__draws++, render(...a));
    let seen = 0;
    const frame = (): void => {
      w.__perFrame.push(w.__draws - seen);
      seen = w.__draws;
      if (w.__count) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  const box = (await page.locator('canvas').first().boundingBox())!;
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(cx + i * 12, cy + i * 3);
  await page.mouse.up();
  await page.waitForTimeout(1500);
  const { draws, perFrame } = await page.evaluate(() => {
    const w = window as unknown as { __draws: number; __perFrame: number[]; __count: boolean };
    w.__count = false;
    return { draws: w.__draws, perFrame: w.__perFrame };
  });
  expect(draws, 'the orbit drew').toBeGreaterThan(5);
  expect(Math.max(...perFrame), 'draws in one frame').toBe(1);
});

// A drive: the same orbit in Päris with the car arriving through the gate while the pointer drags. The sun's shadow pass is a render of
// its own, so a frame may render twice (the shadow map, then the scene) and no more; a loop that schedules a frame from inside a frame
// doubles the count each time (the bug the Simple test above holds).
test('an orbit with the car driving in draws once a frame plus the shadow pass', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/runtime.html?theme=real&fixture=fixture-demo&forcewebgl=1&governor=0&panel=0&season=winter&sun=-8&car=away');
  // the stats line is up once the viewer is mounted; __ready waits out the opening animation, which passes 60 s on a slow runner
  await page.waitForFunction(() => /quality:/.test(document.getElementById('stats')?.textContent ?? ''), null, { timeout: 80_000 });
  await page.evaluate(() => {
    const w = window as unknown as { runtime: { viewer: { renderer: { render: (...a: unknown[]) => unknown } } }; __draws: number; __perFrame: number[]; __count: boolean };
    const r = w.runtime.viewer.renderer, render = r.render.bind(r);
    w.__draws = 0;
    w.__perFrame = [];
    w.__count = true;
    r.render = (...a) => (w.__draws++, render(...a));
    let seen = 0;
    const frame = (): void => {
      w.__perFrame.push(w.__draws - seen);
      seen = w.__draws;
      if (w.__count) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  const box = (await page.locator('canvas').first().boundingBox())!;
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) {
    await page.mouse.move(cx + i * 12, cy + i * 3);
    if (i === 5) await page.evaluate(() => (window as unknown as { runtime: { viewer: { setCar(s: string): void } } }).runtime.viewer.setCar('arrive'));
  }
  await page.mouse.up();
  await page.waitForTimeout(1500);
  const { draws, perFrame, car } = await page.evaluate(() => {
    const w = window as unknown as { __draws: number; __perFrame: number[]; __count: boolean; runtime: { viewer: { carState(): string } } };
    w.__count = false;
    return { draws: w.__draws, perFrame: w.__perFrame, car: w.runtime.viewer.carState() };
  });
  expect(car, 'the car was driving').not.toBe('away');
  expect(draws, 'the orbit drew').toBeGreaterThan(5);
  expect(Math.max(...perFrame), 'renders in one frame').toBeLessThanOrEqual(2);
});

// The runtime viewer's budgets in winter with the car parked and the snow falling (ADR-002 point 8): what the compiled scene counts, plus
// the flakes' own draw, and at most 25 permanently transparent draws.
for (const theme of ['real', 'photo'] as const) {
  alone(`${theme} runtime budgets: winter, car parked, snowfall on`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto(`/runtime.html?theme=${theme}&fixture=fixture-demo&forcewebgl=1&governor=0&panel=0&season=winter&sun=-8&car=parked&snowfall=1${FLAT.replace('&flat=1', '')}`);
    // the falling snow keeps the loop drawing, so the page never goes idle: the stats line is the sign it is up
    await page.waitForFunction(() => /quality:/.test(document.getElementById('stats')?.textContent ?? ''), null, { timeout: 80_000 });
    const m = await page.evaluate(() => {
      type Obj = { visible: boolean; parent: Obj | null; isMesh?: boolean; material?: { userData: { alwaysTransparent?: boolean }; transparent: boolean }; traverse(f: (o: Obj) => void): void };
      const v = (window as unknown as { runtime: { viewer: { assembled: { stats(): { drawCalls: number; materials: number; triangles: number; shadowDraws: number }; root: Obj }; scene: Obj } } }).runtime.viewer;
      const shown = (o: Obj): boolean => { for (let p: Obj | null = o; p; p = p.parent) if (!p.visible) return false; return true; };
      let transparent = 0, flakes = 0;
      v.scene.traverse((o) => { if (o.isMesh && shown(o) && (o.material?.userData.alwaysTransparent || o.material?.transparent)) transparent++; });
      v.scene.traverse((o) => { if (o.isMesh && shown(o) && (o as unknown as { name?: string }).name === 'snowfall') flakes++; });
      return { ...v.assembled.stats(), transparent, flakes };
    });
    expect(m.flakes, 'the snow is falling').toBe(1);
    // the scene's materials, ADR-002 point 8's count; the flakes' own shader is one more (41 in Foto), outside the compiled scene it counts
    expect(m.materials, 'scene materials').toBeLessThanOrEqual(40);
    expect(m.drawCalls + 1, 'draws with the flakes').toBeLessThanOrEqual(100);
    expect(m.triangles).toBeLessThanOrEqual(150_000);
    expect(m.shadowDraws).toBeLessThanOrEqual(60);
    expect(m.transparent, 'transparent draws').toBeLessThanOrEqual(25);
  });
}

// The marker overlay over the canvas: three sample markers (on, alert, idle) at fixed points, the pixel ratio fixed.
test('picture runtime-markers', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize(DESKTOP);
  await page.goto('/runtime.html?theme=real&fixture=fixture-demo&forcewebgl=1&governor=0&instant=1&markers=1&panel=0&level=0&season=summer');
  await page.waitForFunction(() => (window as Win).__ready === true, null, { timeout: 60_000 });
  await page.waitForTimeout(500);
  await expect(page).toHaveScreenshot('real-runtime-markers.png', { timeout: 15_000 });
  expect(errors, 'console errors').toEqual([]);
});

// Room tinting and night glow: roof off, ground storey, r1 warm (on light), r2 selected, r5 hovered by a moved pointer.
for (const [name, sun] of [['real-runtime-rooms', 40], ['real-runtime-rooms-night', -8]] as const) {
  test(`picture ${name}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize(DESKTOP);
    await page.goto(`/runtime.html?theme=real&fixture=fixture-demo&forcewebgl=1&governor=0&instant=1&panel=0&level=0&warm=r1&select=r2&sun=${sun}&season=summer`);
    await page.waitForFunction(() => (window as Win).__ready === true, null, { timeout: 60_000 });
    const pt = await page.evaluate(() => {
      const w = window as unknown as {
        runtime: {
          viewer: {
            camera: { position: { y: number }; updateMatrixWorld: () => void; projectionMatrix: { elements: number[] }; matrixWorldInverse: { elements: number[] } };
            controls: { update: () => void };
            model: { rooms: { id: string; rects: [number, number, number, number][] }[] };
          };
        };
      };
      const v = w.runtime.viewer;
      // steeper angle so all ground-storey floors (warm r1, selected r2, hovered r5) are unobstructed
      v.camera.position.y *= 1.8;
      v.controls.update();
      v.camera.updateMatrixWorld();
      const r = v.model.rooms.find((x) => x.id === 'r5')!;
      const [x0, z0, x1, z1] = r.rects[0]!;
      const p = [(x0 + x1) / 2, 0.02, (z0 + z1) / 2, 1];
      const mul = (m: number[], vec: number[]) => [0, 1, 2, 3].map((i) => m[i]! * vec[0]! + m[i + 4]! * vec[1]! + m[i + 8]! * vec[2]! + m[i + 12]! * vec[3]!);
      const clip = mul(v.camera.projectionMatrix.elements, mul(v.camera.matrixWorldInverse.elements, p));
      return [(clip[0]! / clip[3]! * 0.5 + 0.5) * innerWidth, (-clip[1]! / clip[3]! * 0.5 + 0.5) * innerHeight] as const;
    });
    await page.evaluate(() => { (window as Win).__ready = false; });
    await page.mouse.move(pt[0], pt[1]);
    await page.waitForFunction(() => (window as Win).__ready === true, null, { timeout: 60_000 });
    await expect(page).toHaveScreenshot(`${name}.png`, { timeout: 15_000 });
    expect(errors, 'console errors').toEqual([]);
  });
}

// Door alert glow: open exterior door glows red with its alert marker moved onto it as a ghost.
test('picture real-runtime-door-alert', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize(DESKTOP);
  await page.goto('/runtime.html?theme=real&fixture=fixture-demo&forcewebgl=1&governor=0&instant=1&panel=0&door=1&sun=-8&season=summer');
  await page.waitForFunction(() => (window as Win).__ready === true, null, { timeout: 60_000 });
  await expect(page).toHaveScreenshot('real-runtime-door-alert.png', { timeout: 15_000 });
  expect(errors, 'console errors').toEqual([]);
});

// The far door's warning shows through the house's walls and roof (drawn over everything).
test('picture real-runtime-door-alert-far', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize(DESKTOP);
  await page.goto('/runtime.html?theme=real&fixture=fixture-demo&forcewebgl=1&governor=0&instant=1&panel=0&door=far&sun=-8&season=summer');
  await page.waitForFunction(() => (window as Win).__ready === true, null, { timeout: 60_000 });
  await expect(page).toHaveScreenshot('real-runtime-door-alert-far.png', { timeout: 15_000 });
  expect(errors, 'console errors').toEqual([]);
});

// Simple draws the door's warning too, the red pane in the wall included (v1 drew it in every style).
test('picture simple-runtime-door-alert', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize(DESKTOP);
  await page.goto('/runtime.html?theme=simple&fixture=fixture-demo&forcewebgl=1&governor=0&instant=1&panel=0&door=1&season=summer');
  await page.waitForFunction(() => (window as Win).__ready === true, null, { timeout: 60_000 });
  await expect(page).toHaveScreenshot('simple-runtime-door-alert.png', { timeout: 15_000 });
  expect(errors, 'console errors').toEqual([]);
});

// Simple's fog follows the orbit: zoomed out to three times the home distance, the house stays clear and the land beyond fades.
test('picture simple-runtime-fog', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize(DESKTOP);
  await page.goto('/runtime.html?theme=simple&fixture=fixture-demo&forcewebgl=1&governor=0&instant=1&panel=0&season=summer');
  await page.waitForFunction(() => (window as Win).__ready === true, null, { timeout: 60_000 });
  await page.evaluate(() => { (window as Win).__ready = false; });
  const fog = await page.evaluate(() => {
    const v = (window as unknown as { runtime: { viewer: { camera: { position: { sub: (t: unknown) => { multiplyScalar: (k: number) => { add: (t: unknown) => void } }; clone: () => unknown } }; controls: { target: unknown; update: () => void; dispatchEvent: (e: { type: string }) => void }; scene: { fog: { near: number; far: number } | null } } } }).runtime.viewer;
    const p = v.camera.position as unknown as { x: number; y: number; z: number; set: (x: number, y: number, z: number) => void };
    const t = v.controls.target as { x: number; y: number; z: number };
    p.set(t.x + (p.x - t.x) * 3, t.y + (p.y - t.y) * 3, t.z + (p.z - t.z) * 3);
    v.controls.update();
    v.controls.dispatchEvent({ type: 'change' });
    return v.scene.fog ? { near: v.scene.fog.near, far: v.scene.fog.far } : null;
  });
  expect(fog, 'Simple has a fog').not.toBeNull();
  expect(fog!.far / fog!.near).toBeCloseTo(2.2 / 0.95, 6);
  await page.waitForFunction(() => (window as Win).__ready === true, null, { timeout: 60_000 });
  await expect(page).toHaveScreenshot('simple-runtime-fog.png', { timeout: 15_000 });
  expect(errors, 'console errors').toEqual([]);
});

test.describe('theme stats in the browser', () => {
  // v2's budget: Real within 40 materials and 100 draws, Simple's demo within 100 draws
  test('real demo', async ({ page }) => {
    await open(page, 'theme=real&fixture=fixture-demo');
    const s = (await page.evaluate(() => (window as Win).__stats))!;
    expect(s.theme.materials).toBeLessThanOrEqual(40);
    expect(s.theme.drawCalls).toBeLessThanOrEqual(100);
  });
  test('simple demo', async ({ page }) => {
    await open(page, 'theme=simple&fixture=fixture-demo');
    const s = (await page.evaluate(() => (window as Win).__stats))!;
    expect(s.theme.drawCalls).toBeLessThanOrEqual(100);
  });
});

// A pattern changes how a surface looks, not how bright it is: the tile's mean colour with the
// pattern on stays within 6% of the same tile flat. Roof and cladding take the finish of fixture-model.
test.describe('pattern keeps the mean colour', () => {
  for (const cls of ['deck', 'pavers', 'planks', 'tiles', 'splash', 'lawn', 'road', 'staves', 'cladding', 'roof']) {
    test(cls, async ({ page }) => {
      const mean = async (pattern: 'on' | 'off'): Promise<number[]> => {
        const errors = await open(page, `theme=real&tile=${cls}&pattern=${pattern}`);
        expect(errors, 'console errors').toEqual([]);
        return (await page.evaluate(() => (window as Win).__tileMean))!;
      };
      const on = await mean('on'), off = await mean('off');
      on.forEach((v, k) => expect(Math.abs(v - off[k]!) / off[k]!, `channel ${k}: ${v} vs ${off[k]}`).toBeLessThanOrEqual(0.06));
    });
  }
});

// Winter (snow, icicles, the Christmas tree and the lawn's snow; the night's lights), the car arriving, the camera fans.
// Every shot names its season, its sky and, for the car, its place in the drive: the page never reads the clock.
test.describe('winter, the car and the fans', () => {
  const shot = (name: string, query: string, viewport = DESKTOP): void => {
    test(`picture ${name}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const errors = await open(page, `${query}${FLAT}`);
      await expect(page).toHaveScreenshot(`${name}.png`);
      expect(errors, 'console errors').toEqual([]);
    });
  };
  // the night's lights as v1 draws them: separate sharp LEDs along the icicles, the wall wash and the cable under the eaves, the tree's green with its lights
  shot('real-demo-winter-night', 'theme=real&fixture=fixture-demo&view=iso&sun=-8&season=winter');
  shot('real-demo-winter-day', 'theme=real&fixture=fixture-demo&view=iso&season=winter');
  shot('photo-demo-winter-day', 'theme=photo&fixture=fixture-demo&view=iso&sky=day&season=winter');
  // Foto's sky follows the season and the weather: winter is overcast by default (the two winter pictures above), `weather=clear` the clear
  // winter day, and `weather=overcast` an overcast summer day
  shot('photo-demo-winter-clear', 'theme=photo&fixture=fixture-demo&view=iso&sky=day&season=winter&weather=clear');
  shot('photo-demo-summer-overcast', 'theme=photo&fixture=fixture-demo&view=iso&sky=day&season=summer&weather=overcast');
  shot('photo-demo-winter-night-phone', 'theme=photo&fixture=fixture-demo&view=iso&sky=dusk&sun=-8&season=winter', PHONE);
  // the car on its way in through the gate, 3 s into the arrival (the gate has opened, the car has moved)
  shot('photo-demo-car-drive', 'theme=photo&fixture=fixture-demo&view=iso&sky=day&season=summer&car=drive&cartime=3');
  shot('real-demo-car-parked-night', 'theme=real&fixture=fixture-demo&view=iso&sun=-8&season=summer&car=parked');
  shot('simple-demo-car-fans', 'theme=simple&fixture=fixture-demo&view=iso&car=parked&fans=1');
  shot('real-demo-fans', 'theme=real&fixture=fixture-model&view=iso&fans=1');
});

// The studio stage: the house alone on a white base in soft light, as Päris, at phone and desktop width.
for (const [name, viewport] of [['real-studio-desktop', DESKTOP], ['real-studio-phone', PHONE]] as const) {
  test(`picture ${name}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize(viewport);
    await page.goto('/runtime.html?theme=real&stage=studio&fixture=fixture-demo&forcewebgl=1&governor=0&instant=1&panel=0&season=summer');
    await page.waitForFunction(() => (window as Win).__ready === true, null, { timeout: 60_000 });
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot(`${name}.png`, { timeout: 15_000 });
    expect(errors, 'console errors').toEqual([]);
  });
}

// A still over the live scene (v1's hero): the viewer's own snapshot at night shown over the day scene covers it whole.
test('picture real-runtime-hero', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize(DESKTOP);
  await page.goto('/runtime.html?theme=real&fixture=fixture-demo&forcewebgl=1&governor=0&instant=1&panel=0&season=summer&sun=-8');
  await page.waitForFunction(() => (window as Win).__ready === true, null, { timeout: 60_000 });
  const ok = await page.evaluate(async () => {
    const v = (window as unknown as { runtime: { viewer: { snapshot(w: number): string | null; setSunAltitude(a: number): void; setPicture(u: string | null): Promise<boolean> } } }).runtime.viewer;
    const still = v.snapshot(1280);
    v.setSunAltitude(40);
    return still ? v.setPicture(still) : false;
  });
  expect(ok).toBe(true);
  await page.waitForTimeout(1500);
  await expect(page).toHaveScreenshot('real-runtime-hero.png', { timeout: 15_000 });
  expect(errors, 'console errors').toEqual([]);
});

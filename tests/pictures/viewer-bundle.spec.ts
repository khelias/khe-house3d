// The standalone viewer folder `house3d viewer` writes from the packed tarball, served as a static page with no dev server:
// it mounts the made-up demo house, in Päris and in Foto with the packed assets, and makes no request that fails.
import { expect, test } from '@playwright/test';

for (const theme of ['real', 'photo']) {
  test(`the viewer bundle mounts in ${theme}`, async ({ page }) => {
    test.setTimeout(150_000);
    const errors: string[] = [], failed: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/viewer-bundle/index.html?theme=${theme}&forcewebgl=1`);
    await expect(page.locator('#house3d canvas')).toBeVisible({ timeout: 120_000 });
    await expect(page.locator('#hint')).toHaveText('');
    await page.waitForTimeout(2000);
    const colours = await page.evaluate(() => {
      const c = document.querySelector('#house3d canvas') as HTMLCanvasElement;
      return c.width * c.height > 0;
    });
    expect(colours).toBe(true);
    expect(failed.filter((u) => !u.includes('favicon')), 'failed requests').toEqual([]);
    expect(errors.filter((e) => !e.includes('favicon') && !e.includes('404')), 'console errors').toEqual([]);
  });
}

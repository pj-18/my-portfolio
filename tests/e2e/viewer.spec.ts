import { calm, expect, test } from './fixtures.ts';
import type { Locator, Page } from '@playwright/test';

/** A finger drags the photo sideways: to the left for the next one, to the right for the one before. */
async function swipe(page: Page, stage: Locator, by: number) {
  const box = (await stage.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  // Playwright can tap but not swipe, so this talks to Chromium itself
  const touch = await page.context().newCDPSession(page);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (const share of [0.25, 0.5, 0.75, 1]) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + by * share, y }] });
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await touch.detach();
}

for (const path of ['/', '/classic/']) {
  test(`${path} photo viewer opens, turns the pages and closes`, async ({ page, isMobile }) => {
    await calm(page);
    await page.goto(path);
    const photos = page.locator('#darkroom [data-open]');
    const total = await photos.count();
    const count = (n: number) => `${String(n).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
    expect(total).toBeGreaterThan(1);

    await photos.first().click();
    const viewer = page.getByRole('dialog', { name: 'Photo viewer' });
    const counter = viewer.locator('[data-vf-count]');
    const image = viewer.getByRole('img');
    await expect(viewer).toBeVisible();
    await expect(counter).toHaveText(count(1));
    await expect(image).toHaveAttribute('alt', /\S/);
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);

    // a phone has no arrows: there you swipe
    const stage = viewer.locator('[data-vf-stage]');
    const next = () => (isMobile ? swipe(page, stage, -120) : viewer.getByRole('button', { name: 'Next photo' }).click());
    const previous = () => (isMobile ? swipe(page, stage, 120) : viewer.getByRole('button', { name: 'Previous photo' }).click());

    const title = await viewer.locator('[data-vf-title]').textContent();
    await next();
    await expect(counter).toHaveText(count(2));
    await expect(viewer.locator('[data-vf-title]')).not.toHaveText(title!);
    await page.keyboard.press('ArrowLeft');
    await expect(counter).toHaveText(count(1));
    await previous();
    await expect(counter, 'goes round to the last').toHaveText(count(total));

    await page.keyboard.press('Escape');
    await expect(viewer).toBeHidden();
    await expect(photos.first(), 'gives the focus back').toBeFocused();
  });
}

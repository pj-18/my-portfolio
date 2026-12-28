import { site } from '../../src/site.config.ts';
import { calm, expect as quick, test } from './fixtures.ts';
import type { Page } from '@playwright/test';

/** The page reacts once a frame, and a machine without a graphics card can need a second or more for one. */
const expect = quick.configure({ timeout: 20_000 });

/** The home page's one take (src/scripts/take/), and the plain page it falls back to. */
const root = (page: Page) => page.locator('html');
const headings = ['The day job', 'The film diary', 'The darkroom', 'Fin.'];

async function expectPlain(page: Page) {
  await expect(root(page)).not.toHaveClass(/\btake\b/);
  await expect(page.locator('[data-loader]')).toBeHidden();
  for (const name of headings) await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

test.describe('the film', () => {
  // one at a time, each with the processor to itself
  test.describe.configure({ mode: 'default', timeout: 120_000 });
  // the same page and layout, drawn with a quarter of the pixels or fewer: CI is too slow for all of them
  test.use({ deviceScaleFactor: 0.5 });

  test.beforeEach(async ({ page }) => {
    await page.goto('/?quality=0');
    await expect(root(page)).toHaveClass(/\brolling\b/, { timeout: 60_000 });
  });

  test('starts, and lifts the loading screen', async ({ page }) => {
    await expect(page.locator('[data-loader]')).toBeHidden();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('a chapter link cuts to its chapter', async ({ page, isMobile }) => {
    if (isMobile) await page.getByRole('button', { name: 'Chapters' }).click();
    const link = page.getByRole('navigation', { name: 'Chapters' }).getByRole('link', { name: 'The day job' });
    await link.click();
    await expect(page).toHaveURL(/#work$/);
    await expect(page.locator('[data-chapter="work"]')).toHaveAttribute('aria-current', 'true'); // on a phone the menu has closed over it
    const heading = page.getByRole('heading', { name: 'The day job' });
    await expect(heading).toBeFocused();
    await expect(heading).toBeVisible();
    if (isMobile) await expect(page.getByRole('button', { name: 'Chapters' })).toHaveAttribute('aria-expanded', 'false');
  });

  test('scrolling through the day job passes its tests one by one', async ({ page }) => {
    const passed = page.locator('[data-run] li.passed');
    const scrollTo = (share: number) =>
      page.evaluate((p) => {
        const work = document.getElementById('work')!;
        window.scrollTo({ top: work.offsetTop + work.offsetHeight * p, behavior: 'instant' });
      }, share);
    await scrollTo(0.46);
    await expect(page.locator('[data-run]')).toHaveClass(/\bon\b/);
    await expect(passed).toHaveCount(0);
    await scrollTo(0.75);
    await expect(passed).toHaveCount(site.tests.length);
    await scrollTo(0.46);
    await expect(passed).toHaveCount(0);
  });
});

test.describe('the plain page, instead of the film', () => {
  test('for reduced motion', async ({ page }) => {
    await calm(page);
    await page.goto('/');
    await expectPlain(page);
  });

  test('without WebGL 2', async ({ page }) => {
    await page.addInitScript(() => Reflect.deleteProperty(window, 'WebGL2RenderingContext'));
    await page.goto('/');
    await expectPlain(page);
  });

  test('when the graphics card refuses', async ({ page, errors }) => {
    await page.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = () => null;
    });
    await page.goto('/');
    await expectPlain(page);
    errors.length = 0; // three.js says why it could not start
  });

  test('after the browser gave up on the film twice', async ({ page }) => {
    await page.addInitScript(() => sessionStorage.setItem('pj:crashes', '2'));
    await page.goto('/');
    await expectPlain(page);
  });
});

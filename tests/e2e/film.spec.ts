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

/** Counts what the page asks the graphics card to draw. */
const countDraws = (page: Page) =>
  page.addInitScript(() => {
    const counter = Object.assign(window, { draws: 0 });
    const gl = WebGL2RenderingContext.prototype;
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'] as const) {
      const draw = gl[name] as (...args: unknown[]) => void;
      Object.assign(gl, {
        [name](this: WebGL2RenderingContext, ...args: unknown[]) {
          counter.draws++;
          draw.apply(this, args);
        },
      });
    }
  });
/** How much is drawn in the next second and a half. */
const drawing = (page: Page) =>
  page.evaluate(async () => {
    const counter = window as unknown as { draws: number };
    const before = counter.draws;
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return counter.draws - before;
  });

test.describe('the film', () => {
  // the same page and layout, drawn with a quarter of the pixels or fewer: CI is too slow for all of them
  test.use({ deviceScaleFactor: 0.5 });

  // One test, because starting the film is most of the work. The chapter link comes before the scrolling, while the page is still at the opening.
  test('starts, cuts to a chapter, follows the scroll and rests', async ({ page, isMobile }) => {
    test.setTimeout(120_000);

    await test.step('starts, and lifts the loading screen', async () => {
      await countDraws(page);
      await page.goto('/?quality=0');
      await expect(root(page)).toHaveClass(/\brolling\b/, { timeout: 60_000 });
      await expect(page.locator('[data-loader]')).toBeHidden();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    });

    await test.step('a chapter link cuts to its chapter', async () => {
      const chapter = page.locator('[data-chapter="work"]');
      const menu = page.getByRole('button', { name: 'Chapters' });
      await expect(chapter).not.toHaveAttribute('aria-current');
      if (isMobile) await menu.click();
      await page.getByRole('navigation', { name: 'Chapters' }).getByRole('link', { name: 'The day job' }).click();
      await expect(page).toHaveURL(/#work$/);
      await expect(chapter).toHaveAttribute('aria-current', 'true'); // on a phone the menu has closed over it
      const heading = page.getByRole('heading', { name: 'The day job' });
      await expect(heading).toBeFocused();
      await expect(heading).toBeVisible();
      if (isMobile) await expect(menu).toHaveAttribute('aria-expanded', 'false');
    });

    await test.step('scrolling through the day job passes its tests, and back takes them away', async () => {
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

    await test.step('stops drawing once it is left alone, and a scroll sets it going', async () => {
      expect(await drawing(page)).toBeGreaterThan(0);
      await expect.poll(() => drawing(page), { timeout: 40_000 }).toBe(0);
      await page.evaluate(() => window.scrollBy({ top: 40, behavior: 'instant' }));
      await expect.poll(() => drawing(page)).toBeGreaterThan(0);
    });

    await test.step('stops drawing behind an open photo, and goes on once it is closed', async () => {
      const viewer = page.getByRole('dialog', { name: 'Photo viewer' });
      // a click on the element itself: the film may still be moving it
      await page.locator('#darkroom [data-open]').first().evaluate((photo: HTMLElement) => photo.click());
      await expect(viewer).toBeVisible();
      // at once, so well before it would rest by itself
      await expect.poll(() => drawing(page), { timeout: 8_000 }).toBe(0);
      await page.keyboard.press('Escape');
      await expect(viewer).toBeHidden();
      await expect.poll(() => drawing(page)).toBeGreaterThan(0);
    });
  });
});

test('the loading screen says what it is waiting for, and fits the screen', async ({ page }) => {
  await page.route(/\/world\.[^/]*\.js/, () => {}); // the film's code never arrives
  await page.goto('/', { waitUntil: 'commit' });
  const loader = page.getByRole('progressbar', { name: 'Loading the opening' });
  await expect(loader).toBeVisible();
  await expect(loader).toHaveAttribute('aria-valuenow', '0');
  await expect(loader.locator('[data-step]')).toHaveText('Starting the engine');
  await expect(loader.locator('.loader__dial')).toBeInViewport({ ratio: 1 });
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

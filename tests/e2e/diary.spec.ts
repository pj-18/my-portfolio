import type { YearView } from '../../src/lib/films.ts';
import { site } from '../../src/site.config.ts';
import { calm, expect, test } from './fixtures.ts';
import type { Page } from '@playwright/test';

/** The classic page's rating graph and diary strip (src/scripts/films.ts). */
const cards = (page: Page) => page.locator('[data-diary] .stub');
const bar = (page: Page, rating: number) => page.locator(`.bar[data-rating="${rating}"]`);

/** The numbers the page was built with, one view a year. */
const yearViews = async (page: Page): Promise<YearView[]> => JSON.parse((await page.locator('[data-year-views]').textContent())!);
const fullestBar = (view: YearView) => view.bars.reduce((best, b) => (b.count > best.count ? b : best));

test.beforeEach(async ({ page }) => {
  await calm(page);
  await page.goto('/classic/');
});

test('another year swaps the numbers and the graph', async ({ page }) => {
  const views = await yearViews(page);
  const past = views[1];
  const button = page.getByRole('group', { name: 'Year', exact: true }).getByRole('button', { name: past.year });
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  for (const key of ['logged', 'reviews', 'liked', 'rewatches', 'average'] as const) {
    await expect(page.locator(`[data-view="${key}"]`)).toHaveText(String(past[key]));
  }
  for (const { rating, count } of past.bars) await expect(bar(page, rating)).toHaveText(String(count));
});

test("a bar shows that year's films with that rating, and back again", async ({ page }) => {
  const views = await yearViews(page);
  const latest = await cards(page).count();
  for (const view of views.slice(0, 2)) {
    await page.getByRole('group', { name: 'Year', exact: true }).getByRole('button', { name: view.year }).click();
    const { rating, count } = fullestBar(view);
    await bar(page, rating).click();
    await expect(bar(page, rating)).toHaveAttribute('aria-pressed', 'true');
    await expect(cards(page)).toHaveCount(count);
    await expect(page.locator(`[data-diary] .stub[data-rating="${rating}"]`)).toHaveCount(count);
    await expect(page.locator('[data-diary-status]')).toContainText(`${count} ${count === 1 ? 'film' : 'films'} of ${view.year}`);
    await page.getByRole('button', { name: 'Back to latest' }).click();
    await expect(cards(page)).toHaveCount(latest);
  }
});

test('the strip ends with a card for NextWatch, which a bar puts away', async ({ page }) => {
  const card = page.locator(`[data-diary] a[href="${site.nextwatch}"]`);
  await expect(cards(page).last().getByRole('link', { name: 'Pick your next watch' })).toHaveAttribute('href', site.nextwatch);
  const [view] = await yearViews(page);
  await bar(page, fullestBar(view).rating).click();
  await expect(card).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to latest' }).click();
  await expect(card).toHaveCount(1);
});

test("a year that won't load says so, and the next tap tries again", async ({ page, errors }) => {
  const [view] = await yearViews(page);
  const { rating, count } = fullestBar(view);
  const latest = await cards(page).count();
  await page.route('**/films/*/', (route) => route.fulfill({ status: 500 }), { times: 1 });
  await bar(page, rating).click();
  await expect(page.locator('[data-diary-status]')).toContainText(`Couldn't load the films of ${view.year}`);
  await expect(cards(page)).toHaveCount(latest);
  errors.length = 0; // the browser logs the 500 itself
  await bar(page, rating).click();
  await expect(cards(page)).toHaveCount(count);
});

test('a film opens its details and closes them', async ({ page }) => {
  const film = cards(page).first();
  const name = (await film.locator('.stub__title').textContent())!.trim();
  await film.getByRole('button').click();
  const sheet = page.locator('[data-sheet]');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('#sheet-title')).toContainText(name);
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toBeHidden();
});

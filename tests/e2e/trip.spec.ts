import { calm, expect, test } from './fixtures.ts';

/** A trip's day-by-day page and its map (src/scripts/trip.ts). The map gets a blank style: see fixtures.ts. */
const TRIP = '/tours/gokarna-dandeli/';

test.beforeEach(({ page }) => calm(page));

test('the map starts, and the day you scroll to lights up', async ({ page }) => {
  await page.goto(TRIP);
  await expect(page.locator('.trip__map .is-ready, .trip__map.is-ready').first()).toBeAttached({ timeout: 20_000 });
  for (const day of ['#day-2', '#day-0']) {
    await page.locator(day).evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await expect(page.locator(day)).toHaveAttribute('data-active');
    await expect(page.locator('.step[data-active]')).toHaveCount(1);
  }
});

test('without WebGL the days are a plain list', async ({ page, errors }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto(TRIP);
  await expect(page.locator('[data-trip]')).toHaveClass(/trip--nomap/, { timeout: 20_000 });
  await expect(page.locator('.trip__map')).toBeHidden();
  await expect(page.locator('.step').last()).toHaveCSS('opacity', '1');
  errors.length = 0;
});

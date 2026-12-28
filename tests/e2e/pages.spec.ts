import { site } from '../../src/site.config.ts';
import { calm, expect, PAGES, test } from './fixtures.ts';

test.beforeEach(({ page }) => calm(page));

for (const path of PAGES) {
  test(`${path} loads, with one main heading and nothing off the side`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(/\S/);
    await expect(page.locator('h1')).toHaveCount(1);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, 'pixels wider than the screen').toBeLessThanOrEqual(0);
  });
}

test('every link inside the site leads somewhere', async ({ page }) => {
  const links = new Map<string, string>(); // address → a page it's on
  for (const path of PAGES) {
    await page.goto(path);
    const found = await page.locator('a[href]').evaluateAll((all) =>
      (all as HTMLAnchorElement[]).filter((a) => a.origin === location.origin).map((a) => a.pathname + a.hash),
    );
    for (const link of found) if (!links.has(link)) links.set(link, path);
  }
  expect(links.size).toBeGreaterThan(PAGES.length);

  const html = new Map<string, string>();
  for (const [link, from] of links) {
    const [path, hash] = link.split('#');
    if (!html.has(path)) {
      const response = await page.request.get(path);
      expect.soft(response.status(), `${link}, linked from ${from}`).toBe(200);
      html.set(path, await response.text());
    }
    if (hash) expect.soft(html.get(path)!.includes(`id="${hash}"`), `${link}, linked from ${from}, has a target`).toBe(true);
  }
});

test('an address that does not exist gets the 404 page', async ({ page, errors }) => {
  const response = await page.goto('/no-such-page/');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/scene\s*missing/i);
  await page.getByRole('link', { name: 'Back to the feature' }).click();
  await expect(page).toHaveURL('/');
  errors.length = 0; // the browser logs the 404 itself
});

test('the email address works, but is not in the HTML for bots to find', async ({ page, request }) => {
  const address = `${site.email.user}@${site.email.domain}`;
  for (const path of ['/', '/classic/']) {
    expect(await (await request.get(path)).text()).not.toContain(address);
    await page.goto(path);
    await expect(page.locator(`a[href="mailto:${address}"]`).first()).toBeAttached();
  }
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the home page is all there', async ({ page }) => {
    await page.goto('/');
    for (const name of ['The day job', 'The film diary', 'The darkroom', 'Fin.']) {
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    }
    await expect(page.getByText(`${site.tests.length} passed`)).toBeVisible();
  });
});

import AxeBuilder from '@axe-core/playwright';
import { calm, expect, PAGES, test } from './fixtures.ts';

for (const path of [...PAGES, '/404.html']) {
  test(`${path} meets WCAG 2.2 AA, as far as axe can tell`, async ({ page }) => {
    await calm(page);
    await page.goto(path);
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((node) => node.target.join(' ')).join(', ')}`)).toEqual([]);
  });
}

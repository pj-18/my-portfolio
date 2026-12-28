import { test as base, expect, type Page } from '@playwright/test';

/** Every page in the sitemap, plus the classic site. The trip stands for all trips: they share a template. */
export const PAGES = ['/', '/classic/', '/marathons/', '/tours/', '/tours/gokarna-dandeli/'];

const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const MAP_STYLE = { version: 8, sources: {}, layers: [], glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf' };

/**
 * `test`, with the outside world replaced: posters are one pixel, the map is blank, and no visit is counted.
 * It also fails a test whose page logged an error. A test that breaks something on purpose empties `errors`.
 */
export const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ context, page }, use) => {
      await context.route(
        (url) => url.hostname !== 'localhost',
        (route) => {
          if (route.request().resourceType() === 'image') return route.fulfill({ contentType: 'image/gif', body: PIXEL });
          if (route.request().url().includes('/styles/')) return route.fulfill({ json: MAP_STYLE });
          return route.fulfill({ body: '' });
        },
      );
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await use(errors);
      expect(errors, 'errors logged by the page').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Asks for reduced motion, which gets the home page's plain version and stills the classic one. */
export const calm = (page: Page) => page.emulateMedia({ reducedMotion: 'reduce' });

// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// The deploy workflow passes SITE_URL and BASE_PATH (GitHub Pages serves project
// sites from /<repo>/). Locally they fall back to the live domain and the root, so `npm run dev`
// just works and local builds write the same canonical URLs, sitemap and preview links as the deploy.
export default defineConfig({
  site: process.env.SITE_URL || 'https://urstrulypj.in',
  base: process.env.BASE_PATH || '/',
  // /classic/ is the same content in its earlier design: linked from the home page, not indexed.
  // /films/2025/ and the like are fragments that page loads, not pages of their own.
  integrations: [sitemap({ filter: (page) => !/\/(classic|films\/\d{4})\/$/.test(page) })],
  // Astro 7 defaults to JSX-style whitespace, which glues inline elements together.
  // Classic HTML whitespace collapsing is what this markup is written for.
  compressHTML: true,
  devToolbar: { enabled: false },
  // MapLibre (the tours map) is one ~1.1 MB chunk. It only loads on trip pages, after the page
  // is up (three.js, for the home page and /tours/, loads the same way), so the default 500 kB warning would just be noise on every build.
  vite: { build: { chunkSizeWarningLimit: 1200 } },
});

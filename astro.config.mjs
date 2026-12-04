// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// The deploy workflow passes SITE_URL and BASE_PATH (GitHub Pages serves project
// sites from /<repo>/). Locally they fall back to the live domain and the root, so `npm run dev`
// just works and local builds write the same canonical URLs, sitemap and preview links as the deploy.
export default defineConfig({
  site: process.env.SITE_URL || 'https://urstrulypj.in',
  base: process.env.BASE_PATH || '/',
  integrations: [sitemap()],
  // Astro 7 defaults to JSX-style whitespace, which glues inline elements together.
  // Classic HTML whitespace collapsing is what this markup is written for.
  compressHTML: true,
  devToolbar: { enabled: false },
  // MapLibre (the tours map) is one ~1.1 MB chunk. It only loads on trip pages, after the page
  // is up, so the default 500 kB warning would just be noise on every build.
  vite: { build: { chunkSizeWarningLimit: 1200 } },
});

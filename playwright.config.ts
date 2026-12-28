import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests, run on the built site: `npm run test:e2e` builds it first.
 * The diary changes every day, so tests read what to expect from the page's own data, never from a film's name.
 */
const PORT = 4322;
const ci = !!process.env.CI;

// the home page's film needs WebGL 2, and CI has no graphics card: draw it on the processor
const launchOptions = { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: ci,
  // one more go on CI, recorded. A test that needed it is reported as flaky, not as passed
  retries: ci ? 1 : 0,
  // one for each of a CI machine's processors: the film keeps one busy for most of the run, the rest share the others
  workers: 4,
  reporter: ci ? [['github'], ['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    launchOptions,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    // --ignore-lock keeps it in the foreground, where Playwright can stop it
    command: `npx astro preview --port ${PORT} --ignore-lock`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false,
  },
});

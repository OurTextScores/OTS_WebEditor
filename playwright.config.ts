import { defineConfig } from 'playwright/test';

const PLAYWRIGHT_PORT = Number.parseInt(process.env.PLAYWRIGHT_PORT || '3000', 10);
const PLAYWRIGHT_BASE_URL = process.env.BASE_URL || `http://127.0.0.1:${PLAYWRIGHT_PORT}`;
const PLAYWRIGHT_BUNDLER = process.env.PLAYWRIGHT_BUNDLER || 'webpack';
if (!['webpack', 'turbopack'].includes(PLAYWRIGHT_BUNDLER)) {
  throw new Error(`Unsupported PLAYWRIGHT_BUNDLER: ${PLAYWRIGHT_BUNDLER}`);
}
const PLAYWRIGHT_DIST_DIR = `.next-dev-playwright-${PLAYWRIGHT_PORT}-${PLAYWRIGHT_BUNDLER}`;
// Playwright's Firefox build runs the score engine without its optimizing WASM
// compiler. Keep the same assertions, but allow native operations to finish.
const SLOW_FIREFOX = process.env.PLAYWRIGHT_BROWSER === 'firefox';
// Browsers whose CI runs retry a failed test once (see retries below).
const SLOW_RETRY_BROWSERS = ['webkit', 'firefox'];

export default defineConfig({
  testDir: './tests',
  // These suites have dedicated execution contracts and are intentionally not part of
  // the credential-free editor matrix. The embed suite (embed-integration and the scanner
  // rows height spec) needs its static-build server and host page (playwright.config.embed.ts,
  // npm run test:embed:integration); the music API smoke suite needs external tooling and
  // provider dependencies (npm run test:e2e:music).
  testIgnore: [
    'embed-integration.spec.ts',
    'scanner-rows-embed-height.spec.ts',
    'music-api-smoke.spec.ts',
  ],
  workers: 1,
  // WebKit's web process crashes now and then in CI ("Target crashed"), taking a random test with it, mostly after one
  // that plays audio; it did not reproduce locally with CI's audio setup. One retry runs the test again in a fresh
  // browser. Playwright's Firefox has no optimizing WebAssembly compiler, so the engine runs ~10x slower there and a
  // test can still act before a slow redraw has finished. The report still lists a test that passed on its retry as
  // flaky and keeps the failed attempt's trace.
  retries: process.env.CI && SLOW_RETRY_BROWSERS.includes(process.env.PLAYWRIGHT_BROWSER ?? '') ? 1 : 0,
  // Name each CI test as it starts and finishes, including its duration. This
  // identifies the active test if a long shard reaches the job limit.
  reporter: process.env.CI ? [['dot'], ['./scripts/playwright-progress-reporter.ts']] : 'line',
  timeout: (SLOW_FIREFOX ? 5 : 2) * 60 * 1000,
  expect: {
    timeout: (SLOW_FIREFOX ? 60 : 10) * 1000,
  },
  use: {
    baseURL: PLAYWRIGHT_BASE_URL,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Cross-browser qualification: PLAYWRIGHT_BROWSER=firefox|webkit (default chromium).
    browserName:
      (process.env.PLAYWRIGHT_BROWSER as 'chromium' | 'firefox' | 'webkit' | undefined) ??
      'chromium',
    // WebKit (WPE) hangs on its first page under WSL without a GPU render device; software GL works.
    ...(process.env.PLAYWRIGHT_BROWSER === 'webkit'
      ? { launchOptions: { env: { ...process.env, LIBGL_ALWAYS_SOFTWARE: '1' } } }
      : {}),
    // Stock Firefox over WebDriver BiDi (PLAYWRIGHT_FIREFOX_EXECUTABLE=/path/to/firefox). Playwright's own Firefox build
    // has no optimizing WebAssembly compiler, so its timings are 5-10x off; stock Firefox matches what users run.
    ...(process.env.PLAYWRIGHT_BROWSER === 'firefox' && process.env.PLAYWRIGHT_FIREFOX_EXECUTABLE
      ? {
          channel: 'moz-firefox',
          launchOptions: { executablePath: process.env.PLAYWRIGHT_FIREFOX_EXECUTABLE },
        }
      : {}),
  },
  webServer: {
    // Next's dev manifest loader occasionally receives incomplete JSON in CI.
    // Instrument this server only; preserve any NODE_OPTIONS supplied by CI.
    ...(process.env.CI ? { env: { NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --require=./scripts/diagnose-next-manifest.cjs` } } : {}),
    command: `npm run check:wasm && NEXT_DIST_DIR=${PLAYWRIGHT_DIST_DIR} npx next dev --${PLAYWRIGHT_BUNDLER} --hostname 127.0.0.1 --port ${PLAYWRIGHT_PORT}`,
    url: PLAYWRIGHT_BASE_URL,
    reuseExistingServer: true,
    timeout: 2 * 60 * 1000,
  },
});

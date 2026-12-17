// UI tests for the main task workflow, against the local emulators (never a real project).
//   npm run test:e2e          starts the emulators, a dev server on :5174, and runs the tests.
// Uses Playwright's bundled Chromium (npx playwright install chromium), or set PW_CHANNEL=chrome
// to use an installed Google Chrome instead.
import { defineConfig, devices } from '@playwright/test';

const channel = process.env.PW_CHANNEL || undefined;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
  // Traces only in CI: on Windows, cleaning up trace screenshots can fail with EBUSY file locks.
  use: { baseURL: 'http://localhost:5174/many-hands/', trace: process.env.CI ? 'retain-on-failure' : 'off' },
  webServer: {
    command: 'npx vite --mode emulator --port 5174 --strictPort',
    url: 'http://localhost:5174/many-hands/',
    reuseExistingServer: false,
    timeout: 60_000,
  },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'], channel } },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 }, channel } },
  ],
});

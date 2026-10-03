import { defineConfig } from '@playwright/test';

// Headed by default so the runs can be watched; HEADLESS=1 (or CI) runs them hidden.
// Windows open on the 4K screen, beside the emulators (devloop grid, bottom row).
const headless = !!process.env.HEADLESS || !!process.env.CI;

export default defineConfig({
  testDir: 'tests/e2e',
  workers: headless ? undefined : 1,
  use: {
    baseURL: 'http://localhost:5199',
    viewport: { width: 1280, height: 900 },
    headless,
    launchOptions: headless ? {} : { args: ['--window-position=200,-1150'] },
  },
  webServer: { command: 'npx vite --port 5199 --strictPort', port: 5199, reuseExistingServer: false },
});

import { defineConfig } from '@playwright/test';
// The lockstep capture's config: the repo dev server is expected running (npx vite --port 5199),
// because the project config's webServer would steal the port when a dev server is already up.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000 * 60,
  use: { viewport: { width: 1024, height: 768 }, baseURL: 'http://localhost:5199' },
  workers: 1,
});

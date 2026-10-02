import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e',
  use: { baseURL: 'http://localhost:5199', viewport: { width: 1280, height: 900 } },
  webServer: { command: 'npx vite --port 5199 --strictPort', port: 5199, reuseExistingServer: false },
});

import { defineConfig, devices } from '@playwright/test';
import { BASE_URL } from './test/e2e/helpers/homeassistant';

/**
 * Takes the README screenshots from the demo instance (docker-compose.demo.yml): npm run screenshots.
 * Dark theme and double pixel density, like the pictures before.
 */
export default defineConfig({
  testDir: './test/demo',
  testMatch: '**/*.spec.ts',
  workers: 1,
  retries: 0,
  reporter: [['list']],
  timeout: 120_000,
  globalSetup: './test/demo/global-setup.ts',
  use: {
    baseURL: BASE_URL,
    storageState: 'test/e2e/.storage-state.json',
    colorScheme: 'dark',
    locale: 'en-GB',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], deviceScaleFactor: 2, colorScheme: 'dark' } }],
});

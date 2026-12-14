import { defineConfig, devices } from '@playwright/test';
import { BASE_URL } from './test/e2e/helpers/homeassistant';

export default defineConfig({
  testDir: './test/e2e',
  testMatch: '**/*.spec.ts',
  // The specs share the five fixture charging points and one of them changes a
  // state, so they run one after another.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  timeout: 90_000,
  globalSetup: './test/e2e/global-setup.ts',
  use: {
    baseURL: BASE_URL,
    storageState: 'test/e2e/.storage-state.json',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});

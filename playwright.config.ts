import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  timeout: 35_000,
  expect: { timeout: 12_000 },
  fullyParallel: true,
  reporter: 'list',
  use: { baseURL: process.env.RELAY_BASE_URL || 'http://127.0.0.1:3210', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
  ],
  webServer: process.env.RELAY_BASE_URL ? undefined : {
    command: 'npm run start -- --hostname 127.0.0.1 --port 3210',
    url: 'http://127.0.0.1:3210',
    timeout: 90_000,
    reuseExistingServer: !process.env.CI,
  },
});

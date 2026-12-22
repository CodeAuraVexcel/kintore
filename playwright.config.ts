import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 4,
  timeout: 15_000,
  use: {
    actionTimeout: 5000,
    ...devices['iPhone 15 Pro Max'],
    baseURL: 'http://localhost:4180',
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
  },
  webServer: {
    command: 'npm run preview',
    url: 'http://localhost:4180',
    reuseExistingServer: false,
  },
})

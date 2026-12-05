import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'test',
  testMatch: '*.spec.mjs',
  outputDir: 'test-results',
  reporter: process.env.CI ? 'github' : 'list',
  use: { headless: true, browserName: 'chromium' },
})

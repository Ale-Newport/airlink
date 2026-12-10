/**
 * Playwright suite for the website.  Run `pnpm site:build` first, then
 * `pnpm site:test`. Four servers:
 *   4321  site/dist as built (the real config)
 *   4322  a test build with the App Store listing switched on
 *   4323  a test build with a (mocked) moderation backend URL
 *   4324  a test build with no moderation backend (the email fallback)
 * The test builds go to site/.test-dist/ and are never deployed.
 */
import { defineConfig, devices } from '@playwright/test';

const variant = (name: string, overrides: object, port: number) => ({
  command: `pnpm exec tsx site/build.ts --out site/.test-dist/${name} && node site/serve.mjs site/.test-dist/${name}`,
  cwd: '..',
  port,
  env: { AIRLINK_SITE_OVERRIDES: JSON.stringify(overrides), PORT: String(port), CI: '' },
  reuseExistingServer: false,
  timeout: 120_000,
});

export default defineConfig({
  testDir: './tests',
  outputDir: './test-results/artifacts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : [['list']],
  timeout: 60_000,
  use: { baseURL: 'http://127.0.0.1:4321', trace: 'retain-on-failure' },
  webServer: [
    { command: 'node site/serve.mjs', cwd: '..', port: 4321, env: { PORT: '4321' }, reuseExistingServer: !process.env.CI },
    variant('released', { appleId: '6700000000', released: true }, 4322),
    variant('moderation', { moderationUrl: 'https://moderation.example.test', moderationAnonKey: 'test-anon-key' }, 4323),
    variant('unmoderated', { moderationUrl: '', moderationAnonKey: '' }, 4324),
  ],
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, grep: /@cross/ },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, grep: /@cross/ },
  ],
});

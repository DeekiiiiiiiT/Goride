import { defineConfig, devices } from '@playwright/test';

const port = 3018;

export default defineConfig({
  testDir: './e2e',
  testMatch: /dominion-(places|find-parts-visual|research-engine|saved-page-parts|part-pictures)\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://127.0.0.1:${port}`,
    actionTimeout: 20_000,
  },
  // PW_NO_WEBSERVER=1: a copy is already served on this port (in a git worktree the vite dev server cannot start).
  webServer: process.env.PW_NO_WEBSERVER ? undefined : {
    command: `pnpm --filter @roam/admin dev --host 127.0.0.1 --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      VITE_SUPABASE_URL: 'https://example.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'ci-placeholder-publishable-key',
    },
  },
});

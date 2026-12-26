import { defineConfig, devices } from '@playwright/test';

const appleOn = process.env.PLUG_E2E_APPLE === '1';
const port = appleOn ? 3017 : 3016;
/** On a Windows worktree the live dev server can't start ("Access is denied"): PLUG_E2E_BUILT=1 checks a built copy instead. */
const built = process.env.PLUG_E2E_BUILT === '1';
const out = `build-standin-${port}`;
const standInEnv = {
  VITE_SUPABASE_URL: 'https://example.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'ci-placeholder-publishable-key',
  ...(appleOn ? { VITE_PLUG_APPLE: '1' } : {}),
};

export default defineConfig({
  testDir: './e2e',
  testMatch: appleOn
    ? /plug-auth-apple\.spec\.ts/
    : /plug-(icons|load-failed|no-signal|journeys|mobile-fit|empty|auth|home|flags|facility)\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  timeout: 300_000,
  use: {
    ...devices['Pixel 7'],
    baseURL: `http://127.0.0.1:${port}`,
    actionTimeout: 20_000,
    serviceWorkers: 'block',
  },
  webServer: {
    command: built
      ? `pnpm --filter @roam/plug exec vite build --outDir ${out} && pnpm --filter @roam/plug exec vite preview --outDir ${out} --host 127.0.0.1 --port ${port} --strictPort`
      : `pnpm --filter @roam/plug dev --host 127.0.0.1 --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    env: standInEnv,
    timeout: 120_000,
  },
});

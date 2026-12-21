import fs from 'node:fs';
import path from 'node:path';
import { loadEnv, type Plugin, type ProxyOptions } from 'vite';

/** Must match `SUPABASE_FUNCTIONS_DEV_PREFIX` path root (`/__sb`). */
const PROXY_MOUNT = '/__sb';

export function supabaseUrlFromEnv(env: Record<string, string>): string {
  const url = env.VITE_SUPABASE_URL?.trim();
  if (url) return url.replace(/\/$/, '');
  const id = env.VITE_SUPABASE_PROJECT_ID?.trim();
  if (id) return `https://${id}.supabase.co`;
  return 'http://127.0.0.1:54321';
}

export function supabaseEdgeFunctionsProxy(supabaseUrl: string): Record<string, ProxyOptions> {
  return {
    [PROXY_MOUNT]: {
      target: supabaseUrl.replace(/\/$/, ''),
      changeOrigin: true,
      secure: true,
      rewrite: (p) => p.replace(new RegExp(`^${PROXY_MOUNT}`), ''),
    },
  };
}

/** Vite mode used by the local test copy (`pnpm testcopy`, ports 5180–5183). */
export const TESTCOPY_MODE = 'testcopy';

function isLocalUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost';
  } catch {
    return false;
  }
}

/**
 * Test-copy safety lock. In `testcopy` mode Vite still loads the app's normal `.env.local`
 * (live values) underneath `.env.testcopy`, so a missing line in `.env.testcopy` silently falls
 * back to a live value. Refuse to start unless every server address is this computer.
 * Returns the reasons it refuses (empty = safe).
 */
export function testcopyEnvProblems(env: Record<string, string>): string[] {
  const problems: string[] = [];
  const url = env.VITE_SUPABASE_URL?.trim() ?? '';
  if (!url) problems.push('VITE_SUPABASE_URL is not set in .env.testcopy');
  else if (!isLocalUrl(url)) problems.push(`VITE_SUPABASE_URL is not this computer (${url})`);
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
  if (!key) problems.push('VITE_SUPABASE_PUBLISHABLE_KEY is not set in .env.testcopy');
  for (const [name, value] of Object.entries(env)) {
    if (!name.startsWith('VITE_') || !value) continue;
    if (/\.supabase\.co\b|\.supabase\.in\b/i.test(value)) {
      problems.push(`${name} points at a hosted Supabase project`);
    }
  }
  return problems;
}

/** Keys the test copy's own `.env.testcopy` must set itself (never inherited from `.env.local`). */
const TESTCOPY_REQUIRED_OWN_KEYS = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY'];

function assertTestcopySafe(mode: string, root: string): void {
  const merged = loadEnv(mode, root, '');
  // What the mode files alone set: `.env.testcopy` (+ `.env.testcopy.local`), without `.env.local`.
  const own = readModeOnlyEnv(mode, root);
  const problems = testcopyEnvProblems(merged);
  // Roam Driver and Roam Plug also merge Fleet's env files in their vite config, so check those too.
  const fleetDir = path.resolve(root, '../fleet');
  if (path.basename(root) !== 'fleet' && fs.existsSync(path.join(fleetDir, 'package.json'))) {
    for (const p of testcopyEnvProblems(loadEnv(mode, fleetDir, ''))) problems.push(`apps/fleet: ${p}`);
  }
  for (const k of TESTCOPY_REQUIRED_OWN_KEYS) {
    if (!own[k]?.trim()) problems.push(`${k} must be set in .env.testcopy itself (it would come from .env.local = live)`);
  }
  if (problems.length) {
    throw new Error(
      `Test copy safety lock: refusing to start.\n - ${problems.join('\n - ')}\n` +
        'Run `pnpm testcopy` from the repo root; it writes safe .env.testcopy files.',
    );
  }
}

function readModeOnlyEnv(mode: string, root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const names = [`.env.${mode}`, `.env.${mode}.local`];
  // Test-copy slots b/c (scripts/lib/testcopySlots.mjs): their settings reach vite as process env,
  // with a record in `.env.testcopy-b` / `.env.testcopy-c` written by the same script.
  const slot = (process.env.TESTCOPY_SLOT ?? '').trim().toLowerCase();
  if (slot && slot !== 'a') names.push(`.env.${mode}-${slot}`);
  for (const name of names) {
    const file = path.join(root, name);
    if (!fs.existsSync(file)) continue;
    for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = raw.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
      if (m) out[m[1]] = m[2].trim();
    }
  }
  return out;
}

/**
 * Vite plugin: proxy `/__sb/functions/v1/*` → Supabase Edge Functions in DEV.
 * Drop into each app's `plugins` array — no per-app server.proxy boilerplate.
 * In `testcopy` mode it also applies the test-copy safety lock and turns error reporting off.
 */
export function roamSupabaseDevProxy(): Plugin {
  return {
    name: 'roam-supabase-dev-proxy',
    config(_config, { mode }) {
      const root = process.cwd();
      const isTestcopy = mode === TESTCOPY_MODE;
      if (isTestcopy) assertTestcopySafe(mode, root);
      const env = loadEnv(mode, root, '');
      return {
        ...(isTestcopy
          ? { define: { 'import.meta.env.VITE_SENTRY_DSN': JSON.stringify('') } }
          : {}),
        server: {
          proxy: supabaseEdgeFunctionsProxy(supabaseUrlFromEnv(env)),
        },
      };
    },
  };
}

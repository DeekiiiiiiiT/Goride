#!/usr/bin/env node
/** The Android app's web files for e2e/plugapp-*.spec.ts, where a stand-in answers for the phone: node scripts/plug-app-check-files.mjs --slot=b. Never shipped. */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), app = join(root, 'apps', 'plug');
process.env.TESTCOPY_SLOT = process.argv.find((a) => a.startsWith('--slot='))?.split('=')[1] ?? 'a';
const { LOCAL_API_URL, readAppEnv } = await import('./lib/testcopyLocal.mjs');
const settings = readAppEnv(root, 'plug');
if (!settings.VITE_SUPABASE_URL?.startsWith(LOCAL_API_URL)) { console.error('Start that slot with the plug app first.'); process.exit(1); }
const r = spawnSync('pnpm', ['exec', 'vite', 'build', '--config', 'vite.phone.config.ts', '--mode', 'testcopy', '--outDir', 'dist-phone', '--emptyOutDir'], { cwd: app, stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...settings, PLUG_ALERTS_CHECK: '1' } });
if (r.status !== 0) process.exit(r.status ?? 1);
writeFileSync(join(app, 'dist-phone', 'roam-testcopy-build.txt'), 'Roam Plug TEST (local test copy). Never ship this.\n');

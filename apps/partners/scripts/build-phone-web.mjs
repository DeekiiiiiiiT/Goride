/** Builds the web files the Android app carries, into dist-phone. `--testcopy=<slot>` is for "Plug Partners TEST" only. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const slot = process.argv.find((a) => a.startsWith('--testcopy='))?.split('=')[1];
const id = `co.roam.plug.partners${slot ? '.testcopy' : ''}`;
const services = join(app, 'android', 'app', 'google-services.json');
// Without its Firebase file the app closes the moment it asks for alerts, so that build never asks.
// --with-alerts: only for e2e/partners-app.spec.ts, where a stand-in answers for the phone.
const checks = !!slot && process.argv.includes('--with-alerts');
const alerts = checks || existsSync(services) && readFileSync(services, 'utf8').includes(`"${id}"`);
if (!slot && !alerts) console.warn('\nNo google-services.json for this app: this build has no alerts and cannot be released.\n');

// The live address and public key: this app's own file, or Fleet's, as vite.config.ts reads them.
const own = ['.env.production', '.env.local'].some((f) => existsSync(join(app, f)));
if (!slot) {
  const ok = spawnSync(process.execPath, [join(app, '..', '..', 'scripts', 'assert-vite-supabase-env.mjs')], { cwd: own ? app : join(app, '..', 'fleet'), stdio: 'inherit' });
  if (ok.status !== 0) process.exit(1);
}
const test = {};
if (slot) for (const line of readFileSync(join(app, slot === 'a' ? '.env.testcopy' : `.env.testcopy-${slot}`), 'utf8').split(/\r?\n/)) { const m = /^(VITE_\w+)=(.*)$/.exec(line.trim()); if (m) test[m[1]] = m[2]; }

const r = spawnSync('pnpm', ['exec', 'vite', 'build', '--emptyOutDir', ...(slot ? ['--mode', 'testcopy'] : [])], {
  cwd: app, stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...test, ...(slot ? { TESTCOPY_SLOT: slot } : {}), PARTNERS_PHONE: '1', VITE_PHONE_ALERTS: alerts ? '1' : '0' },
});
if (r.status !== 0) process.exit(r.status ?? 1);
if (slot) writeFileSync(join(app, 'dist-phone', 'roam-testcopy-build.txt'), 'Plug Partners TEST (local test copy). Never ship this.\n');
if (!alerts || checks) writeFileSync(join(app, 'dist-phone', 'no-alerts.txt'), 'Built without google-services.json. Never ship this.\n');

/**
 * Runs the week calculator once over the test copy, as live's does every minute (live's is on Google Cloud, which the
 * test copy can't wake). Without it every week stays on "Preparing this week" in Roam Fleet.
 *   node scripts/lib/testcopyCalculator.mjs [--slot=b]    this slot, any time
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOCAL_API_URL, localSql, localStatus } from './testcopyLocal.mjs';

const waiting = () => Number(localSql('select count(*) from pgmq.q_recon_recompute'));

export function calculateWeeks(root, status) {
  const key = status?.SERVICE_ROLE_KEY || status?.SECRET_KEY;
  if (!key) throw new Error('The local stack gave no server key.');
  // Working out a week queues its last step a few seconds later, so one run never empties the queue: go on until it is.
  const end = Date.now() + 3 * 60_000;
  for (let first = true; waiting() > 0 && Date.now() < end; first = false) {
    if (!first) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3_000);
    // Deno must not manage node_modules (deno.json lets it): it swaps the installed Playwright and vite for its own.
    const r = spawnSync('deno', ['run', '--node-modules-dir=none', '--no-lock', '--allow-env', '--allow-net', '--allow-read', '--no-check', 'scripts/recon-worker-local.ts'], {
      cwd: root, encoding: 'utf8', timeout: 180_000, env: { ...process.env, SUPABASE_URL: LOCAL_API_URL, SUPABASE_SERVICE_ROLE_KEY: key },
    });
    if (r.error || r.status !== 0) throw new Error(`The week calculator failed: ${r.error?.message || String(r.stderr).slice(-600)}`);
  }
  if (waiting() > 0) throw new Error(`The week calculator left ${waiting()} weeks waiting.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  calculateWeeks(root, localStatus(root));
  console.log('Weeks calculated.');
}

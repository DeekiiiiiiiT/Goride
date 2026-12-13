#!/usr/bin/env node
/**
 * Wipe the LOCAL test copy database and rebuild it: every migration, then the fake data seeds
 * (supabase/config.toml [db.seed]), then the private test logins.
 *
 *   pnpm testcopy:reset
 *
 * Only ever touches the local Docker database (`supabase db reset --local`). Refuses to run when
 * the local stack is not running or does not answer on 127.0.0.1.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyLogins, ensureLogins, isWin, localStatus, printLogins, supabaseCli } from './lib/testcopyLocal.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const status = localStatus(root);
if (!status || !/^http:\/\/(127\.0\.0\.1|localhost):/.test(status.API_URL || '')) {
  console.error('The local test copy is not running. Start it first: pnpm testcopy');
  process.exit(1);
}

console.error('Rebuilding the local test copy database (all migrations + fake data). Takes a few minutes…');
const cli = supabaseCli();
const r = spawnSync(cli.cmd, [...cli.pre, 'db', 'reset', '--local'], { cwd: root, stdio: 'inherit', shell: isWin });
if (r.status !== 0) {
  console.error('Reset failed. Read the error above; a seed file may need updating for a new migration.');
  process.exit(1);
}

const { file, data } = ensureLogins();
const found = applyLogins(data);
if (found < 6) {
  console.error(`Only ${found} of 6 test accounts exist after the reset; check supabase/seeds/testcopy_fleet_company.sql.`);
  process.exit(1);
}
console.log('Test copy database rebuilt with fresh fake data.');
printLogins(file, data);

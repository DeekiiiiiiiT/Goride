#!/usr/bin/env node
/**
 * Wipe the LOCAL test copy database and rebuild it: every migration, then the fake data seeds
 * (supabase/config.toml [db.seed]), then the private test logins.
 *
 *   pnpm testcopy:reset             slot a
 *   pnpm testcopy:reset --slot=b    slot b (refuses if another worktree holds it; --take to override)
 *
 * Only ever touches the local Docker database (`supabase db reset`, which only resets the local stack). Refuses to run when
 * the local stack is not running or does not answer on 127.0.0.1.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LOCAL_API_URL,
  SLOT,
  TESTCOPY_ACCOUNTS,
  applyLogins,
  cliEnv,
  ensureLogins,
  isWin,
  localStatus,
  printLogins,
  slotCmd,
  supabaseCli,
} from './lib/testcopyLocal.mjs';
import { calculateWeeks } from './lib/testcopyCalculator.mjs';
import { keepJobsLocal } from './lib/testcopyJobs.mjs';
import { guardSlot } from './lib/testcopySlots.mjs';
import { runTestcopyChecks } from './testcopy-check.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

guardSlot(SLOT, root, `reset slot ${SLOT.label}`, { take: process.argv.includes('--take') });

const status = localStatus(root);
if (!status || !String(status.API_URL || '').startsWith(LOCAL_API_URL)) {
  console.error(`Test copy slot ${SLOT.label} is not running. Start it first: ${slotCmd('testcopy')}`);
  process.exit(1);
}

console.error(`Rebuilding test copy slot ${SLOT.label} (${SLOT.projectId}): all migrations + fake data. Takes a few minutes…`);
const cli = supabaseCli();
const r = spawnSync(cli.cmd, [...cli.pre, 'db', 'reset', '--local'], { cwd: root, stdio: 'inherit', shell: isWin, env: cliEnv() });
if (r.status !== 0) {
  console.error('Reset failed. Read the error above; a seed file may need updating for a new migration.');
  process.exit(1);
}

// The rebuilt database has live's addresses in its scheduled jobs again.
keepJobsLocal();

const { file, data } = ensureLogins();
const found = applyLogins(data);
if (found < TESTCOPY_ACCOUNTS.length) {
  console.error(`Only ${found} of ${TESTCOPY_ACCOUNTS.length} test accounts exist after the reset; check supabase/seeds/testcopy_fleet_company.sql.`);
  process.exit(1);
}
console.error('Calculating the fake weeks…');
try {
  calculateWeeks(root, status);
} catch (err) {
  console.error(`The fake data loaded, but its weeks were not calculated. ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
let checks;
try {
  checks = runTestcopyChecks();
} catch (err) {
  console.error(`The fake data loaded, but the health check could not run: ${err instanceof Error ? err.message : String(err)}`);
  console.error(`Check supabase/tests/testcopy_fleet_company_checks.sql, then run: ${slotCmd('testcopy:check')}`);
  process.exit(1);
}
const broken = checks.filter((r) => r.problems !== 0);
if (broken.length) {
  for (const r of broken) console.error(`FAIL  ${r.rule}  (${r.problems} wrong: ${r.fix})`);
  console.error('The fake data no longer matches live. Fix supabase/seeds/testcopy_fleet_company.sql.');
  process.exit(1);
}
console.log(`Test copy slot ${SLOT.label} rebuilt with fresh fake data (health check passed).`);
printLogins(file, data);

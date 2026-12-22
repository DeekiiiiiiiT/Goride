#!/usr/bin/env node
/**
 * Health check for the LOCAL test copy: does the fake world still follow live's rules?
 *
 *   pnpm testcopy:check             slot a
 *   pnpm testcopy:check --slot=b    slot b (read-only, so it only says who holds the slot)
 *
 * Runs supabase/tests/testcopy_fleet_company_checks.sql on the local Docker database (read-only)
 * and checks every app's .env.testcopy and every scheduled job point only at this computer. Also runs at the end of
 * pnpm testcopy:reset. Exit code 1 when any rule is broken.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_LINKS, SLOT, appEnvFile, localSql, slotCmd } from './lib/testcopyLocal.mjs';
import { jobChecks } from './lib/testcopyJobs.mjs';
import { noteSlot } from './lib/testcopySlots.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export function runTestcopyChecks() {
  const sql = readFileSync(join(root, 'supabase', 'tests', 'testcopy_fleet_company_checks.sql'), 'utf8');
  const rows = localSql(sql)
    .split(/\r?\n/)
    .filter((l) => l.includes('|'))
    .map((l) => {
      const [rule, problems, fix] = l.split('|');
      return { rule, problems: Number(problems), fix };
    });
  for (const a of APP_LINKS) {
    const file = appEnvFile(root, a.folder);
    if (!existsSync(file)) continue;
    const bad = readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter((l) => /^\s*VITE_[A-Z0-9_]+\s*=/.test(l) && /\.supabase\.(co|in)\b/i.test(l)).length;
    rows.push({ rule: `${a.app} test settings point only at this computer`, problems: bad, fix: `fix ${file}` });
  }
  rows.push(...jobChecks());
  return rows;
}

function main() {
  noteSlot(SLOT, root);
  let rows;
  try {
    rows = runTestcopyChecks();
  } catch (err) {
    console.error(`Could not run the checks: ${err instanceof Error ? err.message : String(err)}`);
    console.error(`Is test copy slot ${SLOT.label} running? Start it with: ${slotCmd('testcopy')}`);
    process.exit(1);
  }
  let broken = 0;
  for (const r of rows) {
    const ok = r.problems === 0;
    if (!ok) broken += 1;
    console.log(`${ok ? 'OK  ' : 'FAIL'}  ${r.rule}${ok ? '' : `  (${r.problems} wrong: ${r.fix})`}`);
  }
  if (!rows.length) {
    console.error('The checks returned nothing.');
    process.exit(1);
  }
  console.log(broken ? `\n${broken} rule(s) broken.` : `\nTest copy slot ${SLOT.label} fake data is healthy.`);
  process.exit(broken ? 1 : 0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();

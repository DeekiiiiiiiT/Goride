/**
 * Reads (and a few fake-data tweaks) on the LOCAL test-copy database only, through the test copy's
 * own database container. SQL goes in on stdin: Windows cuts a multi-line -c at the first line break.
 */
import { execSync } from 'node:child_process';
import { TESTCOPY_DB_CONTAINER } from '../../testcopySlot';

const container = process.env.SUPABASE_DB_CONTAINER || TESTCOPY_DB_CONTAINER;

function run(sql: string, flags: string): string {
  return execSync(`docker exec -i ${container} psql -U postgres -d postgres ${flags} -v ON_ERROR_STOP=1 -f -`, {
    input: sql,
    encoding: 'utf8',
  }).trim();
}

/** Rows as arrays of strings (tab-separated). */
export function rows(sql: string): string[][] {
  const out = run(sql, '-tA -F "\t"');
  return out ? out.split(/\r?\n/).map((l) => l.split('\t')) : [];
}

export function one(sql: string): string | null {
  return rows(sql)[0]?.[0] ?? null;
}

export function count(sql: string): number {
  return Number(one(`select count(*) from (${sql}) q`) ?? 0);
}

/** Change fake test data (used to set up a scenario, e.g. a report the fleet closed). */
export function exec(sql: string) {
  run(sql, '-q');
}

export const q = (v: string) => `'${v.replace(/'/g, "''")}'`;

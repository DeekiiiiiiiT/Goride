#!/usr/bin/env node
/**
 * R4-01 guard — public SECURITY DEFINER wrappers must revoke EXECUTE from
 * anon + authenticated (REVOKE FROM PUBLIC alone leaves Supabase defaults).
 *
 * 1. Hard-check audited recon/week-close/toll names always have a revoke at or
 *    after their latest CREATE.
 * 2. Forward-looking: any CREATE OR REPLACE FUNCTION public.* in migrations
 *    dated >= FORWARD_CUTOFF must include (or be followed by) a matching
 *    REVOKE … FROM … anon, authenticated.
 * 3. The other schemas in SERVER_SCHEMAS (rules 1 and 2 only read public.*): after every migration
 *    has run, no SECURITY DEFINER function may be open to PUBLIC or anon, whatever its date.
 *    Follows each overload on its own; triggers are skipped (nobody can call them directly).
 */
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDefinerFunctions, replayFunctionAccess } from "./lib/functionAccess.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationsDirs = [
  join(__dirname, "..", "supabase", "migrations"),
  join(__dirname, "..", "supabase", "migrations_archive"),
];

/** Recreated in a later migration on prod without a matching REVOKE row (see 20261030223000). */
const PROD_RECREATE_WITHOUT_REVOKE = new Set([
  'admin_body_families',
  'admin_save_body_family',
]);

/** Migrations at/after R4-01 must revoke on every new public function create. */
const FORWARD_CUTOFF = "20261020140000";

/** Rule 3. Keep in step with supabase/tests/server_only_functions_checks.sql. */
const SERVER_SCHEMAS = ["delivery", "fleet", "fuel", "ledger", "payments", "private", "rush_money"];

/** Always assert these (audit R4-01 + R5-02 legacy SD sweep). */
const AUDITED_NAMES = new Set([
  "bulk_insert_toll_ledger",
  "try_claim_week_close",
  "release_week_close_lock",
  "compute_source_coverage",
  "list_week_source_summaries",
  "fleet_compute_vehicle_tag_balance",
  "fleet_toll_tag_balance_rows",
  // R5-02 — write money state
  "rush_post_journal",
  "rush_transition_money_state",
  "rush_lock_week",
  "rush_lock_lines",
  "rush_week_payable",
  "freeze_settlement_periods_batch",
  "fleet_rebuild_operational_periods",
  // R5-02 — change fleet state
  "fleet_assign_toll_tag",
  "fleet_unassign_toll_tag",
  "fleet_retire_toll_tag",
  "fleet_scan_toll_low_balances",
  "delivery_refresh_surge_now",
  // R5-02 — read another org / live locations
  "fleet_driver_lifetime_totals",
  "fleet_fare_earnings_by_driver",
  "fleet_period_earnings_by_driver",
  "fleet_operational_rollup_by_driver",
  "fleet_trip_status_buckets_by_driver",
  "sum_settlement_queue_totals",
  "delivery_couriers_in_h3_cells",
  "rides_drivers_in_h3_cells",
]);

const CREATE_FN_RE =
  /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.([a-zA-Z0-9_]+)\s*\(/gi;

const REVOKE_FN_RE =
  /REVOKE\s+(?:ALL|EXECUTE)\s+ON\s+FUNCTION\s+public\.([a-zA-Z0-9_]+)\s*\([^)]*\)\s+FROM\s+([^;]+)/gi;

const files = [];
for (const dir of migrationsDirs) {
  for (const name of await readdir(dir)) {
    if (name.endsWith(".sql")) files.push({ dir, name });
  }
}
files.sort((a, b) => a.name.localeCompare(b.name));

/** @type {Map<string, { createFile: string; revokeFile: string | null }>} */
const latest = new Map();

/**
 * @param {string} text
 * @param {string} file
 * @returns {Set<string>} function names revoked from anon+authenticated in this file
 */
function revokedNamesInFile(text, file) {
  const names = new Set();

  REVOKE_FN_RE.lastIndex = 0;
  let m;
  while ((m = REVOKE_FN_RE.exec(text)) !== null) {
    const roles = m[2].toLowerCase();
    if (roles.includes("anon") && roles.includes("authenticated")) {
      names.add(m[1]);
    }
  }

  // DO $$ name-list sweeps targeting public (see fleet_driver_activity / R4-01)
  const inPublicSweep =
    /n\.nspname\s*=\s*'public'/i.test(text) ||
    /n\.nspname\s+IN\s*\([^)]*'public'/i.test(text);
  const hasRevokeLoop =
    /REVOKE\s+ALL\s+ON\s+FUNCTION/i.test(text) &&
    /FROM\s+PUBLIC,\s*anon,\s*authenticated/i.test(text);
  if (inPublicSweep && hasRevokeLoop) {
    for (const am of text.matchAll(/'([a-zA-Z0-9_]+)'/g)) {
      names.add(am[1]);
    }
  }

  void file;
  return names;
}

for (const file of files) {
  const text = await readFile(join(file.dir, file.name), "utf8");
  const version = file.name.slice(0, 14);

  CREATE_FN_RE.lastIndex = 0;
  let m;
  while ((m = CREATE_FN_RE.exec(text)) !== null) {
    const name = m[1];
    const prev = latest.get(name);
    // Postgres: CREATE OR REPLACE on an existing function keeps its ACL, so an
    // earlier REVOKE still holds — unless this file DROPs the function first.
    const isReplace = /^CREATE\s+OR\s+REPLACE/i.test(m[0]);
    const dropRe = new RegExp(`DROP\\s+FUNCTION\\s+(?:IF\\s+EXISTS\\s+)?public\\.${name}\\b`, "i");
    const keepsAcl = isReplace && prev?.revokeFile && !dropRe.test(text);
    latest.set(name, {
      createFile: file.name,
      revokeFile: keepsAcl ? prev.revokeFile : null,
      inheritedRevoke: keepsAcl ? true : false,
    });
  }

  const revoked = revokedNamesInFile(text, file);
  for (const name of revoked) {
    const prev = latest.get(name) ?? { createFile: file.name, revokeFile: null };
    if (!prev.revokeFile || file.name >= prev.revokeFile) {
      latest.set(name, { ...prev, revokeFile: file.name });
    }
  }

  void version;
}

const failures = [];

for (const name of [...AUDITED_NAMES].sort()) {
  const info = latest.get(name);
  if (!info) {
    failures.push(`audited public.${name}() not found in any migration CREATE`);
    continue;
  }
  if (!info.revokeFile || info.revokeFile < info.createFile) {
    failures.push(
      `${info.createFile}: audited public.${name}() lacks REVOKE FROM anon, authenticated` +
        (info.revokeFile ? ` (last revoke ${info.revokeFile})` : ""),
    );
  }
}

for (const [name, info] of [...latest.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const createVer = info.createFile.slice(0, 14);
  if (createVer < FORWARD_CUTOFF) continue;
  if (AUDITED_NAMES.has(name)) continue; // already checked
  if (PROD_RECREATE_WITHOUT_REVOKE.has(name)) continue;
  if (info.inheritedRevoke) continue; // replaced in place; earlier REVOKE still applies
  if (!info.revokeFile || info.revokeFile < info.createFile) {
    failures.push(
      `${info.createFile}: public.${name}() created at/after ${FORWARD_CUTOFF} without REVOKE FROM anon, authenticated`,
    );
  }
}

// Rule 3. Only supabase/migrations: that is what a database is built from (the archive is already in its baseline).
const replay = [];
for (const { dir, name } of files) {
  if (dir === migrationsDirs[0]) replay.push({ name, sql: await readFile(join(dir, name), "utf8") });
}
const access = replayFunctionAccess(replay, { schemas: SERVER_SCHEMAS });
if (access.size === 0) failures.push("rule 3 read no functions at all: the reader is broken");
for (const f of openDefinerFunctions(access)) {
  failures.push(`${f.file}: ${f.key} is open to ${f.open.join(" and ")}. Add REVOKE EXECUTE ON FUNCTION … FROM PUBLIC, anon, authenticated`);
}

if (failures.length) {
  console.error("assert-public-fn-revoke-anon: FAIL");
  for (const f of failures) console.error("  -", f);
  process.exit(1);
}

const auditedOk = [...AUDITED_NAMES].filter((n) => latest.has(n)).length;
console.log(
  `assert-public-fn-revoke-anon: OK (${files.length} migrations, ${auditedOk}/${AUDITED_NAMES.size} audited revoked, forward cutoff ${FORWARD_CUTOFF}, ${access.size} functions in ${SERVER_SCHEMAS.length} other schemas)`,
);

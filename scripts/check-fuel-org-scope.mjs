#!/usr/bin/env node
/**
 * Fails when fuel_controller loses org helpers / permission gates on money + audit routes.
 * Companion to scripts/check-toll-org-scope.mjs and FUEL_SYSTEM_AUDIT §K15.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTROLLER = path.join(
  ROOT,
  'supabase/functions/_fleet-server/fuel_controller.tsx',
);
const PERIOD_ROUTES = path.join(
  ROOT,
  'supabase/functions/_fleet-server/fuel_period_routes.ts',
);

let failed = false;

function fail(msg) {
  failed = true;
  console.error(msg);
}

if (!fs.existsSync(CONTROLLER)) {
  fail('missing fuel_controller.tsx');
} else {
  const src = fs.readFileSync(CONTROLLER, 'utf8');

  const checks = [
    [/from\s+["']\.\/org_scope\.ts["']/, 'must import org_scope helpers'],
    [/filterByOrg\s*\(/, 'read paths must call filterByOrg'],
    [/belongsToOrg\s*\(/, 'single-record paths must call belongsToOrg'],
    [/requirePlatformStaff\s*\(\s*\)/, 'admin ops must use requirePlatformStaff'],
    [
      /app\.patch\([^)]*\/transactions\/:id\/lock[^,]*,\s*requirePermission\(\s*["']transactions\.edit["']\s*\)/,
      'PATCH /transactions/:id/lock must require transactions.edit',
    ],
    [
      /app\.get\([^)]*\/fuel-reconciliation\/periods-health[^,]*,\s*requirePermission\(\s*["']fuel\.view["']\s*\)/,
      'GET /fuel-reconciliation/periods-health must require fuel.view',
    ],
    [
      /app\.get\([^)]*\/fuel-audit\/deadhead\/fleet[^,]*,\s*requirePermission\(\s*["']fuel\.view["']\s*\)/,
      'GET /fuel-audit/deadhead/fleet must require fuel.view',
    ],
    [
      /app\.get\([^)]*\/fuel-pnl-offset-backfill\/status[^,]*,\s*requirePlatformStaff\(\s*\)/,
      'GET /fuel-pnl-offset-backfill/status must requirePlatformStaff',
    ],
    [
      /app\.post\([^)]*\/geo\/geocode[^,]*,\s*requirePermission\(\s*["']fuel\.edit_entry["']\s*\)/,
      'POST /geo/geocode must require fuel.edit_entry',
    ],
    [
      /app\.post\([^)]*\/geo\/reverse-geocode[^,]*,\s*requirePermission\(\s*["']fuel\.edit_entry["']\s*\)/,
      'POST /geo/reverse-geocode must require fuel.edit_entry',
    ],
    [/assertGeoRateLimit/, 'geocode routes must enforce assertGeoRateLimit'],
  ];

  for (const [re, msg] of checks) {
    if (!re.test(src)) fail(`fuel_controller.tsx: ${msg}`);
  }

  // The old Resolution Queue routes are retired (Dominion Fuel revamp S6): they must not come back.
  for (const gone of ['/admin/spatial-review-queue', '/learnt-locations', '/admin/evidence-inbox/', '/stations/promote-learnt', '/admin/bulk-assign-station']) {
    if (src.includes(`\${BASE_PATH}${gone}`)) fail(`fuel_controller.tsx: retired route ${gone} is back`);
  }
}

if (!fs.existsSync(PERIOD_ROUTES)) {
  fail('missing fuel_period_routes.ts');
} else {
  const routes = fs.readFileSync(PERIOD_ROUTES, 'utf8');
  if (!/function snapshotBelongsToOrg/.test(routes)) {
    fail('fuel_period_routes.ts: recompute and backfill must use snapshotBelongsToOrg');
  }
  if (!/snapshotBelongsToOrg\(snap/.test(routes)) {
    fail('fuel_period_routes.ts: snapshot org check is not called');
  }
  if (/if\s*\(\s*snapOrg\s*&&\s*snapOrg\s*!==\s*orgId\s*\)/.test(routes)) {
    fail('fuel_period_routes.ts: org filter must fail closed when the stamp is missing');
  }
}

if (failed) {
  console.error('fuel org-scope check failed');
  process.exit(1);
}
console.log('fuel org-scope OK');

#!/usr/bin/env node
/**
 * A fuel week that cost a lot locks like any other (Second approval was removed 26 Dec 2026).
 * Calls the real server on the LOCAL test copy, for a made-up company, and removes everything after.
 *   node scripts/fuel-big-week-locks-checks.mjs --slot=a     (the slot this worktree holds)
 */
import { randomUUID } from 'node:crypto';
import { LOCAL_API_URL, call, check, localSql, q, result, runtimeEnv } from './lib/driverBankChecks.mjs';

const ORG = randomUUID();
const WEEK = '2025-03-03';
const NEXT = '2025-03-10';
const cronKey = runtimeEnv('FLEET_CRON_SECRET') || runtimeEnv('CRON_SECRET');
const cron = async (path) => {
  const r = await fetch(`${LOCAL_API_URL}/functions/v1/fleet-fuel${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Fleet-Cron-Secret': cronKey }, body: '{}' });
  return { status: r.status, j: await r.json().catch(() => ({})) };
};
const clean = JSON.stringify({ 'data-quality': { actionable: 0 }, finalize: { actionable: 0 } });
const week = (start, end) => localSql(`insert into public.fuel_reconciliation_period (id, org_id, week_start, week_end, status, total_spend, gas_card_spend, counts, leakage_reviewed_at)
  values (${q(`${ORG}:${start}`)}, ${q(ORG)}, ${q(start)}, ${q(end)}, 'ready', 60000, 60000, ${q(clean)}::jsonb, now())`);
const state = (start) => localSql(`select status from public.fuel_reconciliation_period where id=${q(`${ORG}:${start}`)}`);
const until = async (fn, want) => { for (let i = 0; i < 20; i++) { if (fn() === want) return true; await new Promise((r) => setTimeout(r, 1000)); } return false; };

try {
  // A lock already waiting when this goes live, saved by the old server with its J$50,000 rule and two approvers.
  week(WEEK, '2025-03-09');
  localSql(`insert into public.fuel_period_job (period_id, org_id, kind, state, idempotency_key, period_version, cursor, updated_at)
    values (${q(`${ORG}:${WEEK}`)}, ${q(ORG)}, 'finalize', 'queued', ${q(randomUUID())}, 1, '{"snapshots":[],"totalSpend":60000,"secondApproverThreshold":50000,"soleApprover":false}', now() - interval '1 day')`);
  const swept = await cron('/fuel/period-jobs/sweep');
  const locked = await until(() => state(WEEK), 'locked');
  check('a J$60,000 week locks with no second person', locked, [swept, localSql(`select state||' '||failures::text from public.fuel_period_job where org_id=${q(ORG)}`)]);
  check('nothing about a second approval is written on it', localSql(`select count(*) from public.fuel_period_audit where org_id=${q(ORG)} and action in ('second_approve','sole_approver_ack')`) === '0');

  // The morning lock no longer skips it either.
  week(NEXT, '2025-03-16');
  const auto = await cron(`/fuel/periods/auto-close?orgId=${ORG}`);
  check('the morning lock never says it needs approval', auto.status === 200 && !JSON.stringify(auto.j).includes('needs_approval'), auto);

  const gone = await call('GET', '/fleet-core/fuel/dual-approval');
  check('the setting is gone from the server', gone.status === 404, gone.text);
  const gone2 = await call('POST', `/fleet-fuel/fuel/periods/${encodeURIComponent(`${ORG}:${WEEK}`)}/second-approve`, {});
  check('nobody can record a second approval', gone2.status === 404, gone2.text);
  const pay = await call('GET', '/fleet-pay/settlements/approval-settings');
  check('the separate rule for paying drivers still answers', pay.status === 200, pay.text);
} finally {
  localSql(`delete from public.fuel_period_audit where org_id=${q(ORG)}; delete from public.fuel_period_job where org_id=${q(ORG)}; delete from public.fuel_reconciliation_period where org_id=${q(ORG)}; delete from public.kv_store_37f42386 where key like ${q(`%${ORG}%`)}`);
}
result();

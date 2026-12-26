/** Shared by the driver bank payment checks: they only ever run on the LOCAL test copy, in this worktree's own slot. */
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DB_CONTAINER, LOCAL_API_URL, SLOT, ensureLogins, localSql } from './testcopyLocal.mjs';
import { guardSlot } from './testcopySlots.mjs';

export { LOCAL_API_URL, localSql };
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
guardSlot(SLOT, root, `run checks on slot ${SLOT.label}`);
const FN = `${LOCAL_API_URL}/functions/v1`;
export const ORG = 'a7e50000-0000-4000-8000-000000000001';
export const D = (n) => `a7e50001-0000-4000-8000-000000000${n}`;
export const WEEK = '2026-12-14';
export const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const env = spawnSync('docker', ['inspect', DB_CONTAINER.replace('supabase_db_', 'supabase_edge_runtime_'), '--format', '{{range .Config.Env}}{{println .}}{{end}}'], { encoding: 'utf8' }).stdout;
/** One setting of the running server functions. */
export const runtimeEnv = (name) => (env.split('\n').find((l) => l.startsWith(name + '=')) || '').slice(name.length + 1).trim();
export const ANON = runtimeEnv('SUPABASE_ANON_KEY');
if (!ANON) throw new Error('Is the test copy running? Its keys were not found.');

let passed = 0;
const failures = [];
export function check(name, ok, detail) {
  if (ok) { passed++; console.log(`ok    ${name}`); }
  else { failures.push(name); console.log(`FAIL  ${name}\n      ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`.slice(0, 900)); }
}
const { data: logins } = ensureLogins();
export async function signIn(email, key) {
  const r = await fetch(`${LOCAL_API_URL}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: logins.accounts[key].password }) });
  const j = await r.json();
  if (!r.ok) throw new Error(`sign in ${key}: ${j.msg || r.status}`);
  return j.access_token;
}
export const owner = await signIn('testfleet-owner@local.test', 'fleetOwner');
export async function call(method, path, body, token = owner) {
  const r = await fetch(`${FN}${path}`, { method, headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let j; try { j = JSON.parse(text); } catch { j = { raw: text.slice(0, 300) }; }
  return { status: r.status, j, text };
}
export const BC = '/fleet-ops/bank-cards';
export const PAY = '/fleet-pay/settlements';
export const period = (driver, week = WEEK) => JSON.parse(localSql(`select json_build_object('owed', -settlement_amount, 'paid', settlement_paid, 'back', cash_returned, 'v', row_version) from ledger.driver_financial_periods where driver_id=${q(driver)} and period_anchor=${q(week)}`));
export const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;
export const plusDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const today = new Date(Date.now() - 5 * 36e5).toISOString().slice(0, 10);
export const undo = async (body) => call('POST', `${PAY}/reverse`, { reason: 'check clean-up', idempotencyKey: randomUUID(), ...body });
export const collect = (driver, amount, extra = {}) => call('POST', `${PAY}/collect`, { driverId: driver, weekAnchor: WEEK, amount, method: 'Bank Transfer', reference: 'R1', idempotencyKey: randomUUID(), ...extra });
export const pay = (driver, amount, extra = {}) => call('POST', `${PAY}/pay`, { driverId: driver, weekAnchor: WEEK, amount, method: 'Bank Transfer', reference: `REF${randomUUID().slice(0, 6).toUpperCase()}`, expectedOutstanding: -period(driver).owed, idempotencyKey: randomUUID(), ...extra });
export function result() {
  console.log(`\n${passed} of ${passed + failures.length} checks pass`);
  process.exit(failures.length ? 1 : 0);
}

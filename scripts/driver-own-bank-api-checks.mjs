#!/usr/bin/env node
/**
 * The driver's own bank account, called for real on the LOCAL test copy
 * (docs/plans/driver-bank-payments.md §10, tests 35 and 36, rules 32 and 33).
 *   node scripts/driver-own-bank-api-checks.mjs --slot=b
 * Uses Andre and Tanya, and puts their accounts and weeks back at the end.
 */
import { randomUUID } from 'node:crypto';
import { ANON, D, LOCAL_API_URL, ORG, PAY, WEEK, call, check, localSql, near, pay, period, q, result, signIn, today, undo } from './lib/driverBankChecks.mjs';

const OWN = '/fleet-ops/driver-bank-account';
const [andre, tanya] = [D('003'), D('104')];
const [aTok, kTok, mTok, iTok] = await Promise.all([
  signIn('testfleet-driver@local.test', 'fleetDriver'), signIn('testfleet-keisha@local.test', 'fleetDriverKeisha'),
  signIn('testfleet-manager@local.test', 'fleetManager'), signIn('testfleet-independent@local.test', 'independentDriver'),
]);
const clear = () => localSql(`delete from fleet.driver_bank_accounts where organization_id=${q(ORG)} and driver_id in (${[andre, tanya, D('102')].map(q).join(',')})`);
const good = { accountName: 'Andre Test', bankName: 'Sagicor', branch: 'Half Way Tree', accountNumber: '5544332211', accountNumberAgain: '5544332211', accountType: 'savings', seen: null };
const save = (over = {}, t = aTok) => call('PUT', OWN, { ...good, ...over }, t);
const fleet = (id, t) => call('GET', `/fleet-core/drivers/${id}/bank-account`, undefined, t);
const tick = (id, changedAt, t) => call('POST', `/fleet-core/drivers/${id}/bank-account/checked`, { changedAt }, t);
const payouts = (id) => localSql(`select count(*) from ledger.settlement_movements where organization_id=${q(ORG)} and driver_id=${q(id)} and kind='pay'`);
clear();
// Fresh fake data closes WEEK once its next Monday has passed: open it for this driver, and put it back at the end.
const tanyaWeek = `organization_id=${q(ORG)} and period_anchor=${q(WEEK)} and driver_id=${q(tanya)}`;
const wasClosed = localSql(`select closed_at from ledger.driver_financial_periods where ${tanyaWeek} and status='closed'`);
if (wasClosed) localSql(`update ledger.driver_financial_periods set status='open', closed_at=null where ${tanyaWeek}`);
const before = period(tanya).owed;
let paid = '';
try {
  // 35. The driver saves it
  check('35 nothing yet', (await call('GET', OWN, undefined, aTok)).j.data === null);
  for (const [name, over, field] of [
    ['the numbers must match', { accountNumberAgain: '5544332212' }, 'accountNumberAgain'], ['the second number is needed', { accountNumberAgain: undefined }, 'accountNumberAgain'],
    ['only digits', { accountNumber: '55-44', accountNumberAgain: '55-44' }, 'accountNumber'], ['a branch is needed', { branch: ' ' }, 'branch'],
    ['a bank is needed', { bankName: '' }, 'bankName'], ['a name is needed', { accountName: '' }, 'accountName'], ['savings or chequing', { accountType: 'gold' }, 'accountType'],
  ]) {
    const r = await save(over);
    check(`35 ${name}`, r.status === 400 && r.j.field === field, r.j);
  }
  const first = await save({ driverId: tanya, driverIds: [tanya], org: 'x' });
  check('35 saved, and only the last 4 come back', first.status === 200 && first.j.data.last4 === '2211' && !first.text.includes(good.accountNumber), first.text);
  check('35 it is saved for the person signed in, never the one named', localSql(`select string_agg(driver_id, ',') from fleet.driver_bank_accounts where account_number='5544332211'`) === andre);
  const raw = await fetch(`${LOCAL_API_URL}/functions/v1${OWN}`, { headers: { apikey: ANON, Authorization: `Bearer ${aTok}` } });
  const rawText = await raw.text();
  check('35 reading it back: last 4, never stored on the way', /no-store/.test(raw.headers.get('cache-control') || '') && !rawText.includes(good.accountNumber) && /"last4":"2211"/.test(rawText), rawText);
  check('35 another driver sees only their own', (await call('GET', OWN, undefined, kTok)).j.data === null);
  const again = await save();
  check('35 a second tap changes nothing', again.status === 200 && again.j.data.seen === first.j.data.seen, again.j);
  const stale = await save({ accountNumber: '777788889999', accountNumberAgain: '777788889999' });
  check('35 an old screen can not save over it', stale.status === 409 && stale.j.code === 'STALE_DETAILS', stale.j);
  const change = await save({ accountNumber: '777788889999', accountNumberAgain: '777788889999', seen: first.j.data.seen });
  check('35 changed', change.status === 200 && change.j.data.last4 === '9999', change.j);
  const both = await Promise.all(['100000001', '100000002'].map((n) => save({ accountNumber: n, accountNumberAgain: n, seen: change.j.data.seen })));
  check('35 two phones at once: one wins', both.map((r) => r.status).sort().join() === '200,409', both.map((r) => r.j));
  check('35 an owner or an independent driver has none', (await call('GET', OWN)).status === 403 && (await save({}, iTok)).status === 403);
  const anon = await fetch(`${LOCAL_API_URL}/functions/v1${OWN}`, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } });
  check('35 nobody signed in gets nothing', anon.status === 401, anon.status);
  const log = localSql(`select coalesce(string_agg(row_to_json(a)::text, ' '), '') from (select * from public.kv_store_37f42386 where value::text like '%driver_bank_account_changed%') a`);
  const found = log || localSql(`select coalesce(string_agg(row_to_json(a)::text, ' '), '') from platform.admin_audit_log a where a::text like '%driver_bank_account_changed%'`);
  check('35 the log has the last 4 before and after, never the number', /••2211, after ••9999/.test(found) && !/5544332211|777788889999/.test(found), found.slice(0, 600));

  // 35. The fleet sees it
  const seen = await fleet(andre);
  check('35 the owner sees all of it, to be checked', /^10000000[12]$/.test(seen.j.data?.accountNumber) && seen.j.data.needsCheck === true && !!seen.j.data.changedAt, seen.j);
  check('35 a driver can not tick it', (await tick(andre, seen.j.data.changedAt, aTok)).status === 403);

  // Rule 32: the first transfer after a change
  localSql(`insert into fleet.driver_bank_accounts (organization_id, driver_id, account_name, bank_name, branch, account_number, account_type) values (${q(ORG)}, ${q(tanya)}, 'Tanya Test', 'NCB', 'Main', '121212121', 'savings')`);
  check('35 a copied account that never changed needs no tick', (await fleet(tanya)).j.data?.needsCheck === false);
  localSql(`update fleet.driver_bank_accounts set details_changed_at = now() where driver_id=${q(tanya)}`);
  const n = payouts(tanya);
  const owed = -before;
  const no = await pay(tanya, owed);
  check('35 a bank transfer waits for the check', no.status === 409 && no.j.code === 'ACCOUNT_NOT_CHECKED', no.j);
  const run = await call('POST', `${PAY}/runs`, { idempotencyKey: randomUUID(), kind: 'pay', method: 'Bank Transfer', reference: 'RUN1', effectiveDate: today, rows: [{ driverId: tanya, weekAnchor: WEEK, amount: owed, expectedOutstanding: owed }] });
  check('35 so does paying several at once', run.j.summary?.failed === 1 && /bank account changed/.test(JSON.stringify(run.j.rows)), run.j);
  check('35 and nothing was saved', payouts(tanya) === n && near(period(tanya).owed, before), [n, payouts(tanya)]);
  const old = await tick(tanya, '2026-01-01T00:00:00Z');
  check('35 a tick for older details is refused', old.status === 409 && old.j.code === 'STALE_DETAILS', old.j);
  const at = (await fleet(tanya)).j.data.changedAt;
  const ok = await tick(tanya, at, mTok);
  check('35 checked with the driver', ok.status === 200 && (await fleet(tanya)).j.data.needsCheck === false && (await tick(tanya, at)).status === 200, ok.j);
  const yes = await pay(tanya, owed);
  paid = yes.j.movement?.id || localSql(`select id from ledger.settlement_movements where organization_id=${q(ORG)} and driver_id=${q(tanya)} and kind='pay' order by created_at desc limit 1`);
  check('35 then it can be paid', yes.status === 200, yes.j);
} catch (e) {
  check('the script ran to the end', false, e.stack || String(e));
}
for (let i = 0; paid && i < 5; i++) {
  if ((await undo({ movementId: paid })).status === 200) break;
  await new Promise((r) => setTimeout(r, 2000));
}
clear();
if (wasClosed) localSql(`update ledger.driver_financial_periods set status='closed', closed_at=${q(wasClosed)} where ${tanyaWeek}`);
check('every week is back as it was', near(period(tanya).owed, before), [before, period(tanya)]);
result();

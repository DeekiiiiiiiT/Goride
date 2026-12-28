#!/usr/bin/env node
/**
 * "Not seen in the bank" (F9, docs/plans/driver-bank-payments.md test 23), called for real on the LOCAL test copy.
 *   node scripts/driver-not-seen-api-checks.mjs --slot=b     (the slot this worktree holds)
 * Its own bank account, lines and payments; everything it adds is removed at the end.
 */
import { randomUUID } from 'node:crypto';
import { ANON, BC, D, LOCAL_API_URL, ORG, call, check, localSql, near, plusDays, q, result, signIn, today } from './lib/driverBankChecks.mjs';

const acct = randomUUID(), upload = randomUUID(), collectId = randomUUID(), payId = randomUUID();
const lineIn = randomUUID(), lineFar = randomUUID(), lineOut = randomUUID(), lineCard = randomUUID(), card = randomUUID();
const day = plusDays(today, -40);
const line = (id, account, on, amount) => `(${q(id)}, ${q(ORG)}, ${q(account)}, ${q(upload)}, ${q(on)}, 'NOT SEEN CHECK', 'Not seen check', ${amount}, ${q(id)}, ${amount > 0 ? "'other_in'" : "'spending'"}, 'to_review')`;
const move = (id, kind, minor) => `(${q(id)}, ${q(ORG)}, ${q(D('003'))}, '2026-10-26', ${q(kind)}, ${minor}, 'Bank Transfer', ${q(`ns-${id}`)}, 'posted', '{"paidOn":"${day}"}')`;
const list = async (token) => call('GET', `${BC}/not-seen`, undefined, token);
const find = (amount, on = day, token) => call('GET', `${BC}/not-seen/lines?amount=${amount}&day=${on}`, undefined, token);
const mine = (r) => (r.j.data?.items || []).filter((x) => [collectId, payId].includes(x.id));

try {
  localSql(`insert into fleet.money_accounts (id, organization_id, kind, bank_name, nickname) values (${q(acct)}, ${q(ORG)}, 'bank', 'Test Bank', 'Not seen'), (${q(card)}, ${q(ORG)}, 'card', 'Test Bank', 'Not seen card');
    insert into fleet.statement_uploads (id, organization_id, account_id, file_name, file_sha256, format, period_from, period_to) values (${q(upload)}, ${q(ORG)}, ${q(acct)}, 'ns.csv', ${q(upload)}, 'csv', ${q(plusDays(today, -100))}, ${q(plusDays(day, 9))});
    insert into ledger.settlement_movements (id, organization_id, driver_id, period_anchor, kind, amount_minor, method, idempotency_key, status, metadata) values ${move(collectId, 'collect', 420017)}, ${move(payId, 'pay', 1260023)};
    insert into fleet.statement_lines (id, organization_id, account_id, upload_id, posted_on, description, display_text, amount, fingerprint, kind, status) values
      ${line(lineIn, acct, plusDays(day, 12), 4200.17)}, ${line(lineFar, acct, plusDays(day, -46), 4200.17)}, ${line(lineOut, acct, plusDays(day, 1), -12600.23)}, ${line(lineCard, card, day, 4200.17)};`);

  {
    const early = mine(await list());
    check('statements up to day 9: the driver\'s payment is "not yet", the payout waits', early.length === 1 && early[0].id === collectId && early[0].stage === 'yet', early);
  }
  localSql(`update fleet.statement_uploads set period_to = ${q(plusDays(day, 10))} where id = ${q(upload)}`);
  const r = await list();
  const c = mine(r).find((x) => x.id === collectId), p = mine(r).find((x) => x.id === payId);
  check('statements up to day 10: both listed, in dollars', near(c?.amount, 4200.17) && near(p?.amount, 12600.23) && c.kind === 'collect' && p.kind === 'payout' && c.days === 40 && c.driverName === 'Andre Campbell' && c.weeks[0] === '2026-10-26' && c.stage === 'missing' && p.stage === 'missing', r.j);
  check('no cents field and no company in the answer', !('amountMinor' in (c || {})) && !r.text.includes(ORG), c);

  const f = await find(4200.17);
  check('find it: that amount, 45 days, bank accounts only', f.j.items?.length === 1 && f.j.items[0].id === lineIn, f.j);
  check('find it: money out is found by its minus', (await find(-12600.23)).j.items?.[0]?.id === lineOut && (await find(12600.23)).j.items?.length === 0);
  for (const [a, d] of [['abc', day], ['0', day], ['5', 'soon']]) check(`a wrong question is refused (${a}, ${d})`, (await find(a, d)).status === 400);

  const driver = await signIn('testfleet-driver@local.test', 'fleetDriver');
  check('a driver can not read the list or look', (await list(driver)).status === 403 && (await find(4200.17, day, driver)).status === 403);
  const anon = await fetch(`${LOCAL_API_URL}/functions/v1${BC}/not-seen`, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } });
  check('nobody signed in: refused', anon.status === 401, anon.status);
  const direct = await fetch(`${LOCAL_API_URL}/rest/v1/rpc/svc_bank_payments_not_seen`, { method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${driver}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_org: ORG }) });
  check('the database function is closed to app users', [401, 403, 404].includes(direct.status), direct.status);

  const before = localSql(`select coalesce(sum(settlement_amount),0) from ledger.driver_financial_periods where organization_id=${q(ORG)}`);
  const l1 = await call('POST', `${BC}/lines/${lineIn}/driver-transfer`, { movementIds: [collectId] });
  const l2 = await call('POST', `${BC}/lines/${lineOut}/driver-payout`, { movementId: payId });
  check('both link, though that week is not open', l1.status === 200 && l2.status === 200, [l1.j, l2.j]);
  check('linked: off the list, and no balance moved', mine(await list()).length === 0 && before === localSql(`select coalesce(sum(settlement_amount),0) from ledger.driver_financial_periods where organization_id=${q(ORG)}`));
  check('a linked line is not offered again', (await find(4200.17)).j.items?.length === 0);
} finally {
  localSql(`delete from fleet.statement_lines where upload_id=${q(upload)};
    delete from fleet.driver_payment_parts where movement_id in (${q(collectId)}, ${q(payId)});
    delete from fleet.driver_payments where source_id in (${q(lineIn)}, ${q(lineOut)});
    delete from ledger.settlement_movements where id in (${q(collectId)}, ${q(payId)});
    delete from fleet.statement_uploads where id=${q(upload)}; delete from fleet.money_accounts where id in (${q(acct)}, ${q(card)});`);
}
result();

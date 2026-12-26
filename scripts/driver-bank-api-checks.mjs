#!/usr/bin/env node
/**
 * Driver bank payments, called for real on the LOCAL test copy (docs/plans/driver-bank-payments.md §10).
 *   node scripts/driver-bank-api-checks.mjs --slot=b     (the slot this worktree holds)
 * Uses the fake company's drivers, makes its own bank account, and puts every week back at the end.
 */
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DB_CONTAINER, LOCAL_API_URL, SLOT, ensureLogins, localSql } from './lib/testcopyLocal.mjs';
import { guardSlot } from './lib/testcopySlots.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
guardSlot(SLOT, root, `run checks on slot ${SLOT.label}`);
const FN = `${LOCAL_API_URL}/functions/v1`;
const ORG = 'a7e50000-0000-4000-8000-000000000001';
const D = (n) => `a7e50001-0000-4000-8000-000000000${n}`;
const WEEK = '2026-12-14';
const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const env = spawnSync('docker', ['inspect', DB_CONTAINER.replace('supabase_db_', 'supabase_edge_runtime_'), '--format', '{{range .Config.Env}}{{println .}}{{end}}'], { encoding: 'utf8' }).stdout;
const ANON = (env.split('\n').find((l) => l.startsWith('SUPABASE_ANON_KEY=')) || '').slice(18).trim();
if (!ANON) throw new Error('Is the test copy running? Its keys were not found.');

let passed = 0;
const failures = [];
function check(name, ok, detail) {
  if (ok) { passed++; console.log(`ok    ${name}`); }
  else { failures.push(name); console.log(`FAIL  ${name}\n      ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`.slice(0, 900)); }
}
const { data: logins } = ensureLogins();
async function signIn(email, key) {
  const r = await fetch(`${LOCAL_API_URL}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: logins.accounts[key].password }) });
  const j = await r.json();
  if (!r.ok) throw new Error(`sign in ${key}: ${j.msg || r.status}`);
  return j.access_token;
}
const owner = await signIn('testfleet-owner@local.test', 'fleetOwner');
async function call(method, path, body, token = owner) {
  const r = await fetch(`${FN}${path}`, { method, headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let j; try { j = JSON.parse(text); } catch { j = { raw: text.slice(0, 300) }; }
  return { status: r.status, j, text };
}
const BC = '/fleet-ops/bank-cards';
const PAY = '/fleet-pay/settlements';
const period = (driver, week = WEEK) => JSON.parse(localSql(`select json_build_object('owed', -settlement_amount, 'paid', settlement_paid, 'back', cash_returned, 'v', row_version) from ledger.driver_financial_periods where driver_id=${q(driver)} and period_anchor=${q(week)}`));
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;
const plusDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const today = new Date(Date.now() - 5 * 36e5).toISOString().slice(0, 10);
const reversed = [];
const undo = async (body) => call('POST', `${PAY}/reverse`, { reason: 'check clean-up', idempotencyKey: randomUUID(), ...body });
const collect = (driver, amount, extra = {}) => call('POST', `${PAY}/collect`, { driverId: driver, weekAnchor: WEEK, amount, method: 'Bank Transfer', reference: 'R1', idempotencyKey: randomUUID(), ...extra });
const pay = (driver, amount, extra = {}) => call('POST', `${PAY}/pay`, { driverId: driver, weekAnchor: WEEK, amount, method: 'Bank Transfer', reference: `REF${randomUUID().slice(0, 6).toUpperCase()}`, expectedOutstanding: -period(driver).owed, idempotencyKey: randomUUID(), ...extra });

const acct = await call('POST', `${BC}/accounts`, { kind: 'bank', bankName: 'Test Bank', nickname: `Checks ${randomUUID().slice(0, 4)}`, last4: '1234' });
const accountId = acct.j.id;
let fileNo = 0;
async function upload(lines, extra = {}) {
  const sha = createHash('sha256').update(`${accountId}${fileNo++}${randomUUID()}`).digest('hex');
  return call('POST', `${BC}/statements`, { accountId, fileName: `check-${fileNo}.csv`, fileSha256: sha, format: 'csv', lines: lines.map(([postedOn, amount, description]) => ({ postedOn, amount, description })), ...extra });
}
const lineBy = async (description) => {
  const id = localSql(`select id from fleet.statement_lines where account_id=${q(accountId)} and description=${q(description)} order by created_at desc limit 1`);
  const r = await call('GET', `${BC}/lines/${id}`);
  return r.j.data || r.j.line || r.j;
};
const one = async (amount, description, day = today) => { const r = await upload([[day, amount, description]]); if (r.status !== 200) console.log('      upload', r.status, r.text.slice(0, 300)); return lineBy(description); };
const restore = (id) => call('POST', `${BC}/lines/${id}/restore`, {});

const setup = localSql(`select coalesce(json_object_agg(right(driver_id,3), settlement_amount),'{}') from ledger.driver_financial_periods where period_anchor=${q(WEEK)} and organization_id=${q(ORG)}`);
try {
  check('a bank account is added', acct.status === 200 && accountId, acct.j);

  // 1. Logged, both names in the line → linked by Roam, balance unchanged
  {
    const andre = D('003');
    const c1 = await collect(andre, 1433.5);
    check('1 the payment is logged', c1.status === 200 && near(period(andre).owed, 0), [c1.j, period(andre)]);
    const before = localSql(`select count(*) from ledger.settlement_movements where organization_id=${q(ORG)}`);
    const l = await one(1433.5, 'TRF FROM ANDRE CAMPBELL T1');
    check('1 linked by Roam', l.status === 'linked' && l.linkType === 'driver_transfer' && l.decidedBy === 'roam', l);
    check('1 the line shows driver and week', l.driver?.driverName === 'Andre Campbell' && l.driver?.weeks?.[0]?.week === WEEK, l.driver);
    check('1 no money moved', near(period(andre).owed, 0) && before === localSql(`select count(*) from ledger.settlement_movements where organization_id=${q(ORG)}`));
    // 20. Unlink, upload the same line → nothing changes
    const un = await restore(l.id);
    const l2 = await lineBy('TRF FROM ANDRE CAMPBELL T1');
    check('20 unlink puts it back to To review, payment stays', un.status === 200 && l2.status === 'to_review' && near(period(andre).owed, 0), [un.j, l2]);
    const again = await upload([[today, 1433.5, 'TRF FROM ANDRE CAMPBELL T1']]);
    check('20 the same line again adds nothing', again.status === 409, again.j);
    const relink = await call('POST', `${BC}/lines/${l.id}/driver-transfer`, { movementIds: [c1.j.movement.id] });
    check('link again by hand', relink.status === 200 && (await lineBy('TRF FROM ANDRE CAMPBELL T1')).status === 'linked', relink.j);
    const r = await undo({ movementId: c1.j.movement.id });
    const l3 = await lineBy('TRF FROM ANDRE CAMPBELL T1');
    check('21 reverse frees the line with the reason', r.status === 200 && l3.status !== 'linked' && near(period(andre).owed, 1433.5), [r.j, l3.status, l3.reviewNote, period(andre)]);
    await call('POST', `${BC}/lines/${l.id}/ignore`, { reason: 'Personal' });
  }
  // 2. Only the last name → suggested
  {
    const k = D('102');
    const c1 = await collect(k, 566);
    const l = await one(566, 'TRF BROWN T2');
    check('2 last name only is suggested', l.status === 'suggested' && l.suggestion?.type === 'driver' && l.suggestion.choice.kind === 'logged', l);
    const acc = await call('POST', `${BC}/lines/accept-suggested`, { ids: [l.id] });
    check('2 accept links it', acc.j.done?.length === 1 && (await lineBy('TRF BROWN T2')).linkType === 'driver_transfer', acc.j);
    await undo({ movementId: c1.j.movement.id });
    await call('POST', `${BC}/lines/${l.id}/ignore`, { reason: 'Personal' });
  }
  // 3. Two drivers, same amount → suggestion with both
  {
    const a = await collect(D('106'), 500.25);
    const b = await collect(D('103'), 500.25);
    const l = await one(500.25, 'CREDIT T3');
    check('3 both listed', l.status === 'suggested' && l.suggestion?.others?.length === 1, l);
    await undo({ movementId: a.j.movement.id }); await undo({ movementId: b.j.movement.id });
    await call('POST', `${BC}/lines/${l.id}/ignore`, { reason: 'Personal' });
  }
  // 5/7/11/21. Nothing logged: full name, more than owed → log, keep the extra, use it, reverse
  {
    const kemar = D('109');
    const l = await one(6000, 'TRF KEMAR FRANCIS T5');
    const s = l.suggestion;
    check('5 log it is suggested, oldest week first', l.status === 'suggested' && s?.choice?.kind === 'log' && near(s.choice.weeks[0].amount, 5187.5) && near(s.choice.kept, 812.5), s);
    const bulk = await call('POST', `${BC}/lines/accept-suggested`, { ids: [l.id] });
    check('a log is never accepted in bulk', bulk.j.failed?.length === 1 && near(period(kemar).owed, 5187.5), bulk.j);
    const opt = (await call('GET', `${BC}/lines/${l.id}/driver-options`)).j.data;
    const mine = opt?.drivers?.find((d) => d.id === kemar);
    check('the window offers the driver and week', opt?.direction === 'in' && opt.suggestedDriverId === kemar && near(mine?.weeks?.[0]?.owed, 5187.5), opt);
    const w = { week: WEEK, amount: 5187.5, owed: 5187.5, rowVersion: mine?.weeks?.[0]?.rowVersion };
    const wrong = await call('POST', `${BC}/lines/${l.id}/driver-transfer`, { driverId: kemar, weeks: [w], kept: 100 });
    check('parts that do not add up are refused', wrong.status === 400 && near(period(kemar).owed, 5187.5), wrong.j);
    const stale = await call('POST', `${BC}/lines/${l.id}/driver-transfer`, { driverId: kemar, weeks: [{ ...w, owed: 5000 }], kept: 812.5 });
    check('an old amount owed is refused', stale.status === 409 && near(period(kemar).owed, 5187.5), stale.j);
    const [x, y] = await Promise.all([1, 2].map(() => call('POST', `${BC}/lines/${l.id}/driver-transfer`, { driverId: kemar, weeks: [w], kept: 812.5 })));
    const count = localSql(`select count(*) from fleet.driver_payments where source_id=${q(l.id)} and status='posted'`);
    check('11 pressed twice saves once', [x, y].some((r) => r.status === 200) && count === '1', [x.j, y.j, count]);
    check('7 the week goes to zero, not over', near(period(kemar).owed, 0), period(kemar));
    const kept = (await call('GET', `/fleet-pay/driver-payments/kept?driverId=${kemar}`)).j;
    const row = (kept.items || kept.data || kept)[0];
    check('7 the extra shows as kept', near(row?.kept, 812.5), kept);
    const over = await call('POST', `/fleet-pay/driver-payments/${row?.paymentId}/use-kept`, { weekAnchor: WEEK, amount: 900, seenKept: 812.5, expectedOutstanding: 0 });
    check('7 more than is kept can not be used', over.status >= 400, over.j);
    const part = localSql(`select movement_id from fleet.driver_payment_parts where payment_id=${q(row?.paymentId)}`);
    const alone = await undo({ movementId: part });
    check('21 one week of a transfer alone is refused', alone.status === 409 && alone.j.code === 'IN_TRANSFER', alone.j);
    const tx = localSql(`select source_transaction_id from ledger.settlement_movements where id=${q(part)}`);
    const txDual = localSql(`select coalesce(metadata->>'dualWriteTxId', source_transaction_id) from ledger.settlement_movements where id=${q(part)}`);
    for (const id of new Set([tx, txDual])) {
      const del = await call('DELETE', `/fleet-core/transactions/${id}`);
      check('F-08 the wallet record of a transfer can not be deleted', [404, 409].includes(del.status) && near(period(kemar).owed, 0), del.j);
    }
    const back = await call('POST', `/fleet-pay/driver-payments/${row?.paymentId}/reverse`, { reason: 'Wrong driver' });
    const after = await lineBy('TRF KEMAR FRANCIS T5');
    check('21 reverse all: owed again, line free', back.status === 200 && near(period(kemar).owed, 5187.5) && after.status !== 'linked', [back.j, period(kemar), after.status, after.reviewNote]);
    const redo = await call('POST', `${BC}/lines/${l.id}/driver-transfer`, { driverId: kemar, weeks: [{ week: WEEK, amount: 5000, owed: 5187.5 }], kept: 1000 });
    check('21 a new split can be saved', redo.status === 200 && near(period(kemar).owed, 187.5), redo.j);
    const id2 = localSql(`select id from fleet.driver_payments where source_id=${q(l.id)} and status='posted'`);
    const use = await call('POST', `/fleet-pay/driver-payments/${id2}/use-kept`, { weekAnchor: WEEK, amount: 187.5, seenKept: 1000, expectedOutstanding: 187.5 });
    check('7 kept money pays the week later', use.status === 200 && near(use.j.kept, 812.5) && near(period(kemar).owed, 0), [use.j, period(kemar)]);
    const twice = await call('POST', `/fleet-pay/driver-payments/${id2}/use-kept`, { weekAnchor: WEEK, amount: 187.5, seenKept: 1000, expectedOutstanding: 187.5 });
    check('7 it can not be used twice', twice.status === 409, twice.j);
    // Kept money handed back by a bank payment
    const out = await one(-812.5, 'TRF TO KEMAR FRANCIS T5B');
    const opts = (await call('GET', `${BC}/lines/${out.id}/driver-options`)).j.data;
    check('kept money is offered on money out', opts?.kept?.some((k) => k.paymentId === id2), opts);
    const ret = await call('POST', `${BC}/lines/${out.id}/driver-return`, { paymentId: id2, seenKept: 812.5 });
    check('given back links the line', ret.status === 200 && (await lineBy('TRF TO KEMAR FRANCIS T5B')).linkType === 'driver_return', ret.j);
    const rev2 = await call('POST', `/fleet-pay/driver-payments/${id2}/reverse`, { reason: 'check clean-up' });
    const lines = [await lineBy('TRF KEMAR FRANCIS T5'), await lineBy('TRF TO KEMAR FRANCIS T5B')];
    check('reversing it frees both bank lines and the weeks', rev2.status === 200 && near(period(kemar).owed, 5187.5) && lines.every((x) => x.status === 'to_review' && !x.linkType && x.reviewNote), [rev2.j, period(kemar), lines]);
    for (const id of [l.id, out.id]) await call('POST', `${BC}/lines/${id}/ignore`, { reason: 'Personal' });
  }
  // 6. Part payment leaves the rest
  {
    const devon = D('103');
    const l = await one(3000, 'TRF DEVON WILLIAMS T6');
    const r = await call('POST', `${BC}/lines/${l.id}/driver-transfer`, { driverId: devon, weeks: l.suggestion?.choice?.weeks || [], kept: 0 });
    check('6 the rest stays owed', r.status === 200 && near(period(devon).owed, 8657.5), [r.j, l.suggestion, period(devon)]);
    await undo({ movementId: localSql(`select p.movement_id from fleet.driver_payment_parts p join fleet.driver_payments d on d.id=p.payment_id where d.source_id=${q(l.id)} and d.status='posted'`) });
    check('a one-week transfer reverses from the week', near(period(devon).owed, 11657.5), period(devon));
    await call('POST', `${BC}/lines/${l.id}/ignore`, { reason: 'Personal' });
  }
  // 8/12. Logged after the upload; cash is never auto-linked
  {
    const omar = D('105');
    const l = await one(321.7, 'TRF OMAR THOMPSON T8');
    const cash = await collect(omar, 321.7, { method: 'Cash', reference: undefined });
    let now = await lineBy('TRF OMAR THOMPSON T8');
    check('12 cash of the same amount is not linked', now.status !== 'linked', now);
    await undo({ movementId: cash.j.movement.id });
    const c1 = await collect(omar, 321.7);
    now = await lineBy('TRF OMAR THOMPSON T8');
    check('8 a later payment links the waiting line', now.status === 'linked' && now.decidedBy === 'roam', now);
    await undo({ movementId: c1.j.movement.id });
    await call('POST', `${BC}/lines/${l.id}/ignore`, { reason: 'Personal' });
  }
  // Corrections on the driver page reach the payment and the bank line
  {
    const omar = D('105');
    const owed = period(omar).owed;
    const wallet = (id) => call('GET', `/fleet-core/transactions?driverId=${omar}`).then((r) => (Array.isArray(r.j) ? r.j : r.j.data || r.j.items || []).find((t) => t.id === id));
    const mv = (id) => localSql(`select status||'|'||method||'|'||coalesce(metadata->>'paidOn','') from ledger.settlement_movements where source_transaction_id=${q(id)} and kind='collect'`);
    const l = await one(222.35, 'TRF OMAR THOMPSON TED');
    const c1 = await collect(omar, 222.35, { method: 'Cash', reference: undefined });
    const txId = localSql(`select source_transaction_id from ledger.settlement_movements where id=${q(c1.j.movement.id)}`);
    const t1 = await wallet(txId);
    const e1 = await call('POST', '/fleet-core/transactions', { ...t1, paymentMethod: 'Bank Transfer', referenceNumber: 'R9', status: 'Pending' });
    check('edit: Cash corrected to Bank Transfer still counts', e1.status === 200 && near(period(omar).owed, owed - 222.35) && mv(txId).startsWith('posted|Bank Transfer|'), [e1.j, period(omar), mv(txId)]);
    const now = await lineBy('TRF OMAR THOMPSON TED');
    check('edit: and the waiting bank line is linked by Roam', now.status === 'linked' && now.linkType === 'driver_transfer', now);
    const e2 = await call('POST', '/fleet-core/transactions', { ...e1.j.data, description: 'Better note', status: 'Pending' });
    check('edit: a new note on a bank payment changes no balance', e2.status === 200 && near(period(omar).owed, owed - 222.35), [e2.j, period(omar)]);
    const away = await call('POST', '/fleet-core/transactions', { ...e1.j.data, category: 'Adjustment', type: 'Adjustment' });
    check('edit: a linked payment can not become something else', away.status === 409, away.j);
    await restore(l.id);
    const keisha = D('102');
    const hers = period(keisha).owed;
    const moved = await call('POST', '/fleet-core/transactions', { ...e1.j.data, driverId: keisha });
    check('edit: moved to the right driver, it counts for that driver only', moved.status === 200 && near(period(omar).owed, owed) && near(period(keisha).owed, hers - 222.35), [moved.j, period(omar), period(keisha)]);
    await call('POST', '/fleet-core/transactions', { ...e1.j.data });
    await restore(l.id); // back with its driver, Roam links the waiting line again
    const away2 = await call('POST', '/fleet-core/transactions', { ...e1.j.data, category: 'Other Expenses', type: 'Expense' });
    check('edit: changed to an expense, the payment stops counting', away2.status === 200 && mv(txId).startsWith('void') && near(period(omar).owed, owed) && near(period(keisha).owed, hers), [away2.j, mv(txId), period(omar)]);
    await call('DELETE', `/fleet-core/transactions/${txId}`);
    await call('POST', `${BC}/lines/${l.id}/ignore`, { reason: 'Personal' });
    // A batch keeps the day picked
    const day = plusDays(today, -6);
    const run = await call('POST', `${PAY}/runs`, { kind: 'collect', method: 'Bank Transfer', reference: 'BATCH1', effectiveDate: day, idempotencyKey: randomUUID(), rows: [{ driverId: omar, weekAnchor: WEEK, amount: 111.15 }] });
    const mid = run.j.rows?.[0]?.movement_id || run.j.rows?.[0]?.movementId;
    check('a batch is saved on the day picked', run.status === 200 && mid && localSql(`select metadata->>'paidOn' from ledger.settlement_movements where id=${q(mid)}`) === day, run.j);
    if (mid) await undo({ movementId: mid });
  }
  // 34g. Two payments add up
  {
    const sh = D('106');
    const a = await collect(sh, 700.1); const b = await collect(sh, 300.2);
    const l = await one(1000.3, 'TRF SHANICE GRANT T34G');
    const set = l.suggestion?.choice;
    check('34g the pair is offered as a set', set?.kind === 'logged' && set.movementIds.length === 2, l.suggestion);
    const r = await call('POST', `${BC}/lines/${l.id}/driver-transfer`, { movementIds: [a.j.movement.id, b.j.movement.id] });
    check('34g the set links', r.status === 200, r.j);
    const l2 = await one(700.1, 'TRF SHANICE GRANT T34G2');
    const r2 = await call('POST', `${BC}/lines/${l2.id}/driver-transfer`, { movementIds: [a.j.movement.id] });
    check('34g neither can be linked alone after', r2.status === 409, r2.j);
    await restore(l.id);
    await undo({ movementId: a.j.movement.id }); await undo({ movementId: b.j.movement.id });
    check('34g the week is back', near(period(sh).owed, 12575), period(sh));
    for (const x of [l, l2]) await call('POST', `${BC}/lines/${x.id}/ignore`, { reason: 'Personal' });
  }
  // 13–18, 34c, 34h. Payouts
  {
    const mar = D('107');
    const noName = await one(-4321.09, 'TRF TO MARLON CLARKE T16');
    check('16 a name with no payout suggests nothing', noName.status === 'to_review' && !noName.suggestion, noName);
    await call('POST', `${BC}/lines/${noName.id}/ignore`, { reason: 'Personal' });

    const p1 = await pay(mar, 8056.5, { reference: 'WX771234' });
    check('13 a bank payout waits', p1.status === 200 && p1.j.movement.status === 'pending' && near(period(mar).owed, -8056.5), [p1.j, period(mar)]);
    const [t1, t2] = await Promise.all([pay(mar, 8056.5), pay(mar, 8056.5)]);
    check('34c a second payout is refused', [t1, t2].every((r) => r.status === 409 && r.j.code === 'PAYOUT_WAITING'), [t1.j, t2.j]);
    const viaWallet = await call('POST', '/fleet-core/transactions', { driverId: mar, driverName: 'Marlon Clarke', amount: 8056.5, date: today, category: 'Driver Payouts', type: 'Payout', paymentMethod: 'Cash', status: 'Completed', metadata: { workPeriodStart: WEEK, workPeriodEnd: '2026-12-20' } });
    check('34c also from the driver page', viaWallet.status === 409, viaWallet.j);
    const nameOnly = await one(-8056.5, 'TRF TO MARLON CLARKE T13A');
    check('13 name only: suggested, not cleared', nameOnly.status === 'suggested' && nameOnly.suggestion?.choice?.waiting === true && near(period(mar).owed, -8056.5), nameOnly);
    const withRef = await call('POST', `${BC}/lines/${nameOnly.id}/driver-payout`, { movementId: p1.j.movement.id });
    check('13 confirm links and clears', withRef.status === 200 && near(period(mar).owed, 0), [withRef.j, period(mar)]);
    const rec = await call('POST', `${BC}/lines/${nameOnly.id}/record`, { category: 'Other', description: 'x' });
    check('18 a linked payout is not an expense', rec.status >= 400, rec.j);
    await undo({ movementId: p1.j.movement.id });
    check('reverse gives the payout back', near(period(mar).owed, -8056.5), period(mar));
    await call('POST', `${BC}/lines/${nameOnly.id}/ignore`, { reason: 'Personal' });

    const p2 = await pay(mar, 8056.5, { reference: 'WX779988' });
    const l2 = await one(-8056.5, 'TRANSFER REF WX779988 T13B');
    check('13 reference in the line: linked and cleared', l2.status === 'linked' && l2.linkType === 'driver_payout' && near(period(mar).owed, 0), [l2, period(mar)]);
    await undo({ movementId: p2.j.movement.id });
    await call('POST', `${BC}/lines/${l2.id}/ignore`, { reason: 'Personal' });

    const p3 = await pay(mar, 8056.5, { reference: 'WX770011' });
    const v = await call('POST', `${PAY}/verify`, { movementId: p3.j.movement.id, idempotencyKey: randomUUID() });
    check('14 cleared by hand', v.status === 200 && near(period(mar).owed, 0), [v.j, period(mar)]);
    const l3 = await one(-8056.5, 'TRF TO MARLON CLARKE T14', plusDays(today, -1));
    check('14 then the statement only links', l3.status === 'linked' && near(period(mar).owed, 0), l3);
    await undo({ movementId: p3.j.movement.id });
    await call('POST', `${BC}/lines/${l3.id}/ignore`, { reason: 'Personal' });

    const p4 = await pay(mar, 8056.5, { reference: 'WX770022' });
    const l4 = await one(-8006.5, 'BANK DEBIT T34H');
    const o4 = (await call('GET', `${BC}/lines/${l4.id}/driver-options`)).j.data;
    check('34h a near payout is listed with the gap', o4?.payouts?.some((x) => x.movementId === p4.j.movement.id && near(x.gap, -50)), o4);
    const noWhy = await call('POST', `${BC}/lines/${l4.id}/driver-payout`, { movementId: p4.j.movement.id });
    check('34h needs a reason', noWhy.status === 400 && noWhy.j.code === 'DIFFERENCE_REASON_REQUIRED' && near(period(mar).owed, -8056.5), noWhy.j);
    const why = await call('POST', `${BC}/lines/${l4.id}/driver-payout`, { movementId: p4.j.movement.id, differenceLabel: 'correction', differenceNote: 'Bank took a fee' });
    check('34h with a reason it links', why.status === 200, why.j);
    await undo({ movementId: p4.j.movement.id });
    await call('POST', `${BC}/lines/${l4.id}/ignore`, { reason: 'Personal' });

    // Waiting for approval
    const old = (await call('GET', `${PAY}/approval-settings`)).j.threshold;
    const set = await call('POST', `${PAY}/approval-settings`, { threshold: 1000 });
    const p5 = await pay(mar, 8056.5, { reference: 'WX770033' });
    const l5 = await one(-8056.5, 'TRANSFER WX770033 T15', plusDays(today, -1));
    check('15 a payout waiting for approval is not matched', p5.j.movement?.approvalState === 'pending' && l5.status === 'to_review', [set.j, p5.j, l5]);
    const v5 = await call('POST', `${PAY}/verify`, { movementId: p5.j.movement?.id, idempotencyKey: randomUUID() });
    check('34d mark cleared while waiting for approval is refused', v5.status >= 400 && near(period(mar).owed, -8056.5), v5.j);
    const txId = localSql(`select source_transaction_id from ledger.settlement_movements where id=${q(p5.j.movement?.id)}`);
    const side = await call('GET', `/fleet-core/transactions?driverId=${mar}`);
    const list = Array.isArray(side.j) ? side.j : side.j.data || side.j.items || [];
    const rec5 = list.find((t) => t.id === txId);
    const verify = rec5 ? await call('POST', '/fleet-core/transactions', { ...rec5, status: 'Verified' }) : { status: 0, j: 'wallet record not in the list' };
    check('F-03 the driver page can not clear it either', verify.status === 409 && near(period(mar).owed, -8056.5), verify.j);
    await undo({ movementId: p5.j.movement?.id });
    await call('POST', `${PAY}/approval-settings`, { threshold: old });
    await call('POST', `${BC}/lines/${l5.id}/ignore`, { reason: 'Personal' });
  }
  // Log cash on the driver page: same steps
  {
    const lat = D('110');
    const id = randomUUID();
    const rec = { id, driverId: lat, driverName: 'Latoya Morgan', amount: 40.5, date: today, description: 'Cash Payment from Driver', category: 'Cash Collection', type: 'Payment_Received', paymentMethod: 'Cash', status: 'Completed', isReconciled: true, metadata: { workPeriodStart: WEEK, workPeriodEnd: '2026-12-20' } };
    const s = await call('POST', '/fleet-core/transactions', rec);
    check('Log cash saves once and lowers what is owed', s.status === 200 && s.j.data?.id === id && near(period(lat).owed, 1600), [s.j, period(lat)]);
    const s2 = await call('POST', '/fleet-core/transactions', { ...s.j.data, amount: 50.5 });
    const mv = () => localSql(`select string_agg(status||':'||amount_minor, ',') from ledger.settlement_movements where source_transaction_id=${q(id)}`);
    check('editing it corrects the payment too', s2.status === 200 && near(period(lat).owed, 1590) && mv() === 'posted:5050', [s2.j, period(lat), mv()]);
    const del = await call('DELETE', `/fleet-core/transactions/${id}`);
    check('deleting it takes the payment back', del.status === 200 && near(period(lat).owed, 1640.5) && mv() === 'void:5050', [del.j, period(lat), mv()]);
    const closed = await call('POST', '/fleet-core/transactions', { ...rec, id: randomUUID(), metadata: { workPeriodStart: '2026-12-07', workPeriodEnd: '2026-12-13' } });
    check('Log cash on a closed week is refused', closed.status === 409, closed.j);
  }
  // 36. Bank details never travel with the lists
  {
    const a = D('003');
    localSql(`update public.kv_store_37f42386 set value = value || '{"bankInfo":{"accountNumber":"9988776655","bankName":"Test Bank","accountName":"Andre Campbell"}}'::jsonb where key=${q('driver:' + a)}; update fleet.drivers set payload_json = coalesce(payload_json,'{}'::jsonb) || '{"bankInfo":{"accountNumber":"9988776655","bankName":"Test Bank","accountName":"Andre Campbell"}}'::jsonb where id::text=${q(a)}`);
    const list = await call('GET', '/fleet-core/drivers');
    const roster = await call('GET', '/fleet-core/drivers/roster');
    check('36 /drivers and /drivers/roster carry no bank details', list.status === 200 && roster.status === 200 && !/bankInfo|9988776655/.test(list.text + roster.text), [list.status, roster.status]);
    const acc = await call('GET', `/fleet-core/drivers/${a}/bank-account`);
    check('36 the owner reads one driver\'s account', acc.j.data?.accountNumber === '9988776655' && acc.j.data?.last4 === '6655', acc.j);
    const saved = await call('POST', '/fleet-core/drivers', { ...(Array.isArray(list.j) ? list.j : []).find((d) => d.id === a), bankInfo: { accountNumber: '1111111111' } });
    const after = await call('GET', `/fleet-core/drivers/${a}/bank-account`);
    check('36 saving a driver can not change or wipe it', saved.status === 200 && !/bankInfo/.test(saved.text) && after.j.data?.accountNumber === '9988776655', [saved.status, saved.text.slice(0, 200), after.j]);
    const other = await call('GET', `/fleet-core/drivers/${randomUUID()}/bank-account`);
    check('36 an unknown driver gives nothing', other.status === 404, other.j);
    const drv = await signIn('testfleet-driver@local.test', 'fleetDriver');
    const dl = await call('GET', '/fleet-core/drivers', undefined, drv);
    const da = await call('GET', `/fleet-core/drivers/${a}/bank-account`, undefined, drv);
    const kept = await call('GET', '/fleet-pay/driver-payments/kept', undefined, drv);
    check('36 a driver sign-in can not read accounts or kept money', da.status === 403 && kept.status === 403, [dl.status, da.status, kept.status]);
    const rows = [];
    for (const [schema, table] of [['fleet', 'driver_payments'], ['fleet', 'driver_bank_accounts'], ['fleet', 'drivers'], ['ledger', 'settlement_movements'], ['ledger', 'driver_financial_periods'], ['public', 'fleet_driver_bank_accounts'], ['public', 'fleet_drivers']]) {
      const r = await fetch(`${LOCAL_API_URL}/rest/v1/${table}?select=*&limit=3`, { headers: { apikey: ANON, Authorization: `Bearer ${drv}`, 'Accept-Profile': schema } });
      const j = await r.json().catch(() => null);
      if (Array.isArray(j) && j.length) rows.push(`${schema}.${table}`);
    }
    check('36 and gets no row straight from the database', rows.length === 0, rows);
    localSql(`update public.kv_store_37f42386 set value = value - 'bankInfo' where key=${q('driver:' + a)}; update fleet.drivers set payload_json = payload_json - 'bankInfo' where id::text=${q(a)}`);
  }
} catch (e) {
  check('the script ran to the end', false, e.stack || String(e));
}
const now = localSql(`select coalesce(json_object_agg(right(driver_id,3), settlement_amount),'{}') from ledger.driver_financial_periods where period_anchor=${q(WEEK)} and organization_id=${q(ORG)}`);
const same = (a, b) => { const [x, y] = [JSON.parse(a), JSON.parse(b)]; return Object.keys(x).every((k) => near(x[k], y[k])); };
check('every week is back as it was', same(setup, now), [setup, now]);
if (accountId) await call('PATCH', `${BC}/accounts/${accountId}`, { isActive: false });
console.log(`\n${passed} of ${passed + failures.length} checks pass`);
process.exit(failures.length ? 1 : 0);

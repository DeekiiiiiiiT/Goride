#!/usr/bin/env node
/**
 * The fleet's account for drivers and "I sent it", called for real on the LOCAL test copy
 * (docs/plans/driver-bank-payments.md §10, tests 4 and 24 to 34b).
 *   node scripts/driver-pay-info-api-checks.mjs --slot=b
 * Uses Andre, Keisha and Devon, and puts every week, account and message back at the end.
 */
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { ANON, BC, D, LOCAL_API_URL, ORG, PAY, WEEK, call, check, localSql, near, period, plusDays, q, result, runtimeEnv, signIn, today } from './lib/driverBankChecks.mjs';

const INFO = '/fleet-ops/driver-pay-info';
const NOTES = '/fleet-pay/driver-payment-notices';
/** An earlier week, open for these checks only: a second week the driver can pay. */
const NEXT = '2026-12-07';
const [andre, keisha, devon] = [D('003'), D('102'), D('103')];
const [aTok, kTok, dTok, mTok] = await Promise.all([
  signIn('testfleet-driver@local.test', 'fleetDriver'), signIn('testfleet-keisha@local.test', 'fleetDriverKeisha'),
  signIn('testfleet-devon@local.test', 'fleetDriverDevon'), signIn('testfleet-manager@local.test', 'fleetManager'),
]);
const info = async (t) => (await call('GET', INFO, undefined, t)).j;
const sent = (t, weeks, seenTotal, extra = {}) => call('POST', `${INFO}/sent`, { weeks, seenTotal, sentOn: today, clientKey: randomUUID(), ...extra }, t);
const list = async () => (await call('GET', NOTES)).j;
const status = (id) => localSql(`select status from fleet.driver_payment_notices where id=${q(id)}`);
const clearNotes = () => localSql(`delete from fleet.driver_payment_notices where organization_id=${q(ORG)}`);
/** The link the phone gets after an upload, signed the way the server signs it. */
function receipt(key, secret = runtimeEnv('FILE_LINK_SECRET')) {
  const e = Math.floor(Date.now() / 1000) + 3600;
  const s = createHmac('sha256', secret).update(`file-link|private|${key}|${e}`).digest('hex');
  return `${LOCAL_API_URL}/functions/v1/file-link?b=private&k=${encodeURIComponent(key)}&e=${e}&s=${s}`;
}
const mine = receipt(`fleet-docs/${ORG}/driver-docs/${randomUUID()}.jpg`);
const openEarlier = (open) => localSql(`update ledger.driver_financial_periods set closed_at = ${open ? 'null' : 'now()'}, status = ${open ? "'open'" : "'closed'"} where organization_id=${q(ORG)} and period_anchor=${q(NEXT)} and driver_id in (${[andre, keisha].map(q).join(',')})`);
const wasStatus = localSql(`select status || '|' || (closed_at is not null) || '|' || (metadata->'periodFrozen') from ledger.driver_financial_periods where period_anchor=${q(NEXT)} and driver_id=${q(andre)}`);
console.log('earlier week was', wasStatus);
openEarlier(true);
// Fresh fake data closes WEEK once its next Monday has passed: open it for these drivers, and put it back at the end.
const mine3 = `organization_id=${q(ORG)} and period_anchor=${q(WEEK)} and driver_id in (${[andre, keisha, devon].map(q).join(',')})`;
const undoWeek = localSql(`select string_agg(format('update ledger.driver_financial_periods set status=%L, closed_at=%L where id=%L', status, closed_at, id), '; ') from ledger.driver_financial_periods where ${mine3}`);
localSql(`update ledger.driver_financial_periods set status='open', closed_at=null where ${mine3}`);
// Both weeks reconciled, so both can be paid; 'pending' below takes that away for a moment.
const reconciled = (week, done) => localSql(`insert into recon.week_runs (organization_id, service_line, week_key, state, main_line, desk_snapshot)
  values (${q(ORG)}, 'rideshare', ${q(week)}, 'collecting', 'rideshare', ${q(JSON.stringify({ evaluation: { steps: [{ id: 'trips_earnings', status: done ? 'complete' : 'locked' }] } }))}::jsonb)
  on conflict (organization_id, service_line, week_key) do update set state = excluded.state, desk_snapshot = excluded.desk_snapshot`);
reconciled(WEEK, true);
reconciled(NEXT, true);
const setup = localSql(`select json_agg(json_build_array(driver_id, period_anchor, settlement_amount) order by driver_id, period_anchor) from ledger.driver_financial_periods where organization_id=${q(ORG)} and closed_at is null`);
clearNotes();
localSql(`delete from fleet.driver_account_seen where organization_id=${q(ORG)}; delete from fleet.money_account_details where organization_id=${q(ORG)}`);

const made = await Promise.all(['A', 'B'].map((n) => call('POST', `${BC}/accounts`, { kind: 'bank', bankName: `Bank ${n}`, nickname: `Pay ${n} ${randomUUID().slice(0, 4)}`, last4: '1234' })));
const [accA, accB] = made.map((r) => r.j.id);
const card = (await call('POST', `${BC}/accounts`, { kind: 'card', bankName: 'Bank A', nickname: `Card ${randomUUID().slice(0, 4)}`, last4: '4444' })).j.id;
const details = (id, over = {}, t) => call('PUT', `${BC}/accounts/${id}/details`, { accountName: 'Check Fleet Ltd', branch: 'Half Way Tree', accountNumber: '100200300', accountNumberAgain: '100200300', accountType: 'savings', driversPayHere: true, version: 0, ...over }, t);
let lineNo = 0;
async function line(amount, description, day = today) {
  const r = await call('POST', `${BC}/statements`, { accountId: accA, fileName: `n${lineNo++}.csv`, fileSha256: createHash('sha256').update(randomUUID()).digest('hex'), format: 'csv', lines: [{ postedOn: day, amount, description }] });
  if (r.status !== 200) return r.j;
  return (await call('GET', `${BC}/lines/${localSql(`select id from fleet.statement_lines where account_id=${q(accA)} and description=${q(description)} order by created_at desc limit 1`)}`)).j.data;
}
const reread = async (id) => (await call('GET', `${BC}/lines/${id}`)).j.data;
const choices = (l) => (l?.suggestion?.type === 'driver' ? [l.suggestion.choice, ...l.suggestion.others] : []);

try {
  // 26-28. The account
  {
    const none = await info(aTok);
    check('27 no account yet: the driver is told so', none.account === null && [WEEK, NEXT].every((w) => none.weeks.some((x) => x.week === w)) && !!none.code, none);
    check('26 a card can not be it', (await details(card)).status === 400);
    const wrong = await details(accA, { accountNumberAgain: '100200301' });
    check('26 the second number must match', wrong.status === 400 && wrong.j.field === 'accountNumberAgain', wrong.j);
    check('26 letters in the number are refused', (await details(accA, { accountNumber: '10-0200', accountNumberAgain: '10-0200' })).j.field === 'accountNumber');
    check('26 every detail is needed', (await details(accA, { branch: ' ' })).j.field === 'branch');
    const m = await details(accA, {}, mTok);
    check('26 a manager can not change it', m.status === 403, m.j);
    const first = await details(accA);
    check('26 the owner saves it', first.status === 200 && first.j.data.version === 1, first.j);
    const seen = await info(aTok);
    check('28 the driver sees every detail', seen.account?.accountNumber === '100200300' && seen.account.bankName === 'Bank A' && seen.account.branch === 'Half Way Tree' && seen.account.changedAt === null, seen.account);
    const raw = await fetch(`${LOCAL_API_URL}/functions/v1${INFO}`, { headers: { apikey: ANON, Authorization: `Bearer ${aTok}` } });
    check('28 the answer is never stored on the way', /no-store/.test(raw.headers.get('cache-control') || ''), [...raw.headers]);
    const mr = await call('GET', `${BC}/accounts/${accA}/details`, undefined, mTok);
    check('26 a manager reads the full number', mr.j.data?.accountNumber === '100200300', mr.j);
    const accounts = await call('GET', `${BC}/accounts`);
    check('26 the lists never carry it', !accounts.text.includes('100200300') && /"driversPayHere":true/.test(accounts.text), accounts.text.slice(0, 300));
    check('26 a driver can not read the owner\'s page', (await call('GET', `${BC}/accounts/${accA}/details`, undefined, aTok)).status === 403);
    const off = await call('PATCH', `${BC}/accounts/${accA}`, { isActive: false });
    check('26 the account can\'t be switched off while drivers pay into it', off.status === 409, off.j);
    check('26 nor its last 4 typed over', (await call('PATCH', `${BC}/accounts/${accA}`, { kind: 'bank', bankName: 'Bank A', nickname: 'Pay A', last4: '0000' })).status === 409);
    const old = await details(accA, { accountNumber: '100200999', accountNumberAgain: '100200999', version: 0 });
    check('26 an old screen can not save over it', old.status === 409, old.j);
    const sw = await details(accB, { accountNumber: '555666777', accountNumberAgain: '555666777' });
    check('26 a second account replaces the first', sw.status === 200 && localSql(`select count(*) from fleet.money_account_details where organization_id=${q(ORG)} and drivers_pay_here`) === '1', sw.j);
    const ch = await info(aTok);
    check('34 the driver is told it changed', ch.account.accountNumber === '555666777' && !!ch.account.changedAt && ch.account.isNew === true, ch.account);
    const log = localSql(`select coalesce(string_agg(a::text, ' '), '') from platform.admin_audit_log a where action like 'drivers_pay_account%'`);
    check('26 the history keeps the last 4 only', log.includes('6777') && !/555666777|100200300/.test(log), log.slice(0, 300));
    const l = await list();
    check('26 the bell says who changed it', l.accountChange?.last4 === '6777' && !!l.accountChange.by && l.into?.last4 === '6777', [l.accountChange, l.into]);
    const back = await details(accA, { version: (await call('GET', `${BC}/accounts/${accA}/details`)).j.data.version });
    check('26 and back to the first', back.status === 200, back.j);
  }
  // 24. A sign-in from a while ago can't change it
  {
    const uid = localSql(`select id from auth.users where email='testfleet-owner@local.test'`);
    const tok = await signIn('testfleet-owner@local.test', 'fleetOwner');
    const sid = JSON.parse(Buffer.from(tok.split('.')[1], 'base64url')).session_id;
    localSql(`update auth.mfa_amr_claims set created_at = now() - interval '20 minutes', updated_at = now() - interval '20 minutes' where session_id=${q(sid)}`);
    const rt = localSql(`select token from auth.refresh_tokens where session_id=${q(sid)} and not revoked limit 1`);
    const r = await fetch(`${LOCAL_API_URL}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: rt }) });
    const stale = (await r.json()).access_token;
    const no = await details(accA, { branch: 'New Kingston', version: 99 }, stale);
    check('26 a sign-in older than 15 minutes is asked to sign in again', !!stale && no.status === 403 && no.j.code === 'SIGN_IN_AGAIN', [uid, no.j]);
  }

  // 29. "I sent it" moves no balance; the server's own amount
  const owedA = period(andre).owed;
  {
    reconciled(WEEK, false);
    const p = await info(aTok);
    check('35 a week still being reconciled is pending, with no amount', !p.weeks.some((w) => w.week === WEEK) && p.pendingWeeks.some((w) => w.week === WEEK && w.toPay === true && Object.keys(w).length === 2), p);
    const no = await sent(aTok, [WEEK], owedA);
    check('35 and it can\'t be told as sent', no.status === 409 && no.j.code === 'WEEK_PENDING', no.j);
    reconciled(WEEK, true);
    check('35 reconciled: it can be paid', (await info(aTok)).weeks.some((w) => w.week === WEEK && near(w.owed, owedA)));
  }
  {
    const bad = await sent(aTok, [WEEK], 1);
    check('29 a total that is not what they owe is refused', bad.status === 409 && bad.j.code === 'AMOUNT_CHANGED', bad.j);
    const key = randomUUID();
    const s = await sent(aTok, [WEEK], owedA, { clientKey: key });
    check('29 the message is saved', s.status === 200 && s.j.info.notices[0].status === 'sent' && near(s.j.info.notices[0].amount, owedA), s.j);
    check('29 pressed twice is one message', (await sent(aTok, [WEEK], owedA, { clientKey: key })).j.id === s.j.id && localSql('select count(*) from fleet.driver_payment_notices') === '1');
    check('29 and no balance moved', near(period(andre).owed, owedA), period(andre));
    check('29 the same week can\'t be told twice', (await sent(aTok, [WEEK, NEXT], owedA + 890)).j.code === 'ALREADY_TOLD');
    check('29 too long ago is refused', (await sent(aTok, [NEXT], 890, { sentOn: plusDays(today, -15) })).status === 400);
    const other = await sent(kTok, [WEEK], owedA, { driverId: andre });
    check('29 the driver comes from the sign-in, never the request', other.status === 409, other.j);
    const l = await list();
    const n = l.items[0];
    check('29 the fleet sees it', l.items.length === 1 && n.driverName === 'Andre Campbell' && near(n.amount, owedA) && n.weeks[0].week === WEEK && n.owes.some((w) => w.week === WEEK && near(w.owed, owedA)), l);
    check('29 a driver can\'t read or answer messages', (await call('GET', NOTES, undefined, aTok)).status === 403 && (await call('POST', `${NOTES}/${n.id}/received`, {}, aTok)).status === 403);

    // 25 / rule 26. Every way to log money from this driver asks first
    const body = { driverId: andre, weekAnchor: WEEK, amount: 200, method: 'Cash', idempotencyKey: randomUUID() };
    const ask = await call('POST', `${PAY}/collect`, body);
    check('25 Collect asks first', ask.status === 409 && ask.j.code === 'NOTICE_WAITING' && ask.j.notices?.[0]?.id === n.id, ask.j);
    const batch = await call('POST', `${PAY}/runs`, { kind: 'collect', method: 'Cash', idempotencyKey: randomUUID(), rows: [{ driverId: keisha, weekAnchor: WEEK, amount: 10 }, { driverId: andre, weekAnchor: WEEK, amount: 10 }] });
    check('25 a batch asks before saving any of it', batch.status === 409 && batch.j.code === 'NOTICE_WAITING' && near(period(keisha).owed, 566), batch.j);
    const rec = { id: randomUUID(), driverId: andre, driverName: 'Andre Campbell', date: today, amount: 200, type: 'Payment_Received', category: 'Cash Collection', paymentMethod: 'Cash', status: 'Completed', isReconciled: true, description: 'Cash', metadata: { workPeriodStart: WEEK, workPeriodEnd: '2026-12-20' } };
    const log = await call('POST', '/fleet-core/transactions', rec);
    check('25 Log cash asks first', log.status === 409 && log.j.code === 'NOTICE_WAITING' && !!log.j.notices?.length, log.j);
    const other2 = await call('POST', '/fleet-core/transactions', { ...rec, otherMoney: [n.id] });
    check('25 "this is other money" saves it', other2.status === 200 && near(period(andre).owed, owedA - 200), [other2.j, period(andre)]);
    const kept = JSON.stringify((await call('GET', '/fleet-core/transactions?limit=50')).j);
    check('25 the answer is not kept on the record', !kept.includes('otherMoney'));

    // 30. What they owe moved: Money received shows the new split
    const asSent = { amount: owedA, kept: 0, weeks: [{ week: WEEK, amount: owedA, owed: owedA }] };
    const stale = await call('POST', `${NOTES}/${n.id}/received`, asSent);
    check('30 what they owe changed: nothing saved, new figure sent', stale.status === 409 && status(n.id) === 'sent' && stale.j.notice?.owes?.some((w) => near(w.owed, owedA - 200)), stale.j);
    const good = { amount: owedA, kept: 0, weeks: [{ week: WEEK, amount: owedA - 200, owed: owedA - 200 }, { week: NEXT, amount: 200, owed: 890 }] };
    const both = await Promise.all([call('POST', `${NOTES}/${n.id}/received`, good), call('POST', `${NOTES}/${n.id}/received`, good, mTok)]);
    check('30 two people at once: one saves, one is told', both.filter((r) => r.status === 200).length === 1 && both.some((r) => r.status === 409 && r.j.code === 'ALREADY_ANSWERED' && r.j.answer?.status === 'received' && r.j.answer.by), both.map((r) => r.j));
    check('30 the weeks moved once', near(period(andre).owed, 0) && near(period(andre, NEXT).owed, 690), [period(andre), period(andre, NEXT)]);
    const di = await info(aTok);
    check('31 the driver sees it was received', di.notices[0].status === 'received' && di.notices[0].seen === false, di.notices);
    await call('POST', `${INFO}/seen`, { noticeIds: [n.id] }, kTok);
    check('31 another driver can\'t mark it read', (await info(aTok)).notices[0].seen === false);
    await call('POST', `${INFO}/seen`, { noticeIds: [n.id], accountVersion: di.account.version }, aTok);
    check('31 opened once is enough', (await info(aTok)).notices[0].seen === true);

    // 4 / 33. The bank line then finds the logged payment
    const pid = both.find((r) => r.status === 200).j.paymentId;
    const li = await line(owedA, `ONLINE TRANSFER CAMPBELL ANDRE ${randomUUID().slice(0, 4)}`);
    check('4 the statement links itself to it', li.linkType === 'driver_transfer' && li.linkId === pid, li);
    const rev = await call('POST', `/fleet-pay/driver-payments/${pid}/reverse`, { reason: 'Wrong driver' });
    check('32 taken back: the message waits again with the reason', rev.status === 200 && status(n.id) === 'sent' && (await list()).items[0].reversedBecause === 'Wrong driver' && near(period(andre, NEXT).owed, 890), rev.j);
    // 33. Same line again, now it is the message
    const again = await reread(li.id);
    check('33 the line now says the driver sent it', again.status !== 'recorded' && choices(again)[0]?.kind === 'notice' && choices(again)[0].noticeId === n.id && !choices(again).some((x) => x.kind === 'log'), again);
    const opts = (await call('GET', `${BC}/lines/${li.id}/driver-options`)).j.data;
    check('33 the driver list shows it first', opts.notices?.[0]?.noticeId === n.id, opts.notices);
    const ch = choices(again)[0];
    const direct = await call('POST', `${BC}/lines/${li.id}/driver-transfer`, { driverId: andre, kept: 0, weeks: ch.weeks });
    check('25 logging from the line asks first', direct.status === 409 && direct.j.code === 'NOTICE_WAITING', direct.j);
    const bulk = await call('POST', `${BC}/lines/accept`, { ids: [li.id] });
    check('33 accepting many never answers a message', status(n.id) === 'sent', bulk.j);
    const byLine = await call('POST', `${BC}/lines/${li.id}/driver-transfer`, { driverId: ch.driverId, noticeId: n.id, kept: ch.kept, weeks: ch.weeks });
    check('33 confirming on the line logs, links and answers at once', byLine.status === 200 && status(n.id) === 'received' && (await reread(li.id)).linkType === 'driver_transfer', byLine.j);
    const p2 = localSql(`select payment_id from fleet.driver_payment_notices where id=${q(n.id)}`);
    await call('POST', `/fleet-pay/driver-payments/${p2}/reverse`, { reason: 'check clean-up' });
    clearNotes();
    await call('POST', `${PAY}/reverse`, { movementId: localSql(`select id from ledger.settlement_movements where driver_id=${q(andre)} and organization_id=${q(ORG)} and amount_minor=20000 and kind='collect' and method='Cash' order by created_at desc limit 1`), reason: 'check clean-up', idempotencyKey: randomUUID() });
  }
  // 34a. Another amount, with the receipt; the rest is kept
  {
    const kw = 566;
    check('34a another amount needs the receipt', (await sent(kTok, [WEEK], kw, { different: true })).j.code === 'RECEIPT_REQUIRED');
    for (const [name, url] of [['another company\'s photo', receipt('fleet-docs/a7e50000-0000-4000-8000-0000000000ff/driver-docs/x.jpg')], ['a photo with a made-up signature', receipt(`fleet-docs/${ORG}/driver-docs/x.jpg`, 'nope')], ['a link from elsewhere', 'https://example.com/x.jpg']]) {
      check(`34a ${name} is refused`, (await sent(kTok, [WEEK], kw, { different: true, receiptUrl: url })).status === 400);
    }
    const s = await sent(kTok, [WEEK], kw, { different: true, receiptUrl: mine });
    const n = (await list()).items[0];
    check('34a the fleet gets the photo, no amount', s.status === 200 && n.amount === null && /file-link\?/.test(n.receiptUrl || ''), [s.j, n]);
    const li = await line(5000, `CHECK DEPOSIT ${randomUUID().slice(0, 4)}`);
    const opts = (await call('GET', `${BC}/lines/${li.id}/driver-options`)).j.data;
    check('34a it is offered on any money in', opts.notices?.some((x) => x.noticeId === n.id && near(x.kept, 5000 - 566)), opts.notices);
    const r = await call('POST', `${NOTES}/${n.id}/received`, { amount: 3500, kept: 48.5, weeks: [{ week: WEEK, amount: 566, owed: 566 }, { week: NEXT, amount: 2885.5, owed: 2885.5 }] });
    check('34a the amount on the receipt fills the weeks, the rest is kept', r.status === 200 && near(period(keisha).owed, 0) && near(period(keisha, NEXT).owed, 0) && near((await info(kTok)).kept, 48.5), [r.j, period(keisha)]);
    await call('POST', `/fleet-pay/driver-payments/${r.j.paymentId}/reverse`, { reason: 'check clean-up' });
    clearNotes();
  }
  // 31. Not received
  {
    const s = await sent(dTok, [WEEK], period(devon).owed);
    check('31 a reason is needed', (await call('POST', `${NOTES}/${s.j.id}/not-received`, { reason: ' ' })).status === 400);
    const no = await call('POST', `${NOTES}/${s.j.id}/not-received`, { reason: 'Nothing in the bank yet' });
    const d = await info(dTok);
    check('31 the driver sees why and can send again', no.status === 200 && d.notices[0].status === 'not_received' && d.notices[0].reason === 'Nothing in the bank yet', [no.j, d.notices]);
    const re = await sent(dTok, [WEEK], period(devon).owed);
    check('31 sent again', re.status === 200, re.j);
    const late = await call('POST', `${NOTES}/${s.j.id}/not-received`, { reason: 'Nothing in the bank yet' }, mTok);
    check('31 the second person sees the first answer', late.status === 409 && late.j.answer?.reason === 'Nothing in the bank yet', late.j);
  }
  // Rights straight at the database
  {
    const rows = [];
    for (const [schema, table] of [['fleet', 'money_account_details'], ['fleet', 'driver_payment_notices'], ['fleet', 'driver_account_seen'], ['public', 'fleet_money_account_details'], ['public', 'fleet_driver_payment_notices']]) {
      for (const t of [aTok, mTok]) {
        const r = await fetch(`${LOCAL_API_URL}/rest/v1/${table}?select=*&limit=3`, { headers: { apikey: ANON, Authorization: `Bearer ${t}`, 'Accept-Profile': schema } });
        const j = await r.json().catch(() => null);
        if (Array.isArray(j) && j.length) rows.push(`${schema}.${table}`);
      }
    }
    const rpc = await fetch(`${LOCAL_API_URL}/rest/v1/rpc/svc_driver_pay_info`, { method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${aTok}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_org: ORG, p_driver: keisha, p_ids: [keisha] }) });
    check('no sign-in gets a row or another driver straight from the database', !rows.length && rpc.status >= 400, [rows, rpc.status]);
    const anon = await fetch(`${LOCAL_API_URL}/functions/v1${INFO}`, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } });
    check('nobody signed in gets nothing', anon.status === 401, anon.status);
    check('an owner is not a driver', (await call('GET', INFO)).status === 403);
  }
} catch (e) {
  check('the script ran to the end', false, e.stack || String(e));
}
clearNotes();
openEarlier(false);
const v = (await call('GET', `${BC}/accounts/${accA}/details`)).j.data;
if (v?.driversPayHere) {
  const off = await details(accA, { driversPayHere: false, version: v.version, accountNumberAgain: '' });
  check('26 switched off: no account for drivers', off.status === 200 && (await info(aTok)).account === null, off.j);
}
// Lines left waiting would link themselves to the next payment of the same amount.
localSql(`update fleet.statement_lines set status='not_business', ignore_reason='check', suggestion=null where account_id=${q(accA)} and link_id is null`);
for (const id of [accA, accB, card]) await call('PATCH', `${BC}/accounts/${id}`, { isActive: false });
const end = localSql(`select json_agg(json_build_array(driver_id, period_anchor, settlement_amount) order by driver_id, period_anchor) from ledger.driver_financial_periods where organization_id=${q(ORG)} and (closed_at is null or (period_anchor=${q(NEXT)} and driver_id in (${[andre, keisha].map(q).join(',')})))`);
check('every week is back as it was', JSON.parse(setup).every((r, i) => near(r[2], JSON.parse(end)[i][2])), [setup, end]);
localSql(undoWeek);
result();

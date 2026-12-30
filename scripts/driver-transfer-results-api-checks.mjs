#!/usr/bin/env node
/**
 * Driver transfers: exact, short, over, or not in the bank (docs/plans/driver-transfer-results.md), called for real on
 * the LOCAL test copy.
 *   node scripts/driver-transfer-results-api-checks.mjs --slot=b     (the slot this worktree holds)
 * Uses Andre, Keisha and Devon. Their weeks are saved first and put back exactly; everything it adds is removed.
 */
import { createHash, randomUUID } from 'node:crypto';
import { BC, D, ORG, call, check, localSql, near, plusDays, q, result, signIn, today } from './lib/driverBankChecks.mjs';

const [andre, keisha, devon] = [D('003'), D('102'), D('103')];
const all = [andre, keisha, devon];
const ids = all.map(q).join(',');
// The two newest weeks on the copy: a new one starts every Monday.
const [W2, W1] = localSql('select distinct period_anchor from ledger.driver_financial_periods order by 1 desc limit 2').split(/\s+/);
const INFO = '/fleet-ops/driver-pay-info';
const day = plusDays(today, -2);
const [aTok, mTok] = await Promise.all([signIn('testfleet-driver@local.test', 'fleetDriver'), signIn('testfleet-manager@local.test', 'fleetManager')]);
const since = localSql('select clock_timestamp()');
const mine = `organization_id=${q(ORG)} and driver_id in (${ids})`;
localSql(`create table ledger.check_weeks as select * from ledger.driver_financial_periods where ${mine}`);
for (const w of [W1, W2]) localSql(`insert into recon.week_runs (organization_id, service_line, week_key, state, main_line, desk_snapshot)
  values (${q(ORG)}, 'rideshare', ${q(w)}, 'collecting', 'rideshare', '{"evaluation":{"steps":[{"id":"trips_earnings","status":"complete"}]}}'::jsonb)
  on conflict (organization_id, service_line, week_key) do update set desk_snapshot = excluded.desk_snapshot`);
const week = (driver, w) => JSON.parse(localSql(`select json_build_object('owed', -settlement_amount, 'v', row_version, 'md5', md5((to_jsonb(p) - 'updated_at')::text), 'posted', metadata->'financeCore'->'postedAdjustments', 'lines', metadata->'financeCore'->'correctionLines') from ledger.driver_financial_periods p where driver_id=${q(driver)} and period_anchor=${q(w)}`));
const setClosed = (driver, w, closed) => localSql(`update ledger.driver_financial_periods set status=${closed ? "'closed'" : "'open'"}, closed_at=${closed ? 'now()' : 'null'} where driver_id=${q(driver)} and period_anchor=${q(w)}`);


const acct = (await call('POST', `${BC}/accounts`, { kind: 'bank', bankName: 'Test Bank', nickname: `Results ${randomUUID().slice(0, 4)}`, last4: '4321' })).j.id;
const NAME = Object.fromEntries(Object.entries({ andre, keisha, devon }).map(([k, id]) => [k, localSql(`select name from fleet.drivers where id=${q(id)}`).toUpperCase()]));
let n = 0;
async function upload(lines, extra = {}) {
  return call('POST', `${BC}/statements`, { accountId: acct, fileName: `r${n++}.csv`, fileSha256: createHash('sha256').update(randomUUID()).digest('hex'), format: 'csv', lines: lines.map(([amount, description, on]) => ({ postedOn: on || day, amount, description })), ...extra });
}
const get = async (id) => (await call('GET', `${BC}/lines/${id}`)).j.data;
async function one(amount, words, on) {
  const text = `${words} ${randomUUID().replace(/[^a-f]/g, '').slice(0, 6)}`.toUpperCase();
  const r = await upload([[amount, text, on]]);
  if (r.status !== 200) throw new Error(r.text.slice(0, 300));
  const line = await get(localSql(`select id from fleet.statement_lines where account_id=${q(acct)} and description=${q(text)}`));
  return { ...line, uploadId: r.j.uploadId };
}
const accept = (line, body, tok) => call('POST', `${BC}/lines/${line.id}/driver-transfer`, body, tok);
const collect = async (driver, w, amount) => (await call('POST', '/fleet-pay/settlements/collect', { driverId: driver, weekAnchor: w, amount, method: 'Bank Transfer', paidOn: day, idempotencyKey: randomUUID() })).j.movement?.id;
const note = (driver, amount, weeks, kept = 0) => localSql(`insert into fleet.driver_payment_notices (organization_id, driver_id, weeks, amount_minor, kept_minor, sent_on, receipt_key, client_key) values (${q(ORG)}, ${q(driver)}, ${q(JSON.stringify(weeks.map((w) => ({ week: w, owedMinor: 1 }))))}::jsonb, ${amount == null ? 'null' : Math.round(amount * 100)}, ${Math.round(kept * 100)}, ${q(day)}, ${amount == null ? q('fleet-docs/x.jpg') : 'null'}, ${q(randomUUID())}) returning id`);
const noteNow = (id) => JSON.parse(localSql(`select json_build_object('status', status, 'reason', reason, 'pay', payment_id) from fleet.driver_payment_notices where id=${q(id)}`));
const keptOf = async (driver) => ((await call('GET', `/fleet-pay/driver-payments/kept?driverId=${driver}`)).j.items || []).reduce((s, k) => s + k.kept, 0);
/** Removes the money these checks added and puts the weeks back; `open` then opens W1 for the checks. */
function fresh(open = true) {
  localSql(`create temp table added as select id from ledger.settlement_movements where ${mine} and created_at >= ${q(since)};
    delete from fleet.statement_lines where account_id=${q(acct)};
    delete from fleet.driver_payment_notices where ${mine};
    delete from fleet.driver_payment_parts where movement_id in (select id from added);
    delete from fleet.driver_payments where ${mine} and created_at >= ${q(since)};
    delete from fleet.transactions where driver_id in (${ids}) and created_at >= ${q(since)};
    delete from ledger.driver_settlement_transactions where driver_id in (${ids}) and created_at >= ${q(since)};
    delete from ledger.settlement_movements where reverses_movement_id in (select id from added);
    delete from ledger.settlement_movements where id in (select id from added);
    delete from ledger.driver_financial_periods where ${mine};
    insert into ledger.driver_financial_periods select * from ledger.check_weeks;`);
  if (open) for (const d of all) setClosed(d, W1, false);
}
const cents = (x) => Math.round(x * 100) / 100;
/** The driver said it, the fleet confirmed it, and no bank line shows it yet. */
async function confirmed(driver, amount, weeks, kept = 0) {
  const id = note(driver, amount, weeks.length ? weeks.map((w) => w[0]) : [W1]);
  const r = await call('POST', `/fleet-pay/driver-payment-notices/${id}/received`, { amount, kept, weeks: weeks.map(([w, a]) => ({ week: w, amount: a, owed: week(driver, w).owed })) });
  if (r.status !== 200) throw new Error(r.text.slice(0, 300));
  return { note: id, pay: r.j.paymentId };
}
const pays = (id) => JSON.parse(localSql(`select json_build_object('amount', amount_minor/100.0, 'kept', kept_minor/100.0, 'short', short_minor/100.0, 'status', status) from fleet.driver_payments where id=${q(id)}`));

try {
  check('a bank account is added', !!acct);
  // S1, F2. Confirmed 10,000, the bank shows 9,500.
  {
    fresh();
    const owed = week(devon, W1).owed;
    const c = await confirmed(devon, 10000, [[W1, 10000]]);
    check('S1 confirmed first', near(week(devon, W1).owed, owed - 10000), week(devon, W1));
    const l = await one(9500, `TRF FROM ${NAME.devon} S1`);
    const s = l.suggestion?.choice;
    check('F2 the line says: same payment, 500 short', l.status === 'suggested' && s?.kind === 'differs' && s.paymentId === c.pay && s.said === 10000 && s.gap === -500, l);
    const bulk = await call('POST', `${BC}/lines/accept-suggested`, { ids: [l.id] });
    check('F2 never accepted in bulk', bulk.j.failed?.length === 1 && near(pays(c.pay).amount, 10000), bulk.j);
    check('a plain link is refused', (await accept(l, { paymentId: c.pay })).status === 400);
    check('S8 a stale amount is refused', (await accept(l, { paymentId: c.pay, acceptAmount: true, seenAmount: 9000 })).status === 409 && near(pays(c.pay).amount, 10000));
    const r = await accept(l, { paymentId: c.pay, acceptAmount: true, seenAmount: 10000 });
    check('S1 one tap: the week owes the 500 again', r.status === 200 && near(week(devon, W1).owed, owed - 9500), [r.j, week(devon, W1), owed]);
    const after = await get(l.id);
    check('S1 the line says short', after.status === 'linked' && after.driver?.gap === -500 && after.driver.said === 10000, after);
    check('S1 the message stays received', noteNow(c.note).status === 'received');
    check('S8 pressed twice: refused', (await accept(l, { paymentId: c.pay, acceptAmount: true, seenAmount: 10000 })).status === 409 && near(week(devon, W1).owed, owed - 9500));
    const res = (await call('GET', `${BC}/statements/${l.uploadId}/driver-results`)).j.data?.items;
    check('F1 the upload result says short by 500', res?.length === 1 && res[0].state === 'short' && res[0].gap === -500 && res[0].said === 10000, res);
    check('no wallet record is left counting the first amount', localSql(`select string_agg(status || ' ' || abs(amount), ',' order by abs(amount)) from fleet.transactions where driver_id=${q(devon)} and created_at >= ${q(since)}`) === 'Completed 9500,Reversed 10000');
    // S14
    await call('POST', `${BC}/lines/${l.id}/restore`, {});
    check('S14 unlinking keeps the corrected amount', near(week(devon, W1).owed, owed - 9500) && near(pays(c.pay).amount, 9500), pays(c.pay));
    const again = await accept(l, { paymentId: c.pay });
    check('S14 and it links again', again.status === 200 && (await get(l.id)).status === 'linked', again.j);
  }
  // S2 over
  {
    fresh();
    const c = await confirmed(devon, 5000, [[W1, 5000]]);
    const owed = week(devon, W1).owed;
    const l = await one(5250.5, `TRF FROM ${NAME.devon} S2`);
    const r = await accept(l, { paymentId: c.pay, acceptAmount: true, seenAmount: 5000 });
    check('S2 the extra is kept, the week does not change', r.status === 200 && near(await keptOf(devon), 250.5) && near(week(devon, W1).owed, owed), [r.j, pays(c.pay)]);
    check('F1 over by 250.50', (await call('GET', `${BC}/statements/${l.uploadId}/driver-results`)).j.data.items[0].state === 'over');
  }
  // S3, S13 closed week
  {
    fresh();
    const c = await confirmed(devon, 10000, [[W1, 10000]]);
    setClosed(devon, W1, true);
    const [closed, next] = [week(devon, W1), week(devon, W2)];
    const l = await one(9500, `TRF FROM ${NAME.devon} S3`);
    const r = await accept(l, { paymentId: c.pay, acceptAmount: true, seenAmount: 10000 });
    const now = week(devon, W2);
    check('S3 the closed week is exactly as it was', r.status === 200 && week(devon, W1).md5 === closed.md5, r.j);
    check('S3 the open week owes 500 more', near(now.owed, next.owed + 500) && near(now.posted, -500) && now.lines?.length === 1, now);
    check('S3 a correction makes no wallet payment', localSql(`select count(*) from ledger.settlement_movements m join fleet.transactions k on k.id=m.id::text where m.kind='correction' and m.driver_id=${q(devon)} and m.created_at>=${q(since)}`) === '0');
    const rebuilt = await call('POST', `/fleet-pay/settlements/collect`, { driverId: devon, weekAnchor: W2, amount: 10, method: 'Cash', idempotencyKey: randomUUID() });
    check('S3 it still counts after the next payment on that week', rebuilt.status === 200 && near(week(devon, W2).owed, next.owed + 490), week(devon, W2));
    const out = await one(-9500, 'RETURNED TRANSFER S13');
    const opt = (await call('GET', `${BC}/lines/${out.id}/driver-options`)).j.data;
    check('F7 "the bank sent it back" lists it', opt.sentBack?.some((x) => x.paymentId === c.pay), opt.sentBack);
    const m = await call('POST', `${BC}/lines/${out.id}/driver-sent-back`, { paymentId: c.pay }, aTok);
    check('S17 a driver can not do it', m.status === 403);
    const b = await call('POST', `${BC}/lines/${out.id}/driver-sent-back`, { paymentId: c.pay });
    check('S13 all of it is owed again, on the open week', b.status === 200 && near(week(devon, W2).owed, next.owed + 9990) && week(devon, W1).md5 === closed.md5, [b.j, week(devon, W2)]);
    check('S13 the driver is told why', noteNow(c.note).status === 'not_received' && /sent this payment back/.test(noteNow(c.note).reason), noteNow(c.note));
    const [inLine, outLine] = [await get(l.id), await get(out.id)];
    check('S13 both lines say so', inLine.driver?.sentBack && outLine.linkType === 'driver_sent_back' && /Sent back by the bank/.test(JSON.stringify(outLine)), [inLine, outLine]);
  }
  // S13 open week, S7
  {
    fresh();
    const owed = week(andre, W1).owed;
    const c = await confirmed(andre, 1000, [[W1, 1000]]);
    const l = await one(1000, `TRF FROM ${NAME.andre} S13`);
    check('exact: linked by Roam', l.status === 'linked' && l.decidedBy === 'roam' && !l.driver?.gap, l);
    const out = await one(-1000, 'RETURNED TRANSFER S13B');
    const b = await call('POST', `${BC}/lines/${out.id}/driver-sent-back`, { paymentId: c.pay });
    check('S13 open week: owed again', b.status === 200 && near(week(andre, W1).owed, owed) && pays(c.pay).status === 'reversed', [b.j, week(andre, W1)]);
    const me = (await call('GET', INFO, undefined, aTok)).j;
    check('D3 the driver sees Not received and the reason', me.notices?.some((n) => n.id === c.note && n.status === 'not_received' && /sent this payment back/.test(n.reason)), me.notices);
    const c2 = await confirmed(andre, 1000, [[W1, 1000]]);
    setClosed(andre, W1, true); setClosed(andre, W2, true);
    const s = await one(900, `TRF FROM ${NAME.andre} S7`);
    const no = await accept(s, { paymentId: c2.pay, acceptAmount: true, seenAmount: 1000 });
    check('S7 no open week: refused in plain words', no.status === 409 && no.j.code === 'NO_OPEN_WEEK' && near(pays(c2.pay).amount, 1000), no.j);
  }
  // S9, S10 logged by hand
  {
    fresh();
    const owed = week(devon, W1).owed;
    const id = await collect(devon, W1, 8000);
    const l = await one(7600, 'ONLINE DEPOSIT S10');
    check('S10 a line that names nobody is never given to a driver', l.status === 'to_review' && !l.suggestion, l);
    const opt = (await call('GET', `${BC}/lines/${l.id}/driver-options`)).j.data;
    check('F3 the window lists the earlier payment', opt.unseen?.some((x) => x.driverId === devon && x.movementIds[0] === id && x.gap === -400), opt.unseen);
    const w = { week: W1, amount: 3657.5, owed: week(devon, W1).owed };
    const log = { driverId: devon, weeks: [w], kept: cents(7600 - 3657.5) };
    const no = await accept(l, log);
    check('S10 logging it again is refused, with the payment', no.status === 409 && no.j.code === 'EARLIER_PAYMENT' && no.j.earlier?.[0]?.gap === -400, no.j);
    const yes = await accept(l, { movementIds: [id], acceptAmount: true, seenAmount: 8000 });
    check('S9 same money: counted once, at what arrived', yes.status === 200 && near(week(devon, W1).owed, owed - 7600), [yes.j, week(devon, W1)]);
    const id2 = await collect(devon, W1, 100);
    const l2 = await one(50, `TRF FROM ${NAME.devon} S10B`);
    const other = await accept(l2, { driverId: devon, weeks: [{ week: W1, amount: 50, owed: week(devon, W1).owed }], kept: 0, otherMoney: [id2] });
    check('S10 "other money" is logged', other.status === 200 && near(week(devon, W1).owed, owed - 7750), [other.j, week(devon, W1)]);
  }
  // S11, F6 a message of another amount
  {
    fresh();
    const owed = week(devon, W1).owed;
    const id = note(devon, 6000, [W1]);
    const l = await one(5500, `TRF FROM ${NAME.devon} S11`);
    const s = l.suggestion?.choice;
    check('F2 the message is suggested with the gap', s?.kind === 'notice' && s.noticeId === id && s.said === 6000 && s.gap === -500 && s.weeks[0].amount === 5500, l.suggestion);
    const body = { driverId: devon, noticeId: id, weeks: [{ week: W1, amount: 5500, owed }], kept: 0 };
    check('S11 refused until both amounts were shown', (await accept(l, body)).status === 400 && noteNow(id).status === 'sent');
    const r = await accept(l, { ...body, acceptAmount: true });
    check('S11 accepted at what the bank shows', r.status === 200 && near(week(devon, W1).owed, owed - 5500) && noteNow(id).status === 'received', r.j);
    const id2 = note(andre, 1433.5, [W1]);
    const ok = await call('POST', `/fleet-pay/driver-payment-notices/${id2}/received`, { amount: 1400, acceptAmount: true, kept: 0, weeks: [{ week: W1, amount: 1400, owed: week(andre, W1).owed }] });
    const me = (await call('GET', INFO, undefined, aTok)).j.notices.find((n) => n.id === id2);
    check('F6, D1 the same from Check payment; the driver sees 1,400 arrived', ok.status === 200 && me?.arrived === 1400 && me.amount === 1433.5, [ok.j, me]);
  }
  // S12 never came
  {
    fresh();
    const owed = week(devon, W1).owed;
    const c = await confirmed(devon, 2000, [[W1, 2000]]);
    const short = await call('POST', `${BC}/not-seen/never-came`, { kind: 'transfer', id: c.pay, amount: 2000, reason: '' });
    check('F5 a reason is needed', short.status === 400, short.j);
    const r = await call('POST', `${BC}/not-seen/never-came`, { kind: 'transfer', id: c.pay, amount: 2000, reason: 'It is not in our bank' });
    check('S12 taken back, owed again, driver told', r.status === 200 && near(week(devon, W1).owed, owed) && noteNow(c.note).reason === 'It is not in our bank', [r.j, week(devon, W1)]);
    const id = await collect(devon, W1, 300);
    setClosed(devon, W1, true);
    const [closed, next] = [week(devon, W1), week(devon, W2)];
    const r2 = await call('POST', `${BC}/not-seen/never-came`, { kind: 'collect', id, amount: 300, reason: 'It is not in our bank' });
    check('S12 closed week: it goes on the open week', r2.status === 200 && week(devon, W1).md5 === closed.md5 && near(week(devon, W2).owed, next.owed + 300), [r2.j, week(devon, W2)]);
    const told = JSON.parse(localSql(`select coalesce(json_agg(json_build_object('status', status, 'reason', reason, 'amount', amount_minor/100.0, 'week', weeks->0->>'week', 'seen', driver_seen_at)), '[]') from fleet.driver_payment_notices where organization_id=${q(ORG)} and driver_id=${q(devon)} and client_key like 'bank-%' and created_at >= ${q(since)}`));
    check('S12 logged by hand, no message from the driver: they are told too', told.length === 1 && told[0].status === 'not_received' && told[0].reason === 'It is not in our bank' && near(told[0].amount, 300) && told[0].week === W1 && !told[0].seen, told);
    const n2 = note(andre, 500, [W1]);
    const r3 = await call('POST', `${BC}/not-seen/never-came`, { kind: 'notice', id: n2, reason: 'It is not in our bank' });
    check('S12 a waiting message is answered', r3.status === 200 && noteNow(n2).status === 'not_received', r3.j);
    check('S17 a driver can not', (await call('POST', `${BC}/not-seen/never-came`, { kind: 'notice', id: n2, reason: 'x x x' }, aTok)).status === 403);
  }
  // S15, D2, D4 kept money
  {
    fresh();
    const owed = week(andre, W1).owed; // 1,433.50
    const c = await confirmed(andre, 400, [], 400);
    const me = (await call('GET', INFO, undefined, aTok)).j;
    check('S15 the driver sees 400 to come off', me.keptFree === 400, me);
    const send = (extra) => call('POST', `${INFO}/sent`, { weeks: [W1], seenTotal: owed, sentOn: today, clientKey: randomUUID(), ...extra }, aTok);
    const old = await send({ seenKept: 300 });
    check('D4 kept money changed: look again', old.status === 409 && old.j.code === 'AMOUNT_CHANGED', old.j);
    const ok = await send({ seenKept: 400 });
    const n1 = ok.j.info?.notices?.[0];
    check('S15 they send 1,033.50, and nothing is free twice', ok.status === 200 && near(n1?.amount, owed - 400) && n1.keptUsed === 400 && ok.j.info.keptFree === 0, ok.j);
    const got = await call('POST', `/fleet-pay/driver-payment-notices/${n1.id}/received`, { amount: cents(owed - 400), kept: 0, weeks: [{ week: W1, amount: cents(owed - 400), owed }] });
    check('S15 confirmed: the kept 400 goes on the week, all paid', got.status === 200 && near(week(andre, W1).owed, 0) && near(await keptOf(andre), 0), [got.j, week(andre, W1), pays(c.pay)]);
  }
  // S16, F4 not in the bank
  {
    fresh();
    const id = await collect(keisha, W1, 777.77);
    localSql(`update ledger.settlement_movements set metadata = metadata || jsonb_build_object('paidOn', ${q(plusDays(today, -6))}) where id=${q(id)}`);
    const list = async () => (await call('GET', `${BC}/not-seen`)).j.data;
    const at = async () => (await list()).items.find((x) => x.id === id)?.stage;
    localSql(`update fleet.statement_uploads set period_from=${q(plusDays(today, -30))}, period_to=${q(plusDays(today, -4))} where account_id=${q(acct)}`);
    check('S16 2 days covered: not listed', (await at()) === undefined);
    localSql(`update fleet.statement_uploads set period_to=${q(plusDays(today, -3))} where account_id=${q(acct)}`);
    check('S16 3 days covered: not yet', (await at()) === 'yet', await list());
    localSql(`update fleet.statement_uploads set period_to=${q(plusDays(today, 4))} where account_id=${q(acct)}`);
    check('S16 10 days covered: missing', (await at()) === 'missing');
    const from = plusDays(today, -6);
    const near1 = await one(700, 'ONLINE DEPOSIT F4', from), named = await one(690, `TRF FROM ${NAME.keisha} F4`, from), notHers = await one(710, `TRF FROM ${NAME.devon} F4`, from);
    const f = (await call('GET', `${BC}/not-seen/lines?amount=777.77&day=${from}&driver=${keisha}`)).j;
    check('F4 other amounts: named first, then unnamed, never another driver\'s', f.items?.length === 0 && f.others?.map((x) => x.id).join() === [named.id, near1.id].join(), [f, notHers.id]);
  }
  // S17 a manager
  {
    const l = await one(5, 'ONLINE DEPOSIT S17');
    const r = await accept(l, { paymentId: randomUUID(), acceptAmount: true, seenAmount: 6 }, mTok);
    check('S17 an unknown payment is not found', [403, 404].includes(r.status), r.j);
  }
} finally {
  fresh(false);
  localSql(`delete from fleet.statement_lines where account_id=${q(acct)}; delete from fleet.statement_left_out where account_id=${q(acct)}; delete from fleet.statement_uploads where account_id=${q(acct)}; delete from fleet.money_accounts where id=${q(acct)};
    drop table ledger.check_weeks;`);
}
result();

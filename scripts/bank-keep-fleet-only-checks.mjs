#!/usr/bin/env node
/**
 * Bank & Cards keeps only what is for the fleet, called for real on the LOCAL test copy.
 *   node scripts/bank-keep-fleet-only-checks.mjs --slot=a     (the slot this worktree holds)
 * Makes its own bank account and removes everything it made at the end.
 */
import { createHash, randomUUID } from 'node:crypto';
import { BC, ORG, call, check, localSql, q, result } from './lib/driverBankChecks.mjs';

const acct = await call('POST', `${BC}/accounts`, { kind: 'bank', bankName: 'Test Bank', nickname: `Keep ${randomUUID().slice(0, 4)}`, last4: '4321' });
const accountId = acct.j.id;
const tag = randomUUID().slice(0, 6).replace(/\d/g, 'x').toUpperCase();
const L = (postedOn, amount, description) => ({ postedOn, amount, description });
const sha = () => createHash('sha256').update(randomUUID()).digest('hex');
const save = (fileSha256, lines, extra = {}) => call('POST', `${BC}/statements`, { accountId, fileName: 'keep-check.pdf', fileSha256, format: 'csv', openingBalance: 1000, closingBalance: 1000 + lines.reduce((s, l) => s + l.amount, 0), lines, ...extra });
const list = async (extra = '') => (await call('GET', `${BC}/lines?from=2025-03-01&to=2025-03-31&account=${accountId}&limit=100${extra}`)).j.items;
const count = (table) => Number(localSql(`select count(*) from fleet.${table} where account_id=${q(accountId)}`));

// Bills are switched off for the fake company: on for this check only, then put back as it was.
const FLAG = "key='feature_flag:expense_hub_v1'";
const flagWas = localSql(`select value::text from public.kv_store_37f42386 where ${FLAG}`);
localSql(`insert into public.kv_store_37f42386(key,value) values('feature_flag:expense_hub_v1', '{"enabled":true}') on conflict (key) do update set value=excluded.value`);

try {
  const shop = L('2025-03-03', -4100.11, `PLUMBER ${tag}`);
  const gift = L('2025-03-04', 9900.22, `GIFT ${tag}`);
  const parts = L('2025-03-05', -7300.33, `BRAKE PADS ${tag}`);
  const interest = L('2025-03-06', 12.34, 'INTEREST CREDIT');
  const first = sha();
  const dry = await save(first, [shop, gift, parts, interest], { dryRun: true });
  check('preview adds up and saves nothing', dry.j.preview?.balance?.state === 'ok' && count('statement_uploads') === 0, dry.j);
  const s = await save(first, [shop, gift, parts, interest], { fileUrl: 'https://example.test/x.pdf' });
  check('statement saves', s.status === 200, s.j);
  const up = JSON.parse(localSql(`select row_to_json(u) from fleet.statement_uploads u where account_id=${q(accountId)}`));
  check('no file and no balances are kept, even when a file link is sent', !up.file_key && up.opening_balance == null && up.closing_balance == null && Number(up.money_in) === 0, up);
  check('it still says it added up', up.balance_check === 'ok', up);
  check('no line keeps the account balance', localSql(`select count(*) from fleet.statement_lines where account_id=${q(accountId)} and running_balance is not null`) === '0');
  let lines = await list();
  check('bank interest was never saved', lines.length === 3 && !lines.some((l) => /INTEREST/i.test(l.description)), lines);
  check('its mark holds no words', count('statement_left_out') === 1 && !localSql(`select mark from fleet.statement_left_out where account_id=${q(accountId)}`).includes('INTEREST'));

  const id = (d) => lines.find((l) => l.description.includes(d))?.id;
  const gone = await call('POST', `${BC}/lines/${id('PLUMBER')}/ignore`, {});
  check('Not business works without a reason', gone.status === 200, gone.j);
  check('the payment is deleted, not hidden', localSql(`select count(*) from fleet.statement_lines where description=${q(shop.description)}`) === '0' && count('statement_left_out') === 2);
  const twice = await call('POST', `${BC}/lines/${id('PLUMBER')}/ignore`, {});
  check('doing it twice says not found', twice.status === 404, twice.j);

  const st = (await call('GET', `${BC}/statements`)).j.items.find((u) => u.accountId === accountId);
  check('the statement counts only what is kept', st.lineCount === 2 && st.fleetIn === 9900.22 && st.fleetOut === 7300.33 && !('fileUrl' in st) && !('moneyIn' in st), st);

  // The same payment in an overlapping statement stays out.
  const second = sha();
  const o = await save(second, [shop, L('2025-03-10', -55.55, `OIL ${tag}`)], { dryRun: true });
  check('an overlapping statement leaves it out', o.j.preview?.leftOut === 1 && o.j.preview?.lineCount === 2 && o.j.preview?.skipped === 0, o.j);
  await save(second, [shop, L('2025-03-10', -55.55, `OIL ${tag}`)]);
  lines = await list();
  check('and saves only the new one', lines.length === 3 && !id('PLUMBER'), lines);

  // Taken out by mistake: the same file brings it back.
  const plain = await save(first, [shop, gift, parts, interest]);
  check('the same file again is refused', plain.status === 409 && plain.j.error === 'ALREADY_UPLOADED', plain.j);
  const look = await save(first, [shop, gift, parts, interest], { dryRun: true });
  check('but its preview offers what was left out', look.j.preview?.leftOut === 2 && look.j.preview?.skipped === 2, look.j);
  const back = await save(first, [shop, gift, parts, interest], { includeLeftOut: true });
  lines = await list();
  check('Bring back puts them in To review', back.status === 200 && lines.find((l) => l.description.includes('PLUMBER'))?.status === 'to_review' && lines.length === 5, [back.j, lines]);
  check('no second statement was made', count('statement_uploads') === 2 && count('statement_left_out') === 0);

  // Always leave out: takes the waiting ones too.
  const more = sha();
  await save(more, [L('2025-03-12', -200.5, `CINEMA ${tag}`), L('2025-03-13', -300.5, `CINEMA ${tag}`)]);
  lines = await list();
  const rule = await call('POST', `${BC}/lines/${id('CINEMA')}/ignore`, { remember: true });
  lines = await list();
  check('Always leave out removes the ones like it', rule.j.alsoChanged === 1 && !id('CINEMA'), [rule.j, lines]);
  await save(sha(), [L('2025-03-20', -210.5, `CINEMA ${tag}`)]);
  check('and the next one is never saved', localSql(`select count(*) from fleet.statement_lines where description like ${q(`CINEMA ${tag}%`)}`) === '0');

  // Bringing back still finishes when the old mark cannot be removed: the payment is already saved by then.
  const paint = sha();
  const paintLines = [L('2025-03-14', -640.5, `PAINT ${tag}`)];
  await save(paint, paintLines);
  lines = await list();
  await call('POST', `${BC}/lines/${id('PAINT')}/ignore`, {});
  localSql(`create or replace function pg_temp_keep_check() returns trigger language plpgsql as $f$ begin raise exception 'check: mark stays'; end $f$; create trigger keep_check before delete on fleet.statement_left_out for each row when (old.account_id = ${q(accountId)}) execute function pg_temp_keep_check()`);
  const stuck = await save(paint, paintLines, { includeLeftOut: true });
  localSql(`drop trigger keep_check on fleet.statement_left_out; drop function pg_temp_keep_check()`);
  check('Bring back finishes even when the old mark cannot be removed', stuck.status === 200 && (await list()).filter((l) => l.description.includes('PAINT')).length === 1, stuck.j);

  // A payment that is linked cannot be removed.
  lines = await list();
  localSql(`update fleet.statement_lines set status='linked', link_type='toll_topup', link_id=${q(randomUUID())} where id=${q(id('BRAKE'))}`);
  const linked = await call('POST', `${BC}/lines/${id('BRAKE')}/ignore`, {});
  check('a linked payment is never removed', linked.status === 409 && (await list()).some((l) => l.description.includes('BRAKE')), linked.j);

  // Recorded from the bank: no receipt points at a statement file.
  const rec = await call('POST', `${BC}/lines/${id('OIL')}/record`, { category: 'Other', description: `Oil ${tag}`, vehicleIds: [] });
  const doc = rec.j.docId ? JSON.parse(localSql(`select coalesce(payload_json->'receipts','[]') from fleet.expense_documents where id=${q(rec.j.docId)}`)) : null;
  check('Record expense works with no statement file', rec.status === 200 && Array.isArray(doc) && doc.length === 0, [rec.j, doc]);

  const cf = JSON.parse(localSql(`select public.svc_fs_bank_summary(${q(ORG)}, '2025-03-01', '2025-03-31')`));
  check('reports: a clean statement is not "off by"', cf.statements.filter((x) => x.account_id === accountId).every((x) => Number(x.off_by) === 0) && !('notBusiness' in cf), cf.statements);
  await save(sha(), [L('2025-03-21', -10.5, `OFF ${tag}`)], { closingBalance: 5000, saveAnyway: true });
  const cf2 = JSON.parse(localSql(`select public.svc_fs_bank_summary(${q(ORG)}, '2025-03-01', '2025-03-31')`));
  check('reports: one that did not add up still says so', cf2.statements.some((x) => x.account_id === accountId && Math.abs(Number(x.off_by)) > 4000), cf2.statements);
  const pack = JSON.parse(localSql(`select public.svc_fs_accountant_pack(${q(ORG)}, '2025-03-01', '2025-03-31')`));
  check("accountant's pack lists no left-out payments", !('notBusiness' in pack) && pack.costs.every((x) => x.category !== 'Other' || Number(x.missingReceipt) === 0), pack);
  const other = localSql(`select public.svc_bank_leave_out(gen_random_uuid(), array[${q(id('GIFT'))}]::uuid[])`);
  check('another company can never remove it', other === '0' && (await list()).some((l) => l.description.includes('GIFT')));
  check('signed-in people cannot call the database part directly', localSql(`select has_function_privilege('authenticated','public.svc_bank_leave_out(uuid,uuid[])','execute') or has_table_privilege('authenticated','public.fleet_statement_left_out','select') or has_table_privilege('anon','fleet.statement_left_out','select')`) === 'f');
  if (rec.j.docId) await call('POST', `/fleet-ops/expense-hub/documents/${rec.j.docId}/void`, { reason: 'check clean-up' });
} finally {
  localSql(`drop trigger if exists keep_check on fleet.statement_left_out; drop function if exists pg_temp_keep_check()`);
  localSql(flagWas ? `update public.kv_store_37f42386 set value=${q(flagWas)}::jsonb where ${FLAG}` : `delete from public.kv_store_37f42386 where ${FLAG}`);
  localSql(`delete from fleet.statement_uploads where account_id=${q(accountId)}; delete from fleet.statement_rules where match_words like ${q(`%${tag}%`)}; delete from fleet.money_accounts where id=${q(accountId)}`);
}
result();

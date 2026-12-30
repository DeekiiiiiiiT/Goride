-- Checks for *_finance_nightly_checks.sql. Test copy only; everything is rolled back.
-- docker exec -i <db container> psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/finance_nightly_checks.sql
begin;

create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;

insert into auth.users (id, email, aud, role, raw_app_meta_data, raw_user_meta_data) values
  ('aaaaaaaa-1111-4000-8000-0000000000a1', 'nightly-owner@local.test', 'authenticated', 'authenticated', '{"role":"admin"}', '{}');
insert into public.organizations (id, owner_id, name) values
  ('bbbbbbbb-1111-4000-8000-0000000000b1', 'aaaaaaaa-1111-4000-8000-0000000000a1', 'Nightly Co'),
  ('bbbbbbbb-1111-4000-8000-0000000000b2', 'aaaaaaaa-1111-4000-8000-0000000000a1', 'Other Co');
insert into ledger.accounts (id, account_key, account_class) values
  ('cccccccc-1111-4000-8000-0000000000c1', 'nightly:fuel', 'expense'),
  ('cccccccc-1111-4000-8000-0000000000c2', 'nightly:driver', 'liability');

create function pg_temp.entry(p_key text, p_type text, p_amount numeric, p_meta jsonb, p_at timestamptz default now() - interval '3 days',
  p_org uuid default 'bbbbbbbb-1111-4000-8000-0000000000b1') returns uuid language sql as $$
  insert into ledger.entries (organization_id, idempotency_key, entry_type, product, debit_account_id, credit_account_id, amount_minor, currency, effective_at, metadata)
  values (p_org, p_key, p_type, 'fleet', 'cccccccc-1111-4000-8000-0000000000c1', 'cccccccc-1111-4000-8000-0000000000c2', round(p_amount * 100), 'JMD', p_at,
    '{"platform":"Uber","driverId":"d1"}'::jsonb || p_meta) returning id;
$$;
create function pg_temp.scan() returns jsonb language sql as $$
  select public.finance_doctor_ledger_scan('bbbbbbbb-1111-4000-8000-0000000000b1', now() - interval '60 days', now() + interval '1 day');
$$;
create function pg_temp.toll_line(p_n int, p_amount numeric, p_refund numeric) returns uuid language sql as $$
  select pg_temp.entry('kv_ledger_event:payment_line:t' || p_n, 'toll_support_adjustment', p_amount, jsonb_build_object(
    'description', 'trip completed order', 'lineKind', 'toll_refund', 'tripId', format('dddddddd-1111-4000-8000-%s', lpad(p_n::text, 12, '0')),
    'fareBreakdown', jsonb_build_object('tollRefund', p_refund)));
$$;
create function pg_temp.trip_refund(p_n int, p_amount numeric, p_at timestamptz default now() - interval '3 days') returns uuid language sql as $$
  select pg_temp.entry(format('kv_ledger_event:trip:dddddddd-1111-4000-8000-%s|toll_reimbursement', lpad(p_n::text, 12, '0')), 'toll_reimbursement', p_amount,
    jsonb_build_object('tripId', format('dddddddd-1111-4000-8000-%s', lpad(p_n::text, 12, '0'))), p_at);
$$;

-- ── finance-doctor C3: ordinary Uber toll refunds are quiet, mislabelled fares are not ──
select pg_temp.toll_line(1, 380, 380), pg_temp.trip_refund(1, 380);
select pg_temp.toll_line(2, 380, 380), pg_temp.trip_refund(2, 380, now() - interval '61 days');
select pg_temp.entry('kv_ledger_event:payment_line:support', 'toll_support_adjustment', 15,
  '{"description":"Support Adjustment: 11111111-2222-4333-8444-555555555555","lineKind":"toll_refund"}');
select pg_temp.check((pg_temp.scan()#>>'{C3,rows}')::int = 0, 'an Uber toll refund that the trip also booked is not flagged');
select pg_temp.toll_line(3, 1592, 380), pg_temp.trip_refund(3, 380);
select pg_temp.check((pg_temp.scan()#>>'{C3,rows}')::int = 1 and pg_temp.scan()#>>'{C3,detail,0,why}' = 'amount is not the toll refund',
  'a full fare booked as a toll refund is flagged');
select pg_temp.toll_line(4, 380, 380);
select pg_temp.check((pg_temp.scan()#>>'{C3,rows}')::int = 2, 'a toll refund with no reimbursement on the trip is flagged');
select pg_temp.entry('kv_ledger_event:payment_line:old', 'toll_support_adjustment', 1700, '{"description":"trip completed order","tripId":"dddddddd-1111-4000-8000-000000000001"}');
select pg_temp.check((pg_temp.scan()#>>'{C3,rows}')::int = 3, 'an old row with no fare parts is compared with the trip''s own refund');

-- ── the other checks still work ──
select pg_temp.check((pg_temp.scan()#>>'{C1,clusters}')::int = 0, 'no double cash yet');
select pg_temp.entry('cash-a', 'payout_cash', 500, '{}'), pg_temp.entry('cash-b', 'payout_cash', 500, '{}');
select pg_temp.check((pg_temp.scan()#>>'{C1,clusters}')::int = 1 and (pg_temp.scan()#>>'{C1,posted}')::numeric = 1000 and (pg_temp.scan()#>>'{C1,real}')::numeric = 500,
  'the same cash posted twice is flagged once');
insert into ledger.entries (organization_id, idempotency_key, entry_type, product, debit_account_id, credit_account_id, amount_minor, currency, reference_type, reference_id)
  select organization_id, 'undo-' || id, 'payout_cash_reversal', product, credit_account_id, debit_account_id, amount_minor, currency, 'reversal', id::text
  from ledger.entries where idempotency_key = 'cash-b';
select pg_temp.check((pg_temp.scan()#>>'{C1,clusters}')::int = 0, 'a copy that was already reversed is settled');
select pg_temp.entry('kv_ledger_event:trip:dddddddd-1111-4000-8000-000000000009|toll_charge', 'toll_charge', 370, '{}'),
  pg_temp.entry('kv_ledger_event:trip:dddddddd-1111-4000-8000-000000000009|toll_reimbursement', 'toll_reimbursement', 370, '{}');
select pg_temp.check((pg_temp.scan()#>>'{C2,tripChargeRows}')::int = 1 and (pg_temp.scan()#>>'{C2,uniquenessDupes}')::int = 1, 'a trip toll posted as a charge and twice is flagged');
select pg_temp.entry('cash-c', 'payout_cash', 77, '{"platform":""}');
select pg_temp.check((pg_temp.scan()#>>'{C4,rows}')::int = 1 and (pg_temp.scan()#>>'{C4,payoutCashRows}')::int = 1, 'money with no platform is flagged');
select pg_temp.entry('case-a', 'toll_support_adjustment', 15, '{"description":"Toll support adjustment","supportCaseId":"11111111"}');
select pg_temp.check((pg_temp.scan()#>>'{C6,rows}')::int = 1, 'one support case booked through two doors is flagged');

-- ── bounded: another company and older days stay out ──
select pg_temp.entry('cash-old-a', 'payout_cash', 9, '{}', now() - interval '70 days'), pg_temp.entry('cash-old-b', 'payout_cash', 9, '{}', now() - interval '70 days'),
  pg_temp.entry('cash-other-a', 'payout_cash', 8, '{}', now(), 'bbbbbbbb-1111-4000-8000-0000000000b2'), pg_temp.entry('cash-other-b', 'payout_cash', 8, '{}', now(), 'bbbbbbbb-1111-4000-8000-0000000000b2');
select pg_temp.check((pg_temp.scan()#>>'{C1,clusters}')::int = 0, 'only this company and these days are read');
select pg_temp.check(public.finance_doctor_orgs() @> '["bbbbbbbb-1111-4000-8000-0000000000b1","bbbbbbbb-1111-4000-8000-0000000000b2"]', 'both companies are found');

-- ── finance-recon: accounts come from the linked ledger entry ──
insert into ledger.financial_events (id, organization_id, idempotency_key, domain, event_type, source_system, source_id, driver_id, occurred_at, period_anchor, amount_minor, direction, ledger_entry_id, reverses_event_id) values
  ('eeeeeeee-1111-4000-8000-0000000000e1', 'bbbbbbbb-1111-4000-8000-0000000000b1', 'n-e1', 'fuel', 'fuel_driver_share', 'test', 'e1', 'd1', now(), current_date - 7, 1000, 'outflow', (select id from ledger.entries where idempotency_key = 'cash-a'), null),
  ('eeeeeeee-1111-4000-8000-0000000000e2', 'bbbbbbbb-1111-4000-8000-0000000000b1', 'n-e2', 'fuel', 'fuel_driver_share', 'test', 'e2', 'd1', now(), current_date - 7, 2000, 'outflow', null, null),
  ('eeeeeeee-1111-4000-8000-0000000000e3', 'bbbbbbbb-1111-4000-8000-0000000000b1', 'n-e3', 'fuel', 'fuel_company_share', 'test', 'e3', 'd1', now(), current_date - 7, 3000, 'outflow', null, null),
  ('eeeeeeee-1111-4000-8000-0000000000e4', 'bbbbbbbb-1111-4000-8000-0000000000b1', 'n-e4', 'fuel', 'fuel_company_share', 'test', 'e4', 'd1', now(), current_date + 30, 3000, 'inflow', null, 'eeeeeeee-1111-4000-8000-0000000000e3'),
  ('eeeeeeee-1111-4000-8000-0000000000e5', 'bbbbbbbb-1111-4000-8000-0000000000b1', 'n-e5', 'fuel', 'fuel_company_share', 'test', 'e5', 'd2', now(), current_date - 7, 3000, 'inflow', null, null);
select pg_temp.check(
  (select array_agg(right(id::text, 2) || ':' || coalesce(debit_account_key, '-') || ':' || coalesce(credit_account_key, '-') order by id)
    from public.finance_recon_events(array['d1'], current_date - 56, current_date)) = array['e1:nightly:fuel:nightly:driver', 'e2:-:-'],
  'only counting events of the asked drivers come back, with their two accounts');
select pg_temp.check((select count(*) from public.finance_recon_events(array['d1', 'd2'], current_date - 56, current_date, 'eeeeeeee-1111-4000-8000-0000000000e1', 1)) = 1, 'pages follow the last id');

-- ── finance-recon: weekly sums ──
select pg_temp.entry('f1', 'fare_earning', 100, '{"periodStart":"2026-12-07","cashCollected":60}', '2026-12-09T12:00:00Z'),
  pg_temp.entry('f2', 'fare_earning', 40, '{"periodStart":"2026-12-07","reversal":true,"cashCollected":40}', '2026-12-09T12:00:00Z'),
  pg_temp.entry('f3', 'fare_earning', 10, '{"platform":null,"cashCollected":"n/a"}', '2026-12-13T23:30:00Z'),
  pg_temp.entry('f4', 'fare_earning', 90, '{"platform":"InDrive","grossAmount":100}', '2026-12-10T12:00:00Z'),
  pg_temp.entry('t1', 'tip', 5, '{}', '2026-12-10T12:00:00Z'),
  pg_temp.entry('s1', 'statement_line', 25, '{"lineCode":"REFUNDS_TOLL"}', '2026-12-10T12:00:00Z'),
  pg_temp.entry('s2', 'statement_line', 99, '{"lineCode":"OTHER"}', '2026-12-10T12:00:00Z'),
  pg_temp.entry('p1', 'payout_cash', 60, '{}', '2026-12-10T12:00:00Z');
select pg_temp.check(public.finance_recon_statement_buckets('bbbbbbbb-1111-4000-8000-0000000000b1', '2026-12-07', '2026-12-13') = jsonb_build_array(
  jsonb_build_object('week', '2026-12-07', 'platform', 'InDrive', 'driverId', 'd1', 'fare', 90, 'earned', 100, 'toll', 0, 'cash', 0, 'tripCash', 0, 'bothCashSources', false),
  jsonb_build_object('week', '2026-12-07', 'platform', 'Uber', 'driverId', 'd1', 'fare', 110, 'earned', 115, 'toll', 25, 'cash', 60, 'tripCash', 60, 'bothCashSources', true)),
  'fares, gross fares with tips, toll refunds and cash add up per week, without reversals');

-- ── server only ──
select pg_temp.check(not bool_or(has_function_privilege(r, p.oid, 'execute')), 'visitors and signed-in people cannot call them')
  from pg_proc p cross join unnest(array['anon', 'authenticated']) r
  where p.pronamespace = 'public'::regnamespace and p.proname in ('finance_recon_events', 'finance_recon_statement_buckets', 'finance_doctor_orgs', 'finance_doctor_ledger_scan');
select pg_temp.check(bool_and(has_function_privilege('service_role', p.oid, 'execute')), 'our server can')
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('finance_recon_events', 'finance_recon_statement_buckets', 'finance_doctor_orgs', 'finance_doctor_ledger_scan');
rollback;

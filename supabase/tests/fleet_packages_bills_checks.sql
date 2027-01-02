-- Fleet packages: the bills, payments, late bills, and Open for sale. Changes nothing (ends with rollback).
-- Numbers in brackets are the done tests in docs/plans/fleet-packages-by-line.md section 11.
-- Run: psql -v ON_ERROR_STOP=1 -f supabase/tests/fleet_packages_bills_checks.sql
-- The day is set by hand here, in 2031, so every sum comes out the same on any day this runs.
begin;
set local timezone = 'UTC';
create or replace function fleet.plan_today() returns date language sql stable set search_path to '' as $$ select coalesce(nullif(current_setting('check.today', true), '')::date, (now() at time zone 'America/Jamaica')::date) $$;
create function pg_temp.ok(p_what text, p_true boolean) returns void language plpgsql as $$
begin if p_true is distinct from true then raise exception 'FAILED: %', p_what; end if; raise notice 'ok: %', p_what; end $$;
create function pg_temp.eq(p_what text, p_got anycompatible, p_want anycompatible) returns void language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; raise notice 'ok: %', p_what; end $$;
create function pg_temp.says(p_sql text) returns text language plpgsql as $$ begin execute p_sql; return 'allowed'; exception when others then return sqlerrm; end $$;
create function pg_temp.org(n integer) returns uuid language sql as $$ select ('fe000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.login(n integer) returns uuid language sql as $$ select ('fe000000-0000-4000-8000-00000001' || lpad(n::text, 4, '0'))::uuid $$;
create function pg_temp.act(p_action text, p_data jsonb default '{}', n integer default null) returns jsonb language sql as $$
  select public.svc_plan_command(gen_random_uuid(), null, 'Checker', p_action, case when n is null then null else pg_temp.org(n) end,
    case when n is null then p_data else jsonb_build_object('stamp', (select id || ':' || row_version from fleet.company_plans where organization_id = pg_temp.org(n) and state = 'current')) || p_data end) $$;
create function pg_temp.pick(p_action text, p_data jsonb, n integer) returns jsonb language sql as $$
  select pg_temp.act(p_action, p_data || jsonb_build_object('sumMinor', pg_temp.act(p_action, p_data || '{"preview": true}', n) -> 'sumMinor'), n) $$;
create function pg_temp.stopped(p_what text, p_code text, p_action text, p_data jsonb default '{}', n integer default null) returns void language plpgsql as $$
declare v text := 'allowed';
begin
  begin perform pg_temp.act(p_action, p_data, n); exception when others then v := sqlerrm; end;
  perform pg_temp.eq(p_what, v, 'PLAN:' || p_code);
end $$;
create function pg_temp.plan(n integer) returns fleet.company_plans language sql set timezone to 'UTC' as $$ select p.* from fleet.company_plans p where organization_id = pg_temp.org(n) and state = 'current' $$;
create function pg_temp.stand(n integer) returns text language sql set timezone to 'UTC' as $$ select concat_ws(' ', standing, why, also) from fleet.company_standings where organization_id = pg_temp.org(n) and to_on is null $$;
create function pg_temp.cars(n integer, p_many integer, p_lines text[], p_tag text default 'a', p_since date default '2026-02-01') returns void language sql as $$
  insert into fleet.vehicles (id, organization_id, legacy_kv_id, license_plate, service_lines, created_at) select 'bt' || n || p_tag || i, pg_temp.org(n)::text, 'bt' || n || p_tag || i, 'BT' || n || p_tag || i, p_lines, p_since from generate_series(1, p_many) i $$;
create function pg_temp.signup(n integer, p_lines text[], p_login integer default null) returns void language plpgsql as $$
begin
  insert into auth.users (id, email) values (pg_temp.login(coalesce(p_login, n)), 'bill-check-' || coalesce(p_login, n) || '@local.test') on conflict do nothing;
  insert into public.organizations (id, name, business_type, service_lines, owner_id, product_line, created_at) values (pg_temp.org(n), 'Bill check ' || n, 'rideshare', p_lines, pg_temp.login(coalesce(p_login, n)), 'fleet', '2026-01-01');
end $$;
create function pg_temp.on(p_day date) returns void language sql as $$ select set_config('check.today', p_day::text, true) $$;
-- The hourly run for one company on a day. Every day from the last one, as it really runs, or only that day.
create function pg_temp.night(n integer, p_day date) returns jsonb language plpgsql as $$ begin perform pg_temp.on(p_day); return fleet.plan_hourly_one(pg_temp.org(n), p_day); end $$;
create function pg_temp.nights(n integer, p_from date, p_to date) returns void language plpgsql as $$ declare d date; begin for d in select generate_series(p_from, p_to, interval '1 day')::date loop perform pg_temp.night(n, d); end loop; end $$;
-- "month 2031-01-20 464516" for each bill that counts, oldest first
create function pg_temp.bills(n integer) returns text language sql as $$ select coalesce(string_agg(b.kind || ' ' || b.covers_from || ' ' || b.total_minor, ', ' order by b.number), '') from fleet.bills b where b.organization_id = pg_temp.org(n) and b.cancelled_at is null $$;
create function pg_temp.bill(n integer, p_kind text, p_period date) returns fleet.bills language sql as $$ select b.* from fleet.bills b where b.organization_id = pg_temp.org(n) and b.kind = p_kind and b.period = p_period order by b.cancelled_at is null desc, b.number desc limit 1 $$;
create function pg_temp.need(n integer, p_kind text, p_period date) returns bigint language sql as $$ select fleet.plan_bill_need(pg_temp.bill(n, p_kind, p_period)) $$;
create function pg_temp.about(n integer, p_kind text, p_period date, p_more jsonb default '{}') returns jsonb language sql as $$ select jsonb_build_object('billId', (pg_temp.bill(n, p_kind, p_period)).id) || p_more $$;
create function pg_temp.pay(n integer, p_minor bigint, p_reference text, p_more jsonb default '{}') returns jsonb language sql as $$ select pg_temp.act('payment_add', jsonb_build_object('amountMinor', p_minor, 'receivedOn', fleet.plan_today(), 'reference', p_reference) || p_more, n) $$;
create function pg_temp.credit(n integer) returns bigint language sql as $$ select fleet.plan_credit(pg_temp.org(n)) $$;
-- A company paying for a level from a day, as if it had picked it after its free days.
create function pg_temp.starts(n integer, p_level text, p_day date, p_paid text default 'month') returns void language plpgsql as $$
begin
  perform pg_temp.on(p_day);
  update fleet.company_trials set started_on = p_day - 30, ends_on = p_day - 1, ended_on = null where organization_id = pg_temp.org(n);
  perform fleet.plan_stand(pg_temp.org(n));
  perform pg_temp.pick('choose', jsonb_build_object('level', p_level, 'paidBy', p_paid), n);
end $$;
create function pg_temp.switch(p_on boolean, p_start integer[] default '{}') returns jsonb language sql as $$
  select pg_temp.act('selling', jsonb_build_object('on', p_on, 'companies', (select jsonb_agg(jsonb_build_object('id', c ->> 'id', 'start', (c ->> 'id')::uuid = any (select pg_temp.org(x) from unnest(p_start) x))) from jsonb_array_elements(fleet.plan_sale_companies()) c))) $$;

-- ── Open for sale ───────────────────────────────────────────────────────────────────────────────
select pg_temp.on('2031-01-05');
select pg_temp.signup(1, '{rideshare}'), pg_temp.signup(2, '{rideshare}'), pg_temp.signup(3, '{rideshare,rush_delivery}'), pg_temp.signup(4, '{rideshare}');
select pg_temp.cars(1, 3, '{rideshare}');
update fleet.company_plans set keep_free = true where organization_id = pg_temp.org(2);
create temp table sale1 on commit drop as select public.svc_plan_read('sale', null, '{}') as r;
select pg_temp.ok('[46] what is missing: every package, the bank and the switch', (select not (r ->> 'selling')::boolean and (select string_agg(m ->> 'what', ',' order by n) from jsonb_array_elements(r -> 'missing') with ordinality q (m, n)) = 'package,package,package,package,package,package,bank,mode' from sale1));
select pg_temp.stopped('[46] it can''t be turned on like that', 'state', 'selling', '{"on": true, "companies": []}');
select pg_temp.act('package_live', jsonb_build_object('packageId', id)) from fleet.packages where service_line is not null and state = 'draft';
select pg_temp.stopped('[46] nor without the bank and the switch', 'state', 'selling', '{"on": true, "companies": []}');
select pg_temp.stopped('a bank without an account number', 'needed', 'sale_details', '{"bank": {"bank": "Test Bank", "branch": "Test", "name": "Test"}}');
select pg_temp.stopped('an account number with letters', 'wrong', 'sale_details', '{"bank": {"bank": "Test Bank", "branch": "Test", "name": "Test", "number": "12 AB"}}');
select pg_temp.stopped('91 free days', 'wrong', 'sale_details', '{"trialDays": 91}');
select pg_temp.act('sale_details', '{"bank": {"bank": "Test Bank", "branch": "Test", "name": "Test", "number": "000 111", "type": "Savings"}, "trialDays": 30}');
select pg_temp.ok('the log doesn''t keep the account number', not exists (select 1 from fleet.plan_commands where action = 'sale_details' and data::text like '%000 111%'));
select pg_temp.stopped('[46] nor with packages only being watched', 'state', 'selling', '{"on": true, "companies": []}');
select pg_temp.act('mode', '{"mode": "on"}');
select pg_temp.eq('now nothing is missing', fleet.plan_sale_missing(), '[]'::jsonb);
select pg_temp.stopped('the companies have to be looked at', 'needed', 'selling', '{"on": true}');
select pg_temp.stopped('all of them', 'changed', 'selling', '{"on": true, "companies": []}');
create temp table sale2 on commit drop as select public.svc_plan_read('sale', null, '{}') as r;
select pg_temp.ok('[47] it lists the companies on the staff package, the kept one marked', (select bool_and(case right(c ->> 'id', 1) when '1' then not (c ->> 'keepFree')::boolean and (c ->> 'canStart')::boolean when '2' then (c ->> 'keepFree')::boolean when '3' then not (c ->> 'canStart')::boolean else true end) from sale2, jsonb_array_elements(r -> 'companies') c where c ->> 'name' like 'Bill check%'));
select pg_temp.stopped('one with Delivery can''t be started', 'state', 'selling', (select jsonb_build_object('on', true, 'companies', jsonb_agg(jsonb_build_object('id', c ->> 'id', 'start', c ->> 'name' = 'Bill check 3'))) from sale2, jsonb_array_elements(r -> 'companies') c));
create temp table had on commit drop as select fleet.plan_have(pg_temp.org(1)) as h;
select pg_temp.ok('[47] on: the ticked one starts its 30 days', (select (r ->> 'started')::integer = 1 from (select pg_temp.switch(true, '{1}') as r) q));
select pg_temp.ok('on Standard, in its free days', (pg_temp.plan(1)).level = 'standard' and pg_temp.stand(1) = 'trial' and (select ends_on = '2031-02-03' and owner_login = pg_temp.login(1) from fleet.company_trials where organization_id = pg_temp.org(1)));
select pg_temp.ok('with all it had until a Monday', fleet.plan_same((select h from had), fleet.plan_have(pg_temp.org(1))) and (select count(*) > 0 and bool_and(due_on = '2031-01-06') from fleet.company_feature_changes where organization_id = pg_temp.org(1) and state = 'waiting' and kind = 'free_ends'));
select pg_temp.night(1, '2031-01-06');
select pg_temp.ok('then what is above Standard goes', not ('inventory' = any (fleet.plan_have(pg_temp.org(1)))) and 'fuel' = any (fleet.plan_have(pg_temp.org(1))) and not exists (select 1 from fleet.company_feature_changes where organization_id = pg_temp.org(1) and state = 'waiting'));
select pg_temp.ok('[1] the others stay as they were, and free', (pg_temp.plan(2)).level = 'staff' and (pg_temp.plan(2)).keep_free and (pg_temp.plan(4)).keep_free and pg_temp.stand(2) = 'staff');
select pg_temp.ok('a new company starts its free days', (select pg_temp.signup(5, '{rental}')) is not null);
select pg_temp.eq('on Standard', (pg_temp.plan(5)).level, 'standard');
select pg_temp.ok('[48] off again', pg_temp.switch(false) ->> 'selling' = 'false');
select pg_temp.signup(6, '{rideshare}');
select pg_temp.ok('[47] then a new one starts on the staff package', (pg_temp.plan(6)).level = 'staff');
select pg_temp.ok('[48] and one in its free days can still pick', pg_temp.pick('choose', '{"level": "starter"}', 1) ->> 'picked' = 'true');
select pg_temp.ok('on again: the kept ones are still marked, the new one isn''t', (select bool_and((c ->> 'keepFree')::boolean = (c ->> 'name' in ('Bill check 2', 'Bill check 3', 'Bill check 4'))) from jsonb_array_elements(fleet.plan_sale_companies()) c where c ->> 'name' like 'Bill check%'));
select pg_temp.switch(true, '{6}');
select pg_temp.ok('and starts when it is ticked', pg_temp.stand(6) = 'trial' and (select sold_on = '2031-01-05' from fleet.plan_settings));
select pg_temp.eq('nobody was billed', (select count(*)::integer from fleet.bills), 0);

-- ── A month, a part of one, twice ───────────────────────────────────────────────────────────────
select pg_temp.signup(n, '{rideshare}') from generate_series(10, 34) n;
select pg_temp.cars(10, 10, '{rideshare}');
select pg_temp.starts(10, 'standard', '2031-01-20');
select pg_temp.eq('[29] starting on the 20th: billed at once for the 12 days left', pg_temp.bills(10), 'month 2031-01-20 464516');
select pg_temp.act('bills_make');
select pg_temp.ok('[28] [29] making the bills now, and again, makes no second one', pg_temp.act('bills_make') ->> 'made' = '0' and pg_temp.bills(10) = 'month 2031-01-20 464516');
select pg_temp.ok('[30] it has the vehicles there that day, and its lines add up', (select (lines @> '[{"kind": "vehicles", "vehicles": 10, "eachMinor": 120000}, {"kind": "part", "days": 12, "of": 31}]') and fleet.plan_lines_sum(lines) = sum_minor and tax_minor = 0 and due_on = '2031-02-03' from pg_temp.bill(10, 'month', '2031-01-01')));
select pg_temp.ok('the owner is shown the same first', (select r -> 'bills' = '[{"kind": "part", "on": "2031-01-20", "to": "2031-01-31", "minor": 464516}]' from (select fleet.plan_first_bills('2031-01-20', 'month', 1200000, 1200000, 10) as b) q, lateral (select jsonb_build_object('bills', b) as r) z));
select pg_temp.cars(10, 2, '{rideshare}', 'late', '2031-01-25');
select pg_temp.nights(10, '2031-01-21', '2031-02-01');
select pg_temp.eq('[43] the next 1st counts again', pg_temp.bills(10), 'month 2031-01-20 464516, month 2031-02-01 1416000');
select pg_temp.ok('[28] the database refuses a second one for the month', pg_temp.says(format('insert into fleet.bills (number, organization_id, company_name, kind, period, covers_from, covers_to, package, terms, lines, sum_minor, total_minor, made_on, due_on, made_by) select 999999, organization_id, company_name, kind, period, covers_from, covers_to, package, terms, lines, sum_minor, total_minor, made_on, due_on, made_by from fleet.bills where organization_id = %L limit 1', pg_temp.org(10))) like '%bills_once_key%');
select pg_temp.ok('[40] a bill can''t be changed or deleted, even here', pg_temp.says(format('update fleet.bills set total_minor = 1, sum_minor = 1 where organization_id = %L', pg_temp.org(10))) = 'PLAN:locked' and pg_temp.says(format('delete from fleet.bills where organization_id = %L', pg_temp.org(10))) = 'PLAN:locked');

-- ── Late, part paid, paid ───────────────────────────────────────────────────────────────────────
select pg_temp.nights(10, '2031-02-02', '2031-02-17');
select pg_temp.ok('the last of the 14 days: nothing is locked', pg_temp.stand(10) = 'ok' and fleet.plan_bill_state(pg_temp.bill(10, 'month', '2031-01-01'), '2031-02-17') = 'late');
select pg_temp.eq('[43] reminders: 7 days after, on the day, 7 days late', (select string_agg(n.kind || ' ' || n.made_on, ', ' order by n.made_on) from fleet.bill_notices n where n.bill_id = (pg_temp.bill(10, 'month', '2031-01-01')).id), 'bill_week 2031-01-27, bill_due 2031-02-03, bill_late 2031-02-10');
select pg_temp.night(10, '2031-02-18');
select pg_temp.eq('after them: look only, for the late bill', pg_temp.stand(10), 'look_only late');
select pg_temp.ok('the stored copy says so too', (select standing ->> 'why' = 'late' from fleet.company_feature_copy where organization_id = pg_temp.org(10)));
select pg_temp.stopped('[22] a service can''t be added then', 'look_only', 'line_add', '{"line": "rental", "gctRegistered": false}', 10);
select pg_temp.pay(10, 100, 'one dollar');
select pg_temp.eq('[36] J$1 doesn''t open it', pg_temp.stand(10), 'look_only late');
select pg_temp.ok('[25] nor does picking a package', pg_temp.pick('choose', '{"level": "complete"}', 10) is not null and pg_temp.stand(10) = 'look_only late');
create temp table p10 on commit drop as select pg_temp.act('payment_add', '{"amountMinor": 464416, "receivedOn": "2031-02-18", "reference": "AB-12 3", "preview": true}', 10) as r;
select pg_temp.ok('before it is recorded it says which bill it pays', (select r -> 'uses' -> 0 ->> 'minor' = '464416' and r -> 'uses' -> 0 ->> 'needMinor' = '0' and r ->> 'creditMinor' = '0' from p10) and pg_temp.stand(10) = 'look_only late' and (select count(*) = 1 from fleet.payments where organization_id = pg_temp.org(10)));
select pg_temp.pay(10, 464416, 'AB-12 3');
select pg_temp.eq('[36] [27] the rest does, at once', pg_temp.stand(10), 'ok');
select pg_temp.ok('and the stored copy follows', (select standing ->> 'is' = 'ok' from fleet.company_feature_copy where organization_id = pg_temp.org(10)));
select pg_temp.stopped('[38] the same reference is refused', 'used', 'payment_add', '{"amountMinor": 5, "receivedOn": "2031-02-18", "reference": "ab123"}', 10);
select pg_temp.ok('[38] and the database refuses it', pg_temp.says(format('insert into fleet.payments (organization_id, company_name, amount_minor, received_on, how, reference, made_by) values (%L, %L, 5, %L, %L, %L, %L)', pg_temp.org(10), 'x', '2031-02-18', 'cash', 'AB 123', 'x')) like '%payments_reference_key%');
select pg_temp.stopped('no amount', 'needed', 'payment_add', '{"receivedOn": "2031-02-18", "reference": "x1"}', 10);
select pg_temp.stopped('a day to come', 'wrong', 'payment_add', '{"amountMinor": 5, "receivedOn": "2031-02-19", "reference": "x1"}', 10);
select pg_temp.stopped('no reference', 'needed', 'payment_add', '{"amountMinor": 5, "receivedOn": "2031-02-18"}', 10);
select pg_temp.stopped('a reference with nothing in it', 'wrong', 'payment_add', '{"amountMinor": 5, "receivedOn": "2031-02-18", "reference": "--"}', 10);

-- ── Credit ──────────────────────────────────────────────────────────────────────────────────────
-- One amount a month of J$10,000.
create function pg_temp.flat(n integer, p_minor bigint, p_day date) returns void language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.on(p_day);
  v := pg_temp.act('custom_save', jsonb_build_object('forOrg', pg_temp.org(n), 'name', 'Own ' || n, 'words', '', 'features', (select jsonb_agg(x.feature_key) from fleet.packages k join fleet.package_version_features x on x.version_id = k.current_version_id where k.level = 'standard' and k.service_line = 'rideshare'), 'charged', 'flat', 'priceMinor', p_minor));
  perform pg_temp.act('company_package', jsonb_build_object('packageId', v ->> 'packageId'), n);
end $$;
select pg_temp.flat(11, 1000000, '2031-02-01');
select pg_temp.eq('a custom package is billed from its day', pg_temp.bills(11), 'month 2031-02-01 1000000');
select pg_temp.on('2031-02-02');
select pg_temp.eq('[37] J$12,000 on a J$10,000 bill', (pg_temp.pay(11, 1200000, 'T1') ->> 'creditMinor')::bigint, 200000::bigint);
select pg_temp.night(11, '2031-03-01');
select pg_temp.ok('[37] the J$2,000 is used on the next bill', pg_temp.need(11, 'month', '2031-03-01') = 800000 and pg_temp.credit(11) = 0);
savepoint before_cancel;
create temp table c11 on commit drop as select pg_temp.act('bill_cancel', pg_temp.about(11, 'month', '2031-02-01', '{"why": "Wrong"}'), 11) as r;
select pg_temp.ok('[37] cancelling the first bill frees J$10,000, once', pg_temp.need(11, 'month', '2031-03-01') = 0 and pg_temp.credit(11) = 200000 and (select r ->> 'creditMinor' = '200000' from c11));
select pg_temp.night(11, '2031-03-02');
select pg_temp.eq('[40] the nightly run doesn''t make it again', pg_temp.bills(11), 'month 2031-03-01 1000000');
select pg_temp.stopped('it can''t be cancelled twice', 'state', 'bill_cancel', pg_temp.about(11, 'month', '2031-02-01', '{"why": "Wrong"}'), 11);
select pg_temp.stopped('one that counts can''t be made again', 'state', 'bill_again', pg_temp.about(11, 'month', '2031-03-01'), 11);
rollback to before_cancel;
select pg_temp.stopped('cancelling needs a reason', 'needed', 'payment_cancel', jsonb_build_object('paymentId', (select id from fleet.payments where organization_id = pg_temp.org(11))), 11);
select pg_temp.act('payment_cancel', jsonb_build_object('paymentId', (select id from fleet.payments where organization_id = pg_temp.org(11)), 'why', 'Bounced'), 11);
select pg_temp.ok('[37] cancelling the payment leaves both bills owed and no credit', pg_temp.need(11, 'month', '2031-02-01') = 1000000 and pg_temp.need(11, 'month', '2031-03-01') = 1000000 and pg_temp.credit(11) = 0);
select pg_temp.ok('[41] and its reference can be used again', pg_temp.pay(11, 100, 'T1') is not null);
select pg_temp.stopped('another company''s bill isn''t theirs', 'gone', 'bill_cancel', pg_temp.about(10, 'month', '2031-02-01', '{"why": "x"}'), 11);

-- ── More time, and a payment taken back ─────────────────────────────────────────────────────────
select pg_temp.flat(12, 1000000, '2031-02-01');
select pg_temp.night(12, '2031-03-01');
select pg_temp.stopped('more time to a day already given', 'wrong', 'company_more_time', pg_temp.about(12, 'month', '2031-02-01', '{"why": "x", "until": "2031-03-01"}'), 12);
select pg_temp.act('company_more_time', pg_temp.about(12, 'month', '2031-02-01', '{"why": "Asked", "until": "2031-03-20"}'), 12);
select pg_temp.on('2031-03-10');
select pg_temp.pay(12, 1000000, 'M1');
select pg_temp.on('2031-03-15');
create temp table m12 on commit drop as select pg_temp.act('payment_cancel', jsonb_build_object('paymentId', (select id from fleet.payments where organization_id = pg_temp.org(12)), 'why', 'Wrong company'), 12) as r;
select pg_temp.eq('[39] taken back on 15 March: 7 days', (select r -> 'owed' -> 0 ->> 'until' from m12), '2031-03-22');
select pg_temp.night(12, '2031-03-22');
select pg_temp.eq('[39] open on the 22nd', pg_temp.stand(12), 'ok');
select pg_temp.night(12, '2031-03-23');
select pg_temp.eq('[39] locked after it', pg_temp.stand(12), 'look_only late');
select pg_temp.act('company_more_time', pg_temp.about(12, 'month', '2031-02-01', '{"why": "Asked", "until": "2031-04-20"}'), 12);
select pg_temp.eq('more time opens it', pg_temp.stand(12), 'ok');
select pg_temp.night(12, '2031-03-30');
select pg_temp.eq('[39] but it doesn''t help another late bill', pg_temp.stand(12), 'look_only late');

-- ── Look only: no bills, then from the day it opens ─────────────────────────────────────────────
select pg_temp.nights(12, '2031-03-31', '2031-05-12');
select pg_temp.ok('[42] no bill for the months it was look only', pg_temp.bill(12, 'month', '2031-04-01') is null and pg_temp.bill(12, 'month', '2031-05-01') is null);
select pg_temp.pay(12, 2000000, 'M2');
select pg_temp.eq('[42] billed from the day it opens: 20 of 31 days', pg_temp.bills(12), 'month 2031-02-01 1000000, month 2031-03-01 1000000, month 2031-05-12 645161');

-- ── Moving up, stopping ─────────────────────────────────────────────────────────────────────────
select pg_temp.cars(13, 5, '{rideshare}');
select pg_temp.starts(13, 'starter', '2031-01-06');
select pg_temp.pay(13, 251612, 'N13');
select pg_temp.on('2031-01-12');
create temp table up13 on commit drop as select pg_temp.act('choose', '{"level": "standard", "preview": true}', 13) as r;
select pg_temp.ok('[31] the addition is shown', (select r -> 'bills' -> 0 ->> 'minor' = '193548' from up13) and not exists (select 1 from fleet.bill_additions where organization_id = pg_temp.org(13)));
select pg_temp.pick('choose', '{"level": "standard"}', 13);
select pg_temp.ok('[31] and written down as shown: (6,000 - 3,000) x 20 / 31', (select amount_minor = 193548 and fleet.plan_part(new_minor - old_minor, from_on) = 193548 and what = 'Starter to Standard' and bill_id is null from fleet.bill_additions where organization_id = pg_temp.org(13)));
savepoint before_stop;
select pg_temp.on('2031-01-20');
select pg_temp.act('stop', '{}', 13);
select pg_temp.nights(13, '2031-01-21', '2031-01-30');
select pg_temp.eq('nothing more before the last day', pg_temp.bills(13), 'month 2031-01-06 251612');
select pg_temp.nights(13, '2031-01-31', '2031-02-02');
select pg_temp.eq('[31] [35] one last bill on 31 January, and none for February', pg_temp.bills(13), 'month 2031-01-06 251612, last 2031-01-01 193548');
select pg_temp.ok('[35] then look only', pg_temp.stand(13) = 'look_only stopped' and (select made_on = '2031-01-31' from pg_temp.bill(13, 'last', '2031-01-01')));
select pg_temp.on('2031-02-05');
select pg_temp.pick('choose', '{"level": "starter"}', 13);
select pg_temp.eq('starting again is billed from that day, and the addition only once', pg_temp.bills(13), 'month 2031-01-06 251612, last 2031-01-01 193548, month 2031-02-05 257142');
rollback to before_stop;
-- [40] the addition on a bill that is cancelled and made again
select pg_temp.nights(13, '2031-01-13', '2031-02-01');
select pg_temp.eq('[40] on the next bill', (pg_temp.bill(13, 'month', '2031-02-01')).total_minor, 793548::bigint);
select pg_temp.on('2031-02-05');
select pg_temp.act('bill_cancel', pg_temp.about(13, 'month', '2031-02-01', '{"why": "Wrong name"}'), 13);
select pg_temp.ok('the addition waits again', (select bill_id is null from fleet.bill_additions where organization_id = pg_temp.org(13)));
select pg_temp.nights(13, '2031-02-06', '2031-02-10');
select pg_temp.ok('[40] not made again by itself', (pg_temp.bill(13, 'month', '2031-02-01')).cancelled_at is not null);
create temp table again13 on commit drop as select pg_temp.act('bill_again', pg_temp.about(13, 'month', '2031-02-01'), 13) as r;
select pg_temp.ok('[40] made again: once, a new number, due on the 24th', (select (r ->> 'totalMinor')::bigint = 793548 and r ->> 'dueOn' = '2031-02-24' from again13) and (select count(*) = 2 and count(distinct number) = 2 from fleet.bills where organization_id = pg_temp.org(13) and period = '2031-02-01'));
select pg_temp.stopped('not twice', 'has', 'bill_again', jsonb_build_object('billId', (select id from fleet.bills where organization_id = pg_temp.org(13) and period = '2031-02-01' and cancelled_at is not null)), 13);
select pg_temp.night(13, '2031-03-01');
select pg_temp.eq('the next month has it no more', (pg_temp.bill(13, 'month', '2031-03-01')).total_minor, 600000::bigint);

-- Keep my plan
select pg_temp.cars(14, 5, '{rideshare}');
select pg_temp.starts(14, 'standard', '2031-01-06');
select pg_temp.on('2031-01-12'), pg_temp.act('stop', '{}', 14);
select pg_temp.on('2031-01-31'), pg_temp.act('keep', '{}', 14);
select pg_temp.nights(14, '2031-01-31', '2031-02-01');
select pg_temp.ok('[35] kept before the last day: February is billed', pg_temp.stand(14) = 'ok' and (pg_temp.bill(14, 'month', '2031-02-01')).total_minor = 600000);

-- [54] Rental added on 20 January with 2 cars on Starter
select pg_temp.cars(15, 2, '{rideshare}');
select pg_temp.starts(15, 'starter', '2031-01-06');
select pg_temp.pay(15, 100000000, 'N15');
select pg_temp.nights(15, '2031-01-07', '2031-01-19');
select pg_temp.on('2031-01-20');
select pg_temp.pick('line_add', '{"line": "rental", "gctRegistered": false}', 15);
select pg_temp.ok('[54] the rise in the smallest bill: 300 x 12 / 31', (select array_agg(amount_minor) = '{11612}' and max(what) = 'Rental added' from fleet.bill_additions where organization_id = pg_temp.org(15)));
select pg_temp.night(15, '2031-02-01');
select pg_temp.eq('[54] once', (pg_temp.bill(15, 'month', '2031-02-01')).total_minor, 161612::bigint);
select pg_temp.night(15, '2031-03-01');
select pg_temp.eq('and not again', (pg_temp.bill(15, 'month', '2031-03-01')).total_minor, 150000::bigint);
-- Roam moves them up: the same rise
select pg_temp.on('2031-03-12');
select pg_temp.act('company_package', '{"level": "standard"}', 15);
select pg_temp.ok('Roam moving them up is added too', (select old_minor = 150000 and new_minor = 360000 and amount_minor = 135483 from fleet.bill_additions where organization_id = pg_temp.org(15) and from_on = '2031-03-12'));

-- ── [19] A lower price while a week stays open ──────────────────────────────────────────────────
select pg_temp.cars(16, 10, '{rideshare}');
select pg_temp.starts(16, 'standard', '2031-01-20');
select pg_temp.pay(16, 100000000, 'N16');
insert into ledger.driver_financial_periods (organization_id, driver_id, period_anchor, period_end, fuel_status, toll_status, status, settlement_status, settlement_amount) values (pg_temp.org(16), 'drvb16', '2031-01-13', '2031-01-19', 'pending', 'unmatched', 'open', 'pending', 0);
select pg_temp.on('2031-01-22');
select pg_temp.pick('choose', '{"level": "starter"}', 16);
select pg_temp.nights(16, '2031-01-23', '2031-02-14');
select pg_temp.eq('the lower price from the 1st, and nothing added for 14 days', pg_temp.bills(16) || ' / ' || (select count(*) from fleet.bill_additions where organization_id = pg_temp.org(16)), 'month 2031-01-20 464516, month 2031-02-01 600000 / 0');
select pg_temp.nights(16, '2031-02-15', '2031-03-16');
select pg_temp.eq('[19] still there: the difference for each month, once each', (select string_agg(a.month || ' ' || a.amount_minor || case when a.bill_id is null then ' waits' else ' billed' end, ', ' order by a.month) from fleet.bill_additions a where a.organization_id = pg_temp.org(16)), '2031-02-01 600000 billed, 2031-03-01 600000 waits');
select pg_temp.eq('on the next bill', (pg_temp.bill(16, 'month', '2031-03-01')).total_minor, 1200000::bigint);
delete from ledger.driver_financial_periods where driver_id = 'drvb16';
select pg_temp.nights(16, '2031-03-17', '2031-04-16');
select pg_temp.ok('gone with the week: nothing more', (pg_temp.plan(16)).level = 'starter' and (select count(*) = 2 from fleet.bill_additions where organization_id = pg_temp.org(16)) and (pg_temp.bill(16, 'month', '2031-04-01')).total_minor = 1200000);

-- ── Years ───────────────────────────────────────────────────────────────────────────────────────
select pg_temp.cars(17, 10, '{rideshare}');
select pg_temp.starts(17, 'standard', '2031-01-20', 'year');
select pg_temp.eq('[33] yearly from the 20th: the part month now', pg_temp.bills(17), 'month 2031-01-20 464516');
select pg_temp.nights(17, '2031-01-21', '2031-02-01');
select pg_temp.eq('[32] [33] and the year on the 1st', pg_temp.bills(17), 'month 2031-01-20 464516, year 2031-02-01 12000000');
select pg_temp.ok('10 months for 12', (select covers_to = '2032-01-31' and lines @> '[{"kind": "year", "months": 10, "monthMinor": 1200000}]' from pg_temp.bill(17, 'year', '2031-02-01')) and (pg_temp.plan(17)).year_paid_minor = 1200000);
select pg_temp.pay(17, 12464516, 'Y1');
select pg_temp.night(17, '2031-03-01');
select pg_temp.ok('nothing more in the year', pg_temp.bill(17, 'month', '2031-03-01') is null);
select pg_temp.eq('the next bill is when it ends', fleet.plan_next_bill(pg_temp.org(17)), '{"on": "2032-02-01", "kind": "month", "minor": 1200000}'::jsonb);
select pg_temp.on('2031-03-10'), pg_temp.cars(17, 2, '{rideshare}', 'b', '2031-03-10');
select pg_temp.night(17, '2031-04-01');
select pg_temp.eq('[32] two cars later: 1,800 a month', (pg_temp.bill(17, 'month', '2031-04-01')).total_minor, 180000::bigint);
select pg_temp.stopped('a paid year has to be undone before a package of their own', 'state', 'company_package', jsonb_build_object('packageId', (select id from fleet.packages where level = 'staff' and state = 'live')), 17);
select pg_temp.pay(17, 100000000, 'Y1b');
savepoint in_year;
select pg_temp.night(17, '2032-01-02');
select pg_temp.ok('[34] told one month before', fleet.plan_year_ends(pg_temp.org(17)) = '2032-01-31' and (select (standing ->> 'tells') is not null from fleet.company_feature_copy where organization_id = pg_temp.org(17)));
select pg_temp.pick('choose', '{"level": "starter"}', 17);
select pg_temp.night(17, '2032-02-01');
select pg_temp.eq('[34] the year is over: one month, at the lower price asked for', (select kind || ' ' || total_minor from pg_temp.bill(17, 'month', '2032-02-01')), 'month 708000');
select pg_temp.nights(17, '2032-02-02', '2032-02-03');
select pg_temp.eq('[34] and its features go the next Monday', (pg_temp.plan(17)).level, 'starter');
rollback to in_year;
select pg_temp.on('2031-06-01'), pg_temp.pick('choose', '{"level": "standard", "paidBy": "year"}', 17);
select pg_temp.night(17, '2032-02-01');
select pg_temp.eq('another year, only when they asked', (select kind || ' ' || total_minor from pg_temp.bill(17, 'year', '2032-02-01')), 'year 14160000');
rollback to in_year;
-- Moving up in the year
select pg_temp.on('2031-04-16'), pg_temp.pick('choose', '{"level": "complete"}', 17);
select pg_temp.ok('a rise in a paid year is for 10 of 12', (select old_minor = 1416000 and new_minor = 2242000 and months = 10 and amount_minor = 344166 from fleet.bill_additions where organization_id = pg_temp.org(17)));

savepoint up_in_year;
select pg_temp.act('back_to_monthly', pg_temp.about(17, 'year', '2031-02-01', '{"why": "x"}'), 17);
select pg_temp.ok('back to monthly: that rise is billed whole, once', (select count(*) = 1 and sum(a.amount_minor) = 413000 and bool_and(a.months = 12 and a.bill_id is not null) from fleet.bill_additions a where a.organization_id = pg_temp.org(17) and a.dropped_on is null)
  and (select count(*) = 1 from fleet.bills b, jsonb_array_elements(b.lines) l where b.organization_id = pg_temp.org(17) and b.cancelled_at is null and l ->> 'kind' = 'add' and (l ->> 'minor')::bigint = 413000));
rollback to up_in_year;

-- [53] Back to monthly
select pg_temp.cars(18, 10, '{rideshare}');
select pg_temp.starts(18, 'standard', '2031-02-01', 'year');
select pg_temp.eq('a year from a 1st', pg_temp.bills(18), 'year 2031-02-01 12000000');
select pg_temp.pay(18, 12000000, 'Y2');
select pg_temp.nights(18, '2031-02-02', '2031-06-01');
create temp table back18 on commit drop as select pg_temp.act('back_to_monthly', pg_temp.about(18, 'year', '2031-02-01', '{"why": "Changed their mind"}'), 18) as r;
select pg_temp.eq('[53] February to June at J$12,000', pg_temp.bills(18), 'month 2031-02-01 1200000, month 2031-03-01 1200000, month 2031-04-01 1200000, month 2031-05-01 1200000, month 2031-06-01 1200000');
select pg_temp.ok('[53] paid, with J$60,000 left', pg_temp.credit(18) = 6000000 and pg_temp.need(18, 'month', '2031-06-01') = 0 and (pg_temp.plan(18)).paid_by = 'month');
select pg_temp.stopped('only once', 'state', 'back_to_monthly', pg_temp.about(18, 'year', '2031-02-01', '{"why": "x"}'), 18);
select pg_temp.stopped('and that year can''t be made again', 'state', 'bill_again', pg_temp.about(18, 'year', '2031-02-01'), 18);
select pg_temp.night(18, '2031-07-01');
select pg_temp.eq('July carries on monthly, from the credit', pg_temp.credit(18), 4800000::bigint);

-- A year's bill cancelled and made again
select pg_temp.cars(19, 10, '{rideshare}');
select pg_temp.starts(19, 'standard', '2031-02-01', 'year');
select pg_temp.on('2031-02-03'), pg_temp.act('bill_cancel', pg_temp.about(19, 'year', '2031-02-01', '{"why": "x"}'), 19);
select pg_temp.night(19, '2031-02-04');
select pg_temp.eq('a cancelled year doesn''t come back by itself', pg_temp.bills(19), '');
select pg_temp.act('bill_again', pg_temp.about(19, 'year', '2031-02-01'), 19);
select pg_temp.eq('made again by Roam', pg_temp.bills(19), 'year 2031-02-01 12000000');

-- A stopped plan is never billed a year it won't see
select pg_temp.cars(20, 10, '{rideshare}');
select pg_temp.starts(20, 'standard', '2031-01-20', 'year');
select pg_temp.on('2031-01-22'), pg_temp.act('stop', '{}', 20);
select pg_temp.nights(20, '2031-01-23', '2031-02-02');
select pg_temp.eq('stopped before the year began: no year', pg_temp.bills(20), 'month 2031-01-20 464516');

-- ── Missed runs ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.cars(21, 10, '{rideshare}');
select pg_temp.starts(21, 'standard', '2031-01-20');
select pg_temp.cars(21, 1, '{rideshare}', 'new', '2031-02-03');
select pg_temp.night(21, '2031-02-03');
select pg_temp.ok('[43] down on the 1st: who was there then, due 14 days from the 3rd', (select total_minor = 1200000 and due_on = '2031-02-17' and covers_from = '2031-02-01' from pg_temp.bill(21, 'month', '2031-02-01')));
select pg_temp.night(21, '2031-02-10');
select pg_temp.eq('[43] of the missed reminders only the newest', (select string_agg(kind, ',' order by made_on) from fleet.bill_notices where bill_id = (pg_temp.bill(21, 'month', '2031-01-01')).id), 'bill_due,bill_late');
select pg_temp.night(21, '2031-02-10'), pg_temp.night(21, '2031-02-11');
select pg_temp.eq('[43] once', (select count(*)::integer from fleet.bill_notices where bill_id = (pg_temp.bill(21, 'month', '2031-01-01')).id), 2);

select pg_temp.act('company_more_time', pg_temp.about(21, 'month', '2031-01-01', '{"until": "2031-03-20", "why": "x"}'), 21), pg_temp.night(21, '2031-02-18');
select pg_temp.ok('more time on the older of two late bills: the day shown is the other one''s', (select (r ->> 'late')::integer = 2 and r ->> 'lateUntil' = '2031-03-03' and r -> 'oldest' ->> 'until' = '2031-03-20' from (select fleet.plan_bills_of(pg_temp.org(21)) as r) q));

-- A late bill and a stopped plan: both, the bill first
select pg_temp.cars(22, 10, '{rideshare}');
select pg_temp.starts(22, 'standard', '2031-01-06');
select pg_temp.act('stop', '{}', 22);
select pg_temp.nights(22, '2031-01-07', '2031-02-04');
select pg_temp.eq('stopped, and late', pg_temp.stand(22), 'look_only late stopped');
select pg_temp.pay(22, 1006451, 'L1');
select pg_temp.eq('[25] paid: still to choose', pg_temp.stand(22), 'look_only stopped');
select pg_temp.pick('choose', '{"level": "starter"}', 22);
select pg_temp.ok('[25] then open, and billed from that day', pg_temp.stand(22) = 'ok' and (pg_temp.bill(22, 'month', '2031-02-01')).covers_from = '2031-02-04');
-- Late while picking: billed only once it is paid
select pg_temp.act('mode', '{"mode": "watch"}');
select pg_temp.ok('[25] watching again: nobody is look only', not exists (select 1 from fleet.company_standings where to_on is null and standing = 'look_only'));
select pg_temp.act('mode', '{"mode": "on"}');

-- ── Others ──────────────────────────────────────────────────────────────────────────────────────
select pg_temp.flat(23, 0, '2031-02-01');
select pg_temp.ok('[43 rule] J$0 makes no bill', pg_temp.bills(23) = '' and (pg_temp.plan(23)).bills_done = '2031-02-01');
select pg_temp.flat(24, 1000000, '2031-02-01');
update public.organizations set status = 'suspended' where id = pg_temp.org(24);
select pg_temp.nights(24, '2031-02-28', '2031-04-10');
select pg_temp.eq('a suspended company gets no bills', pg_temp.bills(24), 'month 2031-02-01 1000000');
update public.organizations set status = 'active' where id = pg_temp.org(24);
select pg_temp.act('payment_add', '{"amountMinor": 1000000, "receivedOn": "2031-04-10", "reference": "S1"}', 24);
select pg_temp.night(24, '2031-04-11');
select pg_temp.eq('and is billed from the day it is back', pg_temp.bills(24), 'month 2031-02-01 1000000, month 2031-04-10 700000');
-- To the staff package: what waited is dropped, what was billed is owed
select pg_temp.cars(25, 5, '{rideshare}');
select pg_temp.starts(25, 'starter', '2031-01-06');
select pg_temp.on('2031-01-12'), pg_temp.pick('choose', '{"level": "standard"}', 25);
select pg_temp.act('company_package', jsonb_build_object('packageId', (select id from fleet.packages where level = 'staff' and state = 'live')), 25);
select pg_temp.nights(25, '2031-01-13', '2031-03-05');
select pg_temp.ok('on the staff package: no more bills, and never look only', pg_temp.bills(25) = 'month 2031-01-06 251612' and pg_temp.stand(25) = 'staff' and (select dropped_on is not null from fleet.bill_additions where organization_id = pg_temp.org(25)));
-- Extras, more photo reads
select pg_temp.cars(26, 10, '{rideshare}');
select pg_temp.starts(26, 'standard', '2031-02-01');
select pg_temp.act('company_add', '{"feature": "inventory", "priceMinor": 35000}', 26), pg_temp.act('company_reads', '{"reads": 100, "priceMinor": 40000}', 26);
select pg_temp.eq('added in the month: nothing now', pg_temp.bills(26), 'month 2031-02-01 1200000');
select pg_temp.night(26, '2031-03-01');
select pg_temp.ok('on the next 1st with its own line', (select total_minor = 1590000 and lines @> '[{"kind": "extra", "name": "Inventory", "count": 10, "minor": 350000}, {"kind": "reads", "count": 100, "minor": 40000}]' from pg_temp.bill(26, 'month', '2031-03-01')));
select pg_temp.eq('the same as the page says', (fleet.plan_total(pg_temp.org(26)) ->> 'totalMinor')::bigint, 1590000::bigint);

-- [41] numbers without gaps
select pg_temp.ok('[41] no number is skipped', (select count(*) = max(number) and min(number) = 1 and max(number) = (select bill_number from fleet.plan_settings) from fleet.bills));
select pg_temp.ok('every bill''s lines add up to it, and no payment is used twice', not exists (select 1 from fleet.bills b where fleet.plan_lines_sum(b.lines) <> b.sum_minor) and not exists (select 1 from fleet.payments p where (select coalesce(sum(u.amount_minor), 0) from fleet.payment_uses u where u.payment_id = p.id and u.undone_on is null) > case when p.cancelled_at is null then p.amount_minor else 0 end));

-- ── What the screens read ───────────────────────────────────────────────────────────────────────
select pg_temp.on('2031-03-02');
create temp table mine on commit drop as select public.svc_plan_read('my_bills', pg_temp.org(11), '{}') as r;
select pg_temp.ok('the owner gets their own bills, newest first, with the bank', (select (r ->> 'count')::integer = 2 and r -> 'bills' -> 0 ->> 'period' = '2031-03-01' and r -> 'bank' ->> 'bank' = 'Test Bank' from mine));
select pg_temp.ok('one of them with its lines and nothing about staff', (select r -> 'bill' -> 'lines' <> '[]' and r::text not like '%Checker%' from (select public.svc_plan_read('my_bills', pg_temp.org(11), pg_temp.about(11, 'month', '2031-02-01')) as r) q));
select pg_temp.eq('never another company''s', pg_temp.says(format('select public.svc_plan_read(%L, %L, %L)', 'my_bills', pg_temp.org(11), pg_temp.about(10, 'month', '2031-02-01'))), 'PLAN:gone');
create temp table all_bills on commit drop as select public.svc_plan_read('bills', null, '{"state": "paid"}') as r;
select pg_temp.ok('Roam gets everybody''s, by state', (select (r ->> 'count')::integer = jsonb_array_length(r -> 'bills') and (r -> 'counts' ->> 'paid')::integer = (r ->> 'count')::integer and (select bool_and(b ->> 'state' = 'paid') from jsonb_array_elements(r -> 'bills') b) from all_bills));
select pg_temp.ok('found by its number', (select (r ->> 'count')::integer = 1 from (select public.svc_plan_read('bills', null, '{"q": "RF-000001"}') as r) q));
select pg_temp.ok('one with who did what', (select (r -> 'bill' ->> 'canAgain')::boolean is false and jsonb_array_length(r -> 'bill' -> 'history') >= 4 and r -> 'money' ->> 'company' = 'Bill check 11' from (select public.svc_plan_read('bills', null, pg_temp.about(11, 'month', '2031-02-01')) as r) q));
select pg_temp.ok('the plan says what is owed and what comes next', (select (r -> 'bills' ->> 'count')::integer = 2 and r -> 'bills' -> 'oldest' ->> 'number' is not null and r -> 'bills' -> 'next' ->> 'on' = '2031-04-01' from (select public.svc_plan_read('company', pg_temp.org(11), '{}') as r) q));
select pg_temp.ok('[49] the address the installed app uses says nothing about bills', (select r::text !~* '"bills"|"bank"|needMinor|RF-' from (select public.svc_plan_read('mine', pg_temp.org(11), '{}') as r) q));
-- A company that is deleted: its bills and payments stay
delete from public.organizations where id = pg_temp.org(11);
select pg_temp.ok('a deleted company''s bills and payments stay', (select count(*) = 2 and bool_and(organization_id is null) from fleet.bills where company_name = 'Bill check 11') and exists (select 1 from fleet.payments where company_name = 'Bill check 11' and organization_id is null));
select pg_temp.ok('what it never paid isn''t late for ever', exists (select 1 from fleet.bills b where b.organization_id is null and fleet.plan_bill_need(b) > 0) and not exists (select 1 from fleet.bills b where b.organization_id is null and fleet.plan_bill_need(b) > 0 and fleet.plan_bill_state(b, '2031-12-01') <> 'gone'));

select pg_temp.ok('the browser can''t read or change any of it', not exists (select 1 from unnest(array['bills', 'bill_additions', 'payments', 'payment_uses']) t, unnest(array['anon', 'authenticated']) r where has_table_privilege(r, 'fleet.' || t, 'select, insert, update, delete')) and not has_table_privilege('service_role', 'fleet.bills', 'delete'));
select pg_temp.ok('[7] nor call any of its functions', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where ((n.nspname = 'fleet' and p.proname like 'plan\_%' and p.proname <> 'plan_door') or p.proname like 'svc\_plan\_%') and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))));
rollback;

-- Business money safety (migrations business_totals_voided_and_part_paid, ledger_replace_source_entries).
-- Rolls back. Run after migrations:
-- docker exec -i <database container> psql -U postgres -v ON_ERROR_STOP=1 -q < this file
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;

do $$
declare r record;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname in ('ledger_replace_source_entries', 'svc_fs_balance_extras'))
      or (n.nspname = 'ledger' and p.proname = 'business_finance_totals')
  loop
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then
      raise exception 'an app can run %', r.proname;
    end if;
    if not has_function_privilege('service_role', r.oid, 'execute') then
      raise exception 'the server cannot run %', r.proname;
    end if;
  end loop;
end $$;

insert into auth.users (id, email) values ('00000000-0000-4000-9000-00000000b0a1', 'money-checks@local.test');
insert into public.organizations (id, name, owner_id) values ('00000000-0000-4000-9000-00000000b001', 'Money checks', '00000000-0000-4000-9000-00000000b0a1');

create function pg_temp.entry(p_key text, p_type text, p_ref_type text, p_ref text, p_minor bigint, p_dir text, p_meta jsonb default '{}')
returns jsonb language sql as $$
  select jsonb_build_object(
    'p_idempotency_key', 'kv_ledger_event:' || p_key, 'p_entry_type', p_type,
    'p_debit_account_key', case when p_dir = 'inflow' then 'platform:clearing' else 'org:00000000-0000-4000-9000-00000000b001:fleet' end,
    'p_credit_account_key', case when p_dir = 'inflow' then 'org:00000000-0000-4000-9000-00000000b001:fleet' else 'platform:clearing' end,
    'p_amount_minor', p_minor, 'p_currency', 'JMD', 'p_product', 'roam_fleet',
    'p_organization_id', '00000000-0000-4000-9000-00000000b001', 'p_effective_at', '2026-12-08T12:00:00Z',
    'p_reference_type', p_ref_type, 'p_reference_id', p_ref,
    'p_metadata', p_meta || jsonb_build_object('direction', p_dir),
    'p_source_system', 'kv_ledger_event', 'p_source_id', 'src-' || p_key, 'p_source_idempotency_key', p_key)
$$;
create function pg_temp.trip_rows(p_ref text) returns text language sql as $$
  select coalesce(string_agg(entry_type || '=' || amount_minor, ',' order by entry_type), 'none')
  from ledger.entries where reference_type = 'trip' and reference_id = p_ref
$$;

-- 1. A cancelled bill costs nothing, in the total and in its category.
select public.ledger_replace_source_entries('financial_event', array['mc-m', 'mc-o', 'mc-keep'], jsonb_build_array(
  pg_temp.entry('mc-m', 'maintenance', 'financial_event', 'mc-m', 500000, 'outflow'),
  pg_temp.entry('mc-m-back', 'maintenance', 'financial_event', 'mc-m', 500000, 'inflow', '{"reversal": true}'),
  pg_temp.entry('mc-o', 'operating_expense', 'financial_event', 'mc-o', 300000, 'outflow', '{"category": "Office"}'),
  pg_temp.entry('mc-o-back', 'operating_expense', 'financial_event', 'mc-o', 300000, 'inflow', '{"category": "Office", "reversal": true}'),
  pg_temp.entry('mc-keep', 'operating_expense', 'financial_event', 'mc-keep', 12345, 'outflow', '{"category": "Office"}')));
create temp table totals as
  select ledger.business_finance_totals('00000000-0000-4000-9000-00000000b001', '2026-12-01', '2026-12-31') as j;
select pg_temp.is((select (j #>> '{money,maintenance}')::numeric from totals), 0.00, 'a cancelled maintenance bill');
select pg_temp.is((select (j #>> '{money,operating}')::numeric from totals), 123.45, 'a cancelled running-cost bill next to a real one');
select pg_temp.is((select (c ->> 'amount')::numeric from totals, jsonb_array_elements(j -> 'categories') c where c ->> 'kind' = 'operating' and c ->> 'category' = 'Office'), 123.45, 'the category line');

-- 2. Bills still to pay: a part-paid bill counts for what is left on that day.
insert into fleet.expense_documents (id, organization_id, status, incurred_date, gross_amount, legacy_kv_id) values
  ('mc-b1', '00000000-0000-4000-9000-00000000b001', 'posted', '2026-12-02', 1000, 'expense_document:mc-b1'),
  ('mc-b2', '00000000-0000-4000-9000-00000000b001', 'partially_paid', '2026-12-02', 1000, 'expense_document:mc-b2'),
  ('mc-b3', '00000000-0000-4000-9000-00000000b001', 'paid', '2026-12-02', 1000, 'expense_document:mc-b3'),
  ('mc-b4', '00000000-0000-4000-9000-00000000b001', 'voided', '2026-12-02', 1000, 'expense_document:mc-b4');
insert into fleet.expense_payments (id, organization_id, document_id, amount, payment_date, legacy_kv_id) values
  ('mc-p1', '00000000-0000-4000-9000-00000000b001', 'mc-b2', 400, '2026-12-05', 'expense_payment:mc-p1'),
  ('mc-p2', '00000000-0000-4000-9000-00000000b001', 'mc-b2', 100, '2026-12-20', 'expense_payment:mc-p2');
select pg_temp.is((public.svc_fs_balance_extras('00000000-0000-4000-9000-00000000b001', '2026-12-10') ->> 'unpaidBills')::numeric, 1600.00, 'bills to pay on 10 December');
select pg_temp.is((public.svc_fs_balance_extras('00000000-0000-4000-9000-00000000b001', '2026-12-31') ->> 'unpaidBills')::numeric, 1500.00, 'bills to pay on 31 December');

-- 3. A trip's money is swapped in one step, and saving again gives the same rows.
select public.ledger_replace_source_entries('trip', array['mc-t1'], jsonb_build_array(
  pg_temp.entry('trip:mc-t1|fare_earning', 'fare_earning', 'trip', 'mc-t1', 1000, 'inflow'),
  pg_temp.entry('trip:mc-t1|tip', 'tip', 'trip', 'mc-t1', 200, 'inflow')));
select pg_temp.is(pg_temp.trip_rows('mc-t1'), 'fare_earning=1000,tip=200', 'first save');
select pg_temp.is(public.ledger_replace_source_entries('trip', array['mc-t1'], jsonb_build_array(
  pg_temp.entry('trip:mc-t1|fare_earning', 'fare_earning', 'trip', 'mc-t1', 1500, 'inflow'))),
  '{"deleted": 2, "inserted": 1, "skipped": 0}'::jsonb, 'an edited trip');
select pg_temp.is(pg_temp.trip_rows('mc-t1'), 'fare_earning=1500', 'the edited trip, no old tip');

-- A row that cannot be booked leaves the old money where it was.
do $$
declare v_failed boolean := false;
begin
  begin
    perform public.ledger_replace_source_entries('trip', array['mc-t1'], jsonb_build_array(
      pg_temp.entry('trip:mc-t1|fare_earning', 'fare_earning', 'trip', 'mc-t1', 1700, 'inflow'),
      pg_temp.entry('trip:mc-t1|tip', 'tip', 'trip', 'mc-t1', 0, 'inflow')));
  exception when others then v_failed := true;
  end;
  perform pg_temp.is(v_failed, true, 'a zero row is refused');
  perform pg_temp.is(pg_temp.trip_rows('mc-t1'), 'fare_earning=1500', 'nothing changed after the failure');
  v_failed := false;
  begin
    perform public.ledger_replace_source_entries('trip', array['mc-t1'], jsonb_build_array(
      pg_temp.entry('trip:mc-t2|fare_earning', 'fare_earning', 'trip', 'mc-t2', 1700, 'inflow')));
  exception when others then v_failed := true;
  end;
  perform pg_temp.is(v_failed, true, 'a row of another trip is refused');
end $$;

select 'business money safety checks passed' as result;
rollback;

-- Financial statements FS-06 and FS-07 (docs/financial-statements-plan.md §2, §9).
--
-- FS-06: fleet.insurance_shares holds what drivers pay toward insurance (Set up). The P&L shows it
-- as its own line next to the full insurance cost.
--
-- FS-07: every bill paid ahead for a stretch of time (yearly, quarterly, or one-off with an end
-- date) gets a cover period, so its cost is spread over the days it covers, the same way the
-- insurance policy already was. fleet.sync_bill_coverage builds them from the bills (fixed
-- expenses) and the amounts the ledger actually posted; the nightly coverage job runs it first.
-- The part not used yet shows on the Balance Sheet as "Bills paid ahead".
--
-- ledger.business_finance_totals: fixedCoveredLump now counts a reversed bill as minus, the same
-- way "fixed" does, so a bill posted and taken back is not taken off twice. Otherwise the same
-- function as 20261211023456_business_finance_driver_tips.sql.

create table if not exists fleet.insurance_shares (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  vehicle_id text,
  amount numeric(14, 2) not null check (amount > 0),
  per text not null default 'week' check (per in ('week', 'month')),
  from_on date not null,
  to_on date check (to_on is null or to_on >= from_on),
  note text check (note is null or char_length(note) <= 500),
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists insurance_shares_org_idx on fleet.insurance_shares (organization_id, from_on);
alter table fleet.insurance_shares enable row level security;
revoke all on fleet.insurance_shares from public, anon, authenticated;
grant select, insert, update, delete on fleet.insurance_shares to service_role;

create or replace function public.svc_fs_setup_get(p_org uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'fleet', 'public'
as $$
  select jsonb_build_object(
    'books', (
      select jsonb_build_object(
        'booksStart', b.books_start, 'cashAtBank', b.cash_at_bank, 'cashWithDrivers', b.cash_with_drivers,
        'gasCard', b.gas_card, 'tollTags', b.toll_tags, 'billsOwed', b.bills_owed, 'updatedAt', b.updated_at)
      from fleet.fs_books b where b.organization_id = p_org
    ),
    'assets', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'vehicleId', a.vehicle_id, 'label', a.label, 'price', a.price, 'boughtOn', a.bought_on,
        'lifeYears', a.life_years, 'salvagePercent', a.salvage_percent, 'paidWith', a.paid_with,
        'disposedOn', a.disposed_on) order by a.bought_on, a.label)
      from fleet.fixed_assets a where a.organization_id = p_org
    ), '[]'::jsonb),
    'loans', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'lender', l.lender, 'vehicleId', l.vehicle_id, 'amount', l.amount, 'startOn', l.start_on,
        'annualRate', l.annual_rate, 'monthlyPayment', l.monthly_payment, 'paidFromAccountId', l.paid_from_account_id)
        order by l.start_on)
      from fleet.loans l where l.organization_id = p_org
    ), '[]'::jsonb),
    'ownerMoney', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'direction', o.direction, 'amount', o.amount, 'onDate', o.on_date, 'how', o.how,
        'accountId', o.account_id, 'note', o.note) order by o.on_date desc, o.created_at desc)
      from fleet.owner_money o where o.organization_id = p_org
    ), '[]'::jsonb),
    'insuranceShares', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'vehicleId', x.vehicle_id, 'amount', x.amount, 'per', x.per, 'fromOn', x.from_on,
        'toOn', x.to_on, 'note', x.note) order by x.from_on desc, x.created_at desc)
      from fleet.insurance_shares x where x.organization_id = p_org
    ), '[]'::jsonb),
    'vehicles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id, 'plate', v.license_plate, 'make', v.make, 'model', v.model, 'year', v.year, 'status', v.status)
        order by v.license_plate)
      from fleet.vehicles v where v.organization_id = p_org::text
    ), '[]'::jsonb),
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'bankName', m.bank_name, 'nickname', m.nickname, 'last4', m.last4) order by m.created_at)
      from fleet.money_accounts m where m.organization_id = p_org and m.kind = 'bank' and coalesce(m.is_active, true)
    ), '[]'::jsonb)
  )
$$;

-- One write: p_kind = books | asset | loan | owner_money | insurance_share. p_data null with an id deletes the row.
create or replace function public.svc_fs_setup_write(p_org uuid, p_kind text, p_id uuid, p_data jsonb, p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'fleet', 'public'
as $$
declare
  v_id uuid;
begin
  if p_org is null then
    raise exception 'statement setup needs a company';
  end if;

  if p_kind = 'books' then
    insert into fleet.fs_books as b (organization_id, books_start, cash_at_bank, cash_with_drivers, gas_card, toll_tags, bills_owed, updated_by, updated_at)
    values (
      p_org,
      coalesce((p_data ->> 'booksStart')::date, date '2026-01-01'),
      coalesce((p_data ->> 'cashAtBank')::numeric, 0),
      coalesce((p_data ->> 'cashWithDrivers')::numeric, 0),
      coalesce((p_data ->> 'gasCard')::numeric, 0),
      coalesce((p_data ->> 'tollTags')::numeric, 0),
      coalesce((p_data ->> 'billsOwed')::numeric, 0),
      p_user, now())
    on conflict (organization_id) do update set
      books_start = excluded.books_start, cash_at_bank = excluded.cash_at_bank,
      cash_with_drivers = excluded.cash_with_drivers, gas_card = excluded.gas_card,
      toll_tags = excluded.toll_tags, bills_owed = excluded.bills_owed,
      updated_by = excluded.updated_by, updated_at = now();
    return jsonb_build_object('ok', true);
  end if;

  if p_kind not in ('asset', 'loan', 'owner_money', 'insurance_share') then
    raise exception 'unknown setup kind %', p_kind;
  end if;

  if p_data is null then
    if p_id is null then
      raise exception 'delete needs an id';
    end if;
    if p_kind = 'asset' then
      delete from fleet.fixed_assets where id = p_id and organization_id = p_org;
    elsif p_kind = 'loan' then
      delete from fleet.loans where id = p_id and organization_id = p_org;
    elsif p_kind = 'insurance_share' then
      delete from fleet.insurance_shares where id = p_id and organization_id = p_org;
    else
      delete from fleet.owner_money where id = p_id and organization_id = p_org;
    end if;
    return jsonb_build_object('ok', true, 'deleted', p_id);
  end if;

  if p_kind = 'asset' then
    if p_id is null then
      insert into fleet.fixed_assets (organization_id, vehicle_id, label, price, bought_on, life_years, salvage_percent, paid_with, disposed_on, updated_by)
      values (p_org, nullif(p_data ->> 'vehicleId', ''), p_data ->> 'label', (p_data ->> 'price')::numeric,
        (p_data ->> 'boughtOn')::date, coalesce((p_data ->> 'lifeYears')::int, 5),
        coalesce((p_data ->> 'salvagePercent')::numeric, 20), coalesce(p_data ->> 'paidWith', 'cash'),
        nullif(p_data ->> 'disposedOn', '')::date, p_user)
      returning id into v_id;
    else
      update fleet.fixed_assets set
        vehicle_id = nullif(p_data ->> 'vehicleId', ''), label = p_data ->> 'label', price = (p_data ->> 'price')::numeric,
        bought_on = (p_data ->> 'boughtOn')::date, life_years = coalesce((p_data ->> 'lifeYears')::int, 5),
        salvage_percent = coalesce((p_data ->> 'salvagePercent')::numeric, 20),
        paid_with = coalesce(p_data ->> 'paidWith', 'cash'), disposed_on = nullif(p_data ->> 'disposedOn', '')::date,
        updated_by = p_user, updated_at = now()
      where id = p_id and organization_id = p_org
      returning id into v_id;
    end if;
  elsif p_kind = 'loan' then
    if p_id is null then
      insert into fleet.loans (organization_id, lender, vehicle_id, amount, start_on, annual_rate, monthly_payment, paid_from_account_id, updated_by)
      values (p_org, p_data ->> 'lender', nullif(p_data ->> 'vehicleId', ''), (p_data ->> 'amount')::numeric,
        (p_data ->> 'startOn')::date, (p_data ->> 'annualRate')::numeric, (p_data ->> 'monthlyPayment')::numeric,
        nullif(p_data ->> 'paidFromAccountId', '')::uuid, p_user)
      returning id into v_id;
    else
      update fleet.loans set
        lender = p_data ->> 'lender', vehicle_id = nullif(p_data ->> 'vehicleId', ''), amount = (p_data ->> 'amount')::numeric,
        start_on = (p_data ->> 'startOn')::date, annual_rate = (p_data ->> 'annualRate')::numeric,
        monthly_payment = (p_data ->> 'monthlyPayment')::numeric,
        paid_from_account_id = nullif(p_data ->> 'paidFromAccountId', '')::uuid,
        updated_by = p_user, updated_at = now()
      where id = p_id and organization_id = p_org
      returning id into v_id;
    end if;
  elsif p_kind = 'insurance_share' then
    if p_id is null then
      insert into fleet.insurance_shares (organization_id, vehicle_id, amount, per, from_on, to_on, note, updated_by)
      values (p_org, nullif(p_data ->> 'vehicleId', ''), (p_data ->> 'amount')::numeric, coalesce(p_data ->> 'per', 'week'),
        (p_data ->> 'fromOn')::date, nullif(p_data ->> 'toOn', '')::date, nullif(p_data ->> 'note', ''), p_user)
      returning id into v_id;
    else
      update fleet.insurance_shares set
        vehicle_id = nullif(p_data ->> 'vehicleId', ''), amount = (p_data ->> 'amount')::numeric,
        per = coalesce(p_data ->> 'per', 'week'), from_on = (p_data ->> 'fromOn')::date,
        to_on = nullif(p_data ->> 'toOn', '')::date, note = nullif(p_data ->> 'note', ''),
        updated_by = p_user, updated_at = now()
      where id = p_id and organization_id = p_org
      returning id into v_id;
    end if;
  else
    if p_id is null then
      insert into fleet.owner_money (organization_id, direction, amount, on_date, how, account_id, note, updated_by)
      values (p_org, p_data ->> 'direction', (p_data ->> 'amount')::numeric, (p_data ->> 'onDate')::date,
        coalesce(p_data ->> 'how', 'bank'), nullif(p_data ->> 'accountId', '')::uuid, nullif(p_data ->> 'note', ''), p_user)
      returning id into v_id;
    else
      update fleet.owner_money set
        direction = p_data ->> 'direction', amount = (p_data ->> 'amount')::numeric, on_date = (p_data ->> 'onDate')::date,
        how = coalesce(p_data ->> 'how', 'bank'), account_id = nullif(p_data ->> 'accountId', '')::uuid,
        note = nullif(p_data ->> 'note', ''), updated_by = p_user
      where id = p_id and organization_id = p_org
      returning id into v_id;
    end if;
  end if;

  if v_id is null then
    raise exception 'setup item not found';
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end
$$;

revoke all on function public.svc_fs_setup_get(uuid) from public, anon, authenticated;
revoke all on function public.svc_fs_setup_write(uuid, text, uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.svc_fs_setup_get(uuid) to service_role;
grant execute on function public.svc_fs_setup_write(uuid, text, uuid, jsonb, uuid) to service_role;

-- FS-07: one cover period per bill payment that covers a stretch of time.
-- A payment on day d covers d to the day before the next one (yearly: d + 1 year - 1 day;
-- quarterly: d + 3 months - 1 day; one-off: the bill's end date), never past the bill's end date.
-- Payments on or after the bill's end date, weekly/monthly bills and payments taken back are left
-- as they are. A period an older one (same bill) already covers is skipped.
create or replace function fleet.sync_bill_coverage(p_org text)
returns integer
language plpgsql
security definer
set search_path to 'fleet', 'ledger', 'public', 'pg_catalog'
as $sync$
declare
  v_org uuid;
  v_count integer := 0;
  r record;
  v_id text;
  v_keep text[] := array[]::text[];
begin
  if p_org is null or p_org !~ '^[0-9a-f-]{36}$' then
    return 0;
  end if;
  v_org := p_org::uuid;

  for r in
    with bills as (
      select f.id::text as bill_id,
        lower(coalesce(f.payload_json ->> 'frequency', '')) as freq,
        case when (f.payload_json ->> 'endDate') ~ '^\d{4}-\d{2}-\d{2}' then left(f.payload_json ->> 'endDate', 10)::date end as bill_end,
        coalesce(nullif(f.payload_json ->> 'vendor', ''), nullif(f.payload_json ->> 'name', ''), 'Bill') as vendor
      from fleet.fixed_expenses f
      where f.organization_id = p_org
        and lower(coalesce(f.payload_json ->> 'frequency', '')) in ('annually', 'yearly', 'quarterly', 'one_time', 'onetime')
    ),
    paid as (
      select e.reference_id as bill_id,
        (e.effective_at at time zone 'UTC')::date as paid_on,
        sum(
          case when ledger._entry_is_reversal(e.metadata) or ledger.entry_direction(e.metadata, da.account_key, ca.account_key) = 'inflow'
            then -abs(ledger._entry_signed_minor(e.metadata, e.amount_minor))
            else abs(ledger._entry_signed_minor(e.metadata, e.amount_minor)) end
        )::numeric / 100 as amount
      from ledger.entries e
      join ledger.accounts da on da.id = e.debit_account_id
      join ledger.accounts ca on ca.id = e.credit_account_id
      where e.organization_id = v_org
        and e.entry_type = 'fixed_expense'
        and e.reference_id in (select bill_id from bills)
      group by 1, 2
    )
    select b.bill_id, b.vendor, p.paid_on, round(p.amount, 2) as amount,
      least(
        case
          when b.freq in ('annually', 'yearly') then (p.paid_on + interval '1 year')::date - 1
          when b.freq = 'quarterly' then (p.paid_on + interval '3 months')::date - 1
          else coalesce(b.bill_end, p.paid_on)
        end,
        coalesce(b.bill_end, date '9999-12-31')
      ) as cover_end
    from bills b
    join paid p on p.bill_id = b.bill_id
    where p.amount > 0.005
      and (b.bill_end is null or p.paid_on < b.bill_end)
    order by b.bill_id, p.paid_on
  loop
    if r.cover_end <= r.paid_on then
      continue;
    end if;
    v_id := 'cover:' || r.bill_id || ':' || to_char(r.paid_on, 'YYYY-MM-DD');
    if fleet.coverage_overlaps(r.bill_id, r.paid_on, r.cover_end, v_id) then
      continue;
    end if;
    insert into fleet.expense_coverage_periods (id, organization_id, contract_id, vendor_name, service_line, start_date, end_date, premium)
    values (v_id, p_org, r.bill_id, r.vendor, 'rideshare', r.paid_on, r.cover_end, r.amount)
    on conflict (id) do update set
      end_date = excluded.end_date, premium = excluded.premium, vendor_name = excluded.vendor_name;
    v_keep := v_keep || v_id;
    v_count := v_count + 1;
  end loop;

  -- Periods built here earlier whose payment is gone (taken back): remove them and their days.
  delete from fleet.finance_period_lines l
  where l.organization_id = p_org
    and l.line_code like 'prepaid:cover:%:%'
    and substr(l.line_code, 9) <> all (v_keep);
  delete from fleet.expense_coverage_periods c
  where c.organization_id = p_org
    and c.id like 'cover:%:%'
    and c.id <> all (v_keep);
  -- A shorter period than before: drop the days past its new end.
  delete from fleet.finance_period_lines l
  using fleet.expense_coverage_periods c
  where l.organization_id = p_org
    and c.organization_id = p_org
    and l.line_code = 'prepaid:' || c.id
    and (l.line_date > c.end_date or l.line_date < c.start_date);

  return v_count;
end
$sync$;

-- The nightly coverage job (finance-statement-drift-nightly) builds the bill periods first.
create or replace function fleet.recognise_coverage_through_today(p_today date default current_date)
returns integer
language plpgsql
as $rec$
declare
  inserted integer := 0;
  cov record;
  day date;
  day_amount numeric;
  org text;
begin
  for org in select distinct f.organization_id from fleet.fixed_expenses f where f.organization_id is not null loop
    perform fleet.sync_bill_coverage(org);
  end loop;
  for cov in select * from fleet.expense_coverage_periods loop
    if (cov.end_date - cov.start_date) + 1 <= 0 then continue; end if;
    day := cov.start_date;
    while day <= least(cov.end_date, p_today) loop
      day_amount := fleet.coverage_day_amount(cov.premium, cov.start_date, cov.end_date, day);
      insert into fleet.finance_period_lines (
        organization_id, service_line, line_date, line_code, amount, source
      ) values (
        cov.organization_id, cov.service_line, day, 'prepaid:' || cov.id, day_amount, 'coverage'
      )
      on conflict (organization_id, service_line, line_date, line_code)
      do update set amount = excluded.amount, updated_at = now();
      inserted := inserted + 1;
      day := day + 1;
    end loop;
  end loop;
  return inserted;
end;
$rec$;

revoke all on function fleet.sync_bill_coverage(text) from public, anon, authenticated;
grant execute on function fleet.sync_bill_coverage(text) to service_role;

create or replace function ledger.business_finance_totals(
  p_org uuid,
  p_from date,
  p_to date,
  p_service_line text default null,
  p_covered_ids text[] default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'ledger', 'public', 'pg_catalog'
as $function$
declare
  v_from timestamptz;
  v_to timestamptz;
  v_out jsonb;
begin
  if p_org is null then
    raise exception 'business_finance_totals requires organization_id';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'business_finance_totals requires a date range';
  end if;
  if p_to - p_from > 400 then
    raise exception 'business_finance_totals range too large';
  end if;
  v_from := (p_from::text || 'T00:00:00.000Z')::timestamptz;
  v_to := (p_to::text || 'T23:59:59.999Z')::timestamptz;

  with base as (
    select
      e.entry_type as t,
      e.platform as plat_raw,
      e.reference_type as src_type,
      coalesce(e.reference_id, '') as src_id,
      e.driver_id::text as driver_id,
      e.metadata as meta,
      e.effective_at,
      ledger.entry_direction(e.metadata, da.account_key, ca.account_key) as dir,
      ledger._entry_is_reversal(e.metadata) as rev,
      ledger._entry_signed_minor(e.metadata, e.amount_minor)::numeric / 100 as net,
      case
        when (e.metadata ->> 'grossAmount') ~ '^\s*-?[0-9]+(\.[0-9]+)?\s*$'
          then (e.metadata ->> 'grossAmount')::numeric
        else abs(e.amount_minor)::numeric / 100
      end as gross
    from ledger.entries e
    join ledger.accounts da on da.id = e.debit_account_id
    join ledger.accounts ca on ca.id = e.credit_account_id
    where e.organization_id = p_org
      and e.effective_at >= v_from
      and e.effective_at <= v_to
      and e.product = any (array['roam_driver', 'roam_fleet'])
  ),
  scoped as (
    select b.*,
      case when b.net <> 0 then abs(b.net) else abs(b.gross) end as amt,
      case
        when lower(coalesce(b.plat_raw, '')) like '%uber%' then 'Uber'
        when lower(coalesce(b.plat_raw, '')) like '%indrive%'
          or lower(coalesce(b.plat_raw, '')) like '%in_drive%' then 'InDrive'
        when b.plat_raw = 'GoRide' or lower(coalesce(b.plat_raw, '')) like '%roam%' then 'Roam'
        when coalesce(b.plat_raw, '') in ('', 'unknown') then 'Other'
        else b.plat_raw
      end as plat
    from base b
    where p_service_line is null
      or (
        case
          when coalesce(b.meta ->> 'serviceLine', b.meta ->> 'service_line') in ('rush_delivery', 'rideshare')
            then coalesce(b.meta ->> 'serviceLine', b.meta ->> 'service_line')
          when b.plat_raw = 'Roam Rush' then 'rush_delivery'
          else 'rideshare'
        end
      ) = p_service_line
  ),
  platforms as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'platform', plat,
      'explicitFees', explicit_fees,
      'impliedFees', implied_fees,
      'fareGross', fare_gross,
      'tips', tips
    ) order by plat), '[]'::jsonb) as j
    from (
      select plat,
        round(coalesce(sum(abs(net)) filter (where t = 'platform_fee'), 0), 2) as explicit_fees,
        round(coalesce(sum(greatest(0, gross - net)) filter (where t = 'fare_earning'), 0), 2) as implied_fees,
        round(coalesce(sum(
          case
            when gross > net + 0.000000001 then abs(gross)
            else coalesce(nullif(abs(net), 0), abs(gross))
          end * case when rev then -1 else 1 end
        ) filter (where t = 'fare_earning'), 0), 2) as fare_gross,
        round(coalesce(sum(coalesce(nullif(abs(net), 0), abs(gross))) filter (where t = 'tip'), 0), 2) as tips
      from scoped
      where t in ('platform_fee', 'fare_earning', 'tip')
      group by plat
    ) p
  ),
  toll_offsets as (
    select distinct src_id from scoped where t = 'toll_charge_offset' and dir = 'inflow'
  ),
  money as (
    select jsonb_build_object(
      'fuelGross', round(coalesce(sum(amt) filter (where t = 'fuel_expense'), 0), 2),
      'fuelRecovered', round(coalesce(sum(amt) filter (where t = 'fuel_charge_offset' and dir = 'inflow'), 0), 2),
      'fuelReinstated', round(coalesce(sum(amt) filter (where t = 'fuel_charge_offset' and dir = 'outflow'), 0), 2),
      'fuelEventCount', count(*) filter (where t in ('fuel_expense', 'fuel_charge_offset')),
      'tollPlaza', round(coalesce(sum(amt) filter (where t = 'toll_charge' and coalesce(src_type, '') <> 'trip'), 0), 2),
      'tollTripWashed', round(coalesce(sum(amt) filter (
        where (t = 'toll_reimbursement' or (t = 'toll_charge' and src_type = 'trip'))
          and src_id in (select src_id from toll_offsets)), 0), 2),
      'tollTripCoverage', round(coalesce(sum(amt) filter (
        where (t = 'toll_reimbursement' or (t = 'toll_charge' and src_type = 'trip'))
          and src_id not in (select src_id from toll_offsets)), 0), 2),
      'tollRefund', round(coalesce(sum(amt) filter (where t = 'toll_refund'), 0), 2),
      'tollOffsetPlatform', round(coalesce(sum(amt) filter (
        where t = 'toll_charge_offset' and dir = 'inflow'
          and lower(coalesce(meta ->> 'reason', '')) = 'platform_reimbursed'), 0), 2),
      'tollOffsetOther', round(coalesce(sum(amt) filter (
        where t = 'toll_charge_offset' and dir = 'inflow'
          and lower(coalesce(meta ->> 'reason', '')) <> 'platform_reimbursed'), 0), 2),
      'tollReinstated', round(coalesce(sum(amt) filter (where t = 'toll_charge_offset' and dir = 'outflow'), 0), 2),
      'tollEventCount', count(*) filter (where t in ('toll_charge', 'toll_reimbursement', 'toll_refund', 'toll_charge_offset')),
      'fixed', round(coalesce(sum(
        case when rev or dir = 'inflow' then -amt else amt end
      ) filter (where t = 'fixed_expense'), 0), 2),
      'fixedCoveredLump', round(coalesce(sum(
        case when rev or dir = 'inflow' then -amt else amt end
      ) filter (
        where t = 'fixed_expense' and p_covered_ids is not null and src_id = any (p_covered_ids)), 0), 2),
      'maintenance', round(coalesce(sum(amt) filter (where t = 'maintenance'), 0), 2),
      'operating', round(coalesce(sum(amt) filter (where t = 'operating_expense'), 0), 2),
      'otherIncome', round(coalesce(sum(amt) filter (where t = 'other_income'), 0), 2),
      'rowCount', count(*)
    ) as j
    from scoped
  ),
  categories as (
    select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'category', category, 'amount', amount)
      order by kind, category), '[]'::jsonb) as j
    from (
      select 'fixed' as kind, coalesce(nullif(meta ->> 'category', ''), 'Fixed overhead') as category,
        round(sum(case when rev or dir = 'inflow' then -amt else amt end), 2) as amount
      from scoped where t = 'fixed_expense' group by 2
      union all
      select 'operating', coalesce(nullif(meta ->> 'category', ''), 'Other'), round(sum(amt), 2)
      from scoped where t = 'operating_expense' group by 2
    ) c
  ),
  bank as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'weekStartYmd', wk, 'allSum', all_sum, 'orgSum', org_sum, 'platform', plat
    ) order by wk desc), '[]'::jsonb) as j
    from (
      select wk,
        round(sum(amt_add), 2) as all_sum,
        round(coalesce(sum(amt_add) filter (where is_org), 0), 2) as org_sum,
        coalesce(
          (array_agg(plat_raw order by is_org desc, effective_at) filter (where plat_raw is not null))[1],
          ''
        ) as plat
      from (
        select
          s.plat_raw, s.effective_at,
          (s.meta ->> 'recipient' = 'org'
            or s.meta ->> 'source' = 'payments_organization'
            or s.meta ->> 'bankRole' = 'org_deposit') as is_org,
          date_trunc('week', coalesce(
            case when (s.meta ->> 'weekKey') ~ '^\d{4}-\d{2}-\d{2}' then left(s.meta ->> 'weekKey', 10)::date end,
            (s.effective_at at time zone 'UTC')::date
          ))::date as wk,
          abs(s.net) as amt_add,
          s.driver_id
        from scoped s
        where s.t = 'payout_bank'
      ) pb
      where amt_add >= 0.000000001
        and (coalesce(driver_id, '') not like '00000000%' or is_org)
        and wk between p_from and p_to
      group by wk
    ) w
  ),
  drivers as (
    select jsonb_build_object(
      'driverShare', round(coalesce(sum(p.driver_share), 0), 2),
      'tipsPaidToDriver', round(coalesce(sum(greatest(0, coalesce(p.tips_paid_to_driver, 0))), 0), 2),
      'cashWrittenOff', round(coalesce(sum(p.cash_written_off), 0), 2),
      'cashStillHeld', round(coalesce(sum(held), 0), 2),
      'driversHoldingCash', count(distinct p.driver_id) filter (where held > 0.005),
      'weekCount', count(*)
    ) as j
    from (
      select dfp.*,
        greatest(0,
          coalesce(dfp.cash_still_held, 0)
          - greatest(0, case
              when coalesce((dfp.metadata #>> '{financeCore,fuelCreditReceivable,amount}') ~ '^-?[0-9]+(\.[0-9]+)?$', false)
                and (dfp.metadata #>> '{financeCore,fuelCreditReceivable,amount}')::numeric > 0.01
                then (dfp.metadata #>> '{financeCore,fuelCreditReceivable,amount}')::numeric
              else 0 end)
        ) as held
      from public.driver_financial_periods dfp
      where dfp.organization_id = p_org
        and dfp.period_anchor between p_from and p_to
    ) p
  )
  select jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'platforms', (select j from platforms),
    'money', (select j from money),
    'categories', (select j from categories),
    'bankWeeks', (select j from bank),
    'drivers', (select j from drivers)
  ) into v_out;

  return v_out;
end;
$function$;


-- Balance Sheet extras: same as 20261211120847_statements_payouts_on_the_way.sql plus billsPaidAhead.
create or replace function public.svc_fs_balance_extras(p_org uuid, p_as_at date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with expected as (
    select distinct
      (e.metadata ->> 'weekKey')::date as week_start,
      lower(coalesce(nullif(e.platform, ''), 'uber')) as platform,
      abs(e.amount_minor) as amount_minor
    from ledger.entries e
    where e.organization_id = p_org
      and e.entry_type = 'payout_bank'
      and e.effective_at >= (p_as_at - 70)::timestamptz
      and e.effective_at < (p_as_at + 1)::timestamptz
      and (e.metadata ->> 'recipient' = 'org' or e.metadata ->> 'source' = 'payments_organization')
      and coalesce(e.metadata ->> 'weekKey', '') ~ '^\d{4}-\d{2}-\d{2}$'
  )
  select jsonb_build_object(
    'owedToDrivers', coalesce((
      select sum(p.settlement_amount)
      from public.driver_financial_periods p
      where p.organization_id = p_org
        and p.period_end <= p_as_at
        and p.period_end >= p_as_at - 400
        and p.settlement_amount > 0
        and coalesce(p.settlement_status, '') not in ('settled', 'paid')
    ), 0),
    'unpaidBills', coalesce((
      select sum(d.gross_amount)
      from fleet.expense_documents d
      where d.organization_id = p_org::text
        and d.incurred_date <= p_as_at
        and d.incurred_date >= p_as_at - 400
        and coalesce(d.status, '') not in ('paid', 'partially_paid', 'draft', 'rejected', 'voided', 'cancelled')
    ), 0),
    'payoutsOnTheWay', coalesce((
      select sum(x.amount_minor) / 100.0
      from expected x
      where x.week_start + 6 < p_as_at
        and x.week_start >= p_as_at - 63
        and not exists (
          select 1
          from fleet.bank_confirmations b
          where b.organization_id = p_org::text
            and b.status = 'confirmed'
            and b.week_start_ymd = x.week_start
            and lower(coalesce(nullif(b.payload_json ->> 'platform', ''), 'uber')) = x.platform
            and (
              coalesce(b.payload_json ->> 'bankDateYmd', '') !~ '^\d{4}-\d{2}-\d{2}$'
              or (b.payload_json ->> 'bankDateYmd')::date <= p_as_at
            )
        )
        and not exists (
          select 1
          from fleet.statement_lines l
          where l.organization_id = p_org
            and l.link_type = 'deposit_week'
            and l.link_id like x.week_start::text || '%'
            and l.posted_on between x.week_start and p_as_at
        )
    ), 0),
    -- FS-07: what is left of bills paid ahead (cover periods) at the end of the day.
    'billsPaidAhead', coalesce((
      select sum(
        c.premium - round(c.premium / ((c.end_date - c.start_date) + 1), 2) * ((p_as_at - c.start_date) + 1)
      )
      from fleet.expense_coverage_periods c
      where c.organization_id = p_org::text
        and c.start_date <= p_as_at
        and c.end_date > p_as_at
    ), 0),
    'parts', (
      select v.in_store_value from fleet.v_inv_asset_value v where v.organization_id = p_org::text limit 1
    )
  );
$$;

revoke all on function public.svc_fs_balance_extras(uuid, date) from public, anon, authenticated;
grant execute on function public.svc_fs_balance_extras(uuid, date) to service_role;

-- FS-07 follow-up: a bill taken back can be filed under its rule group id, with the bill id only in
-- metadata.fixedExpenseConfigId. Match on that id so the take-back nets against the charge, both when
-- building cover periods and when taking a spread bill's one-off charge out of the month.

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
      select coalesce(nullif(e.metadata ->> 'fixedExpenseConfigId', ''), e.reference_id) as bill_id,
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
        and coalesce(nullif(e.metadata ->> 'fixedExpenseConfigId', ''), e.reference_id) in (select bill_id from bills)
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
        where t = 'fixed_expense' and p_covered_ids is not null
          and coalesce(nullif(meta ->> 'fixedExpenseConfigId', ''), src_id) = any (p_covered_ids)), 0), 2),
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

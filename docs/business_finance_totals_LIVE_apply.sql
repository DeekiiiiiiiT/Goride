-- Paste into the Supabase SQL editor (project csfllzzastacofsvcdsc). Business Finance Overview totals.
-- Same as supabase/migrations/20261210101418_business_finance_totals.sql, plus the logbook line at the end.

-- Business Finance Overview: the database adds up the money (CLAUDE.md ledger rule).
-- Replaces the browser downloading every ledger row (review BF-01/02,
-- docs/business-finance-simplify-review.md).
--
-- Per-row rules copy the verified browser maths exactly:
--   eventAmount            = |signed net| or, when 0, |gross|         (toll-core tollEventAmount)
--   recognizedFareGross    = finance-core platformFeeRecognition
--   impliedFareFeeGap      = max(0, gross − signed net)
--   toll netting           = toll-core computeTollFleetLossNetting
--   fuel netting           = computeFuelFleetLossNetting
--   fixed_expense sign     = −amount when reversal or inflow
-- Dates match the old read: effective_at between from 00:00 UTC and to 23:59:59.999 UTC,
-- products roam_driver + roam_fleet. Always org + date range.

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
      'fixedCoveredLump', round(coalesce(sum(amt) filter (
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

create or replace function public.svc_business_finance_totals(
  p_org uuid,
  p_from date,
  p_to date,
  p_service_line text default null,
  p_covered_ids text[] default null
)
returns jsonb
language sql
stable
security definer
set search_path to 'ledger', 'public', 'pg_catalog'
as $function$
  select ledger.business_finance_totals(p_org, p_from, p_to, p_service_line, p_covered_ids);
$function$;

revoke all on function ledger.business_finance_totals(uuid, date, date, text, text[]) from public, anon, authenticated;
revoke all on function public.svc_business_finance_totals(uuid, date, date, text, text[]) from public, anon, authenticated;
grant execute on function ledger.business_finance_totals(uuid, date, date, text, text[]) to service_role;
grant execute on function public.svc_business_finance_totals(uuid, date, date, text, text[]) to service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261210101418', 'business_finance_totals') ON CONFLICT (version) DO NOTHING;

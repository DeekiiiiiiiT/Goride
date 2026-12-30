-- Uber corrections to an older trip count in the company's money and in driver pay.
-- Only rows marked uberCorrection count. Older adjustments have no mark: their money is already inside a trip.
-- 1. business_finance_totals: the version from 20261230070958 with only the fares and tips lines changed.
-- 2. fleet_uber_correction_days: the corrections added up per driver and day, for the pay week.
-- 3. _entry_page_meta: the version from 20261211180201 plus three marks, so the statement, the earnings page
--    and the overview can see which rows are corrections and which week they were carried from.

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
  -- Days are Jamaica days (UTC-5), not UTC days (LEDGER-02 / FS-01).
  v_from := (p_from::timestamp at time zone 'America/Jamaica');
  v_to := ((p_to + 1)::timestamp at time zone 'America/Jamaica');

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
      and e.effective_at < v_to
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
        ) filter (where t = 'fare_earning'), 0)
          -- Uber corrections to an older trip that count on their own (the direction gives the sign, also
          -- for a row that cancels another).
          + coalesce(sum(case when dir = 'outflow' then -abs(net) else abs(net) end)
            filter (where t = 'prior_period_adjustment' and coalesce(meta ->> 'correctionKind', '') <> 'tip'), 0), 2) as fare_gross,
        round(coalesce(sum(coalesce(nullif(abs(net), 0), abs(gross))) filter (where t = 'tip'), 0)
          + coalesce(sum(case when dir = 'outflow' then -abs(net) else abs(net) end)
            filter (where t = 'prior_period_adjustment' and meta ->> 'correctionKind' = 'tip'), 0), 2) as tips
      from scoped
      where t in ('platform_fee', 'fare_earning', 'tip')
        or (t = 'prior_period_adjustment' and meta ->> 'uberCorrection' = 'true')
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
      -- A cancelled bill is taken off again, never added twice.
      'maintenance', round(coalesce(sum(
        case when rev or dir = 'inflow' then -amt else amt end
      ) filter (where t = 'maintenance'), 0), 2),
      'operating', round(coalesce(sum(
        case when rev or dir = 'inflow' then -amt else amt end
      ) filter (where t = 'operating_expense'), 0), 2),
      'otherIncome', round(coalesce(sum(amt) filter (where t = 'other_income'), 0), 2),
      'rowCount', count(*)
    ) as j
    from scoped
  ),
  categories as (
    select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'category', category, 'amount', amount)
      order by kind, category), '[]'::jsonb) as j
    from (
      -- A bill spread over its cover months is taken out here; the edge adds back this month's
      -- share under the same category, so each P&L line reads its own category (LEDGER-04 / FS-06).
      select 'fixed' as kind, coalesce(nullif(meta ->> 'category', ''), 'Fixed overhead') as category,
        round(sum(case when rev or dir = 'inflow' then -amt else amt end), 2) as amount
      from scoped
      where t = 'fixed_expense'
        and not (p_covered_ids is not null
          and coalesce(nullif(meta ->> 'fixedExpenseConfigId', ''), src_id) = any (p_covered_ids))
      group by 2
      union all
      select 'operating', coalesce(nullif(meta ->> 'category', ''), 'Other'),
        round(sum(case when rev or dir = 'inflow' then -amt else amt end), 2)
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
          coalesce(
            date_trunc('week', case when (s.meta ->> 'weekKey') ~ '^\d{4}-\d{2}-\d{2}' then left(s.meta ->> 'weekKey', 10)::date end)::date,
            ledger.jamaica_week_start(s.effective_at)
          ) as wk,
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
  weights as (
    select w.week_key, w.driver_id, w.weight from ledger.week_day_weights(p_org, p_from, p_to) w
  ),
  drivers as (
    -- A week that crosses two months is split by day, weighted by each day's fares, so each month
    -- carries only its own days of driver pay (LEDGER-02 / FS-01 / CLOSE-06). Driver pay is
    -- rideshare money; a delivery-only view carries none of it (LEDGER-03).
    select jsonb_build_object(
      'driverShare', round(coalesce(sum(p.driver_share * p.wt), 0), 2),
      'tipsPaidToDriver', round(coalesce(sum(greatest(0, coalesce(p.tips_paid_to_driver, 0)) * p.wt), 0), 2),
      'cashWrittenOff', round(coalesce(sum(p.cash_written_off * p.wt), 0), 2),
      'cashStillHeld', round(coalesce(sum(held) filter (where p.in_range), 0), 2),
      'driversHoldingCash', count(distinct p.driver_id) filter (where held > 0.005 and p.in_range),
      'weekCount', count(*) filter (where p.wt > 0)
    ) as j
    from (
      select dfp.*,
        dfp.period_anchor between p_from and p_to as in_range,
        coalesce(
          (select w.weight from weights w where w.week_key = dfp.period_anchor and w.driver_id = dfp.driver_id::text),
          (select w.weight from weights w where w.week_key = dfp.period_anchor and w.driver_id = '*'),
          0
        ) as wt,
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
        and dfp.period_anchor between date_trunc('week', p_from)::date and p_to
        and p_service_line is distinct from 'rush_delivery'
    ) p
  ),
  covered_categories as (
    select coalesce(jsonb_object_agg(f.id, coalesce(nullif(f.category, ''), nullif(f.payload_json ->> 'category', ''), 'Fixed overhead')), '{}'::jsonb) as j
    from fleet.fixed_expenses f
    where p_covered_ids is not null
      and f.organization_id = p_org::text
      and f.id = any (p_covered_ids)
  ),
  week_weights as (
    select coalesce(jsonb_object_agg(to_char(week_key, 'YYYY-MM-DD'), round(weight, 6)), '{}'::jsonb) as j
    from weights where driver_id = '*'
  )
  select jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'platforms', (select j from platforms),
    'money', (select j from money),
    'categories', (select j from categories),
    'bankWeeks', (select j from bank),
    'drivers', (select j from drivers),
    'weekWeights', (select j from week_weights),
    'coveredCategories', (select j from covered_categories)
  ) into v_out;

  return v_out;
end;
$function$;
revoke all on function ledger.business_finance_totals(uuid, date, date, text, text[]) from public, anon, authenticated;
grant execute on function ledger.business_finance_totals(uuid, date, date, text, text[]) to service_role;

create or replace function public.fleet_uber_correction_days(
  p_org uuid,
  p_from date,
  p_to date,
  p_driver_ids uuid[]
)
returns table (day date, driver_id uuid, kind text, amount_minor bigint)
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if p_org is null then
    raise exception 'fleet_uber_correction_days requires organization_id';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'fleet_uber_correction_days requires a date range of at most 400 days';
  end if;
  return query
  select
    (e.effective_at at time zone 'America/Jamaica')::date,
    e.driver_id,
    case when e.metadata ->> 'correctionKind' = 'tip' then 'tip' else 'fare' end,
    sum(case
      when e.metadata ->> 'direction' = 'outflow' then -abs(e.amount_minor)
      else abs(e.amount_minor)
    end)::bigint
  from ledger.entries e
  where e.organization_id = p_org
    and e.effective_at >= (p_from::timestamp at time zone 'America/Jamaica')
    and e.effective_at < ((p_to + 1)::timestamp at time zone 'America/Jamaica')
    and e.entry_type = 'prior_period_adjustment'
    and e.metadata ->> 'uberCorrection' = 'true'
    and e.driver_id = any (p_driver_ids)
  group by 1, 2, 3;
end;
$function$;
revoke all on function public.fleet_uber_correction_days(uuid, date, date, uuid[]) from public, anon, authenticated;
grant execute on function public.fleet_uber_correction_days(uuid, date, date, uuid[]) to service_role;

create or replace function ledger._entry_page_meta(p_metadata jsonb)
returns jsonb
language sql
immutable
as $function$
  select jsonb_build_object(
    'reversal', case when ledger._entry_is_reversal(p_metadata) then true else null end,
    'grossAmount', nullif(p_metadata->>'grossAmount', ''),
    'periodStart', nullif(p_metadata->>'periodStart', ''),
    'periodEnd', nullif(p_metadata->>'periodEnd', ''),
    'paymentMethod', nullif(p_metadata->>'paymentMethod', ''),
    'category', nullif(p_metadata->>'category', ''),
    'bankRole', nullif(p_metadata->>'bankRole', ''),
    'recipient', nullif(p_metadata->>'recipient', ''),
    'source', nullif(p_metadata->>'source', ''),
    'organizationUuid', nullif(p_metadata->>'organizationUuid', ''),
    'weekKey', nullif(p_metadata->>'weekKey', ''),
    'bonusFee', nullif(p_metadata->>'bonusFee', ''),
    'feePaidFrom', nullif(p_metadata->>'feePaidFrom', ''),
    'uberCorrection', nullif(p_metadata->>'uberCorrection', ''),
    'correctionKind', nullif(p_metadata->>'correctionKind', ''),
    'carriedFromWeek', nullif(p_metadata->>'carriedFromWeek', '')
  );
$function$;
revoke all on function ledger._entry_page_meta(jsonb) from public, anon, authenticated;
grant execute on function ledger._entry_page_meta(jsonb) to service_role;

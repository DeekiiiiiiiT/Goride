-- acct batch 3 (LEDGER-02 / FS-01 / CLOSE-06 / LEDGER-03 / LEDGER-06)
-- 1. Monthly totals use Jamaica days, not UTC days.
-- 2. A Monday–Sunday week that crosses two months is split by day, weighted by each day's fares
--    (days with no fares split evenly), so each month carries only its own days.
-- 3. Driver pay is rideshare money; a delivery-only view carries none of it.
-- 4. The week sums (sealed statements, settlement movements, fuel engine, tag top-ups) are added
--    up in the database, not in the edge function, with no row caps.

create or replace function ledger.week_day_weights(p_org uuid, p_from date, p_to date)
returns table (week_key date, driver_id text, weight numeric)
language sql
stable
security definer
set search_path to 'ledger', 'public', 'pg_catalog'
as $weights$
  with weeks as (
    select wk::date as week_key,
      greatest(wk::date, p_from) as in_from,
      least(wk::date + 6, p_to) as in_to,
      (wk::date >= p_from and wk::date + 6 <= p_to) as whole
    from generate_series(date_trunc('week', p_from), p_to::timestamp, interval '7 days') wk
  ),
  -- Fares by Jamaica day, only for the (at most two) weeks cut by the range edges.
  fares as (
    select w.week_key,
      coalesce(e.driver_id::text, '') as driver_id,
      (e.effective_at at time zone 'America/Jamaica')::date as day,
      sum(abs(e.amount_minor) * case when ledger._entry_is_reversal(e.metadata) then -1 else 1 end) as minor
    from weeks w
    join ledger.entries e
      on e.organization_id = p_org
     and e.entry_type = 'fare_earning'
     and e.effective_at >= (w.week_key::timestamp at time zone 'America/Jamaica')
     and e.effective_at < ((w.week_key + 7)::timestamp at time zone 'America/Jamaica')
    where not w.whole
    group by 1, 2, 3
  ),
  per_driver as (
    select f.week_key, f.driver_id,
      sum(f.minor) filter (where f.day between w.in_from and w.in_to) as inside,
      sum(f.minor) as total
    from fares f join weeks w using (week_key)
    where f.driver_id <> ''
    group by 1, 2
  ),
  fleet as (
    select f.week_key,
      sum(f.minor) filter (where f.day between w.in_from and w.in_to) as inside,
      sum(f.minor) as total
    from fares f join weeks w using (week_key)
    group by 1
  )
  select w.week_key, '*'::text,
    case
      when w.whole then 1::numeric
      when coalesce(fl.total, 0) > 0 then greatest(0, least(1, coalesce(fl.inside, 0)::numeric / fl.total))
      else ((w.in_to - w.in_from) + 1)::numeric / 7
    end
  from weeks w left join fleet fl using (week_key)
  union all
  select d.week_key, d.driver_id,
    case
      when coalesce(d.total, 0) > 0 then greatest(0, least(1, coalesce(d.inside, 0)::numeric / d.total))
      else ((w.in_to - w.in_from) + 1)::numeric / 7
    end
  from per_driver d join weeks w using (week_key);
$weights$;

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

create or replace function ledger.business_finance_week_sums(
  p_org uuid,
  p_from date,
  p_to date,
  p_service_line text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'ledger', 'public', 'pg_catalog'
as $sums$
declare
  v_out jsonb;
  v_weeks date[];
begin
  if p_org is null or p_from is null or p_to is null or p_to < p_from then
    raise exception 'business_finance_week_sums requires a date range';
  end if;
  if p_to - p_from > 400 then
    raise exception 'business_finance_week_sums range too large';
  end if;
  select array_agg(wk::date order by wk) into v_weeks
  from generate_series(date_trunc('week', p_from), p_to::timestamp, interval '7 days') wk;

  with wt as (
    select week_key, weight from ledger.week_day_weights(p_org, p_from, p_to) where driver_id = '*'
  ),
  latest as (
    select distinct on (s.week_key, s.driver_id, s.kind)
      s.week_key, s.driver_id, s.kind, s.status, s.amounts_minor
    from ledger.week_statements s
    where s.organization_id = p_org
      and s.week_key = any (v_weeks)
    order by s.week_key, s.driver_id, s.kind, s.version desc
  ),
  lanes as (
    select wk, k,
      count(l.*) as n,
      count(l.*) filter (where l.status <> 'closed') as open_n
    from unnest(v_weeks) wk
    cross join unnest(array['fuel', 'toll', 'earnings']) k
    left join latest l on l.week_key = wk and l.kind = k
    group by 1, 2
  ),
  sealed as (
    select
      coalesce(sum(case when l.kind = 'fuel' then coalesce((l.amounts_minor ->> 'companyShare')::numeric, 0) * wt.weight end), 0) / 100 as company_share,
      coalesce(sum(case when l.kind = 'fuel' then coalesce((l.amounts_minor ->> 'totalSpend')::numeric, 0) * wt.weight end), 0) / 100 as fuel_spend,
      coalesce(sum(case when l.kind = 'earnings' then coalesce((l.amounts_minor ->> 'gross')::numeric, 0) * wt.weight end), 0) / 100 as earnings_gross,
      coalesce(sum(case when l.kind = 'toll' then coalesce((l.amounts_minor ->> 'netLoss')::numeric, 0) * wt.weight end), 0) / 100 as toll_net
    from latest l join wt on wt.week_key = l.week_key
    where l.status = 'closed'
      and (l.kind <> 'fuel' or p_service_line is distinct from 'rush_delivery')
  ),
  moves as (
    select m.kind, m.amount_minor, m.period_anchor,
      (select r.kind from ledger.settlement_movements r where r.id = m.reverses_movement_id) as reverses_kind
    from ledger.settlement_movements m
    where m.organization_id = p_org
      and m.period_anchor between v_weeks[1] and p_to
      and m.status = 'posted'
      and p_service_line is distinct from 'rush_delivery'
  ),
  move_sums as (
    select
      coalesce(sum(case
        when mv.kind = 'pay' then mv.amount_minor
        when mv.kind = 'reverse' and coalesce(mv.reverses_kind, 'pay') = 'pay' then -mv.amount_minor
        else 0 end * coalesce(wt.weight, 0)), 0) / 100 as pays,
      coalesce(sum(case
        when mv.kind = 'collect' then mv.amount_minor
        when mv.kind = 'reverse' and mv.reverses_kind = 'collect' then -mv.amount_minor
        else 0 end * coalesce(wt.weight, 0)), 0) / 100 as collects
    from moves mv left join wt on wt.week_key = date_trunc('week', mv.period_anchor)::date
  ),
  engine as (
    select coalesce(sum(coalesce(f.company_share, 0) * wt.weight), 0) as company_share
    from public.fuel_reconciliation_period f
    join wt on wt.week_key = f.week_start
    where f.org_id = p_org
      and (p_service_line is null or f.service_line = p_service_line)
  ),
  tops as (
    select coalesce(sum(abs(e.amount_minor)), 0) / 100 as amount
    from ledger.entries e
    where e.organization_id = p_org
      and e.entry_type in ('toll_top_up', 'tag_top_up')
      and e.effective_at >= (p_from::timestamp at time zone 'America/Jamaica')
      and e.effective_at < ((p_to + 1)::timestamp at time zone 'America/Jamaica')
      and p_service_line is distinct from 'rush_delivery'
  )
  select jsonb_build_object(
    'weekStatus', case when exists (select 1 from lanes where n = 0 or open_n > 0) then 'Open' else 'Closed' end,
    'companyFuelSealed', exists (select 1 from latest where kind = 'fuel')
      and not exists (select 1 from latest where kind = 'fuel' and status <> 'closed'),
    'sealedCompanyShare', round((select company_share from sealed), 2),
    'sealedFuelSpend', round((select fuel_spend from sealed), 2),
    'sealedEarningsGross', round((select earnings_gross from sealed), 2),
    'sealedTollNet', round((select toll_net from sealed), 2),
    'movementPays', round(greatest(0, (select pays from move_sums)), 2),
    'movementCollects', round(greatest(0, (select collects from move_sums)), 2),
    'engineCompanyShare', round((select company_share from engine), 2),
    'tagTopUps', round((select amount from tops), 2)
  ) into v_out;
  return v_out;
end;
$sums$;

create or replace function public.svc_business_finance_week_sums(
  p_org uuid,
  p_from date,
  p_to date,
  p_service_line text default null
)
returns jsonb
language sql
stable
security definer
set search_path to 'ledger', 'public', 'pg_catalog'
as $function$
  select ledger.business_finance_week_sums(p_org, p_from, p_to, p_service_line);
$function$;

revoke all on function ledger.week_day_weights(uuid, date, date) from public, anon, authenticated;
revoke all on function ledger.business_finance_week_sums(uuid, date, date, text) from public, anon, authenticated;
revoke all on function public.svc_business_finance_week_sums(uuid, date, date, text) from public, anon, authenticated;
revoke all on function ledger.business_finance_totals(uuid, date, date, text, text[]) from public, anon, authenticated;
grant execute on function ledger.week_day_weights(uuid, date, date) to service_role;
grant execute on function ledger.business_finance_week_sums(uuid, date, date, text) to service_role;
grant execute on function public.svc_business_finance_week_sums(uuid, date, date, text) to service_role;
grant execute on function ledger.business_finance_totals(uuid, date, date, text, text[]) to service_role;

-- FS-02: each bank statement carries the total of its own lines so the Cash Flow can check
-- opening + lines = closing before it says "Complete".
create or replace function public.svc_fs_bank_summary(p_org uuid, p_from date, p_to date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with ups as (
    select u.id, u.account_id, u.period_from, u.period_to, u.opening_balance, u.closing_balance
    from fleet.statement_uploads u
    where u.organization_id = p_org
      and u.period_from is not null
      and u.period_to is not null
      and u.period_from <= p_to
    order by u.period_from
    limit 500
  ),
  -- Every line of each statement, whatever its status, so the statement can be tied:
  -- opening + all its lines = closing (FS-02).
  tot as (
    select l.upload_id, sum(l.amount) as lines_total
    from fleet.statement_lines l
    where l.organization_id = p_org
      and l.upload_id in (select id from ups)
    group by 1
  ),
  win as (
    select
      least(p_from, coalesce(min(period_from) filter (where period_to >= p_from), p_from)) as lo,
      greatest(p_to, coalesce(max(period_to) filter (where period_to >= p_from), p_to)) as hi
    from ups
  ),
  grp as (
    select
      l.upload_id,
      l.account_id,
      l.status,
      l.kind,
      l.link_type,
      -- The bill's category, so car and loan payments get their own Cash Flow group (FS-08).
      case when l.link_type = 'expense_doc' then (
        select lower(coalesce(d.category, '')) from fleet.expense_documents d
        where d.organization_id = p_org::text and d.id = l.link_id limit 1
      ) end as category,
      case when l.posted_on < p_from then 'b' when l.posted_on > p_to then 'a' else 'i' end as bucket,
      (l.amount >= 0) as pos,
      min(l.posted_on) as posted_on,
      sum(l.amount) as amount,
      count(*) as n
    from fleet.statement_lines l, win
    where l.organization_id = p_org
      and l.posted_on between win.lo and win.hi
    group by 1, 2, 3, 4, 5, 6, 7, 8
  )
  select jsonb_build_object(
    'statements', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', u.id, 'account_id', u.account_id, 'period_from', u.period_from, 'period_to', u.period_to,
        'opening_balance', u.opening_balance, 'closing_balance', u.closing_balance,
        'lines_total', coalesce(t.lines_total, 0)
      ) order by u.period_from) from ups u left join tot t on t.upload_id = u.id), '[]'::jsonb),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'upload_id', g.upload_id, 'account_id', g.account_id, 'status', g.status, 'kind', g.kind,
        'link_type', g.link_type, 'category', g.category, 'posted_on', g.posted_on, 'amount', g.amount, 'n', g.n
      )) from grp g), '[]'::jsonb),
    -- Lines marked Not business one by one (a few a month), so owner money entered in Set up
    -- can be matched to its bank line and counted once.
    'notBusiness', coalesce((
      select jsonb_agg(jsonb_build_object('posted_on', x.posted_on, 'amount', x.amount) order by x.posted_on)
      from (
        select l.posted_on, l.amount
        from fleet.statement_lines l
        where l.organization_id = p_org
          and l.status = 'not_business'
          and l.posted_on between p_from and p_to
        order by l.posted_on
        limit 2000
      ) x), '[]'::jsonb)
  );
$$;
revoke all on function public.svc_fs_bank_summary(uuid, date, date) from public, anon, authenticated;
grant execute on function public.svc_fs_bank_summary(uuid, date, date) to service_role;

-- FS-04: the balance sheet values driver money, toll tags and parts as they stood on its date,
-- and shows what drivers owe the fleet as its own line.
create or replace function public.svc_fs_balance_extras(p_org uuid, p_as_at date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with periods as (
    -- Each week's settlement as it stood at the end of p_as_at: today's amount, with pays and
    -- collections made after that day taken back out (FS-04).
    select p.driver_id,
      coalesce(p.settlement_amount, 0)
        + coalesce((
          select sum(case
            when m.kind = 'pay' then m.amount_minor
            when m.kind = 'collect' then -m.amount_minor
            when m.kind = 'reverse' and r.kind = 'collect' then m.amount_minor
            when m.kind = 'reverse' then -m.amount_minor
            else 0 end) / 100.0
          from ledger.settlement_movements m
          left join ledger.settlement_movements r on r.id = m.reverses_movement_id
          where m.organization_id = p_org
            and m.driver_id = p.driver_id::text
            and m.period_anchor = p.period_anchor
            and m.status = 'posted'
            and m.created_at >= ((p_as_at + 1)::timestamp at time zone 'America/Jamaica')
        ), 0) as owed
    from public.driver_financial_periods p
    where p.organization_id = p_org
      and p.period_end <= p_as_at
      and p.period_end >= p_as_at - 400
  ),
  tag_after as (
    -- Toll tag money after p_as_at (top-ups add, crossings spend), so today's tag balances can be
    -- taken back to that day.
    select coalesce(sum(case
      when e.entry_type in ('toll_v2:P1_tag_topup', 'toll_top_up', 'tag_top_up') then abs(e.amount_minor)
      when e.entry_type in ('toll_v2:P1_tag_topup:reverse') then -abs(e.amount_minor)
      when e.entry_type = 'toll_v2:P2_tag_crossing' then -abs(e.amount_minor)
      when e.entry_type = 'toll_v2:P2_tag_crossing:reverse' then abs(e.amount_minor)
      else 0 end), 0) / 100.0 as change
    from ledger.entries e
    where e.organization_id = p_org
      and e.effective_at >= ((p_as_at + 1)::timestamp at time zone 'America/Jamaica')
      and e.entry_type in ('toll_v2:P1_tag_topup', 'toll_v2:P1_tag_topup:reverse', 'toll_v2:P2_tag_crossing',
        'toll_v2:P2_tag_crossing:reverse', 'toll_top_up', 'tag_top_up')
  ),
  expected as (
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
    'owedToDrivers', coalesce((select sum(owed) from periods where owed > 0.005), 0),
    'owedByDrivers', coalesce((select -sum(owed) from periods where owed < -0.005), 0),
    'tagChangeAfter', (select change from tag_after),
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
    -- Parts in store that were already bought on p_as_at (FS-04).
    'parts', (
      select coalesce(sum(a.purchase_cost), 0)
      from fleet.inv_asset a
      left join fleet.inv_location l on l.id = a.location_id and l.organization_id = a.organization_id
      where a.organization_id = p_org::text
        and a.status in ('in_store', 'installed', 'in_repair', 'faulty')
        and l.kind is distinct from 'vehicle'
        and a.created_at < ((p_as_at + 1)::timestamp at time zone 'America/Jamaica')
        and not exists (
          select 1 from fleet.inv_balance b
          where b.organization_id = a.organization_id and b.item_id = a.item_id
            and b.location_id = a.location_id and b.on_hand > 0
        )
    )
  );
$$;
revoke all on function public.svc_fs_balance_extras(uuid, date) from public, anon, authenticated;
grant execute on function public.svc_fs_balance_extras(uuid, date) to service_role;

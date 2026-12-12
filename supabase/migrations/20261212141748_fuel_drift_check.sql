-- Nightly fuel drift check (12 Dec 2026).
--
-- After PR #90 every locked fuel week from 24 Aug matched three ways (report driver share =
-- books' driver-share offsets = driver wallet fuel deductions) and every 2026 month's booked
-- fuel_expense matched the countable fills. Nothing warned if a new bug broke that again.
-- This check runs every night, stores one row per company, and the Fuel screens show a
-- warning when the latest row has any mismatch.
--
-- Checks per company:
--   week_mismatch   locked week (latest version per week_start, from 2026-08-24): report
--                   driver_share vs net fuel_charge_offset (inflow - outflow) on that week's
--                   fills vs wallet 'Fuel Deduction' Enterprise_Fuel_Sync by workPeriodStart.
--   week_end        any fuel week whose week_end is not week_start + 6.
--   month_mismatch  last 12 months + this month: booked fuel_expense (outflow - inflow) vs
--                   countable fills (not JAA declined/fee rows, not typed Gas_Card logs whose
--                   charge sits on the statement line).
--
-- Ledger Disk IO rules (CLAUDE.md): every ledger read is org + entry_type + date range,
-- the database adds up, no select *.

create table if not exists fleet.fuel_drift_runs (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  checked_at timestamptz not null default now(),
  weeks_from date not null,
  weeks_checked integer not null default 0,
  months_checked integer not null default 0,
  mismatch_count integer not null default 0,
  findings jsonb not null default '[]'::jsonb,
  error text
);

create index if not exists fuel_drift_runs_org_checked_idx
  on fleet.fuel_drift_runs (org_id, checked_at desc);

alter table fleet.fuel_drift_runs enable row level security;
revoke all on table fleet.fuel_drift_runs from public, anon, authenticated;

-- Pure check: returns the result, writes nothing.
create or replace function fleet.fuel_drift_compute(
  p_org uuid,
  p_weeks_from date default date '2026-08-24',
  p_tolerance numeric default 0.50
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_today date := (now() at time zone 'utc')::date;
  v_month_from date := (date_trunc('month', v_today) - interval '12 months')::date;
  v_led_from timestamptz;
  v_led_to timestamptz;
  v_weeks jsonb;
  v_week_ends jsonb;
  v_months jsonb;
  v_weeks_checked integer;
  v_months_checked integer;
begin
  if p_org is null then
    raise exception 'fuel_drift_compute requires organization_id';
  end if;
  if p_weeks_from is null or p_weeks_from > v_today or v_today - p_weeks_from > 800 then
    raise exception 'fuel_drift_compute requires a week range of at most 800 days';
  end if;

  -- Offsets and deductions are dated on the fill; a month of slack each side covers late posts.
  v_led_from := ((p_weeks_from - 31)::text || 'T00:00:00Z')::timestamptz;
  v_led_to := ((v_today + 31)::text || 'T23:59:59.999Z')::timestamptz;

  -- 1. Locked weeks: report vs books vs wallet.
  with periods as (
    select distinct on (p.week_start, p.service_line)
      p.week_start, p.week_end, p.status, coalesce(p.driver_share, 0) as driver_share
    from public.fuel_reconciliation_period p
    where p.org_id = p_org
      and p.week_start >= p_weeks_from
      and p.week_start <= v_today
    order by p.week_start, p.service_line, p.version desc
  ),
  weeks as (
    select week_start, max(week_end) as week_end, sum(driver_share) as report
    from periods
    where status = 'locked'
    group by week_start
  ),
  fills as (
    select w.week_start, f.id
    from weeks w
    join fleet.fuel_entries f
      on f.organization_id = p_org::text
     and f.date between w.week_start and w.week_end
  ),
  offsets as (
    select e.reference_id,
      sum(case ledger.entry_direction(e.metadata, da.account_key, ca.account_key)
            when 'inflow' then 1 when 'outflow' then -1 else 0 end * abs(e.amount_minor)) as net_minor
    from ledger.entries e
    join ledger.accounts da on da.id = e.debit_account_id
    join ledger.accounts ca on ca.id = e.credit_account_id
    where e.organization_id = p_org
      and e.entry_type = 'fuel_charge_offset'
      and e.effective_at >= v_led_from
      and e.effective_at <= v_led_to
    group by e.reference_id
  ),
  books as (
    select fl.week_start, sum(o.net_minor)::numeric / 100 as books
    from fills fl
    join offsets o on o.reference_id = fl.id
    group by fl.week_start
  ),
  wallet as (
    select (t.payload_json -> 'metadata' ->> 'workPeriodStart')::date as week_start,
      -sum(t.amount) as wallet
    from fleet.transactions t
    where t.organization_id = p_org::text
      and t.date >= p_weeks_from - 31
      and t.date <= v_today + 31
      and t.category = 'Fuel Deduction'
      and t.payload_json -> 'metadata' ->> 'settlementType' = 'Enterprise_Fuel_Sync'
      and (t.payload_json -> 'metadata' ->> 'workPeriodStart') ~ '^\d{4}-\d{2}-\d{2}$'
    group by 1
  ),
  compared as (
    select w.week_start, w.week_end,
      round(w.report, 2) as report,
      round(coalesce(b.books, 0), 2) as books,
      round(coalesce(wl.wallet, 0), 2) as wallet
    from weeks w
    left join books b on b.week_start = w.week_start
    left join wallet wl on wl.week_start = w.week_start
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'kind', 'week_mismatch',
      'weekStart', week_start,
      'weekEnd', week_end,
      'report', report,
      'books', books,
      'wallet', wallet
    ) order by week_start) filter (
      where abs(report - books) > p_tolerance or abs(report - wallet) > p_tolerance
    ), '[]'::jsonb),
    count(*)
  into v_weeks, v_weeks_checked
  from compared;

  -- 2. Week dates: every week (any status, any date) must be 7 days long.
  select coalesce(jsonb_agg(distinct jsonb_build_object(
      'kind', 'week_end',
      'weekStart', p.week_start,
      'weekEnd', p.week_end,
      'status', p.status
    )), '[]'::jsonb)
  into v_week_ends
  from public.fuel_reconciliation_period p
  where p.org_id = p_org
    and p.week_end is distinct from p.week_start + 6;

  -- 3. Months: booked fuel_expense vs countable fills.
  with booked as (
    select date_trunc('month', e.effective_at at time zone 'utc')::date as month,
      sum(case ledger.entry_direction(e.metadata, da.account_key, ca.account_key)
            when 'outflow' then 1 when 'inflow' then -1 else 0 end * abs(e.amount_minor))::numeric / 100 as booked
    from ledger.entries e
    join ledger.accounts da on da.id = e.debit_account_id
    join ledger.accounts ca on ca.id = e.credit_account_id
    where e.organization_id = p_org
      and e.entry_type = 'fuel_expense'
      and e.effective_at >= (v_month_from::text || 'T00:00:00Z')::timestamptz
      and e.effective_at <= (v_today::text || 'T23:59:59.999Z')::timestamptz
    group by 1
  ),
  countable as (
    select date_trunc('month', f.date)::date as month, sum(f.amount) as countable
    from fleet.fuel_entries f
    where f.organization_id = p_org::text
      and f.date >= v_month_from
      and f.date <= v_today
      and coalesce(f.payload_json -> 'metadata' ->> 'jaaRowKind', '') not in ('declined', 'fee')
      and not (coalesce(f.payload_json ->> 'paymentSource', '') = 'Gas_Card' and coalesce(f.type, '') <> 'Card_Transaction')
      and not (coalesce(f.payment_source, '') = 'Gas_Card' and coalesce(f.type, '') <> 'Card_Transaction')
    group by 1
  ),
  compared as (
    select coalesce(b.month, c.month) as month,
      round(coalesce(b.booked, 0), 2) as booked,
      round(coalesce(c.countable, 0), 2) as countable
    from booked b
    full join countable c on c.month = b.month
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'kind', 'month_mismatch',
      'month', to_char(month, 'YYYY-MM'),
      'booked', booked,
      'countable', countable
    ) order by month) filter (where abs(booked - countable) > p_tolerance), '[]'::jsonb),
    count(*)
  into v_months, v_months_checked
  from compared;

  return jsonb_build_object(
    'weeksFrom', p_weeks_from,
    'weeksChecked', v_weeks_checked,
    'monthsChecked', v_months_checked,
    'findings', v_weeks || v_week_ends || v_months
  );
end;
$function$;

-- Nightly: check every company that has fuel weeks or fills, store one row each.
create or replace function fleet.fuel_drift_check_all()
returns integer
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_org uuid;
  v_res jsonb;
  v_total integer := 0;
  v_since date := (now() at time zone 'utc')::date - 400;
begin
  for v_org in
    select org_id from public.fuel_reconciliation_period where org_id is not null
    union
    select f.organization_id::uuid
    from fleet.fuel_entries f
    where f.date >= v_since
      and f.organization_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  loop
    begin
      v_res := fleet.fuel_drift_compute(v_org);
      insert into fleet.fuel_drift_runs (org_id, weeks_from, weeks_checked, months_checked, mismatch_count, findings)
      values (
        v_org,
        (v_res ->> 'weeksFrom')::date,
        (v_res ->> 'weeksChecked')::integer,
        (v_res ->> 'monthsChecked')::integer,
        jsonb_array_length(v_res -> 'findings'),
        v_res -> 'findings'
      );
      v_total := v_total + jsonb_array_length(v_res -> 'findings');
    exception when others then
      insert into fleet.fuel_drift_runs (org_id, weeks_from, error)
      values (v_org, date '2026-08-24', left(sqlerrm, 500));
    end;
  end loop;

  delete from fleet.fuel_drift_runs where checked_at < now() - interval '90 days';
  return v_total;
end;
$function$;

revoke all on function fleet.fuel_drift_compute(uuid, date, numeric) from public, anon, authenticated, service_role;
revoke all on function fleet.fuel_drift_check_all() from public, anon, authenticated, service_role;

-- Screen read: the signed-in company's latest run. Owners, managers and accountants only.
create or replace function public.fuel_drift_status()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_company uuid := toll_read.current_company();
  v_row fleet.fuel_drift_runs%rowtype;
begin
  if v_company is null or auth.uid() is null then
    raise exception using message = 'NO_COMPANY', detail = '{}', errcode = 'P0001';
  end if;
  if not toll_system.user_can_view_tolls(auth.uid(), v_company) then
    raise exception using message = 'FORBIDDEN', detail = '{"permission":"finance.view"}', errcode = 'P0001';
  end if;

  select r.* into v_row
  from fleet.fuel_drift_runs r
  where r.org_id = v_company
  order by r.checked_at desc
  limit 1;

  if not found then
    return jsonb_build_object('checkedAt', null);
  end if;

  return jsonb_build_object(
    'checkedAt', v_row.checked_at,
    'weeksFrom', v_row.weeks_from,
    'weeksChecked', v_row.weeks_checked,
    'monthsChecked', v_row.months_checked,
    'mismatchCount', v_row.mismatch_count,
    'findings', v_row.findings,
    'error', v_row.error
  );
end;
$function$;

-- "Check again" button: re-runs the check for the signed-in company only, at most once a minute.
create or replace function public.fuel_drift_run_now()
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_company uuid := toll_read.current_company();
  v_res jsonb;
begin
  if v_company is null or auth.uid() is null then
    raise exception using message = 'NO_COMPANY', detail = '{}', errcode = 'P0001';
  end if;
  if not toll_system.user_can_view_tolls(auth.uid(), v_company) then
    raise exception using message = 'FORBIDDEN', detail = '{"permission":"finance.view"}', errcode = 'P0001';
  end if;

  if not exists (
    select 1 from fleet.fuel_drift_runs r
    where r.org_id = v_company and r.checked_at > now() - interval '1 minute'
  ) then
    v_res := fleet.fuel_drift_compute(v_company);
    insert into fleet.fuel_drift_runs (org_id, weeks_from, weeks_checked, months_checked, mismatch_count, findings)
    values (
      v_company,
      (v_res ->> 'weeksFrom')::date,
      (v_res ->> 'weeksChecked')::integer,
      (v_res ->> 'monthsChecked')::integer,
      jsonb_array_length(v_res -> 'findings'),
      v_res -> 'findings'
    );
  end if;

  return public.fuel_drift_status();
end;
$function$;

revoke all on function public.fuel_drift_status() from public, anon, authenticated, service_role;
revoke all on function public.fuel_drift_run_now() from public, anon, authenticated, service_role;
grant execute on function public.fuel_drift_status() to authenticated;
grant execute on function public.fuel_drift_run_now() to authenticated;

-- 05:35 UTC = 00:35 Jamaica, after the other nightly finance jobs (04:00-04:45).
do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'fuel-drift-check-nightly') then
      perform cron.unschedule('fuel-drift-check-nightly');
    end if;
    perform cron.schedule('fuel-drift-check-nightly', '35 5 * * *', 'select fleet.fuel_drift_check_all();');
  end if;
end;
$cron$;

notify pgrst, 'reload schema';

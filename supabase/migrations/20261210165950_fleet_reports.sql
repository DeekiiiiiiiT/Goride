-- Roam Fleet Reports (docs/reports-dashboard-review.md).
--
-- 1. public.svc_fleet_report_ops: the database adds up cars, drivers, fuel, tolls and
--    maintenance for one company and one date range (CLAUDE.md ledger rule: always org +
--    dates, the app asks for the answer). Money in/out for the Business tab comes from the
--    existing svc_business_finance_totals, so Reports and Business Finance always agree.
-- 2. public.fleet_report_schedules: scheduled report emails.
-- 3. A cron job every 15 minutes wakes fleet-ops /reports/schedules/run, which sends the
--    emails that are due. fleet-ops runs with verify_jwt = false and checks
--    X-Fleet-Cron-Secret itself (same as the maintenance manual worker).

create or replace function public.svc_fleet_report_ops(
  p_org text,
  p_from date,
  p_to date,
  p_service_line text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'fleet', 'pg_catalog'
as $function$
declare
  v_out jsonb;
begin
  if p_org is null or p_org = '' then
    raise exception 'svc_fleet_report_ops requires organization_id';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'svc_fleet_report_ops requires a date range';
  end if;
  if p_to - p_from > 400 then
    raise exception 'svc_fleet_report_ops range too large';
  end if;

  with
  veh as (
    select v.id, v.license_plate, v.make, v.model, v.year, v.current_driver_id, v.status
    from fleet.vehicles v
    where v.organization_id = p_org
  ),
  trip as (
    select t.vehicle_id, t.driver_id, t.date, coalesce(t.amount, 0) as amount
    from fleet.trips t
    where t.organization_id = p_org
      and t.date between p_from and p_to
      and lower(coalesce(t.status, '')) = 'completed'
      and (p_service_line is null or coalesce(t.service_line, 'rideshare') = p_service_line)
  ),
  fuel as (
    -- A gas-card fill is stored twice (driver scan + card statement twin). Count it once.
    select f.vehicle_id, f.driver_id, f.payment_source,
      coalesce(f.amount, 0) as amount, coalesce(f.liters, 0) as liters
    from fleet.fuel_entries f
    where f.organization_id = p_org
      and f.date between p_from and p_to
      and coalesce(f.payload_json -> 'metadata' ->> 'jaaMatchedDriverEntryId', '') = ''
      and (p_service_line is null or coalesce(f.service_line, 'rideshare') = p_service_line)
  ),
  toll as (
    select l.vehicle_id, l.driver_id, l.date, abs(coalesce(l.amount, 0)) as amount,
      lower(coalesce(l.resolution, '')) as resolution
    from fleet.toll_ledger l
    where l.organization_id = p_org
      and l.date between p_from and p_to
      and lower(coalesce(l.type, '')) = 'usage'
      and (p_service_line is null or coalesce(l.service_line, 'rideshare') = p_service_line)
  ),
  wo as (
    select w.id, w.vehicle_id, w.performed_at_date, coalesce(w.total_cost, 0) as cost,
      w.off_road_at, w.back_on_road_at, w.provider,
      case when w.off_road_at is null then 0 else greatest(0,
        least(coalesce(w.back_on_road_at::date, p_to), p_to)
        - greatest(w.off_road_at::date, p_from) + 1
      ) end as off_days
    from public.maintenance_work_orders w
    where w.organization_id = p_org
      and w.status = 'completed'
      and w.voided_at is null
      and w.performed_at_date between p_from and p_to
  ),
  dist as (
    select d.vehicle_id, sum(coalesce(d.trip_km, 0) + coalesce(d.deadhead_km, 0)) as km
    from public.vehicle_week_distance d
    where d.organization_id = p_org
      and d.week_start between p_from and p_to
    group by d.vehicle_id
  ),
  vehicles as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', v.id,
      'plate', coalesce(nullif(v.license_plate, ''), v.id),
      'name', trim(concat_ws(' ', v.make, v.model, v.year::text)),
      'driverId', v.current_driver_id,
      'trips', coalesce(tr.n, 0),
      'moneyIn', round(coalesce(tr.amt, 0), 2),
      'km', round(coalesce(di.km, 0), 0),
      'fuelSpend', round(coalesce(fu.amt, 0), 2),
      'litres', round(coalesce(fu.lit, 0), 1),
      'tollPasses', coalesce(tl.n, 0),
      'tollPaid', round(coalesce(tl.amt, 0), 2),
      'tollRefunded', round(coalesce(tl.refunded, 0), 2),
      'maintenance', round(coalesce(mw.amt, 0), 2),
      'jobs', coalesce(mw.n, 0),
      'offRoadDays', coalesce(mw.off_days, 0)
    ) order by coalesce(tr.amt, 0) desc, v.id), '[]'::jsonb) as j
    from veh v
    left join (select vehicle_id, count(*) n, sum(amount) amt from trip group by 1) tr on tr.vehicle_id = v.id
    left join dist di on di.vehicle_id = v.id
    left join (select vehicle_id, sum(amount) amt, sum(liters) lit from fuel group by 1) fu on fu.vehicle_id = v.id
    left join (select vehicle_id, count(*) n, sum(amount) amt,
                 sum(amount) filter (where resolution = 'refunded') refunded
               from toll group by 1) tl on tl.vehicle_id = v.id
    left join (select vehicle_id, count(*) n, sum(cost) amt, sum(off_days) off_days from wo group by 1) mw
      on mw.vehicle_id = v.id
  ),
  drv_ids as (
    select driver_id from trip where driver_id is not null
    union select p.driver_id::text from public.driver_financial_periods p
      where p.organization_id::text = p_org and p.period_anchor between p_from and p_to
  ),
  drivers as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.driver_id,
      'name', coalesce(nullif(d.name, ''), 'Driver'),
      'vehicleId', coalesce(d.assigned_vehicle_id, tv.vehicle_id),
      'trips', coalesce(tr.n, 0),
      'moneyIn', round(coalesce(tr.amt, 0), 2),
      'driverShare', round(coalesce(pp.driver_share, 0), 2),
      'cashHandedIn', round(coalesce(pp.cash_returned, 0), 2),
      'stillOwed', round(coalesce(pp.held, 0), 2),
      'fuel', round(coalesce(pp.fuel, 0), 2),
      'tolls', round(coalesce(pp.tolls, 0), 2),
      'weeksSettled', coalesce(pp.settled, 0),
      'weeks', coalesce(pp.n, 0)
    ) order by coalesce(tr.amt, 0) desc, i.driver_id), '[]'::jsonb) as j
    from drv_ids i
    left join fleet.drivers d on d.id = i.driver_id and d.organization_id = p_org
    left join (select driver_id, count(*) n, sum(amount) amt from trip group by 1) tr on tr.driver_id = i.driver_id
    left join (
      select distinct on (driver_id) driver_id, vehicle_id
      from trip where vehicle_id is not null
      order by driver_id, date desc
    ) tv on tv.driver_id = i.driver_id
    left join (
      select p.driver_id::text as driver_id,
        count(*) n,
        sum(coalesce(p.driver_share, 0)) driver_share,
        sum(coalesce(p.cash_returned, 0)) cash_returned,
        sum(greatest(0, coalesce(p.cash_still_held, 0))) held,
        sum(coalesce(p.fuel_driver_spend, 0) + coalesce(p.fuel_gas_card_spend, 0)) fuel,
        sum(coalesce(p.toll_spend, 0)) tolls,
        count(*) filter (where lower(coalesce(p.settlement_status, '')) in ('settled', 'paid', 'closed')) settled
      from public.driver_financial_periods p
      where p.organization_id::text = p_org
        and p.period_anchor between p_from and p_to
      group by 1
    ) pp on pp.driver_id = i.driver_id
  ),
  driver_weeks as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'weekStart', wk, 'driverId', driver_id, 'moneyIn', round(amt, 2)
    ) order by wk, driver_id), '[]'::jsonb) as j
    from (
      select date_trunc('week', date)::date wk, driver_id, sum(amount) amt
      from trip where driver_id is not null group by 1, 2
    ) x
  ),
  fuel_weeks as (
    select
      count(*) as weeks,
      count(*) filter (where status = 'locked') as locked,
      coalesce(sum(total_spend), 0) as total_spend,
      coalesce(sum(gas_card_spend), 0) as gas_card,
      coalesce(sum(cash_from_earnings), 0) as cash,
      coalesce(sum(company_share), 0) as company_share,
      coalesce(sum(driver_share), 0) as driver_share
    from public.fuel_reconciliation_period r
    where r.org_id::text = p_org
      and r.week_start between p_from and p_to
      and (p_service_line is null or coalesce(r.service_line, 'rideshare') = p_service_line)
  ),
  fuel_out as (
    select jsonb_build_object(
      'sealedWeeks', fw.weeks,
      'lockedWeeks', fw.locked,
      'totalSpend', round(fw.total_spend, 2),
      'gasCard', round(fw.gas_card, 2),
      'cash', round(fw.cash, 2),
      'companyShare', round(fw.company_share, 2),
      'driverShare', round(fw.driver_share, 2),
      'loggedSpend', round((select coalesce(sum(amount), 0) from fuel), 2),
      'litres', round((select coalesce(sum(liters), 0) from fuel), 1),
      'fills', (select count(*) from fuel where amount > 0 or liters > 0),
      -- How the logged fuel was paid (adds up to loggedSpend).
      'byPayment', jsonb_build_object(
        'gasCard', round((select coalesce(sum(amount), 0) from fuel where payment_source = 'Gas_Card'), 2),
        'driverPaid', round((select coalesce(sum(amount), 0) from fuel where payment_source = 'Personal'), 2),
        'cash', round((select coalesce(sum(amount), 0) from fuel
          where coalesce(payment_source, '') not in ('Gas_Card', 'Personal')), 2)
      )
    ) as j
    from fuel_weeks fw
  ),
  toll_out as (
    select jsonb_build_object(
      'passes', (select count(*) from toll),
      'paid', round((select coalesce(sum(amount), 0) from toll), 2),
      'refunded', round((select coalesce(sum(amount) filter (where resolution = 'refunded'), 0) from toll), 2),
      'weeks', coalesce((
        select jsonb_agg(jsonb_build_object('weekStart', wk, 'paid', round(paid, 2), 'refunded', round(refunded, 2))
          order by wk)
        from (
          select date_trunc('week', date)::date wk, sum(amount) paid,
            coalesce(sum(amount) filter (where resolution = 'refunded'), 0) refunded
          from toll group by 1
        ) w
      ), '[]'::jsonb)
    ) as j
  ),
  maint_types as (
    select coalesce(jsonb_agg(jsonb_build_object('name', name, 'amount', round(amt, 2)) order by amt desc), '[]'::jsonb) as j
    from (
      select coalesce(nullif(l.system_name, ''), nullif(l.component_name, ''), 'Other') as name,
        sum(coalesce(l.line_total, 0)) amt
      from public.maintenance_work_order_lines l
      join wo on wo.id = l.work_order_id
      where l.voided_at is null and coalesce(l.declined, false) = false
      group by 1
      having sum(coalesce(l.line_total, 0)) > 0
    ) t
  ),
  maint_jobs as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', wo.id,
      'date', wo.performed_at_date,
      'vehicleId', wo.vehicle_id,
      'title', coalesce((
        select string_agg(distinct coalesce(nullif(l.component_name, ''), l.system_name), ', ')
        from public.maintenance_work_order_lines l
        where l.work_order_id = wo.id and l.voided_at is null and coalesce(l.declined, false) = false
      ), 'Service'),
      'cost', round(wo.cost, 2),
      'offRoadDays', wo.off_days
    ) order by wo.performed_at_date, wo.id), '[]'::jsonb) as j
    from (select * from wo order by performed_at_date desc limit 60) wo
  ),
  maint_due as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'vehicleId', d.vehicle_id,
      'name', d.category_name,
      'status', d.due_status,
      'nextDueDate', d.next_due_date,
      'daysOverdue', d.days_overdue,
      'kmOverdue', d.km_overdue,
      'kmLeft', case when d.next_due_km is not null and d.current_odometer is not null
        then round(d.next_due_km - d.current_odometer) end
    ) order by (d.due_status = 'overdue') desc, d.next_due_date nulls last), '[]'::jsonb) as j
    from (
      select * from fleet.maintenance_due_v
      where organization_id = p_org
        and due_status in ('overdue', 'due', 'due_soon', 'soon')
      order by (due_status = 'overdue') desc, next_due_date nulls last
      limit 20
    ) d
  )
  select jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'vehicles', (select j from vehicles),
    'drivers', (select j from drivers),
    'driverWeeks', (select j from driver_weeks),
    'fuel', (select j from fuel_out),
    'tolls', (select j from toll_out),
    'maintenance', jsonb_build_object(
      'spend', round((select coalesce(sum(cost), 0) from wo), 2),
      'jobsDone', (select count(*) from wo),
      'offRoadDays', (select coalesce(sum(off_days), 0) from wo),
      'byType', (select j from maint_types),
      'jobs', (select j from maint_jobs),
      'due', (select j from maint_due),
      'overdueNow', (select count(*) from fleet.maintenance_due_v
                     where organization_id = p_org and due_status = 'overdue')
    )
  ) into v_out;

  return v_out;
end;
$function$;

revoke all on function public.svc_fleet_report_ops(text, date, date, text) from public, anon, authenticated;
grant execute on function public.svc_fleet_report_ops(text, date, date, text) to service_role;

-- Scheduled report emails.
create table if not exists public.fleet_report_schedules (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null,
  name text not null,
  frequency text not null check (frequency in ('weekly', 'monthly', 'quarterly', 'once')),
  -- weekly: 1 = Monday … 7 = Sunday; monthly/quarterly: day of month 1–28; once: null.
  send_day int,
  send_date date,
  send_time time not null default '07:00',
  timezone text not null default 'America/Jamaica',
  covers text not null default 'previous' check (covers in ('previous', 'year_to_date')),
  tabs text[] not null default array['business']::text[],
  recipients text[] not null default array[]::text[],
  paused boolean not null default false,
  last_sent_at timestamptz,
  last_status text,
  last_error text,
  next_run_at timestamptz,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists fleet_report_schedules_org_idx on public.fleet_report_schedules (organization_id);
create index if not exists fleet_report_schedules_due_idx on public.fleet_report_schedules (next_run_at) where not paused;

alter table public.fleet_report_schedules enable row level security;
revoke all on table public.fleet_report_schedules from anon, authenticated;
grant select, insert, update, delete on table public.fleet_report_schedules to service_role;

-- Cron: every 15 minutes, send the report emails that are due.
create or replace function private.invoke_fleet_report_schedules()
returns bigint
language plpgsql
security definer
set search_path to 'private', 'public', 'net'
as $function$
declare
  secret text;
  req_id bigint;
begin
  if not exists (
    select 1 from public.fleet_report_schedules
    where not paused and next_run_at is not null and next_run_at <= now()
  ) then
    return null;
  end if;

  select value into secret from private.fleet_ops_secrets where name = 'fleet_cron_secret';
  if secret is null or length(secret) < 8 then
    raise exception 'fleet_cron_secret missing';
  end if;

  select net.http_post(
    url := private.maintenance_manual_functions_url('fleet-ops/reports/schedules/run'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Fleet-Cron-Secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) into req_id;

  return req_id;
end;
$function$;

alter function private.invoke_fleet_report_schedules() owner to postgres;
revoke all on function private.invoke_fleet_report_schedules() from public, anon, authenticated, service_role;
grant execute on function private.invoke_fleet_report_schedules() to postgres;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'fleet-report-schedules') then
      perform cron.unschedule('fleet-report-schedules');
    end if;
    perform cron.schedule('fleet-report-schedules', '*/15 * * * *', 'select private.invoke_fleet_report_schedules();');
  end if;
end;
$$;

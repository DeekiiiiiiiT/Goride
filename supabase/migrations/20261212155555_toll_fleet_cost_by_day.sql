-- What tolls really cost the company, per day. One rule for every screen.
--
-- Old toll system (tolls dated before the company's first new-system toll week):
--   the same recovery was written twice (a "not a fleet loss" offset AND an Uber
--   trip reimbursement or a driver charge), so adding the rows up counted it twice
--   and showed negative toll spend. Here each toll is counted once:
--     cost = toll − min(toll, max(net offsets, net driver charges)).
--   Uber trip reimbursement rows are not added on top (the offset already says so).
-- New toll system: the company's toll expense account (only tolls the company decided to bear).
--
-- Reads one company and one date range; the database adds up (Disk IO rules).

create or replace function ledger.toll_fleet_cost_by_day(p_org uuid, p_from date, p_to date)
returns table(day date, cost_minor bigint)
language sql
stable
security definer
set search_path to ''
as $function$
  with
  v2 as (
    select coalesce(min(c.week_key)::date, 'infinity'::date) as start_day
    from toll.charges c
    where c.organization_id = p_org
  ),
  tolls as (
    select e.reference_id as rid,
           min((e.effective_at at time zone 'America/Jamaica')::date) as day,
           sum(e.amount_minor)::bigint as amt
    from ledger.entries e
    where e.organization_id = p_org
      and e.entry_type = 'toll_charge'
      and e.effective_at >= (p_from::timestamp at time zone 'America/Jamaica') - interval '1 day'
      and e.effective_at < ((p_to + 1)::timestamp at time zone 'America/Jamaica') + interval '1 day'
    group by e.reference_id
  ),
  old_tolls as (
    select t.* from tolls t, v2
    where t.day between p_from and p_to and t.day < v2.start_day
  ),
  rec as (
    select e.reference_id as rid,
      sum(case when e.entry_type = 'toll_charge_offset' and e.metadata->>'direction' = 'inflow' then e.amount_minor
               when e.entry_type = 'toll_charge_offset' and e.metadata->>'direction' = 'outflow' then -e.amount_minor
               else 0 end) as offs,
      sum(case when e.entry_type = 'toll_charged_to_driver' then e.amount_minor
               when e.entry_type = 'toll_charge_reversed' then -e.amount_minor
               else 0 end) as drv
    from ledger.entries e
    where e.organization_id = p_org
      and e.reference_id in (select rid from old_tolls)
      and (e.entry_type = 'toll_charge_offset'
           or (e.entry_type in ('toll_charged_to_driver', 'toll_charge_reversed') and e.reference_type = 'toll_resolution'))
    group by e.reference_id
  ),
  old_cost as (
    select o.day,
           (o.amt - least(o.amt, greatest(0, coalesce(r.offs, 0), coalesce(r.drv, 0))))::bigint as cost
    from old_tolls o left join rec r on r.rid = o.rid
  ),
  acct as (
    select a.id from ledger.accounts a
    where a.organization_id = p_org and a.account_key = 'org:' || p_org::text || ':toll:expense'
  ),
  new_cost as (
    select (e.effective_at at time zone 'America/Jamaica')::date as day,
           (case when e.debit_account_id = (select id from acct) then e.amount_minor else -e.amount_minor end)::bigint as cost
    from ledger.entries e
    where e.organization_id = p_org
      and (e.debit_account_id = (select id from acct) or e.credit_account_id = (select id from acct))
      and e.effective_at >= (p_from::timestamp at time zone 'America/Jamaica')
      and e.effective_at < ((p_to + 1)::timestamp at time zone 'America/Jamaica')
  )
  select x.day, sum(x.cost)::bigint
  from (select * from old_cost union all select * from new_cost) x
  group by x.day
  having sum(x.cost) <> 0
  order by x.day;
$function$;

revoke all on function ledger.toll_fleet_cost_by_day(uuid, date, date) from public, anon, authenticated;
grant execute on function ledger.toll_fleet_cost_by_day(uuid, date, date) to service_role;

-- Screen wrapper: signed-in user's own company only, finance view required.
create or replace function public.fleet_toll_cost_by_day(p_from date, p_to date)
returns table(day date, cost_minor bigint)
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_company uuid := toll_read.current_company();
begin
  if v_company is null or auth.uid() is null then
    raise exception using message = 'NO_COMPANY', detail = '{}', errcode = 'P0001';
  end if;
  if not toll_system.user_can_view_tolls(auth.uid(), v_company) then
    raise exception using message = 'FORBIDDEN', detail = '{"permission":"finance.view"}', errcode = 'P0001';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception using message = 'BAD_RANGE', detail = '{}', errcode = 'P0001';
  end if;
  return query select * from ledger.toll_fleet_cost_by_day(v_company, p_from, p_to);
end;
$function$;

revoke all on function public.fleet_toll_cost_by_day(date, date) from public, anon, authenticated, service_role;
grant execute on function public.fleet_toll_cost_by_day(date, date) to authenticated, service_role;

-- Server wrapper (Fleet server uses the service key; same shape as public.ledger_range_summary).
create or replace function public.ledger_toll_fleet_cost_by_day(p_org uuid, p_from date, p_to date)
returns table(day date, cost_minor bigint)
language sql
stable
security definer
set search_path to ''
as $function$
  select * from ledger.toll_fleet_cost_by_day(p_org, p_from, p_to);
$function$;

revoke all on function public.ledger_toll_fleet_cost_by_day(uuid, date, date) from public, anon, authenticated;
grant execute on function public.ledger_toll_fleet_cost_by_day(uuid, date, date) to service_role;

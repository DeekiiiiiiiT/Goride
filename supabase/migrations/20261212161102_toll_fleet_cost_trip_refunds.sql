-- Toll fleet cost: also count Uber's trip toll refunds.
--
-- In the old toll system, when a toll was matched to an Uber trip, Uber's refund was
-- written against the TRIP (toll_reimbursement / a cash_wash offset, reference = trip),
-- and only the difference was charged to the driver against the toll (e.g. J$380 toll,
-- Uber paid J$370, driver charged J$10). Counting only rows on the toll left J$370 as a
-- fleet cost that the company never carried.
--
-- Per toll (old system):
--   covered on the toll  = max(net offsets on the toll, net driver charges on the toll)
--   still open           = toll − covered (not below 0)
--   trip refund          = max(Uber refunds on its trip, net offsets on its trip), shared
--                          across that trip's tolls in time order
--   cost                 = still open − trip refund share (not below 0)
-- Trip link: fleet.toll_ledger.trip_id, else the tripId on the toll's driver charge.
-- New toll system: unchanged (company toll expense account).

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
           min(e.effective_at) as at,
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
               else 0 end) as drv,
      max(case when e.reference_type = 'toll_resolution' then e.metadata->>'tripId' end) as drv_trip
    from ledger.entries e
    where e.organization_id = p_org
      and e.reference_id in (select rid from old_tolls)
      and (e.entry_type = 'toll_charge_offset'
           or (e.entry_type in ('toll_charged_to_driver', 'toll_charge_reversed') and e.reference_type = 'toll_resolution'))
    group by e.reference_id
  ),
  base as (
    select o.rid, o.at, o.day,
           greatest(0, o.amt - greatest(0, coalesce(r.offs, 0), coalesce(r.drv, 0)))::bigint as open_amt,
           coalesce(nullif(tl.trip_id, ''), r.drv_trip) as trip
    from old_tolls o
    left join rec r on r.rid = o.rid
    left join fleet.toll_ledger tl on tl.id = o.rid and tl.organization_id = p_org::text
  ),
  trip_refund as (
    select x.trip,
      greatest(
        coalesce(sum(case when e.entry_type = 'toll_reimbursement' then e.amount_minor else 0 end), 0),
        coalesce(sum(case when e.entry_type = 'toll_charge_offset' and e.metadata->>'direction' = 'inflow' then e.amount_minor
                          when e.entry_type = 'toll_charge_offset' and e.metadata->>'direction' = 'outflow' then -e.amount_minor
                          else 0 end), 0)
      )::bigint as refund
    from (select distinct b.trip from base b where b.trip is not null and b.open_amt > 0) x
    join ledger.entries e
      on e.organization_id = p_org
     and e.reference_type = 'trip'
     and e.reference_id = x.trip
     and e.entry_type in ('toll_reimbursement', 'toll_charge_offset')
    group by x.trip
  ),
  alloc as (
    select b.day, b.open_amt,
           coalesce(t.refund, 0) as refund,
           coalesce(sum(b.open_amt) over (partition by b.trip order by b.at, b.rid
                                          rows between unbounded preceding and 1 preceding), 0) as open_before
    from base b left join trip_refund t on t.trip = b.trip
  ),
  old_cost as (
    select a.day,
           greatest(0, a.open_amt - greatest(0, least(a.open_amt, a.refund - a.open_before)))::bigint as cost
    from alloc a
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
  from (select day, cost from old_cost union all select day, cost from new_cost) x
  group by x.day
  having sum(x.cost) <> 0
  order by x.day;
$function$;

revoke all on function ledger.toll_fleet_cost_by_day(uuid, date, date) from public, anon, authenticated;
grant execute on function ledger.toll_fleet_cost_by_day(uuid, date, date) to service_role;

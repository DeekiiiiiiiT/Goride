-- Fuel fills: Roam names the station only when it is sure.
-- 1. fleet.fill_gps: a phone fill's location readings, kept apart from the fill. Server only. After
--    30 days the readings and the person go; the one spot they agreed on stays.
-- 2. Good fills confirm a pin where it already is. A pin never moves by itself.
-- 3. Several good fills on different days, at one spot with no station, open one Station check.

create table if not exists fleet.fill_gps (
  capture_id uuid primary key,
  ref_id text not null,
  organization_id text,
  user_id uuid,
  filled_on date not null,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  accuracy_m double precision,
  why text,
  readings jsonb,
  photo_key text,
  created_at timestamptz not null default now(),
  constraint fill_gps_spot_or_why check ((lat is not null and lng is not null) <> (why is not null))
);
create index if not exists fill_gps_filled_on_idx on fleet.fill_gps (filled_on);
create index if not exists fill_gps_user_idx on fleet.fill_gps (user_id);
alter table fleet.fill_gps enable row level security;
revoke all on table fleet.fill_gps from public, anon, authenticated;
comment on table fleet.fill_gps is 'Location readings of a phone fuel fill. Server only. readings and user_id are cleared after 30 days.';

-- The fleet schema is not open to the API, so the server goes through these two.
create or replace function public.fleet_keep_fill_gps(p jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into fleet.fill_gps (capture_id, ref_id, organization_id, user_id, filled_on, lat, lng, accuracy_m, why, readings, photo_key)
  select r.capture_id, r.ref_id, r.organization_id, r.user_id, r.filled_on, r.lat, r.lng, r.accuracy_m, r.why, r.readings, r.photo_key
  from jsonb_populate_record(null::fleet.fill_gps, p) r
  on conflict (capture_id) do nothing;
$$;
revoke all on function public.fleet_keep_fill_gps(jsonb) from public, anon, authenticated;
grant execute on function public.fleet_keep_fill_gps(jsonb) to service_role;

-- A person deleting their account.
create or replace function public.fleet_forget_fill_gps(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from fleet.fill_gps where user_id = p_user;
$$;
revoke all on function public.fleet_forget_fill_gps(uuid) from public, anon, authenticated;
grant execute on function public.fleet_forget_fill_gps(uuid) to service_role;

-- Every good fill of the last year and the station it was at. A fill with no station on it counts for
-- the one verified station within 75 m (that is how an unchecked pin gets checked). Money, company,
-- driver and car are never returned.
create or replace function places.good_fill_points()
returns table (station_id text, day date, lat double precision, lng double precision, strong boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with raw as (
    select e.id, e.date as d, e.payload_json as p from fleet.fuel_entries e where e.date >= current_date - 365
    union all
    select t.id, t.date, t.payload_json from fleet.transactions t
    where t.date >= current_date - 365 and t.category in ('Fuel', 'Fuel Reimbursement')
  ), matched as (
    select
      coalesce(lower(nullif(r.p->'metadata'->>'captureId', '')), nullif(r.p->>'transactionId', ''), r.id) as key,
      coalesce(nullif(r.p->>'matchedStationId', ''), nullif(r.p->'metadata'->>'matchedStationId', '')) as sid,
      r.d,
      r.p->'metadata'->'locationMetadata' as l
    from raw r
    where not coalesce(r.p->'metadata' ? 'stationCheck', false)
      and jsonb_typeof(r.p->'metadata'->'locationMetadata'->'lat') = 'number'
      and jsonb_typeof(r.p->'metadata'->'locationMetadata'->'lng') = 'number'
      and jsonb_typeof(r.p->'metadata'->'locationMetadata'->'accuracy') = 'number'
  ), old as (
    select m.key, m.sid, m.d, (m.l->>'lat')::double precision as la, (m.l->>'lng')::double precision as ln,
      x.e is null or coalesce(x.s->>'agree', '0') ~ '^([5-9]|[1-9][0-9]+)$' as strong
    from matched m
    cross join lateral (select m.l->'evidence' as e, m.l->'evidence'->(m.l->'evidence'->>'wanted') as s) x
    where m.sid is not null
      and (m.l->>'accuracy')::double precision between 0.1 and 25
      and coalesce(m.l->>'mock', 'false') <> 'true'
      and (
        x.e is null
        or (x.s is not null and coalesce(x.s->>'moving', 'false') <> 'true' and coalesce(x.s->>'agree', '0') ~ '^([2-9]|[1-9][0-9]+)$')
      )
      and abs((m.l->>'lat')::double precision) <= 90 and abs((m.l->>'lng')::double precision) <= 180
  ), sure as (
    select g.capture_id::text as key, n.ids[1] as sid, g.filled_on as d, g.lat as la, g.lng as ln, true as strong
    from fleet.fill_gps g
    cross join lateral (
      select array_agg(q.id order by q.m) as ids, array_agg(q.m order by q.m) as ms
      from (
        select p.id, public.st_distance(p.geog, public.st_setsrid(public.st_makepoint(g.lng, g.lat), 4326)::public.geography) as m
        from places.place p
        join places.place_type y on y.slug = p.place_type and y.match_profile = 'fuel'
        where p.status = 'verified'
          and public.st_dwithin(p.geog, public.st_setsrid(public.st_makepoint(g.lng, g.lat), 4326)::public.geography, 100)
        order by 2
        limit 2
      ) q
    ) n
    where g.lat is not null and g.filled_on >= current_date - 365
      and n.ms[1] <= 75 and (n.ms[2] is null or n.ms[2] - n.ms[1] >= 25)
  ), one as (
    -- The same fill sits in up to three places (cash record, fuel log, readings): count it once.
    select distinct on (a.key) a.sid, a.d, a.la, a.ln, a.strong
    from (select * from sure union all select * from old) a
    order by a.key, a.strong desc
  )
  select o.sid, o.d, o.la, o.ln, o.strong
  from one o
  join places.place p on p.id = o.sid
  where public.st_dwithin(p.geog, public.st_setsrid(public.st_makepoint(o.ln, o.la), 4326)::public.geography, 300);
$$;
revoke all on function places.good_fill_points() from public, anon, authenticated;
grant execute on function places.good_fill_points() to service_role;

-- The middle of each station's good fills, when they agree. p_strong: only fills with enough readings.
create or replace function places.good_fill_middles(p_strong boolean, p_days int)
returns table (station_id text, lat double precision, lng double precision, fills int, days int, spread_m int)
language sql
stable
security definer
set search_path = ''
as $$
  with g as materialized (
    select * from places.good_fill_points() x where x.strong or not p_strong
  ), mid as (
    select g.station_id as sid, count(*)::int as n, count(distinct g.day)::int as nd,
      percentile_cont(0.5) within group (order by g.lat) as mla,
      percentile_cont(0.5) within group (order by g.lng) as mln
    from g group by g.station_id
  )
  select m.sid, m.mla, m.mln, m.n, m.nd, round(s.sp)::int
  from mid m
  cross join lateral (
    select percentile_cont(0.5) within group (order by public.st_distance(
      public.st_setsrid(public.st_makepoint(g.lng, g.lat), 4326)::public.geography,
      public.st_setsrid(public.st_makepoint(m.mln, m.mla), 4326)::public.geography
    )) as sp
    from g where g.station_id = m.sid
  ) s
  where m.nd >= p_days and s.sp <= 30;
$$;
revoke all on function places.good_fill_middles(boolean, int) from public, anon, authenticated;
grant execute on function places.good_fill_middles(boolean, int) to service_role;

-- Dominion's "Pins to check": now also reads cash fills, and fills with no station on them.
create or replace function public.fleet_station_pin_suggestions()
returns table (station_id text, lat double precision, lng double precision, fills int, days int, spread_m int)
language sql
stable
security definer
set search_path = ''
as $$
  select * from places.good_fill_middles(false, 3);
$$;
revoke all on function public.fleet_station_pin_suggestions() from public, anon, authenticated;
grant execute on function public.fleet_station_pin_suggestions() to service_role;

-- A verified station's pin is right where it is: 10 or more good fills on 10 or more days, and their
-- middle within 30 m of it. The change log records why.
create or replace function places.confirm_pins_in_place()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n int := 0;
begin
  perform set_config('app.actor', 'system', true);
  for r in
    select p.id, m.fills, m.days
    from places.good_fill_middles(true, 10) m
    join places.place p on p.id = m.station_id
    where m.fills >= 10 and p.status = 'verified' and p.pin_state = 'unchecked'
      and public.st_dwithin(p.geog, public.st_setsrid(public.st_makepoint(m.lng, m.lat), 4326)::public.geography, 30)
  loop
    perform set_config('app.reason', format('Pin confirmed where it is: %s good fills on %s days', r.fills, r.days), true);
    update places.place set pin_state = 'confirmed', updated_at = now() where id = r.id and pin_state = 'unchecked';
    n := n + 1;
  end loop;
  perform set_config('app.actor', '', true);
  perform set_config('app.reason', '', true);
  return n;
end;
$$;
revoke all on function places.confirm_pins_in_place() from public, anon, authenticated;
grant execute on function places.confirm_pins_in_place() to service_role;

-- A likely new station: 3 or more good fills on 3 or more days within about 25 m of each other, and
-- no verified station within 75 m. One check per spot; a spot a person already answered is left alone
-- ('system' closed the old one-fill checks below, which answered nothing).
create or replace function places.open_new_station_checks()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_spot public.geography;
  v_place text;
  v_status text;
  n int := 0;
begin
  for r in
    with pts as (
      select g.*, public.st_clusterdbscan(
        public.st_transform(public.st_setsrid(public.st_makepoint(g.lng, g.lat), 4326), 3857), 26, 3
      ) over () as c
      from fleet.fill_gps g
      where g.lat is not null and g.filled_on >= current_date - 180
    )
    select
      percentile_cont(0.5) within group (order by pts.lat) as lat,
      percentile_cont(0.5) within group (order by pts.lng) as lng,
      percentile_cont(0.5) within group (order by pts.accuracy_m) as acc,
      (array_agg(pts.ref_id order by pts.created_at desc))[1] as ref_id,
      (array_agg(pts.organization_id order by pts.created_at desc))[1] as org,
      (array_agg(pts.photo_key order by pts.created_at desc))[1] as photo_key
    from pts
    where pts.c is not null
    group by pts.c
    having count(distinct pts.filled_on) >= 3
  loop
    v_spot := public.st_setsrid(public.st_makepoint(r.lng, r.lat), 4326)::public.geography;
    v_place := null;
    v_status := null;
    select p.id, p.status into v_place, v_status
    from places.place p
    join places.place_type y on y.slug = p.place_type and y.match_profile = 'fuel'
    where p.status in ('verified', 'pending', 'learnt') and public.st_dwithin(p.geog, v_spot, 75)
    order by (p.status = 'verified') desc, public.st_distance(p.geog, v_spot)
    limit 1;
    continue when v_status = 'verified';
    continue when exists (
      select 1 from places.station_check k
      where k.status = 'closed' and k.resolution <> 'withdrawn' and k.resolved_by is distinct from 'system'
        and k.gps_doubt is null and k.lat is not null
        and public.st_dwithin(public.st_setsrid(public.st_makepoint(k.lng, k.lat), 4326)::public.geography, v_spot, 50)
    );
    -- The same spot still open from an earlier day: nothing new to ask.
    continue when v_place is null and exists (
      select 1 from places.station_check k
      where k.status = 'open' and k.place_id is null and k.lat is not null
        and public.st_dwithin(public.st_setsrid(public.st_makepoint(k.lng, k.lat), 4326)::public.geography, v_spot, 50)
    );
    perform places.open_or_join_station_check(
      'fleet_fill', r.ref_id, r.org, r.lat, r.lng, round(r.acc::numeric, 1), v_place,
      case when v_place is null then 'no_station' else 'pending_station' end, r.photo_key
    );
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function places.open_new_station_checks() from public, anon, authenticated;
grant execute on function places.open_new_station_checks() to service_role;

create or replace function fleet.fill_gps_tidy()
returns int
language sql
security definer
set search_path = ''
as $$
  with gone as (
    update fleet.fill_gps set readings = null, user_id = null
    where created_at < now() - interval '30 days' and (readings is not null or user_id is not null)
    returning 1
  )
  select count(*)::int from gone;
$$;
revoke all on function fleet.fill_gps_tidy() from public, anon, authenticated;
grant execute on function fleet.fill_gps_tidy() to service_role;

select cron.schedule('fill-gps-tidy', '20 8 * * *', 'select fleet.fill_gps_tidy()');
select cron.schedule('fuel-pins-confirm', '25 8 * * *', 'select places.confirm_pins_in_place()');
select cron.schedule('fuel-new-station-checks', '35 8 * * *', 'select places.open_new_station_checks()');

select places.confirm_pins_in_place();

-- One fill's location no longer holds the fill or asks about a station: open checks that are only
-- that close, and their fills go back to the company for a normal approval.
do $$
declare
  k uuid;
begin
  for k in
    select c.id from places.station_check c
    where c.status = 'open' and c.place_id is null
      and not exists (select 1 from places.station_check_item i where i.check_id = c.id and i.source <> 'fleet_fill')
  loop
    perform places.resolve_station_check(k, 'not_a_station', null, 'One fill''s location is not enough to find a station', 'system');
  end loop;
end;
$$;

notify pgrst, 'reload schema';

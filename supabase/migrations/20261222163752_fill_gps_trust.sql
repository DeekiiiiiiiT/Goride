-- Fuel fills: a location Roam can't trust, and pins suggested from good fills.
-- 1. A Station check records why the phone's location can't be trusted. Such a fill always gets its
--    own check: its spot may be wrong, so it never joins another fill's check and none joins it.
-- 2. Good fills suggest where a station's pumps really are (a person in Dominion saves the pin).

alter table places.station_check add column if not exists gps_doubt text;
alter table places.station_check drop constraint if exists station_check_gps_doubt_check;
alter table places.station_check add constraint station_check_gps_doubt_check
  check (gps_doubt in ('mock','no_reading','moving','apart','weak','single'));

drop function if exists places.open_or_join_station_check(text, text, text, double precision, double precision, numeric, text, text, text, boolean);
create or replace function places.open_or_join_station_check(
  p_source text,
  p_ref_id text,
  p_organization_id text,
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m numeric,
  p_place_id text,
  p_why text,
  p_photo_key text default null,
  p_hand_review boolean default false,
  p_gps_doubt text default null
)
returns uuid
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
declare
  v_check uuid;
  v_dist double precision;
  v_spot public.geography;
  v_item uuid;
begin
  if nullif(btrim(p_ref_id), '') is null then
    raise exception 'ref_id is required';
  end if;

  -- Already in an open check: stay there. In a closed one (held again later, e.g. its station stopped
  -- being verified): the item moves to an open check below and gets a fresh release.
  select i.id, i.check_id into v_item, v_check
  from places.station_check_item i
  join places.station_check c on c.id = i.check_id
  where i.source = p_source and i.ref_id = p_ref_id;
  if v_item is not null then
    if exists (select 1 from places.station_check where id = v_check and status = 'open') then
      return v_check;
    end if;
    v_check := null;
  end if;

  -- One writer at a time, so two fills at the same spot make one check (R2.10).
  perform pg_advisory_xact_lock(hashtext('places.station_check'));

  if p_place_id is not null then
    select id into v_check from places.station_check where status = 'open' and place_id = p_place_id;
  elsif p_gps_doubt is null and p_lat is not null and p_lng is not null then
    v_spot := public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography;
    select c.id, public.st_distance(public.st_setsrid(public.st_makepoint(c.lng, c.lat), 4326)::public.geography, v_spot)
      into v_check, v_dist
    from places.station_check c
    where c.status = 'open' and c.place_id is null and c.lat is not null and c.gps_doubt is null
      and public.st_dwithin(public.st_setsrid(public.st_makepoint(c.lng, c.lat), 4326)::public.geography, v_spot, 150)
      and public.st_distance(public.st_setsrid(public.st_makepoint(c.lng, c.lat), 4326)::public.geography, v_spot) < 150
    order by 2
    limit 1;
  end if;

  if v_check is null then
    insert into places.station_check (why, place_id, lat, lng, accuracy_m, gps_doubt)
    values (
      coalesce(p_why, case when p_lat is null then 'gps_unclear' else 'no_station' end),
      p_place_id, p_lat, p_lng, p_accuracy_m, p_gps_doubt
    )
    returning id into v_check;
  else
    update places.station_check set
      last_seen = now(),
      spread_m = greatest(spread_m, coalesce(round(v_dist)::int, 0))
    where id = v_check;
  end if;

  if v_item is not null then
    delete from places.station_check_release where item_id = v_item;
    update places.station_check_item set
      check_id = v_check, organization_id = p_organization_id, photo_key = p_photo_key,
      lat = p_lat, lng = p_lng, hand_review = coalesce(p_hand_review, false),
      released_at = null, withdrawn_at = null
    where id = v_item;
  else
    insert into places.station_check_item (check_id, source, ref_id, organization_id, photo_key, lat, lng, hand_review)
    values (v_check, p_source, p_ref_id, p_organization_id, p_photo_key, p_lat, p_lng, coalesce(p_hand_review, false));
  end if;

  return v_check;
end;
$$;

revoke all on function places.open_or_join_station_check(text, text, text, double precision, double precision, numeric, text, text, text, boolean, text) from public, anon, authenticated;
grant execute on function places.open_or_join_station_check(text, text, text, double precision, double precision, numeric, text, text, text, boolean, text) to service_role;

-- The middle of each station's good fills in the last year: sharp readings (25 m or better), within
-- 300 m of the pin, on 3 or more days, that agree with each other. Fills a person had to place
-- (metadata.stationCheck) and doubtful readings are left out. Counts and spots only: no company,
-- driver, car or amount. Service role only.
create or replace function public.fleet_station_pin_suggestions()
returns table (station_id text, lat double precision, lng double precision, fills int, days int, spread_m int)
language sql
stable
security definer
set search_path = ''
as $$
  with raw as (
    select
      coalesce(nullif(e.payload_json->>'matchedStationId', ''), nullif(e.payload_json->'metadata'->>'matchedStationId', '')) as sid,
      e.date as d,
      e.payload_json->'metadata'->'locationMetadata' as l
    from fleet.fuel_entries e
    where e.date >= current_date - 365
      and not coalesce(e.payload_json->'metadata' ? 'stationCheck', false)
      and jsonb_typeof(e.payload_json->'metadata'->'locationMetadata'->'lat') = 'number'
      and jsonb_typeof(e.payload_json->'metadata'->'locationMetadata'->'lng') = 'number'
      and jsonb_typeof(e.payload_json->'metadata'->'locationMetadata'->'accuracy') = 'number'
  ), good as (
    select r.sid, r.d, (r.l->>'lat')::double precision as la, (r.l->>'lng')::double precision as ln
    from raw r
    join places.place p on p.id = r.sid
    cross join lateral (select r.l->'evidence' as e, r.l->'evidence'->(r.l->'evidence'->>'wanted') as s) x
    where (r.l->>'accuracy')::double precision between 0.1 and 25
      and coalesce(r.l->>'mock', 'false') <> 'true'
      and (
        x.e is null
        or (x.s is not null and coalesce(x.s->>'moving', 'false') <> 'true' and coalesce(x.s->>'agree', '0') ~ '^([2-9]|[1-9][0-9]+)$')
      )
      and abs((r.l->>'lat')::double precision) <= 90 and abs((r.l->>'lng')::double precision) <= 180
      and public.st_dwithin(
        p.geog,
        public.st_setsrid(public.st_makepoint((r.l->>'lng')::double precision, (r.l->>'lat')::double precision), 4326)::public.geography,
        300
      )
  ), mid as (
    select g.sid, count(*)::int as n, count(distinct g.d)::int as nd,
      percentile_cont(0.5) within group (order by g.la) as mla,
      percentile_cont(0.5) within group (order by g.ln) as mln
    from good g group by g.sid
  ), spread as (
    select m.sid, m.n, m.nd, m.mla, m.mln,
      percentile_cont(0.5) within group (order by public.st_distance(
        public.st_setsrid(public.st_makepoint(g.ln, g.la), 4326)::public.geography,
        public.st_setsrid(public.st_makepoint(m.mln, m.mla), 4326)::public.geography
      )) as sp
    from mid m join good g on g.sid = m.sid
    where m.nd >= 3
    group by m.sid, m.n, m.nd, m.mla, m.mln
  )
  select s.sid, s.mla, s.mln, s.n, s.nd, round(s.sp)::int from spread s where s.sp <= 30;
$$;
revoke all on function public.fleet_station_pin_suggestions() from public, anon, authenticated;
grant execute on function public.fleet_station_pin_suggestions() to service_role;

notify pgrst, 'reload schema';

-- Places step 1 (docs/plans/places-architecture.md): joining two places is safe for every kind, and an old id opens the place that was kept.
-- Fill, toll and ledger rows are never rewritten: changing them would reopen settled weeks. What reads fills follows the join instead.
-- Undo: drop the three triggers, then put back the five functions below as they were. No place, link or save is lost.
set local lock_timeout = '5s';

create index if not exists place_duplicate_of on places.place (duplicate_of) where duplicate_of is not null;

-- 1. The place an id stands for now. Joins are kept one step long, so this looks once.
create or replace function places.live_id(p_id text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.duplicate_of from places.place p where p.id = p_id), p_id)
$$;

-- 2. What can't be joined. It is checked by the database, so every way of joining has the same rules.
create or replace function places.may_join() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k places.place;
begin
  if new.duplicate_of = new.id then raise exception using errcode = 'PT409', message = 'Choose two different places'; end if;
  select * into k from places.place where id = new.duplicate_of;
  if k.duplicate_of is not null or k.status = 'duplicate' then
    raise exception using errcode = 'PT409', message = 'That place was already joined to another one. Choose the one that was kept.';
  end if;
  if k.country is distinct from new.country then
    raise exception using errcode = 'PT409', message = 'These two places are in different countries';
  end if;
  -- Money points at a toll plaza by its id. It stays where it is.
  if new.place_type = 'toll_plaza' and (
      exists (select 1 from toll.charges where plaza_id = new.id) or exists (select 1 from toll.plaza_rules where plaza_id = new.id)
      or exists (select 1 from toll.plaza_rates where plaza_id = new.id) or exists (select 1 from fleet.toll_ledger where plaza_id = new.id)
      or exists (select 1 from rides.ride_toll_crossings where toll_plaza_id = new.id)) then
    raise exception using errcode = 'PT409', message = 'This toll plaza has toll records, so it has to be the one you keep';
  end if;
  -- A pin nobody has checked yet, or one already joined, can have the wrong kind. A checked place can't be two things.
  if old.status = 'verified' and k.place_type <> new.place_type and not (places.is_stand(k.place_type) and places.is_stand(new.place_type))
      and coalesce(current_setting('places.bus_move', true), '') <> '1' then
    raise exception using errcode = 'PT409', message = 'These are two different kinds of place. Change the kind of one first.';
  end if;
  return new;
end $$;

-- A joined place that is brought back is its own place again.
create or replace function places.brought_back() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.duplicate_of := null;
  return new;
end $$;

-- 3. What follows to the kept place. Stands, stops and centres have their own (keep_stand_links, keep_centre_links); names, facilities and prices are in merge_place.
create or replace function places.keep_joined_things() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update places.place set duplicate_of = new.duplicate_of where duplicate_of = new.id;
  insert into places.place_not_duplicate (place_a, place_b, reason, actor)
    select least(o.other collate "C", new.duplicate_of collate "C"), greatest(o.other collate "C", new.duplicate_of collate "C"), o.reason, o.actor
      from (select case when n.place_a = new.id then n.place_b else n.place_a end as other, n.reason, n.actor from places.place_not_duplicate n where new.id in (n.place_a, n.place_b)) o
      where o.other <> new.duplicate_of
    on conflict do nothing;
  delete from places.place_not_duplicate where new.id in (place_a, place_b);
  update fuel.refinery set place_id = new.duplicate_of where place_id = new.id;
  insert into places.jaa_not_match (place_id, site_id, decided_by, decided_at)
    select new.duplicate_of, site_id, decided_by, decided_at from places.jaa_not_match where place_id = new.id on conflict do nothing;
  delete from places.jaa_not_match where place_id = new.id;
  update explorer.place_report set place_id = new.duplicate_of where place_id = new.id;
  update explorer.bus_report set stop_place = new.duplicate_of where stop_place = new.id;
  update explorer.fuel_log set station_id = new.duplicate_of where station_id = new.id;
  insert into explorer.saved_item (user_id, kind, item_id, created_at)
    select user_id, kind, new.duplicate_of, created_at from explorer.saved_item where kind = 'place' and item_id = new.id on conflict do nothing;
  delete from explorer.saved_item where kind = 'place' and item_id = new.id;
  return null;
end $$;

drop trigger if exists place_may_join on places.place;
create trigger place_may_join before update of duplicate_of on places.place
  for each row when (new.duplicate_of is not null and new.duplicate_of is distinct from old.duplicate_of) execute function places.may_join();
drop trigger if exists place_keep_joined_things on places.place;
create trigger place_keep_joined_things after update of duplicate_of on places.place
  for each row when (new.duplicate_of is not null and new.duplicate_of is distinct from old.duplicate_of) execute function places.keep_joined_things();

drop trigger if exists place_brought_back on places.place;
create trigger place_brought_back before update of status on places.place
  for each row when (old.status = 'duplicate' and new.status <> 'duplicate' and new.duplicate_of is not distinct from old.duplicate_of) execute function places.brought_back();

-- 4. Old links and saves.
CREATE OR REPLACE FUNCTION places.plug_place(p_id text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select places.plug_row(v) || jsonb_build_object('photo', v.details ->> 'photo_key', 'photo2', v.details ->> 'photo2_key', 'park', v.details ->> 'park', 'routes', (select coalesce(jsonb_agg(places.plug_trip(l.route_id || '.' || l.way) order by b.name, l.amount, l.route_id), '[]'::jsonb)
      from places.route_stand s join places.live_way l on l.route_id = s.route_id and l.from_end = s.route_end join geo.boundaries b on b.pcode = l.to_town where s.place_id = v.id))
  from places.public_place v where v.id = places.live_id(p_id);
$function$;

CREATE OR REPLACE FUNCTION explorer.save_item(p_user uuid, p_kind text, p_item text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_kind = 'place' then p_item := places.live_id(p_item); end if;
  if p_kind = 'place' and not exists (select 1 from places.public_place where id = p_item) then return 'missing'; end if;
  if p_kind = 'route' and places.plug_trip(p_item) is null then return 'missing'; end if;
  if p_kind = 'bus' then p_item := places.plug_bus(p_item) ->> 'id'; if p_item is null then return 'missing'; end if; end if;
  perform 1 from explorer.profile where user_id = p_user for update;
  if exists (select 1 from explorer.saved_item where user_id = p_user and kind = p_kind and item_id = p_item) then return 'ok'; end if;
  if (select count(*) from explorer.saved_item where user_id = p_user) >= 200 then return 'full'; end if;
  insert into explorer.saved_item (user_id, kind, item_id) values (p_user, p_kind, p_item);
  return 'ok';
end $function$;

-- 5. A joined station's fills count for the station that was kept.
CREATE OR REPLACE FUNCTION fleet.station_fill_summary()
 RETURNS TABLE(station_id text, fill_count integer, last_fill_at text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'fleet', 'public'
AS $function$
  select
    places.live_id(station_id) as station_id,
    count(*)::int as fill_count,
    max(fill_on) as last_fill_at
  from (
    select
      coalesce(
        nullif(payload_json->>'matchedStationId', ''),
        nullif(payload_json->'metadata'->>'matchedStationId', ''),
        nullif(payload_json->'metadata'->>'bridgedStationId', '')
      ) as station_id,
      nullif(payload_json->>'date', '') as fill_on
    from fleet.fuel_entries
  ) fills
  where station_id is not null
  group by 1;
$function$;

CREATE OR REPLACE FUNCTION fleet.station_fill_weeks(p_station text, p_weeks integer DEFAULT 12)
 RETURNS TABLE(week date, fills integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'fleet', 'public'
AS $function$
  with fills as (
    select date_trunc('week', (nullif(payload_json->>'date', ''))::date)::date as week
    from fleet.fuel_entries
    where coalesce(
        nullif(payload_json->>'matchedStationId', ''),
        nullif(payload_json->'metadata'->>'matchedStationId', ''),
        nullif(payload_json->'metadata'->>'bridgedStationId', '')
      ) in (select p.id from places.place p where p_station in (p.id, p.duplicate_of) union select p_station)
      and nullif(payload_json->>'date', '') ~ '^\d{4}-\d{2}-\d{2}'
  ),
  weeks as (
    select generate_series(
      date_trunc('week', current_date)::date - (greatest(1, least(coalesce(p_weeks, 12), 104)) - 1) * 7,
      date_trunc('week', current_date)::date,
      interval '7 days'
    )::date as week
  )
  select w.week, count(f.week)::int as fills
  from weeks w
  left join fills f on f.week = w.week
  group by w.week
  order by w.week;
$function$;

CREATE OR REPLACE FUNCTION places.good_fill_points()
 RETURNS TABLE(station_id text, day date, lat double precision, lng double precision, strong boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  select p.id, o.d, o.la, o.ln, o.strong
  from one o
  join places.place j on j.id = o.sid
  join places.place p on p.id = coalesce(j.duplicate_of, j.id)
  where public.st_dwithin(p.geog, public.st_setsrid(public.st_makepoint(o.ln, o.la), 4326)::public.geography, 300);
$function$;

-- 6. Only the server.
revoke all on function places.live_id(text), places.may_join(), places.brought_back(), places.keep_joined_things() from public, anon, authenticated;
grant execute on function places.live_id(text) to service_role;
notify pgrst, 'reload schema';

-- JUTC's buses, step 1: load them, and let staff check where each stop really is (docs/plans/jutc-buses.md).
-- Nothing here is shown in Roam Plug. A stop becomes one of our places only when a person says where it is.
-- Undo: drop the places.bus_* tables and functions, geo.town_at and private.bus_origin, and put keep_stand_links back from 20261226131932.

-- 1. What we read ------------------------------------------------------------------------------------------------
create table places.bus_source (
  id text primary key check (id ~ '^[a-z_]{2,30}$'),
  country text not null references geo.country (code), name text not null, currency text not null, path text not null,
  first_stop text, -- its buses' stops are checked first
  reading jsonb, mark text, routes integer not null default 0, fares integer not null default 0, read_at timestamptz, loaded_at timestamptz, seen_at timestamptz,
  last_error text, counted_at timestamptz, -- the reading that last counted what was missing
  daily boolean not null default true, next_at timestamptz not null default now(), tries smallint not null default 0, failing_since timestamptz,
  held jsonb, held_mark text, held_why text, allowed text,
  claim uuid, claim_until timestamptz
);
comment on table places.bus_source is 'A bus company''s own page. reading = the last whole one; loaded_at behind read_at = it still has to be put in the tables; held = one that looked wrong, kept aside for the owner.';
create table places.bus_route (
  id uuid primary key default gen_random_uuid(),
  source text not null references places.bus_source (id), number text not null check (length(number) between 1 and 12), name text not null,
  kind text not null check (kind in ('city', 'express', 'premium', 'country')), loop boolean not null default false,
  state text not null default 'to_check' check (state in ('to_check', 'published', 'taken_down')),
  published_by uuid, published_at timestamptz, seen_at timestamptz not null default now(), missed smallint not null default 0, updated_at timestamptz not null default clock_timestamp()
);
create unique index bus_route_number on places.bus_route (source, lower(number)) where state <> 'taken_down';
comment on column places.bus_route.missed is 'How many whole readings in a row it was not on.';
create table places.bus_stop (
  id uuid primary key default gen_random_uuid(),
  source text not null references places.bus_source (id), key text not null, name text not null, area text, lat double precision, lng double precision,
  place_id text references places.place (id) on delete set null, own boolean not null default false,
  known_lat double precision, known_lng double precision, -- the company's pin when a person last said where it is
  alone boolean not null default false, skipped_at timestamptz, said_by uuid, said_at timestamptz, updated_at timestamptz not null default clock_timestamp(),
  unique (source, key), check ((lat is null) = (lng is null))
);
create index bus_stop_place on places.bus_stop (place_id);
comment on table places.bus_stop is 'The company''s own stop and pin. It is checked when place_id is on the public map: that is kept there and nowhere else. own = the place was made for this stop; alone = someone tapped it as wrong, so it is looked at by itself.';
create table places.bus_route_stop (
  route_id uuid not null references places.bus_route (id) on delete cascade, n smallint not null check (n > 0),
  stop_id uuid not null references places.bus_stop (id), primary key (route_id, n)
);
create index bus_route_stop_stop on places.bus_route_stop (stop_id);
create table places.bus_fare (
  id uuid primary key default gen_random_uuid(), route_id uuid not null references places.bus_route (id) on delete cascade,
  kind text not null check (kind in ('cash', 'card', 'c1', 'c2')), amount numeric(10, 2) not null check (amount > 0), currency text not null,
  came_from text not null check (came_from in ('page', 'typed')), note text, checked_on date, checked_by uuid, started_at timestamptz not null default now(), ended_at timestamptz
);
create unique index bus_fare_now on places.bus_fare (route_id, kind) where ended_at is null;
comment on column places.bus_fare.kind is 'c1 and c2 are the lower fares. Kept, and never shown until the company says who they are for.';
-- What is waiting for the owner. One row for each thing, so reading twice adds nothing. Gone when it is used, or no longer true.
create table places.bus_item (
  source text not null references places.bus_source (id), key text not null, what text not null check (what in ('fare', 'new', 'number', 'stops', 'kind', 'gone', 'moved', 'asked')),
  route_id uuid references places.bus_route (id) on delete cascade, stop_id uuid references places.bus_stop (id) on delete cascade,
  old jsonb not null default '{}', new jsonb not null default '{}', rev text not null, state text not null default 'waiting' check (state in ('waiting', 'not_now')),
  asked_by uuid, at timestamptz not null default now(), primary key (source, key)
);
create index bus_item_route on places.bus_item (route_id);
create index bus_item_stop on places.bus_item (stop_id);
comment on table places.bus_item is 'rev = what the owner saw: a yes to an older one does nothing. not_now stays put away until the page says something else. asked = staff want to move a stop people already use.';
insert into places.bus_source (id, country, name, currency, path, first_stop) select 'jutc', 'JM', 'JUTC', 'JMD', '/bus-routes-guide/', 'stop_spanish_town' where exists (select 1 from geo.country where code = 'JM');
create function private.bus_origin() returns text language sql immutable set search_path = '' as $$ select 'https://jutc.gov.jm'::text $$;

-- 2. Which town a pin is in: the community whose border it is inside -------------------------------------------------------
create function geo.town_at(p_lat double precision, p_lng double precision) returns text language sql stable security definer set search_path = '' as $$
  select b.pcode from geo.boundaries b join geo.boundary_versions v on v.id = b.current_version_id
  where b.admin_level = 3 and b.status = 'active' and b.center_lat is not null and b.center_lng is not null and public.st_covers(v.geom, public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)) order by b.pcode limit 1;
$$;

-- 3. One reading, in two short steps -------------------------------------------------------------------------------------
-- Every day at 5:40 in the morning where the company is.
create function places.bus_morning(p_source text) returns timestamptz language sql stable security definer set search_path = '' as $$
  select ((l.t::date + case when l.t::time < '05:40' then 0 else 1 end) + time '05:40') at time zone l.z from (select now() at time zone c.time_zone as t, c.time_zone as z from places.bus_source s join geo.country c on c.code = s.country where s.id = p_source) l;
$$;
-- p_now: a person asked. p_daily: the timer did, so it reads only when a day is due.
create function places.bus_start(p_source text, p_now boolean, p_daily boolean default false) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s places.bus_source; v_claim uuid := gen_random_uuid(); v_left boolean; v_soon boolean;
begin
  select * into s from places.bus_source where id = p_source for update;
  if s.id is null then raise exception using errcode = 'PT404', message = 'That page is gone'; end if;
  if s.claim_until > now() then raise exception using errcode = 'PT409', message = 'A check is already running'; end if;
  v_left := s.read_at is not null and s.loaded_at is distinct from s.read_at; v_soon := coalesce(s.seen_at > now() - interval '1 minute', false);
  -- Cut off half-way a moment ago: carry on from there.
  if p_now and v_soon and not v_left then raise exception using errcode = 'PT409', message = 'It was checked a moment ago'; end if;
  update places.bus_source set claim = v_claim, claim_until = now() + interval '2 minutes' where id = s.id;
  return jsonb_build_object('claim', v_claim, 'step', case when p_now and not v_soon then 'read' when v_left then 'load' when p_daily and s.next_at <= now() then 'read' else 'none' end,
    'origin', private.bus_origin(), 'path', s.path, 'routes', s.routes, 'fares', s.fares, 'allowed', s.allowed);
end $$;
create function places.bus_mine(p_source text, p_claim uuid) returns places.bus_source language plpgsql security definer set search_path = '' as $$
declare s places.bus_source;
begin
  select * into s from places.bus_source where id = p_source and claim = p_claim and claim_until > now() for update;
  if s.id is null then raise exception using errcode = 'PT409', message = 'That check is over'; end if;
  return s;
end $$;
-- A step that didn't work is tried again, further and further apart, then the next morning. Says whether it has run out of tries.
create function places.bus_end(p_source text, p_claim uuid, p_error text) returns boolean language sql security definer set search_path = '' as $$
  update places.bus_source set claim = null, claim_until = null, last_error = case when p_error is null then last_error else left(p_error, 200) end,
    tries = case when p_error is null then case when last_error is null then 0 else tries end when tries >= 4 then 0 else tries + 1 end, failing_since = case when p_error is not null and tries >= 4 then coalesce(failing_since, now()) when p_error is null and last_error is null and loaded_at is not distinct from read_at then null else failing_since end,
    next_at = case when p_error is null then next_at when tries >= 4 then places.bus_morning(p_source) else now() + (array[interval '10 minutes', '1 hour', '3 hours', '6 hours'])[tries + 1] end where id = p_source and claim = p_claim returning failing_since is not null;
$$;
-- The whole page, or aside with the reason. Routes that are out are not touched by either.
create function places.bus_read(p_source text, p_claim uuid, p_reading jsonb, p_mark text, p_routes integer, p_fares integer, p_held text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform places.bus_mine(p_source, p_claim);
  if p_held is not null then update places.bus_source set held = p_reading, held_mark = p_mark, held_why = p_held, seen_at = now(), last_error = null, next_at = places.bus_morning(p_source) where id = p_source; return; end if;
  update places.bus_source set reading = p_reading, mark = p_mark, routes = p_routes, fares = p_fares, read_at = clock_timestamp(), seen_at = now(), last_error = null, next_at = places.bus_morning(p_source), held = null, held_mark = null, held_why = null where id = p_source;
end $$;
create function places.bus_held(p_source text, p_use boolean) returns void language plpgsql security definer set search_path = '' as $$
declare s places.bus_source;
begin
  select * into s from places.bus_source where id = p_source for update;
  if s.held is null then raise exception using errcode = 'PT409', message = 'These changed. Look again'; end if;
  update places.bus_source set allowed = case when p_use then held_mark else allowed end, held = null, held_mark = null, held_why = null,
    reading = case when p_use then s.held else reading end, mark = case when p_use then s.held_mark else mark end, read_at = case when p_use then clock_timestamp() else read_at end,
    routes = case when p_use then jsonb_array_length(s.held -> 'routes') else routes end, fares = case when p_use then (select count(*) from jsonb_array_elements(s.held -> 'routes') r where (r -> 'fares' ->> 'cash') is not null or (r -> 'fares' ->> 'card') is not null) else fares end where id = s.id;
end $$;

-- Where a line of stops starts and ends. Two stops at one place are one.
create function places.bus_tips(p_stops uuid[]) returns text[] language sql stable security definer set search_path = '' as $$
  select array_agg(coalesce(place_id, id::text)) from places.bus_stop where id in (p_stops[1], p_stops[cardinality(p_stops)]);
$$;
create function places.bus_put_stops(p_route uuid, p_stops uuid[]) returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from places.bus_route_stop where route_id = p_route;
  insert into places.bus_route_stop (route_id, n, stop_id) select p_route, n, id from unnest(p_stops) with ordinality x (id, n);
  update places.bus_route set loop = p_stops[1] = p_stops[cardinality(p_stops)], updated_at = clock_timestamp() where id = p_route;
end $$;
-- The page's own fares, for these kinds. A fare a person typed for a blank one stays until the page has its own. p_day = when a person said yes to it.
create function places.bus_put_fares(p_route uuid, p_fares jsonb, p_kinds text[], p_day date, p_actor uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare k text; v_amount numeric; f places.bus_fare; v_changed boolean := false;
begin
  foreach k in array p_kinds loop
    v_amount := (p_fares ->> k)::numeric; f := null;
    select * into f from places.bus_fare where route_id = p_route and kind = k and ended_at is null;
    if f.amount is not distinct from v_amount or (v_amount is null and f.came_from = 'typed') then continue; end if;
    update places.bus_fare set ended_at = now() where id = f.id;
    if v_amount is not null then insert into places.bus_fare (route_id, kind, amount, currency, came_from, checked_on, checked_by) select r.id, k, v_amount, s.currency, 'page', p_day, p_actor from places.bus_route r join places.bus_source s on s.id = r.source where r.id = p_route; end if;
    v_changed := true;
  end loop;
  if v_changed then update places.bus_route set updated_at = clock_timestamp() where id = p_route; end if;
  return v_changed;
end $$;
create function places.bus_line_ids(p_source text, p_route jsonb) returns uuid[] language sql stable security definer set search_path = '' as $$
  select array_agg(p.id order by x.n) from jsonb_array_elements_text(p_route -> 'stops') with ordinality x (key, n) join places.bus_stop p on p.source = p_source and p.key = x.key;
$$;
create function places.bus_add(p_source text, p_route jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  insert into places.bus_route (source, number, name, kind) values (p_source, p_route ->> 'number', p_route ->> 'name', p_route ->> 'kind') returning id into v;
  perform places.bus_put_stops(v, places.bus_line_ids(p_source, p_route)); perform places.bus_put_fares(v, p_route -> 'fares', array['cash', 'card', 'c1', 'c2'], null, null);
  return v;
end $$;
-- One thing for the owner. The same as last time: left as it is, waiting or put away.
create function places.bus_offer(p_source text, p_what text, p_about text, p_route uuid, p_stop uuid, p_old jsonb, p_new jsonb, p_asked_by uuid default null) returns text language sql security definer set search_path = '' as $$
  insert into places.bus_item as i (source, key, what, route_id, stop_id, old, new, rev, asked_by) values (p_source, p_what || ':' || p_about, p_what, p_route, p_stop, p_old, p_new, md5(p_old::text || p_new::text), p_asked_by)
    on conflict (source, key) do update set route_id = excluded.route_id, old = excluded.old, new = excluded.new, asked_by = excluded.asked_by, state = case when i.rev = excluded.rev then i.state else 'waiting' end, at = case when i.rev = excluded.rev then i.at else now() end, rev = excluded.rev
  returning key;
$$;

-- The reading, put in the tables. A bus nobody sees yet follows the page. One that is out stays exactly as it is, and what the page says now waits for the owner: so does a bus that is new, or gone.
-- A stop's own place on our map is never moved from here.
create function places.bus_load(p_source text, p_claim uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s places.bus_source; r jsonb; b places.bus_route; v_lost places.bus_route; v_new integer := 0; v_first boolean; v_ids uuid[]; v_was uuid[]; v_who jsonb := '{}'; v_seen uuid[] := '{}'; v_keys text[] := '{}'; v_had jsonb; v_has jsonb; v_n integer; g record;
  c_all constant text[] := array['cash', 'card', 'c1', 'c2'];
begin
  perform pg_advisory_xact_lock(hashtextextended('places.bus.' || p_source, 0));
  s := places.bus_mine(p_source, p_claim);
  if s.reading is null then raise exception using errcode = 'PT409', message = 'Nothing has been read yet'; end if;
  v_first := not exists (select 1 from places.bus_route where source = s.id);
  insert into places.bus_stop as o (source, key, name, area, lat, lng) select s.id, t.key, t.name, t.area, t.lat, t.lng from jsonb_to_recordset(s.reading -> 'stops') t (key text, name text, area text, lat double precision, lng double precision)
    on conflict (source, key) do update set name = excluded.name, area = excluded.area, lat = excluded.lat, lng = excluded.lng, updated_at = clock_timestamp() where (o.name, o.area, o.lat, o.lng) is distinct from (excluded.name, excluded.area, excluded.lat, excluded.lng);
  -- Which of ours each one is. By its number, unless both its ends are somewhere else: then it is another bus.
  for r in select * from jsonb_array_elements(s.reading -> 'routes') loop
    b := null; select * into b from places.bus_route where source = s.id and lower(number) = lower(r ->> 'number') order by (state <> 'taken_down') desc, updated_at desc limit 1 for update;
    if b.id is null then continue; end if;
    if b.state <> 'to_check' and not places.bus_tips(places.bus_line_ids(s.id, r)) && places.bus_tips((select array_agg(stop_id order by n) from places.bus_route_stop where route_id = b.id)) then continue; end if;
    v_who := v_who || jsonb_build_object(lower(r ->> 'number'), b.id); v_seen := v_seen || b.id;
  end loop;
  for r in select * from jsonb_array_elements(s.reading -> 'routes') loop
    v_ids := places.bus_line_ids(s.id, r); b := null;
    select * into b from places.bus_route where id = (v_who ->> lower(r ->> 'number'))::uuid for update;
    if b.id is null then
      -- Exactly one of ours that isn't on the page any more has the very same stops: the same bus, with a new number.
      select count(*), (array_agg(x.id))[1] into v_n, b.id from places.bus_route x where x.source = s.id and x.state <> 'taken_down' and x.id <> all (v_seen) and (select array_agg(stop_id order by n) from places.bus_route_stop where route_id = x.id) = v_ids;
      if v_n <> 1 then
        if v_first then v_seen := v_seen || places.bus_add(s.id, r); v_new := v_new + 1; else v_keys := v_keys || places.bus_offer(s.id, 'new', lower(r ->> 'number'), null, null, '{}', r); end if;
        continue;
      end if;
      select * into b from places.bus_route where id = b.id for update; v_seen := v_seen || b.id;
      if b.state = 'published' then v_keys := v_keys || places.bus_offer(s.id, 'number', b.id::text, b.id, null, jsonb_build_object('number', b.number), jsonb_build_object('number', r ->> 'number'));
      elsif not exists (select 1 from places.bus_route where source = s.id and lower(number) = lower(r ->> 'number') and state <> 'taken_down') then update places.bus_route set number = r ->> 'number', updated_at = clock_timestamp() where id = b.id; end if;
    end if;
    update places.bus_route set seen_at = now(), missed = 0 where id = b.id;
    if b.state = 'taken_down' then continue; end if;
    select array_agg(stop_id order by n) into v_was from places.bus_route_stop where route_id = b.id;
    if b.state = 'to_check' then
      if v_was is distinct from v_ids then perform places.bus_put_stops(b.id, v_ids); end if;
      perform places.bus_put_fares(b.id, r -> 'fares', c_all, null, null);
      update places.bus_route set name = r ->> 'name', kind = r ->> 'kind', number = case when lower(number) = lower(r ->> 'number') then r ->> 'number' else number end, updated_at = clock_timestamp()
        where id = b.id and (name, kind, case when lower(number) = lower(r ->> 'number') then number end) is distinct from (r ->> 'name', r ->> 'kind', case when lower(number) = lower(r ->> 'number') then r ->> 'number' end);
      continue;
    end if;
    -- Out: nothing people see changes here. The company's own name for it, and the lower fares, are never shown.
    update places.bus_route set name = r ->> 'name' where id = b.id and name <> r ->> 'name';
    perform places.bus_put_fares(b.id, r -> 'fares', array['c1', 'c2'], null, null);
    -- The fare people see is still the page's: checked again today.
    update places.bus_fare set checked_on = places.bus_today(s.id) where route_id = b.id and ended_at is null and kind in ('cash', 'card') and came_from = 'page' and amount = (r -> 'fares' ->> kind)::numeric and checked_on < places.bus_today(s.id);
    select jsonb_object_agg(k.kind, f.amount), jsonb_object_agg(k.kind, coalesce((r -> 'fares' ->> k.kind)::numeric(10, 2), case when f.came_from = 'typed' then f.amount end)) into v_had, v_has from (values ('cash'), ('card')) k (kind) left join places.bus_fare f on f.route_id = b.id and f.kind = k.kind and f.ended_at is null;
    if v_had <> v_has then v_keys := v_keys || places.bus_offer(s.id, 'fare', b.id::text, b.id, null, v_had, v_has); end if;
    if v_was is distinct from v_ids then v_keys := v_keys || places.bus_offer(s.id, 'stops', b.id::text, b.id, null, jsonb_build_object('stops', v_was), jsonb_build_object('stops', v_ids)); end if;
    if b.kind <> r ->> 'kind' then v_keys := v_keys || places.bus_offer(s.id, 'kind', b.id::text, b.id, null, jsonb_build_object('kind', b.kind), jsonb_build_object('kind', r ->> 'kind')); end if;
  end loop;
  -- Not on this page. Each reading counts once, however often it is loaded.
  if s.counted_at is distinct from s.read_at then update places.bus_route set missed = least(missed + 1, 100) where source = s.id and state <> 'taken_down' and id <> all (v_seen); end if;
  for v_lost in select * from places.bus_route where source = s.id and state <> 'taken_down' and missed >= 2 loop v_keys := v_keys || places.bus_offer(s.id, 'gone', v_lost.id::text, v_lost.id, null, '{}', '{}'); end loop;
  -- A stop a person checked, and the company moved its pin since. 10 m is the same pin; within 30 m of ours it agrees with us.
  for g in select t.id, p.lat, p.lng, t.lat as new_lat, t.lng as new_lng from (select *, public.st_setsrid(public.st_makepoint(lng, lat), 4326)::public.geography as at from places.bus_stop where source = s.id and lat is not null) t join places.public_place p on p.id = t.place_id
    where geo.country_at(t.lat, t.lng) = s.country and not public.st_dwithin(t.at, p.geog, 30) and (t.known_lat is null or not public.st_dwithin(t.at, public.st_setsrid(public.st_makepoint(t.known_lng, t.known_lat), 4326)::public.geography, 10))
      and exists (select 1 from places.bus_route_stop x join places.bus_route b2 on b2.id = x.route_id where x.stop_id = t.id and b2.state <> 'taken_down') loop
    v_keys := v_keys || places.bus_offer(s.id, 'moved', g.id::text, null, g.id, jsonb_build_object('lat', g.lat, 'lng', g.lng), jsonb_build_object('lat', g.new_lat, 'lng', g.new_lng));
  end loop;
  delete from places.bus_item where source = s.id and what <> 'asked' and key <> all (v_keys);
  update places.bus_source set loaded_at = read_at, counted_at = read_at, last_error = null where id = s.id;
  return jsonb_build_object('new', v_new, 'changes', (select count(*) from places.bus_item where source = s.id and state = 'waiting'));
end $$;

-- 4. The stops to check ------------------------------------------------------------------------------------------------------
-- Every stop a bus uses, or will when its new stops are used, and why we doubt the company's pin:
-- no_pin (none, or outside the country), no_town, area (in another parish than they say), shared (within 50 m of another stop), named (far from our town or place of that name), ours (we have a stop there already).
-- parish_pcode looks for the map functions by their short names.
create function places.bus_look(p_source text) returns table (id uuid, key text, name text, area text, lat double precision, lng double precision, place_id text, own boolean, alone boolean, skipped_at timestamptz, said_by uuid, said_at timestamptz, updated_at timestamptz,
  checked boolean, town text, buses integer, first boolean, live boolean, doubt text[]) language sql stable security definer set search_path = public as $$
  with src as (select * from places.bus_source where id = p_source),
  used as (select rs.stop_id, count(distinct r.id)::integer as buses, bool_or(rs.now and r.state = 'published') as live,
      bool_or(exists (select 1 from places.bus_route_stop f join places.bus_stop fs on fs.id = f.stop_id where f.route_id = r.id and fs.key = (select first_stop from src))) as first
    from (select route_id, stop_id, true as now from places.bus_route_stop union all select i.route_id, x.id::uuid, false from places.bus_item i cross join jsonb_array_elements_text(i.new -> 'stops') x (id) where i.source = p_source and i.what = 'stops' and i.state = 'waiting') rs join places.bus_route r on r.id = rs.route_id where r.source = p_source and r.state <> 'taken_down' group by rs.stop_id),
  s as (select b.*, u.buses, u.live, u.first, v.id is not null as checked, p.pcode,
      case when b.lat is not null and geo.country_at(b.lat, b.lng) = (select country from src) then public.st_setsrid(public.st_makepoint(b.lng, b.lat), 4326)::public.geography end as at
    from places.bus_stop b join used u on u.stop_id = b.id left join places.public_place v on v.id = b.place_id left join places.place p on p.id = v.id where b.source = p_source),
  t as (select s.*, case when s.checked then s.pcode when s.at is not null then geo.town_at(s.lat, s.lng) end as town_in from s)
  select t.id, t.key, t.name, t.area, t.lat, t.lng, t.place_id, t.own, t.alone, t.skipped_at, t.said_by, t.said_at, t.updated_at, t.checked, t.town_in, t.buses, t.first, t.live,
    case when t.checked then '{}'::text[] when t.at is null then array['no_pin'] else array_remove(array[
      case when t.town_in is null then 'no_town' end,
      case when t.area is not null and exists (select 1 from geo.boundaries a where a.pcode = places.parish_pcode(t.lat, t.lng) and places.parish_text_key(a.name) <> places.parish_text_key(t.area)
        and not (places.parish_text_key(a.name) in ('kingston', 'saint andrew') and places.parish_text_key(t.area) in ('kingston', 'saint andrew'))) then 'area' end, -- one city, two parishes
      case when exists (select 1 from s o where o.id <> t.id and o.at is not null and not o.checked and public.st_dwithin(o.at, t.at, 50)) then 'shared' end,
      case when (select not (public.st_dwithin(n.at, t.at, 1500) or n.inside) from (select public.st_setsrid(public.st_makepoint(b.center_lng, b.center_lat), 4326)::public.geography as at, coalesce(public.st_covers(bv.geom, t.at::public.geometry), false) as inside, b.name
            from geo.boundaries b left join geo.boundary_versions bv on bv.id = b.current_version_id
            where b.admin_level in (3, 4) and b.status = 'active' and b.center_lat is not null and b.center_lng is not null and left(b.pcode, 2) = (select country from src) and starts_with(lower(t.name) || ' ', lower(b.name) || ' ')) n order by length(n.name) desc, n.inside desc, public.st_distance(n.at, t.at) limit 1)
        or (select min(public.st_distance(p.geog, t.at)) > 1500 from places.public_place v join places.place p on p.id = v.id where p.country = (select country from src) and lower(btrim(p.name)) = lower(btrim(t.name))) then 'named' end,
      case when exists (select 1 from places.public_place v join places.place p on p.id = v.id where p.place_type in ('bus_stop', 'bus_terminal') and public.st_dwithin(p.geog, t.at, case when lower(btrim(p.name)) = lower(btrim(t.name)) then 1500 else 50 end)) then 'ours' end], null) end
  from t;
$$;

create function places.bus_home(p_source text) returns jsonb language sql stable security definer set search_path = '' as $$
  with l as materialized (select * from places.bus_look(p_source))
  select jsonb_build_object('name', s.name, 'read_at', s.read_at, 'error', s.last_error, 'running', coalesce(s.claim_until > now(), false), 'more', s.read_at is not null and s.loaded_at is distinct from s.read_at, 'held', s.held_why,
    'buses', (select count(*) from places.bus_route r where r.source = s.id and r.state <> 'taken_down'),
    'left', (select count(*) from l where not checked), 'done', (select count(*) from l where checked), 'first_left', (select count(*) from l where first and not checked), 'first_all', (select count(*) from l where first), 'first_name', (select name from places.bus_stop where source = s.id and key = s.first_stop))
  from places.bus_source s where s.id = p_source;
$$;
create function places.bus_stops(p_source text, p_done boolean, p_words text, p_skip integer) returns jsonb language sql stable security definer set search_path = '' as $$
  with l as materialized (select k.*, coalesce(p.lat, k.lat) as at_lat, coalesce(p.lng, k.lng) as at_lng from places.bus_look(p_source) k left join places.place p on p.id = k.place_id and k.checked where k.checked = p_done and strpos(lower(k.name), lower(btrim(coalesce(p_words, '')))) > 0),
  page as (select * from l order by (case when p_done then said_at end) desc nulls last, skipped_at nulls first, (key = (select first_stop from places.bus_source where id = p_source)) desc, first desc, buses desc, name, id limit 50 offset greatest(p_skip, 0))
  select jsonb_build_object('total', (select count(*) from l), 'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'area', area, 'town', (select b.name from geo.boundaries b where b.pcode = town), 'buses', buses, 'lat', at_lat, 'lng', at_lng, 'doubt', to_jsonb(doubt), 'alone', alone)
    order by (case when p_done then said_at end) desc nulls last, skipped_at nulls first, (key = (select first_stop from places.bus_source where id = p_source)) desc, first desc, buses desc, name, id), '[]'::jsonb) from page));
$$;

-- What to look at now: up to 10 good-looking stops that are near each other, or one by itself. p_stop = this one, checked or not.
create function places.bus_next(p_source text, p_stop uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_all jsonb; o record; v_group jsonb; v_left integer; v_country text; v_first text; g public.geography; v_lat double precision; v_lng double precision; v_place jsonb;
begin
  select country, first_stop into v_country, v_first from places.bus_source where id = p_source;
  select coalesce(jsonb_agg(to_jsonb(k)), '[]'::jsonb), count(*) filter (where not k.checked) into v_all, v_left from places.bus_look(p_source) k;
  select * into o from jsonb_to_recordset(v_all) x (id uuid, key text, name text, area text, lat double precision, lng double precision, place_id text, own boolean, alone boolean, skipped_at timestamptz, updated_at timestamptz, checked boolean, town text, buses integer, first boolean, live boolean, doubt text[])
    where case when p_stop is null then not x.checked else x.id = p_stop end order by x.skipped_at nulls first, (x.key = v_first) desc, x.first desc, x.buses desc, x.name, x.id limit 1;
  if o.id is null then
    if p_stop is not null then raise exception using errcode = 'PT404', message = 'That stop is gone'; end if;
    return jsonb_build_object('left', 0);
  end if;
  if o.lat is not null then g := public.st_setsrid(public.st_makepoint(o.lng, o.lat), 4326)::public.geography; end if;
  if p_stop is null and not o.alone and cardinality(o.doubt) = 0 then
    select jsonb_agg(jsonb_build_object('id', y.id, 'name', y.name, 'lat', y.lat, 'lng', y.lng, 'town', (select b.name from geo.boundaries b where b.pcode = y.town), 'buses', y.buses, 'seen', y.updated_at) order by y.d, y.name, y.id) into v_group from (
      select x.*, public.st_distance(public.st_setsrid(public.st_makepoint(x.lng, x.lat), 4326)::public.geography, g) as d
      from jsonb_to_recordset(v_all) x (id uuid, name text, lat double precision, lng double precision, alone boolean, skipped_at timestamptz, updated_at timestamptz, checked boolean, town text, buses integer, first boolean, doubt text[])
      where not x.checked and not x.alone and cardinality(x.doubt) = 0 and x.first = o.first and (x.skipped_at is null) = (o.skipped_at is null) and public.st_dwithin(public.st_setsrid(public.st_makepoint(x.lng, x.lat), 4326)::public.geography, g, 6000) order by d, x.name, x.id limit 10) y;
    if jsonb_array_length(v_group) > 1 then return jsonb_build_object('left', v_left, 'group', v_group); end if;
  end if;
  v_lat := o.lat; v_lng := o.lng;
  if o.checked then
    select p.lat, p.lng, jsonb_build_object('id', p.id, 'name', p.name, 'own', o.own, 'with', (select coalesce(jsonb_agg(b.name order by b.name), '[]'::jsonb) from places.bus_stop b where b.place_id = p.id and b.id <> o.id)) into v_lat, v_lng, v_place from places.place p where p.id = o.place_id;
  elsif o.doubt = array['no_pin'] and geo.country_at(o.lat, o.lng) is distinct from v_country then v_lat := null; v_lng := null; g := null; end if;
  return jsonb_build_object('left', v_left, 'stop', jsonb_build_object('id', o.id, 'name', o.name, 'area', o.area, 'lat', v_lat, 'lng', v_lng, 'town', geo.plug_town(o.town), 'seen', o.updated_at, 'checked', o.checked, 'live', o.live, 'asked', exists (select 1 from places.bus_item where source = p_source and key = 'asked:' || o.id), 'alone', o.alone, 'doubt', to_jsonb(o.doubt), 'place', v_place,
    'buses', (select coalesce(jsonb_agg(jsonb_build_object('number', r.number, 'kind', r.kind, 'from', a.name, 'to', z.name) order by r.number), '[]'::jsonb) from places.bus_route r
      join lateral (select s.name from places.bus_route_stop x join places.bus_stop s on s.id = x.stop_id where x.route_id = r.id order by x.n limit 1) a on true join lateral (select s.name from places.bus_route_stop x join places.bus_stop s on s.id = x.stop_id where x.route_id = r.id order by x.n desc limit 1) z on true
      where r.state <> 'taken_down' and exists (select 1 from places.bus_route_stop x where x.route_id = r.id and x.stop_id = o.id)),
    'towns', (select coalesce(jsonb_agg(geo.plug_town(n.pcode) || jsonb_build_object('id', n.pcode, 'name', n.name, 'lat', n.center_lat, 'lng', n.center_lng) order by n.pcode), '[]'::jsonb) from (select b.* from geo.boundaries b where b.admin_level = 3 and b.status = 'active' and b.center_lat is not null and b.center_lng is not null and left(b.pcode, 2) = v_country and starts_with(lower(o.name) || ' ', lower(b.name) || ' ') order by length(b.name) desc, b.pcode limit 3) n),
    'ours', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'type', p.place_type, 'address', p.address, 'lat', p.lat, 'lng', p.lng, 'usable', p.place_type in ('bus_stop', 'bus_terminal'), 'metres', p.d) order by p.place_type in ('bus_stop', 'bus_terminal') desc, p.d nulls last, p.id), '[]'::jsonb) from (
      select q.*, round(public.st_distance(q.geog, g))::integer as d from places.place q join places.public_place v on v.id = q.id where q.country = v_country and q.id is distinct from o.place_id and (lower(btrim(q.name)) = lower(btrim(o.name)) or q.place_type in ('bus_stop', 'bus_terminal') and public.st_dwithin(q.geog, g, 400)) order by q.place_type in ('bus_stop', 'bus_terminal') desc, d nulls last, q.id limit 6) p)));
end $$;

-- 5. Saying where a stop is ------------------------------------------------------------------------------------------------------
-- Its place on our map, already checked: a person is looking at it.
create function places.bus_place(p_stop places.bus_stop, p_lat double precision, p_lng double precision, p_town text, p_actor uuid) returns text language plpgsql security definer set search_path = '' as $$
declare s places.bus_source; v_id text; v_country text;
begin
  select * into s from places.bus_source where id = p_stop.source;
  if geo.plug_town(p_town) is null or left(p_town, 2) <> s.country then raise exception using errcode = 'PT400', message = 'Choose the town this stop is in'; end if;
  insert into places.place (place_type, name, operator, lat, lng, pcode, status, pin_state, origin_app, verified_at, verified_by) values ('bus_stop', p_stop.name, s.name, p_lat, p_lng, p_town, 'verified', 'confirmed', 'manual', now(), p_actor) returning id, country into v_id, v_country;
  if v_country is distinct from s.country then raise exception using errcode = 'PT400', message = 'That pin is outside the country'; end if;
  perform places.refresh_public_place(v_id);
  return v_id;
end $$;
-- Several at once. All of them, or none.
create function places.bus_right(p_source text, p_right jsonb, p_wrong uuid[], p_actor uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_n integer := 0; k record; b places.bus_stop; v_changed constant text := 'These changed. Look again';
begin
  perform pg_advisory_xact_lock(hashtextextended('places.bus.' || p_source, 0));
  if jsonb_array_length(p_right) > 10 then raise exception using errcode = 'PT400', message = 'Ten at a time'; end if;
  if exists (select 1 from jsonb_array_elements(p_right) x where (x ->> 'id')::uuid = any (p_wrong)) then raise exception using errcode = 'PT400', message = v_changed; end if;
  for k in select l.*, x.seen from (select (e ->> 'id')::uuid as id, (e ->> 'seen')::timestamptz as seen from jsonb_array_elements(p_right) e) x left join places.bus_look(p_source) l on l.id = x.id loop
    if k.id is null or k.updated_at <> k.seen or k.checked or k.alone or cardinality(k.doubt) > 0 then raise exception using errcode = 'PT409', message = v_changed; end if;
    select * into b from places.bus_stop where id = k.id for update;
    update places.bus_stop set place_id = places.bus_place(b, b.lat, b.lng, k.town, p_actor), own = true, known_lat = b.lat, known_lng = b.lng, skipped_at = null, said_by = p_actor, said_at = now(), updated_at = clock_timestamp() where id = b.id;
    v_n := v_n + 1;
  end loop;
  update places.bus_stop set alone = true, updated_at = clock_timestamp() where source = p_source and id = any (p_wrong) and not exists (select 1 from places.public_place v where v.id = place_id);
  return jsonb_build_object('saved', v_n);
end $$;
-- One stop: its own pin and town, a place we already have, or the same place as another stop. Where people already use it, staff's move waits for the owner.
create function places.bus_save(p_source text, p_stop uuid, p_seen timestamptz, p_say jsonb, p_actor uuid, p_owner boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare b places.bus_stop; v_to text; v_own boolean := false; v_lat double precision := (p_say ->> 'lat')::double precision; v_lng double precision := (p_say ->> 'lng')::double precision; v_town text := p_say ->> 'town'; v_country text; v_mine boolean; v_was jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('places.bus.' || p_source, 0));
  select * into b from places.bus_stop where id = p_stop and source = p_source for update;
  if b.id is null then raise exception using errcode = 'PT404', message = 'That stop is gone'; end if;
  if b.updated_at <> p_seen then raise exception using errcode = 'PT409', message = 'These changed. Look again'; end if;
  if not p_owner and exists (select 1 from places.bus_route_stop x join places.bus_route r on r.id = x.route_id and r.state = 'published' join places.bus_stop o on o.id = x.stop_id where o.id = b.id or o.place_id = b.place_id) then
    -- Tried as the owner and put back, so what waits is something that works.
    begin
      perform places.bus_save(p_source, p_stop, p_seen, p_say, p_actor, true); raise exception using errcode = 'PTBUS';
    exception when sqlstate 'PTBUS' then null; end;
    select jsonb_build_object('place', b.place_id, 'lat', p.lat, 'lng', p.lng) into v_was from places.place p where p.id = b.place_id;
    perform places.bus_offer(b.source, 'asked', b.id::text, null, b.id, coalesce(v_was, '{}'), p_say, p_actor);
    return jsonb_build_object('asked', true);
  end if;
  -- Its own place, still on the map.
  v_mine := b.own and exists (select 1 from places.public_place where id = b.place_id);
  if p_say ? 'place' or p_say ? 'same' then
    if p_say ? 'same' then select o.place_id into v_to from places.bus_stop o join places.public_place v on v.id = o.place_id where o.id = (p_say ->> 'same')::uuid and o.source = b.source and o.id <> b.id;
    else select p.id into v_to from places.place p join places.public_place v on v.id = p.id where p.id = p_say ->> 'place' and p.place_type in ('bus_stop', 'bus_terminal') and p.country = (select country from places.bus_source where id = b.source); end if;
    if v_to is null then raise exception using errcode = 'PT409', message = 'That place is gone. Choose again'; end if;
    -- The one it had is joined to the new one, and every stop and route on it goes along.
    if v_mine and v_to <> b.place_id then perform set_config('places.bus_move', '1', true); update places.place set status = 'duplicate', duplicate_of = v_to where id = b.place_id; perform set_config('places.bus_move', '', true); perform places.refresh_public_place(b.place_id);
    elsif v_mine then v_own := true; end if;
  else
    if v_lat is null or v_lng is null then raise exception using errcode = 'PT400', message = 'Put the pin where the stop is'; end if;
    v_own := true;
    if v_mine then
      if geo.plug_town(v_town) is null or left(v_town, 2) <> (select country from places.bus_source where id = b.source) then raise exception using errcode = 'PT400', message = 'Choose the town this stop is in'; end if;
      perform set_config('places.bus_move', '1', true);
      update places.place set lat = v_lat, lng = v_lng, pcode = v_town, pin_state = 'confirmed', verified_at = now(), verified_by = p_actor where id = b.place_id returning country into v_country;
      if v_country is distinct from (select country from places.bus_source where id = b.source) then raise exception using errcode = 'PT400', message = 'That pin is outside the country'; end if;
      perform set_config('places.bus_move', '', true);
      perform places.refresh_public_place(b.place_id); v_to := b.place_id;
    else v_to := places.bus_place(b, v_lat, v_lng, v_town, p_actor); end if;
  end if;
  update places.bus_stop set place_id = v_to, own = v_own, known_lat = lat, known_lng = lng, alone = false, skipped_at = null, said_by = p_actor, said_at = now(), updated_at = clock_timestamp() where id = b.id;
  -- Said now, so whatever was waiting about where it is has its answer.
  delete from places.bus_item where source = b.source and stop_id = b.id;
  return jsonb_build_object('place', v_to);
end $$;
create function places.bus_skip(p_source text, p_ids uuid[]) returns void language sql security definer set search_path = '' as $$ update places.bus_stop set skipped_at = clock_timestamp() where source = p_source and id = any (p_ids); $$;

-- 6. Two places joined anywhere in Dominion: the bus stops go along, like the taxi routes already do.
create or replace function places.keep_stand_links() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update places.bus_stop set place_id = new.duplicate_of, own = false, updated_at = clock_timestamp() where place_id = new.id;
  if not places.is_stand(new.place_type) then return null; end if;
  update places.route set updated_at = clock_timestamp() where id in (select route_id from places.route_stand where place_id = new.id);
  insert into places.route_stand (route_id, route_end, place_id) select route_id, route_end, new.duplicate_of from places.route_stand where place_id = new.id on conflict do nothing;
  delete from places.route_stand where place_id = new.id;
  insert into places.stand_lead (place_id, to_name, type, fare, goes_back, made_by, made_at) select new.duplicate_of, to_name, type, fare, goes_back, made_by, made_at from places.stand_lead where place_id = new.id on conflict do nothing;
  delete from places.stand_lead where place_id = new.id;
  update places.place k set address = coalesce(nullif(btrim(k.address), ''), new.address),
    attributes = (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(coalesce(new.attributes, '{}'::jsonb)) e where e.key in ('photo_key', 'photo2_key', 'park', 'opening') and e.value <> 'null'::jsonb) || coalesce(k.attributes, '{}'::jsonb)
    where k.id = new.duplicate_of and places.is_stand(k.place_type) and k.origin_app is distinct from 'plug_partners';
  return null;
end $$;

-- 7. Closed to everyone but the server.
do $$
declare t text; f regprocedure;
begin
  foreach t in array array['places.bus_source', 'places.bus_route', 'places.bus_stop', 'places.bus_route_stop', 'places.bus_fare', 'places.bus_item'] loop
    execute format('alter table %s enable row level security', t);
    execute format('revoke all on %s from public, anon, authenticated', t);
    execute format('grant select on %s to service_role', t);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'places' and p.proname like 'bus\_%' or n.nspname = 'geo' and p.proname = 'town_at' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
revoke all on function private.bus_origin() from public, anon, authenticated, service_role;
notify pgrst, 'reload schema';

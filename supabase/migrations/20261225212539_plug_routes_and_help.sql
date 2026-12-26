-- Roam Plug's Go and Help screens (docs/plans/roam-plug-revamp.md §4, §7, §10, §11): taxi routes with a usual fare for each way,
-- emergency numbers for each country, and the nearest help. Only the server calls any of this.
-- Nothing is published here. Staff put routes in through Dominion, and a way shows only when it is published, has a checked fare and a stand to leave from.

-- 1. The country pack gains its emergency numbers.
alter table geo.country add column emergency jsonb not null default '[]'::jsonb;
comment on column geo.country.emergency is 'In the order shown: [{"kind": "police", "number": "119"}, …]. Kinds: police, ambulance, fire.';
create or replace function geo.check_country() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform now() at time zone new.time_zone;
  if regexp_replace(new.phone_example, '[^0-9]', '', 'g') !~ new.phone_pattern then
    raise exception 'The example phone number does not fit the phone rule.';
  end if;
  if jsonb_typeof(new.emergency) <> 'array' or exists (select 1 from jsonb_array_elements(new.emergency) e
    where coalesce(e ->> 'kind', '') not in ('police', 'ambulance', 'fire') or coalesce(e ->> 'number', '') !~ '^[0-9]{2,15}$') then
    raise exception 'Each emergency number needs a kind and digits only.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
update geo.country set emergency = '[{"kind": "police", "number": "119"}, {"kind": "ambulance", "number": "110"}, {"kind": "fire", "number": "110"}]' where code = 'JM';

-- 2. Routes. A route is two towns, and each way is checked and published on its own.
create table places.transport_type (
  country text not null references geo.country (code),
  slug text not null check (slug ~ '^[a-z][a-z0-9_]{1,39}$'),
  name text not null check (length(btrim(name)) between 2 and 60),
  short_name text not null check (length(btrim(short_name)) between 2 and 24),
  icon text not null default 'taxi' check (icon in ('taxi', 'bus')),
  sort smallint not null default 100,
  primary key (country, slug)
);
insert into places.transport_type (country, slug, name, short_name, sort) values
  ('JM', 'route_taxi', 'Route Taxi', 'Route taxi', 1), ('JM', 'rural_stage', 'Rural Stage Carriage', 'Rural taxi', 2);

create table places.route (
  id uuid primary key default gen_random_uuid(),
  country text not null,
  type text not null,
  town_a text not null references geo.boundaries (pcode),
  town_b text not null references geo.boundaries (pcode),
  via text check (length(btrim(via)) between 2 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (country, type) references places.transport_type (country, slug),
  check (town_a <> town_b)
);
-- The same two ends, via and type only once, whichever way round they're written.
create unique index route_once on places.route (country, type, least(town_a, town_b), greatest(town_a, town_b), lower(coalesce(btrim(via), '')));
create index route_town_a on places.route (town_a);
create index route_town_b on places.route (town_b);

create table places.route_way (
  route_id uuid not null references places.route (id) on delete cascade,
  way text not null check (way in ('ab', 'ba')),
  state text not null default 'unknown' check (state in ('unknown', 'to_check', 'ready', 'published', 'taken_down')),
  checked_by uuid, checked_at timestamptz,
  published_by uuid, published_at timestamptz,
  primary key (route_id, way),
  check (state <> 'published' or (checked_at is not null and published_at is not null))
);
comment on column places.route_way.state is 'unknown = nobody has said it goes this way. Only a way a person checked can be published.';

create table places.route_stand (
  route_id uuid not null references places.route (id) on delete cascade,
  route_end text not null check (route_end in ('a', 'b')),
  place_id text not null references places.place (id) on delete cascade,
  primary key (route_id, route_end, place_id)
);
create index route_stand_place on places.route_stand (place_id);

create table places.route_fare (
  id uuid primary key default gen_random_uuid(),
  route_id uuid not null references places.route (id) on delete cascade,
  way text not null check (way in ('ab', 'ba')),
  amount numeric(12, 2) not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  checked_on date not null,
  checked_by uuid,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
comment on table places.route_fare is 'Never overwritten: a new fare ends the old one, so the history stays.';
create unique index route_fare_now on places.route_fare (route_id, way) where ended_at is null;
create index route_fare_history on places.route_fare (route_id, way, started_at desc);

-- 3. What people may see. Every answer below starts here, so nothing unpublished can slip out.
create view places.live_way with (security_invoker = true) as
  select r.id as route_id, w.way, r.country, r.type, r.via, f.amount, f.currency, f.checked_on,
    case w.way when 'ab' then r.town_a else r.town_b end as from_town, case w.way when 'ab' then r.town_b else r.town_a end as to_town,
    case w.way when 'ab' then 'a' else 'b' end as from_end, case w.way when 'ab' then 'b' else 'a' end as to_end
  from places.route r
  join places.route_way w on w.route_id = r.id and w.state = 'published'
  join places.route_fare f on f.route_id = r.id and f.way = w.way and f.ended_at is null
  where exists (select 1 from places.route_stand s where s.route_id = r.id and s.route_end = case w.way when 'ab' then 'a' else 'b' end);

create function geo.plug_town(p_pcode text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', b.pcode, 'name', b.name, 'area', a.name, 'lat', b.center_lat, 'lng', b.center_lng)
  from geo.boundaries b left join geo.boundaries a on a.pcode = geo.first_area(b.pcode)
  where b.pcode = p_pcode and b.admin_level = 3 and b.status = 'active' and b.center_lat is not null and b.center_lng is not null;
$$;

-- The stands at one end that are on the map now. A stand that is being checked is left out; its routes stay.
create function places.route_stands(p_route uuid, p_end text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'type', v.place_type, 'lat', v.lat, 'lng', v.lng) order by v.name, v.id), '[]'::jsonb)
  from places.route_stand s join places.public_place v on v.id = s.place_id where s.route_id = p_route and s.route_end = p_end;
$$;

-- One trip: a taxi, or two with one change. Its id says which: "route.ab", or "route.ab~route.ba". Null unless every part is live and they join up.
create function places.plug_trip(p_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with asked as (
    select split_part(leg, '.', 1)::uuid as route_id, split_part(leg, '.', 2) as way, n
    from unnest(case when p_id ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(ab|ba)(~[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(ab|ba))?$' then string_to_array(p_id, '~') else '{}'::text[] end) with ordinality t (leg, n)
  ),
  leg as (select w.*, a.n from asked a join places.live_way w using (route_id, way)),
  sums as (select count(*) as legs, sum(amount) as total, min(country) as country, count(distinct currency) as currencies, min(currency) as currency,
      min(from_town) filter (where n = 1) as starts, min(to_town) filter (where n = 1) as first_stop, min(from_town) filter (where n = 2) as second_start, min(to_town) filter (where n = 2) as ends
    from leg),
  back as (select string_agg(w.route_id || '.' || w.way, '~' order by l.n desc) as id, count(*) as legs
    from leg l join places.live_way w on w.route_id = l.route_id and w.way <> l.way)
  select jsonb_build_object('id', p_id, 'country', s.country, 'total', s.total, 'currency', s.currency, 'back', case when b.legs = s.legs then b.id end,
    'legs', (select jsonb_agg(jsonb_build_object('route', l.route_id, 'way', l.way, 'type', t.short_name, 'icon', t.icon, 'via', l.via, 'fare', l.amount, 'checked', l.checked_on,
        'from', geo.plug_town(l.from_town), 'to', geo.plug_town(l.to_town), 'stands', places.route_stands(l.route_id, l.from_end), 'arrives', places.route_stands(l.route_id, l.to_end)) order by l.n)
      from leg l join places.transport_type t on t.country = l.country and t.slug = l.type))
  from sums s cross join back b
  where s.legs > 0 and s.legs = (select count(*) from asked) and s.currencies = 1
    and (s.legs = 1 or (s.first_stop = s.second_start and s.ends <> s.starts));
$$;

-- Every town one taxi goes to from here, with the cheapest way.
create function places.towns_from(p_from text) returns table (town text, fare numeric, trip text)
language sql stable security definer set search_path = '' as $$
  select distinct on (w.to_town) w.to_town, w.amount, w.route_id || '.' || w.way from places.live_way w where w.from_town = p_from order by w.to_town, w.amount, w.route_id;
$$;

-- 4. Go: the town to leave from, and where its taxis go. A phone sits in some small place; its taxis leave from the town beside it.
create function places.plug_go(p_country text, p_from text, p_lat double precision, p_lng double precision) returns jsonb
language sql stable security definer set search_path = '' as $$
  with here as (select case when p_lat is null or p_lng is null then null else public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography end as at),
  close as (
    select b.pcode, public.st_distance(public.st_setsrid(public.st_makepoint(b.center_lng, b.center_lat), 4326)::public.geography, here.at) as metres
    from geo.boundaries b cross join here
    where here.at is not null and b.admin_level = 3 and b.status = 'active' and b.center_lat is not null and b.center_lng is not null and left(b.pcode, 2) = p_country
  ),
  near as (select pcode from close where metres < 50000 order by metres, pcode limit 1),
  start as (select coalesce(
    (select b.pcode from geo.boundaries b where b.pcode = p_from and left(b.pcode, 2) = p_country),
    (select pcode from close where metres < 15000 and exists (select 1 from places.live_way w where w.from_town = close.pcode) order by metres, pcode limit 1),
    (select pcode from near)) as pcode)
  select jsonb_build_object('near', geo.plug_town((select pcode from near)), 'from', geo.plug_town((select pcode from start)),
    'to', (select coalesce(jsonb_agg(t.town || jsonb_build_object('fare', t.fare, 'trip', t.trip) order by t.busy desc, t.town ->> 'name', t.trip), '[]'::jsonb)
      from (select geo.plug_town(f.town) as town, f.fare, f.trip, (select count(*) from places.live_way w where w.to_town = f.town or w.from_town = f.town) as busy
        from places.towns_from((select pcode from start)) f order by busy desc, 1 limit 12) t where t.town is not null));
$$;

-- 5. Where to? Nothing typed: only where the taxis go. Typed: every town, with the fare when one taxi goes there.
create function places.plug_destinations(p_country text, p_words text, p_from text, p_limit integer default 30) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(case when btrim(coalesce(p_words, '')) = '' and exists (select 1 from places.live_way w where w.from_town = p_from and w.country = p_country)
    then (select jsonb_agg(geo.plug_town(f.town) || jsonb_build_object('fare', f.fare) order by geo.plug_town(f.town) ->> 'name') from places.towns_from(p_from) f where geo.plug_town(f.town) is not null)
    else (select jsonb_agg(t.town || jsonb_build_object('fare', f.fare) order by t.n) from jsonb_array_elements(geo.plug_towns(p_country, p_words, p_limit)) with ordinality t (town, n) left join places.towns_from(p_from) f on f.town = t.town ->> 'id') end, '[]'::jsonb);
$$;

-- 6. Ways to get there: straight taxis first, then two with one change, when there is no straight one or two cost less. Never more than one change.
create function places.plug_ways(p_country text, p_from text, p_to text, p_lat double precision, p_lng double precision) returns jsonb
language sql stable security definer set search_path = '' as $$
  with here as (select case when p_lat is null or p_lng is null then null else public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography end as at),
  one as (select route_id || '.' || way as id, 1 as taxis, amount as total, route_id, from_end from places.live_way where country = p_country and from_town = p_from and to_town = p_to),
  two as (select a.route_id || '.' || a.way || '~' || b.route_id || '.' || b.way, 2, a.amount + b.amount, a.route_id, a.from_end
    from places.live_way a join places.live_way b on b.from_town = a.to_town and b.to_town = p_to and b.currency = a.currency and b.country = a.country
    where a.country = p_country and a.from_town = p_from and a.to_town <> p_to and p_from <> p_to
      and a.amount + b.amount < coalesce((select min(total) from one), 'infinity'::numeric)),
  best as (select x.*, (select min(public.st_distance(v.geog, here.at)) from places.route_stand s join places.public_place v on v.id = s.place_id where s.route_id = x.route_id and s.route_end = x.from_end) as metres
    from (select * from one union all select * from two) x cross join here order by taxis, total, metres nulls last, id limit 10),
  near as (select geo.plug_town(f.town) || jsonb_build_object('fare', f.fare, 'trip', f.trip) as town,
      public.st_distance(public.st_setsrid(public.st_makepoint(t.center_lng, t.center_lat), 4326)::public.geography, public.st_setsrid(public.st_makepoint(g.center_lng, g.center_lat), 4326)::public.geography) as metres
    from places.towns_from(p_from) f join geo.boundaries t on t.pcode = f.town join geo.boundaries g on g.pcode = p_to where not exists (select 1 from best) and f.town <> p_to)
  select jsonb_build_object('from', geo.plug_town(p_from), 'to', geo.plug_town(p_to),
    'ways', coalesce((select jsonb_agg(places.plug_trip(id) order by taxis, total, metres nulls last, id) from best), '[]'::jsonb),
    'near', coalesce((select jsonb_agg(n.town order by n.metres) from (select * from near where metres < 15000 and town is not null order by metres limit 3) n), '[]'::jsonb))
  where left(p_from, 2) = p_country and left(p_to, 2) = p_country;
$$;

-- 7. Search finds taxis too: to a town with these words, the nearest place to leave from first.
create function places.plug_taxis(p_country text, p_words text, p_lat double precision, p_lng double precision, p_limit integer default 5) returns jsonb
language sql stable security definer set search_path = '' as $$
  with w as (select lower(btrim(p_words)) as q),
  found as (select l.route_id || '.' || l.way as id, strpos(lower(t.name), w.q) <> 1 as later, case when p_lat is null or p_lng is null then null else
      public.st_distance(public.st_setsrid(public.st_makepoint(f.center_lng, f.center_lat), 4326)::public.geography, public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography) end as metres
    from places.live_way l join geo.boundaries t on t.pcode = l.to_town join geo.boundaries f on f.pcode = l.from_town cross join w
    where l.country = p_country and length(w.q) >= 2 and strpos(lower(t.name), w.q) > 0
    order by 2, 3 nulls last, 1 limit least(greatest(p_limit, 1), 20))
  select coalesce(jsonb_agg(places.plug_trip(id) order by later, metres nulls last, id), '[]'::jsonb) from found;
$$;

-- 8. A stand's page lists its taxis.
create or replace function places.plug_place(p_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select places.plug_row(v) || jsonb_build_object('routes', (select coalesce(jsonb_agg(places.plug_trip(l.route_id || '.' || l.way) order by b.name, l.amount, l.route_id), '[]'::jsonb)
      from places.route_stand s join places.live_way l on l.route_id = s.route_id and l.from_end = s.route_end join geo.boundaries b on b.pcode = l.to_town where s.place_id = v.id))
  from places.public_place v where v.id = p_id;
$$;

-- 9. The nearest ten of each kind of help. Kept on the phone, so the list is there with no signal.
create function places.plug_help(p_country text, p_lat double precision, p_lng double precision) returns jsonb
language sql stable security definer set search_path = '' as $$
  with here as (select public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography as at),
  kind (id, types, has) as (values
    ('hospital', '{hospital}'::text[], '{emergency_dept}'::text[]), ('police', '{police_station}', '{}'), ('pharmacy', '{pharmacy}', '{pharmacy,prescription}'),
    ('tow', '{roadside_assistance}', '{}'), ('tyre', '{tyre_shop}', '{}'), ('mechanic', '{mechanic_garage}', '{diagnostics,battery_service}'), ('fuel', '{gas_station}', '{fuel_pump}'))
  select jsonb_object_agg(kind.id, coalesce(near.rows, '[]'::jsonb)) from kind cross join here cross join lateral (
    select jsonb_agg(places.plug_row(f.place) order by f.metres, f.id) as rows from (
      select v as place, v.id, public.st_distance(v.geog, here.at) as metres from places.public_place v join places.place p on p.id = v.id
      where p.country = p_country and public.st_dwithin(v.geog, here.at, 50000) and (v.place_type = any (kind.types) or v.facility_types && kind.has)
      order by 3, 2 limit 10) f) near;
$$;

-- 10. What people save and send about routes.
create or replace function explorer.save_item(p_user uuid, p_kind text, p_item text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind = 'place' and not exists (select 1 from places.public_place where id = p_item) then return 'missing'; end if;
  if p_kind = 'route' and places.plug_trip(p_item) is null then return 'missing'; end if;
  perform 1 from explorer.profile where user_id = p_user for update;
  if exists (select 1 from explorer.saved_item where user_id = p_user and kind = p_kind and item_id = p_item) then return 'ok'; end if;
  if (select count(*) from explorer.saved_item where user_id = p_user) >= 200 then return 'full'; end if;
  insert into explorer.saved_item (user_id, kind, item_id) values (p_user, p_kind, p_item);
  return 'ok';
end $$;
create function explorer.saved_trips(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(t.trip order by s.created_at desc) filter (where t.trip is not null), '[]'::jsonb)
  from explorer.saved_item s cross join lateral (select places.plug_trip(s.item_id) as trip) t where s.user_id = p_user and s.kind = 'route';
$$;

create table explorer.fare_report (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references explorer.profile (user_id) on delete cascade,
  route_id uuid not null references places.route (id) on delete cascade,
  way text not null check (way in ('ab', 'ba')),
  day date not null,
  amount numeric(12, 2) not null check (amount > 0),
  usual numeric(12, 2) not null,
  far_off boolean not null,
  paid text not null check (paid in ('today', 'week', 'before')),
  status text not null default 'pending' check (status in ('pending', 'used', 'not_used')),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, route_id, way, day)
);
comment on table explorer.fare_report is 'What someone paid. It never changes a fare by itself: staff check it in Dominion.';
create index fare_report_waiting on explorer.fare_report (created_at) where status = 'pending';
create index fare_report_route on explorer.fare_report (route_id);

create table explorer.route_suggestion (
  id uuid primary key,
  user_id uuid not null references explorer.profile (user_id) on delete cascade,
  country text not null references geo.country (code),
  from_name text not null check (length(btrim(from_name)) between 2 and 80),
  to_name text not null check (length(btrim(to_name)) between 2 and 80),
  type text check (length(type) <= 40),
  fare numeric(12, 2) check (fare > 0),
  stand_note text check (length(stand_note) <= 80),
  status text not null default 'pending' check (status in ('pending', 'used', 'not_used')),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index route_suggestion_waiting on explorer.route_suggestion (created_at) where status = 'pending';
create index route_suggestion_user on explorer.route_suggestion (user_id, created_at desc);

-- One for each person, route, way and day there. Sent again the same day, the newer amount stands. 10 a day in all.
create function explorer.send_fare_report(p_user uuid, p_route uuid, p_way text, p_amount numeric, p_paid text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_usual numeric; v_day date;
begin
  select w.amount, (now() at time zone c.time_zone)::date into v_usual, v_day from places.live_way w join geo.country c on c.code = w.country where w.route_id = p_route and w.way = p_way;
  if v_usual is null then return 'missing'; end if;
  perform 1 from explorer.profile where user_id = p_user for update;
  if not exists (select 1 from explorer.fare_report where user_id = p_user and route_id = p_route and way = p_way and day = v_day)
    and (select count(*) from explorer.fare_report where user_id = p_user and created_at > now() - interval '1 day') >= 10 then return 'full'; end if;
  insert into explorer.fare_report (user_id, route_id, way, day, amount, usual, far_off, paid)
  values (p_user, p_route, p_way, v_day, p_amount, v_usual, p_amount < v_usual / 4 or p_amount > v_usual * 4, p_paid)
  on conflict (user_id, route_id, way, day) do update set amount = excluded.amount, usual = excluded.usual, far_off = excluded.far_off, paid = excluded.paid where fare_report.status = 'pending';
  return 'ok';
end $$;

-- 11. Closed to everyone but the server.
do $$
declare t text; f regprocedure;
begin
  foreach t in array array['places.transport_type', 'places.route', 'places.route_way', 'places.route_stand', 'places.route_fare', 'explorer.fare_report', 'explorer.route_suggestion'] loop
    execute format('alter table %s enable row level security', t);
    execute format('revoke all on %s from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on %s to service_role', t);
  end loop;
  revoke all on places.live_way from public, anon, authenticated;
  grant select on places.live_way to service_role;
  foreach f in array array['geo.plug_town(text)', 'places.route_stands(uuid, text)', 'places.plug_trip(text)', 'places.towns_from(text)', 'places.plug_go(text, text, double precision, double precision)',
    'places.plug_destinations(text, text, text, integer)', 'places.plug_ways(text, text, text, double precision, double precision)', 'places.plug_taxis(text, text, double precision, double precision, integer)',
    'places.plug_place(text)', 'places.plug_help(text, double precision, double precision)', 'explorer.save_item(uuid, text, text)', 'explorer.saved_trips(uuid)', 'explorer.send_fare_report(uuid, uuid, text, numeric, text)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';

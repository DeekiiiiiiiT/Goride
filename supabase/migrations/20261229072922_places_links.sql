-- Places step 2 (docs/plans/places-architecture.md): a place can be AT another one (an ATM at a gas station), added in any order.
-- Roam only suggests; a person saving it makes the link. A link never decides what is shown: each place is checked on its own.
-- No kind, brand or country is named in these functions: which kinds can hold others is set on the kind.
-- Undo: drop the table, the triggers and the functions. No place is lost.
set local lock_timeout = '5s';

-- 1. What each kind can do. Both can be changed in Dominion, Categories.
alter table places.place_type
  add column if not exists can_host boolean not null default true,
  add column if not exists can_be_at boolean not null default true;
comment on column places.place_type.can_host is 'Other places can be at one of these.';
comment on column places.place_type.can_be_at is 'One of these can be at another place.';
update places.place_type set can_host = false where slug in ('atm', 'bus_stop', 'taxi_stand', 'toll_plaza', 'public_restroom', 'roadside_assistance');
-- Stops, terminals and centres have their own links (stand_centre); a station, a plaza or a beach is not inside something else.
update places.place_type set can_be_at = false where slug in ('bus_stop', 'bus_terminal', 'transport_centre', 'toll_plaza', 'gas_station', 'beach');

-- 2. The links. One place is at one place at a time; those can stack (pharmacy in a supermarket in a mall).
create table if not exists places.place_link (
  id uuid primary key default gen_random_uuid(),
  child_id text not null references places.place (id) on delete cascade,
  host_id text not null references places.place (id) on delete cascade,
  state text not null check (state in ('confirmed', 'rejected', 'ended')),
  apart_ok boolean not null default true,
  actor text,
  reason text,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (child_id <> host_id),
  check ((state = 'ended') = (ended_at is not null))
);
comment on table places.place_link is 'child is at host. confirmed = now. rejected = staff said it is not there, so it is not suggested again. ended = it was.';
comment on column places.place_link.apart_ok is 'False after a pin moves: when the child is then outside the host''s circle, Review asks if it is still there.';
create unique index if not exists place_link_one_host on places.place_link (child_id) where state = 'confirmed';
create unique index if not exists place_link_pair on places.place_link (child_id, host_id) where state <> 'ended';
create index if not exists place_link_host on places.place_link (host_id) where state <> 'ended';
create index if not exists place_link_apart on places.place_link (id) where state = 'confirmed' and not apart_ok;
alter table places.place_link enable row level security;
revoke all on places.place_link from public, anon, authenticated;
grant select on places.place_link to service_role;

-- 3. What could be here. "close" is near enough to be filled in when it is the only one.
create or replace function places.circle_of(p places.place) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(p.geofence_m, (select t.default_geofence_m from places.place_type t where t.slug = p.place_type), 50)
$$;

/* The same place already on the list: same kind, inside its circle, and the same brand. A different brand is a different place; with no brand, ask. */
create or replace function places.same_place(p_lat double precision, p_lng double precision, p_type text, p_brand uuid, p_except text default null, p_statuses text[] default array['verified', 'pending', 'learnt'])
returns table (id text, name text, place_type text, status text, distance_m double precision, lat double precision, lng double precision, brand_id uuid)
language sql stable security definer set search_path = '' as $$
  with pin as (select public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography as at)
  select p.id, p.name, p.place_type, p.status, public.st_distance(p.geog, pin.at), p.lat, p.lng, p.brand_id
  from places.place p cross join pin
  where p.place_type = p_type and p.status = any (p_statuses) and p.pin_state <> 'offset' and p.id is distinct from nullif(p_except, '')
    and public.st_dwithin(p.geog, pin.at, 2000) and public.st_distance(p.geog, pin.at) <= places.circle_of(p)
    and (p.brand_id is null or p_brand is null or p.brand_id = p_brand)
    and not exists (select 1 from places.place_not_duplicate n where (n.place_a = p.id and n.place_b = p_except) or (n.place_b = p.id and n.place_a = p_except))
  order by 5, 1
$$;

/* Open places a pin could be at: a kind with a wider circle than this one, whose circle covers the pin. */
create or replace function places.hosts_at(p_lat double precision, p_lng double precision, p_type text, p_except text default null)
returns table (id text, name text, place_type text, status text, distance_m double precision, close boolean)
language sql stable security definer set search_path = '' as $$
  with pin as (select public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography as at, geo.country_at(p_lat, p_lng) as country),
  mine as (select t.default_geofence_m as circle from places.place_type t where t.slug = p_type and t.can_be_at)
  select p.id, p.name, p.place_type, p.status, public.st_distance(p.geog, pin.at), public.st_distance(p.geog, pin.at) <= 60
  from places.place p join places.place_type t on t.slug = p.place_type and t.can_host cross join pin cross join mine
  where p.status in ('verified', 'pending', 'learnt') and p.id is distinct from nullif(p_except, '') and p.country = pin.country
    and t.default_geofence_m > mine.circle
    and public.st_dwithin(p.geog, pin.at, 2000) and public.st_distance(p.geog, pin.at) <= places.circle_of(p)
    and not exists (select 1 from places.place_link l where l.child_id = p_except and l.host_id = p.id and l.state = 'rejected')
  order by 5, 1 limit 12
$$;

/* The other way round: what is already on the list inside this one's circle. */
create or replace function places.guests_at(p_lat double precision, p_lng double precision, p_type text, p_circle integer default null, p_except text default null)
returns table (id text, name text, place_type text, status text, distance_m double precision, close boolean, at_id text, at_name text)
language sql stable security definer set search_path = '' as $$
  with pin as (select public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography as at, geo.country_at(p_lat, p_lng) as country),
  mine as (select t.default_geofence_m as wide, coalesce(p_circle, t.default_geofence_m) as circle from places.place_type t where t.slug = p_type and t.can_host)
  select p.id, p.name, p.place_type, p.status, public.st_distance(p.geog, pin.at), public.st_distance(p.geog, pin.at) <= 60 and l.id is null, h.id, h.name
  from places.place p join places.place_type t on t.slug = p.place_type and t.can_be_at cross join pin cross join mine
    left join places.place_link l on l.child_id = p.id and l.state = 'confirmed' left join places.place h on h.id = l.host_id
  where p.status in ('verified', 'pending', 'learnt') and p.id is distinct from nullif(p_except, '') and p.country = pin.country
    and t.default_geofence_m < mine.wide and (l.id is null or l.host_id is distinct from p_except)
    and public.st_dwithin(p.geog, pin.at, least(mine.circle, 2000))
    and not exists (select 1 from places.place_link n where n.child_id = p.id and n.host_id = p_except and n.state = 'rejected')
    and not exists (select 1 from places.stand_centre s where s.stand_id = p.id)
  order by 5, 1 limit 12
$$;

-- 4. The one way a link is made, moved or ended.
create or replace function places.link_note(p_child text, p_actor text, p_note text) returns void
language sql security definer set search_path = '' as $$
  insert into fleet.master_change_log (dataset, record_id, action, before_json, after_json, actor, reason) values ('place', p_child, 'update', null, null, nullif(p_actor, ''), p_note)
$$;

create or replace function places.save_link(p_child text, p_host text, p_actor text, p_reason text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c places.place; h places.place; now_at places.place_link; link uuid; kind text;
begin
  -- Two people linking at once take turns, so a circle can't slip in between them.
  perform pg_advisory_xact_lock(20261229, 2);
  select * into c from places.place where id = places.live_id(p_child) for update;
  if c.id is null then raise exception using errcode = 'PT409', message = 'That place is gone'; end if;
  select * into now_at from places.place_link where child_id = c.id and state = 'confirmed';

  if nullif(p_host, '') is null then
    if now_at.id is null then return null; end if;
    if nullif(btrim(p_reason), '') is null then raise exception using errcode = 'PT409', message = 'Say why it is not there any more'; end if;
    update places.place_link set state = 'ended', ended_at = now(), updated_at = now(), actor = p_actor, reason = btrim(p_reason) where id = now_at.id;
    perform places.link_note(c.id, p_actor, 'No longer at ' || (select name from places.place where id = now_at.host_id) || ': ' || btrim(p_reason));
    return null;
  end if;

  select * into h from places.place where id = places.live_id(p_host);
  if h.id is null then raise exception using errcode = 'PT409', message = 'That place is gone'; end if;
  if h.id = c.id then raise exception using errcode = 'PT409', message = 'A place can''t be at itself'; end if;
  if now_at.host_id = h.id then
    update places.place_link set apart_ok = true, updated_at = now() where id = now_at.id and not apart_ok;
    return now_at.id;
  end if;
  if h.status not in ('verified', 'pending', 'learnt') then raise exception using errcode = 'PT409', message = h.name || ' is closed or was turned down'; end if;
  if c.country is distinct from h.country then raise exception using errcode = 'PT409', message = 'These two places are in different countries'; end if;
  select label into kind from places.place_type where slug = h.place_type and not can_host;
  if kind is not null then raise exception using errcode = 'PT409', message = 'Nothing can be at this kind of place: ' || kind; end if;
  select label into kind from places.place_type where slug = c.place_type and not can_be_at;
  if kind is not null then raise exception using errcode = 'PT409', message = 'This kind of place is always on its own: ' || kind; end if;
  if exists (select 1 from places.stand_centre where stand_id = c.id) then raise exception using errcode = 'PT409', message = c.name || ' is already in a transport centre'; end if;
  if exists (
    with recursive up (id) as (select h.id union select l.host_id from places.place_link l join up on l.child_id = up.id where l.state = 'confirmed')
    select 1 from up where id = c.id
  ) then raise exception using errcode = 'PT409', message = h.name || ' is already at ' || c.name; end if;

  if now_at.id is not null then
    update places.place_link set state = 'ended', ended_at = now(), updated_at = now(), actor = p_actor, reason = 'Now at ' || h.name where id = now_at.id;
  end if;
  insert into places.place_link (child_id, host_id, state, actor, reason) values (c.id, h.id, 'confirmed', p_actor, nullif(btrim(p_reason), ''))
    on conflict (child_id, host_id) where state <> 'ended'
    do update set state = 'confirmed', apart_ok = true, actor = excluded.actor, reason = excluded.reason, started_at = now(), updated_at = now()
    returning id into link;
  perform places.link_note(c.id, p_actor, 'At ' || h.name);
  return link;
end $$;

/* Staff said it is not there, so it isn't suggested again. A link that is on stays on. */
create or replace function places.not_at(p_child text, p_host text, p_actor text) returns void
language sql security definer set search_path = '' as $$
  insert into places.place_link (child_id, host_id, state, actor)
    select c.id, h.id, 'rejected', p_actor from places.place c, places.place h where c.id = places.live_id(p_child) and h.id = places.live_id(p_host) and c.id <> h.id
    on conflict do nothing
$$;

/* Everything one form says about a place's links, all or nothing:
   at (an id, or null for on its own), not_at, here, not_here, another (looks the same, but isn't). */
create or replace function places.save_links(p_id text, p_links jsonb, p_actor text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare other text;
begin
  if coalesce(p_links, '{}') = '{}' then return; end if;
  for other in select jsonb_array_elements_text(coalesce(p_links -> 'another', '[]')) loop
    insert into places.place_not_duplicate (place_a, place_b, reason, actor)
      select least(p.id collate "C", p_id collate "C"), greatest(p.id collate "C", p_id collate "C"), 'Added as another one', p_actor from places.place p where p.id = other and p.id <> p_id on conflict do nothing;
  end loop;
  -- Taken off first, so "not there" can be kept for the place it was at.
  if p_links ? 'at' then perform places.save_link(p_id, p_links ->> 'at', p_actor, coalesce(nullif(btrim(p_reason), ''), 'On its own')); end if;
  for other in select jsonb_array_elements_text(coalesce(p_links -> 'not_at', '[]')) loop perform places.not_at(p_id, other, p_actor); end loop;
  for other in select jsonb_array_elements_text(coalesce(p_links -> 'not_here', '[]')) loop perform places.not_at(other, p_id, p_actor); end loop;
  for other in select jsonb_array_elements_text(coalesce(p_links -> 'here', '[]')) loop perform places.save_link(other, p_id, p_actor, p_reason); end loop;
end $$;

-- 5. Adding a place and saying what it is at happen together. Sent twice with the same id, it is added once.
create or replace function places.add_place(p_id text, p_row jsonb, p_facilities jsonb, p_links jsonb, p_actor text, p_reason text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_id !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then raise exception 'A new place needs an id'; end if;
  perform set_config('app.actor', coalesce(p_actor, ''), true);
  perform set_config('app.reason', coalesce(p_reason, ''), true);
  insert into places.place (id, place_type, name, lat, lng, address, phone, website, brand_id, geofence_m, attributes, pin_state, status, origin_app)
  values (p_id, p_row ->> 'place_type', p_row ->> 'name', (p_row ->> 'lat')::double precision, (p_row ->> 'lng')::double precision, nullif(p_row ->> 'address', ''), nullif(p_row ->> 'phone', ''), nullif(p_row ->> 'website', ''),
    nullif(p_row ->> 'brand_id', '')::uuid, nullif(p_row ->> 'geofence_m', '')::integer, coalesce(p_row -> 'attributes', '{}'), coalesce(p_row ->> 'pin_state', 'unchecked'), 'pending', 'manual')
  on conflict (id) do nothing;
  if not found then return false; end if;
  if jsonb_typeof(p_facilities) = 'array' then perform places.save_register_update(p_id, '{}', p_facilities, p_actor, p_reason, null, null); end if;
  perform places.save_links(p_id, p_links, p_actor, p_reason);
  return true;
end $$;

-- 6. What a place's page shows.
create or replace function places.place_links(p_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (select p, places.circle_of(p) as circle from places.place p where p.id = p_id),
  at as (
    select jsonb_build_object('id', h.id, 'name', h.name, 'place_type', h.place_type, 'status', h.status, 'distance_m', round(public.st_distance(h.geog, (me.p).geog)),
      'moved', not l.apart_ok and public.st_distance(h.geog, (me.p).geog) > places.circle_of(h)) as row
    from me join places.place_link l on l.child_id = p_id and l.state = 'confirmed' join places.place h on h.id = l.host_id
  )
  select jsonb_build_object(
    'at', (select row from at),
    'centre', (select jsonb_build_object('id', p.id, 'name', p.name, 'place_type', p.place_type, 'status', p.status) from places.stand_centre s join places.place p on p.id = places.live_id(s.centre_id) where s.stand_id = p_id),
    'here', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'place_type', c.place_type, 'status', c.status, 'brand', b.name, 'logo', b.logo_url, 'distance_m', round(public.st_distance(c.geog, (me.p).geog))) order by c.name, c.id)
      from me, places.place_link l join places.place c on c.id = l.child_id left join places.brand b on b.id = c.brand_id where l.host_id = p_id and l.state = 'confirmed'), '[]'),
    'maybe_at', case when exists (select 1 from at) or exists (select 1 from places.stand_centre where stand_id = p_id) then '[]' else coalesce((select jsonb_agg(to_jsonb(x) order by x.distance_m) from me, places.hosts_at((me.p).lat, (me.p).lng, (me.p).place_type, p_id) x), '[]') end,
    'maybe_here', coalesce((select jsonb_agg(to_jsonb(x) order by x.distance_m) from me, places.guests_at((me.p).lat, (me.p).lng, (me.p).place_type, me.circle, p_id) x where x.at_id is null), '[]'))
  from me where (me.p).status in ('verified', 'pending', 'learnt', 'closed')
$$;

/* For Review: a pin moved, and the place is now outside the circle of the one it is at. */
create or replace function places.links_apart() returns table (id uuid, child_id text, child_name text, child_type text, host_id text, host_name text, host_type text, distance_m double precision, moved_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.id, c.id, c.name, c.place_type, h.id, h.name, h.place_type, public.st_distance(c.geog, h.geog), l.updated_at
  from places.place_link l join places.place c on c.id = l.child_id join places.place h on h.id = l.host_id
  where l.state = 'confirmed' and not l.apart_ok and public.st_distance(c.geog, h.geog) > places.circle_of(h)
    and c.status in ('verified', 'pending', 'learnt') and h.status in ('verified', 'pending', 'learnt')
  order by l.updated_at limit 100
$$;

create or replace function places.pin_moved() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update places.place_link set apart_ok = false, updated_at = now() where state = 'confirmed' and apart_ok and new.id in (child_id, host_id);
  return null;
end $$;
drop trigger if exists place_pin_moved on places.place;
create trigger place_pin_moved after update of lat, lng on places.place
  for each row when (new.lat is distinct from old.lat or new.lng is distinct from old.lng) execute function places.pin_moved();

-- 7. Joining: what was at the place that goes is at the one that is kept. One that would double, or go round in a circle, is ended.
create or replace function places.keep_place_links() returns trigger
language plpgsql security definer set search_path = '' as $$
declare l places.place_link; child text; host text;
begin
  for l in select * from places.place_link where new.id in (child_id, host_id) and state <> 'ended' order by (state = 'confirmed') desc, created_at loop
    child := case when l.child_id = new.id then new.duplicate_of else l.child_id end;
    host := case when l.host_id = new.id then new.duplicate_of else l.host_id end;
    if child = host
      or exists (select 1 from places.place_link o where o.id <> l.id and o.child_id = child and o.state <> 'ended' and (o.host_id = host or (o.state = 'confirmed' and l.state = 'confirmed')))
      or (l.state = 'confirmed' and exists (
        with recursive up (id) as (select host union select o.host_id from places.place_link o join up on o.child_id = up.id where o.state = 'confirmed' and o.id <> l.id)
        select 1 from up where id = child))
    then
      -- Already said the other way: a link that is on wins over "not there".
      if l.state = 'confirmed' and child <> host and not exists (select 1 from places.place_link o where o.child_id = child and o.state = 'confirmed' and o.id <> l.id)
        and exists (select 1 from places.place_link o where o.child_id = child and o.host_id = host and o.state = 'rejected') then
        delete from places.place_link where child_id = child and host_id = host and state = 'rejected';
        update places.place_link set child_id = child, host_id = host, updated_at = now() where id = l.id;
      else
        update places.place_link set state = 'ended', ended_at = now(), updated_at = now(), reason = 'The two places were joined' where id = l.id;
      end if;
    else
      update places.place_link set child_id = child, host_id = host, updated_at = now() where id = l.id;
    end if;
  end loop;
  return null;
end $$;
drop trigger if exists place_keep_place_links on places.place;
create trigger place_keep_place_links after update of duplicate_of on places.place
  for each row when (new.duplicate_of is not null and new.duplicate_of is distinct from old.duplicate_of) execute function places.keep_place_links();

-- 8. Checking a station follows the same rule for a copy next to it, and its country comes from the pin.
create or replace function places.station_verify_missing(p_place_id text) returns text[]
language plpgsql stable security definer set search_path = 'places', 'geo', 'public' as $$
declare p places.place; missing text[] := array[]::text[];
begin
  select * into p from places.place where id = p_place_id;
  if p.id is null then return array['Station not found']; end if;
  if nullif(btrim(p.name), '') is null then missing := array_append(missing, 'Name'::text); end if;
  if p.brand_id is null then missing := array_append(missing, 'Brand'::text); end if;
  -- The country's own map decides; a country without one (and the test copy) has only its box.
  if geo.country_at(p.lat, p.lng) is null
    or (places.parish_name_at(p.lat, p.lng) is null and exists (select 1 from geo.boundaries b where b.admin_level = 1 and b.pcode like p.country || '%'))
  then missing := array_append(missing, 'Pin inside the country'::text); end if;
  if p.pin_state <> 'confirmed' then missing := array_append(missing, 'Pin checked'::text); end if;
  if exists (
    select 1 from places.place o
    where o.id <> p.id and o.place_type = p.place_type and o.status in ('pending', 'learnt', 'verified') and o.duplicate_of is null
      and public.st_dwithin(o.geog, p.geog, 50)
      and (o.brand_id is null or p.brand_id is null or o.brand_id = p.brand_id)
      and not exists (select 1 from places.place_not_duplicate n where (n.place_a = o.id and n.place_b = p.id) or (n.place_b = o.id and n.place_a = p.id))
  ) then missing := array_append(missing, 'No duplicate nearby'::text); end if;
  return missing;
end $$;

-- 9. Only the server.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'places'
    and p.proname in ('circle_of', 'same_place', 'hosts_at', 'guests_at', 'link_note', 'save_link', 'not_at', 'save_links', 'add_place', 'place_links', 'links_apart', 'pin_moved', 'keep_place_links', 'station_verify_missing') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
notify pgrst, 'reload schema';

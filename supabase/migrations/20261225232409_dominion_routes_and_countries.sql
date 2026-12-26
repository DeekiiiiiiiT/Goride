-- Dominion's Routes, Fares to check and Countries pages (docs/plans/roam-plug-revamp.md §4, §7, §10, §11).
-- Staff check a way of a route; only the owner puts it live. Nothing here publishes anything. Only the server calls any of this.

-- 1. What staff are working on, kept beside what is live. A fare from a file or from staff waits here until the owner publishes it.
alter table places.route add column type_sure boolean not null default true;
comment on column places.route.type_sure is 'False when it came from a file that did not say which kind of taxi. It must be checked before the route can go live.';
alter table places.route_way
  add column fare_next numeric(12, 2) check (fare_next > 0),
  add column fare_from text check (fare_from in ('file', 'staff', 'people')),
  add column fare_checked_at timestamptz,
  add column fare_checked_by uuid;
comment on column places.route_way.fare_next is 'The fare waiting to go live. The one people see is in route_fare.';

create table places.route_change (
  id bigint generated always as identity primary key,
  route_id uuid not null references places.route (id) on delete cascade,
  way text check (way in ('ab', 'ba')),
  what text not null check (what in ('added', 'loaded', 'published', 'taken_down', 'fare', 'stand', 'kind', 'via', 'ready', 'goes_back', 'not_back')),
  was text, now text, reason text,
  actor uuid, at timestamptz not null default clock_timestamp()
);
comment on table places.route_change is 'A route''s history. Rows are only added.';
create index route_change_route on places.route_change (route_id, id desc);

-- 2. The other ways people spell a town. One list for the file upload and for Roam Plug's town search.
create table geo.town_name (
  country text not null references geo.country (code),
  area text not null default '',
  spelling text not null check (length(btrim(spelling)) between 2 and 80),
  key text not null check (key <> ''),
  pcode text not null references geo.boundaries (pcode) on delete cascade,
  added_by uuid, added_at timestamptz not null default now(),
  primary key (country, area, key)
);
comment on table geo.town_name is 'Another spelling of a town. The area is the one in the file, so the same name in two parishes can mean two towns.';
create index town_name_pcode on geo.town_name (pcode);

-- 3. Every row of an uploaded file, and what became of it. The same row counts once.
create table places.route_file (
  id uuid primary key default gen_random_uuid(),
  country text not null references geo.country (code),
  name text not null check (length(name) between 1 and 200),
  rows integer not null, loaded integer not null default 0, left_out integer not null default 0,
  loaded_by uuid, loaded_at timestamptz not null default now()
);
create table places.route_file_row (
  country text not null references geo.country (code),
  key text not null,
  file_id uuid not null references places.route_file (id) on delete cascade,
  n integer not null, area text, from_name text, to_name text, via text, type text, fare numeric(12, 2),
  outcome text not null check (outcome in ('loaded', 'same', 'kept_ours', 'no_town', 'unreadable')),
  route_id uuid references places.route (id) on delete set null,
  primary key (country, key)
);
create index route_file_row_file on places.route_file_row (file_id);
create index route_file_row_route on places.route_file_row (route_id);

-- 4. A country starts with only its name. Everything else is filled in before it can be switched on.
alter table geo.country
  alter column min_lat drop not null, alter column max_lat drop not null, alter column min_lng drop not null, alter column max_lng drop not null,
  alter column currency drop not null, alter column money_sign drop not null, alter column time_zone drop not null, alter column area_name drop not null, alter column area_name_plural drop not null,
  alter column dial_code drop not null, alter column phone_pattern drop not null, alter column phone_example drop not null,
  add column papers text[] not null default '{}' check (papers <@ array['fitness', 'registration']),
  add constraint country_whole_before_live check (status = 'building' or (min_lat is not null and max_lat is not null and min_lng is not null and max_lng is not null and currency is not null and money_sign is not null
    and time_zone is not null and area_name is not null and area_name_plural is not null and dial_code is not null and phone_pattern is not null and phone_example is not null));
comment on column geo.country.papers is 'The papers a vehicle needs there. Roam Plug scans both, so a country needs both before it can be switched on.';
update geo.country set papers = '{fitness,registration}' where code = 'JM';
grant insert, update on geo.country to service_role;
grant insert, update on places.transport_type to service_role;
grant update on explorer.app_setting to service_role;

create or replace function geo.check_country() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.time_zone is not null then perform now() at time zone new.time_zone; end if;
  if new.phone_example is not null and new.phone_pattern is not null and regexp_replace(new.phone_example, '[^0-9]', '', 'g') !~ new.phone_pattern then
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

-- 5. A way as Dominion sees it, live or not.
create view places.desk_way with (security_invoker = true) as
  select r.id as route_id, w.way, r.country, r.type, r.type_sure, r.via, r.updated_at, w.state, w.published_at,
    case w.way when 'ab' then r.town_a else r.town_b end as from_town, case w.way when 'ab' then r.town_b else r.town_a end as to_town,
    case w.way when 'ab' then 'a' else 'b' end as from_end,
    f.amount as live_fare, f.checked_on, w.fare_next, w.fare_from, w.fare_checked_at is not null as fare_checked, coalesce(w.fare_next, f.amount) as fare,
    exists (select 1 from places.route_stand s join places.public_place v on v.id = s.place_id where s.route_id = r.id and s.route_end = case w.way when 'ab' then 'a' else 'b' end) as has_stand
  from places.route r join places.route_way w on w.route_id = r.id
  left join places.route_fare f on f.route_id = r.id and f.way = w.way and f.ended_at is null;

-- Everything a way needs before it can be ready: the kind of taxi, a stand on the map, and a fare a person checked.
create function places.way_missing(p_route uuid, p_way text) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[case when not type_sure then 'kind' end, case when not has_stand then 'stand' end,
    case when not (case when fare_next is null then live_fare is not null else fare_checked end) then 'fare' end], null)
  from places.desk_way where route_id = p_route and way = p_way;
$$;

-- 6. Routes home. Each number is the number of rows the list shows for the same filter.
create function places.desk_home(p_country text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with w as (select * from places.desk_way where country = p_country),
  town as (select t.pcode, count(*) as total, count(*) filter (where w.state = 'published') as published from w cross join lateral (values (w.from_town), (w.to_town)) t (pcode) group by t.pcode)
  select jsonb_build_object('total', (select count(*) from w), 'published', (select count(*) from w where state = 'published'), 'to_check', (select count(*) from w where state = 'to_check'), 'ready', (select count(*) from w where state = 'ready' or (state = 'published' and fare_next is not null and fare_checked)),
    'no_stand', (select count(*) from w where state in ('to_check', 'ready', 'published') and not has_stand), 'no_fare', (select count(*) from w where state in ('to_check', 'ready', 'published') and fare is null),
    'towns', (select coalesce(jsonb_agg(jsonb_build_object('id', t.pcode, 'name', b.name, 'total', t.total, 'published', t.published) order by t.total desc, b.name), '[]'::jsonb) from (select * from town order by total desc, pcode limit 8) t join geo.boundaries b on b.pcode = t.pcode),
    'fares', (select count(*) from (select distinct f.route_id, f.way from explorer.fare_report f join places.route r on r.id = f.route_id where f.status = 'pending' and r.country = p_country) x),
    'suggestions', (select count(distinct lower(regexp_replace(from_name, '[^[:alnum:]]', '', 'g')) || '|' || lower(regexp_replace(to_name, '[^[:alnum:]]', '', 'g'))) from explorer.route_suggestion where status = 'pending' and country = p_country),
    'reports', (select count(distinct x.place_id) from explorer.place_report x join places.place p on p.id = x.place_id where x.status = 'pending' and p.country = p_country));
$$;

create function places.desk_list(p_country text, p_words text, p_town text, p_type text, p_state text, p_page integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  with q as (select lower(btrim(coalesce(p_words, ''))) as words),
  found as (
    select w.*, a.name as from_name, b.name as to_name from places.desk_way w join geo.boundaries a on a.pcode = w.from_town join geo.boundaries b on b.pcode = w.to_town cross join q
    where w.country = p_country and (coalesce(p_town, '') = '' or p_town in (w.from_town, w.to_town)) and (coalesce(p_type, '') = '' or w.type = p_type)
      and (q.words = '' or strpos(lower(a.name), q.words) > 0 or strpos(lower(b.name), q.words) > 0 or strpos(lower(coalesce(w.via, '')), q.words) > 0)
      and case coalesce(p_state, '') when '' then true when 'no_stand' then w.state in ('to_check', 'ready', 'published') and not w.has_stand when 'no_fare' then w.state in ('to_check', 'ready', 'published') and w.fare is null
        when 'ready' then w.state = 'ready' or (w.state = 'published' and w.fare_next is not null and w.fare_checked) else w.state = p_state end),
  part as (select * from found order by from_name <> coalesce((select name from geo.boundaries where pcode = p_town), from_name), from_name, to_name, coalesce(via, ''), route_id, way limit 50 offset (greatest(p_page, 1) - 1) * 50)
  select jsonb_build_object('total', (select count(*) from found), 'rows', (select coalesce(jsonb_agg(jsonb_build_object('route', p.route_id, 'way', p.way, 'type', p.type, 'from', p.from_name, 'to', p.to_name, 'via', p.via,
      'fare', p.fare, 'state', p.state, 'waiting', p.state = 'published' and p.fare_next is not null) order by p.from_name <> coalesce((select name from geo.boundaries where pcode = p_town), p.from_name), p.from_name, p.to_name, coalesce(p.via, ''), p.route_id, p.way), '[]'::jsonb) from part p));
$$;

create function places.desk_route(p_route uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'country', r.country, 'type', r.type, 'type_sure', r.type_sure, 'via', r.via, 'seen', r.updated_at, 'a', geo.plug_town(r.town_a), 'b', geo.plug_town(r.town_b),
    'ways', (select jsonb_object_agg(w.way, jsonb_build_object('state', w.state, 'live_fare', w.live_fare, 'checked_on', w.checked_on, 'fare_next', w.fare_next, 'fare_from', w.fare_from, 'fare_checked', w.fare_checked, 'missing', to_jsonb(places.way_missing(w.route_id, w.way)),
      'stands', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'type', p.place_type, 'lat', p.lat, 'lng', p.lng, 'on_map', v.id is not null) order by p.name, p.id), '[]'::jsonb)
        from places.route_stand s join places.place p on p.id = s.place_id left join places.public_place v on v.id = p.id where s.route_id = w.route_id and s.route_end = w.from_end))) from places.desk_way w where w.route_id = r.id),
    'history', (select coalesce(jsonb_agg(to_jsonb(h) order by h.id desc), '[]'::jsonb) from (select id, way, what, was, now, reason, actor, at from places.route_change where route_id = r.id order by id desc limit 50) h))
  from places.route r where r.id = p_route;
$$;

-- 7. Saving. Every change says which version it was looking at, so nobody writes over someone else's work.
create function places.hold_route(p_route uuid, p_seen timestamptz) returns places.route
language plpgsql security definer set search_path = '' as $$
declare r places.route;
begin
  select * into r from places.route where id = p_route for update;
  if r.id is null then raise exception using errcode = 'PT404', message = 'That route is gone'; end if;
  if r.updated_at is distinct from p_seen then raise exception using errcode = 'PT409', message = 'Someone else just changed this route'; end if;
  return r;
end $$;

create function places.add_route(p_country text, p_type text, p_from text, p_to text, p_via text, p_fare numeric, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_via text := nullif(regexp_replace(btrim(coalesce(p_via, '')), '\s+', ' ', 'g'), '');
begin
  if p_from = p_to then raise exception using errcode = 'PT400', message = 'Choose two different towns'; end if;
  if geo.plug_town(p_from) is null or geo.plug_town(p_to) is null or left(p_from, 2) <> p_country or left(p_to, 2) <> p_country then raise exception using errcode = 'PT400', message = 'Choose both towns from the list'; end if;
  if not exists (select 1 from places.transport_type where country = p_country and slug = p_type) then raise exception using errcode = 'PT400', message = 'Choose the kind of taxi'; end if;
  insert into places.route (country, type, town_a, town_b, via) values (p_country, p_type, p_from, p_to, v_via) on conflict do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from places.route where country = p_country and type = p_type and least(town_a, town_b) = least(p_from, p_to) and greatest(town_a, town_b) = greatest(p_from, p_to) and lower(coalesce(btrim(via), '')) = lower(coalesce(v_via, ''));
    return jsonb_build_object('id', v_id, 'already', true);
  end if;
  insert into places.route_way (route_id, way, state, fare_next, fare_from, fare_checked_at, fare_checked_by) values
    (v_id, 'ab', 'to_check', p_fare, case when p_fare is not null then 'staff' end, case when p_fare is not null then now() end, case when p_fare is not null then p_actor end), (v_id, 'ba', 'unknown', null, null, null, null);
  insert into places.route_change (route_id, way, what, now, actor) values (v_id, 'ab', 'added', p_fare::text, p_actor);
  return jsonb_build_object('id', v_id, 'already', false);
end $$;

-- A checked fare goes live: the old one ends and stays in the history. The same amount again only gets a new date.
create function places.put_fare_live(p_route uuid, p_way text) returns void
language plpgsql security definer set search_path = '' as $$
declare w places.route_way; v_now numeric; v_money text; v_day date;
begin
  select * into w from places.route_way where route_id = p_route and way = p_way for update;
  if w.fare_next is null then return; end if;
  select c.currency, (w.fare_checked_at at time zone c.time_zone)::date into v_money, v_day from places.route r join geo.country c on c.code = r.country where r.id = p_route;
  select amount into v_now from places.route_fare where route_id = p_route and way = p_way and ended_at is null;
  if v_now = w.fare_next then update places.route_fare set checked_on = v_day, checked_by = w.fare_checked_by where route_id = p_route and way = p_way and ended_at is null;
  else
    update places.route_fare set ended_at = now() where route_id = p_route and way = p_way and ended_at is null;
    insert into places.route_fare (route_id, way, amount, currency, checked_on, checked_by) values (p_route, p_way, w.fare_next, v_money, v_day, w.fare_checked_by);
  end if;
  update places.route_way set fare_next = null, fare_from = null, fare_checked_at = null, fare_checked_by = null where route_id = p_route and way = p_way;
end $$;

-- p_change: type, via, stands (ids at the end this way leaves from), fare, back (true, false or absent), back_fare, ready.
create function places.save_way(p_route uuid, p_way text, p_seen timestamptz, p_actor uuid, p_owner boolean, p_change jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare r places.route; w places.route_way; o places.route_way; v_end text := case p_way when 'ab' then 'a' else 'b' end; v_other text := case p_way when 'ab' then 'ba' else 'ab' end;
  v_live boolean; v_new text; v_ids text[]; v_was text; v_fare numeric; v_had numeric;
begin
  r := places.hold_route(p_route, p_seen);
  select * into w from places.route_way where route_id = p_route and way = p_way;
  if w.route_id is null then raise exception using errcode = 'PT404', message = 'That route is gone'; end if;
  select exists (select 1 from places.route_way where route_id = p_route and state = 'published') into v_live;

  if p_change ? 'type' then
    v_new := p_change ->> 'type';
    if not exists (select 1 from places.transport_type where country = r.country and slug = v_new) then raise exception using errcode = 'PT400', message = 'Choose the kind of taxi'; end if;
    if v_new <> r.type and v_live and not p_owner then raise exception using errcode = 'PT403', message = 'People see this route now. Only the owner can change its kind'; end if;
    begin update places.route set type = v_new, type_sure = true where id = p_route;
    exception when unique_violation then raise exception using errcode = 'PT409', message = 'That route is already here'; end;
    if v_new <> r.type then insert into places.route_change (route_id, what, was, now, actor) values (p_route, 'kind', r.type, v_new, p_actor); end if;
  end if;
  if p_change ? 'via' then
    v_new := nullif(regexp_replace(btrim(coalesce(p_change ->> 'via', '')), '\s+', ' ', 'g'), '');
    if v_new is distinct from r.via then
      if v_live and not p_owner then raise exception using errcode = 'PT403', message = 'People see this route now. Only the owner can change where it passes'; end if;
      begin update places.route set via = v_new where id = p_route;
      exception when unique_violation then raise exception using errcode = 'PT409', message = 'That route is already here'; end;
      insert into places.route_change (route_id, what, was, now, actor) values (p_route, 'via', r.via, v_new, p_actor);
    end if;
  end if;
  if p_change ? 'stands' then
    select coalesce(array_agg(distinct x), '{}') into v_ids from jsonb_array_elements_text(p_change -> 'stands') x;
    if exists (select 1 from unnest(v_ids) x where not exists (select 1 from places.place p where p.id = x and p.country = r.country and p.place_type in ('taxi_stand', 'bus_terminal', 'bus_stop') and p.status in ('verified', 'pending', 'learnt'))) then
      raise exception using errcode = 'PT400', message = 'Choose a stand from the list'; end if;
    if w.state = 'published' and not exists (select 1 from places.public_place where id = any (v_ids)) then raise exception using errcode = 'PT409', message = 'People see this way now, so it needs a stand on the map'; end if;
    select string_agg(p.name, ', ' order by p.name) into v_was from places.route_stand s join places.place p on p.id = s.place_id where s.route_id = p_route and s.route_end = v_end;
    delete from places.route_stand where route_id = p_route and route_end = v_end and place_id <> all (v_ids);
    insert into places.route_stand (route_id, route_end, place_id) select p_route, v_end, x from unnest(v_ids) x on conflict do nothing;
    select string_agg(p.name, ', ' order by p.name) into v_new from places.route_stand s join places.place p on p.id = s.place_id where s.route_id = p_route and s.route_end = v_end;
    if v_new is distinct from v_was then insert into places.route_change (route_id, way, what, was, now, actor) values (p_route, p_way, 'stand', v_was, v_new, p_actor); end if;
  end if;
  if p_change ? 'fare' then
    v_fare := (p_change ->> 'fare')::numeric;
    select amount into v_had from places.route_fare where route_id = p_route and way = p_way and ended_at is null;
    update places.route_way set fare_next = v_fare, fare_from = 'staff', fare_checked_at = now(), fare_checked_by = p_actor where route_id = p_route and way = p_way;
    if v_fare is distinct from coalesce(w.fare_next, v_had) then insert into places.route_change (route_id, way, what, was, now, actor) values (p_route, p_way, 'fare', coalesce(w.fare_next, v_had)::text, v_fare::text, p_actor); end if;
    -- The live fare looked at again and still right: only its date changes, so nothing has to wait for the owner.
    if v_fare = v_had and w.state = 'published' then perform places.put_fare_live(p_route, p_way); end if;
  end if;
  if p_change ? 'back' then
    select * into o from places.route_way where route_id = p_route and way = v_other for update;
    if (p_change ->> 'back')::boolean then
      if o.state in ('unknown', 'taken_down') then
        update places.route_way set state = 'to_check' where route_id = p_route and way = v_other;
        insert into places.route_change (route_id, way, what, actor) values (p_route, v_other, 'goes_back', p_actor);
        if p_change ->> 'back_fare' is not null then
          update places.route_way set fare_next = (p_change ->> 'back_fare')::numeric, fare_from = 'staff', fare_checked_at = now(), fare_checked_by = p_actor where route_id = p_route and way = v_other;
          insert into places.route_change (route_id, way, what, now, actor) values (p_route, v_other, 'fare', p_change ->> 'back_fare', p_actor);
        end if;
      end if;
    elsif o.state = 'published' then raise exception using errcode = 'PT409', message = 'People see the way back now. Take it down first';
    elsif o.state in ('to_check', 'ready') then
      update places.route_way set state = 'unknown' where route_id = p_route and way = v_other;
      insert into places.route_change (route_id, way, what, actor) values (p_route, v_other, 'not_back', p_actor);
    end if;
  end if;

  v_ids := places.way_missing(p_route, p_way);
  if coalesce((p_change ->> 'ready')::boolean, false) then
    if cardinality(v_ids) > 0 then raise exception using errcode = 'PT409', message = 'Check everything first', detail = array_to_string(v_ids, ','); end if;
    if w.state <> 'published' then
      update places.route_way set state = 'ready', checked_by = p_actor, checked_at = now() where route_id = p_route and way = p_way;
      if w.state <> 'ready' then insert into places.route_change (route_id, way, what, actor) values (p_route, p_way, 'ready', p_actor); end if;
    end if;
  elsif w.state in ('unknown', 'taken_down') or (w.state = 'ready' and cardinality(v_ids) > 0) then
    update places.route_way set state = 'to_check' where route_id = p_route and way = p_way;
  end if;
  update places.route set updated_at = clock_timestamp() where id = p_route;
end $$;

-- The owner's button: every way that is ready goes live, and so does a new fare on one that already is.
create function places.publish_route(p_route uuid, p_seen timestamptz, p_actor uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare w record; v_done integer := 0;
begin
  perform places.hold_route(p_route, p_seen);
  for w in select way, state from places.route_way where route_id = p_route and (state = 'ready' or (state = 'published' and fare_next is not null and fare_checked_at is not null)) order by way loop
    if cardinality(places.way_missing(p_route, w.way)) > 0 then raise exception using errcode = 'PT409', message = 'Check everything first', detail = array_to_string(places.way_missing(p_route, w.way), ','); end if;
    perform places.put_fare_live(p_route, w.way);
    update places.route_way set state = 'published', published_by = p_actor, published_at = now() where route_id = p_route and way = w.way;
    insert into places.route_change (route_id, way, what, now, actor) select p_route, w.way, 'published', amount::text, p_actor from places.route_fare where route_id = p_route and way = w.way and ended_at is null;
    v_done := v_done + 1;
  end loop;
  if v_done = 0 then raise exception using errcode = 'PT409', message = 'Nothing is ready yet'; end if;
  update places.route set updated_at = clock_timestamp() where id = p_route;
  return v_done;
end $$;

create function places.take_down_way(p_route uuid, p_way text, p_seen timestamptz, p_actor uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform places.hold_route(p_route, p_seen);
  update places.route_way set state = 'taken_down' where route_id = p_route and way = p_way and state = 'published';
  if not found then raise exception using errcode = 'PT409', message = 'It isn''t live'; end if;
  insert into places.route_change (route_id, way, what, reason, actor) values (p_route, p_way, 'taken_down', p_reason, p_actor);
  update places.route set updated_at = clock_timestamp() where id = p_route;
end $$;

-- 8. Stands: the ones near a town, and what leaves from one.
create function places.desk_stands(p_country text, p_town text, p_words text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with town as (select public.st_setsrid(public.st_makepoint(center_lng, center_lat), 4326)::public.geography as at from geo.boundaries where pcode = p_town),
  found as (select p.id, p.name, p.place_type as type, p.address, p.lat, p.lng, exists (select 1 from places.public_place v where v.id = p.id) as on_map, round(public.st_distance(p.geog, (select at from town))) as metres
    from places.place p where p.country = p_country and p.place_type in ('taxi_stand', 'bus_terminal', 'bus_stop') and p.status in ('verified', 'pending', 'learnt')
      and (btrim(coalesce(p_words, '')) = '' or strpos(lower(p.name), lower(btrim(p_words))) > 0)
      and (btrim(coalesce(p_words, '')) <> '' or p_town is null or public.st_dwithin(p.geog, (select at from town), 6000)))
  select coalesce(jsonb_agg(to_jsonb(f) order by f.metres nulls last, f.name, f.id), '[]'::jsonb) from (select * from found order by metres nulls last, name, id limit 30) f;
$$;
create function places.desk_stand_ways(p_place text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('route', w.route_id, 'way', w.way, 'type', w.type, 'to', b.name, 'via', w.via, 'fare', w.fare, 'state', w.state, 'waiting', w.state = 'published' and w.fare_next is not null) order by b.name, w.route_id), '[]'::jsonb)
  from places.route_stand s join places.desk_way w on w.route_id = s.route_id and w.from_end = s.route_end join geo.boundaries b on b.pcode = w.to_town where s.place_id = p_place and w.state <> 'unknown';
$$;

-- 9. What people sent. Counted, never named.
create function places.desk_fares(p_country text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with waiting as (select f.* from explorer.fare_report f join places.route r on r.id = f.route_id where f.status = 'pending' and r.country = p_country),
  grouped as (select route_id, way, mode() within group (order by amount) as paid, min(amount) as low, max(amount) as high, count(distinct user_id) as people, bool_or(far_off) as far_off, min(created_at) as first_at, max(created_at) as last_at from waiting group by route_id, way)
  select coalesce(jsonb_agg(jsonb_build_object('route', g.route_id, 'way', g.way, 'type', w.type, 'from', a.name, 'to', b.name, 'via', w.via, 'ours', w.live_fare, 'paid', g.paid, 'low', g.low, 'high', g.high, 'people', g.people, 'far_off', g.far_off, 'first_at', g.first_at, 'last_at', g.last_at, 'seen', w.updated_at) order by g.people desc, g.first_at, g.route_id, g.way), '[]'::jsonb)
  from grouped g join places.desk_way w on w.route_id = g.route_id and w.way = g.way join geo.boundaries a on a.pcode = w.from_town join geo.boundaries b on b.pcode = w.to_town;
$$;

-- Decides the reports that were on the screen; one that arrived since stays. The owner's choice goes live, staff's waits for the owner.
create function places.decide_fare(p_route uuid, p_way text, p_seen timestamptz, p_until timestamptz, p_amount numeric, p_reason text, p_actor uuid, p_owner boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_users uuid[]; v_was numeric; v_live boolean := false;
begin
  perform places.hold_route(p_route, p_seen);
  with done as (update explorer.fare_report set status = case when p_amount is null then 'not_used' else 'used' end, reason = p_reason, decided_at = now()
    where route_id = p_route and way = p_way and status = 'pending' and created_at <= p_until returning user_id)
  select array_agg(distinct user_id) into v_users from done;
  if v_users is null then raise exception using errcode = 'PT409', message = 'Someone already decided this one'; end if;
  if p_amount is not null then
    select fare into v_was from places.desk_way where route_id = p_route and way = p_way;
    update places.route_way set fare_next = p_amount, fare_from = 'people', fare_checked_at = now(), fare_checked_by = p_actor where route_id = p_route and way = p_way;
    insert into places.route_change (route_id, way, what, was, now, actor) values (p_route, p_way, 'fare', v_was::text, p_amount::text, p_actor);
    if p_owner and exists (select 1 from places.route_way where route_id = p_route and way = p_way and state = 'published') then
      perform places.put_fare_live(p_route, p_way); v_live := true;
      insert into places.route_change (route_id, way, what, now, actor) values (p_route, p_way, 'published', p_amount::text, p_actor);
    end if;
    update places.route set updated_at = clock_timestamp() where id = p_route;
  end if;
  return jsonb_build_object('users', to_jsonb(v_users), 'live', v_live);
end $$;

create function places.desk_place_reports(p_country text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('place', p.id, 'name', p.name, 'type', p.place_type, 'area', p.parish, 'phone', p.phone, 'last_at', g.last_at, 'people', g.people, 'said', g.said) order by g.people desc, g.first_at, p.id), '[]'::jsonb)
  from (select place_id, count(distinct user_id) as people, min(created_at) as first_at, max(created_at) as last_at,
      jsonb_agg(jsonb_build_object('what', what, 'grade', grade, 'price', price, 'note', note, 'at', created_at) order by created_at desc) as said
    from explorer.place_report where status = 'pending' group by place_id) g join places.place p on p.id = g.place_id where p.country = p_country;
$$;

-- 10. The upload: the server works out what each row means, this puts it in, all or nothing.
create function places.route_book(p_country text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'towns', (select coalesce(jsonb_agg(jsonb_build_array(b.pcode, b.name, a.name, b.center_lat, b.center_lng) order by b.pcode), '[]'::jsonb) from geo.boundaries b left join geo.boundaries a on a.pcode = geo.first_area(b.pcode)
      where b.admin_level = 3 and b.status = 'active' and b.center_lat is not null and b.center_lng is not null and left(b.pcode, 2) = p_country),
    'names', (select coalesce(jsonb_agg(jsonb_build_array(area, key, pcode)), '[]'::jsonb) from geo.town_name where country = p_country),
    'types', (select coalesce(jsonb_agg(jsonb_build_array(slug, name, short_name) order by sort), '[]'::jsonb) from places.transport_type where country = p_country),
    'routes', (select coalesce(jsonb_agg(jsonb_build_array(r.id, r.type, r.type_sure, r.town_a, r.town_b, r.via, ab.state, ab.fare, ba.state, ba.fare) order by r.created_at, r.id), '[]'::jsonb)
      from places.route r join places.desk_way ab on ab.route_id = r.id and ab.way = 'ab' join places.desk_way ba on ba.route_id = r.id and ba.way = 'ba' where r.country = p_country),
    'rows', (select coalesce(jsonb_object_agg(key, outcome), '{}'::jsonb) from places.route_file_row where country = p_country and outcome in ('loaded', 'same', 'kept_ours')));
$$;

create function places.load_route_file(p_country text, p_actor uuid, p_name text, p_rows jsonb, p_names jsonb, p_routes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_file uuid; x jsonb; f jsonb; v_id uuid; v_was numeric; v_new integer := 0; v_changed integer := 0; v_touched boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('places.route_file.' || p_country, 0));
  insert into places.route_file (country, name, rows, loaded_by) values (p_country, p_name, jsonb_array_length(p_rows), p_actor) returning id into v_file;
  insert into geo.town_name (country, area, spelling, key, pcode, added_by) select p_country, coalesce(n ->> 'area', ''), n ->> 'spelling', n ->> 'key', n ->> 'pcode', p_actor from jsonb_array_elements(p_names) n
    where geo.plug_town(n ->> 'pcode') is not null and left(n ->> 'pcode', 2) = p_country
    on conflict (country, area, key) do update set pcode = excluded.pcode, spelling = excluded.spelling, added_by = excluded.added_by, added_at = now();
  -- Each route once: {type, type_sure, a, b, via, fares: {ab, ba}, goes: ["ab"]}. a and b are the towns as the file has them.
  for x in select * from jsonb_array_elements(p_routes) loop
    v_touched := false;
    if x ->> 'id' is not null then
      select id into v_id from places.route where id = (x ->> 'id')::uuid and country = p_country for update;
      if v_id is null then raise exception using errcode = 'PT409', message = 'The routes changed while you were looking. Look at the file again'; end if;
      if x ->> 'type' is not null then
        update places.route set type = x ->> 'type', type_sure = true where id = v_id and not type_sure and not exists (select 1 from places.route_way where route_id = v_id and state = 'published');
        v_touched := found;
      end if;
    else
      insert into places.route (country, type, type_sure, town_a, town_b, via) values (p_country, x ->> 'type', (x ->> 'type_sure')::boolean, x ->> 'a', x ->> 'b', x ->> 'via') on conflict do nothing returning id into v_id;
      if v_id is null then raise exception using errcode = 'PT409', message = 'The routes changed while you were looking. Look at the file again'; end if;
      insert into places.route_way (route_id, way) values (v_id, 'ab'), (v_id, 'ba');
      insert into places.route_change (route_id, what, now, actor) values (v_id, 'loaded', p_name, p_actor);
      v_new := v_new + 1;
    end if;
    update places.route_way set state = 'to_check' where route_id = v_id and state = 'unknown' and x -> 'goes' ? way;
    v_touched := v_touched or found;
    for f in select jsonb_build_object('way', key, 'fare', value) from jsonb_each(x -> 'fares') loop
      select fare into v_was from places.desk_way where route_id = v_id and way = f ->> 'way';
      if v_was is distinct from (f ->> 'fare')::numeric then
        update places.route_way set fare_next = (f ->> 'fare')::numeric, fare_from = 'file', fare_checked_at = null, fare_checked_by = null, state = case when state = 'ready' then 'to_check' else state end where route_id = v_id and way = f ->> 'way';
        if x ->> 'id' is not null then insert into places.route_change (route_id, way, what, was, now, reason, actor) values (v_id, f ->> 'way', 'fare', v_was::text, f ->> 'fare', p_name, p_actor); end if;
        v_touched := true;
      end if;
    end loop;
    if x ->> 'id' is not null and v_touched then v_changed := v_changed + 1; update places.route set updated_at = clock_timestamp() where id = v_id; end if;
  end loop;
  insert into places.route_file_row (country, key, file_id, n, area, from_name, to_name, via, type, fare, outcome)
    select p_country, r ->> 'key', v_file, (r ->> 'n')::integer, left(r ->> 'area', 80), left(r ->> 'from', 120), left(r ->> 'to', 120), left(r ->> 'via', 120), left(r ->> 'type', 60), (r ->> 'fare')::numeric, r ->> 'outcome' from jsonb_array_elements(p_rows) r
    on conflict (country, key) do update set file_id = excluded.file_id, n = excluded.n, outcome = excluded.outcome where route_file_row.outcome in ('no_town', 'unreadable');
  update places.route_file set loaded = v_new + v_changed, left_out = (select count(*) from jsonb_array_elements(p_rows) r where r ->> 'outcome' in ('no_town', 'unreadable')) where id = v_file;
  return jsonb_build_object('added', v_new, 'changed', v_changed, 'left_out', (select left_out from places.route_file where id = v_file));
end $$;

-- 11. Countries.
create function geo.country_ready(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'map', c.min_lat is not null and c.max_lat is not null and c.min_lng is not null and c.max_lng is not null and (not c.has_land_border or exists (select 1 from geo.boundaries b where b.pcode = c.code and b.admin_level = 0 and b.status = 'active' and b.current_version_id is not null)),
    'money', c.currency is not null and c.money_sign is not null, 'clock', c.time_zone is not null, 'phone', c.dial_code is not null and c.phone_pattern is not null and c.phone_example is not null,
    'areas', c.area_name is not null and c.area_name_plural is not null and cardinality(c.areas) > 0,
    'emergency', (select count(distinct e ->> 'kind') from jsonb_array_elements(c.emergency) e) = 3,
    'towns', exists (select 1 from geo.boundaries b where b.admin_level = 3 and b.status = 'active' and b.center_lat is not null and left(b.pcode, 2) = c.code),
    'places', exists (select 1 from places.place p join places.public_place v on v.id = p.id where p.country = c.code), 'papers', cardinality(c.papers) = 2)
  from geo.country c where c.code = p_code;
$$;
create function geo.desk_countries(p_code text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('ready', geo.country_ready(c.code), 'places', (select count(*) from places.place p join places.public_place v on v.id = p.id where p.country = c.code),
    'routes', (select count(*) from places.desk_way w where w.country = c.code and w.state = 'published'), 'waiting', (select count(*) from explorer.country_interest i where i.country = c.code),
    'transport', (select coalesce(jsonb_agg(jsonb_build_object('slug', t.slug, 'name', t.name, 'short_name', t.short_name, 'icon', t.icon) order by t.sort, t.slug), '[]'::jsonb) from places.transport_type t where t.country = c.code)) order by c.status <> 'live', c.name), '[]'::jsonb)
  from geo.country c where p_code is null or c.code = p_code;
$$;
create function geo.switch_country(p_code text, p_on boolean, p_seen timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare c geo.country; v_left text;
begin
  select * into c from geo.country where code = p_code for update;
  if c.code is null then raise exception using errcode = 'PT404', message = 'That country is gone'; end if;
  if c.updated_at is distinct from p_seen then raise exception using errcode = 'PT409', message = 'Someone else just changed this country'; end if;
  if p_on then
    select string_agg(key, ',') into v_left from jsonb_each(geo.country_ready(p_code)) where value <> 'true'::jsonb;
    if v_left is not null then raise exception using errcode = 'PT409', message = 'The list isn''t finished', detail = v_left; end if;
  elsif (select count(*) from geo.country where status = 'live') <= 1 and c.status = 'live' then raise exception using errcode = 'PT409', message = 'One country has to stay on'; end if;
  update geo.country set status = case when p_on then 'live' else 'off' end where code = p_code;
end $$;

-- 12. Roam Plug's town search knows the other spellings too.
create or replace function geo.plug_towns(p_country text, p_words text, p_limit integer default 20) returns jsonb
language sql stable security definer set search_path = '' as $$
  with w as (select lower(btrim(coalesce(p_words, ''))) as q),
  found as (
    select distinct on (lower(b.name), a.name) b.pcode, b.name, a.name as area, b.center_lat, b.center_lng, w.q
    from geo.boundaries b left join geo.boundaries a on a.pcode = geo.first_area(b.pcode) cross join w
    where b.admin_level = 3 and b.status = 'active' and b.center_lat is not null and b.center_lng is not null
      and left(b.pcode, 2) = p_country and (w.q = '' or strpos(lower(b.name), w.q) > 0 or exists (select 1 from geo.town_name n where n.pcode = b.pcode and strpos(lower(n.spelling), w.q) > 0))
    order by lower(b.name), a.name, b.pcode
  ),
  best as (select * from found order by (strpos(lower(name), q) <> 1), name, area limit least(greatest(p_limit, 1), 50))
  select coalesce(jsonb_agg(jsonb_build_object('id', pcode, 'name', name, 'area', area, 'lat', center_lat, 'lng', center_lng) order by (strpos(lower(name), q) <> 1), name, area), '[]'::jsonb) from best;
$$;

-- A stand's own photo, kept by staff.
create or replace function places.plug_place(p_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select places.plug_row(v) || jsonb_build_object('photo', v.details ->> 'photo_key', 'routes', (select coalesce(jsonb_agg(places.plug_trip(l.route_id || '.' || l.way) order by b.name, l.amount, l.route_id), '[]'::jsonb)
      from places.route_stand s join places.live_way l on l.route_id = s.route_id and l.from_end = s.route_end join geo.boundaries b on b.pcode = l.to_town where s.place_id = v.id))
  from places.public_place v where v.id = p_id;
$$;

-- 13. Closed to everyone but the server.
do $$
declare t text; f regprocedure;
begin
  foreach t in array array['places.route_change', 'places.route_file', 'places.route_file_row', 'geo.town_name'] loop
    execute format('alter table %s enable row level security', t);
    execute format('revoke all on %s from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on %s to service_role', t);
  end loop;
  revoke all on places.desk_way from public, anon, authenticated;
  grant select on places.desk_way to service_role;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where (n.nspname, p.proname) in (('places', 'way_missing'), ('places', 'desk_home'), ('places', 'desk_list'), ('places', 'desk_route'), ('places', 'hold_route'),
    ('places', 'add_route'), ('places', 'put_fare_live'), ('places', 'save_way'), ('places', 'publish_route'), ('places', 'take_down_way'), ('places', 'desk_stands'), ('places', 'desk_stand_ways'), ('places', 'desk_fares'), ('places', 'decide_fare'),
    ('places', 'desk_place_reports'), ('places', 'route_book'), ('places', 'load_route_file'), ('geo', 'country_ready'), ('geo', 'desk_countries'), ('geo', 'switch_country')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- When a border moves, each place inside is given its area again. A shop kept in Roam Plug Partners
-- refused that, because its parish changed with it, so no border around such a shop could be published.
create or replace function geo.refill_place_pcodes(p_old geometry, p_new geometry, p_override_pcode text, p_override_geom geometry)
returns void language plpgsql security definer set search_path to 'geo', 'places', 'public' as $$
declare
  was text := coalesce(current_setting('partners.place_write', true), '');
begin
  perform set_config('partners.place_write', 'on', true);
  update places.place as p
  set pcode = next.pcode
  from (
    select place.id, geo.parish_pcode_at(place.lat, place.lng, p_override_pcode, p_override_geom) as pcode
    from places.place as place
    where place.lat is not null and place.lng is not null
      and ((p_old is not null and st_covers(p_old, st_setsrid(st_makepoint(place.lng, place.lat), 4326)))
        or (p_new is not null and st_covers(p_new, st_setsrid(st_makepoint(place.lng, place.lat), 4326))))
  ) as next
  where p.id = next.id and next.pcode is not null and next.pcode is distinct from p.pcode;
  perform set_config('partners.place_write', was, true);
end $$;

-- Every saved place counts all the places again. Two saves at the same moment ran into each other, and one was lost.
create or replace function places.refresh_coverage()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'places', 'public'
AS $function$
begin
  -- One at a time: the second one waits, then counts again with the first one's change in it.
  lock table places.coverage_count in share row exclusive mode;
  delete from places.coverage_count where true;
  insert into places.coverage_count (pcode, kind, verified_count, pending_count)
  select pcode, kind, sum(verified_count)::integer, sum(pending_count)::integer
  from (
    select pcode,
      case place_type
        when 'gas_station' then 'fuel'
        when 'mechanic_garage' then 'mechanic'
        when 'parts_store' then 'parts_store'
        when 'tyre_shop' then 'tyre_air'
        when 'car_wash' then 'car_wash'
        when 'public_restroom' then 'restroom'
        when 'toll_plaza' then 'toll'
        when 'roadside_assistance' then 'roadside'
        else coalesce(place_type, 'mechanic')
      end as kind,
      count(*)::integer as verified_count,
      0 as pending_count
    from places.public_place
    where pcode is not null and btrim(pcode) <> ''
    group by pcode, place_type
    union all
    select pcode, kind, 0, count(*)::integer
    from (
      select p.pcode,
        case p.place_type
          when 'gas_station' then 'fuel'
          when 'mechanic_garage' then 'mechanic'
          when 'parts_store' then 'parts_store'
          when 'tyre_shop' then 'tyre_air'
          when 'car_wash' then 'car_wash'
          when 'public_restroom' then 'restroom'
          when 'toll_plaza' then 'toll'
          when 'roadside_assistance' then 'roadside'
          else coalesce(p.place_type, 'mechanic')
        end as kind
      from places.place p
      where p.status = 'pending'
        and p.pcode is not null
        and btrim(p.pcode) <> ''
    ) pending
    group by pcode, kind
  ) rows
  group by pcode, kind;
end;
$function$;

notify pgrst, 'reload schema';

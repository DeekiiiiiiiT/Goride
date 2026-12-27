-- Taxi routes and fares, kept up to date from the Transport Authority's website (docs/plans/transport-authority-updates.md).
-- A check only finds what changed. Nothing changes on a route until a person says so, and only the owner changes a fare people see.
-- Undo: unschedule plug-ta-check and plug-ta-clean, drop the places.ta_* tables and functions and private.invoke_plug_ta_check, put put_fare_live, save_way,
-- desk_route, live_way and plug_trip back from 20261225232409 and 20261225212539, save_stand from 20261226131932 and plug_jobs from 20261227133147. The added columns can stay.

-- 1. What we read --------------------------------------------------------------------------------------------
create table places.ta_source (
  id uuid primary key default gen_random_uuid(),
  what text not null check (what in ('fares_page', 'routes_page', 'list_page', 'notice')),
  path text not null unique,
  title text not null, day date, kind text check (kind in ('route_taxi', 'rural_stage')),
  state text not null default 'new' check (state in ('new', 'read', 'held', 'unknown', 'no_file')),
  why text, stamp text, mark text, allowed text, rates jsonb not null default '[]', rows integer not null default 0, held jsonb,
  listed boolean not null default true,
  next_at timestamptz, tries smallint not null default 0, failing_since timestamptz, last_error text,
  first_at timestamptz not null default now(), seen_at timestamptz, read_at timestamptz
);
comment on table places.ta_source is 'A page or a notice of the Transport Authority. stamp = what the site says about its last change; mark = a fingerprint of the rows; allowed = the fingerprint a person said is fine to use.';
create table places.ta_row (
  source_id uuid not null references places.ta_source (id) on delete cascade,
  n integer not null,
  area text, from_name text not null, to_name text not null, via text, type text, start date, km numeric(7, 2), amount numeric(12, 2) check (amount > 0), fits boolean,
  primary key (source_id, n)
);
create table places.ta_run (
  id uuid primary key default gen_random_uuid(),
  actor uuid, started_at timestamptz not null default now(), until timestamptz not null default now() + interval '10 minutes', ended_at timestamptz,
  outcome text check (outcome in ('same', 'changes', 'held', 'failed')), why text, counts jsonb not null default '{}', counted boolean not null default false
);
create unique index ta_run_one on places.ta_run ((true)) where ended_at is null;
create index ta_run_ended on places.ta_run (ended_at desc);

-- One thing to look at. The same key comes back when the Authority's value changes, whatever was said before.
create table places.ta_item (
  key text primary key,
  kind text not null check (kind in ('price', 'later', 'new_route', 'place', 'gone', 'unsure', 'notice', 'held')),
  why text check (why in ('odd', 'stand')),
  print text not null,
  state text not null default 'waiting' check (state in ('waiting', 'approved', 'used', 'not_now', 'overtaken')),
  route_id uuid references places.route (id) on delete cascade, way text check (way in ('ab', 'ba')),
  source_id uuid references places.ta_source (id) on delete cascade,
  type text, area text, from_name text, to_name text, town_a text, town_b text, via text,
  was numeric(12, 2), amount numeric(12, 2), start date, rows integer, facts jsonb not null default '{}',
  said_by uuid, said_owner boolean, at timestamptz not null default now()
);
create index ta_item_open on places.ta_item (kind, area, from_name, to_name) where state = 'waiting';
create index ta_item_route on places.ta_item (route_id);
create index ta_item_source on places.ta_item (source_id);

-- 2. What a route remembers ------------------------------------------------------------------------------------
alter table places.route_way drop constraint route_way_fare_from_check,
  add constraint route_way_fare_from_check check (fare_from in ('file', 'staff', 'people', 'official')),
  add column fare_start date,
  add column official_fare numeric(12, 2), add column official_start date,
  add column stand_fare numeric(12, 2) check (stand_fare > 0), add column stand_fare_at timestamptz, add column stand_fare_by uuid;
comment on column places.route_way.fare_start is 'For an official fare that is waiting: the day it started.';
comment on column places.route_way.official_fare is 'The Transport Authority''s fare today, used or not.';
comment on column places.route_way.stand_fare is 'What a person was told at the stand. Never cleared when another fare goes live.';
alter table places.route_fare add column source text check (source in ('official')), add column source_start date;
alter table places.route add column official_seen_at timestamptz, add column official_missed smallint not null default 0;
alter table places.route_change drop constraint route_change_what_check,
  add constraint route_change_what_check check (what in ('added', 'loaded', 'published', 'taken_down', 'fare', 'official', 'stand', 'kind', 'via', 'ready', 'goes_back', 'not_back'));
alter table explorer.app_setting add column ta_check_on boolean not null default true;
comment on column explorer.app_setting.ta_check_on is 'The daily look at the Transport Authority''s website.';

-- As before, and a live fare remembers it came from the Transport Authority.
create or replace function places.put_fare_live(p_route uuid, p_way text) returns void
language plpgsql security definer set search_path = '' as $$
declare w places.route_way; v_now numeric; v_money text; v_day date;
begin
  select * into w from places.route_way where route_id = p_route and way = p_way for update;
  if w.fare_next is null then return; end if;
  select c.currency, (w.fare_checked_at at time zone c.time_zone)::date into v_money, v_day from places.route r join geo.country c on c.code = r.country where r.id = p_route;
  select amount into v_now from places.route_fare where route_id = p_route and way = p_way and ended_at is null;
  if v_now = w.fare_next then update places.route_fare set checked_on = v_day, checked_by = w.fare_checked_by, source = case when w.fare_from = 'official' then 'official' else source end, source_start = case when w.fare_from = 'official' then w.fare_start else source_start end where route_id = p_route and way = p_way and ended_at is null;
  else
    update places.route_fare set ended_at = now() where route_id = p_route and way = p_way and ended_at is null;
    insert into places.route_fare (route_id, way, amount, currency, checked_on, checked_by, source, source_start) values (p_route, p_way, w.fare_next, v_money, v_day, w.fare_checked_by, case when w.fare_from = 'official' then 'official' end, case when w.fare_from = 'official' then w.fare_start end);
  end if;
  update places.route_way set fare_next = null, fare_from = null, fare_start = null, fare_checked_at = null, fare_checked_by = null where route_id = p_route and way = p_way;
end $$;

-- As before, and a fare asked at the stand is kept as its own fact ("asked").
create or replace function places.save_way(p_route uuid, p_way text, p_seen timestamptz, p_actor uuid, p_owner boolean, p_change jsonb) returns void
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
    if coalesce((p_change ->> 'asked')::boolean, false) then update places.route_way set stand_fare = v_fare, stand_fare_at = now(), stand_fare_by = p_actor where route_id = p_route and way = p_way; end if;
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

-- As before, and each fare typed at the stand counts as asked there.
create or replace function places.save_stand(p_country text, p_key uuid, p_actor uuid, p_owner boolean, p_stand jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id text; v_into text := p_stand ->> 'into'; v_town text := p_stand ->> 'town'; v_not text[]; v_near jsonb; g jsonb; r places.route; v_way text; v_end text; v_ids jsonb; v_add jsonb; v_ready integer := 0; v_loose integer := 0; v_routes integer := 0;
  v_facts jsonb := jsonb_strip_nulls(jsonb_build_object('park', nullif(btrim(p_stand ->> 'park'), ''), 'photo_key', p_stand ->> 'photo_key', 'photo2_key', p_stand ->> 'photo2_key', 'opening', case when jsonb_typeof(p_stand -> 'opening') = 'object' then p_stand -> 'opening' end));
begin
  perform pg_advisory_xact_lock(hashtextextended('places.stand.' || p_key, 0));
  select place_id into v_id from places.stand_survey where key = p_key;
  if v_id is not null then return jsonb_build_object('id', v_id, 'already', true); end if;
  -- Two people pinning the same spot at once: the second one is asked.
  perform pg_advisory_xact_lock(hashtextextended('places.stands.' || p_country, 0));
  if geo.plug_town(v_town) is null or left(v_town, 2) <> p_country then raise exception using errcode = 'PT400', message = 'Choose the town this stand is in'; end if;
  select coalesce(array_agg(x), '{}') into v_not from jsonb_array_elements_text(coalesce(p_stand -> 'different', '[]'::jsonb)) x;

  if v_into is not null then
    update places.place p set address = coalesce(nullif(btrim(p.address), ''), nullif(btrim(p_stand ->> 'how'), '')), attributes = v_facts || coalesce(p.attributes, '{}'::jsonb)
      where p.id = v_into and p.country = p_country and places.is_stand(p.place_type) and p.status in ('verified', 'pending', 'learnt') returning p.id into v_id;
    if v_id is null then raise exception using errcode = 'PT409', message = 'That stand is gone. Send it again'; end if;
    -- Their own stand, saved a moment ago without the phone hearing back, and put right since: what they say now counts.
    if coalesce((p_stand ->> 'mend')::boolean, false) then
      update places.place p set name = p_stand ->> 'name', lat = (p_stand ->> 'lat')::double precision, lng = (p_stand ->> 'lng')::double precision, address = nullif(btrim(p_stand ->> 'how'), ''), attributes = (coalesce(p.attributes, '{}'::jsonb) - array['park', 'opening', 'photo_key', 'photo2_key']) || v_facts
        where p.id = v_id and exists (select 1 from places.stand_survey s where s.place_id = p.id and s.made_by = p_actor and s.sent ->> 'into' is null);
      if not exists (select 1 from places.place where id = v_id and country = p_country) then raise exception using errcode = 'PT400', message = 'That pin is outside the country'; end if;
    end if;
    -- Staff are standing at it, so it is checked.
    update places.place set status = 'verified', pin_state = 'confirmed', verified_at = now(), verified_by = p_actor where id = v_id and status <> 'verified';
  else
    v_near := places.near_stands(p_country, (p_stand ->> 'lat')::double precision, (p_stand ->> 'lng')::double precision, v_not);
    if jsonb_array_length(v_near) > 0 then return jsonb_build_object('near', v_near); end if;
    insert into places.place (place_type, name, lat, lng, address, attributes, status, pin_state, origin_app, verified_at, verified_by)
      values ('taxi_stand', p_stand ->> 'name', (p_stand ->> 'lat')::double precision, (p_stand ->> 'lng')::double precision, nullif(btrim(p_stand ->> 'how'), ''), v_facts, 'verified', 'confirmed', 'manual', now(), p_actor) returning id into v_id;
    if not exists (select 1 from places.place where id = v_id and country = p_country) then raise exception using errcode = 'PT400', message = 'That pin is outside the country'; end if;
    insert into places.place_not_duplicate (place_a, place_b, reason, actor)
      select least(v_id collate "C", p.id collate "C"), greatest(v_id collate "C", p.id collate "C"), 'Another stand, seen on the street', p_actor::text from places.place p where p.id = any (v_not) and p.id <> v_id on conflict do nothing;
  end if;
  insert into places.stand_survey (key, place_id, accuracy_m, sent, made_by) values (p_key, v_id, (p_stand ->> 'accuracy')::numeric, p_stand, p_actor);
  perform places.refresh_public_place(v_id);

  for g in select * from jsonb_array_elements(coalesce(p_stand -> 'goes', '[]'::jsonb)) loop
    if g ->> 'town' is null then
      insert into places.stand_lead (place_id, to_name, type, fare, goes_back, made_by) values (v_id, btrim(g ->> 'name'), g ->> 'type', (g ->> 'fare')::numeric, coalesce((g ->> 'back')::boolean, false), p_actor)
        on conflict (place_id, lower(btrim(to_name))) do update set type = coalesce(excluded.type, stand_lead.type), fare = coalesce(excluded.fare, stand_lead.fare), goes_back = excluded.goes_back, made_by = excluded.made_by, made_at = now();
      v_loose := v_loose + 1;
      continue;
    end if;
    if g ->> 'town' = v_town then raise exception using errcode = 'PT400', message = 'The taxis can''t go to the town they are in'; end if;
    r := null;
    -- The route they picked; or the same trip and kind; or the same trip whose kind nobody knew.
    select x.* into r from places.route x where x.country = p_country and least(x.town_a, x.town_b) = least(v_town, g ->> 'town') and greatest(x.town_a, x.town_b) = greatest(v_town, g ->> 'town')
        and (x.type = g ->> 'type' or not x.type_sure) and (x.id::text = g ->> 'route' or x.via is null)
      order by (x.id::text = g ->> 'route') desc nulls last, (x.type = g ->> 'type' and x.type_sure) desc, x.type_sure, x.created_at, x.id limit 1;
    if r.id is null then
      v_add := places.add_route(p_country, g ->> 'type', v_town, g ->> 'town', null, null, p_actor);
      select * into r from places.route where id = (v_add ->> 'id')::uuid;
    end if;
    -- Somebody may already have the same trip under this kind.
    if not r.type_sure and exists (select 1 from places.route x where x.id <> r.id and x.country = r.country and x.type = g ->> 'type' and least(x.town_a, x.town_b) = least(r.town_a, r.town_b) and greatest(x.town_a, x.town_b) = greatest(r.town_a, r.town_b) and lower(coalesce(btrim(x.via), '')) = lower(coalesce(btrim(r.via), ''))) then
      select x.* into r from places.route x where x.country = r.country and x.type = g ->> 'type' and least(x.town_a, x.town_b) = least(r.town_a, r.town_b) and greatest(x.town_a, x.town_b) = greatest(r.town_a, r.town_b) and lower(coalesce(btrim(x.via), '')) = lower(coalesce(btrim(r.via), ''));
    end if;
    v_way := case when r.town_a = v_town then 'ab' else 'ba' end; v_end := case v_way when 'ab' then 'a' else 'b' end;
    select coalesce(jsonb_agg(s.place_id), '[]'::jsonb) || to_jsonb(v_id) into v_ids from places.route_stand s join places.place p on p.id = s.place_id and p.status in ('verified', 'pending', 'learnt') where s.route_id = r.id and s.route_end = v_end and s.place_id <> v_id;
    perform places.save_way(r.id, v_way, r.updated_at, p_actor, p_owner, jsonb_strip_nulls(jsonb_build_object('type', case when not r.type_sure then g ->> 'type' end, 'stands', v_ids, 'fare', (g ->> 'fare')::numeric, 'asked', case when g ->> 'fare' is not null then true end, 'back', case when (g ->> 'back')::boolean then true end)));
    if cardinality(places.way_missing(r.id, v_way)) = 0 and exists (select 1 from places.route_way where route_id = r.id and way = v_way and state = 'to_check') then
      perform places.save_way(r.id, v_way, (select updated_at from places.route where id = r.id), p_actor, p_owner, '{"ready": true}'::jsonb);
      v_ready := v_ready + 1;
    end if;
    v_routes := v_routes + 1;
  end loop;
  return jsonb_build_object('id', v_id, 'routes', v_routes, 'ready', v_ready, 'loose', v_loose);
end $$;

-- As before, with the Transport Authority's fare and the one asked at the stand.
create or replace function places.desk_route(p_route uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'country', r.country, 'type', r.type, 'type_sure', r.type_sure, 'via', r.via, 'seen', r.updated_at, 'a', geo.plug_town(r.town_a), 'b', geo.plug_town(r.town_b),
    'ways', (select jsonb_object_agg(w.way, jsonb_build_object('state', w.state, 'live_fare', w.live_fare, 'checked_on', w.checked_on, 'fare_next', w.fare_next, 'fare_from', w.fare_from, 'fare_checked', w.fare_checked, 'missing', to_jsonb(places.way_missing(w.route_id, w.way)),
      'official', (select case when x.official_fare is not null then jsonb_build_object('fare', x.official_fare, 'from', x.official_start) end from places.route_way x where x.route_id = w.route_id and x.way = w.way),
      'stand_fare', (select case when x.stand_fare is not null then jsonb_build_object('fare', x.stand_fare, 'at', x.stand_fare_at) end from places.route_way x where x.route_id = w.route_id and x.way = w.way),
      'stands', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'type', p.place_type, 'lat', p.lat, 'lng', p.lng, 'on_map', v.id is not null) order by p.name, p.id), '[]'::jsonb)
        from places.route_stand s join places.place p on p.id = s.place_id left join places.public_place v on v.id = p.id where s.route_id = w.route_id and s.route_end = w.from_end))) from places.desk_way w where w.route_id = r.id),
    'history', (select coalesce(jsonb_agg(to_jsonb(h) order by h.id desc), '[]'::jsonb) from (select id, way, what, was, now, reason, actor, at from places.route_change where route_id = r.id order by id desc limit 50) h))
  from places.route r where r.id = p_route;
$$;

-- As before, with where the fare came from at the end.
create or replace view places.live_way with (security_invoker = true) as
  select r.id as route_id, w.way, r.country, r.type, r.via, f.amount, f.currency, f.checked_on,
    case w.way when 'ab' then r.town_a else r.town_b end as from_town, case w.way when 'ab' then r.town_b else r.town_a end as to_town,
    case w.way when 'ab' then 'a' else 'b' end as from_end, case w.way when 'ab' then 'b' else 'a' end as to_end, f.source, f.source_start
  from places.route r
  join places.route_way w on w.route_id = r.id and w.state = 'published'
  join places.route_fare f on f.route_id = r.id and f.way = w.way and f.ended_at is null
  where exists (select 1 from places.route_stand s where s.route_id = r.id and s.route_end = case w.way when 'ab' then 'a' else 'b' end);


create or replace function places.plug_trip(p_id text) returns jsonb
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
    'legs', (select jsonb_agg(jsonb_build_object('route', l.route_id, 'way', l.way, 'type', t.short_name, 'icon', t.icon, 'via', l.via, 'fare', l.amount, 'checked', l.checked_on, 'official', case when l.source = 'official' then l.source_start end,
        'from', geo.plug_town(l.from_town), 'to', geo.plug_town(l.to_town), 'stands', places.route_stands(l.route_id, l.from_end), 'arrives', places.route_stands(l.route_id, l.to_end)) order by l.n)
      from leg l join places.transport_type t on t.country = l.country and t.slug = l.type))
  from sums s cross join back b
  where s.legs > 0 and s.legs = (select count(*) from asked) and s.currencies = 1
    and (s.legs = 1 or (s.first_stop = s.second_start and s.ends <> s.starts));
$$;

-- 3. When to look ---------------------------------------------------------------------------------------------
create function places.ta_today() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'America/Jamaica')::date $$;
-- Every day at 6:20 in the morning in Jamaica.
create function places.ta_next() returns timestamptz language sql stable set search_path = '' as $$
  select ((l.t::date + case when l.t::time < '06:20' then 0 else 1 end) + time '06:20') at time zone 'America/Jamaica' from (select now() at time zone 'America/Jamaica' as t) l;
$$;
create function private.ta_origin() returns text language sql immutable set search_path = '' as $$ select 'https://www.ta.org.jm'::text $$;
insert into places.ta_source (what, path, title, next_at) values ('list_page', '/fare-table', 'Fare notices', now()), ('fares_page', '/routes-and-fares', 'Routes and Fares', now()), ('routes_page', '/available-routes', 'Available Routes', now());

-- 4. Putting an official fare on a route: the one way in -------------------------------------------------------------
-- One way of one route. Never before its day. On a way people see, only the owner's yes changes what they see.
create function places.ta_put(p_route uuid, p_way text, p_amount numeric, p_start date, p_actor uuid, p_owner boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare w places.route_way; v_live numeric; v_was numeric; v_done text := 'waiting';
begin
  if p_start > places.ta_today() then raise exception using errcode = 'PT409', message = 'That fare hasn''t started yet'; end if;
  perform 1 from places.route where id = p_route for update;
  select * into w from places.route_way where route_id = p_route and way = p_way for update;
  if w.route_id is null then raise exception using errcode = 'PT409', message = 'These changed. Look again'; end if;
  select amount into v_live from places.route_fare where route_id = p_route and way = p_way and ended_at is null;
  v_was := coalesce(w.fare_next, v_live);
  update places.route_way set fare_next = p_amount, fare_from = 'official', fare_start = p_start, fare_checked_at = now(), fare_checked_by = p_actor, state = case when state = 'unknown' then 'to_check' else state end where route_id = p_route and way = p_way;
  insert into places.route_change (route_id, way, what, was, now, actor) values (p_route, p_way, 'official', v_was::text, p_amount::text, p_actor);
  if w.state = 'published' then
    if p_owner then
      perform places.put_fare_live(p_route, p_way); v_done := 'live';
      insert into places.route_change (route_id, way, what, now, actor) values (p_route, p_way, 'published', p_amount::text, p_actor);
    end if;
  elsif w.state in ('unknown', 'to_check') and cardinality(places.way_missing(p_route, p_way)) = 0 then
    update places.route_way set state = 'ready', checked_by = p_actor, checked_at = now() where route_id = p_route and way = p_way;
    insert into places.route_change (route_id, way, what, actor) values (p_route, p_way, 'ready', p_actor);
  end if;
  update places.route set updated_at = clock_timestamp() where id = p_route;
  return v_done;
end $$;

-- A fare that was said yes to early goes on its route when its day begins.
create function places.ta_begin() returns integer language plpgsql security definer set search_path = '' as $$
declare i places.ta_item; n integer := 0;
begin
  for i in select * from places.ta_item where kind = 'later' and state = 'approved' and start <= places.ta_today() order by key for update skip locked loop
    perform places.ta_put(i.route_id, i.way, i.amount, i.start, i.said_by, coalesce(i.said_owner, false));
    update places.ta_item set state = 'used' where key = i.key;
    n := n + 1;
  end loop;
  return n;
end $$;

-- 5. One check --------------------------------------------------------------------------------------------------
create function places.ta_start(p_actor uuid, p_now boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_run uuid;
begin
  update places.ta_run set ended_at = now(), outcome = 'failed', why = 'It stopped half-way' where ended_at is null and until < now();
  if p_now then
    if exists (select 1 from places.ta_run where ended_at is null) then raise exception using errcode = 'PT409', message = 'A check is already running'; end if;
    if exists (select 1 from places.ta_source where what <> 'notice' and seen_at > now() - interval '5 minutes') then raise exception using errcode = 'PT409', message = 'It was checked a moment ago'; end if;
    update places.ta_source set next_at = now(), tries = 0 where what <> 'notice' or (listed and state <> 'no_file');
  end if;
  begin insert into places.ta_run (actor) values (p_actor) returning id into v_run;
  exception when unique_violation then raise exception using errcode = 'PT409', message = 'A check is already running'; end;
  perform places.ta_begin();
  return jsonb_build_object('run', v_run, 'origin', private.ta_origin(), 'today', places.ta_today(),
    'areas', (select to_jsonb(areas) from geo.country where code = 'JM'),
    'due', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'what', s.what, 'path', s.path, 'title', s.title, 'day', s.day, 'kind', s.kind, 'state', s.state, 'stamp', s.stamp, 'mark', s.mark, 'allowed', s.allowed, 'rows', s.rows)
      order by array_position(array['list_page', 'fares_page', 'routes_page', 'notice'], s.what), s.day desc nulls first, s.path), '[]'::jsonb) from places.ta_source s where s.next_at <= now() and s.listed));
end $$;

-- What a page or a notice said. p_rows null = its rows are the ones we have. Held = kept beside the old rows, and not used.
create function places.ta_save(p_run uuid, p_id uuid, p_say jsonb, p_rows jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from places.ta_run where id = p_run and ended_at is null) then raise exception using errcode = 'PT409', message = 'That check is over'; end if;
  update places.ta_source set state = coalesce(p_say ->> 'state', state), why = case when p_say ? 'state' then p_say ->> 'why' else why end, stamp = coalesce(p_say ->> 'stamp', stamp), mark = coalesce(p_say ->> 'mark', mark), kind = coalesce(p_say ->> 'kind', kind),
    day = coalesce(day, (p_say ->> 'day')::date), rates = coalesce(p_say -> 'rates', rates), held = case when p_say ? 'state' then p_say -> 'held' else held end, tries = 0, failing_since = null, last_error = null, seen_at = now(),
    read_at = case when p_rows is not null then now() else read_at end, rows = case when p_rows is not null then jsonb_array_length(p_rows) else rows end, next_at = case when what = 'notice' then null else places.ta_next() end where id = p_id;
  if p_rows is not null then
    delete from places.ta_row where source_id = p_id;
    insert into places.ta_row (source_id, n, area, from_name, to_name, via, type, start, km, amount, fits)
      select p_id, r.n, left(r.area, 80), left(r.from_name, 120), left(r.to_name, 120), nullif(left(r.via, 80), ''), r.type, r.start, r.km, r.amount, r.fits from jsonb_to_recordset(p_rows) r (n integer, area text, from_name text, to_name text, via text, type text, start date, km numeric, amount numeric, fits boolean);
  end if;
end $$;

-- Tries again after 10 minutes, 1 hour, 3 hours and 6 hours. Then it says so, and starts fresh the next morning.
create function places.ta_failed(p_id uuid, p_why text) returns void language sql security definer set search_path = '' as $$
  update places.ta_source set last_error = left(p_why, 200), failing_since = case when tries >= 4 then coalesce(failing_since, now()) else failing_since end, tries = case when tries >= 4 then 0 else tries + 1 end,
    next_at = case when tries >= 4 then places.ta_next() else now() + (array[interval '10 minutes', '1 hour', '3 hours', '6 hours'])[tries + 1] end where id = p_id;
$$;

-- The notices listed today. A new one is read as soon as there's time; one we have is asked if it changed.
create function places.ta_notices(p_run uuid, p_list jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from places.ta_run where id = p_run and ended_at is null) then raise exception using errcode = 'PT409', message = 'That check is over'; end if;
  insert into places.ta_source as s (what, path, title, day, kind, state, next_at) select 'notice', coalesce(n ->> 'path', 'none:' || (n ->> 'title')), n ->> 'title', (n ->> 'day')::date, n ->> 'kind', case when n ->> 'path' is null then 'no_file' else 'new' end, case when n ->> 'path' is not null then now() end from jsonb_array_elements(p_list) n
    on conflict (path) do update set listed = true, title = excluded.title, day = coalesce(excluded.day, s.day), next_at = excluded.next_at;
  update places.ta_source set listed = false, next_at = null where what = 'notice' and not exists (select 1 from jsonb_array_elements(p_list) n where coalesce(n ->> 'path', 'none:' || (n ->> 'title')) = path);
end $$;

-- Everything read so far, for the comparing. The routes themselves come from places.route_book.
create function places.ta_board() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'sources', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'what', what, 'title', title, 'day', day, 'kind', kind, 'state', state, 'why', why, 'mark', mark, 'allowed', allowed, 'rates', rates, 'rows', rows, 'held', held is not null, 'pending', next_at <= now(), 'failing', failing_since is not null, 'read', read_at is not null) order by day desc nulls last, path), '[]'::jsonb) from places.ta_source where listed),
    'rows', (select coalesce(jsonb_agg(jsonb_build_array(r.source_id, r.n, r.area, r.from_name, r.to_name, r.via, r.type, r.start, r.km, r.amount, r.fits) order by r.source_id, r.n), '[]'::jsonb) from places.ta_row r join places.ta_source s on s.id = r.source_id and s.listed),
    'ways', (select coalesce(jsonb_agg(jsonb_build_array(w.route_id, w.way, d.fare_checked, w.stand_fare, (w.stand_fare_at at time zone 'America/Jamaica')::date, d.live_fare, w.fare_next)), '[]'::jsonb) from places.route_way w join places.desk_way d on d.route_id = w.route_id and d.way = w.way where d.country = 'JM'));
$$;

-- What the comparing found becomes the list to review, all or nothing.
create function places.ta_sync(p_run uuid, p_items jsonb, p_official jsonb, p_seen uuid[], p_whole boolean, p_held jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_new integer; v_count boolean;
begin
  if not exists (select 1 from places.ta_run where id = p_run and ended_at is null) then raise exception using errcode = 'PT409', message = 'That check is over'; end if;
  update places.ta_source s set state = 'held', why = h ->> 'why' from jsonb_array_elements(p_held) h where s.id = (h ->> 'id')::uuid and s.state = 'read';
  update places.route_way w set official_fare = o.amount, official_start = o.start from (select w2.route_id, w2.way, x.amount, x.start from places.route_way w2 left join jsonb_to_recordset(p_official) x (route uuid, way text, amount numeric, start date) on x.route = w2.route_id and x.way = w2.way) o
    where w.route_id = o.route_id and w.way = o.way and (w.official_fare, w.official_start) is distinct from (o.amount, o.start);

  -- A route counts as missed once a day, and only when everything could be read.
  v_count := p_whole and not exists (select 1 from places.ta_run where counted and (started_at at time zone 'America/Jamaica')::date = places.ta_today());
  update places.route set official_missed = 0, official_seen_at = now() where id = any (p_seen);
  if v_count then
    update places.route set official_missed = least(official_missed + 1, 1000) where country = 'JM' and official_seen_at is not null and id <> all (p_seen);
    update places.ta_run set counted = true where id = p_run;
  end if;

  with n as (
    select * from jsonb_to_recordset(p_items) x (key text, kind text, why text, print text, route_id uuid, way text, source_id uuid, type text, area text, from_name text, to_name text, town_a text, town_b text, via text, was numeric, amount numeric, start date, rows integer, facts jsonb)
    union all
    select 'gone|' || r.id, 'gone', null, 'gone', r.id, null, null, r.type, null, a.name, b.name, null, null, r.via, null, null, null, null, jsonb_build_object('last', r.official_seen_at) from places.route r join geo.boundaries a on a.pcode = r.town_a join geo.boundaries b on b.pcode = r.town_b
      where r.country = 'JM' and r.official_missed >= 3
  ), put as (
    insert into places.ta_item as t (key, kind, why, print, route_id, way, source_id, type, area, from_name, to_name, town_a, town_b, via, was, amount, start, rows, facts)
      select key, kind, why, print, route_id, way, source_id, type, area, from_name, to_name, town_a, town_b, via, was, amount, start, rows, coalesce(facts, '{}') from n
      on conflict (key) do update set kind = excluded.kind, why = excluded.why, print = excluded.print, route_id = excluded.route_id, way = excluded.way, source_id = excluded.source_id, type = excluded.type, area = excluded.area, from_name = excluded.from_name, to_name = excluded.to_name,
        town_a = excluded.town_a, town_b = excluded.town_b, via = excluded.via, was = excluded.was, amount = excluded.amount, start = excluded.start, rows = excluded.rows, facts = excluded.facts,
        -- "Not now" lasts until the value is another one. A yes that was used and is needed again asks again.
        state = case when t.print = excluded.print and t.state in ('not_now', 'approved') then t.state else 'waiting' end, at = case when t.print = excluded.print and t.state in ('waiting', 'not_now', 'approved') then t.at else now() end
      returning key, (xmax = 0) as added)
  select count(*) filter (where added) into v_new from put;
  update places.ta_item t set state = 'overtaken', at = now() where t.state in ('waiting', 'approved', 'not_now') and not exists (select 1 from jsonb_array_elements(p_items) x where x ->> 'key' = t.key) and not (t.kind = 'gone' and exists (select 1 from places.route r where r.id = t.route_id and r.official_missed >= 3));
  return jsonb_build_object('new', v_new, 'waiting', (select count(*) from places.ta_item where state = 'waiting' and kind <> 'later'));
end $$;
create function places.ta_end(p_run uuid, p_outcome text, p_why text, p_counts jsonb) returns void language sql security definer set search_path = '' as $$
  update places.ta_run set ended_at = now(), outcome = p_outcome, why = p_why, counts = coalesce(p_counts, '{}') where id = p_run and ended_at is null;
$$;

-- 6. Looking at it, and saying yes or no ------------------------------------------------------------------------------
create function places.ta_part(p_part text, p_area text, p_words text) returns setof places.ta_item language sql stable security definer set search_path = '' as $$
  select i.* from places.ta_item i where i.state = 'waiting' and case p_part when 'prices' then i.kind = 'price' and i.why is null when 'routes' then i.kind = 'new_route' when 'later' then i.kind = 'later' else i.kind not in ('new_route', 'later') and not (i.kind = 'price' and i.why is null) end
    and (coalesce(p_area, '') = '' or i.area = p_area) and (coalesce(btrim(p_words), '') = '' or strpos(lower(concat_ws(' ', i.from_name, i.to_name, i.via, i.facts ->> 'title')), lower(btrim(p_words))) > 0);
$$;
-- What was on the screen, in a few letters. "Use all" is refused when it is no longer the same.
create function places.ta_seen(p_part text, p_area text, p_words text) returns text language sql stable security definer set search_path = '' as $$
  select md5(coalesce(string_agg(i.key || i.print || coalesce(i.was::text, ''), '~' order by i.key), '')) from places.ta_part(p_part, p_area, p_words) i;
$$;
create function places.ta_home() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('on', (select ta_check_on from explorer.app_setting), 'running', exists (select 1 from places.ta_run where ended_at is null and until > now()),
    'good_at', (select min(s.seen_at) from places.ta_source s where s.what <> 'notice'), 'never', exists (select 1 from places.ta_source where what <> 'notice' and seen_at is null), 'failing', (select min(failing_since) from places.ta_source where listed),
    'error', (select last_error from places.ta_source where listed and last_error is not null order by what = 'notice', next_at limit 1), 'more', exists (select 1 from places.ta_source where listed and next_at <= now()),
    'prices', (select count(*) from places.ta_part('prices', null, null)), 'routes', (select count(*) from places.ta_part('routes', null, null)), 'later', (select count(*) from places.ta_part('later', null, null)),
    'look', (select count(*) from places.ta_part('look', null, null) where kind <> 'place'), 'places', (select count(*) from places.ta_part('look', null, null) where kind = 'place'),
    'areas', (select coalesce(jsonb_agg(distinct area order by area), '[]'::jsonb) from places.ta_item where state = 'waiting' and area is not null),
    'notices', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'day', day, 'state', state, 'rows', rows, 'read_at', read_at) order by day desc nulls last, title), '[]'::jsonb) from places.ta_source where what = 'notice' and listed));
$$;
create function places.ta_list(p_part text, p_area text, p_words text, p_skip integer) returns jsonb language sql stable security definer set search_path = '' as $$
  with found as (select i.*, case i.kind when 'held' then 0 when 'notice' then 1 when 'price' then 2 when 'unsure' then 3 when 'gone' then 4 else 5 end as rank from places.ta_part(p_part, p_area, p_words) i),
  part as (select * from found order by rank, case when kind = 'place' then -rows end nulls first, area nulls first, from_name, to_name, via nulls first, key limit 50 offset greatest(p_skip, 0))
  select jsonb_build_object('total', (select count(*) from found), 'live', (select count(*) from found f join places.route_way w on w.route_id = f.route_id and w.way = f.way and w.state = 'published'), 'seen', places.ta_seen(p_part, p_area, p_words),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'kind', p.kind, 'why', p.why, 'route', p.route_id, 'type', p.type, 'area', p.area, 'from', p.from_name, 'to', p.to_name, 'via', p.via, 'was', p.was, 'amount', p.amount, 'start', p.start, 'rows', p.rows, 'facts', p.facts,
        'live', coalesce(w.state = 'published', false)) order by p.rank, case when p.kind = 'place' then -p.rows end nulls first, p.area nulls first, p.from_name, p.to_name, p.via nulls first, p.key), '[]'::jsonb) from part p left join places.route_way w on w.route_id = p.route_id and w.way = p.way));
$$;

-- Yes. p_keys, or everything in the part as it was on the screen (p_seen). An odd one is only ever used by itself.
create function places.ta_use(p_actor uuid, p_owner boolean, p_keys text[], p_part text, p_area text, p_words text, p_seen text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare i places.ta_item; v_keys text[]; v_route uuid; v_type text; v_way text; n integer := 0; v_live integer := 0; v_wait integer := 0; v_done text;
begin
  perform pg_advisory_xact_lock(hashtextextended('places.ta', 0));
  if p_keys is null then
    if p_part not in ('prices', 'routes', 'later') then raise exception using errcode = 'PT400', message = 'Answer these one at a time'; end if;
    if places.ta_seen(p_part, p_area, p_words) is distinct from p_seen then raise exception using errcode = 'PT409', message = 'These changed. Look again'; end if;
    select array_agg(key) into v_keys from places.ta_part(p_part, p_area, p_words);
  else v_keys := p_keys; end if;
  if coalesce(cardinality(v_keys), 0) = 0 then raise exception using errcode = 'PT409', message = 'These changed. Look again'; end if;
  for i in select * from places.ta_item where key = any (v_keys) and state = 'waiting' and kind in ('price', 'later', 'new_route') order by key for update loop
    if i.why is not null and cardinality(v_keys) > 1 then raise exception using errcode = 'PT400', message = 'Answer these one at a time'; end if;
    if i.kind = 'later' and i.start > places.ta_today() then
      update places.ta_item set state = 'approved', said_by = p_actor, said_owner = p_owner, at = now() where key = i.key; n := n + 1; continue;
    end if;
    v_route := i.route_id; v_way := i.way;
    if i.kind = 'new_route' then
      v_type := coalesce(i.type, (select slug from places.transport_type where country = 'JM' order by sort, slug limit 1));
      insert into places.route (country, type, type_sure, town_a, town_b, via) values ('JM', v_type, i.type is not null, i.town_a, i.town_b, i.via) on conflict do nothing returning id into v_route;
      if v_route is null then select id into v_route from places.route where country = 'JM' and type = v_type and least(town_a, town_b) = least(i.town_a, i.town_b) and greatest(town_a, town_b) = greatest(i.town_a, i.town_b) and lower(coalesce(btrim(via), '')) = lower(coalesce(btrim(i.via), ''));
      else
        insert into places.route_way (route_id, way) values (v_route, 'ab'), (v_route, 'ba');
        insert into places.route_change (route_id, what, now, actor) values (v_route, 'loaded', 'the Transport Authority', p_actor);
      end if;
      select case when town_a = i.town_a then 'ab' else 'ba' end into v_way from places.route where id = v_route;
      update places.route_way set state = 'to_check' where route_id = v_route and way = v_way and state = 'unknown';
      update places.route_way set official_fare = i.amount, official_start = i.start where route_id = v_route and way = v_way and i.amount is not null;
      update places.route set official_seen_at = now(), official_missed = 0 where id = v_route;
    end if;
    if i.amount is not null then
      v_done := places.ta_put(v_route, v_way, i.amount, i.start, p_actor, p_owner);
      if v_done = 'live' then v_live := v_live + 1; elsif exists (select 1 from places.route_way where route_id = v_route and way = v_way and state = 'published') then v_wait := v_wait + 1; end if;
    end if;
    update places.ta_item set state = 'used', said_by = p_actor, said_owner = p_owner, at = now(), route_id = v_route where key = i.key;
    n := n + 1;
  end loop;
  if n <> cardinality(array(select distinct unnest(v_keys))) then raise exception using errcode = 'PT409', message = 'These changed. Look again'; end if;
  return jsonb_build_object('used', n, 'live', v_live, 'waiting', v_wait);
end $$;
create function places.ta_not_now(p_actor uuid, p_keys text[]) returns void language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update places.ta_item set state = 'not_now', said_by = p_actor, at = now() where key = any (p_keys) and state = 'waiting';
  get diagnostics n = row_count;
  if n <> cardinality(array(select distinct unnest(p_keys))) then raise exception using errcode = 'PT409', message = 'These changed. Look again'; end if;
end $$;
-- "It's this town", remembered for every file and every check after this.
create function places.ta_town(p_actor uuid, p_key text, p_town text) returns void language plpgsql security definer set search_path = '' as $$
declare i places.ta_item;
begin
  if geo.plug_town(p_town) is null or left(p_town, 2) <> 'JM' then raise exception using errcode = 'PT400', message = 'Choose the town from the list'; end if;
  select * into i from places.ta_item where key = p_key and kind = 'place' and state = 'waiting' for update;
  if i.key is null then raise exception using errcode = 'PT409', message = 'These changed. Look again'; end if;
  insert into geo.town_name (country, area, spelling, key, pcode, added_by) values ('JM', coalesce(i.facts ->> 'area', ''), i.from_name, i.facts ->> 'name', p_town, p_actor)
    on conflict (country, area, key) do update set pcode = excluded.pcode, spelling = excluded.spelling, added_by = excluded.added_by, added_at = now();
  update places.ta_item set state = 'used', said_by = p_actor, at = now() where key = p_key;
end $$;
-- Something looked wrong and was kept aside: use it anyway, or never.
create function places.ta_held(p_actor uuid, p_source uuid, p_use boolean) returns void language plpgsql security definer set search_path = '' as $$
declare s places.ta_source;
begin
  select * into s from places.ta_source where id = p_source and state = 'held' for update;
  if s.id is null then raise exception using errcode = 'PT409', message = 'These changed. Look again'; end if;
  update places.ta_item set state = case when p_use then 'used' else 'not_now' end, said_by = p_actor, at = now() where source_id = p_source and kind = 'held';
  if not p_use then return; end if;
  if s.held is not null then
    delete from places.ta_row where source_id = s.id;
    insert into places.ta_row (source_id, n, area, from_name, to_name, via, type, start, km, amount, fits)
      select s.id, r.n, r.area, r.from_name, r.to_name, nullif(r.via, ''), r.type, r.start, r.km, r.amount, r.fits from jsonb_to_recordset(s.held) r (n integer, area text, from_name text, to_name text, via text, type text, start date, km numeric, amount numeric, fits boolean);
  end if;
  update places.ta_source set state = 'read', why = null, held = null, allowed = mark, rows = case when s.held is not null then jsonb_array_length(s.held) else rows end, read_at = now() where id = s.id;
end $$;
create function places.ta_switch(p_on boolean) returns void language sql security definer set search_path = '' as $$ update explorer.app_setting set ta_check_on = p_on where only_row $$;

-- 7. By itself --------------------------------------------------------------------------------------------------------
create function private.invoke_plug_ta_check() returns void language plpgsql security definer set search_path = '' as $$
declare secret text;
begin
  perform places.ta_begin();
  if not (select ta_check_on from explorer.app_setting) or not exists (select 1 from places.ta_source where listed and next_at <= now()) or exists (select 1 from places.ta_run where ended_at is null and until > now()) then return; end if;
  select value into secret from private.fleet_ops_secrets where name = 'fleet_cron_secret';
  if secret is null or length(secret) < 8 then raise exception 'fleet_cron_secret missing'; end if;
  perform net.http_post(url := 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/explorer/jobs/ta-check', headers := jsonb_build_object('Content-Type', 'application/json', 'X-Fleet-Cron-Secret', secret), body := '{}'::jsonb, timeout_milliseconds := 140000);
end $$;
revoke all on function private.invoke_plug_ta_check(), private.ta_origin() from public, anon, authenticated, service_role;
-- Runs, answers and notices taken off the site go after a year. What we use now stays.
create function places.ta_tidy() returns void language sql security definer set search_path = '' as $$
  delete from places.ta_run where ended_at < now() - interval '12 months';
  delete from places.ta_item where state in ('used', 'overtaken') and at < now() - interval '12 months';
  delete from places.ta_source where what = 'notice' and not listed and coalesce(seen_at, first_at) < now() - interval '12 months';
$$;
select cron.schedule('plug-ta-check', '*/10 * * * *', 'select private.invoke_plug_ta_check()');
select cron.schedule('plug-ta-clean', '45 8 * * *', 'select places.ta_tidy()');
create or replace function explorer.plug_jobs() returns table (job text, quiet interval) language sql immutable set search_path = '' as $$
  values ('partners-morning-list', interval '26 hours'), ('partners-morning-email', '30 minutes'), ('partners-morning-push', '30 minutes'), ('partners-hold-asks', '30 minutes'), ('plug-daily-alerts', '26 hours'), ('plug-messages', '10 minutes'), ('plug-ta-check', '40 minutes'),
    ('partners-closing-notice', '3 hours'), ('partners-photo-clean-up', '26 hours'), ('partners-clean-up', '26 hours'), ('partners-old-businesses', '26 hours'), ('plug-paper-reads-clean', '3 hours'), ('plug-messages-clean', '26 hours'), ('plug-ta-clean', '26 hours');
$$;

-- 8. Closed to everyone but the server.
do $$
declare t text; f regprocedure;
begin
  foreach t in array array['places.ta_source', 'places.ta_row', 'places.ta_run', 'places.ta_item'] loop
    execute format('alter table %s enable row level security', t);
    execute format('revoke all on %s from public, anon, authenticated', t);
    execute format('grant select on %s to service_role', t);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'places' and p.proname like 'ta\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
notify pgrst, 'reload schema';

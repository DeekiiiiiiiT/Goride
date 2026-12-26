-- Pin a stand (docs/plans/plug-pin-a-stand.md): what staff save where the taxis wait, and stands that keep their routes when two are joined.

-- 1. What was sent from the street, once. Also who and how good the location was: never shown in Roam Plug.
create table places.stand_survey (
  key uuid primary key,
  place_id text not null references places.place (id) on delete cascade,
  accuracy_m numeric(8, 1),
  sent jsonb not null,
  made_by uuid,
  made_at timestamptz not null default now()
);
create index stand_survey_place on places.stand_survey (place_id);

-- 2. Places the taxis go that aren't on the town list yet. Kept with the stand until they are.
create table places.stand_lead (
  id uuid primary key default gen_random_uuid(),
  place_id text not null references places.place (id) on delete cascade,
  to_name text not null check (length(btrim(to_name)) between 2 and 80),
  type text,
  fare numeric(12, 2) check (fare > 0),
  goes_back boolean not null default false,
  made_by uuid,
  made_at timestamptz not null default now()
);
create unique index stand_lead_once on places.stand_lead (place_id, lower(btrim(to_name)));

create function places.is_stand(p_type text) returns boolean language sql immutable set search_path = '' as $$ select p_type in ('taxi_stand', 'bus_terminal', 'bus_stop'); $$;

-- 3. Joining two stands: the routes, and the facts the kept one doesn't have, go with it.
create function places.keep_stand_links() returns trigger language plpgsql security definer set search_path = '' as $$
begin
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
create trigger place_keep_stand_links after update of duplicate_of on places.place
  for each row when (new.duplicate_of is not null and new.duplicate_of is distinct from old.duplicate_of) execute function places.keep_stand_links();

-- 4. The stands close to a pin, to say "same" or "different".
create function places.near_stands(p_country text, p_lat double precision, p_lng double precision, p_not text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  with here as (select public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography as at)
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'how', p.address, 'park', p.attributes ->> 'park', 'photo', p.attributes ->> 'photo_key', 'metres', round(public.st_distance(p.geog, here.at))) order by public.st_distance(p.geog, here.at), p.id), '[]'::jsonb)
  from places.place p cross join here
  where p.country = p_country and places.is_stand(p.place_type) and p.status in ('verified', 'pending', 'learnt') and public.st_dwithin(p.geog, here.at, 50) and p.id <> all (coalesce(p_not, '{}'));
$$;

-- 5. Everything the page needs with no signal: the towns, the routes there are, and the file's rows that had no town.
create function places.stand_kit(p_country text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'towns', (select coalesce(jsonb_agg(jsonb_build_object('id', b.pcode, 'name', b.name, 'area', a.name, 'lat', b.center_lat, 'lng', b.center_lng) order by b.name, b.pcode), '[]'::jsonb) from geo.boundaries b left join geo.boundaries a on a.pcode = geo.first_area(b.pcode)
      where b.admin_level = 3 and b.status = 'active' and b.center_lat is not null and b.center_lng is not null and left(b.pcode, 2) = p_country),
    'names', (select coalesce(jsonb_agg(distinct jsonb_build_array(key, pcode)), '[]'::jsonb) from geo.town_name where country = p_country),
    'routes', (select coalesce(jsonb_agg(jsonb_build_array(r.id, r.town_a, r.town_b, r.via, case when r.type_sure then r.type end, coalesce(ab.fare, ba.fare)) order by r.created_at, r.id), '[]'::jsonb)
      from places.route r join places.desk_way ab on ab.route_id = r.id and ab.way = 'ab' join places.desk_way ba on ba.route_id = r.id and ba.way = 'ba' where r.country = p_country),
    'loose', (select coalesce(jsonb_agg(jsonb_build_array(from_name, to_name, via, type, fare) order by from_name, to_name, key), '[]'::jsonb) from places.route_file_row where country = p_country and outcome = 'no_town'));
$$;

-- 6. Save it all, or nothing. Sent twice, it is saved once. Gives back "near" instead of saving when somebody has to say if it is the same stand.
create function places.save_stand(p_country text, p_key uuid, p_actor uuid, p_owner boolean, p_stand jsonb) returns jsonb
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
    perform places.save_way(r.id, v_way, r.updated_at, p_actor, p_owner, jsonb_strip_nulls(jsonb_build_object('type', case when not r.type_sure then g ->> 'type' end, 'stands', v_ids, 'fare', (g ->> 'fare')::numeric, 'back', case when (g ->> 'back')::boolean then true end)));
    if cardinality(places.way_missing(r.id, v_way)) = 0 and exists (select 1 from places.route_way where route_id = r.id and way = v_way and state = 'to_check') then
      perform places.save_way(r.id, v_way, (select updated_at from places.route where id = r.id), p_actor, p_owner, '{"ready": true}'::jsonb);
      v_ready := v_ready + 1;
    end if;
    v_routes := v_routes + 1;
  end loop;
  return jsonb_build_object('id', v_id, 'routes', v_routes, 'ready', v_ready, 'loose', v_loose);
end $$;

create function places.stand_leads(p_place text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'to', to_name, 'type', type, 'fare', fare) order by to_name, id), '[]'::jsonb) from places.stand_lead where place_id = p_place;
$$;

-- 7. Roam Plug says how to find the stand, and shows it.
create or replace function places.route_stands(p_route uuid, p_end text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'type', v.place_type, 'lat', v.lat, 'lng', v.lng, 'how', v.address, 'park', v.details ->> 'park', 'photo', v.details ->> 'photo_key', 'photo2', v.details ->> 'photo2_key') order by v.name, v.id), '[]'::jsonb)
  from places.route_stand s join places.public_place v on v.id = s.place_id where s.route_id = p_route and s.route_end = p_end;
$$;
create or replace function places.plug_place(p_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select places.plug_row(v) || jsonb_build_object('photo', v.details ->> 'photo_key', 'photo2', v.details ->> 'photo2_key', 'park', v.details ->> 'park', 'routes', (select coalesce(jsonb_agg(places.plug_trip(l.route_id || '.' || l.way) order by b.name, l.amount, l.route_id), '[]'::jsonb)
      from places.route_stand s join places.live_way l on l.route_id = s.route_id and l.from_end = s.route_end join geo.boundaries b on b.pcode = l.to_town where s.place_id = v.id))
  from places.public_place v where v.id = p_id;
$$;

-- 8. Closed to everyone but the server.
do $$
declare t text; f regprocedure;
begin
  foreach t in array array['places.stand_survey', 'places.stand_lead'] loop
    execute format('alter table %s enable row level security', t);
    execute format('revoke all on %s from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on %s to service_role', t);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'places' and p.proname in ('is_stand', 'keep_stand_links', 'near_stands', 'stand_kit', 'save_stand', 'stand_leads', 'route_stands', 'plug_place') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

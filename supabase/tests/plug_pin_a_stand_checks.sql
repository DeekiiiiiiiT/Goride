-- Pin a stand (docs/plans/plug-pin-a-stand.md). Everything is rolled back.
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.refused(p_sql text, p_code text, p_label text) returns void language plpgsql as $$
begin begin execute p_sql; exception when others then if sqlstate <> p_code then raise exception '%: % %', p_label, sqlstate, sqlerrm; end if; return; end; raise exception '%: was allowed', p_label; end $$;
create function pg_temp.way(p uuid, w text) returns text language sql as $$ select state || ' ' || coalesce(fare_next::text, '-') from places.route_way where route_id = p and way = w $$;

-- 1. Only the server.
do $$
declare r record; t text;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'places' and p.proname in ('near_stands', 'stand_kit', 'save_stand', 'stand_leads', 'keep_stand_links', 'route_stands', 'plug_place') loop
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then raise exception 'public can run %', r.proname; end if;
  end loop;
  foreach t in array array['places.stand_survey', 'places.stand_lead'] loop
    if has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select, insert') then raise exception '% is open', t; end if;
  end loop;
end $$;

insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug, center_lat, center_lng) values ('JM980001', 1, null, 'Dtq Parish', 'dtq-p', null, null), ('JM98000101', 2, 'JM980001', 'Dtq mid', 'dtq-m', null, null),
  ('JM9800010101', 3, 'JM98000101', 'Dtq Alpha', 'dtq-a', 17.95, -76.90), ('JM9800010102', 3, 'JM98000101', 'Dtq Beta', 'dtq-b', 17.95, -76.95), ('JM9800010103', 3, 'JM98000101', 'Dtq Gamma', 'dtq-c', 17.95, -77.00);
insert into auth.users (id, email) values ('00000000-0000-4000-9000-0000000000d1', 'dtq1@local.test');

do $$
declare me uuid := '00000000-0000-4000-9000-0000000000d1'; a text := 'JM9800010101'; b text := 'JM9800010102'; c text := 'JM9800010103'; j jsonb; r uuid; q uuid; s1 text; s2 text; k uuid := gen_random_uuid(); base jsonb; n integer;
begin
  -- The file's route comes INTO the town the stand is in, and its kind isn't known.
  insert into places.route (country, type, type_sure, town_a, town_b) values ('JM', 'route_taxi', false, b, a) returning id into r;
  insert into places.route_way (route_id, way, state, fare_next, fare_from) values (r, 'ab', 'to_check', 150, 'file'), (r, 'ba', 'unknown', null, null);
  base := jsonb_build_object('town', a, 'name', 'Dtq Stand', 'lat', 17.9501, 'lng', -76.9001, 'accuracy', 8.4, 'how', 'By the big tree', 'park', 'Dtq Taxi Park', 'photo_key', 'plug/stands/x.jpg',
    'goes', jsonb_build_array(jsonb_build_object('town', b, 'route', r, 'type', 'hackney', 'fare', 170), jsonb_build_object('town', c, 'type', 'route_taxi', 'fare', 200, 'back', true), jsonb_build_object('name', 'Dtq Scheme', 'type', 'route_taxi', 'fare', 120)));
  if not exists (select 1 from places.transport_type where country = 'JM' and slug = 'hackney') then base := jsonb_set(base, '{goes,0,type}', '"route_taxi"'); end if;

  -- 2. New stand: on the map, routes from here get it and the fare, nothing is published.
  j := places.save_stand('JM', k, me, false, base); s1 := j ->> 'id';
  perform pg_temp.is(j - 'id', '{"routes": 2, "ready": 2, "loose": 1}'::jsonb, 'saved');
  perform pg_temp.is(pg_temp.way(r, 'ba'), 'ready 170.00', 'the way from here'); perform pg_temp.is(pg_temp.way(r, 'ab'), 'to_check 150.00', 'the way into here keeps its own fare');
  perform pg_temp.is((select type_sure from places.route where id = r), true, 'the kind is known now');
  select id into q from places.route where town_a = a and town_b = c; perform pg_temp.is(pg_temp.way(q, 'ab'), 'ready 200.00', 'a new route'); perform pg_temp.is(pg_temp.way(q, 'ba'), 'to_check -', 'the way back is not given a fare');
  perform pg_temp.is((select status || ' ' || pin_state || ' ' || country from places.place where id = s1), 'verified confirmed JM', 'on the map');
  perform pg_temp.is(places.plug_place(s1) ->> 'park', 'Dtq Taxi Park', 'the park in Roam Plug');
  perform pg_temp.is(places.route_stands(r, 'b') -> 0 ->> 'how', 'By the big tree', 'how to find it');
  perform pg_temp.is((select count(*)::integer from places.route_way where state = 'published' and route_id in (r, q)), 0, 'nothing published');

  -- 3. Sent twice: once.
  perform pg_temp.is(places.save_stand('JM', k, me, false, base), jsonb_build_object('id', s1, 'already', true), 'sent twice');

  -- 4. One close by: asked, and nothing kept. Then different, then the same.
  k := gen_random_uuid(); base := base || '{"name": "Dtq Second", "lat": 17.9503}'::jsonb;
  j := places.save_stand('JM', k, me, false, base); perform pg_temp.is(j -> 'near' -> 0 ->> 'id', s1, 'asked'); perform pg_temp.is((j -> 'near' -> 0 ->> 'metres')::integer between 15 and 30, true, 'how far');
  perform pg_temp.is(exists (select 1 from places.stand_survey where key = k), false, 'nothing kept');
  j := places.save_stand('JM', k, me, false, base || jsonb_build_object('different', jsonb_build_array(s1), 'photo_key', null)); s2 := j ->> 'id';
  perform pg_temp.is(s2 <> s1, true, 'another stand'); perform pg_temp.is(jsonb_array_length(places.route_stands(r, 'b')), 2, 'both on the route');
  perform pg_temp.is((select count(*)::integer from places.place_not_duplicate where s1 in (place_a, place_b) and s2 in (place_a, place_b)), 1, 'remembered as two');
  j := places.save_stand('JM', gen_random_uuid(), me, false, base || jsonb_build_object('into', s1, 'how', 'Elsewhere', 'goes', '[]'::jsonb)); perform pg_temp.is(j ->> 'id', s1, 'the same stand');
  perform pg_temp.is((select name || '/' || address from places.place where id = s1), 'Dtq Stand/By the big tree', 'its own words stay');

  -- 5. All or nothing.
  select count(*) into n from places.place;
  perform pg_temp.refused(format('select places.save_stand(%L, %L, %L, false, %L)', 'JM', gen_random_uuid(), me, base || jsonb_build_object('lat', 17.99, 'goes', jsonb_build_array(jsonb_build_object('town', a, 'type', 'route_taxi')))), 'PT400', 'to its own town');
  perform pg_temp.refused(format('select places.save_stand(%L, %L, %L, false, %L)', 'JM', gen_random_uuid(), me, base || '{"town": "XX1"}'::jsonb), 'PT400', 'no such town');
  perform pg_temp.is((select count(*)::integer from places.place), n, 'nothing half saved');

  -- 6. Joined: the routes and the missing facts move over.
  update places.place set address = null where id = s2;
  update places.place set attributes = attributes - 'photo_key' where id = s2;
  perform places.merge_place(s2, s1, 'One stand', me::text);
  perform pg_temp.is((select jsonb_agg(place_id) from places.route_stand where route_id = r), jsonb_build_array(s2), 'one stand on the route');
  perform pg_temp.is((select address || ' ' || (attributes ->> 'photo_key') from places.place where id = s2), 'By the big tree plug/stands/x.jpg', 'its facts moved'); perform pg_temp.is(jsonb_array_length(places.stand_leads(s2)), 1, 'its places moved');

  -- 7. What the page keeps on the phone.
  j := places.stand_kit('JM'); perform pg_temp.is(j -> 'towns' @> jsonb_build_array(jsonb_build_object('id', a)), true, 'towns'); perform pg_temp.is(jsonb_typeof(j -> 'loose'), 'array', 'the rows with no town');
end $$;
rollback;
\echo ALL PIN A STAND CHECKS PASS

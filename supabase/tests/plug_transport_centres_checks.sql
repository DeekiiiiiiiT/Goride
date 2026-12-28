-- Transport centres (docs/plans/plug-transport-centres.md). Everything is rolled back.
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.refused(p_sql text, p_code text, p_label text) returns void language plpgsql as $$
begin begin execute p_sql; exception when others then if sqlstate <> p_code then raise exception '%: % %', p_label, sqlstate, sqlerrm; end if; return; end; raise exception '%: was allowed', p_label; end $$;
create function pg_temp.park(p text) returns text language sql as $$ select attributes ->> 'park' from places.place where id = p $$;

-- 1. Only the server.
do $$
declare r record; t text;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'places' and p.proname in ('stand_centre_words', 'centre_renamed', 'keep_centre_links', 'save_centre', 'change_centre', 'drop_centre', 'save_centre_stand', 'move_stand', 'apart_stands', 'desk_centres') loop
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then raise exception 'public can run %', r.proname; end if;
  end loop;
  foreach t in array array['places.centre', 'places.stand_centre'] loop
    if has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select, insert') then raise exception '% is open', t; end if;
  end loop;
end $$;

insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug, center_lat, center_lng) values ('JM980001', 1, null, 'Dtc Parish', 'dtc-p', null, null), ('JM98000101', 2, 'JM980001', 'Dtc mid', 'dtc-m', null, null),
  ('JM9800010101', 3, 'JM98000101', 'Dtc Alpha', 'dtc-a', 17.95, -76.90), ('JM9800010102', 3, 'JM98000101', 'Dtc Beta', 'dtc-b', 17.95, -76.95), ('JM9800010103', 3, 'JM98000101', 'Dtc Gamma', 'dtc-c', 17.95, -77.00);
insert into auth.users (id, email) values ('00000000-0000-4000-9000-0000000000d2', 'dtc1@local.test');

do $$
declare me uuid := '00000000-0000-4000-9000-0000000000d2'; a text := 'JM9800010101'; b text := 'JM9800010102'; c text := 'JM9800010103'; k uuid := gen_random_uuid(); k2 uuid := gen_random_uuid(); sk uuid := gen_random_uuid(); j jsonb; centre jsonb; stand jsonb; c1 text; c2 text; s1 text; s2 text; s3 text;
begin
  centre := jsonb_build_object('key', k, 'name', 'Dtc Terminus', 'town', a, 'lat', 17.9500, 'lng', -76.9000);
  stand := jsonb_build_object('town', c, 'name', 'Dtc Beta taxis', 'lat', 17.9502, 'lng', -76.9001, 'park', 'Something typed', 'goes', jsonb_build_array(jsonb_build_object('town', b, 'type', 'route_taxi', 'fare', 170), jsonb_build_object('name', 'Dtc Scheme', 'type', 'route_taxi', 'fare', 120)));

  -- 2. A centre is saved once, on the map, and is not a stand.
  j := places.save_centre('JM', k, me, centre); c1 := j ->> 'id'; perform pg_temp.is(j ->> 'key', k::text, 'its key');
  perform pg_temp.is(places.save_centre('JM', k, me, centre), jsonb_build_object('id', c1, 'key', k, 'already', true), 'sent twice');
  perform pg_temp.is(places.save_centre('JM', k2, me, centre || '{"name": " dtc terminus "}'::jsonb), jsonb_build_object('id', c1, 'key', k, 'already', true), 'the same name in the same town');
  perform pg_temp.is((select place_type || ' ' || status || ' ' || pin_state from places.place where id = c1), 'transport_centre verified confirmed', 'on the map');
  perform pg_temp.is((select place_type from places.public_place where id = c1), 'transport_centre', 'in Roam Plug'); perform pg_temp.is(places.is_stand('transport_centre'), false, 'not a stand');
  perform pg_temp.refused(format('select places.save_centre(%L, %L, %L, %L)', 'JM', gen_random_uuid(), me, centre || '{"name": "X"}'::jsonb), 'PT400', 'no name');
  perform pg_temp.refused(format('select places.save_centre(%L, %L, %L, %L)', 'JM', gen_random_uuid(), me, centre || '{"name": "Dtc Other", "town": "JMX"}'::jsonb), 'PT400', 'no such town');

  -- 3. A stand inside it: not asked whether it is the centre, leaves from the centre's town, says which centre.
  j := places.save_centre_stand('JM', sk, me, false, stand, centre); s1 := j ->> 'id';
  perform pg_temp.is(j - 'id', '{"routes": 1, "ready": 1, "loose": 1}'::jsonb, 'saved'); perform pg_temp.is(pg_temp.park(s1), 'Dtc Terminus', 'its words');
  perform pg_temp.is((select count(*)::integer from places.route where town_a = a and town_b = b), 1, 'from the centre''s town'); perform pg_temp.is((select count(*)::integer from places.route where c in (town_a, town_b)), 0, 'not from the one sent');
  perform pg_temp.is(places.save_centre_stand('JM', sk, me, false, stand, centre), jsonb_build_object('id', s1, 'already', true), 'the stand sent twice');
  -- Put right after a lost answer: still says which centre it is in.
  perform places.save_centre_stand('JM', gen_random_uuid(), me, false, stand || jsonb_build_object('into', s1, 'mend', true), centre); perform pg_temp.is((select attributes ->> 'park' from places.place where id = s1), 'Dtc Terminus', 'its centre after being put right');
  perform pg_temp.is(places.plug_place(s1) ->> 'park', 'Dtc Terminus', 'Roam Plug says it');

  -- 4. With the centre still only on the phone: both are saved together. A stand close by is still asked about, and nothing half kept.
  j := places.save_centre_stand('JM', gen_random_uuid(), me, false, stand || '{"name": "Dtc Next", "lat": 17.9503}'::jsonb, centre); perform pg_temp.is(j -> 'near' -> 0 ->> 'id', s1, 'asked');
  centre := centre || jsonb_build_object('key', k2, 'name', 'Dtc Second', 'lat', 17.97); j := places.save_centre_stand('JM', gen_random_uuid(), me, false, stand || '{"name": "Dtc Far", "lat": 17.9702}'::jsonb, centre); s2 := j ->> 'id';
  select place_id into c2 from places.centre where key = k2; perform pg_temp.is((select centre_id from places.stand_centre where stand_id = s2), c2, 'the new centre');

  -- 4b. The same spot, another place: its own stand, and nobody is asked. The same place, or nothing said: asked.
  stand := stand || jsonb_build_object('name', 'Dtc Gamma taxis', 'goes', jsonb_build_array(jsonb_build_object('town', c, 'type', 'route_taxi', 'fare', 90)));
  perform pg_temp.is(places.apart_stands('JM', stand), array[s1], 'somewhere else'); perform pg_temp.is(places.apart_stands('JM', stand || jsonb_build_object('goes', jsonb_build_array(jsonb_build_object('town', b)))), '{}'::text[], 'the same place'); perform pg_temp.is(places.apart_stands('JM', stand || '{"goes": [{"name": " dtc scheme "}]}'::jsonb), '{}'::text[], 'the same place by name'); perform pg_temp.is(places.apart_stands('JM', stand || '{"goes": []}'::jsonb), '{}'::text[], 'nothing said');
  insert into places.place (id, place_type, name, lat, lng, country, status) values ('dtc-bus', 'bus_stop', 'Dtc Bus Stop', 17.9502, -76.9001, 'JM', 'verified'); perform pg_temp.is(places.apart_stands('JM', stand) @> array['dtc-bus', s1], true, 'a bus stop is not a taxi stand');
  delete from places.place where id = 'dtc-bus';

  -- 5. The list.
  j := places.desk_centres('JM');
  perform pg_temp.is((select x -> 'stands' -> 0 -> 'goes' from jsonb_array_elements(j -> 'centres') x where x ->> 'key' = k::text), '["Dtc Beta", "Dtc Scheme"]'::jsonb, 'its stand and where it goes');
  perform pg_temp.is((select x -> 'town' ->> 'name' from jsonb_array_elements(j -> 'centres') x where x ->> 'key' = k::text), 'Dtc Alpha', 'its town'); perform pg_temp.is(exists (select 1 from jsonb_array_elements(j -> 'roadside') x where x ->> 'id' in (s1, s2)), false, 'not on the roadside');

  -- 6. A new name reaches its stands. The town stays while there are stands. Not two of one name.
  perform places.change_centre('JM', k, '{"name": "Dtc Big Terminus", "town": "JM9800010101", "lat": 17.9501, "lng": -76.9}'::jsonb);
  perform pg_temp.is(pg_temp.park(s1), 'Dtc Big Terminus', 'the new name'); perform pg_temp.is((select lat::text from places.place where id = c1), '17.9501', 'moved');
  perform pg_temp.refused(format('select places.change_centre(%L, %L, %L)', 'JM', k, '{"name": "Dtc Big Terminus", "town": "JM9800010102", "lat": 17.95, "lng": -76.9}'), 'PT409', 'another town');
  perform pg_temp.refused(format('select places.change_centre(%L, %L, %L)', 'JM', k, '{"name": "dtc second", "town": "JM9800010101", "lat": 17.95, "lng": -76.9}'), 'PT409', 'a name twice');
  perform pg_temp.refused(format('select places.change_centre(%L, %L, %L)', 'JM', gen_random_uuid(), '{"name": "Dtc No", "town": "JM9800010101", "lat": 17.95, "lng": -76.9}'), 'PT404', 'one that isn''t there');

  -- 7. A stand is moved, taken out, and can't join a centre of another town.
  perform places.move_stand('JM', s2, k); perform pg_temp.is(pg_temp.park(s2), 'Dtc Big Terminus', 'moved in');
  perform places.move_stand('JM', s2, null); perform pg_temp.is(pg_temp.park(s2), null, 'on the roadside'); perform pg_temp.is(exists (select 1 from jsonb_array_elements(places.desk_centres('JM') -> 'roadside') x where x ->> 'id' = s2), true, 'listed there');
  perform places.save_centre('JM', '00000000-0000-4000-9000-0000000000e1', me, jsonb_build_object('name', 'Dtc Gamma Centre', 'town', c, 'lat', 17.95, 'lng', -77.0));
  perform pg_temp.refused(format('select places.move_stand(%L, %L, %L)', 'JM', s2, '00000000-0000-4000-9000-0000000000e1'), 'PT409', 'its routes leave from elsewhere');
  perform pg_temp.refused(format('select places.move_stand(%L, %L, %L)', 'JM', c1, k), 'PT404', 'a centre is not a stand');

  -- 8. Joining two stands keeps the centre; joining two centres keeps the stands.
  perform places.merge_place(s2, s1, 'One stand', me::text); perform pg_temp.is((select centre_id from places.stand_centre where stand_id = s2), c1, 'the kept stand is in it');
  perform places.merge_place(c2, c1, 'One centre', me::text); perform pg_temp.is((select centre_id from places.stand_centre where stand_id = s2), c2, 'the stands moved'); perform pg_temp.is(pg_temp.park(s2), 'Dtc Second', 'and say so');
  perform pg_temp.is(places.save_centre('JM', k, me, centre || '{"name": "Dtc Terminus"}'::jsonb) ->> 'key', k2::text, 'a phone that still has the old one gets the kept one');

  -- 9. Only an empty one is deleted; deleting a stand empties it.
  perform pg_temp.refused(format('select places.drop_centre(%L, %L)', 'JM', k2), 'PT409', 'stands inside');
  perform places.move_stand('JM', s2, null); perform places.drop_centre('JM', k2); perform pg_temp.is((select status from places.place where id = c2), 'rejected', 'taken off'); perform pg_temp.is(exists (select 1 from places.public_place where id = c2), false, 'gone from Roam Plug');
  perform places.drop_centre('JM', k2);
  perform pg_temp.is(places.save_centre('JM', gen_random_uuid(), me, centre) ->> 'id' <> c2, true, 'the name can be used again');
end $$;
rollback;
\echo ALL TRANSPORT CENTRE CHECKS PASS

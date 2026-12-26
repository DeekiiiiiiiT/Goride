-- Dominion's Routes, Fares to check, file upload and Countries (docs/plans/roam-plug-revamp.md §4, §7, §10).
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
-- Makes its own towns, stands, routes and people. Everything is rolled back.
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.refused(p_sql text, p_code text, p_label text) returns void language plpgsql as $$
begin begin execute p_sql; exception when others then if sqlstate <> p_code then raise exception '%: % %', p_label, sqlstate, sqlerrm; end if; return; end; raise exception '%: was allowed', p_label; end $$;
create function pg_temp.seen(p uuid) returns timestamptz language sql as $$ select updated_at from places.route where id = p $$;
create function pg_temp.state(p uuid, w text) returns text language sql as $$ select state from places.route_way where route_id = p and way = w $$;

-- 1. Only the server can look or change anything.
do $$
declare r record; t text;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where (n.nspname = 'places' and (p.proname like 'desk\_%' or p.proname in ('way_missing', 'hold_route', 'add_route', 'put_fare_live', 'save_way', 'publish_route', 'take_down_way', 'decide_fare', 'route_book', 'load_route_file')))
      or (n.nspname = 'geo' and p.proname in ('country_ready', 'desk_countries', 'switch_country')) loop
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then raise exception 'public can run %', r.proname; end if;
    if not has_function_privilege('service_role', r.oid, 'execute') then raise exception 'the server cannot run %', r.proname; end if;
  end loop;
  foreach t in array array['places.route_change', 'places.route_file', 'places.route_file_row', 'places.desk_way', 'geo.town_name'] loop
    if has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select, insert') then raise exception '% is open', t; end if;
  end loop;
end $$;

insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug, center_lat, center_lng) values ('JM980001', 1, null, 'Dtq Parish', 'dtq-p', null, null), ('JM98000101', 2, 'JM980001', 'Dtq mid', 'dtq-m', null, null),
  ('JM9800010101', 3, 'JM98000101', 'Dtq Alpha', 'dtq-a', 17.62, -76.10), ('JM9800010102', 3, 'JM98000101', 'Dtq Beta', 'dtq-b', 17.62, -76.30), ('JM9800010103', 3, 'JM98000101', 'Dtq Gamma', 'dtq-c', 17.62, -76.50);
insert into places.place (id, place_type, name, lat, lng, country, status) values ('dt-a', 'taxi_stand', 'Dtq A', 17.621, -76.10, 'JM', 'verified'), ('dt-b', 'taxi_stand', 'Dtq B', 17.621, -76.30, 'JM', 'pending'), ('dt-c', 'shop', 'Dtq C', 17.621, -76.50, 'JM', 'verified');
insert into places.public_place (id, name, place_type, lat, lng) select id, name, place_type, lat, lng from places.place where id = 'dt-a' on conflict (id) do nothing;
insert into auth.users (id, email) values ('00000000-0000-4000-9000-0000000000d1', 'dtq1@local.test'), ('00000000-0000-4000-9000-0000000000d2', 'dtq2@local.test');
insert into explorer.profile (user_id) values ('00000000-0000-4000-9000-0000000000d1'), ('00000000-0000-4000-9000-0000000000d2') on conflict do nothing;

do $$
declare me uuid := '00000000-0000-4000-9000-0000000000d1'; you uuid := '00000000-0000-4000-9000-0000000000d2'; a text := 'JM9800010101'; b text := 'JM9800010102'; c text := 'JM9800010103'; j jsonb; r uuid; q uuid; s timestamptz; n integer; v_home jsonb := places.desk_home('JM');
begin
  -- 2. Adding: one way, to check, never the way back. The same one again opens the one that is here.
  j := places.add_route('JM', 'route_taxi', a, b, ' Hill  Road ', 260, me); r := (j ->> 'id')::uuid;
  perform pg_temp.is(j ->> 'already', 'false', 'added'); perform pg_temp.is(pg_temp.state(r, 'ab') || ' ' || pg_temp.state(r, 'ba'), 'to_check unknown', 'one way only');
  perform pg_temp.is(places.add_route('JM', 'route_taxi', b, a, 'hill road', null, me), jsonb_build_object('id', r, 'already', true), 'the same route the other way round');
  perform pg_temp.refused(format('select places.add_route(%L, %L, %L, %L, null, null, %L)', 'JM', 'route_taxi', a, a, me), 'PT400', 'one town twice'); perform pg_temp.refused(format('select places.add_route(%L, %L, %L, %L, null, null, %L)', 'JM', 'spaceship', a, b, me), 'PT400', 'a kind that is not here');
  perform pg_temp.is((places.desk_home('JM') ->> 'to_check')::integer - (v_home ->> 'to_check')::integer, 1, 'counted to check'); perform pg_temp.is((places.desk_home('JM') ->> 'no_stand')::integer - (v_home ->> 'no_stand')::integer, 1, 'counted without a stand');
  perform pg_temp.is(places.desk_list('JM', 'dtq', '', '', 'to_check', 1) ->> 'total', '1', 'in the list'); perform pg_temp.is(places.desk_list('JM', '', b, '', 'unknown', 1) ->> 'total', '1', 'by town and state');

  -- 3. Ready needs a stand on the map and a checked fare. Someone else's change is never written over.
  perform pg_temp.is(places.way_missing(r, 'ab'), array['stand'], 'a stand is missing'); s := pg_temp.seen(r);
  perform pg_temp.refused(format('select places.save_way(%L, %L, %L, %L, false, %L)', r, 'ab', s, me, '{"ready": true}'), 'PT409', 'ready without a stand');
  perform pg_temp.refused(format('select places.save_way(%L, %L, %L, %L, false, %L)', r, 'ab', s, me, '{"stands": ["dt-c"]}'), 'PT400', 'a shop is not a stand');
  perform places.save_way(r, 'ab', s, me, false, '{"stands": ["dt-b"]}'); perform pg_temp.is(places.way_missing(r, 'ab'), array['stand'], 'a stand that is not on the map yet does not count');
  perform pg_temp.refused(format('select places.save_way(%L, %L, %L, %L, false, %L)', r, 'ab', s, you, '{"fare": 1}'), 'PT409', 'an old copy');
  perform places.save_way(r, 'ab', pg_temp.seen(r), me, false, '{"stands": ["dt-a"], "ready": true}'); perform pg_temp.is(pg_temp.state(r, 'ab'), 'ready', 'ready');
  perform pg_temp.is((select count(*)::integer from places.live_way where route_id = r), 0, 'ready is not live');
  -- 4. The owner publishes. The fare goes live with its day.
  perform pg_temp.is(places.publish_route(r, pg_temp.seen(r), me), 1, 'published one way'); perform pg_temp.is((select amount from places.live_way where route_id = r), 260.00, 'live');
  perform pg_temp.refused(format('select places.publish_route(%L, %L, %L)', r, pg_temp.seen(r), me), 'PT409', 'nothing is ready');
  -- A new fare on a live way waits, and people still see the old one.
  perform places.save_way(r, 'ab', pg_temp.seen(r), you, false, '{"fare": 280}'); perform pg_temp.is((select amount from places.live_way where route_id = r), 260.00, 'the old fare until the owner says so');
  perform pg_temp.is(places.desk_list('JM', 'dtq', '', '', 'ready', 1) ->> 'total', '1', 'waiting for the owner'); perform places.publish_route(r, pg_temp.seen(r), me);
  perform pg_temp.is((select string_agg(amount::text, ',' order by amount) from places.route_fare where route_id = r), '260.00,280.00', 'both fares kept');
  perform pg_temp.is((select count(*)::integer from places.route_fare where route_id = r and ended_at is null), 1, 'one open fare');
  perform pg_temp.refused(format('select places.save_way(%L, %L, %L, %L, false, %L)', r, 'ab', pg_temp.seen(r), you, '{"via": "Other"}'), 'PT403', 'staff change where a live route passes');
  perform pg_temp.refused(format('select places.save_way(%L, %L, %L, %L, true, %L)', r, 'ab', pg_temp.seen(r), me, '{"stands": []}'), 'PT409', 'a live way without a stand');
  -- 5. The way back, only when ticked, with the fare that was accepted.
  perform places.save_way(r, 'ab', pg_temp.seen(r), me, false, '{"back": true, "back_fare": 280}'); perform pg_temp.is(pg_temp.state(r, 'ba'), 'to_check', 'goes back'); perform pg_temp.is((places.desk_route(r) #>> '{ways,ba,fare_next}'), '280.00', 'the same fare, accepted');
  perform places.save_way(r, 'ab', pg_temp.seen(r), me, false, '{"back": false}'); perform pg_temp.is(pg_temp.state(r, 'ba'), 'unknown', 'not back');
  -- 6. What people paid: counted once each, no names. Later reports stay. The owner's choice is live, staff's waits.
  insert into explorer.fare_report (user_id, route_id, way, day, amount, usual, far_off, paid, created_at) values (me, r, 'ab', current_date, 300, 280, false, 'today', now() - interval '2 hours'), (you, r, 'ab', current_date, 300, 280, false, 'today', now() - interval '1 hour');
  select x into j from jsonb_array_elements(places.desk_fares('JM')) x where x ->> 'route' = r::text; perform pg_temp.is((j ->> 'people') || ' ' || (j ->> 'paid') || ' ' || (j ->> 'ours'), '2 300.00 280.00', 'grouped');
  perform pg_temp.is(j::text ~ (me || '|' || you || '|dtq1'), false, 'nobody named');
  perform pg_temp.is(places.decide_fare(r, 'ab', pg_temp.seen(r), now() - interval '90 minutes', 300, null, you, false) -> 'users', jsonb_build_array(me), 'only the ones on the screen'); perform pg_temp.is((select amount from places.live_way where route_id = r), 280.00, 'staff: waits');
  perform pg_temp.is(places.decide_fare(r, 'ab', pg_temp.seen(r), now(), 300, null, me, true) ->> 'live', 'true', 'owner: live'); perform pg_temp.is((select amount from places.live_way where route_id = r), 300.00, 'live now');
  perform pg_temp.refused(format('select places.decide_fare(%L, %L, %L, now(), 300, null, %L, true)', r, 'ab', pg_temp.seen(r), me), 'PT409', 'decided twice');
  -- 7. Taken down with a reason, and people no longer see it.
  perform places.take_down_way(r, 'ab', pg_temp.seen(r), me, 'Road closed'); perform pg_temp.is((select count(*)::integer from places.live_way where route_id = r), 0, 'gone'); perform pg_temp.is(places.desk_route(r) #>> '{history,0,reason}', 'Road closed', 'why is kept');
  perform pg_temp.refused(format('select places.take_down_way(%L, %L, %L, %L, %L)', r, 'ab', pg_temp.seen(r), me, 'x'), 'PT409', 'down twice');

  -- 8. A file: all or nothing, the same row once, its fares never live and never ready by themselves.
  j := places.load_route_file('JM', me, 'dtq.xlsx', '[{"key": "dtq|1", "n": 2, "outcome": "loaded"}, {"key": "dtq|2", "n": 3, "outcome": "no_town"}]', jsonb_build_array(jsonb_build_object('area', 'dtq', 'spelling', 'Dtq Gama', 'key', 'dtqgama', 'pcode', c)),
    jsonb_build_array(jsonb_build_object('id', null, 'type', 'route_taxi', 'type_sure', false, 'a', b, 'b', c, 'via', null, 'goes', '["ab"]'::jsonb, 'fares', '{"ab": 390}'::jsonb), jsonb_build_object('id', r, 'type', null, 'type_sure', true, 'a', a, 'b', b, 'via', 'Hill Road', 'goes', '["ba"]'::jsonb, 'fares', '{"ba": 270}'::jsonb)));
  perform pg_temp.is(j, '{"added": 1, "changed": 1, "left_out": 1}'::jsonb, 'loaded'); select id into q from places.route where town_a = b and town_b = c;
  perform pg_temp.is(places.way_missing(q, 'ab'), array['kind', 'stand', 'fare'], 'everything still to check'); perform pg_temp.is(places.desk_route(q) #>> '{ways,ab,fare_from}', 'file', 'says it came from a file');
  perform pg_temp.is(places.route_book('JM') -> 'rows' ->> 'dtq|1', 'loaded', 'the row is known'); perform pg_temp.is(places.route_book('JM') -> 'rows' ? 'dtq|2', false, 'a row left out is asked about again');
  perform pg_temp.is(geo.plug_towns('JM', 'dtq gama') #>> '{0,name}', 'Dtq Gamma', 'the other spelling finds the town in the app');
  select count(*) into n from places.route; perform pg_temp.refused(format('select places.load_route_file(%L, %L, %L, %L, %L, %L)', 'JM', me, 'x', '[]', '[]', jsonb_build_array(jsonb_build_object('id', null, 'type', 'route_taxi', 'type_sure', true, 'a', a, 'b', c, 'goes', '["ab"]'::jsonb, 'fares', '{}'::jsonb), jsonb_build_object('id', null, 'type', 'route_taxi', 'type_sure', true, 'a', c, 'b', a, 'goes', '["ab"]'::jsonb, 'fares', '{}'::jsonb))), 'PT409', 'a route twice');
  perform pg_temp.is((select count(*)::integer from places.route), n, 'nothing was loaded');
  perform places.save_way(q, 'ab', pg_temp.seen(q), me, false, '{"type": "rural_stage", "fare": 390, "stands": ["dt-a"]}'); perform pg_temp.is(places.way_missing(q, 'ab'), '{}'::text[], 'a person checked each');
end $$;

-- 9. A country starts empty and can't be switched on until its list is finished.
do $$
declare s timestamptz;
begin
  insert into geo.country (code, name) values ('BB', 'Barbados'); select updated_at into s from geo.country where code = 'BB';
  perform pg_temp.is((select count(*)::integer from jsonb_each(geo.country_ready('BB')) where value = 'true'), 0, 'nothing ready');
  perform pg_temp.refused(format('select geo.switch_country(%L, true, %L)', 'BB', s), 'PT409', 'on too early'); perform pg_temp.refused($q$update geo.country set status = 'live' where code = 'BB'$q$, '23514', 'live with holes');
  perform pg_temp.refused(format('select geo.switch_country(%L, false, %L)', 'JM', (select updated_at from geo.country where code = 'JM')), 'PT409', 'the last country off');
  update geo.country set min_lat = 13, max_lat = 13.4, min_lng = -59.7, max_lng = -59.4, has_land_border = false, currency = 'BBD', money_sign = 'BDS$', time_zone = 'America/Barbados', area_name = 'Parish', area_name_plural = 'Parishes', areas = '{Christ Church}', dial_code = '1', phone_pattern = '^[0-9]{10}$', phone_example = '246 555 0100',
    emergency = '[{"kind": "police", "number": "211"}, {"kind": "fire", "number": "311"}, {"kind": "ambulance", "number": "511"}]', papers = '{fitness,registration}' where code = 'BB';
  insert into geo.boundaries (pcode, admin_level, name, slug, center_lat, center_lng) values ('BB980101', 3, 'Dtq Bridge', 'dtq-br', 13.1, -59.6);
  insert into places.place (id, place_type, name, lat, lng, status) values ('dt-bb', 'taxi_stand', 'Dtq BB', 13.1, -59.6, 'verified'); insert into places.public_place (id, name, place_type, lat, lng) values ('dt-bb', 'Dtq BB', 'taxi_stand', 13.1, -59.6) on conflict do nothing;
  perform pg_temp.is((select country from places.place where id = 'dt-bb'), 'BB', 'the place is in Barbados'); perform pg_temp.is(geo.country_ready('BB'), '{"map": true, "areas": true, "clock": true, "money": true, "phone": true, "towns": true, "papers": true, "places": true, "emergency": true}'::jsonb, 'all nine');
  perform geo.switch_country('BB', true, (select updated_at from geo.country where code = 'BB')); perform pg_temp.is((select status from geo.country where code = 'BB'), 'live', 'on');
  perform geo.switch_country('BB', false, (select updated_at from geo.country where code = 'BB')); perform pg_temp.is((select status from geo.country where code = 'BB'), 'off', 'off');
end $$;

-- 10. A border moves around a shop kept in Partners: it gets its new area, and Dominion still can't edit it.
do $$
begin
  insert into geo.boundaries (pcode, admin_level, name, slug, center_lat, center_lng) values ('JM00', 1, 'Dtq Parish', 'dtq-parish', 18.05, -77.5);
  with v as (insert into geo.boundary_versions (pcode, version, geom, source) values ('JM00', 1, st_multi(st_makeenvelope(-70, 10, -69.9, 10.1, 4326)), 'test') returning id) update geo.boundaries set current_version_id = (select id from v) where pcode = 'JM00';
  perform set_config('partners.place_write', 'on', true);
  insert into places.place (id, place_type, name, lat, lng, status, origin_app) values ('dt-shop', 'taxi_stand', 'Dtq Shop', 18.05, -77.5, 'verified', 'plug_partners');
  perform set_config('partners.place_write', '', true);
  perform geo.refill_place_pcodes(null, st_multi(st_makeenvelope(-77.51, 18.04, -77.49, 18.06, 4326)), 'JM00', st_multi(st_makeenvelope(-77.51, 18.04, -77.49, 18.06, 4326)));
  perform pg_temp.is((select pcode || ' ' || parish from places.place where id = 'dt-shop'), 'JM00 Dtq Parish', 'the shop is in its new area');
  perform pg_temp.refused($q$update places.place set name = 'Mine now' where id = 'dt-shop'$q$, 'PT409', 'Dominion edits a Partners shop');
end $$;
rollback;

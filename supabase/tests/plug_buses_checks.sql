-- JUTC's buses, step 1: loading and checking stops (docs/plans/jutc-buses.md §10).
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
-- Makes its own company, towns, borders, stops and people. Everything is rolled back.
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.refused(p_sql text, p_code text, p_label text) returns void language plpgsql as $$
begin begin execute p_sql; exception when others then if sqlstate <> p_code then raise exception '%: % %', p_label, sqlstate, sqlerrm; end if; return; end; raise exception '%: was allowed', p_label; end $$;

-- 1. Only the server can look or change anything.
do $$
declare r record; t text; who text;
begin
  foreach who in array array['anon', 'authenticated'] loop
    for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'places' and p.proname like 'bus\_%' or n.nspname = 'private' and p.proname = 'bus_origin' or n.nspname = 'geo' and p.proname = 'town_at' loop
      if has_function_privilege(who, r.oid, 'execute') then raise exception '% can run %', who, r.proname; end if;
    end loop;
    foreach t in array array['places.bus_source', 'places.bus_route', 'places.bus_stop', 'places.bus_route_stop', 'places.bus_fare'] loop
      if has_table_privilege(who, t, 'select, insert, update, delete') then raise exception '% is open to %', t, who; end if;
    end loop;
  end loop;
  perform pg_temp.is((select count(*)::int from pg_tables where schemaname = 'places' and tablename like 'bus\_%' and not rowsecurity), 0, 'every table is locked');
end $$;
select pg_temp.is(private.bus_origin(), 'https://jutc.gov.jm', 'only their own site');

-- A made-up company and three made-up towns with borders, out at sea so nothing real is close.
insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug, center_lat, center_lng) values ('JM980001', 1, null, 'Buq Parish', 'buq-p', null, null), ('JM980002', 1, null, 'Buq Other', 'buq-o', null, null), ('JM98000101', 2, 'JM980001', 'Buq mid', 'buq-m', null, null),
  ('JM9800010101', 3, 'JM98000101', 'Buq Alpha', 'buq-a', 17.65, -76.15), ('JM9800010102', 3, 'JM98000101', 'Buq Beta', 'buq-b', 17.65, -76.25), ('JM9800010103', 3, 'JM98000101', 'Buq Nomiddle', 'buq-c', null, null);
insert into geo.boundary_versions (id, pcode, version, geom, source) select ('00000000-0000-4000-9000-0000000000b' || n)::uuid, p, 1, public.st_multi(public.st_makeenvelope(w, 17.61, e, 17.69, 4326)), 'test' from (values (1, 'JM9800010101', -76.20, -76.11), (2, 'JM9800010102', -76.29, -76.20), (3, 'JM9800010103', -76.35, -76.29), (4, 'JM980001', -76.35, -76.11)) v (n, p, w, e);
update geo.boundaries b set current_version_id = v.id from geo.boundary_versions v where v.pcode = b.pcode and b.pcode like 'JM98%';
insert into auth.users (id, email) values ('00000000-0000-4000-9000-0000000000e1', 'buq1@local.test');
insert into places.bus_source (id, country, name, currency, path, first_stop) values ('buq', 'JM', 'Buq Co', 'JMD', '/x', 'sq');

select pg_temp.is(geo.town_at(17.65, -76.15), 'JM9800010101', 'the town whose border it is in');
select pg_temp.is(geo.town_at(17.65, -76.32), null::text, 'a town with no middle can''t be used');

create function pg_temp.stop(k text, n text, a text, la double precision, ln double precision) returns jsonb language sql as $$ select jsonb_build_object('key', k, 'name', n, 'area', a, 'lat', la, 'lng', ln) $$;
create function pg_temp.bus(num text, stops text[], cash numeric, card numeric, kind text default 'city', c1 numeric default null) returns jsonb language sql as $$ select jsonb_build_object('number', num, 'name', num || ' name', 'kind', kind, 'stops', to_jsonb(stops), 'fares', jsonb_build_object('cash', cash, 'card', card, 'c1', c1, 'c2', null)) $$;
create function pg_temp.look(k text) returns text language sql as $$ select coalesce(array_to_string(doubt, ','), 'null') || case when checked then ' checked' else '' end from places.bus_look('buq') where key = k $$;
create function pg_temp.of(k text) returns places.bus_stop language sql as $$ select * from places.bus_stop where source = 'buq' and key = k $$;
create temp table page as select jsonb_build_object('stops', jsonb_build_array(
    pg_temp.stop('sq', 'Buq Alpha Square', 'Buq Parish', 17.65, -76.25),   -- named after Alpha, sitting in Beta
    pg_temp.stop('a', 'Buq One', 'Buq Parish', 17.66, -76.150), pg_temp.stop('b', 'Buq Two', 'Buq Parish', 17.66, -76.155), pg_temp.stop('c', 'Buq Three', 'Buq Parish', 17.66, -76.160), pg_temp.stop('far', 'Buq Away', 'Buq Parish', 17.66, -76.23),
    pg_temp.stop('t1', 'Buq Twin', 'Buq Parish', 17.63, -76.150), pg_temp.stop('t2', 'Buq Twin Gate', 'Buq Parish', 17.63, -76.1502),
    pg_temp.stop('none', 'Buq None', null, null, null), pg_temp.stop('sea', 'Buq Sea', 'Buq Parish', 17.66, -76.32), pg_temp.stop('par', 'Buq Wrongparish', 'Buq Other', 17.67, -76.15), pg_temp.stop('out', 'Buq Out', 'Buq Parish', 25, -80)),
  'routes', jsonb_build_array(pg_temp.bus('1', array['sq', 'a', 'b', 't1'], 100, 50, 'city', 20), pg_temp.bus('2x', array['a', 'c', 'none', 'a'], 100, 50), pg_temp.bus('3', array['far', 't2', 'sea', 'par', 'out'], null, null, 'country'))) as j;

-- 2. Reading, then loading. Twice adds nothing, and nothing is public (test 1, 16).
create function pg_temp.take(p jsonb) returns jsonb language plpgsql as $$
declare s jsonb; j jsonb;
begin
  update places.bus_source set seen_at = null where id = 'buq';
  s := places.bus_start('buq', true); perform pg_temp.is(s ->> 'step', 'read', 'first it reads');
  perform places.bus_read('buq', (s ->> 'claim')::uuid, p, 'm', jsonb_array_length(p -> 'routes'), 2, null); perform places.bus_end('buq', (s ->> 'claim')::uuid, null);
  s := places.bus_start('buq', false); perform pg_temp.is(s ->> 'step', 'load', 'then it loads');
  j := places.bus_load('buq', (s ->> 'claim')::uuid); perform places.bus_end('buq', (s ->> 'claim')::uuid, null);
  s := places.bus_start('buq', false); perform pg_temp.is(s ->> 'step', 'none', 'then there is nothing'); perform places.bus_end('buq', (s ->> 'claim')::uuid, null);
  return j;
end $$;
select pg_temp.is((pg_temp.take(j) ->> 'new')::int, 3, 'three buses') from page;
create temp table was as select (select jsonb_agg(to_jsonb(r) - 'seen_at' order by id) from places.bus_route r where source = 'buq') as w_r, (select jsonb_agg(to_jsonb(s) order by id) from places.bus_stop s where source = 'buq') as w_s, (select jsonb_agg(to_jsonb(f) order by id) from places.bus_fare f) as w_f;
select pg_temp.is((pg_temp.take(j) ->> 'new')::int, 0, 'nothing new the second time') from page;
select pg_temp.is((select jsonb_agg(to_jsonb(r) - 'seen_at' order by id) from places.bus_route r where source = 'buq'), w_r, 'the same buses'), pg_temp.is((select jsonb_agg(to_jsonb(s) order by id) from places.bus_stop s where source = 'buq'), w_s, 'the same stops'), pg_temp.is((select jsonb_agg(to_jsonb(f) order by id) from places.bus_fare f), w_f, 'the same fares') from was;
select pg_temp.is((select count(*)::int from places.place where name like 'Buq%'), 0, 'loading puts nothing on the map');
select pg_temp.is((select array_agg(number order by number) from places.bus_route where source = 'buq' and loop), array['2x'], 'the bus that ends where it starts is a loop');
select pg_temp.is((select string_agg(f.kind || amount::int, ',' order by f.kind) from places.bus_fare f join places.bus_route r on r.id = f.route_id where r.source = 'buq' and r.number = '1'), 'c120,card50,cash100', 'its fares');

-- 3. One check at a time; one cut off is done again (test 16).
do $$
declare s jsonb;
begin
  update places.bus_source set seen_at = null where id = 'buq';
  s := places.bus_start('buq', true); perform pg_temp.refused('select places.bus_start(''buq'', true)', 'PT409', 'two at once');
  update places.bus_source set claim_until = now() - interval '1 second' where id = 'buq';
  perform pg_temp.refused(format('select places.bus_read(''buq'', %L, ''{}'', ''x'', 1, 1, null)', s ->> 'claim'), 'PT409', 'a step that ran out can''t save');
  s := places.bus_start('buq', true); perform places.bus_end('buq', (s ->> 'claim')::uuid, 'The website said 503');
  perform pg_temp.is(places.bus_home('buq') ->> 'error', 'The website said 503', 'why it couldn''t'); perform pg_temp.is((places.bus_home('buq') ->> 'buses')::int, 3, 'and nothing changed');
  update places.bus_source set seen_at = now() where id = 'buq'; perform pg_temp.refused('select places.bus_start(''buq'', true)', 'PT409', 'a moment ago');
end $$;
-- One that looked wrong is kept aside until the owner says.
do $$
declare s jsonb; v jsonb := (select j from page);
begin
  update places.bus_source set seen_at = null where id = 'buq'; s := places.bus_start('buq', true);
  perform places.bus_read('buq', (s ->> 'claim')::uuid, jsonb_set(v, '{routes}', '[]'), 'odd', 0, 0, 'It has 0 buses'); perform places.bus_end('buq', (s ->> 'claim')::uuid, null);
  perform pg_temp.is(places.bus_home('buq') ->> 'held', 'It has 0 buses', 'held'); perform pg_temp.is((places.bus_home('buq') ->> 'more')::boolean, false, 'and not loaded');
  perform places.bus_held('buq', false); perform pg_temp.is(places.bus_home('buq') ->> 'held', null, 'thrown away'); perform pg_temp.is((places.bus_home('buq') ->> 'more')::boolean, false, 'still not loaded');
  perform pg_temp.refused('select places.bus_held(''buq'', true)', 'PT409', 'only once');
  update places.bus_source set held = v, held_mark = 'ok', held_why = 'x' where id = 'buq'; perform places.bus_held('buq', true);
  perform pg_temp.is((places.bus_home('buq') ->> 'more')::boolean, true, 'used: now it loads'); perform pg_temp.is((select allowed || routes || fares from places.bus_source where id = 'buq'), 'ok32', 'and remembered'); perform pg_temp.take(v);
end $$;

-- 4. Which pins we doubt, and why (test 4).
select pg_temp.is(pg_temp.look(k), d, 'doubts of ' || k) from (values ('sq', 'named'), ('a', ''), ('b', ''), ('c', ''), ('far', ''), ('t1', 'shared'), ('t2', 'shared'), ('none', 'no_pin'), ('out', 'no_pin'), ('sea', 'no_town'), ('par', 'area')) v (k, d);
do $$
declare j jsonb; v uuid; v_a text; v_b text;
begin
  -- The first stop's own buses come first. The square is doubted, so it is by itself, with the town it is named after to jump to.
  j := places.bus_next('buq', null); perform pg_temp.is((j ->> 'left')::int, 11, 'eleven left'); perform pg_temp.is(j -> 'stop' ->> 'name', 'Buq Alpha Square', 'the first stop first');
  perform pg_temp.is(j -> 'stop' -> 'towns' -> 0 ->> 'id', 'JM9800010101', 'the town in its name'); perform pg_temp.is(j -> 'stop' -> 'buses' -> 0 ->> 'number', '1', 'its bus'); perform pg_temp.is(j -> 'stop' -> 'town' ->> 'id', 'JM9800010102', 'where the pin is now');
  -- Skipped: at the end. Then the good ones near each other together, only from the first stop's buses.
  perform places.bus_skip('buq', array[(j -> 'stop' ->> 'id')::uuid]);
  j := places.bus_next('buq', null); perform pg_temp.is((select string_agg(x ->> 'name', ',' order by n) from jsonb_array_elements(j -> 'group') with ordinality t (x, n)), 'Buq One,Buq Two', 'a group');
  -- Changed underneath, a doubted one slipped in, or already checked: none of them is saved.
  perform pg_temp.refused(format('select places.bus_right(''buq'', %L, ''{}'', null)', jsonb_build_array(jsonb_build_object('id', (pg_temp.of('a')).id, 'seen', (pg_temp.of('a')).updated_at), jsonb_build_object('id', (pg_temp.of('b')).id, 'seen', '2020-01-01T00:00:00Z'))), 'PT409', 'one changed');
  perform pg_temp.refused(format('select places.bus_right(''buq'', %L, ''{}'', null)', jsonb_build_array(jsonb_build_object('id', (pg_temp.of('a')).id, 'seen', (pg_temp.of('a')).updated_at), jsonb_build_object('id', (pg_temp.of('par')).id, 'seen', (pg_temp.of('par')).updated_at))), 'PT409', 'one is doubted');
  perform pg_temp.is((select count(*)::int from places.place where name like 'Buq%'), 0, 'all or nothing');
  -- One tapped, one right.
  j := places.bus_right('buq', jsonb_build_array(jsonb_build_object('id', (pg_temp.of('a')).id, 'seen', (pg_temp.of('a')).updated_at)), array[(pg_temp.of('b')).id], '00000000-0000-4000-9000-0000000000e1');
  perform pg_temp.is((j ->> 'saved')::int, 1, 'one saved'); perform pg_temp.is(pg_temp.look('a'), ' checked', 'checked'); perform pg_temp.is(pg_temp.look('b'), '', 'the tapped one is not'); perform pg_temp.is((pg_temp.of('b')).alone, true, 'and is looked at by itself');
  perform pg_temp.is((select p.place_type || p.pcode || p.parish || p.status || p.operator || p.verified_by::text from places.place p join places.public_place v on v.id = p.id where p.id = (pg_temp.of('a')).place_id), 'bus_stopJM9800010101Buq ParishverifiedBuq Co00000000-0000-4000-9000-0000000000e1', 'a normal place, in its town, checked by them');
  perform pg_temp.is((pg_temp.of('a')).said_by, '00000000-0000-4000-9000-0000000000e1'::uuid, 'who said so');
  perform pg_temp.is(places.bus_next('buq', null) -> 'stop' ->> 'name', 'Buq Twin', 'the most used of the ones left on the first buses, by name');

  -- 5. One at a time. The pin and town are the person's (test 2, 3).
  perform pg_temp.refused(format('select places.bus_save(''buq'', %L, %L, ''{"lat": 17.65, "lng": -76.15, "town": "JM98000101"}'', null, true)', (pg_temp.of('sq')).id, (pg_temp.of('sq')).updated_at), 'PT400', 'not a town');
  perform pg_temp.refused(format('select places.bus_save(''buq'', %L, %L, ''{"lat": 25, "lng": -80, "town": "JM9800010101"}'', null, true)', (pg_temp.of('sq')).id, (pg_temp.of('sq')).updated_at), 'PT400', 'outside the country');
  perform pg_temp.refused(format('select places.bus_save(''buq'', %L, ''2020-01-01T00:00:00Z'', ''{"lat": 17.65, "lng": -76.15, "town": "JM9800010101"}'', null, true)', (pg_temp.of('sq')).id), 'PT409', 'it changed');
  perform places.bus_save('buq', (pg_temp.of('sq')).id, (pg_temp.of('sq')).updated_at, '{"lat": 17.65, "lng": -76.15, "town": "JM9800010101"}', null, false);
  v_a := (pg_temp.of('sq')).place_id; perform pg_temp.is((select pcode || lat || lng from places.place where id = v_a), 'JM980001010117.65-76.15', 'moved to Alpha');
  -- Again, now that it is checked: the same place moves, and the town can be another than the pin's.
  perform places.bus_save('buq', (pg_temp.of('sq')).id, (pg_temp.of('sq')).updated_at, '{"lat": 17.651, "lng": -76.151, "town": "JM9800010102"}', null, false);
  perform pg_temp.is((pg_temp.of('sq')).place_id, v_a, 'still one place'); perform pg_temp.is((select pcode || lat from places.place where id = v_a), 'JM980001010217.651', 'moved again, in the town they said');
  -- Their page moves the stop: ours stays (test 13's half).
  perform pg_temp.take(jsonb_set((select j2.j from page j2), '{stops,0,lat}', '17.68'));
  perform pg_temp.is((select lat from places.place where id = v_a), 17.651::double precision, 'a person''s pin wins'); perform pg_temp.is((pg_temp.of('sq')).lat, 17.68::double precision, 'theirs is kept beside it'); perform pg_temp.is(pg_temp.look('sq'), ' checked', 'still checked');

  -- 6. The same place as another stop, or one we have: one place on the map, and every bus in order (test 12).
  perform pg_temp.refused(format('select places.bus_save(''buq'', %L, %L, %L, null, true)', (pg_temp.of('t2')).id, (pg_temp.of('t2')).updated_at, jsonb_build_object('same', (pg_temp.of('t1')).id)), 'PT409', 'the other one isn''t checked yet');
  perform places.bus_save('buq', (pg_temp.of('t1')).id, (pg_temp.of('t1')).updated_at, '{"lat": 17.63, "lng": -76.15, "town": "JM9800010101"}', null, false);
  perform pg_temp.is(pg_temp.look('t2'), 'ours', 'we have a stop there now');
  perform pg_temp.is(places.bus_next('buq', (pg_temp.of('t2')).id) -> 'stop' -> 'ours' -> 0 ->> 'id', (pg_temp.of('t1')).place_id, 'and it is offered');
  perform places.bus_save('buq', (pg_temp.of('t2')).id, (pg_temp.of('t2')).updated_at, jsonb_build_object('same', (pg_temp.of('t1')).id), null, false);
  perform pg_temp.is((pg_temp.of('t2')).place_id, (pg_temp.of('t1')).place_id, 'joined'); perform pg_temp.is((pg_temp.of('t2')).own, false, 'not its own');
  perform pg_temp.is(places.bus_next('buq', (pg_temp.of('t1')).id) -> 'stop' -> 'place' -> 'with' ->> 0, 'Buq Twin Gate', 'it says who shares it');
  -- Moved: both go. Given its own pin: a new place, and the other stays.
  perform places.bus_save('buq', (pg_temp.of('t1')).id, (pg_temp.of('t1')).updated_at, '{"lat": 17.632, "lng": -76.15, "town": "JM9800010101"}', null, false); perform pg_temp.is((select lat from places.place where id = (pg_temp.of('t2')).place_id), 17.632::double precision, 'both moved');
  v_b := (pg_temp.of('t1')).place_id; perform places.bus_save('buq', (pg_temp.of('t2')).id, (pg_temp.of('t2')).updated_at, '{"lat": 17.64, "lng": -76.15, "town": "JM9800010101"}', null, false);
  perform pg_temp.is((pg_temp.of('t1')).place_id, v_b, 'the first stays'); perform pg_temp.is((pg_temp.of('t2')).place_id <> v_b, true, 'the second has its own');
  -- A place we already have. Its own place is joined to it, and is off the map.
  insert into places.place (id, place_type, name, lat, lng, country, status, pin_state, verified_at) values ('buq-term', 'bus_terminal', 'Buq Terminal', 17.6405, -76.15, 'JM', 'verified', 'confirmed', now()), ('buq-gas', 'gas_station', 'Buq Gas', 17.6405, -76.15, 'JM', 'verified', 'confirmed', now());
  perform pg_temp.refused(format('select places.bus_save(''buq'', %L, %L, ''{"place": "buq-gas"}'', null, true)', (pg_temp.of('t2')).id, (pg_temp.of('t2')).updated_at), 'PT409', 'a gas station is not a stop');
  v_a := (pg_temp.of('t2')).place_id; perform places.bus_save('buq', (pg_temp.of('t2')).id, (pg_temp.of('t2')).updated_at, '{"place": "buq-term"}', null, false);
  perform pg_temp.is((pg_temp.of('t2')).place_id, 'buq-term', 'uses ours'); perform pg_temp.is(exists (select 1 from places.public_place where id = v_a), false, 'its old one is off the map'); perform pg_temp.is(pg_temp.look('t2'), ' checked', 'and it is checked');
  -- The two joined by someone in another Dominion page.
  update places.place set status = 'duplicate', duplicate_of = 'buq-term' where id = v_b; perform pg_temp.is((pg_temp.of('t1')).place_id, 'buq-term', 'the stop follows'); perform pg_temp.is(pg_temp.look('t1'), ' checked', 'still checked');
  perform pg_temp.is((select string_agg(s.key, ',' order by x.n) from places.bus_route_stop x join places.bus_stop s on s.id = x.stop_id join places.bus_route r on r.id = x.route_id where r.source = 'buq' and r.number = '1'), 'sq,a,b,t1', 'the bus''s stops in order');
  -- Taken off the map, or deleted: to check again, and saving it makes a new one (test 11's half).
  update places.place set status = 'closed' where id = 'buq-term'; perform pg_temp.is(pg_temp.look('t1') like '%checked%', false, 'not checked any more');
  v_a := (pg_temp.of('a')).place_id; delete from places.place where id = v_a; perform pg_temp.is(pg_temp.look('a'), '', 'to check again');
  perform places.bus_save('buq', (pg_temp.of('a')).id, (pg_temp.of('a')).updated_at, '{"lat": 17.66, "lng": -76.15, "town": "JM9800010101"}', null, false); perform pg_temp.is(pg_temp.look('a'), ' checked', 'a new one');

  -- 7. A stop of a bus that is out: staff can only ask (test 14). And the page never changes that bus.
  update places.bus_route set state = 'published' where source = 'buq' and number = '1'; v := (pg_temp.of('a')).id;
  perform pg_temp.is(places.bus_save('buq', v, (pg_temp.of('a')).updated_at, '{"lat": 17.665, "lng": -76.15, "town": "JM9800010101"}', null, false), '{"asked": true}'::jsonb, 'staff'); perform pg_temp.is((select lat from places.place where id = (pg_temp.of('a')).place_id), 17.66::double precision, 'nothing moved');
  perform places.bus_save('buq', v, (pg_temp.of('a')).updated_at, '{"lat": 17.661, "lng": -76.15, "town": "JM9800010101"}', null, true);
  perform pg_temp.take(jsonb_build_object('stops', (select j2.j -> 'stops' from page j2), 'routes', jsonb_build_array(pg_temp.bus('1', array['a', 'b'], 120, 60), pg_temp.bus('2X', array['a', 'c'], 110, null))));
  perform pg_temp.is((select string_agg(f.kind || amount::int, ',' order by f.kind) from places.bus_fare f join places.bus_route r on r.id = f.route_id where r.source = 'buq' and r.number = '1' and ended_at is null), 'c120,card50,cash100', 'the live bus keeps its fares');
  perform pg_temp.is((select count(*)::int from places.bus_route_stop x join places.bus_route r on r.id = x.route_id where r.source = 'buq' and r.number = '1'), 4, 'and its stops');
  -- The one nobody sees yet is simply brought up to date, old fares kept as history. The missing one is counted (test 17's half).
  perform pg_temp.is((select number || loop || (select string_agg(f.kind || amount::int, ',') from places.bus_fare f where f.route_id = r.id and ended_at is null) || (select count(*) from places.bus_fare f where f.route_id = r.id) from places.bus_route r where source = 'buq' and lower(number) = '2x'), '2Xfalsecash1103', 'the other is new');
  perform pg_temp.is((select missed::int from places.bus_route where source = 'buq' and number = '3'), 1, 'missing once');
  -- Taken down: it doesn't come back by itself.
  update places.bus_route set state = 'taken_down' where source = 'buq' and number = '1'; perform pg_temp.take((select j2.j from page j2)); perform pg_temp.is((select string_agg(state, ',') from places.bus_route where source = 'buq' and number = '1'), 'taken_down', 'stays down');
  perform pg_temp.is((select missed::int from places.bus_route where source = 'buq' and number = '3'), 0, 'back again');
  -- A typed fare for a blank one stays while theirs is blank, and gives way to theirs.
  insert into places.bus_fare (route_id, kind, amount, currency, came_from) select id, 'cash', 700, 'JMD', 'typed' from places.bus_route where source = 'buq' and number = '3'; perform pg_temp.take((select j2.j from page j2));
  perform pg_temp.is((select amount::int from places.bus_fare f join places.bus_route r on r.id = f.route_id where r.source = 'buq' and r.number = '3' and ended_at is null), 700, 'typed stays');
end $$;

-- 8. The lists.
select pg_temp.is((places.bus_stops('buq', false, '', 0) ->> 'total')::int + (places.bus_stops('buq', true, '', 0) ->> 'total')::int, (select count(*)::int from places.bus_look('buq')), 'every stop is in one list or the other');
select pg_temp.is(places.bus_stops('buq', false, 'wrongPAR', 0) -> 'rows' -> 0 ->> 'name', 'Buq Wrongparish', 'found by name');
select pg_temp.refused($q$select places.bus_next('buq', '00000000-0000-4000-9000-0000000000ff')$q$, 'PT404', 'a stop that is gone');
rollback;
\echo 'plug_buses_checks: ok'

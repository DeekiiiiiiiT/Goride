-- JUTC's buses, step 3: the daily check, and what waits for the owner (docs/plans/jutc-buses.md §8, done tests 13, 14, 16, 17, 18).
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
-- Makes its own company, towns and stops. Everything is rolled back.
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.refused(p_sql text, p_code text, p_label text) returns void language plpgsql as $$
begin begin execute p_sql; exception when others then if sqlstate <> p_code then raise exception '%: % %', p_label, sqlstate, sqlerrm; end if; return; end; raise exception '%: was allowed', p_label; end $$;

-- 1. Only the server can look or change anything, and the timer is on.
do $$
declare r record; who text;
begin
  foreach who in array array['anon', 'authenticated'] loop
    for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'places' and p.proname like 'bus\_%' or n.nspname = 'private' and p.proname = 'invoke_plug_bus_check' loop
      if has_function_privilege(who, r.oid, 'execute') then raise exception '% can run %', who, r.proname; end if;
    end loop;
    if has_table_privilege(who, 'places.bus_item', 'select, insert, update, delete') then raise exception 'bus_item is open to %', who; end if;
  end loop;
  perform pg_temp.is((select relrowsecurity from pg_class where oid = 'places.bus_item'::regclass), true, 'locked');
  perform pg_temp.is((select count(*)::int from cron.job where jobname = 'plug-bus-check'), 1, 'the timer'); perform pg_temp.is((select count(*)::int from explorer.plug_jobs() where job = 'plug-bus-check'), 1, 'health knows it');
end $$;

-- A made-up company, two towns with borders out at sea, and seven stops.
insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug, center_lat, center_lng) values ('JM960001', 1, null, 'Buk Parish', 'buk-p', null, null), ('JM96000101', 2, 'JM960001', 'Buk mid', 'buk-m', null, null),
  ('JM9600010101', 3, 'JM96000101', 'Buk A', 'buk-a', 17.65, -76.15), ('JM9600010102', 3, 'JM96000101', 'Buk B', 'buk-b', 17.65, -76.25);
insert into geo.boundary_versions (id, pcode, version, geom, source) select ('00000000-0000-4000-9000-0000000000a' || n)::uuid, p, 1, public.st_multi(public.st_makeenvelope(w, 17.61, e, 17.69, 4326)), 'test' from (values (1, 'JM9600010101', -76.20, -76.11), (2, 'JM9600010102', -76.29, -76.20)) v (n, p, w, e);
update geo.boundaries b set current_version_id = v.id from geo.boundary_versions v where v.pcode = b.pcode and b.pcode like 'JM96%';
insert into auth.users (id, email) values ('00000000-0000-4000-9000-0000000000c1', 'buk1@local.test');
insert into places.bus_source (id, country, name, currency, path) values ('buk', 'JM', 'Buk Co', 'JMD', '/x');
create function pg_temp.who() returns uuid language sql as $$ select '00000000-0000-4000-9000-0000000000c1'::uuid $$;
create function pg_temp.bus(num text, stops text[], cash numeric, card numeric, c1 numeric default null, kind text default 'city') returns jsonb language sql as $$ select jsonb_build_object('number', num, 'name', num || ' name', 'kind', kind, 'stops', to_jsonb(stops), 'fares', jsonb_build_object('cash', cash, 'card', card, 'c1', c1, 'c2', null)) $$;
create temp table page (j jsonb); insert into page select jsonb_build_object('stops', (select jsonb_agg(jsonb_build_object('key', k, 'name', 'Buk ' || upper(k), 'area', 'Buk Parish', 'lat', 17.65, 'lng', ln)) from (values ('a', -76.12), ('b', -76.14), ('c', -76.16), ('d', -76.18), ('e', -76.21), ('f', -76.23), ('g', -76.25)) v (k, ln)),
  'routes', jsonb_build_array(pg_temp.bus('1', array['a', 'b', 'c'], 100, 80, 20), pg_temp.bus('2', array['b', 'd'], 100, 80), pg_temp.bus('3', array['c', 'e', 'a'], 100, null), pg_temp.bus('4', array['d', 'e'], 100, 80), pg_temp.bus('5', array['a', 'f'], 100, 80)));
create function pg_temp.page() returns jsonb language sql as $$ select j from page $$;
create function pg_temp.with(variadic p jsonb[]) returns jsonb language sql as $$ select jsonb_set(pg_temp.page(), '{routes}', (select jsonb_agg(x) from (select x from jsonb_array_elements(pg_temp.page() -> 'routes') x where not exists (select 1 from unnest(p) y where y ->> 'number' = x ->> 'number') union all select y from unnest(p) y where y ? 'stops') z)) $$;
create function pg_temp.pin(j jsonb, k text, la double precision, ln double precision) returns jsonb language sql as $$ select jsonb_set(j, '{stops}', (select jsonb_agg(case when s ->> 'key' = k then s || jsonb_build_object('lat', la, 'lng', ln) else s end) from jsonb_array_elements(j -> 'stops') s)) $$;
create function pg_temp.load() returns void language plpgsql as $$
declare s jsonb := places.bus_start('buk', false);
begin
  perform pg_temp.is(s ->> 'step', 'load', 'it loads'); perform places.bus_load('buk', (s ->> 'claim')::uuid); perform places.bus_end('buk', (s ->> 'claim')::uuid, null);
end $$;
create function pg_temp.take(p jsonb) returns void language plpgsql as $$
declare s jsonb;
begin
  update places.bus_source set seen_at = null where id = 'buk'; s := places.bus_start('buk', true);
  perform places.bus_read('buk', (s ->> 'claim')::uuid, p, 'm', jsonb_array_length(p -> 'routes'), 5, null); perform places.bus_end('buk', (s ->> 'claim')::uuid, null); perform pg_temp.load();
end $$;
create function pg_temp.b(num text) returns places.bus_route language sql as $$ select * from places.bus_route where source = 'buk' and number = num order by state <> 'taken_down' desc limit 1 $$;
create function pg_temp.s(k text) returns places.bus_stop language sql as $$ select * from places.bus_stop where source = 'buk' and key = k $$;
create function pg_temp.items() returns text language sql as $$ select coalesce(string_agg(i.what || ' ' || coalesce(r.number, s.key, i.new ->> 'number') || case i.state when 'not_now' then ' away' else '' end, ', ' order by i.what, coalesce(r.number, s.key, i.new ->> 'number')), '') from places.bus_item i left join places.bus_route r on r.id = i.route_id left join places.bus_stop s on s.id = i.stop_id where i.source = 'buk' $$;
create function pg_temp.i(p_what text) returns places.bus_item language sql as $$ select * from places.bus_item where source = 'buk' and what = p_what $$;
create function pg_temp.use(p_what text) returns void language sql as $$ select places.bus_use('buk', (pg_temp.i(p_what)).key, (pg_temp.i(p_what)).rev, pg_temp.who()) $$;
create function pg_temp.away(p_what text) returns void language sql as $$ select places.bus_later('buk', (pg_temp.i(p_what)).key, (pg_temp.i(p_what)).rev, true) $$;
create function pg_temp.fares(num text) returns text language sql as $$ select string_agg(f.kind || f.amount::int, ',' order by f.kind) from places.bus_fare f where f.route_id = (pg_temp.b(num)).id and f.ended_at is null $$;
create function pg_temp.line(num text) returns text language sql as $$ select string_agg(s.key, '' order by x.n) from places.bus_route_stop x join places.bus_stop s on s.id = x.stop_id where x.route_id = (pg_temp.b(num)).id $$;

select pg_temp.take(pg_temp.page());
select pg_temp.is(pg_temp.items(), '', 'the first load asks nothing');
-- Every stop but G is checked, and 1, 2, 3 and 4 are out. 5 is not.
do $$ declare s places.bus_stop; begin for s in select * from places.bus_stop where source = 'buk' and key <> 'g' loop perform places.bus_save('buk', s.id, s.updated_at, jsonb_build_object('lat', s.lat, 'lng', s.lng, 'town', geo.town_at(s.lat, s.lng)), null, true); end loop; end $$;
select places.bus_put_out('buk', array(select id from places.bus_route where source = 'buk' and number <> '5'), pg_temp.who());
update places.bus_fare set checked_on = '2026-01-01' where route_id in (select id from places.bus_route where source = 'buk');

-- 2. The same page again: nothing waits, and the fares were checked again today.
select pg_temp.take(pg_temp.page());
select pg_temp.is(pg_temp.items(), '', 'nothing changed'), pg_temp.is((select count(*)::int from places.bus_fare f join places.bus_route r on r.id = f.route_id where r.source = 'buk' and f.checked_on = places.bus_today('buk')), 7, 'the ones people see');

-- 3. A fare: people see the old one until the owner's yes, and only to what the owner saw (tests 13, 17).
do $$
declare v_rev text; v_key text; v_at timestamptz; p jsonb := pg_temp.with(pg_temp.bus('1', array['a', 'b', 'c'], 120, 80, 25), pg_temp.bus('5', array['a', 'f'], 130, 80));
begin
  perform pg_temp.take(p);
  perform pg_temp.is(pg_temp.items(), 'fare 1', 'one waits: the bus nobody sees just follows'); perform pg_temp.is(pg_temp.fares('1'), 'c125,card80,cash100', 'people still see 100'); perform pg_temp.is(pg_temp.fares('5'), 'card80,cash130', '5 follows');
  select key, rev, at into v_key, v_rev, v_at from pg_temp.i('fare');
  update places.bus_item set at = '2026-01-01' where source = 'buk'; perform pg_temp.take(p); perform pg_temp.is((pg_temp.i('fare')).at, '2026-01-01'::timestamptz, 'the same page twice adds nothing');
  perform pg_temp.is(places.bus_changes('buk', 'fares', 0) -> 'rows' -> 0 -> 'old' ->> 'cash', '100.00', 'old'); perform pg_temp.is(places.bus_changes('buk', 'fares', 0) -> 'rows' -> 0 -> 'new' ->> 'cash', '120.00', 'and new');
  perform pg_temp.take(pg_temp.with(pg_temp.bus('1', array['a', 'b', 'c'], 150, 80)));
  perform pg_temp.refused(format('select places.bus_use(''buk'', %L, %L, null)', v_key, v_rev), 'PT409', 'it is 150 now'); perform pg_temp.refused(format('select places.bus_later(''buk'', %L, %L, true)', v_key, v_rev), 'PT409', 'nor put away');
  perform pg_temp.use('fare'); perform pg_temp.is(pg_temp.fares('1'), 'card80,cash150', 'used'); perform pg_temp.is(pg_temp.items(), '', 'and gone from the list'); perform pg_temp.refused(format('select places.bus_use(''buk'', %L, %L, null)', v_key, v_rev), 'PT409', 'only once');
  perform pg_temp.is((select count(*)::int from places.bus_fare where route_id = (pg_temp.b('1')).id and kind = 'cash'), 2, 'the old one is kept'); perform pg_temp.is((select checked_by from places.bus_fare where route_id = (pg_temp.b('1')).id and kind = 'cash' and ended_at is null), pg_temp.who(), 'who said yes');
  -- Put away: stays away on the same page, comes back when the page says something else, and goes when the page agrees with us.
  perform pg_temp.take(pg_temp.page()); perform pg_temp.away('fare'); perform pg_temp.take(pg_temp.page()); perform pg_temp.is(pg_temp.items(), 'fare 1 away', 'put away'); perform pg_temp.is((places.bus_changes('buk', 'away', 0) ->> 'total')::int, 1, 'and can be found'); perform places.bus_later('buk', (pg_temp.i('fare')).key, (pg_temp.i('fare')).rev, false); perform pg_temp.is(pg_temp.items(), 'fare 1', 'and brought back'); perform pg_temp.away('fare');
  perform pg_temp.take(pg_temp.with(pg_temp.bus('1', array['a', 'b', 'c'], 160, 80))); perform pg_temp.is(pg_temp.items(), 'fare 1', 'back: it changed again');
  perform pg_temp.take(pg_temp.with(pg_temp.bus('1', array['a', 'b', 'c'], 150, 80))); perform pg_temp.is(pg_temp.items(), '', 'the page agrees with us');
end $$;
-- Several together, only if they are the ones that were shown. A blank one is never among them: it would hide the bus.
do $$
declare v_mark text; p jsonb := pg_temp.with(pg_temp.bus('1', array['a', 'b', 'c'], 110, 90), pg_temp.bus('2', array['b', 'd'], 110, 90), pg_temp.bus('3', array['c', 'e', 'a'], null, null));
begin
  perform pg_temp.take(p); v_mark := places.bus_changes('buk', 'fares', 0) ->> 'mark'; perform pg_temp.is((places.bus_changes('buk', 'fares', 0) ->> 'all')::int, 2, 'two of the three');
  perform pg_temp.take(jsonb_set(p, '{routes,0,fares,cash}', '115')); perform pg_temp.refused(format('select places.bus_use_fares(''buk'', %L, null)', v_mark), 'PT409', 'the list changed'); perform pg_temp.refused('select places.bus_use_fares(''buk'', null, null)', 'PT409', 'no list');
  perform pg_temp.take(p); perform pg_temp.is((places.bus_use_fares('buk', places.bus_changes('buk', 'fares', 0) ->> 'mark', pg_temp.who()) ->> 'used')::int, 2, 'both'); perform pg_temp.is(pg_temp.fares('2') || pg_temp.fares('3'), 'card90,cash110cash100', 'and the blank one waits');
  perform pg_temp.use('fare'); perform pg_temp.is((select missing from places.bus_now where id = (pg_temp.b('3')).id), array['fare'], 'used by itself, it hides the bus');
  update places.bus_fare set came_from = 'typed' where route_id = (pg_temp.b('2')).id and ended_at is null and kind = 'cash'; perform pg_temp.take(jsonb_set(pg_temp.page(), '{routes,1,fares}', '{"cash": null, "card": 90, "c1": null, "c2": null}'));
  perform pg_temp.is(position('fare 2' in pg_temp.items()), 0, 'a typed fare stays while the page is blank');
end $$;
select pg_temp.take(pg_temp.page()); select places.bus_use_fares('buk', places.bus_changes('buk', 'fares', 0) ->> 'mark', null); select pg_temp.is(pg_temp.items(), '', 'as it was'), pg_temp.is((select missing from places.bus_now where id = (pg_temp.b('3')).id), '{}'::text[], '3 is back');

-- 4. Other stops, and another kind. A new end has to be checked before it is used, and it is on the list of stops to check until then.
do $$
begin
  perform pg_temp.take(pg_temp.with(pg_temp.bus('2', array['b', 'g'], 100, 80, null, 'express'))); perform pg_temp.is(pg_temp.items(), 'kind 2, stops 2', 'two things'); perform pg_temp.is(pg_temp.line('2'), 'bd', 'people still see the old line');
  perform pg_temp.is((select (r ->> 'ends') || (r -> 'new' -> 'stops' -> 1 ->> 'name') || (r -> 'old' -> 'stops' -> 1 ->> 'name') from jsonb_array_elements(places.bus_changes('buk', 'buses', 0) -> 'rows') r where r ->> 'what' = 'stops'), '1Buk GBuk D', 'old and new');
  perform pg_temp.is((select checked::text || live::text from places.bus_look('buk') where key = 'g'), 'falsefalse', 'G is to be checked, by anyone who can'); perform pg_temp.refused('select pg_temp.use(''stops'')', 'PT409', 'not before its end is checked');
  perform places.bus_save('buk', (pg_temp.s('g')).id, (pg_temp.s('g')).updated_at, '{"lat": 17.65, "lng": -76.25, "town": "JM9600010102"}', null, false); perform pg_temp.use('stops'); perform pg_temp.use('kind');
  perform pg_temp.is(pg_temp.line('2') || (pg_temp.b('2')).kind || (pg_temp.b('2')).state, 'bgexpresspublished', 'used, and still out'); perform pg_temp.is(pg_temp.items(), '', 'nothing left');
end $$;

-- 5. New buses, new numbers, missing ones (test 14).
do $$
declare v uuid := (pg_temp.b('3')).id; v_four uuid := (pg_temp.b('4')).id; p jsonb := pg_temp.with(pg_temp.bus('2', array['b', 'g'], 100, 80, null, 'express'));
begin
  -- 3 is now 33, with the very same stops. 6 is new. 4 has both ends somewhere else: another bus, and ours is missing.
  update page set j = p; p := pg_temp.with('{"number": "3"}', pg_temp.bus('33', array['c', 'e', 'a'], 100, null), pg_temp.bus('6', array['f', 'g'], 100, 80), pg_temp.bus('4', array['a', 'g'], 100, 80));
  perform pg_temp.take(p); perform pg_temp.is(pg_temp.items(), 'new 4, new 6, number 3', 'the first day'); perform pg_temp.is((pg_temp.b('3')).missed + 0, 0, '3 is not missing'); perform pg_temp.is((pg_temp.b('4')).missed + 0, 1, '4 is, once'); perform pg_temp.is((pg_temp.b('6')).id, null::uuid, '6 is not added by itself');
  -- The same reading put in again counts nothing twice.
  update places.bus_source set loaded_at = null where id = 'buk'; perform pg_temp.load(); perform pg_temp.is((pg_temp.b('4')).missed + 0, 1, 'still once');
  perform pg_temp.take(p); perform pg_temp.is(pg_temp.items(), 'gone 4, new 4, new 6, number 3', 'the second day'); perform pg_temp.is((pg_temp.b('4')).state, 'published', 'and people still see it');
  perform pg_temp.use('number'); perform pg_temp.is((pg_temp.b('33')).id, v, 'the same bus: its links and saves stay'); perform pg_temp.is(pg_temp.fares('33'), 'cash100', 'and its fare');
  perform pg_temp.refused(format('select places.bus_use(''buk'', ''new:4'', %L, null)', (select rev from places.bus_item where source = 'buk' and key = 'new:4')), 'PT409', 'our own 4 is still there');
  perform pg_temp.use('gone'); perform pg_temp.is(places.plug_bus(v_four::text), null::jsonb, 'taken down'); perform places.bus_use('buk', 'new:4', (select rev from places.bus_item where source = 'buk' and key = 'new:4'), null);
  perform pg_temp.is((pg_temp.b('4')).state || pg_temp.line('4') || pg_temp.fares('4'), 'to_checkagcard80,cash100', 'the new 4, for nobody yet'); perform pg_temp.is((pg_temp.b('4')).id = v_four, false, 'another bus');
  perform pg_temp.away('new'); perform pg_temp.take(p); perform pg_temp.is(pg_temp.items(), 'new 6 away', '6 was turned down'); perform pg_temp.is((pg_temp.b('4')).state, 'to_check', 'and nothing else asks');
  -- Missing once, then back: it starts again.
  perform pg_temp.take(jsonb_set(p, '{routes}', (select jsonb_agg(x) from jsonb_array_elements(p -> 'routes') x where x ->> 'number' <> '1'))); perform pg_temp.take(p); perform pg_temp.is((pg_temp.b('1')).missed + 0, 0, 'back'); update page set j = p;
end $$;

-- 6. The company moves a pin a person checked: ours stays, theirs is offered (rule 4).
do $$
declare p jsonb := pg_temp.pin(pg_temp.page(), 'b', 17.66, -76.14); v_place text := (pg_temp.s('b')).place_id;
begin
  perform pg_temp.take(pg_temp.pin(pg_temp.page(), 'b', 17.65005, -76.14)); perform pg_temp.is(pg_temp.items(), 'new 6 away', 'a few metres is nothing');
  perform pg_temp.take(p); perform pg_temp.is(pg_temp.items(), 'moved b, new 6 away', 'offered'); perform pg_temp.is((select lat from places.place where id = v_place), 17.65::double precision, 'ours stays');
  perform pg_temp.away('moved'); perform pg_temp.take(p); perform pg_temp.is(pg_temp.items(), 'moved b away, new 6 away', 'put away');
  perform pg_temp.take(pg_temp.pin(p, 'b', 17.67, -76.14)); perform pg_temp.use('moved'); perform pg_temp.is((select lat::text || pcode from places.place where id = v_place), '17.67JM9600010101', 'the same place, moved'); perform pg_temp.is(pg_temp.items(), 'new 6 away', 'done');
  perform pg_temp.take(pg_temp.pin(p, 'b', 17.60, -76.14)); perform pg_temp.refused('select pg_temp.use(''moved'')', 'PT409', 'in no town: a person has to choose');
  perform places.bus_save('buk', (pg_temp.s('b')).id, (pg_temp.s('b')).updated_at, '{"lat": 17.68, "lng": -76.14, "town": "JM9600010101"}', null, true); perform pg_temp.is(pg_temp.items(), 'new 6 away', 'a person said where it is'); perform pg_temp.take(pg_temp.pin(p, 'b', 17.60, -76.14)); perform pg_temp.is(pg_temp.items(), 'new 6 away', 'having seen this pin');
end $$;

-- 7. Staff move a stop people use: nothing moves until the owner's yes (test 18).
do $$
declare s places.bus_stop := pg_temp.s('a'); f text := 'select places.bus_save(''buk'', %L, %L, %L, %L, false)';
begin
  perform pg_temp.is(places.bus_save('buk', s.id, s.updated_at, '{"lat": 17.66, "lng": -76.12, "town": "JM9600010101"}', pg_temp.who(), false), '{"asked": true}'::jsonb, 'asked'); perform pg_temp.is((select lat from places.place where id = s.place_id), 17.65::double precision, 'and not moved'); perform pg_temp.is((pg_temp.s('a')).updated_at, s.updated_at, 'nor touched');
  perform pg_temp.is(places.bus_next('buk', s.id) -> 'stop' ->> 'asked', 'true', 'the stop says so'); perform pg_temp.is(places.bus_changes('buk', 'stops', 0) -> 'rows' -> 0 -> 'new' ->> 'town', 'Buk A', 'with its town');
  perform pg_temp.refused(format(f, s.id, s.updated_at, '{"lat": 25, "lng": -80, "town": "JM9600010101"}', pg_temp.who()), 'PT400', 'never something that can''t work'); perform pg_temp.refused(format(f, s.id, '2020-01-01', '{"lat": 17.66, "lng": -76.12, "town": "JM9600010101"}', pg_temp.who()), 'PT409', 'or an old look');
  perform pg_temp.take(pg_temp.page()); perform pg_temp.is(position('asked a' in pg_temp.items()) > 0, true, 'a check leaves it waiting');
  perform pg_temp.use('asked'); perform pg_temp.is((select lat from places.place where id = s.place_id), 17.66::double precision, 'moved'); perform pg_temp.is((pg_temp.s('a')).said_by, pg_temp.who(), 'by who asked');
  s := pg_temp.s('a'); perform places.bus_save('buk', s.id, s.updated_at, jsonb_build_object('same', (pg_temp.s('c')).id), pg_temp.who(), false); perform pg_temp.is(places.bus_changes('buk', 'stops', 0) -> 'rows' -> 0 -> 'new' ->> 'place', 'Buk C', 'the same as another');
  perform pg_temp.away('asked'); perform pg_temp.is(position('asked' in pg_temp.items()), 0, 'turned down'); perform pg_temp.is((pg_temp.s('a')).place_id, s.place_id, 'as it was');
end $$;

do $$
declare v uuid := (select id from places.bus_route where source = 'buk' and state = 'published' and kind = 'city' order by number limit 1); v_key text;
begin
  v_key := places.bus_offer('buk', 'fare', v::text, v, null, '{"cash": 100, "card": 80}', '{"cash": 120, "card": null}');
  perform pg_temp.is((select hides from places.bus_part('buk', 'fares') where key = v_key), false, 'cash is enough for most'); update places.bus_route set kind = 'premium' where id = v;
  perform pg_temp.is((select hides from places.bus_part('buk', 'fares') where key = v_key), true, 'a card only bus with no card fare would be hidden'); update places.bus_route set kind = 'city' where id = v; delete from places.bus_item where key = v_key;
end $$;

-- 8. When it runs (test 16). Tried again further apart, then the next morning; red only after that.
do $$
declare s jsonb; v_red boolean; n integer;
begin
  perform pg_temp.is(places.bus_morning('buk') > now() and places.bus_morning('buk') <= now() + interval '24 hours' and to_char(places.bus_morning('buk') at time zone 'America/Jamaica', 'HH24:MI') = '05:40', true, 'the next morning'); perform pg_temp.is((select next_at from places.bus_source where id = 'buk'), places.bus_morning('buk'), 'read today: not again until then');
  s := places.bus_start('buk', false, true); perform pg_temp.is(s ->> 'step', 'none', 'nothing is due'); perform places.bus_end('buk', (s ->> 'claim')::uuid, null);
  update places.bus_source set next_at = now() where id = 'buk';
  for n in 1..5 loop s := places.bus_start('buk', false, true); perform pg_temp.is(s ->> 'step', 'read', 'due'); v_red := places.bus_end('buk', (s ->> 'claim')::uuid, 'The website said 503'); perform pg_temp.is(v_red, n = 5, 'red after five'); perform pg_temp.is((select next_at > now() from places.bus_source where id = 'buk'), true, 'later'); update places.bus_source set next_at = now() where id = 'buk'; end loop;
  perform pg_temp.is(places.bus_home('buk') ->> 'failing' is not null, true, 'the page says so'); s := places.bus_start('buk', false, true); perform pg_temp.is(places.bus_end('buk', (s ->> 'claim')::uuid, null), true, 'and stays red until one works');
  perform pg_temp.take(pg_temp.page()); perform pg_temp.is(places.bus_home('buk') ->> 'failing', null, 'then it clears'); perform places.bus_daily('buk', false); perform pg_temp.is(places.bus_home('buk') ->> 'daily', 'false', 'off');
end $$;
rollback;
\echo 'plug_buses_daily_checks: ok'

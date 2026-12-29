-- Roam Plug's taxi routes and Help (docs/plans/roam-plug-revamp.md §4, §11, §14).
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
-- Makes its own towns, stands, routes and people. Everything is rolled back.
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.names(j jsonb) returns text language sql as $$ select string_agg(x ->> 'name', ',' order by n) from jsonb_array_elements(j) with ordinality t (x, n) $$;
create function pg_temp.ways(j jsonb) returns text language sql as $$ select coalesce(string_agg((x ->> 'total') || '/' || jsonb_array_length(x -> 'legs'), ',' order by n), '') from jsonb_array_elements(j -> 'ways') with ordinality t (x, n) $$;
create function pg_temp.refused(p_sql text, p_label text) returns void language plpgsql as $$
begin begin execute p_sql; exception when others then return; end; raise exception '%: was allowed', p_label; end $$;

-- 1. Only the server can look or ask.
do $$
declare r record; t text;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where (n.nspname = 'places' and p.proname in ('route_stands', 'plug_trip', 'towns_from', 'plug_go', 'plug_destinations', 'plug_ways', 'plug_taxis', 'plug_place', 'plug_help')) or (n.nspname = 'geo' and p.proname = 'plug_town') or (n.nspname = 'explorer' and p.proname in ('save_item', 'saved_trips', 'send_fare_report')) loop
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then raise exception 'public can run %', r.proname; end if;
    if not has_function_privilege('service_role', r.oid, 'execute') then raise exception 'the server cannot run %', r.proname; end if;
  end loop;
  foreach t in array array['places.transport_type', 'places.route', 'places.route_way', 'places.route_stand', 'places.route_fare', 'places.live_way', 'explorer.fare_report', 'explorer.route_suggestion'] loop
    if has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select, insert') then raise exception '% is open', t; end if;
  end loop;
end $$;

-- 2. Four towns in a line in the sea, a stand in three of them. Far has none of its own taxis; Beside is 3 km from it.
insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug, center_lat, center_lng) values ('JM980001', 1, null, 'Rtq Parish', 'rtq-p', null, null), ('JM98000101', 2, 'JM980001', 'Rtq mid', 'rtq-m', null, null),
  ('JM9800010101', 3, 'JM98000101', 'Rtq Alpha', 'rtq-a', 17.62, -76.10), ('JM9800010102', 3, 'JM98000101', 'Rtq Beta', 'rtq-b', 17.62, -76.30), ('JM9800010103', 3, 'JM98000101', 'Rtq Gamma', 'rtq-c', 17.62, -76.50),
  ('JM9800010104', 3, 'JM98000101', 'Rtq Beside', 'rtq-d', 17.62, -76.53), ('JM9800010105', 3, 'JM98000101', 'Rtq Hamlet', 'rtq-e', 17.62, -76.06);
insert into places.place (id, place_type, name, lat, lng, country, status) values ('rt-a', 'taxi_stand', 'Alpha Stand', 17.621, -76.10, 'JM', 'verified'), ('rt-b', 'taxi_stand', 'Beta Stand', 17.621, -76.30, 'JM', 'verified'), ('rt-c', 'taxi_stand', 'Gamma Stand', 17.621, -76.50, 'JM', 'verified');
insert into places.public_place (id, name, place_type, lat, lng) select id, name, place_type, lat, lng from places.place where id in ('rt-a', 'rt-b', 'rt-c') on conflict (id) do nothing;
insert into places.route (id, country, type, town_a, town_b) values ('00000000-0000-4000-8000-0000000000a1', 'JM', 'route_taxi', 'JM9800010101', 'JM9800010102'), ('00000000-0000-4000-8000-0000000000a2', 'JM', 'rural_stage', 'JM9800010102', 'JM9800010103');
insert into places.route_way (route_id, way, state, checked_at, published_at) select r.id, 'ab', 'published', now(), now() from places.route r where r.town_a like 'JM98%';
insert into places.route_way (route_id, way) select r.id, 'ba' from places.route r where r.town_a like 'JM98%';
insert into places.route_stand values ('00000000-0000-4000-8000-0000000000a1', 'a', 'rt-a'), ('00000000-0000-4000-8000-0000000000a1', 'b', 'rt-b'), ('00000000-0000-4000-8000-0000000000a2', 'a', 'rt-b');
insert into places.route_fare (route_id, way, amount, currency, checked_on) values ('00000000-0000-4000-8000-0000000000a1', 'ab', 230, 'JMD', '2026-12-12'), ('00000000-0000-4000-8000-0000000000a2', 'ab', 260, 'JMD', '2026-12-12');

select pg_temp.refused($q$insert into places.route (country, type, town_a, town_b) values ('JM', 'route_taxi', 'JM9800010102', 'JM9800010101')$q$, 'the same route the other way round');
select pg_temp.refused($q$insert into places.route_way (route_id, way, state) values ('00000000-0000-4000-8000-0000000000a1', 'ba', 'published')$q$, 'published with nobody checking');
select pg_temp.refused($q$insert into places.route_fare (route_id, way, amount, currency, checked_on) values ('00000000-0000-4000-8000-0000000000a1', 'ab', 0, 'JMD', '2026-12-12')$q$, 'a fare of nothing');
select pg_temp.refused($q$insert into places.route_fare (route_id, way, amount, currency, checked_on) values ('00000000-0000-4000-8000-0000000000a1', 'ab', 240, 'JMD', '2026-12-12')$q$, 'two fares at once');
select pg_temp.refused($q$update geo.country set emergency = '[{"kind": "police", "number": "call us"}]' where code = 'JM'$q$, 'an emergency number that is not one');

do $$
declare a text := 'JM9800010101'; b text := 'JM9800010102'; c text := 'JM9800010103'; r1 text := '00000000-0000-4000-8000-0000000000a1'; r2 text := '00000000-0000-4000-8000-0000000000a2'; j jsonb;
begin
  -- Straight, one change with the two fares added, never back without a person ticking it.
  perform pg_temp.is(pg_temp.ways(places.plug_ways('JM', a, b, null, null)), '230.00/1', 'straight');
  perform pg_temp.is(pg_temp.ways(places.plug_ways('JM', a, c, null, null)), '490.00/2', 'one change: the two fares together');
  perform pg_temp.is(pg_temp.ways(places.plug_ways('JM', b, a, null, null)), '', 'never the way back by itself');
  perform pg_temp.is(places.plug_ways('GB', a, b, null, null), null::jsonb, 'only that country');
  j := places.plug_ways('JM', b, 'JM9800010104', null, null);
  perform pg_temp.is(pg_temp.names(j -> 'near'), 'Rtq Gamma', 'no taxi: the town beside it'); perform pg_temp.is(pg_temp.ways(j), '', 'no taxi');
  -- Go: a hamlet beside a town uses the town's taxis, and says which place it's really in.
  j := places.plug_go('JM', null, 17.62, -76.06);
  perform pg_temp.is((j #>> '{near,name}') || ' ' || (j #>> '{from,name}') || ' ' || pg_temp.names(j -> 'to') || ' ' || (j #>> '{to,0,fare}'), 'Rtq Hamlet Rtq Alpha Rtq Beta 230.00', 'go');
  perform pg_temp.is(places.plug_go('JM', c, 17.62, -76.06) #>> '{from,name}', 'Rtq Gamma', 'go: the town they picked');
  perform pg_temp.is(places.plug_go('JM', null, null, null), '{"to": [], "from": null, "near": null}'::jsonb, 'go: nowhere known');
  perform pg_temp.is(pg_temp.names(places.plug_destinations('JM', '', a)), 'Rtq Beta', 'where to: only where the taxis go');
  perform pg_temp.is((select string_agg((x ->> 'name') || coalesce(x ->> 'fare', '-'), ',') from jsonb_array_elements(places.plug_destinations('JM', 'rtq', a)) x), 'Rtq Alpha-,Rtq Beside-,Rtq Beta230.00,Rtq Gamma-,Rtq Hamlet-', 'where to: every town, a fare where there is one');
  perform pg_temp.is(places.plug_taxis('JM', 'rtq be', 17.62, -76.1) #>> '{0,legs,0,to,name}', 'Rtq Beta', 'search: a taxi there'); perform pg_temp.is(places.plug_taxis('JM', 'r', null, null), '[]'::jsonb, 'search: two letters');
  -- One trip.
  j := places.plug_trip(r1 || '.ab~' || r2 || '.ab');
  perform pg_temp.is(j #>> '{legs,1,stands,0,name}', 'Beta Stand', 'where to change'); perform pg_temp.is(j ->> 'back', null::text, 'no way back'); perform pg_temp.is(j ->> 'currency', 'JMD', 'currency');
  perform pg_temp.is(places.plug_trip(r2 || '.ab~' || r1 || '.ab'), null::jsonb, 'two that do not join'); perform pg_temp.is(places.plug_trip(r1 || '.ba'), null::jsonb, 'a way nobody ticked'); perform pg_temp.is(places.plug_trip('x''; drop'), null::jsonb, 'nonsense');
  perform pg_temp.is(places.plug_place('rt-a') #>> '{routes,0,id}', r1 || '.ab', 'a stand''s taxis'); perform pg_temp.is(jsonb_array_length(places.plug_place('rt-b') -> 'routes'), 1, 'a stand: only what leaves from it');
  -- What it should be: only on the way it was printed for, and not while a price needs a look.
  perform pg_temp.is(j #> '{legs,0,officialFare}', 'null'::jsonb, 'no official fare');
  update places.route_way set official_fare = 180, official_start = '2026-07-01' where route_id = r1::uuid and way = 'ab';
  j := places.plug_trip(r1 || '.ab~' || r2 || '.ab'); perform pg_temp.is((j #>> '{legs,0,officialFare}') || ' ' || (j ->> 'total') || ' ' || coalesce(j #>> '{legs,1,officialFare}', 'none'), '180.00 490.00 none', 'the official fare beside the usual one');
  insert into places.ta_item (key, kind, why, print, state, route_id, way, amount) values ('rtq-odd', 'price', 'odd', 'x', 'waiting', r1::uuid, 'ab', 180);
  perform pg_temp.is(places.plug_trip(r1 || '.ab') #> '{legs,0,officialFare}', 'null'::jsonb, 'an odd price waits for a person'); update places.ta_item set why = 'stand' where key = 'rtq-odd';
  perform pg_temp.is(places.plug_trip(r1 || '.ab') #>> '{legs,0,officialFare}', '180.00', 'another price at the stand hides nothing'); delete from places.ta_item where key = 'rtq-odd';
  -- The way back, once ticked, with its own fare and stand.
  update places.route_way set state = 'published', checked_at = now(), published_at = now() where route_id = r1::uuid and way = 'ba';
  perform pg_temp.is(places.plug_trip(r1 || '.ba'), null::jsonb, 'no fare yet: not shown');
  insert into places.route_fare (route_id, way, amount, currency, checked_on) values (r1::uuid, 'ba', 240, 'JMD', '2026-12-13');
  perform pg_temp.is(places.plug_trip(r1 || '.ba') #> '{legs,0,officialFare}', 'null'::jsonb, 'the way back has no official fare of its own');
  perform pg_temp.is((places.plug_trip(r1 || '.ab') ->> 'back') || ' ' || (places.plug_trip(r1 || '.ba') #>> '{legs,0,from,name}'), r1 || '.ba Rtq Beta', 'the other way');
  -- A stand being checked: the route stays, with nowhere to walk to. No stand at all: it goes.
  delete from places.public_place where id = 'rt-a';
  perform pg_temp.is(places.plug_trip(r1 || '.ab') #> '{legs,0,stands}', '[]'::jsonb, 'stand is being checked');
  delete from places.route_stand where place_id = 'rt-a';
  perform pg_temp.is(places.plug_trip(r1 || '.ab'), null::jsonb, 'no stand'); perform pg_temp.is(places.plug_trip(r1 || '.ba') ->> 'back', null::text, 'and no way back to it');
  insert into places.route_stand values (r1::uuid, 'a', 'rt-a');
  update places.route_way set state = 'taken_down' where route_id = r2::uuid;
  perform pg_temp.is(pg_temp.ways(places.plug_ways('JM', b, c, null, null)), '', 'taken down');
end $$;

-- 3. Two taxis only when they cost less than one.
insert into places.route (id, country, type, town_a, town_b) values ('00000000-0000-4000-8000-0000000000a3', 'JM', 'route_taxi', 'JM9800010101', 'JM9800010103');
insert into places.route_way (route_id, way, state, checked_at, published_at) values ('00000000-0000-4000-8000-0000000000a3', 'ab', 'published', now(), now());
insert into places.route_stand values ('00000000-0000-4000-8000-0000000000a3', 'a', 'rt-a');
insert into places.route_fare (route_id, way, amount, currency, checked_on) values ('00000000-0000-4000-8000-0000000000a3', 'ab', 400, 'JMD', '2026-12-12');
update places.route_way set state = 'published' where route_id = '00000000-0000-4000-8000-0000000000a2' and way = 'ab';
select pg_temp.is(pg_temp.ways(places.plug_ways('JM', 'JM9800010101', 'JM9800010103', null, null)), '400.00/1', 'a straight taxi that costs less stands alone');
update places.route_fare set ended_at = now() where route_id = '00000000-0000-4000-8000-0000000000a3';
insert into places.route_fare (route_id, way, amount, currency, checked_on) values ('00000000-0000-4000-8000-0000000000a3', 'ab', 600, 'JMD', '2026-12-14');
select pg_temp.is(pg_temp.ways(places.plug_ways('JM', 'JM9800010101', 'JM9800010103', null, null)), '600.00/1,490.00/2', 'straight first, then the cheaper one with a change');

-- 4. Saved, and what people send.
insert into auth.users (instance_id, id, aud, role, email) select '00000000-0000-0000-0000-000000000000', ('51080000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'routes-' || n || '@local.test' from generate_series(1, 2) n;
insert into explorer.profile (user_id) select ('51080000-0000-4000-8000-00000000000' || n)::uuid from generate_series(1, 2) n on conflict do nothing;
do $$
declare p uuid := '51080000-0000-4000-8000-000000000001'; r uuid := '00000000-0000-4000-8000-0000000000a1'; n integer;
begin
  perform pg_temp.is(explorer.save_item(p, 'route', r || '.ab') || explorer.save_item(p, 'route', r || '.ab') || explorer.save_item(p, 'route', 'nope'), 'okokmissing', 'save a route');
  perform pg_temp.is(jsonb_array_length(explorer.saved_trips(p)), 1, 'saved'); perform pg_temp.is(explorer.saved_trips('51080000-0000-4000-8000-000000000002'), '[]'::jsonb, 'not someone else''s');
  perform pg_temp.is(explorer.send_fare_report(p, r, 'ab', 250, 'today') || explorer.send_fare_report(p, r, 'ab', 2500, 'week'), 'okok', 'fare report');
  perform pg_temp.is((select string_agg(amount || ' ' || usual || ' ' || far_off || ' ' || paid, ',') from explorer.fare_report where user_id = p), '2500.00 230.00 true week', 'counts once, the newer amount, marked as far off');
  perform pg_temp.is(places.plug_trip(r || '.ab') ->> 'total', '230.00', 'a report changes no fare');
  perform pg_temp.is(explorer.send_fare_report(p, gen_random_uuid(), 'ab', 250, 'today'), 'missing', 'fare report: no such route');
  insert into explorer.fare_report (user_id, route_id, way, day, amount, usual, far_off, paid) select p, r, 'ab', current_date - 100 - g, 1, 1, false, 'today' from generate_series(1, 9) g;
  perform pg_temp.is(explorer.send_fare_report(p, r, 'ba', 250, 'today') || explorer.send_fare_report(p, r, 'ab', 255, 'today'), 'fullok', '10 a day');
  insert into explorer.route_suggestion (id, user_id, country, from_name, to_name) values (gen_random_uuid(), p, 'JM', 'Alpha', 'Omega');
  delete from auth.users where id = p;
  select count(*) into n from (select 1 from explorer.fare_report where user_id = p union all select 1 from explorer.route_suggestion where user_id = p union all select 1 from explorer.saved_item where user_id = p) x;
  perform pg_temp.is(n, 0, 'gone with the account');
end $$;

-- The website's list: a taxi route once, not once for each way.
select pg_temp.is((select count(*) from jsonb_array_elements(places.plug_all_routes('JM') -> 'taxis')), (select count(distinct route_id) from places.live_way where country = 'JM'), 'website: each taxi route once');
select pg_temp.is((select x ->> 'fare' from jsonb_array_elements(places.plug_all_routes('JM') -> 'taxis') x where x ->> 'id' = '00000000-0000-4000-8000-0000000000a1.ab'), '230.00', 'website: its fare');

-- 5. Help: ten of each, the nearest first.
insert into places.place (id, place_type, name, lat, lng, country, status) select 'rt-h' || n, 'hospital', 'Rtq Hospital ' || n, 17.62, -76.10 - n * 0.001, 'JM', 'verified' from generate_series(1, 12) n;
insert into places.public_place (id, name, place_type, lat, lng) select id, name, place_type, lat, lng from places.place where id like 'rt-h%' on conflict (id) do nothing;
select pg_temp.is((places.plug_help('JM', 17.62, -76.1) #>> '{hospital,0,name}') || jsonb_array_length(places.plug_help('JM', 17.62, -76.1) -> 'hospital'), 'Rtq Hospital 110', 'help');
select pg_temp.is(places.plug_help('GB', 17.62, -76.1) -> 'hospital', '[]'::jsonb, 'help: only that country');
rollback;
\echo plug routes checks passed

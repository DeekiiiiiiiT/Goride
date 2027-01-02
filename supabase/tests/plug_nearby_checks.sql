-- Roam Plug's Nearby, Search, towns, saved places and reports (docs/plans/roam-plug-revamp.md §11).
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
-- Makes its own places and people. Everything is rolled back.
begin;
-- These ATMs only stand for a place: no bank is asked here.
update places.place_type set needs_brand = false where slug = 'atm';
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.names(j jsonb) returns text language sql as $$ select string_agg(x ->> 'name', ',' order by n) from jsonb_array_elements(j) with ordinality t (x, n) $$;

-- 1. Only the server can ask.
do $$
declare r record; t text;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where (n.nspname, p.proname) in (('places', 'plug_row'), ('places', 'plug_nearby'), ('places', 'plug_search'), ('places', 'plug_tolls'), ('places', 'plug_place'), ('geo', 'plug_towns'), ('explorer', 'save_item'), ('explorer', 'saved_places')) loop
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then raise exception 'public can run %', r.proname; end if;
    if not has_function_privilege('service_role', r.oid, 'execute') then raise exception 'the server cannot run %', r.proname; end if;
  end loop;
  foreach t in array array['explorer.saved_item', 'explorer.place_report', 'explorer.country_interest'] loop
    if has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select, insert') then raise exception '% is open', t; end if;
    if not (select relrowsecurity from pg_class where oid = t::regclass) then raise exception '% has no row rules', t; end if;
  end loop;
end $$;

-- 2. Places near one point in the sea, so nothing else is near.
insert into auth.users (instance_id, id, aud, role, email) select '00000000-0000-0000-0000-000000000000', ('51070000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'nearby-' || n || '@local.test' from generate_series(1, 2) n;
insert into explorer.profile (user_id) select ('51070000-0000-4000-8000-00000000000' || n)::uuid from generate_series(1, 2) n on conflict do nothing;
insert into places.place (id, place_type, name, lat, lng, country, status) values
  ('nb-1', 'taxi_stand', 'Nbq near', 17.6110, -76.1000, 'JM', 'verified'), ('nb-2', 'gas_station', 'Nbq 100%_pump', 17.6200, -76.1000, 'JM', 'verified'), ('nb-3', 'atm', 'Nbq far', 17.6900, -76.1000, 'JM', 'verified'),
  ('nb-4', 'taxi_stand', 'Nbq waiting', 17.6101, -76.1000, 'JM', 'pending');
insert into places.public_place (id, name, place_type, lat, lng) select id, name, place_type, lat, lng from places.place where id in ('nb-1', 'nb-2', 'nb-3') on conflict (id) do nothing;
update places.public_place set facility_types = '{restroom,atm}', details = '{"opening":{"mon":["08:00","17:00"]}}' where id = 'nb-2';
do $$
declare near text := 'JM';
begin
  perform pg_temp.is(pg_temp.names(places.plug_nearby(near, 17.61, -76.1, '{}', '{}', '{}', 2000)), 'Nbq near,Nbq 100%_pump', 'nearest first, inside the distance, nothing that waits');
  perform pg_temp.is(pg_temp.names(places.plug_nearby(near, 17.61, -76.1, '{atm}', '{atm}', '{}', 20000)), 'Nbq 100%_pump,Nbq far', 'the kind, or a place that has one');
  perform pg_temp.is(pg_temp.names(places.plug_nearby(near, 17.61, -76.1, '{}', '{}', '{restroom,atm}', 20000)), 'Nbq 100%_pump', 'must have all');
  perform pg_temp.is(places.plug_nearby('GB', 17.61, -76.1, '{}', '{}', '{}', 20000), '[]'::jsonb, 'only that country');
  perform pg_temp.is(jsonb_array_length(places.plug_nearby(near, 17.61, -76.1, '{}', '{}', '{}', 20000, 1)), 1, 'limit');
  perform pg_temp.is(places.plug_place('nb-2') #>> '{hours,mon,0}', '08:00', 'hours');
  perform pg_temp.is(places.plug_place('nb-4'), null::jsonb, 'a waiting place has no page');
  perform pg_temp.is(pg_temp.names(places.plug_search(near, 'nbq', 17.61, -76.1)), 'Nbq near,Nbq 100%_pump,Nbq far', 'search: nearest first');
  perform pg_temp.is(pg_temp.names(places.plug_search(near, '0%_p', 17.61, -76.1)), 'Nbq 100%_pump', 'search: signs are letters');
  perform pg_temp.is(places.plug_search(near, 'nbq', null, null), '[]'::jsonb, 'search: no names without a point');
  perform pg_temp.is(places.plug_search(near, 'nbq', 18.4, -78.2), '[]'::jsonb, 'search: nothing far away');
  perform pg_temp.is(places.plug_search(near, 'n', null, null), '[]'::jsonb, 'search: two letters');
end $$;

-- 2b. Every toll, at the prices in force today: one by its id, one by its name, and between two of them.
do $$
declare j jsonb; x jsonb; classes jsonb := '[{"id":"class1","label":"Class 1","examples":"Cars"},{"id":"class2","label":"Class 2","examples":"Minibuses"}]';
begin
  insert into places.place (id, place_type, name, lat, lng, country, status) values ('nbt-1', 'toll_plaza', 'Nbt One', 17.61, -76.1, 'JM', 'verified'), ('nbt-2', 'toll_plaza', 'Nbt Two', 18.4, -78.2, 'JM', 'verified');
  insert into places.public_place (id, name, place_type, lat, lng) select id, name, place_type, lat, lng from places.place where id like 'nbt-%' on conflict (id) do nothing;
  delete from public.kv_store_37f42386 where key = 'toll:rate_schedule';
  perform pg_temp.is((select count(*)::int from jsonb_array_elements(places.plug_tolls('JM')) t where t ->> 'id' like 'nbt-%' and t -> 'toll' = '{"prices": [], "trips": []}'), 2, 'no prices yet: still listed');
  insert into public.kv_store_37f42386 (key, value) values ('toll:rate_schedule', jsonb_build_object('versions', jsonb_build_array(
    jsonb_build_object('effectiveFrom', '2020-01-01', 'vehicleClasses', classes, 'plazas', '[{"plazaId":"nbt-1","plazaName":"x","rates":{"class1":{"withTag":1,"withoutTag":1}}}]'::jsonb),
    jsonb_build_object('effectiveFrom', '2021-01-01', 'vehicleClasses', classes, 'plazas', '[{"plazaId":"nbt-1","plazaName":"x","rates":{"class1":{"withTag":370,"withoutTag":380},"class2":{"withTag":0,"withoutTag":0}}},{"plazaName":"nbt two","rates":{"class1":{"withTag":0,"withoutTag":285}}}]'::jsonb,
      'routeRateGroups', '[{"segments":[{"fromPlazaName":"Nbt One","toPlazaId":"nbt-2","toPlazaName":"","rates":{"class1":900,"class2":0}}]}]'::jsonb),
    jsonb_build_object('effectiveFrom', '2999-01-01', 'vehicleClasses', classes, 'plazas', '[{"plazaId":"nbt-1","plazaName":"x","rates":{"class1":{"withTag":9,"withoutTag":9}}}]'::jsonb))));
  j := places.plug_tolls('JM');
  select t into x from jsonb_array_elements(j) t where t ->> 'id' = 'nbt-1';
  perform pg_temp.is((x #>> '{toll,prices,0,cash}') || '/' || (x #>> '{toll,prices,0,tag}') || '/' || jsonb_array_length(x #> '{toll,prices}'), '380/370/1', 'today''s card, and nothing priced at 0');
  perform pg_temp.is((x #>> '{toll,trips,0,to}') || ' ' || (x #>> '{toll,trips,0,price}') || '/' || jsonb_array_length(x #> '{toll,trips}'), 'Nbt Two 900/1', 'from here to the other');
  select t into x from jsonb_array_elements(j) t where t ->> 'id' = 'nbt-2';
  perform pg_temp.is((x #>> '{toll,prices,0,cash}') || ' ' || (x #>> '{toll,trips,0,to}'), '285 Nbt One', 'by its name, and the same road back');
  perform pg_temp.is(places.plug_tolls('GB'), '[]'::jsonb, 'only that country');
  perform pg_temp.is(pg_temp.names(places.plug_search('JM', 'nbt', null, null)), 'Nbt One,Nbt Two', 'a toll is found from anywhere');
end $$;

-- 2c. Help: eleven garages nearer never push Roam's partner off, and only the partner is told.
do $$ begin
  insert into places.place (id, place_type, name, lat, lng, country, status) select 'nbh-' || n, 'mechanic_garage', 'Nbh ' || n, 18.5 + n / 10000.0, -76.03, 'JM', 'verified' from generate_series(1, 11) n;
  insert into places.place (id, place_type, name, lat, lng, country, status, attributes) values ('nbh-ours', 'mechanic_garage', 'Nbh ours', 18.52, -76.03, 'JM', 'verified', '{"partnerGarage": true}');
  perform pg_temp.is(pg_temp.names(places.plug_search('JM', 'nbh', 18.5, -76.03)), 'Nbh ours', 'search: eleven garages nearer never push the partner off');
  perform pg_temp.is((select string_agg(r ->> 'name', ',') from jsonb_array_elements(places.plug_nearby('JM', 18.5, -76.03, '{mechanic_garage}', '{}', '{}', 10900, 1)) r where r ->> 'name' like 'Nbh%'), 'Nbh ours', 'nearby: partners only, before the limit');
  insert into places.place (id, place_type, name, lat, lng, country, status) values ('nbg-1', 'gas_station', 'Nbg close', 18.0, -76.01, 'JM', 'verified'), ('nbg-2', 'gas_station', 'Nbg 9 km', 18.08, -76.01, 'JM', 'verified'), ('nbg-3', 'gas_station', 'Nbg 20 km', 18.18, -76.01, 'JM', 'verified');
  perform pg_temp.is(pg_temp.names(places.plug_help('JM', 18.0, -76.01) -> 'fuel'), 'Nbg close,Nbg 9 km', 'help: nothing past 10 km');
  perform pg_temp.is(pg_temp.names(places.plug_help('JM', 18.33, -76.01) -> 'fuel'), 'Nbg 20 km', 'help: none close, the nearest one');
  perform pg_temp.is((select string_agg(r ->> 'name', ',') from jsonb_array_elements(places.plug_help('JM', 18.5, -76.03) -> 'mechanic') r where r ->> 'name' like 'Nbh%'), 'Nbh ours', 'help: partners only');
end $$;

-- 3. Towns.
insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug, center_lat, center_lng) values ('JM990001', 1, null, 'Nbq Parish', 'nbq-p', null, null), ('JM99000101', 2, 'JM990001', 'Nbq mid', 'nbq-m', null, null),
  ('JM9900010101', 3, 'JM99000101', 'Old Nbq', 'nbq-a', 18, -77), ('JM9900010102', 3, 'JM99000101', 'Nbqville', 'nbq-b', 18, -77), ('JM9900010103', 3, 'JM99000101', 'Nbq nowhere', 'nbq-c', null, null);
select pg_temp.is(pg_temp.names(geo.plug_towns('JM', 'NBQ')), 'Nbqville,Old Nbq', 'towns: starts with it first, none without a middle point');
select pg_temp.is(geo.plug_towns('JM', 'nbqville') #>> '{0,area}', 'Nbq Parish', 'towns: the parish');
select pg_temp.is(geo.plug_towns('GB', 'nbq'), '[]'::jsonb, 'towns: only that country');

-- 4. Saved: once each, only real places, 200 at most, and gone with the person or the place.
do $$
declare a uuid := '51070000-0000-4000-8000-000000000001'; b uuid := '51070000-0000-4000-8000-000000000002';
begin
  perform pg_temp.is(explorer.save_item(a, 'place', 'nb-1') || explorer.save_item(a, 'place', 'nb-1') || explorer.save_item(a, 'place', 'nb-4') || explorer.save_item(a, 'place', 'none'), 'okokmissingmissing', 'save');
  perform pg_temp.is(pg_temp.names(explorer.saved_places(a)), 'Nbq near', 'own list'); perform pg_temp.is(explorer.saved_places(b), '[]'::jsonb, 'not someone else''s');
  insert into explorer.saved_item (user_id, kind, item_id) select a, 'place', 'x' || n from generate_series(1, 199) n;
  perform pg_temp.is(explorer.save_item(a, 'place', 'nb-2') || explorer.save_item(a, 'place', 'nb-1'), 'fullok', '200 at most');
  insert into explorer.place_report (id, user_id, place_id, what) values (gen_random_uuid(), a, 'nb-1', 'closed'); insert into explorer.country_interest (user_id, country) values (a, 'BB');
  delete from auth.users where id = a;
  perform pg_temp.is((select count(*) from explorer.saved_item where user_id = a) + (select count(*) from explorer.place_report where user_id = a) + (select count(*) from explorer.country_interest where user_id = a), 0::bigint, 'gone with the account');
end $$;
rollback;
\echo plug nearby checks passed

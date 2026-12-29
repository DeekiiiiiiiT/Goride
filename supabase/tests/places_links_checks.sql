-- A place at another place, added in any order (docs/plans/places-architecture.md, step 2, worked examples 1 to 10, 13, 14). Everything is rolled back.
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.refused(p_sql text, p_like text, p_label text) returns void language plpgsql as $$
begin begin execute p_sql; exception when others then if sqlstate <> 'PT409' or sqlerrm not like p_like then raise exception '%: % %', p_label, sqlstate, sqlerrm; end if; return; end; raise exception '%: was allowed', p_label; end $$;
create function pg_temp.at_of(p_child text) returns text language sql as $$ select host_id from places.place_link where child_id = p_child and state = 'confirmed' $$;
create function pg_temp.hosts(p_lat float8, p_lng float8, p_type text, p_except text default null) returns text language sql as $$ select coalesce(string_agg(right(id, 2) || case when close then '*' else '' end, ',' order by distance_m), '') from places.hosts_at(p_lat, p_lng, p_type, p_except) $$;
create function pg_temp.guests(p_lat float8, p_lng float8, p_type text, p_circle int default null, p_except text default null) returns text language sql as $$ select coalesce(string_agg(right(id, 2) || case when close then '*' else '' end, ',' order by distance_m), '') from places.guests_at(p_lat, p_lng, p_type, p_circle, p_except) $$;
create function pg_temp.add(p_n text, p_type text, p_lat float8, p_lng float8, p_links jsonb default null, p_brand text default null) returns text language plpgsql as $$
declare v text := '00000000-0000-4000-9000-0000000071' || p_n;
begin
  perform places.add_place(v, jsonb_build_object('place_type', p_type, 'name', 'Plk ' || p_n, 'lat', p_lat, 'lng', p_lng, 'brand_id', (select id from places.brand where slug = p_brand)), null, p_links, 'staff', 'Created');
  return v;
end $$;

-- Only the server, and even it can't write the table by itself.
do $$
declare r record;
begin
  perform pg_temp.is(has_table_privilege('anon', 'places.place_link', 'select') or has_table_privilege('authenticated', 'places.place_link', 'select'), false, 'nobody else reads links');
  perform pg_temp.is(has_table_privilege('service_role', 'places.place_link', 'insert'), false, 'one way to write them');
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'places' and p.proname in ('save_link', 'save_links', 'add_place', 'not_at', 'place_links', 'hosts_at', 'guests_at', 'same_place', 'links_apart') loop
    perform pg_temp.is(has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute'), false, 'public can run ' || r.proname);
    perform pg_temp.is(has_function_privilege('service_role', r.oid, 'execute'), true, 'the server runs ' || r.proname);
  end loop;
end $$;
insert into places.brand (slug, name, place_types) values ('plk_one', 'Plk One', '{atm}'), ('plk_two', 'Plk Two', '{atm}');

do $$
declare atm text; atm2 text; gas text; gas2 text; mall text; shop text; drug text; hotel text; link uuid; n int;
begin
  -- 1. An ATM alone, twice with the same id.
  atm := pg_temp.add('01', 'atm', 18.20, -77.20, null, 'plk_one');
  perform pg_temp.is(places.add_place(atm, '{"place_type":"atm","name":"Again","lat":18.2,"lng":-77.2}', null, null, 'staff', 'x'), false, 'sent twice, added once');
  perform pg_temp.is((select name || status from places.place where id = atm), 'Plk 01pending', 'as it was, and waiting');
  perform pg_temp.is(pg_temp.at_of(atm), null, 'on its own');

  -- 3. Then a station 20 m away: it is listed, close. Another kind that can't be anywhere isn't.
  perform pg_temp.add('02', 'bus_stop', 18.2001, -77.20);
  perform pg_temp.is(pg_temp.guests(18.20018, -77.20, 'gas_station'), '01*', 'already here');
  perform pg_temp.is(pg_temp.guests(18.20018, -77.20, 'atm'), '', 'nothing is at an ATM');
  gas := pg_temp.add('03', 'gas_station', 18.20018, -77.20, jsonb_build_object('here', jsonb_build_array(atm)));
  perform pg_temp.is(pg_temp.at_of(atm), gas, 'same ATM, now at the station');
  perform pg_temp.is((select status from places.place where id = atm), 'pending', 'and still to be checked by itself');

  -- 2 and 4. The other way round: the station is offered, and another bank's ATM beside the first is another place.
  perform pg_temp.is(pg_temp.hosts(18.2001, -77.2001, 'atm'), '03*', 'one fits');
  perform pg_temp.is((select count(*)::int from places.same_place(18.2, -77.2, 'atm', (select id from places.brand where slug = 'plk_two'))), 0, 'another bank is another place');
  perform pg_temp.is((select count(*)::int from places.same_place(18.2, -77.2, 'atm', (select id from places.brand where slug = 'plk_one'))), 1, 'the same bank may be the same one');
  perform pg_temp.is((select count(*)::int from places.same_place(18.2, -77.2, 'atm', null)), 1, 'no bank: ask');
  atm2 := pg_temp.add('04', 'atm', 18.2, -77.2, jsonb_build_object('at', gas, 'another', jsonb_build_array(atm)), 'plk_one');
  -- 8. Same bank, same spot, and somebody said it is another one.
  perform pg_temp.is((select count(*)::int from places.same_place(18.2, -77.2, 'atm', (select id from places.brand where slug = 'plk_one'), atm2)), 0, 'said to be another one');
  perform pg_temp.is((select count(*)::int from places.place_link where host_id = gas and state = 'confirmed'), 2, 'both are at the station');

  -- Saved twice: one link.
  link := places.save_link(atm2, gas, 'staff'); perform pg_temp.is(places.save_link(atm2, gas, 'staff'), link, 'the same answer twice');
  perform pg_temp.is((select count(*)::int from places.place_link where child_id = atm2), 1, 'and one link');

  -- A station far across the circle is offered but not filled in.
  perform pg_temp.is(pg_temp.hosts(18.2011, -77.20, 'atm'), '03', 'inside the circle, not close');
  perform pg_temp.is(pg_temp.hosts(18.205, -77.20, 'atm'), '', 'outside it');

  -- 5. A pharmacy in a supermarket in a hotel, added smallest first. They stack.
  drug := pg_temp.add('05', 'pharmacy', 18.30, -77.30);
  shop := pg_temp.add('06', 'supermarket', 18.3001, -77.30, jsonb_build_object('here', jsonb_build_array(drug)));
  perform pg_temp.is(pg_temp.hosts(18.3001, -77.30, 'supermarket'), '', 'a pharmacy is smaller, so it is never offered to a supermarket');
  hotel := pg_temp.add('07', 'hotel', 18.3002, -77.30);
  perform pg_temp.is(pg_temp.guests(18.3002, -77.30, 'hotel'), '06*,05', 'the pharmacy already has a place');
  perform pg_temp.is(pg_temp.hosts(18.30, -77.30, 'atm'), '05*,06*,07*', '7. several fit');
  perform places.save_link(shop, hotel, 'staff');
  perform pg_temp.is(pg_temp.at_of(drug) || pg_temp.at_of(shop), shop || hotel, 'one step each');

  -- 13. Never in a circle, itself, across kinds that can't, or into something closed.
  update places.place_type set can_be_at = true where slug = 'gas_station';
  perform pg_temp.refused(format('select places.save_link(%L, %L, %L)', hotel, drug, 'x'), '%is already at%', 'a circle');
  perform pg_temp.refused(format('select places.save_link(%L, %L, %L)', shop, shop, 'x'), '%itself%', 'itself');
  perform pg_temp.refused(format('select places.save_link(%L, %L, %L)', drug, atm, 'x'), '%ATM%', 'at an ATM');
  update places.place_type set can_be_at = false where slug = 'gas_station';
  perform pg_temp.refused(format('select places.save_link(%L, %L, %L)', gas, hotel, 'x'), '%always on its own%', 'a station inside a hotel');
  perform pg_temp.refused(format('select places.save_link(%L, %L, %L)', 'nobody', hotel, 'x'), '%gone%', 'nobody');
  perform pg_temp.refused(format('select places.save_link(%L, null, %L)', drug, 'x'), '%why%', 'ending without a reason');
  perform pg_temp.is(pg_temp.at_of(drug), shop, 'refused changes nothing');

  -- A form that can't be saved whole saves nothing.
  begin perform pg_temp.add('08', 'atm', 18.3, -77.3, jsonb_build_object('at', atm)); raise exception 'was allowed'; exception when sqlstate 'PT409' then null; end;
  perform pg_temp.is((select count(*)::int from places.place where id like '%7108'), 0, 'no half-added place');

  -- Moved, ended, and "not there": kept as history, not suggested again.
  perform places.save_link(drug, hotel, 'staff');
  perform pg_temp.is((select string_agg(state, ',' order by state) from places.place_link where child_id = drug), 'confirmed,ended', 'moved, and the old one is kept');
  perform places.save_link(drug, null, 'staff', 'It closed there');
  perform pg_temp.is(pg_temp.at_of(drug), null, 'on its own again');
  perform places.save_links(drug, jsonb_build_object('not_at', jsonb_build_array(shop)), 'staff', '');
  perform pg_temp.is(pg_temp.hosts(18.30, -77.30, 'pharmacy', drug), '07*', 'not suggested again');
  perform pg_temp.is(pg_temp.guests(18.3001, -77.30, 'supermarket', null, shop), '', 'nor from the other side');
  perform places.save_link(drug, shop, 'staff');
  perform pg_temp.is(pg_temp.at_of(drug), shop, 'staff can change their mind');
  -- Taken off the place it was at: that one is not asked about again.
  perform places.save_links(drug, jsonb_build_object('at', null, 'not_at', jsonb_build_array(shop)), 'staff', 'Moved out');
  perform pg_temp.is((select state from places.place_link where child_id = drug and host_id = shop order by created_at desc, state desc limit 1), 'rejected', 'taken off and not asked again');
  perform places.save_link(drug, shop, 'staff');

  -- 6. The station closes: the ATM stays, and the link too.
  update places.place set status = 'verified', pin_state = 'confirmed' where id in (gas, atm);
  update places.place set status = 'closed' where id = gas;
  perform pg_temp.is((select count(*)::int from places.public_place where id = atm), 1, 'the ATM is still on Roam Plug');
  perform pg_temp.is((select count(*)::int from places.public_place where id = gas), 0, 'the station is not');
  perform pg_temp.refused(format('select places.save_link(%L, %L, %L)', pg_temp.add('09', 'atm', 18.2, -77.2002), gas, 'x'), '%closed%', 'into a closed one');
  update places.place set status = 'verified' where id = gas;

  -- 9. A pin moved away: the link is kept, and Review asks once.
  perform pg_temp.is((select count(*)::int from places.links_apart() where child_id = atm), 0, 'nothing to ask');
  update places.place set lat = 18.21 where id = atm;
  perform pg_temp.is(pg_temp.at_of(atm), gas, 'the link is kept');
  perform pg_temp.is((select count(*)::int from places.links_apart() where child_id = atm), 1, 'still there?');
  perform pg_temp.is(places.place_links(atm) -> 'at' ->> 'moved', 'true', 'its page says so too');
  perform places.save_link(atm, gas, 'staff');
  perform pg_temp.is((select count(*)::int from places.links_apart() where child_id = atm), 0, 'answered yes');
  update places.place set lat = 18.2001 where id = atm;
  perform pg_temp.is((select count(*)::int from places.links_apart() where child_id = atm), 0, 'moved inside the circle: nothing to ask');

  -- 10. The station was on the list twice.
  gas2 := pg_temp.add('10', 'gas_station', 18.2003, -77.2003);
  perform places.not_at(atm, gas2, 'staff');
  perform places.merge_place(gas2, gas, 'Same station', 'staff');
  perform pg_temp.is(pg_temp.at_of(atm) || pg_temp.at_of(atm2), gas2 || gas2, 'its ATMs follow');
  perform pg_temp.is((select count(*)::int from places.place_link where gas in (child_id, host_id) and state <> 'ended'), 0, 'nothing open on the old one');
  perform pg_temp.is(jsonb_array_length(places.place_links(gas2) -> 'here'), 2, 'and are listed once each');
  -- The two ATMs were one: it is at the station once.
  perform places.merge_place(atm, atm2, 'One machine', 'staff');
  perform pg_temp.is((select count(*)::int from places.place_link where host_id = gas2 and state = 'confirmed'), 1, 'one link left');
  -- Two that are inside each other's line: no circle after.
  perform places.merge_place(hotel, drug, 'Wrongly added', 'staff');
  perform pg_temp.is(pg_temp.at_of(hotel), null, 'the hotel is not inside its own supermarket');
  perform pg_temp.is(pg_temp.at_of(shop), hotel, 'which is still at the hotel');
end $$;

-- Another country.
insert into geo.country (code, name, min_lat, max_lat, min_lng, max_lng, has_land_border) values ('ZY', 'Plk land', 40, 41, 40, 41, false) on conflict do nothing;
do $$
declare here text := pg_temp.add('20', 'hotel', 18.4, -77.4); away text := pg_temp.add('21', 'atm', 40.5, 40.5);
begin
  perform pg_temp.refused(format('select places.save_link(%L, %L, %L)', away, here, 'x'), '%different countries%', 'across countries');
end $$;

-- A stand in a transport centre already has its place.
do $$
declare stand text := pg_temp.add('30', 'taxi_stand', 18.5, -77.5); centre text := pg_temp.add('31', 'transport_centre', 18.5, -77.5); hotel text := pg_temp.add('32', 'hotel', 18.5, -77.5);
begin
  insert into geo.boundaries (pcode, admin_level, name, slug) values ('JM98000999', 3, 'Plk town', 'plk-town');
  insert into places.centre (key, place_id, town) values (gen_random_uuid(), centre, 'JM98000999');
  insert into places.stand_centre (stand_id, centre_id) values (stand, centre);
  perform pg_temp.refused(format('select places.save_link(%L, %L, %L)', stand, hotel, 'x'), '%transport centre%', 'a stand in a centre');
  perform pg_temp.is(places.place_links(stand) -> 'centre' ->> 'id', centre, 'its page shows the centre');
end $$;

-- A checked station: another brand across the road is not a copy; the same one still is, until staff say it isn't.
do $$
declare a text := pg_temp.add('40', 'gas_station', 18.45, -77.45, null, 'plk_one'); b text := pg_temp.add('41', 'gas_station', 18.4502, -77.45, null, 'plk_two');
begin
  perform pg_temp.is('No duplicate nearby' = any (places.station_verify_missing(a)), false, 'another brand');
  update places.place set brand_id = (select id from places.brand where slug = 'plk_one') where id = b;
  perform pg_temp.is('No duplicate nearby' = any (places.station_verify_missing(a)), true, 'the same brand');
  perform places.save_links(a, jsonb_build_object('another', jsonb_build_array(b)), 'x', '');
  perform pg_temp.is('No duplicate nearby' = any (places.station_verify_missing(a)), false, 'said to be two');
end $$;
rollback;
\echo places_links_checks: passed

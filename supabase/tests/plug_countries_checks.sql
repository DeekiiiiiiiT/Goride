-- Countries and each place's country, tried with a made-up second country. Test copy only; leaves nothing behind.
begin;
do $$
declare
  v_square geometry := st_multi(st_makeenvelope(10, 50, 12, 52, 4326));
  v_id uuid; r record; n integer; m integer;
  areas text[][] := array[['ZZ','0',null,'Testland'],['ZZ-NORTH','1','ZZ','North County'],['ZZ-N-7','2','ZZ-NORTH','Seven Town'],['ZZ-N-7-X','3','ZZ-N-7','Market Quarter']];
  a text[];
begin
  -- Jamaica is as it was, and only it is live.
  assert geo.country_at(18.0179, -76.8099) = 'JM', 'Kingston is in Jamaica';
  assert geo.country_at(0, 0) is null and geo.country_at(null, null) is null, 'the sea and no pin are nowhere';
  assert (select count(*) from places.place where country is null and lat between 17.6 and 18.6 and lng between -78.5 and -76.1) = 0, 'every Jamaican place has its country';
  assert (select count(*) from places.place) = (select count(*) from places.place_list_row), 'the list lost or doubled a place';

  -- A second country is one row and its areas. It has neighbours, so its box is wider than its land.
  insert into geo.country (code, name, min_lat, max_lat, min_lng, max_lng, currency, money_sign, time_zone, week_starts_on, area_name, area_name_plural, dial_code, phone_pattern, phone_example)
  values ('ZZ', 'Testland', 49, 53, 9, 13, 'EUR', '€', 'Europe/Berlin', 7, 'County', 'Counties', '49', '^1[0-9]{9,10}$', '1512 3456789');
  assert geo.country_at(51, 11) is null, 'with neighbours and no land loaded, nothing is in it yet';
  foreach a slice 1 in array areas loop
    insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug, status) values (a[1], a[2]::int, a[3], a[4], lower(a[1]), 'active');
    insert into geo.boundary_versions (pcode, version, geom, source, status) values (a[1], 1, v_square, 'test', 'published') returning id into v_id;
    update geo.boundaries set current_version_id = v_id where pcode = a[1];
  end loop;
  assert geo.country_at(51, 11) = 'ZZ', 'on its land';
  assert geo.country_at(51, 12.01) = 'ZZ', 'a pin just over the edge still counts';
  assert geo.country_at(51, 12.5) is null, 'inside the box but on a neighbour''s land';
  assert geo.first_area('ZZ-N-7-X') = 'ZZ-NORTH' and geo.first_area('nothing') is null, 'going up the areas';

  -- Whatever a caller sends, the pin decides.
  insert into places.place (place_type, name, lat, lng, status, country)
    select slug, 'ZZ test place', 51, 11, 'pending', 'JM' from places.place_type order by slug limit 1;
  select * into r from places.place where name = 'ZZ test place';
  assert r.country = 'ZZ' and r.parish = 'North County' and r.pcode = 'ZZ-NORTH', format('new place: %s %s %s', r.country, r.parish, r.pcode);
  update places.place set pcode = 'ZZ-N-7-X' where id = r.id;
  select * into r from places.place_list_row where name = 'ZZ test place';
  assert r.pcode1 = 'ZZ-NORTH' and r.town_name = 'Seven Town' and r.country = 'ZZ' and not r.outside_jamaica, 'the list shows its county and town';

  -- Moved to Jamaica, then out to sea.
  update places.place set lat = 18.0179, lng = -76.8099, country = 'ZZ' where name = 'ZZ test place';
  select * into r from places.place where name = 'ZZ test place';
  assert r.country = 'JM' and r.pcode is distinct from 'ZZ-N-7-X', 'the old area went with the move';
  update places.place set lat = 0, lng = 0 where name = 'ZZ test place';
  assert (select outside_jamaica from places.place_list_row where name = 'ZZ test place'), 'a pin in no country is marked';

  -- Bad packs are refused.
  begin update geo.country set time_zone = 'Mars/Base' where code = 'ZZ'; assert false, 'bad clock'; exception when invalid_parameter_value then null; end;
  begin update geo.country set phone_example = '12' where code = 'ZZ'; assert false, 'bad phone'; exception when raise_exception then null; end;

  -- Only the server can read it.
  assert not has_table_privilege('anon', 'geo.country', 'select') and not has_table_privilege('authenticated', 'geo.country', 'select');
  assert not has_function_privilege('anon', 'geo.country_at(double precision, double precision)', 'execute');
  assert not has_table_privilege('service_role', 'geo.country', 'delete');
  raise notice 'plug_countries_checks: all passed';
end $$;
rollback;

-- Things that are places of their own (docs/plans/places-architecture.md, steps 3 and 5; worked examples 1 to 6, 11, 12). Everything is rolled back.
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.refused(p_sql text, p_like text, p_label text) returns void language plpgsql as $$
begin begin execute p_sql; exception when others then if sqlstate <> 'PT409' or sqlerrm not like p_like then raise exception '%: % %', p_label, sqlstate, sqlerrm; end if; return; end; raise exception '%: was allowed', p_label; end $$;
create function pg_temp.near(p_types text, p_has text, p_must text default '{}') returns text language sql as $$
  select coalesce(string_agg(r ->> 'name', ',' order by r ->> 'name'), '') from jsonb_array_elements(places.plug_nearby('JM', 17.62, -76.1, p_types::text[], p_has::text[], p_must::text[], 5000)) r $$;
insert into places.place (id, place_type, name, lat, lng, status, pin_state, brand_id) select 'pok-gas', 'gas_station', 'Pok Texaco', 17.62, -76.1, 'verified', 'confirmed', (select id from places.brand where slug = 'texaco');
do $$
declare ncb text := (select id::text from places.brand where slug = 'ncb'); jn text := (select id::text from places.brand where slug = 'jn_bank'); a text := '00000000-0000-4000-9000-000000007201'; b text := '00000000-0000-4000-9000-000000007202'; page jsonb; t jsonb;
begin
  perform pg_temp.is((select count(*)::int from places.place_type where default_facilities && array(select slug from places.facility_type where own_type is not null)), 0, 'no kind comes with another place ticked');

  -- 11. Somebody ticked it on Roam Plug: staff see the question, nobody else sees the tick.
  insert into places.place_facility (place_id, facility_type, source) values ('pok-gas', 'atm', 'plug_proposal'), ('pok-gas', 'restroom', 'plug_proposal');
  perform pg_temp.is((select facility_types::text from places.public_place where id = 'pok-gas'), '{restroom}', 'never a tick');
  perform pg_temp.is(places.asked_here('pok-gas') -> 0 ->> 'label', 'ATM', 'asked');
  perform pg_temp.refused(format('select places.save_links(%L, %L, %L, %L)', 'pok-gas', jsonb_build_object('new', jsonb_build_array(jsonb_build_object('id', a, 'place_type', 'atm'))), 'x', ''), '%pick the bank%', '12. no bank');
  perform places.save_links('pok-gas', jsonb_build_object('new', jsonb_build_array(jsonb_build_object('id', a, 'place_type', 'atm', 'brand_id', ncb), jsonb_build_object('id', b, 'place_type', 'atm', 'brand_id', jn))), 'staff', '');
  perform places.save_links('pok-gas', jsonb_build_object('new', jsonb_build_array(jsonb_build_object('id', a, 'place_type', 'atm', 'brand_id', ncb))), 'staff', '');
  perform pg_temp.is((select string_agg(name || '/' || status, ',' order by name) from places.place where id in (a, b)), 'JN Bank ATM/verified,NCB ATM/verified', 'made once each, named, live like the place they are at');
  perform pg_temp.is(places.asked_here('pok-gas'), '[]'::jsonb, 'answered');
  perform pg_temp.is((select string_agg(distinct pin_state, ',') from places.place where id in (a, b)), 'unchecked', 'nobody has checked them yet');
  perform pg_temp.is(jsonb_array_length(places.plug_place('pok-gas') -> 'inside'), 2, 'on the station''s page too');

  -- A kind that starts asking for a brand doesn't lock the places checked before.
  insert into places.place (id, place_type, name, lat, lng, status, pin_state) values ('pok-food', 'restaurant', 'Pok Food', 17.7, -76.2, 'verified', 'confirmed');
  update places.place_type set needs_brand = true where slug = 'restaurant';
  perform places.save_register_update('pok-food', '{"phone": "876-555-0100"}', null, 'staff', 'Phone', null, null);
  perform pg_temp.is((select phone from places.place where id = 'pok-food'), '876-555-0100', 'the phone can still be put right');
  update places.place set status = 'pending' where id = 'pok-food';
  perform pg_temp.refused('update places.place set status = ''verified'' where id = ''pok-food''', 'Not ready%', 'but it can''t be checked again without one');
  update places.place_type set needs_brand = false where slug = 'restaurant'; delete from places.place where id = 'pok-food';

  -- 2 and 4. Checked: each once, and the station is not in the list.
  update places.place set pin_state = 'confirmed' where id in (a, b);
  perform pg_temp.is((select checked_at is not null from places.place where id = a), true, 'when the pin was checked');
  perform pg_temp.is(pg_temp.near('{atm}', '{atm}'), 'JN Bank ATM,NCB ATM', 'each ATM once');
  perform pg_temp.is(pg_temp.near('{gas_station}', '{fuel_pump}', '{atm}'), 'Pok Texaco', 'gas stations with an ATM');
  perform pg_temp.is(pg_temp.near('{gas_station}', '{fuel_pump}', '{atm,restroom}'), 'Pok Texaco', 'and a restroom');
  perform pg_temp.is(pg_temp.near('{gas_station}', '{fuel_pump}', '{atm,parking}'), '', 'but no parking');
  page := places.plug_place(a);
  perform pg_temp.is(page -> 'at' ->> 'name', 'Pok Texaco', 'at Texaco'); perform pg_temp.is(page ->> 'brand', 'NCB', 'its bank');
  page := places.plug_place('pok-gas');
  perform pg_temp.is(jsonb_array_length(page -> 'inside'), 2, 'also here'); perform pg_temp.is(page -> 'here', '["atm"]'::jsonb, 'what kinds'); perform pg_temp.is(page -> 'has', '["restroom"]'::jsonb, 'older phones never list both');

  -- 6. The station goes: the ATM stays, and says nothing about it.
  update places.place set status = 'closed' where id = 'pok-gas';
  perform pg_temp.is(places.plug_place(a) -> 'at', 'null'::jsonb, 'just NCB ATM');
  update places.place set status = 'verified' where id = 'pok-gas';

  -- 12. No bank: saved for later, never verified.
  insert into places.place (id, place_type, name, lat, lng) values ('pok-none', 'atm', 'ATM', 17.63, -76.1);
  perform pg_temp.refused($q$update places.place set status = 'verified' where id = 'pok-none'$q$, 'Not ready. Missing: Bank', 'no bank');
  perform pg_temp.refused(format('update places.place set brand_id = null where id = %L', a), '%Bank%', 'nor taken off a live one');

  -- A person's edit never wipes the question or puts the tick on.
  insert into places.place_facility (place_id, facility_type, source) values ('pok-gas', 'pharmacy', 'plug_proposal');
  perform places.save_place('pok-gas', '{}', '["parking","restaurant"]', null, 'x', 'x');
  perform pg_temp.is((select string_agg(facility_type, ',' order by facility_type) from places.place_facility where place_id = 'pok-gas'), 'parking,pharmacy', 'kept, and restaurant is not a tick');
  perform places.save_links('pok-gas', '{"no":["pharmacy"]}', 'x', ''); perform pg_temp.is(places.asked_here('pok-gas'), '[]'::jsonb, 'it isn''t here');
  -- An edit whose link is refused changes nothing.
  perform pg_temp.refused(format('select places.save_place(%L, %L, null, %L, %L, %L)', 'pok-gas', '{"name":"Half"}', '{"at":"pok-gas"}', 'x', 'x'), '%itself%', 'whole or not at all');
  perform pg_temp.is((select name from places.place where id = 'pok-gas'), 'Pok Texaco', 'not half saved');

  -- 5. A new kind with its own extra field, all from Categories.
  perform places.create_taxonomy('place_type', '{"slug":"pok_dock","label":"Boat dock","category_code":"","default_geofence_m":70,"needs_brand":true,"brand_label":"Owner","can_host":false,"plug_add":true,"attribute_schema":{"berths":"number"}}'::jsonb || jsonb_build_object('category_code', (select category_code from places.place_type where slug = 'beach')), 'A new kind', null);
  select x into t from jsonb_array_elements(places.taxonomy() -> 'placeTypes') x where x ->> 'slug' = 'pok_dock';
  perform pg_temp.is((t ->> 'brand_label') || (t ->> 'can_host') || (t ->> 'can_be_at') || (t ->> 'plug_add') || (t -> 'attribute_schema' ->> 'berths'), 'Ownerfalsetruetruenumber', 'every setting, both ways');
  perform places.save_taxonomy('place_type', 'pok_dock', '{"needs_brand":false,"brand_label":""}', 'Changed the kind', null);
  perform pg_temp.is((select needs_brand::text || coalesce(brand_label, '-') from places.place_type where slug = 'pok_dock'), 'false-', 'and changed');
end $$;
do $$ declare r record; begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'places' and p.proname in ('add_here', 'save_place', 'save_links', 'asked_here', 'plug_place', 'plug_nearby', 'plug_row', 'save_taxonomy', 'create_taxonomy') loop
    perform pg_temp.is(has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute'), false, 'public can run ' || r.proname); end loop; end $$;
rollback;
\echo places_own_kinds_checks: passed

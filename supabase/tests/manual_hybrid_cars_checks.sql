-- A hybrid's manual prints ガソリン beside its engine. Run on the test copy after
-- 20270101164818_printed_fuel_is_what_it_burns.sql. One transaction, rolled back: every fixture disappears.
begin;

create function pg_temp.check_that(p_ok boolean, p_label text) returns void language plpgsql as $fn$
begin
  if p_ok is not true then raise exception 'FAILED: %', p_label; end if;
  raise notice 'PASS: %', p_label;
end $fn$;

create function pg_temp.book(p_model text, p_powertrain text, p_engines text[], p_rows jsonb, p_status text default 'checked') returns uuid language plpgsql as $fn$
declare v uuid := gen_random_uuid();
begin
  insert into public.maintenance_manual (id, platform_id, title, file_key, file_sha256, make, model, market, engine_codes, type_codes, powertrain,
    doc_type, page_count, page_from, page_to, pages, year_from, month_from, status)
  values (v, (select id from public.vehicle_platform order by id limit 1), p_model || ' check book', 'hybrid-check/' || v, md5(v::text) || md5(random()::text),
    'HybridCheck', p_model, 'JP', p_engines, p_rows, p_powertrain, 'owners_manual', 300, 1, 300, array[1], 2020, 1, p_status);
  return v;
end $fn$;

create function pg_temp.car(p_model text, p_code text, p_engine text, p_type text, p_fuel_type text, p_category text, p_book uuid default null, p_year integer default 2020) returns uuid language plpgsql as $fn$
declare v uuid := gen_random_uuid();
begin
  insert into public.vehicle_catalog
  select (jsonb_populate_record(null::public.vehicle_catalog, to_jsonb(b) || jsonb_build_object(
    'id', v, 'make', 'HybridCheck', 'model', p_model, 'platform_id', null, 'engine_family_id', null, 'chassis_code', p_code, 'engine_code', p_engine,
    'engine_type', p_type, 'drivetrain', '2WD', 'transmission', 'eCVT', 'fuel_type', p_fuel_type, 'fuel_category', p_category,
    'powertrain', null, 'fuel', null, 'powertrain_status', null, 'market', 'JP', 'market_source', 'manual', 'market_evidence', 'check',
    'status', 'active', 'status_reason', null, 'merged_into_id', null, 'added_from_manual_id', p_book, 'full_model_code', null,
    'production_start_year', p_year, 'production_start_month', 1, 'production_end_year', null, 'production_end_month', null))).*
  from (select * from public.vehicle_catalog order by id limit 1) b;
  return v;
end $fn$;

do $$
declare
  v_row constant jsonb := '{"code":"ZAA10","engine":"2ZR-FXE","drive":"2WD","gearbox":null,"fuel":"ガソリン","page":9}';
  v_book uuid; v_car uuid; v public.vehicle_catalog%rowtype; n integer;
begin
  -- 1. The hybrid is there already: the row that prints petrol adds no second car.
  v_book := pg_temp.book('One', 'hev', array['2ZR-FXE'], jsonb_build_array(v_row));
  perform pg_temp.car('One', 'ZAA10', '2ZR-FXE', 'Hybrid', 'Hybrid(petrol)', 'Hybrid');
  select cars_added into n from public.mm_add_missing_cars_from_book(v_book);
  perform pg_temp.check_that(n = 0, 'a hybrid already in the catalogue is not added again as petrol');

  -- 2. A missing sister version is added as a hybrid its own book covers.
  update public.maintenance_manual set type_codes = jsonb_build_array(v_row, v_row || '{"code":"ZAA15","drive":"4WD"}') where id = v_book;
  select cars_added into n from public.mm_add_missing_cars_from_book(v_book);
  select * into v from public.vehicle_catalog where make = 'HybridCheck' and model = 'One' and chassis_code = 'ZAA15';
  perform pg_temp.check_that(n = 1 and v.powertrain = 'hev' and v.fuel_type = 'Hybrid(petrol)', 'a missing version of a hybrid is added as a hybrid');
  perform pg_temp.check_that(public.mm_manual_covers_car(v_book, v.id) is null, 'and its own book covers it');
  select cars_added into n from public.mm_add_missing_cars_from_book(v_book);
  perform pg_temp.check_that(n = 0, 'a second run adds nothing');

  -- 2b. A misread drive for a code and engine the catalogue has is not another car.
  update public.maintenance_manual set type_codes = jsonb_build_array(v_row || '{"drive":"4WD"}') where id = v_book;
  select cars_added into n from public.mm_add_missing_cars_from_book(v_book);
  perform pg_temp.check_that(n = 0, 'a misread drive adds no second car');

  -- 3. A plug-in book adds a plug-in, even when the same engine is known on a plain hybrid.
  v_book := pg_temp.book('Plug', 'phev', array['2ZR-FXE'], jsonb_build_array(v_row || '{"code":"ZAP10"}', v_row || '{"code":"ZAP15","drive":"4WD"}'));
  perform pg_temp.car('Plug', 'ZAP10', '2ZR-FXE', 'Plug-in Hybrid', 'Hybrid(petrol)', 'Hybrid');
  select cars_added into n from public.mm_add_missing_cars_from_book(v_book);
  select * into v from public.vehicle_catalog where make = 'HybridCheck' and model = 'Plug' and chassis_code = 'ZAP15';
  perform pg_temp.check_that(n = 1 and v.powertrain = 'phev', 'a plug-in book adds a plug-in hybrid');

  -- 4. One book for petrol and hybrid cars: each row keeps its own kind.
  v_book := pg_temp.book('Both', null, array['2ZR-FXE', '3ZR-FAE'], jsonb_build_array(
    v_row || '{"code":"ZRB80","engine":"3ZR-FAE"}', v_row || '{"code":"ZWB80"}', v_row || '{"code":"ZRB85","engine":"3ZR-FAE","drive":"4WD"}'));
  perform pg_temp.car('Both', 'ZRB80', '3ZR-FAE', 'Petrol', 'Petrol', 'Gas');
  select cars_added into n from public.mm_add_missing_cars_from_book(v_book);
  perform pg_temp.check_that(n = 2
    and (select powertrain from public.vehicle_catalog where make = 'HybridCheck' and model = 'Both' and chassis_code = 'ZWB80') = 'hev'
    and (select powertrain from public.vehicle_catalog where make = 'HybridCheck' and model = 'Both' and chassis_code = 'ZRB85') = 'ice',
    'a book for both adds the hybrid as hybrid and the petrol as petrol');

  -- 5. A petrol engine never takes a hybrid template's words.
  v_book := pg_temp.book('Rev', null, array['2ZR-FXE', '3ZR-FAE'], jsonb_build_array(v_row || '{"code":"ZRC80","engine":"3ZR-FAE"}'));
  perform pg_temp.car('Rev', 'ZWC80', '2ZR-FXE', 'Hybrid', 'Hybrid(petrol)', 'Hybrid');
  perform public.mm_add_missing_cars_from_book(v_book);
  perform pg_temp.check_that((select powertrain from public.vehicle_catalog where make = 'HybridCheck' and model = 'Rev' and chassis_code = 'ZRC80') = 'ice',
    'a petrol version built from a hybrid stays petrol');

  -- 6. An empty fuel on a hybrid is filled with the hybrid word.
  v_book := pg_temp.book('Fill', 'hev', array['2ZR-FXE'], jsonb_build_array(v_row || '{"code":"ZAF10"}'));
  v_car := pg_temp.car('Fill', 'ZAF10', '2ZR-FXE', 'Hybrid', null, null);
  perform public.mm_fill_car_fields_from_book(v_book);
  perform pg_temp.check_that((select powertrain from public.vehicle_catalog where id = v_car) = 'hev', 'an empty fuel on a hybrid is filled as hybrid');

  -- 7. Letter O for zero in the table: the book's own engine list decides; a real O stays.
  v_book := pg_temp.book('Oh', null, array['N04C-WA'], '[]'::jsonb);
  perform public.maintenance_manual_type_codes_save(v_book, 3, '[{"code":"XZO60","engine":"NO4C-WA","page":3},{"code":"XZO70","engine":"XO5D","page":3}]');
  perform pg_temp.check_that((select type_codes -> 0 ->> 'engine' = 'N04C-WA' and type_codes -> 1 ->> 'engine' = 'XO5D' from public.maintenance_manual where id = v_book),
    'NO4C-WA in a table is saved as the book''s N04C-WA');

  -- 8. A car stays in sight while the book it came from is read again; with that book gone it is hidden.
  perform pg_temp.book('Hide', 'hev', array['2ZR-FXE'], '[]'::jsonb);
  v_book := pg_temp.book('Hide', 'phev', array['2ZR-FXE'], '[]'::jsonb);
  v_car := pg_temp.car('Hide', 'ZAH10', '2ZR-FXE', 'Petrol', 'Petrol', 'Gas', v_book);
  update public.maintenance_manual set status = 'reading' where id = v_book;
  perform public.catalog_placeholder_pass('HybridCheck', true);
  perform pg_temp.check_that((select status from public.vehicle_catalog where id = v_car) = 'active', 'a car is not hidden while its book is read again');
  update public.maintenance_manual set status = 'rejected', reject_reason = 'not this car, check book' where id = v_book;
  perform public.catalog_placeholder_pass('HybridCheck', true);
  perform pg_temp.check_that((select status from public.vehicle_catalog where id = v_car) = 'retired', 'a car whose book was rejected is still hidden');

  -- 9. A corrected fuel sends the car back to its manuals.
  delete from public.maintenance_manual_car_match where vehicle_catalog_id = v_car;
  v_book := pg_temp.book('Again', 'hev', array['2ZR-FXE'], '[]'::jsonb);
  v_car := pg_temp.car('Again', 'ZAG10', '2ZR-FXE', 'Hybrid', 'Petrol', 'Gas', v_book);
  delete from public.maintenance_manual_car_match where vehicle_catalog_id = v_car;
  update public.vehicle_catalog set fuel_type = 'Hybrid(petrol)', fuel_category = 'Hybrid' where id = v_car;
  perform pg_temp.check_that(exists (select 1 from public.maintenance_manual_car_match where vehicle_catalog_id = v_car), 'a corrected fuel sends the car back to its manuals');
end $$;

rollback;

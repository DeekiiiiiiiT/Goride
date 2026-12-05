-- ============================================================================
-- BU-ENG-69 (Prado) — the Land Cruiser Prado cars the books' own 型式 tables print
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026 ~00:50 UTC):
--   * 12 Toyota "Land Cruiser Prado" books (JP), 535 values waiting for a car ("no proven market yet"), 0 approved.
--   * Catalogue: 3 cars, all with no market —
--       f93cd0c3 TRJ150W 2TR-FE 2.7 petrol 4WD 6AT (family 26027029 "TRJ150W"), start 2009
--       3620c6ee GDJ150W 1GD-FTV 2.8 diesel 4WD 6AT (family 9674c9f8 "GDJ150W"), start 2015
--       91055f4a KDJ150W 1KD-FTV 4WD 5AT (family d3eba36a) — no Prado book prints KDJ150W or 1KD-FTV: left as it is.
--   * No car carries GRJ150W / GRJ151W / GDJ151W. 0 audit rows like 'bu_eng_69_prado%'.
--
-- WHAT THE BOOKS PRINT (pdf.js + apps/admin/public/pdfjs-cmaps; PDF page, printed page in brackets):
--   型式 / エンジン / 駆動方式 table —
--     landcruiserprado_201110.pdf p.414 (412), _201308 p.374 (372):
--       TRJ150W 2TR-FE（2.7L ガソリン） 4WD / GRJ150W 1GR-FE（4.0L ガソリン） / GRJ151W   (one 4WD cell for all)
--     landcruiserprado_201506.pdf p.392 (390), _202008, LAND-CRUISER-PRADO_JP_M60U53_1_2208 p.491 (489):
--       TRJ150W 2TR-FE（2.7L ガソリン） 4WD / GDJ150W 1GD-FTV（2.8 L ディーゼル） / GDJ151W
--   Every book's fluid table prints オートマチックトランスミッション (no manual gearbox in any Prado book).
--   All twelve books are Japanese-market books (market JP on every book row).
--
-- WHAT THIS DOES:
--   1. The two existing cars get market JP (source 'manual', the page as evidence). Nothing else on them changes.
--   2. Adds GRJ150W + GRJ151W (1GR-FE 4.0 petrol, 4WD, automatic) to family TRJ150W, built from 2011-10 (the
--      earliest book that prints them), and GDJ151W (1GD-FTV 2.8 diesel, 4WD, automatic) to family GDJ150W, from
--      2015-06. Body / doors / seats copy the family's existing car (SUV, 5 doors); seats are left empty because the
--      books do not say which code is the 7-seat car. No end month: the books do not print one.
--   3. Queues the five Prado cars so the worker re-places the waiting values (within a minute).
-- ============================================================================

begin;

do $do$
declare
  v_trj uuid := 'f93cd0c3-9446-4479-afa8-88b5dacd65aa';
  v_gdj uuid := '3620c6ee-14ba-4621-a858-36775624df17';
  v_fam_trj uuid := '26027029-8458-46f3-8072-fc0976814d99';
  v_fam_gdj uuid := '9674c9f8-065d-4dba-9fc0-14d1195c4f38';
  v_eng_1gr uuid := '128ad6d2-8efa-4786-b127-255550bd582e';
  v_eng_1gd uuid := '2281ea73-c8d0-440f-bc45-9a9ac9f60ca1';
  v_eng_2tr uuid := '347eb9d7-fb6a-440f-ad2c-4378b14c0014';
  v_book_2011 uuid := '618ae283-4985-4cc1-9fa5-6de13007b348';  -- Prado 2012 owner's manual (landcruiserprado_201110.pdf)
  v_book_2016 uuid := '36a2b9b2-2848-40e7-b312-293fbdc81920';  -- Prado 2016 owner's manual (landcruiserprado_201506.pdf)

  v_car_grj150 uuid := gen_random_uuid();
  v_car_grj151 uuid := gen_random_uuid();
  v_car_gdj151 uuid := gen_random_uuid();
  v_cars uuid[];

  v_ev_old text := '型式 table: TRJ150W 2TR-FE（2.7L ガソリン） / GRJ150W 1GR-FE（4.0L ガソリン） / GRJ151W, 4WD（4 輪駆動） — printed in the "Toyota Land Cruiser Prado 2012" owner''s manual (JP), PDF p. 414 (printed p. 412); the 2013 book prints the same table (p. 374 / printed p. 372)';
  v_ev_new text := '型式 table: TRJ150W 2TR-FE（2.7L ガソリン） / GDJ150W 1GD-FTV（2.8 L ディーゼル） / GDJ151W, 4WD（4 輪駆動） — printed in the "Toyota Land Cruiser Prado 2016" owner''s manual (JP), PDF p. 392 (printed p. 390); every book to 2022 prints the same table (2022: p. 491 / printed p. 489)';

  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_prado%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 Prado audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog where upper(coalesce(chassis_code, '')) in ('GRJ150W', 'GRJ151W', 'GDJ151W');
  if v_n <> 0 then
    raise exception 'a car GRJ150W / GRJ151W / GDJ151W already exists (%): already applied, or the catalogue changed. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Land Cruiser Prado' and merged_into_id is null;
  if v_n <> 3 then
    raise exception 'the catalogue holds % Toyota Land Cruiser Prado cars, not the 3 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where (id = v_trj and platform_id = v_fam_trj and upper(chassis_code) = 'TRJ150W' and engine_family_id = v_eng_2tr)
     or (id = v_gdj and platform_id = v_fam_gdj and upper(chassis_code) = 'GDJ150W' and engine_family_id = v_eng_1gd);
  if v_n <> 2 then
    raise exception 'the two Prado cars are not the rows read on 2 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog where id in (v_trj, v_gdj) and market is not null;
  if v_n <> 0 then
    raise exception 'a Prado car already has a market (%): someone set it after 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.engine_family
  where (id = v_eng_1gr and upper(code) = '1GR-FE') or (id = v_eng_1gd and upper(code) = '1GD-FTV') or (id = v_eng_2tr and upper(code) = '2TR-FE');
  if v_n <> 3 then
    raise exception 'the engine families 1GR-FE / 1GD-FTV / 2TR-FE are not the rows this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual
  where make = 'Toyota' and model = 'Land Cruiser Prado' and market = 'JP';
  if v_n <> 12 then
    raise exception 'the Prado books are % JP rows, not the 12 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where (id = v_book_2011 and model_codes @> array['GRJ150W', 'GRJ151W'])
     or (id = v_book_2016 and model_codes @> array['GDJ150W', 'GDJ151W']);
  if v_n <> 2 then
    raise exception 'the 2012 / 2016 Prado books do not carry the codes this file relies on. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model = 'Land Cruiser Prado' and r.status = 'active';
  if v_n <> 0 then
    raise exception '% Prado value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- 1. The two existing cars: market JP from the books.
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_trj, v_gdj) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_prado_market_before', 'vehicle_catalog', v_row ->> 'id', v_row, null);
  end loop;
  update public.vehicle_catalog
     set market = 'JP', market_source = 'manual', market_set_at = now(),
         market_evidence = case when id = v_trj then v_ev_old else v_ev_new end,
         updated_at = now()
   where id in (v_trj, v_gdj);
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_trj, v_gdj) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_prado_market_set', 'vehicle_catalog', v_row ->> 'id', null, v_row);
  end loop;

  -- 2. The three cars the books print and the catalogue lacks.
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel, fuel_type, fuel_category, fuel_grade, drivetrain, transmission, body_type, doors, seating_capacity,
    vehicle_class, generation, powertrain, engine_configuration,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  ) values
  (v_car_grj150, 'Toyota', 'Land Cruiser Prado', 'GRJ150W', '1GR-FE', v_eng_1gr, null, 4.0,
   'petrol', 'Petrol', 'Gas', '87', '4WD', 'AT', 'SUV', 5, null,
   'car', '4th Gen', 'ice', null,
   2011, 10::smallint, null::integer, null::smallint,
   v_fam_trj, 'JP', 'manual', v_ev_old, now(), v_book_2011,
   'manual', 'active', now(), now()),
  (v_car_grj151, 'Toyota', 'Land Cruiser Prado', 'GRJ151W', '1GR-FE', v_eng_1gr, null, 4.0,
   'petrol', 'Petrol', 'Gas', '87', '4WD', 'AT', 'SUV', 5, null,
   'car', '4th Gen', 'ice', null,
   2011, 10::smallint, null::integer, null::smallint,
   v_fam_trj, 'JP', 'manual', v_ev_old, now(), v_book_2011,
   'manual', 'active', now(), now()),
  (v_car_gdj151, 'Toyota', 'Land Cruiser Prado', 'GDJ151W', '1GD-FTV', v_eng_1gd, 2754, 2.8,
   'diesel', 'Diesel', 'Diesel', 'Diesel', '4WD', 'AT', 'SUV', 5, null,
   'car', '4th Gen', 'ice', null,
   2015, 6::smallint, null::integer, null::smallint,
   v_fam_gdj, 'JP', 'manual', v_ev_new, now(), v_book_2016,
   'manual', 'active', now(), now());
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_car_grj150, v_car_grj151, v_car_gdj151) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_prado_car_created', 'vehicle_catalog', v_row ->> 'id', null, v_row);
  end loop;

  -- 3. Queue the five Prado cars.
  v_cars := array[v_trj, v_gdj, v_car_grj150, v_car_grj151, v_car_gdj151];
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c where c.id = any(v_cars)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_prado_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', cardinality(v_cars),
            'reason', 'BU-ENG-69: the Prado cars the books'' own 型式 tables print, and market JP from the books'));

  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Land Cruiser Prado' and merged_into_id is null and market = 'JP';
  if v_n <> 5 then
    raise exception 'after the change % Prado cars are JP, not 5 (KDJ150W stays without one). Nothing changed.', v_n;
  end if;
  raise notice 'BU-ENG-69 Prado: 2 cars set JP, 3 cars added, 5 queued.';
end
$do$;

commit;

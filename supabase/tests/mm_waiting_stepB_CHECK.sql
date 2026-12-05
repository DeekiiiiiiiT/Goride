-- ============================================================================
-- Step B — "cars first" (W-02, W-03, W-15) — CHECK.
-- Run on the GoRide project (csfllzzastacofsvcdsc) AFTER
-- supabase/migrations/20261205161712_mm_waiting_stepb_cars.sql is applied.
-- ONE transaction, ROLLED BACK at the end: no live value changes, and every
-- fixture book, car and value it makes disappears when it rolls back.
--
-- It prints PASS or FAIL for each item (the last result is the list):
--   B-1  W-03: a blank drive / gearbox / fuel type takes the book's own 型式 row
--        for the car whose model code it prints — stamped manual with the page,
--        never over an existing value, and never on a car the row does not name.
--   B-2  W-02 (the book's own 型式 table): a printed build the catalogue lacks
--        is added — code, engine, drive, gearbox, fuel, the book's years inside
--        the template's, its market, added_from_manual_id + added_from_page.
--        Nothing twice, nothing without a car of the book to build from, and no
--        value approved by the car pass.
--   B-3  W-02 (the book's words): 4WD, a manual gearbox and a page's engine size
--        each add their version; a version the book already has (2WD) adds nothing.
--   B-4  W-15: a book's claim on a car it does not cover is not a claim — it no
--        longer makes the car's own book "disagree" (cross_book); a claim between
--        two books that both cover the car still does.
--   B-5  W-15: the placement pass takes the uncovered car off the value with the
--        book's own reason in the note, keeps the covered car, and marks the other
--        book of the same market "to decide".
--   B-6  Claude R-B2: a 4WD word on a book whose cars have two engines adds nothing
--        (which engine is not proved). B-2 also checks R-B1: the template's
--        figures, trim code and confirmation are never copied.
--
-- Can-fail controls: every assertion is paired with a check of the OPPOSITE
-- answer, which must be false, so a check that would pass either way fails loudly.
-- The fixtures are books and cars of their own make and model, so nothing on live
-- answers for them.
-- ============================================================================

begin;

create temp table stepB_results (id text, status text, label text) on commit drop;

create or replace function pg_temp.mm_check(p_id text, p_ok boolean, p_label text)
returns void language plpgsql as $fn$
declare v_status text := case when p_ok is true then 'PASS' else 'FAIL' end;
begin
  insert into pg_temp.stepB_results (id, status, label) values (p_id, v_status, p_label);
  raise notice '% % — %', p_id, v_status, p_label;
end;
$fn$;

create or replace function pg_temp.mm_can_fail(p_opposite boolean, p_label text)
returns void language plpgsql as $fn$
begin
  if coalesce(p_opposite, false) then
    raise exception 'CHECK FAILED: the test "%" cannot fail - it passes on the opposite outcome too.', p_label;
  end if;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Fixtures: books and cars of their own make and model, so nothing on live answers for them
-- ---------------------------------------------------------------------------
create or replace function pg_temp.stepb_book(
  p_label text,
  p_from integer,
  p_to integer,
  p_model text default 'Step B Car',
  p_engine_codes text[] default null
) returns uuid language plpgsql as $fn$
declare
  v_base public.maintenance_manual%ROWTYPE;
  v_id uuid := gen_random_uuid();
begin
  select * into v_base
  from public.maintenance_manual m
  where m.status <> 'rejected' and coalesce(m.make, '') not like 'StepB%'
  order by m.id
  limit 1;
  if v_base.id is null then
    raise exception 'CHECK FAILED: no manual to copy a fixture book from';
  end if;
  insert into public.maintenance_manual
  select (jsonb_populate_record(null::public.maintenance_manual,
            to_jsonb(v_base) || jsonb_build_object(
              'id', v_id,
              'title', 'Step B check book ' || p_label || ' (fixture)',
              'file_key', 'stepB-check/' || v_id || '.pdf',
              'file_sha256', md5(random()::text) || md5(random()::text),
              'make', 'StepB Check',
              'model', p_model,
              'models', NULL,
              'market', 'JP',
              'model_codes', NULL,
              'engine_codes', CASE WHEN p_engine_codes IS NULL THEN NULL::jsonb ELSE to_jsonb(p_engine_codes) END,
              'type_codes', NULL,
              'page_engine_cc', NULL,
              'powertrain', NULL,
              'doc_type', 'owners_manual',
              'page_offset', 0,
              'page_count', 300,
              'year_from', p_from,
              'year_to', p_to,
              'month_from', 1,
              'month_to', 12,
              'printed_date', NULL,
              'uploaded_at', now() - interval '1 hour',
              'status', 'waiting_check',
              'checked_at', NULL,
              'checked_by', NULL))).*
  returning id into v_id;
  return v_id;
end;
$fn$;

create or replace function pg_temp.stepb_car(
  p_code text,
  p_engine text,
  p_drive text,
  p_gear text,
  p_fuel text,
  p_cc numeric,
  p_from integer,
  p_to integer,
  p_model text default 'Step B Car'
) returns uuid language plpgsql as $fn$
declare
  v_base public.vehicle_catalog%ROWTYPE;
  v_id uuid := gen_random_uuid();
begin
  select * into v_base
  from public.vehicle_catalog vc
  where vc.status = 'active' and vc.merged_into_id is null and coalesce(vc.make, '') not like 'StepB%'
  order by vc.id
  limit 1;
  if v_base.id is null then
    raise exception 'CHECK FAILED: no car to copy a fixture car from';
  end if;
  insert into public.vehicle_catalog
  select (jsonb_populate_record(null::public.vehicle_catalog,
            to_jsonb(v_base) || jsonb_build_object(
              'id', v_id,
              'make', 'StepB Check',
              'model', p_model,
              'platform_id', NULL,
              'chassis_code', p_code,
              'engine_code', p_engine,
              'engine_type', p_fuel,
              'drivetrain', p_drive,
              'transmission', p_gear,
              'fuel_type', p_fuel,
              'fuel_category', CASE WHEN p_fuel = 'Diesel' THEN 'Diesel' WHEN p_fuel = 'Petrol' THEN 'Gas' END,
              'fuel', CASE WHEN p_fuel = 'Diesel' THEN 'diesel' WHEN p_fuel = 'Petrol' THEN 'petrol' END,
              'engine_type_source', 'owner',
              'engine_type_evidence', NULL,
              'engine_type_set_at', NULL,
              'market', 'JP',
              'market_source', 'manual',
              'market_evidence', 'Step B check fixture',
              'market_set_by', NULL,
              'market_set_at', now(),
              'status', 'active',
              'merged_into_id', NULL,
              'added_from_manual_id', NULL,
              'added_from_page', NULL,
              'production_start_year', p_from,
              'production_start_month', 1,
              'production_end_year', p_to,
              'production_end_month', 12,
              'engine_displacement_cc', p_cc,
              'engine_displacement_l', CASE WHEN p_cc IS NULL THEN NULL ELSE round(p_cc / 1000.0, 1) END,
              'engine_oil_capacity_l', NULL,
              'coolant_capacity_l', NULL,
              'fuel_tank_capacity', NULL))).*
  returning id into v_id;
  return v_id;
end;
$fn$;

create or replace function pg_temp.stepb_row(
  p_book uuid,
  p_kind text,
  p_key text,
  p_value jsonb,
  p_cars uuid[],
  p_applies text default null,
  p_page integer default 10
) returns uuid language plpgsql as $fn$
declare v_id uuid;
begin
  insert into public.maintenance_manual_spec_row
    (manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids)
  values (p_book, p_kind, p_key, p_applies, p_value, p_page, 'draft', 'likely', p_cars)
  returning id into v_id;
  return v_id;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- B-1: W-03 — a blank drive / gearbox / fuel type from the book's own 型式 row
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepb_book('W-03', 2015, 2020);
  v_car uuid := pg_temp.stepb_car('ZZB-01', 'SB-ENG', NULL, NULL, NULL, 1339, 2016, 2020);
  v_kept uuid := pg_temp.stepb_car('ZZB-01', 'SB-ENG2', '2WD', 'AT', 'Petrol', 1339, 2016, 2020);
  v_other uuid := pg_temp.stepb_car('ZZB-02', 'SB-ENG', NULL, NULL, NULL, 1339, 2016, 2020);
  v_counts record;
  v_drive text;
  v_gear text;
  v_fuel text;
  v_drive_src text;
  v_gear_src text;
  v_fuel_src text;
  v_evidence text;
  v_audit integer;
begin
  update public.maintenance_manual
  set type_codes = '[{"code":"ZZB-01","engine":"SB-ENG","drive":"4WD","gearbox":"mt","fuel":"ディーゼル","page":12}]'::jsonb
  where id = v_book;

  select * into v_counts from public.mm_fill_car_fields_from_book(v_book, null);
  perform pg_temp.mm_check('B-1', v_counts.drivetrains = 1 and v_counts.gearboxes = 1 and v_counts.fuels = 1,
    'the row fills the one car it names (got ' || v_counts.drivetrains || ' drives, ' || v_counts.gearboxes || ' gearboxes, ' || v_counts.fuels || ' fuels)');
  perform pg_temp.mm_can_fail(v_counts.drivetrains = 0, 'B-1 filled');

  select vc.drivetrain, vc.transmission, vc.fuel_type, vc.drivetrain_source, vc.transmission_source,
         vc.fuel_type_source, vc.drivetrain_evidence
    into v_drive, v_gear, v_fuel, v_drive_src, v_gear_src, v_fuel_src, v_evidence
  from public.vehicle_catalog vc where vc.id = v_car;
  perform pg_temp.mm_check('B-1', v_drive = '4WD' and v_gear = 'MT' and v_fuel = 'Diesel',
    'the car takes the printed 4WD / MT / ディーゼル (got ' || coalesce(v_drive, 'null') || ' / ' || coalesce(v_gear, 'null') || ' / ' || coalesce(v_fuel, 'null') || ')');
  perform pg_temp.mm_can_fail(v_drive = '2WD', 'B-1 drive');
  perform pg_temp.mm_check('B-1', v_drive_src = 'manual' and v_gear_src = 'manual' and v_fuel_src = 'manual',
    'each field carries the same proof stamp as the engine-type fill');
  perform pg_temp.mm_can_fail(v_drive_src is null, 'B-1 stamp');
  perform pg_temp.mm_check('B-1', v_evidence like '%ZZB-01%' and v_evidence like '%PDF p. 12%',
    'the proof names the printed code and page (got ' || coalesce(v_evidence, 'null') || ')');

  select count(*) into v_audit from public.dominion_audit_log a
  where a.table_name = 'vehicle_catalog' and a.row_id = v_car::text
    and a.action in ('manual_drivetrain_from_book', 'manual_transmission_from_book', 'manual_fuel_type_from_book');
  perform pg_temp.mm_check('B-1', v_audit = 3, 'each filled field wrote its own history line (got ' || v_audit || ')');
  perform pg_temp.mm_can_fail(v_audit = 0, 'B-1 history');

  -- Never over an existing value, and never on a car the row does not name.
  select vc.drivetrain, vc.transmission, vc.fuel_type into v_drive, v_gear, v_fuel
  from public.vehicle_catalog vc where vc.id = v_kept;
  perform pg_temp.mm_check('B-1', v_drive = '2WD' and v_gear = 'AT' and v_fuel = 'Petrol',
    'a car whose fields are already set keeps them (got ' || coalesce(v_drive, 'null') || ' / ' || coalesce(v_gear, 'null') || ' / ' || coalesce(v_fuel, 'null') || ')');
  perform pg_temp.mm_can_fail(v_drive = '4WD', 'B-1 kept');
  select vc.drivetrain, vc.transmission, vc.fuel_type into v_drive, v_gear, v_fuel
  from public.vehicle_catalog vc where vc.id = v_other;
  perform pg_temp.mm_check('B-1', v_drive is null and v_gear is null and v_fuel is null,
    'a car the row does not name is untouched');
  perform pg_temp.mm_can_fail(v_drive is not null, 'B-1 other');

  select * into v_counts from public.mm_fill_car_fields_from_book(v_book, null);
  perform pg_temp.mm_check('B-1', v_counts.drivetrains = 0 and v_counts.gearboxes = 0 and v_counts.fuels = 0,
    'running it again fills nothing (idempotent)');
  perform pg_temp.mm_can_fail(v_counts.drivetrains > 0, 'B-1 idempotent');
end;
$do$;

-- ---------------------------------------------------------------------------
-- B-2: W-02 — a build the book's own 型式 table prints and the catalogue lacks
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepb_book('W-02 type row', 2016, 2019);
  v_tpl uuid := pg_temp.stepb_car('ZZB-09', 'SB-ENG', '2WD', 'AT', 'Petrol', 1339, 2015, 2020);
  v_none_book uuid := pg_temp.stepb_book('W-02 no template', 2016, 2019, 'Step B No Car');
  v_row uuid;
  v_counts record;
  v_car record;
  v_status text;
  v_reason text;
  v_run uuid;
  v_versions uuid[];
  v_queued integer;
begin
  v_row := pg_temp.stepb_row(v_book, 'fluid', 'engine_oil_capacity_l', '{"value":"3.6","unit":"L"}'::jsonb, ARRAY[]::uuid[]);
  update public.maintenance_manual
  set type_codes = '[{"code":"ZZB-11","engine":"SB-ENG","drive":"4WD","gearbox":"mt","fuel":"ガソリン","page":20}]'::jsonb
  where id = v_book;
  -- Claude R-B1: the template carries its own figures, trim code and owner confirmation; none may travel.
  update public.vehicle_catalog
  set fuel_tank_capacity = 42, engine_oil_capacity_l = 3.4, curb_weight_kg = 1100, trim_series = 'SB-TRIM',
      powertrain_status = 'confirmed'
  where id = v_tpl;

  select * into v_counts from public.mm_add_missing_cars_from_book(v_book, null);
  perform pg_temp.mm_check('B-2', v_counts.cars_added = 1,
    'the printed build is added (got ' || v_counts.cars_added || ')');
  perform pg_temp.mm_can_fail(v_counts.cars_added = 0, 'B-2 added');

  select vc.id, vc.chassis_code, vc.engine_code, vc.drivetrain, vc.transmission, vc.fuel_type,
         vc.production_start_year, vc.production_end_year, vc.market, vc.market_source,
         vc.market_evidence, vc.added_from_manual_id, vc.added_from_page
    into v_car
  from public.vehicle_catalog vc
  where vc.make = 'StepB Check' and vc.model = 'Step B Car' and vc.chassis_code = 'ZZB-11';

  perform pg_temp.mm_check('B-2', v_car.id is not null,
    'a car with the printed code now exists');
  perform pg_temp.mm_check('B-2', v_car.drivetrain = '4WD' and v_car.transmission = 'MT' and v_car.fuel_type = 'Petrol'
      and v_car.engine_code = 'SB-ENG',
    'it carries the printed engine, 4WD, MT and petrol (got ' || coalesce(v_car.engine_code, 'null') || ' / '
      || coalesce(v_car.drivetrain, 'null') || ' / ' || coalesce(v_car.transmission, 'null') || ' / ' || coalesce(v_car.fuel_type, 'null') || ')');
  perform pg_temp.mm_can_fail(v_car.drivetrain = '2WD', 'B-2 drive');
  perform pg_temp.mm_check('B-2', v_car.production_start_year = 2016 and v_car.production_end_year = 2019,
    'its years are the book''s years inside the template''s (got ' || coalesce(v_car.production_start_year::text, 'null') || '–' || coalesce(v_car.production_end_year::text, 'null') || ')');
  perform pg_temp.mm_can_fail(v_car.production_start_year = 2015, 'B-2 years');
  perform pg_temp.mm_check('B-2', v_car.market = 'JP' and v_car.market_source = 'manual'
      and v_car.added_from_manual_id = v_book and v_car.added_from_page = 20,
    'the book and the page are stamped on it (got page ' || coalesce(v_car.added_from_page::text, 'null') || ')');
  perform pg_temp.mm_can_fail(v_car.added_from_manual_id is null, 'B-2 stamp');
  perform pg_temp.mm_check('B-2', v_car.market_evidence like '%PDF p. 20%',
    'the plain-words evidence names the page (got ' || coalesce(v_car.market_evidence, 'null') || ')');

  -- Claude R-B1: nothing of the template's own figures or stamps is copied onto the new car.
  perform pg_temp.mm_check('B-2', not exists (
      select 1 from public.vehicle_catalog vc where vc.id = v_car.id
        and (vc.fuel_tank_capacity is not null or vc.engine_oil_capacity_l is not null or vc.curb_weight_kg is not null
             or vc.trim_series is not null or vc.powertrain_status = 'confirmed')),
    'the template''s figures, trim code and confirmation are not copied');
  perform pg_temp.mm_can_fail(exists (
      select 1 from public.vehicle_catalog vc where vc.id = v_car.id and vc.fuel_tank_capacity = 42), 'B-2 figures copied');

  select count(*) into v_queued from public.maintenance_manual_car_match q where q.vehicle_catalog_id = v_car.id;
  perform pg_temp.mm_check('B-2', v_queued = 1, 'the new car is queued so the book''s values are placed on it');
  perform pg_temp.mm_can_fail(v_queued = 0, 'B-2 queue');

  -- The car pass never approves anything: the value is still the book's draft, with no run.
  select s.status, s.approval_reason, s.approval_run_id, s.version_ids
    into v_status, v_reason, v_run, v_versions
  from public.maintenance_manual_spec_row s where s.id = v_row;
  perform pg_temp.mm_check('B-2', v_status = 'draft' and v_reason is null and v_run is null,
    'no value was approved by the car pass (got ' || coalesce(v_status, 'null') || ')');
  perform pg_temp.mm_can_fail(v_status = 'active', 'B-2 no approval');

  select * into v_counts from public.mm_add_missing_cars_from_book(v_book, null);
  perform pg_temp.mm_check('B-2', v_counts.cars_added = 0, 'the same build is never added twice (got ' || v_counts.cars_added || ')');
  perform pg_temp.mm_can_fail(v_counts.cars_added > 0, 'B-2 idempotent');

  -- No car of the book to build from: nothing is invented.
  select * into v_counts from public.mm_add_missing_cars_from_book(v_none_book, null);
  perform pg_temp.mm_check('B-2', v_counts.cars_added = 0 and v_counts.stopped is not null,
    'a book with no car of its own in the catalogue adds nothing (got ' || coalesce(v_counts.stopped, 'null') || ')');
  perform pg_temp.mm_can_fail(v_counts.cars_added > 0, 'B-2 no template');
end;
$do$;

-- ---------------------------------------------------------------------------
-- B-3: W-02 — the versions the book's words print, and the page's engine size
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepb_book('W-02 words', 2014, 2020, 'Step B Words');
  v_tpl uuid := pg_temp.stepb_car('ZZB-20', NULL, '2WD', 'CVT', 'Petrol', 1339, 2014, 2020);
  v_row_a uuid;
  v_row_b uuid;
  v_row_c uuid;
  v_row_d uuid;
  v_counts record;
  v_four_wd integer;
  v_manual integer;
  v_size integer;
  v_two_wd_page integer;
begin
  -- Its own model, so the cars of B-1 / B-2 (other engines) are not this book's family.
  update public.vehicle_catalog set model = 'Step B Words' where id = v_tpl;
  update public.maintenance_manual
  set page_engine_cc = '{"30":1496}'::jsonb
  where id = v_book;

  v_row_a := pg_temp.stepb_row(v_book, 'fluid', 'engine_oil_capacity_l', '{"value":"3.6"}'::jsonb, ARRAY[]::uuid[], null, 30);
  v_row_b := pg_temp.stepb_row(v_book, 'fluid', 'coolant_capacity_l', '{"value":"5.0"}'::jsonb, ARRAY[]::uuid[], '4WD', 10);
  v_row_c := pg_temp.stepb_row(v_book, 'fluid', 'brake_fluid', '{"value":"DOT3"}'::jsonb, ARRAY[]::uuid[], 'Manual transmission', 11);
  v_row_d := pg_temp.stepb_row(v_book, 'fluid', 'engine_oil_grade', '{"value":"0W-20"}'::jsonb, ARRAY[]::uuid[], '2WD', 12);

  select * into v_counts from public.mm_add_missing_cars_from_book(v_book, null, 8);
  perform pg_temp.mm_check('B-3', v_counts.cars_added = 3,
    '4WD, the manual gearbox and the page''s 1,496 cc each add one version; 2WD adds nothing (got ' || v_counts.cars_added || ')');
  perform pg_temp.mm_can_fail(v_counts.cars_added = 4, 'B-3 count');

  select count(*) into v_four_wd from public.vehicle_catalog vc
  where vc.make = 'StepB Check' and vc.model = 'Step B Words' and vc.added_from_manual_id = v_book
    and vc.drivetrain = '4WD' and vc.added_from_page = 10;
  perform pg_temp.mm_check('B-3', v_four_wd = 1, 'the 4WD value added a 4WD version (got ' || v_four_wd || ')');
  perform pg_temp.mm_can_fail(v_four_wd = 0, 'B-3 4WD');

  select count(*) into v_manual from public.vehicle_catalog vc
  where vc.make = 'StepB Check' and vc.model = 'Step B Words' and vc.added_from_manual_id = v_book
    and vc.transmission = 'MT' and vc.added_from_page = 11;
  perform pg_temp.mm_check('B-3', v_manual = 1, 'the manual-gearbox value added an MT version (got ' || v_manual || ')');
  perform pg_temp.mm_can_fail(v_manual = 0, 'B-3 manual');

  select count(*) into v_size from public.vehicle_catalog vc
  where vc.make = 'StepB Check' and vc.model = 'Step B Words' and vc.added_from_manual_id = v_book
    and vc.engine_displacement_cc = 1496 and vc.added_from_page = 30;
  perform pg_temp.mm_check('B-3', v_size = 1, 'the specifications page''s 1,496 cc added its version (got ' || v_size || ')');
  perform pg_temp.mm_can_fail(v_size = 0, 'B-3 size');

  select count(*) into v_two_wd_page from public.vehicle_catalog vc
  where vc.make = 'StepB Check' and vc.model = 'Step B Words' and vc.added_from_manual_id = v_book
    and vc.added_from_page = 12;
  perform pg_temp.mm_check('B-3', v_two_wd_page = 0,
    'a 2WD value the catalogue already has adds nothing (got ' || v_two_wd_page || ')');
  perform pg_temp.mm_can_fail(v_two_wd_page > 0, 'B-3 2WD');

  select * into v_counts from public.mm_add_missing_cars_from_book(v_book, null, 8);
  perform pg_temp.mm_check('B-3', v_counts.cars_added = 0, 'running it again adds nothing (got ' || v_counts.cars_added || ')');
  perform pg_temp.mm_can_fail(v_counts.cars_added > 0, 'B-3 idempotent');
end;
$do$;

-- ---------------------------------------------------------------------------
-- B-6: Claude R-B2 — a 4WD word on a book whose cars have TWO engines proves no engine: nothing is added
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepb_book('W-02 two engines', 2014, 2020, 'Step B Two Engines');
  v_a uuid;
  v_b uuid;
  v_counts record;
begin
  v_a := pg_temp.stepb_car('ZZB-60', 'SB-ENG', '2WD', 'CVT', 'Petrol', 1339, 2014, 2020);
  v_b := pg_temp.stepb_car('ZZB-61', 'SB-ENG2', '2WD', 'CVT', 'Petrol', 1496, 2014, 2020);
  update public.vehicle_catalog set model = 'Step B Two Engines' where id in (v_a, v_b);
  perform pg_temp.stepb_row(v_book, 'fluid', 'coolant_capacity_l', '{"value":"5.0"}'::jsonb, ARRAY[]::uuid[], '4WD', 10);

  select * into v_counts from public.mm_add_missing_cars_from_book(v_book, null, 8);
  perform pg_temp.mm_check('B-6', v_counts.cars_added = 0,
    'a 4WD word with two engines in the family adds no car (got ' || v_counts.cars_added || ')');
  perform pg_temp.mm_can_fail(v_counts.cars_added > 0, 'B-6 guessed engine');
end;
$do$;

-- ---------------------------------------------------------------------------
-- B-4: W-15 — a claim only counts for a car its own book covers
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book_old uuid := pg_temp.stepb_book('W-15 older', 2018, 2020);
  v_book_new uuid := pg_temp.stepb_book('W-15 newer', 2026, 2030);
  v_book_a uuid := pg_temp.stepb_book('W-15 clash a', 2020, 2026);
  v_book_b uuid := pg_temp.stepb_book('W-15 clash b', 2020, 2026);
  v_car_old uuid := pg_temp.stepb_car('ZZB-31', 'SB-ENG', '2WD', 'AT', 'Petrol', 1500, 2019, 2019);
  v_car_shared uuid := pg_temp.stepb_car('ZZB-32', 'SB-ENG', '2WD', 'AT', 'Petrol', 1500, 2020, 2020);
  v_row_old uuid;
  v_row_new uuid;
  v_row_a uuid;
  v_row_b uuid;
  v_code text;
  v_verdict text;
begin
  -- The 2026 book's value is ticked on a 2019 car its dates do not cover. That is not a claim there.
  v_row_old := pg_temp.stepb_row(v_book_old, 'fluid', 'engine_oil_capacity_l', '{"value":"4.2"}'::jsonb, ARRAY[v_car_old]);
  v_row_new := pg_temp.stepb_row(v_book_new, 'fluid', 'engine_oil_capacity_l', '{"value":"4.8"}'::jsonb, ARRAY[v_car_old]);

  select c.code, c.verdict into v_code, v_verdict
  from public.mm_decide_classify(v_book_old, v_row_old, null, null) c;
  perform pg_temp.mm_check('B-4', v_code is distinct from 'cross_book',
    'a claim from a book that does not cover the car is not a disagreement (got ' || coalesce(v_code, 'null') || ')');
  perform pg_temp.mm_can_fail(v_code = 'cross_book', 'B-4 uncovered claim');

  -- The control: two books that BOTH cover the car still disagree.
  v_row_a := pg_temp.stepb_row(v_book_a, 'fluid', 'coolant_capacity_l', '{"value":"5.1"}'::jsonb, ARRAY[v_car_shared]);
  v_row_b := pg_temp.stepb_row(v_book_b, 'fluid', 'coolant_capacity_l', '{"value":"6.0"}'::jsonb, ARRAY[v_car_shared]);
  select c.code into v_code from public.mm_decide_classify(v_book_a, v_row_a, null, null) c;
  perform pg_temp.mm_check('B-4', v_code = 'cross_book',
    'two books that both cover the car still disagree (got ' || coalesce(v_code, 'null') || ')');
  perform pg_temp.mm_can_fail(v_code is distinct from 'cross_book', 'B-4 real clash');
end;
$do$;

-- ---------------------------------------------------------------------------
-- B-5: W-15 — the placement pass takes the uncovered car off with the book's own reason
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book_old uuid := pg_temp.stepb_book('W-15 untick old', 2018, 2020);
  v_book_new uuid := pg_temp.stepb_book('W-15 untick new', 2026, 2030);
  v_car_old uuid := pg_temp.stepb_car('ZZB-41', 'SB-ENG', '2WD', 'AT', 'Petrol', 1500, 2019, 2019);
  v_car_new uuid := pg_temp.stepb_car('ZZB-42', 'SB-ENG', '2WD', 'AT', 'Petrol', 1500, 2026, 2026);
  v_row_old uuid;
  v_row uuid;
  v_left integer;
  v_versions uuid[];
  v_note text;
  v_todo integer;
  v_again integer;
begin
  v_row_old := pg_temp.stepb_row(v_book_old, 'fluid', 'engine_oil_capacity_l', '{"value":"4.2"}'::jsonb, ARRAY[v_car_old]);
  v_row := pg_temp.stepb_row(v_book_new, 'fluid', 'engine_oil_capacity_l', '{"value":"4.8"}'::jsonb, ARRAY[v_car_old, v_car_new]);

  select private.mm_untick_uncovered_cars(v_book_new) into v_left;
  select s.version_ids, s.draft_note into v_versions, v_note
  from public.maintenance_manual_spec_row s where s.id = v_row;

  perform pg_temp.mm_check('B-5', v_left = 1, 'the one uncovered car link is taken off (got ' || v_left || ')');
  perform pg_temp.mm_can_fail(v_left = 0, 'B-5 untick');
  perform pg_temp.mm_check('B-5', v_versions = ARRAY[v_car_new],
    'the covered car stays and the uncovered one is gone (got ' || coalesce(array_length(v_versions, 1), 0) || ' car(s))');
  perform pg_temp.mm_can_fail(v_versions @> ARRAY[v_car_old], 'B-5 kept');
  perform pg_temp.mm_check('B-5', v_note like '%Left off%' and v_note like '%built outside the book''s dates%'
      and v_note like '%StepB Check%',
    'the note names the car and the book''s own reason (got ' || coalesce(v_note, 'null') || ')');
  perform pg_temp.mm_can_fail(v_note like '%2026%', 'B-5 note');

  select count(*) into v_todo from public.mm_decide_book_todo t where t.manual_id = v_book_old;
  perform pg_temp.mm_check('B-5', v_todo = 1, 'the other book of the same market is marked "to decide" (got ' || v_todo || ')');
  perform pg_temp.mm_can_fail(v_todo = 0, 'B-5 todo');

  select private.mm_untick_uncovered_cars(v_book_new) into v_again;
  perform pg_temp.mm_check('B-5', v_again = 0, 'nothing is taken off twice (got ' || v_again || ')');
  perform pg_temp.mm_can_fail(v_again > 0, 'B-5 idempotent');

  -- The other book's own value on its own car is untouched.
  select s.version_ids into v_versions from public.maintenance_manual_spec_row s where s.id = v_row_old;
  perform pg_temp.mm_check('B-5', v_versions = ARRAY[v_car_old],
    'the other book''s value keeps its own car');
end;
$do$;

-- ---------------------------------------------------------------------------
-- The result: the whole check fails if any item failed.
-- ---------------------------------------------------------------------------
do $do$
declare v_failed text;
begin
  select string_agg(r.id, ', ' order by r.id) into v_failed
  from pg_temp.stepB_results r where r.status = 'FAIL';
  perform set_config('stepB.failed', coalesce(v_failed, ''), false);
  if v_failed is not null then
    raise exception 'STEP B CHECK FAILED: % (each item was printed above)', v_failed;
  end if;
end;
$do$;

rollback;

select case
         when current_setting('stepB.failed', true) is null then 'STEP B CHECK DID NOT RUN (an error stopped it: read the messages above)'
         when current_setting('stepB.failed', true) = '' then 'STEP B CHECK PASSED (B-1 .. B-6)'
         else 'STEP B CHECK FAILED: ' || current_setting('stepB.failed', true)
       end as result;

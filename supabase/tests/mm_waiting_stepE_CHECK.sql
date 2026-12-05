-- ============================================================================
-- Step E (E-1 / E-2) — each book's version page read once, and the values nobody can settle — CHECK.
-- Run AFTER supabase/migrations/20261205180408_mm_waiting_stepe_versions.sql is applied.
-- ONE transaction, ROLLED BACK at the end: no live value changes, and every fixture book, car and value it makes
-- disappears when it rolls back.
--
-- It prints PASS or FAIL for each item (the last result is the list):
--   E-1 save    the version rows a page printed are saved ON THE BOOK with their own page (20 and 21), through the one
--               save function the pass uses, and never all on one page.
--   E-1 stamp   the stamp is what stops a re-read: a book with no version table is offered to the pass once, stamped
--               with 0 rows, and never offered again. A book that already holds version rows is never offered either.
--   E-1 4WD     a book whose version table lists EVERY version (2WD + 2WD + 4WD, each row with its own engine and
--               size) gets the 4WD car added with THAT row's engine, size, chassis type, gearbox and page — this is
--               D-5 working on a book the pass has just filled.
--   E-1 none    a book that prints no version table adds nothing (Step B's R-B2 still holds), and its own stamp says
--               it printed none.
--   E-2         the "Hard to read" list is the decide step's own answer: a value whose every read differs is listed
--               with all three answers, and a value a read agreed with is never listed.
--
-- Can-fail controls: every assertion is paired with a check of the OPPOSITE answer, which must be false, so a check
-- that would pass either way fails loudly. The fixtures are books, cars and values of their own make and model, so
-- nothing on live answers for them, and the last block refuses to print PASSED unless every check ran.
-- ============================================================================

begin;

create temp table stepE_results (id text, status text, label text) on commit drop;

create or replace function pg_temp.mm_check(p_id text, p_ok boolean, p_label text)
returns void language plpgsql as $fn$
declare v_status text := case when p_ok is true then 'PASS' else 'FAIL' end;
begin
  insert into pg_temp.stepE_results (id, status, label) values (p_id, v_status, p_label);
  raise notice '% % - %', p_id, v_status, p_label;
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
-- Fixtures: books, cars and values of their own make and model.
-- A fixture book COPIES a real manual row and overrides only the facts a check needs, so every required column stays.
-- The new Step E columns are cleared on the copy: a fixture book has never been looked at for its version page.
-- ---------------------------------------------------------------------------
create or replace function pg_temp.stepe_book(
  p_label text,
  p_model text,
  p_from integer default 2015,
  p_to integer default 2020,
  p_engine_codes text[] default null
) returns uuid language plpgsql as $fn$
declare
  v_base public.maintenance_manual%ROWTYPE;
  v_id uuid := gen_random_uuid();
begin
  select * into v_base
  from public.maintenance_manual m
  where m.status <> 'rejected' and coalesce(m.make, '') not like 'StepE%'
  order by m.id
  limit 1;
  if v_base.id is null then
    raise exception 'CHECK FAILED: no manual to copy a fixture book from';
  end if;
  insert into public.maintenance_manual
  select (jsonb_populate_record(null::public.maintenance_manual,
            to_jsonb(v_base) || jsonb_build_object(
              'id', v_id,
              'title', 'Step E check book ' || p_label || ' (fixture)',
              'file_key', 'stepE-check/' || v_id || '.pdf',
              'file_sha256', md5(random()::text) || md5(random()::text),
              'make', 'StepE Check',
              'model', p_model,
              'models', NULL,
              'market', 'JP',
              'model_codes', NULL,
              'engine_codes', CASE WHEN p_engine_codes IS NULL THEN NULL::jsonb ELSE to_jsonb(p_engine_codes) END,
              'type_codes', NULL,
              'version_rows_checked_at', NULL,
              'version_rows_found', NULL,
              'identified', NULL,
              'page_engine_cc', NULL,
              'powertrain', NULL,
              'doc_type', 'owners_manual',
              'page_offset', 0,
              'page_count', 300 + (abs(hashtext(p_label)) % 500),
              'pages', ARRAY[20, 21, 30, 40],
              'page_from', 20,
              'page_to', 40,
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

create or replace function pg_temp.stepe_car(
  p_code text,
  p_engine text,
  p_drive text,
  p_gear text,
  p_fuel text,
  p_cc numeric,
  p_model text
) returns uuid language plpgsql as $fn$
declare
  v_base public.vehicle_catalog%ROWTYPE;
  v_id uuid := gen_random_uuid();
begin
  select * into v_base
  from public.vehicle_catalog vc
  where vc.status = 'active' and vc.merged_into_id is null and coalesce(vc.make, '') not like 'StepE%'
  order by vc.id
  limit 1;
  if v_base.id is null then
    raise exception 'CHECK FAILED: no car to copy a fixture car from';
  end if;
  insert into public.vehicle_catalog
  select (jsonb_populate_record(null::public.vehicle_catalog,
            to_jsonb(v_base) || jsonb_build_object(
              'id', v_id,
              'make', 'StepE Check',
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
              'market_evidence', 'Step E check fixture',
              'market_set_by', NULL,
              'market_set_at', now(),
              'status', 'active',
              'merged_into_id', NULL,
              'added_from_manual_id', NULL,
              'added_from_page', NULL,
              'production_start_year', 2016,
              'production_start_month', 1,
              'production_end_year', 2020,
              'production_end_month', 12,
              'engine_displacement_cc', p_cc,
              'engine_displacement_l', CASE WHEN p_cc IS NULL THEN NULL ELSE round(p_cc / 1000.0, 1) END,
              'engine_oil_capacity_l', NULL,
              'coolant_capacity_l', NULL,
              'fuel_tank_capacity', NULL,
              'tire_size', NULL,
              'front_tire_size', NULL,
              'rear_tire_size', NULL))).*
  returning id into v_id;
  return v_id;
end;
$fn$;

create or replace function pg_temp.stepe_row(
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
-- E-1: the rows a version page printed are saved WITH their own page
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepe_book('E-1 save', 'Step E Save', 2015, 2020, ARRAY['1NZ-FE']);
  v_added integer;
  v_kept integer;
  v_four integer;
  v_pages integer[];
  v_same_page boolean;
begin
  -- One page 20 printed the 2WD rows; the same table continued on page 21 with the 4WD row. Each row keeps ITS page.
  select rows_added, rows_kept into v_added, v_kept
  from public.mm_version_rows_save(v_book, 20, jsonb_build_array(
    jsonb_build_object('code', 'ZZE-10', 'engine', '1NZ-FE', 'engine_cc', 1496, 'drive', '2WD', 'gearbox', 'at', 'fuel', 'ガソリン', 'page', 20),
    jsonb_build_object('code', 'ZZE-11', 'engine', '1NZ-FE', 'engine_cc', 1496, 'drive', '2WD', 'gearbox', 'cvt', 'fuel', 'ガソリン', 'page', 20),
    jsonb_build_object('code', 'ZZE-12', 'engine', '1NZ-FE', 'engine_cc', 1496, 'drive', '4WD', 'gearbox', 'mt', 'fuel', 'ガソリン', 'page', 21)));

  perform pg_temp.mm_check('E-1', v_added = 3 and v_kept = 3,
    'the three printed version rows are saved on the book (added ' || coalesce(v_added, -1) || ', kept ' || coalesce(v_kept, -1) || ')');
  perform pg_temp.mm_can_fail(v_added <> 3, 'E-1 save rows');

  select (t ->> 'page')::integer into v_four
  from public.maintenance_manual m, jsonb_array_elements(m.type_codes) t
  where m.id = v_book and t ->> 'code' = 'ZZE-12';

  select array_agg(DISTINCT (t ->> 'page')::integer ORDER BY (t ->> 'page')::integer) into v_pages
  from public.maintenance_manual m, jsonb_array_elements(m.type_codes) t
  where m.id = v_book;
  select count(DISTINCT (t ->> 'page')) = 1 into v_same_page
  from public.maintenance_manual m, jsonb_array_elements(m.type_codes) t
  where m.id = v_book;

  perform pg_temp.mm_check('E-1', v_four = 21 and v_pages = ARRAY[20, 21],
    'each version row keeps the page IT was printed on, never the page argument (4WD row page ' || coalesce(v_four, -1) || ', pages ' || coalesce(v_pages::text, 'null') || ')');
  perform pg_temp.mm_can_fail(v_same_page, 'E-1 rows keep their own page');
end;
$do$;

-- ---------------------------------------------------------------------------
-- E-1: the pages a book already marks as its specification pages
-- ---------------------------------------------------------------------------
-- A scanned book has no text layer, so the pass finds its version page from the facts the browser saved at upload.
-- Only real pages of the BOOK are kept: a page the answer suggested for another reason is not a specification page.
do $do$
declare
  v_pages integer[];
  v_wrong integer[];
begin
  v_pages := private.mm_spec_pages_of_book(
    jsonb_build_object(
      'facts', jsonb_build_object('specs_pages', jsonb_build_object('value', jsonb_build_array(240, 241, 999))),
      'answer', jsonb_build_object('pages', jsonb_build_array(
        jsonb_build_object('pdf_page', 12, 'reason', 'Specifications'),
        jsonb_build_object('pdf_page', 30, 'reason', 'Contents')))),
    300);
  v_wrong := private.mm_spec_pages_of_book(
    jsonb_build_object(
      'facts', jsonb_build_object('specs_pages', jsonb_build_object('value', jsonb_build_array(240))),
      'answer', jsonb_build_object('pages', jsonb_build_array(jsonb_build_object('pdf_page', 30, 'reason', 'Contents')))),
    300);

  perform pg_temp.mm_check('E-1', v_pages = ARRAY[12, 240, 241],
    'the pages a book marks as specification pages are found, and a page outside the book is dropped (got ' || coalesce(v_pages::text, 'null') || ')');
  perform pg_temp.mm_can_fail(v_pages = ARRAY[12, 30, 240, 241], 'E-1 spec pages');
  perform pg_temp.mm_check('E-1', v_wrong = ARRAY[240],
    'a page suggested for another reason is never a specification page (got ' || coalesce(v_wrong::text, 'null') || ')');
  perform pg_temp.mm_can_fail(v_wrong = ARRAY[30, 240], 'E-1 spec pages reason');
end;
$do$;

-- ---------------------------------------------------------------------------
-- E-1: the stamp stops a re-read
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepe_book('E-1 stamp', 'Step E Stamp');
  v_book_rows uuid := pg_temp.stepe_book('E-1 held', 'Step E Held');
  v_before integer;
  v_after integer;
  v_held integer;
  v_at timestamptz;
  v_kept integer;
  v_found integer;
begin
  -- Nothing read yet: the pass is offered this book.
  select count(*)::integer into v_before from public.mm_version_books_to_check(5, NULL, NULL, v_book);
  perform pg_temp.mm_check('E-1', v_before = 1,
    'a book with no version rows and no stamp is offered to the pass (offered ' || coalesce(v_before, -1) || ')');
  perform pg_temp.mm_can_fail(v_before = 0, 'E-1 book offered');

  -- The book printed no version table: the pass stamps it with 0 rows and never looks again.
  select checked_at, rows_kept into v_at, v_kept from public.mm_version_rows_checked(v_book, 0);
  select count(*)::integer into v_after from public.mm_version_books_to_check(5, NULL, NULL, v_book);
  select m.version_rows_found into v_found from public.maintenance_manual m where m.id = v_book;

  perform pg_temp.mm_check('E-1', v_after = 0 and v_at IS NOT NULL and v_found = 0,
    'the stamp stops the re-read: a book that printed none is never offered again, and says it found 0 (offered ' || coalesce(v_after, -1) || ')');
  perform pg_temp.mm_can_fail(v_after = 1, 'E-1 stamp stops a re-read');

  -- A book that already holds version rows has nothing to read: no stamp needed, never offered.
  perform public.mm_version_rows_save(v_book_rows, 20,
    jsonb_build_array(jsonb_build_object('code', 'ZZE-13', 'engine', '1NZ-FE', 'drive', '2WD', 'page', 20)));
  select count(*)::integer into v_held from public.mm_version_books_to_check(5, NULL, NULL, v_book_rows);
  perform pg_temp.mm_check('E-1', v_held = 0,
    'a book that already holds version rows is never offered (offered ' || coalesce(v_held, -1) || ')');
  perform pg_temp.mm_can_fail(v_held = 1, 'E-1 book with rows not offered');
end;
$do$;

-- ---------------------------------------------------------------------------
-- E-1: a book listing EVERY version gets its 4WD car with THAT row's engine
-- ---------------------------------------------------------------------------
do $do$
declare
  v_model text := 'Step E Version';
  v_book uuid := pg_temp.stepe_book('E-1 4WD', v_model, 2015, 2020, ARRAY['1NZ-FE', '2ZR-FAE']);
  v_car_a uuid := pg_temp.stepe_car('ZZE-20', '1NZ-FE', '2WD', 'AT', 'Petrol', 1500, v_model);
  v_car_b uuid := pg_temp.stepe_car('ZZE-21', '2ZR-FAE', '2WD', 'AT', 'Petrol', 1800, v_model);
  v_row uuid;
  v_added integer;
  v_new public.vehicle_catalog%ROWTYPE;
begin
  -- A real book lists EVERY version, not only the one a value waits for: both 2WD engines, then the 4WD manual one.
  perform public.mm_version_rows_save(v_book, 21, jsonb_build_array(
    jsonb_build_object('code', 'ZZE-20', 'engine', '1NZ-FE', 'engine_cc', 1496, 'drive', '2WD', 'gearbox', 'at', 'fuel', 'ガソリン', 'page', 21),
    jsonb_build_object('code', 'ZZE-21', 'engine', '2ZR-FAE', 'engine_cc', 1797, 'drive', '2WD', 'gearbox', 'at', 'fuel', 'ガソリン', 'page', 21),
    jsonb_build_object('code', 'ZZE-22', 'engine', '1NZ-FE', 'engine_cc', 1496, 'drive', '4WD', 'gearbox', 'mt', 'fuel', 'ガソリン', 'page', 21)));

  -- A value the book prints only for the 4WD version: no car covers it, so it waits.
  v_row := pg_temp.stepe_row(v_book, 'fluid', 'coolant_capacity_l', '{"value":"4.6","unit":"L"}'::jsonb, ARRAY[]::uuid[], '4WD', 21);

  select cars_added into v_added from public.mm_add_missing_cars_from_book(v_book, NULL, 8);
  select * into v_new from public.vehicle_catalog vc
  where vc.added_from_manual_id = v_book and vc.drivetrain = '4WD'
  order by vc.added_from_page, vc.id
  limit 1;

  perform pg_temp.mm_check('E-1',
    v_added >= 1 and v_new.id IS NOT NULL and v_new.engine_code = '1NZ-FE'
      and v_new.chassis_code = 'ZZE-22' and v_new.transmission = 'MT'
      and v_new.added_from_page = 21 and v_new.engine_displacement_cc = 1496,
    'the 4WD version is added with the SAME printed row''s engine, size, chassis type, gearbox and page (added ' || coalesce(v_added, 0) || ')');
  perform pg_temp.mm_can_fail(v_new.id IS NULL OR v_new.engine_code IS DISTINCT FROM '1NZ-FE'
    OR v_new.engine_displacement_cc IS DISTINCT FROM 1496, 'E-1 4WD row engine');
end;
$do$;

-- ---------------------------------------------------------------------------
-- E-1: a book that prints no version table adds nothing
-- ---------------------------------------------------------------------------
do $do$
declare
  v_model text := 'Step E None';
  v_book uuid := pg_temp.stepe_book('E-1 none', v_model);
  v_car_a uuid := pg_temp.stepe_car('ZZE-30', '1NZ-FE', '2WD', 'AT', 'Petrol', 1500, v_model);
  v_car_b uuid := pg_temp.stepe_car('ZZE-31', '2ZR-FAE', '2WD', 'AT', 'Petrol', 1800, v_model);
  v_row uuid;
  v_rows integer;
  v_added integer;
  v_found integer;
begin
  -- The page was read and printed no version table: 0 rows saved, and the stamp says so.
  select rows_added into v_rows from public.mm_version_rows_save(v_book, 30, '[]'::jsonb);
  perform public.mm_version_rows_checked(v_book, 0);
  select m.version_rows_found into v_found from public.maintenance_manual m where m.id = v_book;

  -- Two cars of two engines: R-B2 says a drive word alone proves no engine, so nothing is added.
  v_row := pg_temp.stepe_row(v_book, 'fluid', 'coolant_capacity_l', '{"value":"4.6","unit":"L"}'::jsonb, ARRAY[]::uuid[], '4WD', 30);
  select cars_added into v_added from public.mm_add_missing_cars_from_book(v_book, NULL, 8);

  perform pg_temp.mm_check('E-1', v_rows = 0 and v_found = 0 and v_added = 0,
    'a book with no version table saves 0 rows, says so, and adds no car (rows ' || coalesce(v_rows, -1) || ', added ' || coalesce(v_added, -1) || ')');
  perform pg_temp.mm_can_fail(v_added > 0, 'E-1 no table adds nothing');
end;
$do$;

-- ---------------------------------------------------------------------------
-- E-2 (W-14): the "Hard to read" list is the decide step's own answer
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepe_book('E-2', 'Step E Hard');
  v_car uuid := pg_temp.stepe_car('ZZE-40', '1NZ-FE', '2WD', 'AT', 'Petrol', 1500, 'Step E Hard');
  v_bad uuid;
  v_ok uuid;
  v_listed integer;
  v_listed_ok integer;
  v_second text;
  v_third text;
begin
  -- Every read printed something else: this is the value only a person can settle.
  v_bad := pg_temp.stepe_row(v_book, 'fluid', 'coolant_capacity_l', '{"value":"4.2","unit":"L"}'::jsonb, ARRAY[v_car], NULL, 40);
  perform public.mm_second_read_save(v_bad, 'gemini', '4.0', 'L', false);
  perform public.mm_third_read_save(v_bad, 'deepseek', '3.8', 'L', false);

  -- A value the third read printed the same figure for: two of three reads agree, so it is proved, not hard to read.
  v_ok := pg_temp.stepe_row(v_book, 'fluid', 'washer_capacity_l', '{"value":"1.0","unit":"L"}'::jsonb, ARRAY[v_car], NULL, 40);
  perform public.mm_second_read_save(v_ok, 'gemini', null, null, false);
  perform public.mm_third_read_save(v_ok, 'deepseek', '1.0', 'L', true);

  select count(*)::integer into v_listed from public.mm_hard_to_read(400) h where h.spec_row_id = v_bad;
  select count(*)::integer into v_listed_ok from public.mm_hard_to_read(400) h where h.spec_row_id = v_ok;
  select h.second_read ->> 'value', h.third_read ->> 'value' into v_second, v_third
  from public.mm_hard_to_read(400) h where h.spec_row_id = v_bad;

  perform pg_temp.mm_check('E-2', v_listed = 1 and v_second = '4.0' and v_third = '3.8',
    'a value every read disagrees on is listed with all three answers (listed ' || coalesce(v_listed, -1) || ', second ' || coalesce(v_second, 'null') || ', third ' || coalesce(v_third, 'null') || ')');
  perform pg_temp.mm_can_fail(v_listed = 0, 'E-2 disagreeing value listed');

  perform pg_temp.mm_check('E-2', v_listed_ok = 0,
    'a value a read agreed with is proved, so it is never on the hard-to-read list (listed ' || coalesce(v_listed_ok, -1) || ')');
  perform pg_temp.mm_can_fail(v_listed_ok = 1, 'E-2 agreed value not listed');
end;
$do$;

-- ---------------------------------------------------------------------------
-- The result: every check must have run, and none may have failed.
-- ---------------------------------------------------------------------------
do $do$
declare
  v_failed text;
  v_ran integer;
begin
  select count(*)::integer into v_ran from pg_temp.stepE_results;
  select string_agg(r.id, ', ' order by r.id) into v_failed
  from pg_temp.stepE_results r where r.status = 'FAIL';
  perform set_config('stepE.failed', coalesce(v_failed, ''), false);
  perform set_config('stepE.ran', v_ran::text, false);
  if v_failed is not null then
    raise exception 'STEP E CHECK FAILED: % (each item was printed above)', v_failed;
  end if;
  if v_ran <> 11 then
    raise exception 'STEP E CHECK DID NOT RUN: 11 checks were expected, % ran', v_ran;
  end if;
end;
$do$;

rollback;

select case
         when current_setting('stepE.failed', true) is null then 'STEP E CHECK DID NOT RUN (an error stopped it: read the messages above)'
         when current_setting('stepE.failed', true) = '' then 'STEP E CHECK PASSED (E-1 save, spec pages, stamp, 4WD, none; E-2 list)'
         else 'STEP E CHECK FAILED: ' || current_setting('stepE.failed', true)
       end as result;

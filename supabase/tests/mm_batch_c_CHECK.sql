-- ============================================================================
-- Batch C1 + C2 — the book's model-code words on the cars, and wrong-frame figures off them — CHECK.
-- Run AFTER docs/manuals_batch_c1_LIVE_apply.sql and docs/manuals_batch_c2_LIVE_apply.sql are applied.
-- ONE transaction, ROLLED BACK at the end: no live value changes.
--
--   C1 rows    one code printed twice with the same words is kept once; short / long / super long stay three rows.
--   C1 words   each car gets the words its own code's row prints (super long frame on the 120 only).
--   C1 blanks  a blank drive is filled from the row; an owner-set one is never touched.
--   C2 off     a short-frame figure on the super-long car is taken off (it reaches the remover).
--   C2 keep    "Long frame / super long frame" stays on the super-long car and leaves the short-frame one.
-- Every check is paired with its opposite, which must be false.
-- ============================================================================

begin;

create temp table batchc_results (id text, status text, label text) on commit drop;

create or replace function pg_temp.mm_check(p_id text, p_ok boolean, p_label text)
returns void language plpgsql as $fn$
declare v_status text := case when p_ok is true then 'PASS' else 'FAIL' end;
begin
  insert into pg_temp.batchc_results (id, status, label) values (p_id, v_status, p_label);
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
  where m.status <> 'rejected' and coalesce(m.make, '') not like 'BatchC%'
  order by m.id
  limit 1;
  if v_base.id is null then
    raise exception 'CHECK FAILED: no manual to copy a fixture book from';
  end if;
  insert into public.maintenance_manual
  select (jsonb_populate_record(null::public.maintenance_manual,
            to_jsonb(v_base) || jsonb_build_object(
              'id', v_id,
              'title', 'Batch C check book ' || p_label || ' (fixture)',
              'file_key', 'batchc-check/' || v_id || '.pdf',
              'file_sha256', md5(random()::text) || md5(random()::text),
              'make', 'BatchC Check',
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
  where vc.status = 'active' and vc.merged_into_id is null and coalesce(vc.make, '') not like 'BatchC%'
  order by vc.id
  limit 1;
  if v_base.id is null then
    raise exception 'CHECK FAILED: no car to copy a fixture car from';
  end if;
  insert into public.vehicle_catalog
  select (jsonb_populate_record(null::public.vehicle_catalog,
            to_jsonb(v_base) || jsonb_build_object(
              'id', v_id,
              'make', 'BatchC Check',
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
              'market_evidence', 'Batch C check fixture',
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

create or replace function pg_temp.reaches_remover(p_spec uuid, p_car uuid) returns boolean language plpgsql as $fn$
begin
  perform public.mm_book_words_wrong_car_remove(p_spec, p_car);
  return false;
exception when others then
  -- The fixture value has no approval line, so the remover refuses: reaching it IS the "take it off" answer.
  return sqlerrm like 'no approval line%';
end;
$fn$;

do $do$
declare
  v_book uuid;
  c100 uuid; c110 uuid; c120 uuid;
  v_added integer;
  v_short uuid; v_both uuid;
begin
  v_book := pg_temp.stepe_book('C', 'Coasterx', 2016, 2020, ARRAY['3GD-FTV']);
  c100 := pg_temp.stepe_car('ZZB100', '3GD-FTV', NULL, 'AT', 'Diesel', 4000, 'Coasterx');
  c110 := pg_temp.stepe_car('ZZB110', '3GD-FTV', NULL, 'AT', 'Diesel', 4000, 'Coasterx');
  c120 := pg_temp.stepe_car('ZZB120', '3GD-FTV', NULL, 'AT', 'Diesel', 4000, 'Coasterx');
  update public.vehicle_catalog set drivetrain_source = 'owner' where id = c110;

  v_added := public.maintenance_manual_type_codes_save(v_book, 384, jsonb_build_array(
    jsonb_build_object('code', 'ZZB100', 'engine', '3GD-FTV', 'drive', '2WD', 'gearbox', 'at', 'body', jsonb_build_array('bus', 'short frame')),
    jsonb_build_object('code', 'ZZB100', 'engine', '3GD-FTV', 'drive', '2WD', 'gearbox', 'at', 'body', jsonb_build_array('short frame', 'bus')),
    jsonb_build_object('code', 'ZZB110', 'engine', '3GD-FTV', 'drive', '2WD', 'gearbox', 'at', 'body', jsonb_build_array('bus', 'long frame')),
    jsonb_build_object('code', 'ZZB120', 'engine', '3GD-FTV', 'drive', '2WD', 'gearbox', 'at', 'body', jsonb_build_array('bus', 'super long frame'))));
  perform pg_temp.mm_can_fail(v_added = 4, 'C1 rows');
  perform pg_temp.mm_check('C1 rows', v_added = 3, 'the same printed row twice is kept once; three frames stay three rows');

  perform pg_temp.mm_can_fail((select 'super long frame' = any (book_details) from public.vehicle_catalog where id = c100), 'C1 words');
  perform pg_temp.mm_check('C1 words',
    (select book_details = array['bus', 'super long frame'] and book_details_manual_id = v_book and book_details_page = 384
     from public.vehicle_catalog where id = c120),
    'the super-long car carries its own row''s words, with the book and page');

  perform pg_temp.mm_can_fail((select drivetrain is not null from public.vehicle_catalog where id = c110), 'C1 blanks');
  perform pg_temp.mm_check('C1 blanks',
    (select drivetrain = '2WD' and drivetrain_source = 'book' from public.vehicle_catalog where id = c100),
    'a blank drive is filled from the book row; the owner-set one stays');

  v_short := pg_temp.stepe_row(v_book, 'fluid', 'coolant_capacity_l', '{"value":"17.9","unit":"L"}'::jsonb,
    array[c100, c110, c120], 'Short frame vehicle, with heater, standard vehicle', 380);
  v_both := pg_temp.stepe_row(v_book, 'fluid', 'coolant_capacity_l', '{"value":"23.6","unit":"L"}'::jsonb,
    array[c100, c110, c120], 'Long frame / super long frame, preschool bus', 380);
  update public.maintenance_manual_spec_row set status = 'active' where id in (v_short, v_both);

  perform pg_temp.mm_can_fail(pg_temp.reaches_remover(v_short, c100), 'C2 off');
  perform pg_temp.mm_check('C2 off', pg_temp.reaches_remover(v_short, c120),
    'the short-frame figure on the super-long car goes to the remover');

  perform pg_temp.mm_can_fail(pg_temp.reaches_remover(v_both, c120), 'C2 keep');
  perform pg_temp.mm_check('C2 keep', pg_temp.reaches_remover(v_both, c100),
    '"Long frame / super long frame" stays on the super-long car and leaves the short-frame one');
end;
$do$;

do $do$
declare
  v_failed text;
  v_ran integer;
begin
  select count(*)::integer into v_ran from pg_temp.batchc_results;
  select string_agg(r.id, ', ' order by r.id) into v_failed from pg_temp.batchc_results r where r.status = 'FAIL';
  perform set_config('batchc.failed', coalesce(v_failed, ''), false);
  if v_failed is not null then
    raise exception 'BATCH C CHECK FAILED: %', v_failed;
  end if;
  if v_ran <> 5 then
    raise exception 'BATCH C CHECK DID NOT RUN: 5 checks were expected, % ran', v_ran;
  end if;
end;
$do$;

rollback;

select case
         when current_setting('batchc.failed', true) is null then 'BATCH C CHECK DID NOT RUN (read the messages above)'
         when current_setting('batchc.failed', true) = '' then 'BATCH C CHECK PASSED (C1 rows, words, blanks; C2 off, keep)'
         else 'BATCH C CHECK FAILED: ' || current_setting('batchc.failed', true)
       end as result;

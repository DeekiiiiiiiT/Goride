-- ============================================================================
-- Step D — reading, the third read, the same fluid two ways, and words that are not versions — CHECK.
-- Run AFTER supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql is applied.
-- ONE transaction, ROLLED BACK at the end: no live value changes, and every fixture book, car and value it makes
-- disappears when it rolls back.
--
-- It prints PASS or FAIL for each item (the last result is the list):
--   D-2  the second read compares the same item only: a saved answer with NO value is "not found", so the value asks
--        for its third read instead of being counted as a disagreement.
--   D-3  the third read decides: agreeing with the row's own value approves it (test "third_read"); a third answer
--        that differs leaves the value waiting with the stored third answer; two readers that found nothing wait.
--   D-4  a fluid whose two readings name the same type + product code is ONE value: the saved agreeing answer approves
--        it; a saved disagreement still waits. (The type+code normaliser itself is the edge's secondReadMatch, tested
--        beside it; this check proves the database honours its answer and never re-checks the spelling.)
--   D-5  the book's version rows keep the engine size the SAME printed row names; the car adder adds a 4WD / manual
--        version with that row's engine even when the book covers several engines (R-B2 lifted only by the row); with
--        no version row, R-B2 still adds nothing.
--   D-6  a tyre size is never a car condition (on a tyre row its own size is not a condition; on another row it is the
--        label), "including X L reserve tank" moves into the value's note, and "at change" stays a label — the same
--        paced re-key pass fixes the waiting rows.
--
-- Can-fail controls: every assertion is paired with a check of the OPPOSITE answer, which must be false, so a check
-- that would pass either way fails loudly. The fixtures are books, cars and values of their own make and model, so
-- nothing on live answers for them, and the last block refuses to print PASSED unless every check ran.
-- ============================================================================

begin;

create temp table stepD_results (id text, status text, label text) on commit drop;

create or replace function pg_temp.mm_check(p_id text, p_ok boolean, p_label text)
returns void language plpgsql as $fn$
declare v_status text := case when p_ok is true then 'PASS' else 'FAIL' end;
begin
  insert into pg_temp.stepD_results (id, status, label) values (p_id, v_status, p_label);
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
-- A fixture book COPIES a real manual row and only overrides the facts a check needs, so every required column stays.
-- ---------------------------------------------------------------------------
create or replace function pg_temp.stepd_book(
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
  where m.status <> 'rejected' and coalesce(m.make, '') not like 'StepD%'
  order by m.id
  limit 1;
  if v_base.id is null then
    raise exception 'CHECK FAILED: no manual to copy a fixture book from';
  end if;
  insert into public.maintenance_manual
  select (jsonb_populate_record(null::public.maintenance_manual,
            to_jsonb(v_base) || jsonb_build_object(
              'id', v_id,
              'title', 'Step D check book ' || p_label || ' (fixture)',
              'file_key', 'stepD-check/' || v_id || '.pdf',
              'file_sha256', md5(random()::text) || md5(random()::text),
              'make', 'StepD Check',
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
              'page_count', 300 + (abs(hashtext(p_label)) % 500),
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

create or replace function pg_temp.stepd_car(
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
  where vc.status = 'active' and vc.merged_into_id is null and coalesce(vc.make, '') not like 'StepD%'
  order by vc.id
  limit 1;
  if v_base.id is null then
    raise exception 'CHECK FAILED: no car to copy a fixture car from';
  end if;
  insert into public.vehicle_catalog
  select (jsonb_populate_record(null::public.vehicle_catalog,
            to_jsonb(v_base) || jsonb_build_object(
              'id', v_id,
              'make', 'StepD Check',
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
              'market_evidence', 'Step D check fixture',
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

create or replace function pg_temp.stepd_row(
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

create or replace function pg_temp.stepd_verdict(p_spec uuid)
returns record language plpgsql as $fn$
declare c record;
begin
  select * into c from public.mm_decide_classify(null, p_spec, null, null);
  return c;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- D-2: a reader that printed no row is "not found", so the value asks for its third read
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepd_book('D-2', 'Step D Read');
  v_car uuid := pg_temp.stepd_car('ZZD-01', '1NZ-FE', '2WD', 'AT', 'Petrol', 1500, 'Step D Read');
  v_row uuid;
  c record;
begin
  v_row := pg_temp.stepd_row(v_book, 'fluid', 'coolant_capacity_l', '{"value":"4.6","unit":"L"}'::jsonb, ARRAY[v_car]);
  -- The other reader printed no row for this item: found = false, value empty.
  perform public.mm_second_read_save(v_row, 'gemini', null, null, false);
  c := pg_temp.stepd_verdict(v_row);

  perform pg_temp.mm_check('D-2', c.verdict = 'third_read' and c.code = 'needs_third_read',
    'a reader that printed no row asks for the third read (got ' || coalesce(c.verdict, 'null') || ' / ' || coalesce(c.code, 'null') || ')');
  perform pg_temp.mm_can_fail(c.code = 'second_read_disagrees', 'D-2 not found');

  perform pg_temp.mm_check('D-2', (select s.second_read ->> 'value' from public.maintenance_manual_spec_row s where s.id = v_row) is null,
    'the saved second answer says "not found" (no value)');
  perform pg_temp.mm_can_fail((select coalesce(s.second_read ->> 'value', '') <> '' from public.maintenance_manual_spec_row s where s.id = v_row), 'D-2 saved not found');
end;
$do$;

-- ---------------------------------------------------------------------------
-- D-3: the third read decides by majority (2 of 3 agreeing reads prove the value)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepd_book('D-3', 'Step D Third');
  v_car uuid := pg_temp.stepd_car('ZZD-02', '1NZ-FE', '2WD', 'AT', 'Petrol', 1500, 'Step D Third');
  v_a uuid;
  v_b uuid;
  v_c uuid;
  c record;
begin
  -- The second reader found nothing; the third read printed this row's value.
  v_a := pg_temp.stepd_row(v_book, 'fluid', 'coolant_capacity_l', '{"value":"4.6","unit":"L"}'::jsonb, ARRAY[v_car]);
  perform public.mm_second_read_save(v_a, 'gemini', null, null, false);
  perform public.mm_third_read_save(v_a, 'deepseek', '4.6', 'L', true);
  c := pg_temp.stepd_verdict(v_a);
  perform pg_temp.mm_check('D-3', c.verdict = 'approve' and c.test = 'third_read',
    'the third read agreeing proves the value (got ' || coalesce(c.verdict, 'null') || ' / ' || coalesce(c.test, 'null') || ')');
  perform pg_temp.mm_can_fail(c.verdict = 'wait', 'D-3 third read approves');

  -- All three reads differ: the value waits, and the third answer stays on the row.
  v_b := pg_temp.stepd_row(v_book, 'fluid', 'engine_oil_capacity_l', '{"value":"4.2","unit":"L"}'::jsonb, ARRAY[v_car]);
  perform public.mm_second_read_save(v_b, 'gemini', '4.0', 'L', false);
  perform public.mm_third_read_save(v_b, 'deepseek', '3.8', 'L', false);
  c := pg_temp.stepd_verdict(v_b);
  perform pg_temp.mm_check('D-3', c.verdict = 'wait' and c.code = 'second_read_disagrees',
    'all three reads differing waits for a person (got ' || coalesce(c.verdict, 'null') || ' / ' || coalesce(c.code, 'null') || ')');
  perform pg_temp.mm_can_fail(c.verdict = 'approve', 'D-3 all differ');
  perform pg_temp.mm_check('D-3', (select s.third_read ->> 'value' from public.maintenance_manual_spec_row s where s.id = v_b) = '3.8',
    'the third answer is kept on the row for the screen');
  perform pg_temp.mm_can_fail((select coalesce(s.third_read ->> 'value', '') = '' from public.maintenance_manual_spec_row s where s.id = v_b), 'D-3 third answer kept');

  -- Two readers found nothing: the value waits for a person.
  v_c := pg_temp.stepd_row(v_book, 'fluid', 'washer_capacity_l', '{"value":"1.0","unit":"L"}'::jsonb, ARRAY[v_car]);
  perform public.mm_second_read_save(v_c, 'gemini', null, null, false);
  perform public.mm_third_read_save(v_c, 'deepseek', null, null, false);
  c := pg_temp.stepd_verdict(v_c);
  perform pg_temp.mm_check('D-3', c.verdict = 'wait' and c.code = 'second_read_disagrees',
    'two readers that found nothing wait for a person (got ' || coalesce(c.verdict, 'null') || ')');
  perform pg_temp.mm_can_fail(c.verdict = 'approve', 'D-3 two found nothing');
end;
$do$;

-- ---------------------------------------------------------------------------
-- D-4: the same fluid, two spellings, agrees — the database honours the reader's answer
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepd_book('D-4', 'Step D Fluid');
  v_car_a uuid := pg_temp.stepd_car('ZZD-03', '1NZ-FE', '2WD', 'AT', 'Petrol', 1500, 'Step D Fluid');
  v_car_b uuid := pg_temp.stepd_car('ZZD-04', '1NZ-FE', '2WD', 'AT', 'Petrol', 1500, 'Step D Fluid');
  v_ok uuid;
  v_bad uuid;
  c record;
begin
  -- "Toyota Genuine CVT Fluid TC or FE" and "CVT Fluid TC": the edge's type+code normaliser says they are one value.
  v_ok := pg_temp.stepd_row(v_book, 'fluid', 'transmission_fluid',
    '{"value":"Toyota Genuine CVT Fluid TC or FE"}'::jsonb, ARRAY[v_car_a]);
  perform public.mm_second_read_save(v_ok, 'gemini', 'CVT Fluid TC', null, true);
  c := pg_temp.stepd_verdict(v_ok);
  perform pg_temp.mm_check('D-4', c.verdict = 'approve' and c.test = 'second_read',
    'the same type and code approves on the saved answer (got ' || coalesce(c.verdict, 'null') || ' / ' || coalesce(c.test, 'null') || ')');
  perform pg_temp.mm_can_fail(c.verdict = 'wait', 'D-4 same fluid approves');

  -- Two different codes: the saved answer is a disagreement, so the value still waits. (Its own remark differs so the
  -- book's one-row-per-value index holds two rows of one key; both rows are 2WD cars of the fixture model.)
  v_bad := pg_temp.stepd_row(v_book, 'fluid', 'transmission_fluid',
    '{"value":"Toyota Genuine CVT Fluid TC or FE"}'::jsonb, ARRAY[v_car_b], '2WD');
  perform public.mm_second_read_save(v_bad, 'gemini', 'CVT Fluid FE', null, false);
  c := pg_temp.stepd_verdict(v_bad);
  perform pg_temp.mm_check('D-4', c.verdict = 'third_read',
    'a saved disagreement asks for the third read, never an approval (got ' || coalesce(c.verdict, 'null') || ')');
  perform pg_temp.mm_can_fail(c.verdict = 'approve', 'D-4 different code');
end;
$do$;

-- ---------------------------------------------------------------------------
-- D-5: the version row's own engine size and engine; R-B2 lifted only by a printed row
-- ---------------------------------------------------------------------------
do $do$
declare
  v_model text := 'Step D Version';
  v_book uuid := pg_temp.stepd_book('D-5', v_model, 2015, 2020, ARRAY['1NZ-FE', '2ZR-FAE']);
  v_car_a uuid := pg_temp.stepd_car('ZZD-10', '1NZ-FE', '2WD', 'AT', 'Petrol', 1500, v_model);
  v_car_b uuid := pg_temp.stepd_car('ZZD-11', '2ZR-FAE', '2WD', 'AT', 'Petrol', 1800, v_model);
  v_row uuid;
  v_added integer;
  v_cc text;
  v_new public.vehicle_catalog%ROWTYPE;
  v_none_model text := 'Step D R-B2';
  v_book2 uuid;
  v_car_c uuid;
  v_car_d uuid;
  v_row2 uuid;
  v_none integer;
begin
  -- The printed version table names every build, as a real book does (Claude review: a table with only the 4WD row
  -- would stop the book covering its own 2WD cars). The 4WD row names its engine code AND its engine size.
  perform public.maintenance_manual_type_codes_save(v_book, 20, jsonb_build_array(
    jsonb_build_object('code', 'ZZD-10', 'engine', '1NZ-FE', 'engine_cc', 1496, 'drive', '2WD', 'gearbox', 'at', 'fuel', 'ガソリン', 'page', 20),
    jsonb_build_object('code', 'ZZD-11', 'engine', '2ZR-FAE', 'engine_cc', 1797, 'drive', '2WD', 'gearbox', 'at', 'fuel', 'ガソリン', 'page', 20),
    jsonb_build_object('code', 'ZZD-12', 'engine', '1NZ-FE', 'engine_cc', 1496, 'drive', '4WD', 'gearbox', 'mt', 'fuel', 'ガソリン', 'page', 20)));
  select t ->> 'engine_cc' into v_cc
  from public.maintenance_manual m, jsonb_array_elements(m.type_codes) t
  where m.id = v_book and t ->> 'code' = 'ZZD-12';
  perform pg_temp.mm_check('D-5', v_cc = '1496', 'the version row keeps the engine size the same row printed (got ' || coalesce(v_cc, 'null') || ')');
  perform pg_temp.mm_can_fail(v_cc is distinct from '1496', 'D-5 engine size');

  -- A 4WD word on a book whose two covered cars have two engines: the row proves the engine, so the car is added.
  v_row := pg_temp.stepd_row(v_book, 'fluid', 'coolant_capacity_l', '{"value":"4.6","unit":"L"}'::jsonb, ARRAY[]::uuid[], '4WD', 20);
  select cars_added into v_added from public.mm_add_missing_cars_from_book(v_book, null, 8);
  select * into v_new from public.vehicle_catalog vc
  where vc.added_from_manual_id = v_book and vc.drivetrain = '4WD'
  order by vc.added_from_page, vc.id
  limit 1;
  perform pg_temp.mm_check('D-5',
    v_added >= 1 and v_new.id is not null and v_new.engine_code = '1NZ-FE'
      and v_new.chassis_code = 'ZZD-12' and v_new.transmission = 'MT' and v_new.added_from_page = 20
      and v_new.engine_displacement_cc = 1496,
    'a 4WD version is added with the SAME printed row''s engine, size, chassis type, gearbox and page (added ' || coalesce(v_added, 0) || ')');
  perform pg_temp.mm_can_fail(v_new.id is null or v_new.engine_code is distinct from '1NZ-FE'
    or v_new.engine_displacement_cc is distinct from 1496, 'D-5 version row engine');

  -- No version row at all: R-B2 still adds nothing, even though a 4WD word waits.
  v_book2 := pg_temp.stepd_book('D-5 R-B2', v_none_model);
  v_car_c := pg_temp.stepd_car('ZZD-13', '1NZ-FE', '2WD', 'AT', 'Petrol', 1500, v_none_model);
  v_car_d := pg_temp.stepd_car('ZZD-14', '2ZR-FAE', '2WD', 'AT', 'Petrol', 1800, v_none_model);
  v_row2 := pg_temp.stepd_row(v_book2, 'fluid', 'coolant_capacity_l', '{"value":"4.6","unit":"L"}'::jsonb, ARRAY[]::uuid[], '4WD', 30);
  select cars_added into v_none from public.mm_add_missing_cars_from_book(v_book2, null, 8);
  perform pg_temp.mm_check('D-5', v_none = 0,
    'without a printed version row, R-B2 still adds nothing (added ' || coalesce(v_none, 0) || ')');
  perform pg_temp.mm_can_fail(v_none > 0, 'D-5 R-B2 without a row');
end;
$do$;

-- ---------------------------------------------------------------------------
-- D-6: a tyre size and a refill note are not car versions; the paced re-key pass fixes the waiting rows
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepd_book('D-6', 'Step D Words');
  v_car uuid := pg_temp.stepd_car('ZZD-20', '1NZ-FE', '2WD', 'AT', 'Petrol', 1500, 'Step D Words');
  v_tyre uuid;
  v_fluid uuid;
  v_changed integer;
  v_applies text;
  v_note text;
begin
  -- A tyre row that repeated its own size as a remark.
  v_tyre := pg_temp.stepd_row(v_book, 'tyre', 'front',
    '{"size":"195/65R15","pressure_kpa":240}'::jsonb, ARRAY[v_car], '195/65R15 84S', 11);
  -- A capacity row whose refill note sat on the cars.
  v_fluid := pg_temp.stepd_row(v_book, 'fluid', 'washer_capacity_l',
    '{"value":"5.8","unit":"L"}'::jsonb, ARRAY[v_car], '2WD, including 0.40 L reserve tank', 11);

  v_changed := public.mm_rekey_wrong_item_rows(v_book);
  select coalesce(s.applies_to, '') into v_applies from public.maintenance_manual_spec_row s where s.id = v_tyre;
  perform pg_temp.mm_check('D-6', v_changed >= 2 and v_applies = '',
    'the tyre row''s own size leaves its remark (changed ' || coalesce(v_changed, 0) || ')');
  perform pg_temp.mm_can_fail(v_applies <> '', 'D-6 tyre size');

  select coalesce(s.applies_to, ''), coalesce(s.value ->> 'note', '')
    into v_applies, v_note
  from public.maintenance_manual_spec_row s where s.id = v_fluid;
  perform pg_temp.mm_check('D-6', v_applies = '2WD' and v_note like '%including 0.40 L reserve tank%',
    'the refill note moves into the value''s note (remark "' || v_applies || '")');
  perform pg_temp.mm_can_fail(v_note not like '%reserve tank%', 'D-6 reserve tank note');

  -- A tyre size on a non-tyre row is the figure's LABEL, and never a car condition.
  perform pg_temp.mm_check('D-6',
    private.mm_tyre_size_text('185/55R16.83V タイヤ装備車') = '185/55R16'
      and private.mm_condition_remark('fluid', '185/55R16 83V', '{"value":"4.6"}'::jsonb) is null
      and private.mm_spec_label_for('fluid', 'coolant_capacity_l', '185/55R16 83V', '{"value":"4.6"}'::jsonb) = '185/55r16',
    'a tyre size is the label of another row, never a car condition');
  perform pg_temp.mm_can_fail(
    private.mm_condition_remark('fluid', '185/55R16 83V', '{"value":"4.6"}'::jsonb) is not null,
    'D-6 tyre size condition');

  -- "at change" is a label, so two quantities of one part stay two figures.
  perform pg_temp.mm_check('D-6',
    private.mm_spec_label_for('fluid', 'transmission_fluid_capacity_l', '2WD, at change', '{"value":"5.8","unit":"L"}'::jsonb) = 'at change',
    'the drain words stay a label');
  perform pg_temp.mm_can_fail(
    private.mm_spec_label_for('fluid', 'transmission_fluid_capacity_l', '2WD, at change', '{"value":"5.8","unit":"L"}'::jsonb) is null,
    'D-6 at change label');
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
  select count(*)::integer into v_ran from pg_temp.stepD_results;
  select string_agg(r.id, ', ' order by r.id) into v_failed
  from pg_temp.stepD_results r where r.status = 'FAIL';
  perform set_config('stepD.failed', coalesce(v_failed, ''), false);
  perform set_config('stepD.ran', v_ran::text, false);
  if v_failed is not null then
    raise exception 'STEP D CHECK FAILED: % (each item was printed above)', v_failed;
  end if;
  if v_ran <> 15 then
    raise exception 'STEP D CHECK DID NOT RUN: 15 checks were expected, % ran', v_ran;
  end if;
end;
$do$;

rollback;

select case
         when current_setting('stepD.failed', true) is null then 'STEP D CHECK DID NOT RUN (an error stopped it: read the messages above)'
         when current_setting('stepD.failed', true) = '' then 'STEP D CHECK PASSED (D-2 .. D-6)'
         else 'STEP D CHECK FAILED: ' || current_setting('stepD.failed', true)
       end as result;

-- ============================================================================
-- Step 5b — words Roam does not understand — CHECK.
-- Run on the GoRide project (csfllzzastacofsvcdsc) AFTER
-- supabase/migrations/20261204140932_mm_step5b_condition_words.sql is applied.
-- ONE transaction, ROLLED BACK at the end: no live value changes.
--
-- Proves, each with a can-fail control that really can fail:
--   5b-1  the condition list: `lamp_type` and `printed_option` are options, and every option word qualifies any key.
--   5b-2  item 2: a bulb's printed note is read like its label ("12V (gasoline/LPG)" = gasoline cars, "24V (diesel)" =
--         diesel cars), and a lamp type is the lamp_type option.
--   5b-3  item 3: an option word printed on another key is that key's option, not a wait ("rear wiper" on a tyre, "LSD"
--         on a fuel tank).
--   5b-4  item 4: a word that names no car field is the option the page prints, the narrowing word beside it still
--         narrows first, and a "without / except" remark keeps the base meaning.
--   5b-5  item 5: the position word a tyre row repeats from its own key is dropped.
--   5b-6  item 2, per car: the 24V lamp is the diesel car's own figure and is not the gasoline car's at all.
--   5b-7  item 2: two rows of one lamp that read the same are ONE value — the later row is set aside as a duplicate
--         naming the first, and the decide step marks it (never approved twice).
--   5b-8  item 4: an option figure never writes the car's plain column or its catalog_spec_value stamp; the option keeps
--         the printed words.
--   5b-9  item 1: an empty engine_type is filled from the engine family the car's engine code names, stamped
--         engine_family with the family as evidence, audited — and never over an owner's or a book's own value.
--   5b-10 item 1: the code alone proves nothing (no family) and a code two families share proves nothing either.
-- ============================================================================

begin;

create or replace function pg_temp.mm_assert(p_ok boolean, p_label text)
returns void language plpgsql as $fn$
begin
  if p_ok is not true then raise exception 'CHECK FAILED: %', p_label; end if;
end;
$fn$;

create or replace function pg_temp.mm_assert_can_fail(p_ok boolean, p_label text)
returns void language plpgsql as $fn$
declare v_caught boolean := false;
begin
  begin
    perform pg_temp.mm_assert(p_ok, p_label);
  exception when others then v_caught := true;
  end;
  if not v_caught then
    raise exception 'CHECK FAILED: the test "%" cannot fail - it passes on the opposite outcome too.', p_label;
  end if;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Fixtures: a book and cars of its own make and model, so nothing on live can answer for them
-- ---------------------------------------------------------------------------
create or replace function pg_temp.step5b_book(
  p_label text,
  p_engines text[] default null
) returns uuid language plpgsql as $fn$
declare
  v_base public.maintenance_manual%ROWTYPE;
  v_id uuid := gen_random_uuid();
begin
  select * into v_base from public.maintenance_manual m where m.status <> 'rejected' order by m.id limit 1;
  if v_base.id is null then
    raise exception 'CHECK FAILED: no manual to copy a fixture book from';
  end if;
  insert into public.maintenance_manual
  select (jsonb_populate_record(null::public.maintenance_manual,
            to_jsonb(v_base) || jsonb_build_object(
              'id', v_id,
              'title', 'Step 5b check book ' || p_label || ' (fixture)',
              'file_key', 'step5b-check/' || v_id || '.pdf',
              'file_sha256', md5(random()::text) || md5(random()::text),
              'make', 'Step5b Check',
              'model', 'Step 5b Car',
              'models', NULL,
              'market', 'JP',
              'model_codes', NULL,
              'engine_codes', p_engines,
              'type_codes', NULL,
              'powertrain', NULL,
              'doc_type', 'owners_manual',
              'page_offset', 0,
              'year_from', 2000,
              'year_to', 2030,
              'month_from', 1,
              'month_to', 12,
              'status', 'reading'))).*
  returning id into v_id;
  return v_id;
end;
$fn$;

create or replace function pg_temp.step5b_car(
  p_code text,
  p_engine text,
  p_engine_type text default null,
  p_engine_type_source text default null,
  p_market text default 'JP'
) returns uuid language plpgsql as $fn$
declare
  v_base public.vehicle_catalog%ROWTYPE;
  v_id uuid := gen_random_uuid();
begin
  select * into v_base from public.vehicle_catalog vc
  where vc.status = 'active' and vc.merged_into_id is null
  order by vc.id limit 1;
  if v_base.id is null then
    raise exception 'CHECK FAILED: no car to copy a fixture car from';
  end if;
  insert into public.vehicle_catalog
  select (jsonb_populate_record(null::public.vehicle_catalog,
            to_jsonb(v_base) || jsonb_build_object(
              'id', v_id,
              'make', 'Step5b Check',
              'model', 'Step 5b Car',
              -- No body of its own: a live body holds one maker only (reject_mixed_maker_platform).
              'platform_id', NULL,
              'chassis_code', p_code,
              'engine_code', p_engine,
              'engine_type', p_engine_type,
              -- Claude review (4 Dec): the copied live car's own fuel columns ("Diesel") must not ride along — the
              -- condition rule reads them too, so a "Petrol" fixture copied from a diesel car read as both.
              'fuel_type', p_engine_type,
              'fuel_category', p_engine_type,
              'fuel', lower(p_engine_type),
              'engine_type_source', p_engine_type_source,
              'engine_type_evidence', NULL,
              'engine_type_set_at', NULL,
              'market', p_market,
              'market_source', 'manual',
              'market_evidence', 'Step 5b check fixture',
              'market_set_by', NULL,
              'market_set_at', now(),
              'status', 'active',
              'merged_into_id', NULL,
              'added_from_manual_id', NULL,
              'production_start_year', 2010,
              'production_start_month', 1,
              'production_end_year', 2015,
              'production_end_month', 12,
              'engine_oil_capacity_l', NULL,
              'coolant_capacity_l', NULL,
              'fuel_tank_capacity', NULL))).*
  returning id into v_id;
  return v_id;
end;
$fn$;

create or replace function pg_temp.step5b_row(
  p_book uuid, p_kind text, p_key text, p_applies_to text, p_value jsonb,
  p_cars uuid[], p_status text default 'draft', p_confidence text default 'likely'
) returns uuid language plpgsql as $fn$
declare v_id uuid;
begin
  insert into public.maintenance_manual_spec_row
    (manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids)
  values (p_book, p_kind, p_key, p_applies_to, p_value, 400, p_status, p_confidence, p_cars)
  returning id into v_id;
  return v_id;
end;
$fn$;

-- A fixture engine family, so the engine_type pass has something no live car uses.
create or replace function pg_temp.step5b_family(p_code text, p_fuel text) returns uuid language plpgsql as $fn$
declare v_id uuid;
begin
  insert into public.engine_family (code, fuel_type) values (p_code, p_fuel) returning id into v_id;
  return v_id;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 5b-1: the list — two new options, and an option word on any key
-- ---------------------------------------------------------------------------
do $do$
declare
  v_family text;
  v_keys text[];
  v_n integer;
begin
  select sc.family, sc.keys into v_family, v_keys from public.spec_condition sc where sc.code = 'lamp_type';
  perform pg_temp.mm_assert(v_family = 'option', '5b-1: lamp_type is an option (got ' || coalesce(v_family, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_family = 'narrow', '5b-1: lamp_type is really an option');

  select sc.family, sc.keys into v_family, v_keys from public.spec_condition sc where sc.code = 'printed_option';
  perform pg_temp.mm_assert(v_family = 'option', '5b-1: printed_option is an option (got ' || coalesce(v_family, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_family = 'narrow', '5b-1: printed_option is really an option');

  -- Step 5b item 3: every option word qualifies any key, so no option word can make a value wait any more.
  select count(*) into v_n from public.spec_condition sc where sc.family = 'option' and sc.keys <> array['*'];
  perform pg_temp.mm_assert(v_n = 0, '5b-1: every option qualifies any key (got ' || v_n || ' with a narrower list)');
  perform pg_temp.mm_assert_can_fail(v_n > 0, '5b-1: the option keys really are "*"');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5b-2: a bulb's printed note is read like its label (item 2)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_note text;
begin
  v_note := private.mm_spec_condition_for('bulb', 'headlamp', 'Headlamp', '{"grade_note":"12V (gasoline/LPG)"}'::jsonb);
  perform pg_temp.mm_assert(v_note = 'fuel_gasoline', '5b-2: a 12V gasoline note is the gasoline cars'' figure (got ' || coalesce(v_note, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_note = 'fuel_diesel', '5b-2: the 12V note is not the diesel cars''');

  v_note := private.mm_spec_condition_for('bulb', 'headlamp', 'Headlamp', '{"grade_note":"24V (diesel)"}'::jsonb);
  perform pg_temp.mm_assert(v_note = 'fuel_diesel', '5b-2: a 24V diesel note is the diesel cars'' figure (got ' || coalesce(v_note, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_note = 'fuel_gasoline', '5b-2: the 24V note is not the gasoline cars''');

  -- The same two spellings of one note read the same, which is what makes the two rows one value (5b-7).
  perform pg_temp.mm_assert(
    private.mm_spec_condition_for('bulb', 'headlamp', 'Headlamp', '{"grade_note":"12V (gasoline, LPG)"}'::jsonb)
      = private.mm_spec_condition_for('bulb', 'headlamp', 'Headlamp', '{"grade_note":"12V (gasoline/LPG)"}'::jsonb),
    '5b-2: "gasoline, LPG" and "gasoline/LPG" are one reading');
  perform pg_temp.mm_assert_can_fail(
    private.mm_spec_condition_for('bulb', 'headlamp', 'Headlamp', '{"grade_note":"12V (gasoline, LPG)"}'::jsonb)
      = private.mm_spec_condition_for('bulb', 'headlamp', 'Headlamp', '{"grade_note":"24V (diesel)"}'::jsonb),
    '5b-2: the two notes really read differently');

  v_note := private.mm_spec_condition_for('bulb', 'headlamp', 'Headlamp', '{"grade_note":"halogen"}'::jsonb);
  perform pg_temp.mm_assert(v_note = 'lamp_type', '5b-2: a halogen lamp is the lamp_type option (got ' || coalesce(v_note, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_note = 'printed_option', '5b-2: a lamp type is its own option');

  v_note := private.mm_spec_condition_for('bulb', 'headlamp', 'Headlamp', '{"grade_note":"LED"}'::jsonb);
  perform pg_temp.mm_assert(v_note = 'lamp_type', '5b-2: an LED lamp is the lamp_type option (got ' || coalesce(v_note, 'null') || ')');

  v_note := private.mm_spec_condition_for('bulb', 'headlamp', 'Headlamp', '{"grade_note":"discharge (HID)"}'::jsonb);
  perform pg_temp.mm_assert(v_note = 'lamp_type', '5b-2: a discharge lamp is the lamp_type option (got ' || coalesce(v_note, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_note is null, '5b-2: the lamp type is really recorded');

  -- The printed lamp name is read too: the two halves of one lamp are the same remark.
  perform pg_temp.mm_assert(
    private.mm_spec_condition_for('bulb', 'headlamp_low_high', 'Headlamp', '{"printed_name":"Headlamp, 24V (diesel)"}'::jsonb)
      = 'fuel_diesel',
    '5b-2: a printed lamp name is read like the label');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5b-3: an option word is an option on any key (item 3)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_note text;
begin
  v_note := private.mm_spec_condition_for('tyre', 'front', 'Front, with rear wiper');
  perform pg_temp.mm_assert(v_note = 'rear_wiper',
    '5b-3: a rear wiper on a tyre is that tyre''s option, not a wait (got ' || coalesce(v_note, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_note = '?rear_wiper', '5b-3: the rear wiper no longer waits on a tyre');

  v_note := private.mm_spec_condition_for('fuel', 'fuel_tank_capacity', 'With LSD');
  perform pg_temp.mm_assert(v_note = 'lsd', '5b-3: an LSD on the fuel tank is that figure''s option (got ' || coalesce(v_note, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_note = '?lsd', '5b-3: the LSD no longer waits on the fuel tank');

  v_note := private.mm_spec_condition_for('fluid', 'transmission_fluid_capacity_l', 'Manual transmission, with LSD');
  perform pg_temp.mm_assert(v_note = 'gearbox_manual+lsd',
    '5b-3: the gearbox word still narrows first, then the LSD option (got ' || coalesce(v_note, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_note = '?lsd', '5b-3: the LSD beside a gearbox word does not wait');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5b-4: a word that names no car field is the option the page prints (item 4)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_note text;
begin
  -- The narrowing word still narrows first, and the option is the one the page named.
  v_note := private.mm_spec_condition_for('tyre', 'rear', 'Long van, FR, Just Low, full load');
  perform pg_temp.mm_assert(v_note = 'drive_2wd+full_load',
    '5b-4: "Long van, FR, Just Low, full load" is the FR cars'' full-load figure (got ' || coalesce(v_note, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_note = 'drive_2wd', '5b-4: the load option is kept, not thrown away');

  -- Words no rule maps are the option: "steering heater" is equipment of the car the figure is for.
  v_note := private.mm_spec_condition_for('fluid', 'coolant_capacity_l', 'With steering heater');
  perform pg_temp.mm_assert(v_note = 'printed_option',
    '5b-4: an equipment word is the option the page prints (got ' || coalesce(v_note, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_note is null, '5b-4: the value is not the car''s plain figure');

  v_note := private.mm_spec_condition_for('fluid', 'washer_capacity_l', 'RC grade');
  perform pg_temp.mm_assert(v_note = 'printed_option', '5b-4: a grade word is the page''s own option (got ' || coalesce(v_note, 'null') || ')');

  -- ... but "without" it is the base figure, never an option (which cars lack it is not proved).
  v_note := private.mm_spec_condition_for('fluid', 'coolant_capacity_l', 'Without steering heater');
  perform pg_temp.mm_assert(v_note is null, '5b-4: "without" keeps the base meaning (got ' || coalesce(v_note, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_note = 'printed_option', '5b-4: "without" is not an option');

  -- An option word of the page's own wins: the words beside it are its description, not a second option.
  v_note := private.mm_spec_condition_for('tyre', 'front', 'With rear wiper, standard tyre');
  perform pg_temp.mm_assert(v_note = 'rear_wiper', '5b-4: the named option wins (got ' || coalesce(v_note, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_note = 'rear_wiper+printed_option', '5b-4: the page''s own option is the only one');

  -- A remark that names only the car is not an option at all.
  v_note := private.mm_spec_condition_for('fluid', 'engine_oil_capacity_l', '1NZ-FE, automatic');
  perform pg_temp.mm_assert(v_note = 'gearbox_automatic', '5b-4: an engine code and a gearbox name the car (got ' || coalesce(v_note, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_note = 'gearbox_automatic+printed_option', '5b-4: a printed engine code is not an option');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5b-5: the position word a tyre row repeats from its own key is dropped (item 5)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_note text;
begin
  v_note := private.mm_spec_condition_for('tyre', 'front', 'Front');
  perform pg_temp.mm_assert(v_note is null, '5b-5: "Front" on tyre:front names the row, not a car (got ' || coalesce(v_note, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_note = 'printed_option', '5b-5: the position word is dropped, not an option');

  v_note := private.mm_spec_condition_for('tyre', 'rear', 'Rear, normal');
  perform pg_temp.mm_assert(v_note is null, '5b-5: "Rear, normal" on tyre:rear is the ordinary tyre (got ' || coalesce(v_note, 'null') || ')');

  v_note := private.mm_spec_condition_for('tyre', 'spare', 'Spare');
  perform pg_temp.mm_assert(v_note is null, '5b-5: "Spare" on tyre:spare is the row itself (got ' || coalesce(v_note, 'null') || ')');

  -- The key's own position word is dropped; another position word still says something.
  v_note := private.mm_spec_condition_for('tyre', 'front', 'Front, 4WD');
  perform pg_temp.mm_assert(v_note = 'drive_4wd', '5b-5: what is left of the label still places the cars (got ' || coalesce(v_note, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_note = 'printed_option', '5b-5: 4WD is not an option');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5b-6: the 24V lamp is the diesel car's own figure and not the gasoline car's (item 2, per car)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_diesel uuid := pg_temp.step5b_car('ZZ5B-6D', '1ZZ-FE', 'Diesel');
  v_petrol uuid := pg_temp.step5b_car('ZZ5B-6P', '1ZZ-FE', 'Petrol');
  v_lamp jsonb := '{"grade_note":"24V (diesel)"}'::jsonb;
  v_cond text;
begin
  v_cond := private.mm_spec_condition_of('bulb', 'headlamp', 'Headlamp', v_diesel, v_lamp);
  perform pg_temp.mm_assert(v_cond is null, '5b-6: the 24V lamp is the diesel car''s own figure (got ' || coalesce(v_cond, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_cond = '~', '5b-6: the diesel car really takes the 24V figure');

  v_cond := private.mm_spec_condition_of('bulb', 'headlamp', 'Headlamp', v_petrol, v_lamp);
  perform pg_temp.mm_assert(v_cond = '~', '5b-6: the 24V lamp is never the petrol car''s (got ' || coalesce(v_cond, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_cond is null, '5b-6: the petrol car really is another car''s');

  -- The other system's lamp is the other way round.
  v_cond := private.mm_spec_condition_of('bulb', 'headlamp', 'Headlamp', v_petrol, '{"grade_note":"12V (gasoline/LPG)"}'::jsonb);
  perform pg_temp.mm_assert(v_cond is null, '5b-6: the 12V lamp is the petrol car''s own figure (got ' || coalesce(v_cond, 'null') || ')');
  v_cond := private.mm_spec_condition_of('bulb', 'headlamp', 'Headlamp', v_diesel, '{"grade_note":"12V (gasoline/LPG)"}'::jsonb);
  perform pg_temp.mm_assert(v_cond = '~', '5b-6: the 12V lamp is never the diesel car''s (got ' || coalesce(v_cond, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_cond is null, '5b-6: the diesel car really is another car''s for the 12V lamp');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5b-7: two rows of one lamp that read the same are ONE value (item 2)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.step5b_book('duplicate lamp', array['1ZZ-FE']);
  v_car uuid := pg_temp.step5b_car('ZZ5B-7', '1ZZ-FE');
  v_first uuid;
  v_second uuid;
  v_first_code text;
  v_second_code text;
  v_second_aside boolean;
  v_kind text;
begin
  v_first := pg_temp.step5b_row(v_book, 'bulb', 'headlamp_low_high', 'Headlamp',
    '{"bulb_ref":"H4","wattage_w":"60/55","grade_note":"12V (gasoline/LPG)"}'::jsonb, array[v_car]);
  v_second := pg_temp.step5b_row(v_book, 'bulb', 'headlamp_low_high', 'Headlamp',
    '{"bulb_ref":"H4","wattage_w":"60/55","grade_note":"12V (gasoline, LPG)"}'::jsonb, array[v_car]);
  -- Claude review (4 Dec): both rows are made in one transaction, so created_at is equal and "earlier" fell to the random
  -- ids (the test passed or failed by chance). The first row is really the earlier one.
  update public.maintenance_manual_spec_row set created_at = created_at - interval '1 minute' where id = v_first;

  select c.code into v_first_code from public.mm_decide_classify(v_book, v_first, NULL, NULL) c;
  select c.code, c.set_aside into v_second_code, v_second_aside
  from public.mm_decide_classify(v_book, v_second, NULL, NULL) c;

  perform pg_temp.mm_assert(v_second_code = 'duplicate_row',
    '5b-7: the second row of the same lamp is a duplicate (got ' || coalesce(v_second_code, 'null') || ')');
  perform pg_temp.mm_assert(v_second_aside is true, '5b-7: the duplicate is set aside, not approved');
  perform pg_temp.mm_assert_can_fail(v_second_code = 'duplicate_row' and v_second_aside is false, '5b-7: the set-aside flag is real');
  perform pg_temp.mm_assert(v_first_code is distinct from 'duplicate_row',
    '5b-7: the FIRST row of the lamp keeps the value (got ' || coalesce(v_first_code, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_first_code = 'duplicate_row', '5b-7: the first row is not the duplicate');

  -- The decide step writes the reason type on the row, and never approves the second one.
  perform private.mm_decide_apply_book(gen_random_uuid(), v_book, 500, NULL);
  select s.set_aside_kind, s.status into v_kind, v_second_code from public.maintenance_manual_spec_row s where s.id = v_second;
  perform pg_temp.mm_assert(v_kind = 'duplicate',
    '5b-7: the set-aside kind is duplicate (got ' || coalesce(v_kind, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_kind = 'newer_edition', '5b-7: the reason type is really duplicate');
  perform pg_temp.mm_assert(v_second_code = 'draft', '5b-7: the duplicate stays a draft (got ' || coalesce(v_second_code, 'null') || ')');

  -- A different figure under the same lamp is not a duplicate: the book gives one car two figures and that waits.
  declare
    v_other uuid;
    v_other_code text;
  begin
    v_other := pg_temp.step5b_row(v_book, 'bulb', 'headlamp_low_high', 'Headlamp',
      '{"bulb_ref":"H4","wattage_w":"75/70","grade_note":"12V (gasoline/LPG)"}'::jsonb, array[v_car]);
    select c.code into v_other_code from public.mm_decide_classify(v_book, v_other, NULL, NULL) c;
    perform pg_temp.mm_assert(v_other_code is distinct from 'duplicate_row',
      '5b-7: another figure under the same lamp is not a duplicate (got ' || coalesce(v_other_code, 'null') || ')');
    perform pg_temp.mm_assert_can_fail(v_other_code = 'duplicate_row', '5b-7: a different figure is really not a duplicate');
  end;
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5b-8: an option figure never writes the car's plain column (item 4)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.step5b_book('option column', array['1ZZ-FE']);
  v_car uuid := pg_temp.step5b_car('ZZ5B-8', '1ZZ-FE');
  v_row uuid;
  v_written integer;
  v_target text;
  v_capacity numeric;
  v_stamp integer;
  v_option text;
begin
  v_row := pg_temp.step5b_row(v_book, 'fluid', 'coolant_capacity_l', 'With steering heater',
    '{"value":"6.1","unit":"L"}'::jsonb, array[v_car]);

  select count(*) filter (where a.refused_reason is null),
         max(a.target_table) filter (where a.refused_reason is null)
    into v_written, v_target
  from public.maintenance_manual_spec_approve(v_row, array[v_car], null, 'step 5b check', null) a;
  perform pg_temp.mm_assert(v_written = 1, '5b-8: the option figure is written (got ' || v_written || ')');
  perform pg_temp.mm_assert(v_target = 'catalog_spec_value_option',
    '5b-8: it is written as an option row (got ' || coalesce(v_target, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_target = 'vehicle_catalog', '5b-8: the option really is not a plain column');

  -- The car's own column and its stamp are untouched: only a value with no option words may write them.
  select vc.coolant_capacity_l into v_capacity from public.vehicle_catalog vc where vc.id = v_car;
  perform pg_temp.mm_assert(v_capacity is null, '5b-8: the plain coolant column is untouched (got ' || coalesce(v_capacity::text, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_capacity = 6.1, '5b-8: the option really did not reach the plain column');

  select count(*) into v_stamp
  from public.catalog_spec_value s
  where s.scope = 'variant' and s.spec_key = 'coolant_capacity_l' and s.vehicle_catalog_id = v_car;
  perform pg_temp.mm_assert(v_stamp = 0, '5b-8: no catalog_spec_value stamp is written (got ' || v_stamp || ')');
  perform pg_temp.mm_assert_can_fail(v_stamp = 1, '5b-8: the stamp really is absent');

  select o.value into v_option
  from public.catalog_spec_value_option o
  where o.spec_key = 'coolant_capacity_l' and o.vehicle_catalog_id = v_car and o.condition_code = 'printed_option';
  perform pg_temp.mm_assert(v_option = '6.1', '5b-8: the figure is kept as the option the page prints (got ' || coalesce(v_option, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_option is null, '5b-8: the option row really exists');

  -- The printed words stay with the row, so the screen can show what the option was.
  perform pg_temp.mm_assert(
    (select o.source_note like '%Printed as "With steering heater"%'
     from public.catalog_spec_value_option o
     where o.spec_key = 'coolant_capacity_l' and o.vehicle_catalog_id = v_car and o.condition_code = 'printed_option'),
    '5b-8: the option keeps the printed words');
  perform pg_temp.mm_assert_can_fail(
    (select o.source_note like '%Printed as "With rear heater"%'
     from public.catalog_spec_value_option o
     where o.spec_key = 'coolant_capacity_l' and o.vehicle_catalog_id = v_car and o.condition_code = 'printed_option'),
    '5b-8: the words are the page''s own');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5b-9: an empty engine_type is filled from the engine family (item 1)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_family uuid := pg_temp.step5b_family('ZZ5B-901', 'Diesel');
  v_empty uuid := pg_temp.step5b_car('ZZ5B-9E', 'ZZ5B901');
  v_owner uuid := pg_temp.step5b_car('ZZ5B-9O', 'ZZ5B901', 'Petrol', 'owner');
  v_held uuid := pg_temp.step5b_car('ZZ5B-9H', 'ZZ5B901', 'Turbo', 'manual');
  v_set boolean;
  v_type text;
  v_source text;
  v_evidence text;
  v_audit integer;
  v_queued integer;
begin
  v_set := public.mm_car_engine_type_from_family(v_empty, null);
  perform pg_temp.mm_assert(v_set is true, '5b-9: an empty engine_type is filled from the family');

  select vc.engine_type, vc.engine_type_source, vc.engine_type_evidence
    into v_type, v_source, v_evidence
  from public.vehicle_catalog vc where vc.id = v_empty;
  perform pg_temp.mm_assert(v_type = 'Diesel', '5b-9: the car holds the family''s fuel (got ' || coalesce(v_type, 'null') || ')');
  perform pg_temp.mm_assert(v_source = 'engine_family', '5b-9: engine_type_source is engine_family (got ' || coalesce(v_source, 'null') || ')');
  perform pg_temp.mm_assert(v_evidence like '%ZZ5B-901%', '5b-9: the evidence names the family code (' || coalesce(v_evidence, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_source = 'manual', '5b-9: the stamp is the family''s, not a book''s');

  select count(*) into v_audit
  from public.dominion_audit_log l
  where l.action = 'manual_engine_type_from_book' and l.row_id = v_empty::text;
  perform pg_temp.mm_assert(v_audit = 1, '5b-9: one before/after row is written (got ' || v_audit || ')');
  perform pg_temp.mm_assert_can_fail(v_audit = 0, '5b-9: the audit row is really there');

  select count(*) into v_queued from public.maintenance_manual_car_match q where q.vehicle_catalog_id = v_empty;
  perform pg_temp.mm_assert(v_queued = 1, '5b-9: the car is queued so its values are placed again (got ' || v_queued || ')');

  -- An owner's answer is never overwritten, and neither is a value a book already proved.
  v_set := public.mm_car_engine_type_from_family(v_owner, null);
  select vc.engine_type, vc.engine_type_source into v_type, v_source from public.vehicle_catalog vc where vc.id = v_owner;
  perform pg_temp.mm_assert(v_set is false, '5b-9: a car with an owner''s value is refused');
  perform pg_temp.mm_assert(v_type = 'Petrol' and v_source = 'owner',
    '5b-9: the owner''s value stands (got ' || coalesce(v_type, 'null') || ' / ' || coalesce(v_source, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_type = 'Diesel', '5b-9: the owner''s value really is kept');

  v_set := public.mm_car_engine_type_from_family(v_held, null);
  select vc.engine_type into v_type from public.vehicle_catalog vc where vc.id = v_held;
  perform pg_temp.mm_assert(v_set is false, '5b-9: a car the book already proved is refused');
  perform pg_temp.mm_assert(v_type = 'Turbo', '5b-9: its own label stands (got ' || coalesce(v_type, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_type = 'Diesel', '5b-9: the label really stands');

  -- The old five-argument writer still works, and it still stamps its own proof.
  v_set := public.mm_car_engine_type_set(pg_temp.step5b_car('ZZ5B-9B', '1ZZ-FE'), 'Hybrid',
    '型式 ZZ5B-9B, 1ZZ-FE（ハイブリッド） — printed in a fixture book', null, null);
  perform pg_temp.mm_assert(v_set is true, '5b-9: the book''s own proof still writes through the same writer');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5b-10: the engine code alone proves nothing (item 1)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_none uuid := pg_temp.step5b_car('ZZ5B-A1', 'ZZ5B902');
  v_shared uuid := pg_temp.step5b_car('ZZ5B-A2', 'ZZ5B903');
  v_f1 uuid := pg_temp.step5b_family('ZZ5B-903', 'Diesel');
  v_f2 uuid := pg_temp.step5b_family('ZZ5B903', 'Petrol');
  v_set boolean;
  v_type text;
  v_library integer;
begin
  v_set := public.mm_car_engine_type_from_family(v_none, null);
  select vc.engine_type into v_type from public.vehicle_catalog vc where vc.id = v_none;
  perform pg_temp.mm_assert(v_set is false, '5b-10: a code no family names proves nothing');
  perform pg_temp.mm_assert(v_type is null, '5b-10: the car still has no engine type (got ' || coalesce(v_type, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_set is true, '5b-10: the refusal is real');

  -- Two families on one code ("ZZ5B-903" and "ZZ5B903" are the same code once dashes go): no answer is guessed.
  v_set := public.mm_car_engine_type_from_family(v_shared, null);
  select vc.engine_type into v_type from public.vehicle_catalog vc where vc.id = v_shared;
  perform pg_temp.mm_assert(v_set is false, '5b-10: a code two families share proves nothing');
  perform pg_temp.mm_assert(v_type is null, '5b-10: the shared code fills nothing (got ' || coalesce(v_type, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_set is true, '5b-10: the shared-code refusal is real');

  -- The library pass runs the same rule and never fails on the cars it cannot answer for (a small limit keeps the
  -- rolled-back walk quick).
  v_library := public.mm_fill_engine_types_from_families(null, 25);
  perform pg_temp.mm_assert(v_library >= 0, '5b-10: the library pass answers a count (got ' || v_library || ')');
  perform pg_temp.mm_assert_can_fail(v_library < 0, '5b-10: the count is real');
end;
$do$;

rollback;

select 'STEP 5b CHECK PASSED (5b-1 .. 5b-10)' as result;

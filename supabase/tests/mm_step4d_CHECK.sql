-- ============================================================================
-- Step 4d / what is left of the unsure pile after 4c — CHECK (C4c-5..C4c-11).
-- Run on the GoRide project (csfllzzastacofsvcdsc) AFTER
-- supabase/migrations/20261203221723_mm_step4d_unsure.sql is applied.
-- ONE transaction, ROLLED BACK at the end: no live value changes.
--
-- Proves, each with a can-fail control that really can fail:
--   C4c-5  the shared condition table (the same rows as SPEC_CONDITION_SPELLINGS), every word mapped, and the allowed
--          grade of one value is not a second value for the car (the decide rule never calls it a same-book clash).
--   C4c-6  a headless repeat is named as a repeat of the row that already holds the figure, and no such row is still a
--          draft after the paste.
--   C4c-7  the data the car page and the check screen read: every option figure has its condition and the condition has
--          the name a person reads ("7.2 L — Cold climate specification").
--   C4c-8  two words on one figure: the narrowing word filters the car and the option word is the condition; a car
--          whose own row names the opposite is not the figure's car; two option words wait.
--   C4c-9  clutch fluid: a manual-only car takes it as its base value, a car recorded with both takes it under
--          `gearbox_manual`, an automatic-only car is not its car, and the writer refuses that car.
--   C4c-10 the word a plain sentence names exists for every condition ("no diesel version").
--   C4c-11 a value under a key the mapping no longer gives it is moved by the one writer onto its own key, the car's
--          old-key value goes back from the history, and the run's undo puts the move back.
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
    raise exception 'CHECK FAILED: the test "%" cannot fail — it passes on the opposite outcome too.', p_label;
  end if;
end;
$fn$;

-- The shared spelling table (the same rows as SPEC_CONDITION_SPELLINGS in
-- packages/vehicle-catalog-core/src/specCondition.ts; a test compares the two).
-- code: NULL = no condition word, 'x' = the option, '!x' = the base figure ("without / except x"), '?x' = a word Roam
-- knows but this figure's key cannot carry, 'a+b' = two words on one figure (the narrowing word first, then the option).
create temp table pg_temp.condition_spellings (kind text, key text, printed text, code text) on commit drop;

insert into pg_temp.condition_spellings (kind, key, printed, code) values
-- BEGIN SHARED CONDITIONS
  ('fluid', 'washer_capacity_l', 'Cold climate specification vehicles', 'cold_climate'),
  ('fluid', 'washer_capacity_l', 'Cold climate specification', 'cold_climate'),
  ('fluid', 'washer_capacity_l', 'Cold climate specification vehicle', 'cold_climate'),
  ('fluid', 'washer_capacity_l', 'Cold region specification', 'cold_climate'),
  ('fluid', 'washer_capacity_l', 'Cold region specification vehicles', 'cold_climate'),
  ('fluid', 'washer_capacity_l', 'Cold area specification', 'cold_climate'),
  ('fluid', 'washer_capacity_l', 'Cold-climate specification vehicles', 'cold_climate'),
  ('fluid', 'washer_capacity_l', 'Except cold climate specification vehicles', '!cold_climate'),
  ('fluid', 'washer_capacity_l', 'Except cold region specification', '!cold_climate'),
  ('fluid', 'washer_capacity_l', 'Except cold area specification', '!cold_climate'),
  ('fluid', 'washer_capacity_l', 'Except cold-climate specification vehicles', '!cold_climate'),
  ('fluid', 'washer_capacity_l', 'Except cold climate specification', '!cold_climate'),
  ('fluid', 'coolant_capacity_l', 'Gasoline engine, cold-climate specification', 'fuel_gasoline+cold_climate'),
  ('fluid', 'coolant_capacity_l', 'Gasoline engine, except cold-climate specification', 'fuel_gasoline+!cold_climate'),
  ('fluid', 'coolant_capacity_l', 'Gasoline engine, cold climate specification', 'fuel_gasoline+cold_climate'),
  ('fluid', 'coolant_capacity_l', 'Gasoline engine, except cold climate specification', 'fuel_gasoline+!cold_climate'),
  ('fluid', 'coolant_capacity_l', 'Cold climate specification vehicle', 'cold_climate'),
  ('fluid', 'coolant_capacity_l', 'Except cold climate specification vehicle', '!cold_climate'),
  ('fluid', 'coolant_capacity_l', 'Gasoline, with rear heater', 'fuel_gasoline+rear_heater'),
  ('fluid', 'coolant_capacity_l', 'Gasoline, without rear heater', 'fuel_gasoline+!rear_heater'),
  ('fluid', 'coolant_capacity_l', 'Diesel, with rear heater', 'fuel_diesel+rear_heater'),
  ('fluid', 'coolant_capacity_l', 'Diesel, without rear heater', 'fuel_diesel+!rear_heater'),
  ('fluid', 'coolant_capacity_l', 'with rear heater', 'rear_heater'),
  ('fluid', 'coolant_capacity_l', 'with rear heater, M/T', 'gearbox_manual+rear_heater'),
  ('fluid', 'coolant_capacity_l', 'without rear heater, A/T', 'gearbox_automatic+!rear_heater'),
  ('fluid', 'coolant_capacity_l', 'A/T, without rear heater', 'gearbox_automatic+!rear_heater'),
  ('fluid', 'coolant_capacity_l', 'M/T, with rear heater', 'gearbox_manual+rear_heater'),
  ('fluid', 'coolant_capacity_l', 'T/M, without rear heater', '!rear_heater'),
  ('fluid', 'coolant_capacity_l', 'Automatic transmission, without rear heater, turbo', 'gearbox_automatic+turbo+!rear_heater'),
  ('fluid', 'coolant_capacity_l', 'Automatic transmission, with rear heater, except turbo', 'gearbox_automatic+!turbo+rear_heater'),
  ('fluid', 'coolant_capacity_l', 'Except turbo, A/T, with rear heater', 'gearbox_automatic+!turbo+rear_heater'),
  ('fluid', 'coolant_capacity_l', 'With rear auto air conditioner', 'rear_heater'),
  ('fluid', 'coolant_capacity_l', 'Without rear auto air conditioner', '!rear_heater'),
  ('fluid', 'coolant_capacity_l', 'with rear air conditioner', 'rear_heater'),
  ('fluid', 'coolant_capacity_l', 'without rear air conditioner', '!rear_heater'),
  ('fluid', 'coolant_capacity_l', 'With rear air conditioning', 'rear_heater'),
  ('fluid', 'coolant_capacity_l', 'Without rear air conditioning', '!rear_heater'),
  ('fluid', 'coolant_capacity_l', 'Gasoline engine, with rear air conditioner', 'fuel_gasoline+rear_heater'),
  ('fluid', 'coolant_capacity_l', 'Gasoline engine, without rear air conditioner', 'fuel_gasoline+!rear_heater'),
  ('fluid', 'coolant_capacity_l', 'With heater, cold-climate vehicle without power heater', 'cold_climate'),
  ('fluid', 'coolant_capacity_l', 'With rear automatic air conditioning', 'rear_heater'),
  ('fluid', 'coolant_capacity_l', 'without rear automatic air conditioning', '!rear_heater'),
  ('fluid', 'coolant_capacity_l', 'Cold-climate vehicle without power heater', 'cold_climate'),
  ('fluid', 'coolant_capacity_l', 'Cold-climate vehicle with power heater', 'cold_climate'),
  ('fluid', 'washer_capacity_l', 'With rear wiper', 'rear_wiper'),
  ('fluid', 'washer_capacity_l', 'Without rear wiper', '!rear_wiper'),
  ('fluid', 'washer_capacity_l', 'with rear wiper', 'rear_wiper'),
  ('fluid', 'washer_capacity_l', 'without rear wiper', '!rear_wiper'),
  ('fluid', 'washer_capacity_l', 'With rear wiper (G''s)', 'rear_wiper'),
  ('fluid', 'washer_capacity_l', 'With rear wiper (except G''s)', 'rear_wiper'),
  ('fluid', 'washer_capacity_l', 'With rear wiper (GR SPORT)', 'rear_wiper'),
  ('tyre', 'front', 'With rear wiper, standard tyre', 'rear_wiper'),
  ('tyre', 'spare', 'With rear wiper, emergency tyre', 'rear_wiper'),
  ('fuel', 'fuel_tank_capacity', 'With rear wiper', 'rear_wiper'),
  ('fluid', 'differential_oil_grade', 'Rear differential, with LSD', 'lsd'),
  ('fluid', 'differential_oil_grade', 'Rear differential, without LSD', '!lsd'),
  ('fluid', 'differential_oil_grade', 'Rear, with LSD', 'lsd'),
  ('fluid', 'differential_oil_grade', 'Rear, without differential lock and LSD', '!diff_lock'),
  ('fluid', 'differential_oil_grade', 'With LSD', 'lsd'),
  ('fluid', 'differential_oil_grade', 'Without LSD, 4WD', 'drive_4wd+!lsd'),
  ('fluid', 'differential_oil_grade', 'Without LSD, FR', 'drive_2wd+!lsd'),
  ('fluid', 'differential_oil_capacity_l', 'Rear, with torque-sensing LSD', 'lsd'),
  ('fluid', 'differential_oil_capacity_l', 'Rear, with differential lock', 'diff_lock'),
  ('fluid', 'differential_oil_capacity_l', 'Rear differential, with LSD, standard', 'lsd'),
  ('fluid', 'differential_oil_capacity_l', 'Rear differential, with LSD, wide', 'lsd'),
  ('fluid', 'differential_oil_capacity_l', 'Rear differential, without LSD, 4WD, standard', 'drive_4wd+!lsd'),
  ('fluid', 'differential_oil_capacity_l', 'Rear differential, without LSD, FR, wide', 'drive_2wd+!lsd'),
  ('fluid', 'differential_oil_capacity_l', 'Rear differential, LSD, FR', 'drive_2wd+lsd'),
  ('fluid', 'differential_oil_capacity_l', 'Rear, normal', null),
  ('fluid', 'differential_oil_capacity_l', 'Rear', null),
  ('fluid', 'engine_oil_capacity_l', 'FR', 'drive_2wd'),
  ('fuel', 'fuel_tank_capacity', '2WD', 'drive_2wd'),
  ('fuel', 'fuel_tank_capacity', '4WD', 'drive_4wd'),
  ('fluid', 'differential_oil_capacity_l', '4WD, wide body', 'drive_4wd+printed_option'),
  ('fluid', 'differential_oil_capacity_l', 'FR, wide body', 'drive_2wd+printed_option'),
  ('fluid', 'differential_oil_capacity_l', '4WD, standard body, rear differential', 'drive_4wd+printed_option'),
  ('fluid', 'transfer_oil_capacity_l', 'Dynamic Torque Control 4WD', 'drive_4wd+printed_option'),
  ('fluid', 'transfer_oil_capacity_l', 'Dynamic Torque Vectoring AWD', 'drive_4wd+printed_option'),
  ('fuel', 'fuel_tank_capacity', 'F/F', 'drive_2wd'),
  ('fluid', 'transmission_fluid_capacity_l', 'manual', 'gearbox_manual'),
  ('fluid', 'transmission_fluid', 'automatic', 'gearbox_automatic'),
  ('fluid', 'transmission_fluid', 'automatic (CVT)', 'gearbox_automatic'),
  ('fluid', 'transmission_fluid_capacity_l', '1NZ-FE, automatic', 'gearbox_automatic'),
  ('fluid', 'transmission_fluid_capacity_l', '1NZ-FE, manual', 'gearbox_manual'),
  ('fluid', 'transmission_fluid_capacity_l', 'Manual transmission, with LSD', 'gearbox_manual+lsd'),
  ('fluid', 'coolant_capacity_l', 'Manual transmission, without rear heater', 'gearbox_manual+!rear_heater'),
  ('fluid', 'engine_oil_capacity_l', '6-SPEED AUTOMATIC GEARBOX', 'gearbox_automatic'),
  ('fluid', 'transmission_fluid_capacity_l', 'Manual transaxle (including differential)', 'gearbox_manual'),
  ('fluid', 'engine_oil_capacity_l', 'Turbo', 'turbo'),
  ('fluid', 'engine_oil_capacity_l', 'Except turbo', '!turbo'),
  ('fluid', 'engine_oil_grade', 'Diesel, JASO DL-1', 'fuel_diesel'),
  ('fluid', 'engine_oil_grade', 'Gasoline, 0W-20', 'fuel_gasoline'),
  ('tyre', 'rear', 'Long van, Just Low, full load', 'full_load'),
  ('tyre', 'rear', 'Long van, except Just Low, Super GL, full load', 'full_load'),
  ('tyre', 'rear', 'Long van, 4WD, Deluxe, full load', 'drive_4wd+full_load'),
  ('tyre', 'rear', 'Long van, Just Low, light load', 'printed_option'),
  ('tyre', 'rear', 'Van, unloaded', 'printed_option'),
  ('fluid', 'transmission_fluid_capacity_l', 'LSD equipped', 'lsd'),
  ('fluid', 'brake_fluid', 'Clutch (manual transmission)', 'gearbox_manual'),
  ('tyre', 'rear', '1.5L gasoline FF automatic, 100 kg or more load (or 4 or more passengers)', 'gearbox_automatic+drive_2wd+fuel_gasoline'),
  ('fluid', 'engine_oil_capacity_l', '1NZ-FE', null),
  ('fluid', 'coolant_capacity_l', '1NZ-FE, automatic', 'gearbox_automatic'),
  ('fluid', 'coolant_capacity_l', 'Standard vehicle, without heater', null),
  ('fluid', 'washer_capacity_l', 'RC grade', 'printed_option'),
  ('fluid', 'washer_capacity_l', 'Without steering heater', null),
  ('fluid', 'coolant_capacity_l', 'Engine, concentration 50% (-35°C)', null),
  ('bulb', 'headlamp', 'Headlamp, 12V (gasoline/LPG)', 'fuel_gasoline'),
  ('bulb', 'headlamp', 'Headlamp, 12V (gasoline, LPG)', 'fuel_gasoline'),
  ('bulb', 'headlamp', 'Headlamp, 24V (diesel)', 'fuel_diesel'),
  ('bulb', 'headlamp', 'Headlamp, halogen', 'lamp_type'),
  ('bulb', 'headlamp', 'Headlamp, LED', 'lamp_type'),
  ('bulb', 'headlamp', 'Headlamp, discharge (HID)', 'lamp_type'),
  ('bulb', 'front_turn_signal', 'Front turn signal, 12V (gasoline/LPG)', 'fuel_gasoline'),
  ('tyre', 'front', 'Front, with rear wiper', 'rear_wiper'),
  ('fuel', 'fuel_tank_capacity', 'With LSD', 'lsd'),
  ('tyre', 'front', 'Front', null),
  ('tyre', 'rear', 'Rear, normal', null),
  ('tyre', 'spare', 'Spare', null),
  ('tyre', 'rear', 'Long van, FR, Just Low, full load', 'drive_2wd+full_load'),
  ('fluid', 'coolant_capacity_l', 'With steering heater', 'printed_option'),
  ('fluid', 'coolant_capacity_l', 'With steering heater, 4WD', 'drive_4wd+printed_option'),
  ('fluid', 'coolant_capacity_l', 'Sub-radiator', 'printed_option');
-- END SHARED CONDITIONS

-- ---------------------------------------------------------------------------
-- C4c-5 / C4c-8: the one mapping, every real spelling
-- ---------------------------------------------------------------------------
do $do$
declare
  v_n integer;
  v_bad integer;
  v_row record;
begin
  select count(*) into v_n from pg_temp.condition_spellings;
  perform pg_temp.mm_assert(v_n >= 100, 'C4c-5/C4c-8: the shared spelling table is carried by this check');
  perform pg_temp.mm_assert_can_fail(v_n >= 10000, 'C4c-5/C4c-8: the spelling count');

  select count(*) into v_bad
  from pg_temp.condition_spellings s
  where private.mm_spec_condition_for(s.kind, s.key, s.printed) is distinct from s.code;
  if v_bad > 0 then
    select * into v_row
    from pg_temp.condition_spellings s
    where private.mm_spec_condition_for(s.kind, s.key, s.printed) is distinct from s.code
    limit 1;
    raise exception 'CHECK FAILED (C4c-8): "%" on %/% maps to %, expected %',
      v_row.printed, v_row.kind, v_row.key,
      coalesce(private.mm_spec_condition_for(v_row.kind, v_row.key, v_row.printed), '(null)'),
      coalesce(v_row.code, '(null)');
  end if;
  perform pg_temp.mm_assert(v_bad = 0, 'C4c-8: every shared spelling maps exactly, in the same words as the TS mapping');
  perform pg_temp.mm_assert_can_fail(
    private.mm_spec_condition_for('fluid', 'coolant_capacity_l', 'Manual transmission, with rear heater') = 'rear_heater',
    'C4c-8: one figure with two words keeps BOTH words (the narrowing one is not dropped)');
end;
$do$;

-- ---------------------------------------------------------------------------
-- C4c-5: a grade the page allows beside the recommended one is one value
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book public.maintenance_manual%ROWTYPE;
  v_car uuid;
  v_master uuid;
  v_also uuid;
  v_cls record;
  v_written integer;
  v_core_master text;
  v_core_also text;
begin
  -- A fixture book copied from a live one (its own id, title and market), so its values can clash with nothing real.
  select * into v_book from public.maintenance_manual m where m.market = 'JP' and m.status <> 'rejected' order by m.id limit 1;
  insert into public.maintenance_manual
  select (jsonb_populate_record(null::public.maintenance_manual,
            to_jsonb(v_book) || jsonb_build_object(
              'id', gen_random_uuid(), 'title', v_book.title || ' (4d check)',
              'file_key', '4d-check/' || gen_random_uuid() || '.pdf', 'file_sha256', md5(random()::text) || md5(random()::text),
              'uploaded_at', now() + interval '1 day', 'printed_date', '2099-01-01'))).*
  returning * into v_book;

  -- A fixture car copied from a live one, on the same platform, so the fixture book covers it.
  select vc.id into v_car from public.vehicle_catalog vc
  where vc.platform_id = v_book.platform_id and vc.status = 'active'
    and public.mm_manual_covers_car(v_book.id, vc.id) is null
  order by vc.id limit 1;
  if v_car is null then
    select vc.id into v_car from public.vehicle_catalog vc where vc.status = 'active' order by vc.id limit 1;
  end if;
  insert into public.vehicle_catalog
  select (jsonb_populate_record(null::public.vehicle_catalog,
            to_jsonb(vc) || jsonb_build_object('id', gen_random_uuid(), 'platform_id', v_book.platform_id,
              'chassis_code', '4D' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)))).*
  from public.vehicle_catalog vc where vc.id = v_car
  returning id into v_car;

  -- The recommended grade (0W-20) and the grade it allows beside it (5W-30), exactly as L2 stores them.
  insert into public.maintenance_manual_spec_row (manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids)
  values (v_book.id, 'fluid', 'engine_oil_grade', null, '{"value":"0W-20","also":["5W-30"]}'::jsonb, 10, 'draft', 'likely', ARRAY[v_car])
  returning id into v_master;
  insert into public.maintenance_manual_spec_row (manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids)
  values (v_book.id, 'fluid', 'engine_oil_grade', null, '{"value":"5W-30"}'::jsonb, 10, 'draft', 'likely', ARRAY[v_car])
  returning id into v_also;

  v_core_master := private.mm_spec_value_core('0W-20');
  v_core_also := private.mm_spec_value_core('5W-30');
  perform pg_temp.mm_assert(v_core_master <> v_core_also, 'C4c-5: the two fixture grades are different values');

  -- The decide rule: the allowed grade is not a second value for the car, so neither row waits as a same-book clash…
  select * into v_cls from public.mm_decide_classify(null, v_master, null, null) c;
  perform pg_temp.mm_assert(coalesce(v_cls.code, '') <> 'same_book',
    'C4c-5: the recommended grade is not a same-book clash with the grade it allows');
  perform pg_temp.mm_assert_can_fail(coalesce(v_cls.code, '') = 'same_book',
    'C4c-5: the recommended grade is really not a clash');

  -- …and the row that is only an allowed grade is not a value of its own: it is the same figure printed once more.
  select count(*) into v_written
  from public.maintenance_manual_spec_approve(v_master, ARRAY[v_car], null, 'step 4d check', null) a
  where a.refused_reason is null;
  perform pg_temp.mm_assert(v_written = 1, 'C4c-5: the recommended grade is written');
  perform pg_temp.mm_assert(
    (select s.source_note from public.catalog_spec_value s
      where s.scope = 'variant' and s.spec_key = 'engine_oil_grade' and s.vehicle_catalog_id = v_car) like '%Also allowed: 5W-30%',
    'C4c-5: the allowed grade is kept in the note of the value it belongs to ("Also allowed: 5W-30")');
  perform pg_temp.mm_assert_can_fail(
    (select s.source_note from public.catalog_spec_value s
      where s.scope = 'variant' and s.spec_key = 'engine_oil_grade' and s.vehicle_catalog_id = v_car) like '%Also allowed: 0W-40%',
    'C4c-5: the note names the grade the page allowed, not another one');
end;
$do$;

-- ---------------------------------------------------------------------------
-- C4c-6: a headless repeat names the row that already holds the figure
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book public.maintenance_manual%ROWTYPE;
  v_car uuid;
  v_headed uuid;
  v_repeat uuid;
  v_other uuid;
  v_left integer;
begin
  select * into v_book from public.maintenance_manual m where m.market = 'JP' and m.status <> 'rejected' order by m.id limit 1;
  insert into public.maintenance_manual
  select (jsonb_populate_record(null::public.maintenance_manual,
            to_jsonb(v_book) || jsonb_build_object(
              'id', gen_random_uuid(), 'title', v_book.title || ' (4d check repeat)',
              'file_key', '4d-check/' || gen_random_uuid() || '.pdf', 'file_sha256', md5(random()::text) || md5(random()::text),
              'uploaded_at', now() + interval '1 day', 'printed_date', '2099-01-01'))).*
  returning * into v_book;
  select vc.id into v_car from public.vehicle_catalog vc
  where vc.platform_id = v_book.platform_id and vc.status = 'active'
    and public.mm_manual_covers_car(v_book.id, vc.id) is null
  order by vc.id limit 1;
  if v_car is null then
    select vc.id into v_car from public.vehicle_catalog vc where vc.status = 'active' order by vc.id limit 1;
  end if;
  insert into public.vehicle_catalog
  select (jsonb_populate_record(null::public.vehicle_catalog,
            to_jsonb(vc) || jsonb_build_object('id', gen_random_uuid(), 'platform_id', v_book.platform_id,
              'chassis_code', '4D' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)))).*
  from public.vehicle_catalog vc where vc.id = v_car
  returning id into v_car;

  insert into public.maintenance_manual_spec_row (manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids, draft_note)
  values (v_book.id, 'fluid', 'engine_oil_grade', null, '{"value":"0W-20"}'::jsonb, 10, 'draft', 'likely', ARRAY[v_car], null)
  returning id into v_headed;
  insert into public.maintenance_manual_spec_row (manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids, draft_note)
  values (v_book.id, 'fluid', 'engine_oil_grade', 'reprinted', '{"value":"0W-20"}'::jsonb, 11, 'draft', 'uncertain', ARRAY[]::uuid[],
          'The page prints this figure again under another heading, and this row has no heading of its own, so Roam cannot tell which cars it is for. Choose the cars.')
  returning id into v_repeat;
  -- A third row with the same note but a DIFFERENT figure: it is not a repeat of the headed row.
  insert into public.maintenance_manual_spec_row (manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids, draft_note)
  values (v_book.id, 'fluid', 'engine_oil_grade', null, '{"value":"5W-30"}'::jsonb, 11, 'draft', 'uncertain', ARRAY[]::uuid[],
          'The page prints this figure again under another heading, and this row has no heading of its own, so Roam cannot tell which cars it is for. Choose the cars.')
  returning id into v_other;

  perform pg_temp.mm_assert(private.mm_headless_repeat_of(v_repeat) = v_headed,
    'C4c-6: the repeat is named as a repeat of the row that already holds the figure');
  perform pg_temp.mm_assert_can_fail(private.mm_headless_repeat_of(v_repeat) = v_other,
    'C4c-6: the repeat is not named as a repeat of a row with another figure');
  perform pg_temp.mm_assert(private.mm_headless_repeat_of(v_other) is null,
    'C4c-6: a row whose figure the book does not hold elsewhere is no repeat (it keeps waiting)');

  -- After the paste no draft is still a headless repeat of a row that holds the figure.
  select count(*) into v_left
  from public.maintenance_manual_spec_row s
  where s.status = 'draft'
    and COALESCE(s.draft_note, '') ~* 'prints this figure again under another heading'
    and private.mm_headless_repeat_of(s.id) is not null
    and s.id <> v_repeat;
  perform pg_temp.mm_assert(v_left = 0,
    'C4c-6: the paste set every headless repeat aside, so no draft is left repeating a placed figure');
  perform pg_temp.mm_assert_can_fail(v_left = 999, 'C4c-6: no draft repeat is left (the count can be wrong)');
end;
$do$;

-- ---------------------------------------------------------------------------
-- C4c-7: the data the car page and the check screen read
-- ---------------------------------------------------------------------------
do $do$
declare
  v_n integer;
  v_bad integer;
  v_name text;
  v_car uuid;
begin
  select count(*) into v_n from public.catalog_spec_value_option o
  join public.spec_condition c on c.code = o.condition_code
  where btrim(o.value) <> '' and btrim(c.name) <> '';
  perform pg_temp.mm_assert(v_n > 0, 'C4c-7: every option figure has its condition and the name a person reads');
  perform pg_temp.mm_assert_can_fail(v_n = 0, 'C4c-7: there are option figures to show');

  -- One real option figure, as the car page reads it: "7.2 L — Cold climate specification".
  select o.vehicle_catalog_id into v_car
  from public.catalog_spec_value_option o join public.spec_condition c on c.code = o.condition_code
  where o.condition_code = 'cold_climate' order by o.verified_at desc limit 1;
  if v_car is null then
    select o.vehicle_catalog_id into v_car from public.catalog_spec_value_option o order by o.verified_at desc limit 1;
  end if;
  select c.name into v_name
  from public.catalog_spec_value_option o join public.spec_condition c on c.code = o.condition_code
  where o.vehicle_catalog_id = v_car order by o.verified_at desc limit 1;
  perform pg_temp.mm_assert(btrim(COALESCE(v_name, '')) <> '',
    'C4c-7: the condition under an option figure has a name, so the page can write "<value> — <condition>"');
  perform pg_temp.mm_assert_can_fail(v_name = 'Not a condition', 'C4c-7: the condition name is the list''s, never a placeholder');
end;
$do$;

-- ---------------------------------------------------------------------------
-- C4c-8: two words on one figure — the narrowing word filters the car, the option word is the condition
-- ---------------------------------------------------------------------------
do $do$
declare
  v_manual record;
  v_auto record;
  v_both record;
begin
  -- Real cars, read from the catalogue: one with a manual gearbox only, one with an automatic only, one with both.
  select vc.* into v_manual from public.vehicle_catalog vc
  where private.mm_condition_state('gearbox_manual', vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
          concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel)) = 'base'
    and private.mm_condition_state('gearbox_automatic', vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
          concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel)) = 'other'
  order by vc.id limit 1;
  select vc.* into v_auto from public.vehicle_catalog vc
  where private.mm_condition_state('gearbox_automatic', vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
          concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel)) = 'base'
    and private.mm_condition_state('gearbox_manual', vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
          concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel)) = 'other'
  order by vc.id limit 1;
  select vc.* into v_both from public.vehicle_catalog vc
  where private.mm_condition_state('gearbox_manual', vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
          concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel)) = 'option'
  order by vc.id limit 1;
  perform pg_temp.mm_assert(v_manual.id is not null and v_auto.id is not null,
    'C4c-8: the catalogue holds a manual-only car and an automatic-only car to prove the narrowing on');

  -- "Manual transmission, with rear heater": the manual car takes the rear-heater option, the automatic car is not the
  -- figure's car at all, and a car recorded with both (or none) takes it as the option too.
  perform pg_temp.mm_assert(
    private.mm_condition_for_car('fluid', 'coolant_capacity_l', 'Manual transmission, with rear heater',
      v_manual.drivetrain::text, v_manual.transmission::text, v_manual.engine_type::text,
      concat_ws(' ', v_manual.fuel_type, v_manual.fuel_category, v_manual.fuel)) = 'rear_heater',
    'C4c-8: the narrowing word keeps the manual car, and the option word is the condition it is stored under');
  perform pg_temp.mm_assert_can_fail(
    private.mm_condition_for_car('fluid', 'coolant_capacity_l', 'Manual transmission, with rear heater',
      v_auto.drivetrain::text, v_auto.transmission::text, v_auto.engine_type::text,
      concat_ws(' ', v_auto.fuel_type, v_auto.fuel_category, v_auto.fuel)) = 'rear_heater',
    'C4c-8: an automatic-only car never takes the manual figure');
  perform pg_temp.mm_assert(
    private.mm_condition_for_car('fluid', 'coolant_capacity_l', 'Manual transmission, with rear heater',
      v_auto.drivetrain::text, v_auto.transmission::text, v_auto.engine_type::text,
      concat_ws(' ', v_auto.fuel_type, v_auto.fuel_category, v_auto.fuel)) = '~',
    'C4c-8: an automatic-only car is not the manual figure''s car (~), so the writer refuses it');
  if v_both.id is not null then
    perform pg_temp.mm_assert(
      private.mm_condition_for_car('fluid', 'coolant_capacity_l', 'Manual transmission, with rear heater',
        v_both.drivetrain::text, v_both.transmission::text, v_both.engine_type::text,
        concat_ws(' ', v_both.fuel_type, v_both.fuel_category, v_both.fuel)) = 'rear_heater',
      'C4c-8: a car recorded with both gearboxes takes the figure as the rear-heater option (the option word wins)');
  end if;

  -- Two option words on one figure: Roam must not pick one. Batch C3: the figure is ONE option the page prints by name.
  perform pg_temp.mm_assert(
    private.mm_spec_condition_for('fluid', 'coolant_capacity_l', 'Cold climate specification, with rear heater') = 'printed_option',
    'C4c-8 / Batch C3: two option words are one printed option, never one of the two');
  perform pg_temp.mm_assert_can_fail(
    private.mm_spec_condition_for('fluid', 'coolant_capacity_l', 'Cold climate specification, with rear heater') = 'rear_heater',
    'C4c-8: two option words are never read as one');

  -- Step 5b item 3 reverses this: an option word is an option on ANY key, so a rear wiper on a tyre is that tyre's
  -- option instead of a wait (supabase/tests/mm_step5b_CHECK.sql 5b-3).
  perform pg_temp.mm_assert(
    private.mm_spec_condition_for('tyre', 'front', 'With rear wiper, standard tyre') = 'rear_wiper',
    'C4c-8 + 5b-3: a known option word on another key is that figure''s option');

  -- A single word keeps its 4c meaning (the change only ADDS the words that were dropped).
  perform pg_temp.mm_assert(
    private.mm_spec_condition_for('fluid', 'differential_oil_grade', 'Without LSD, 4WD') = 'drive_4wd+!lsd',
    'C4c-8: a narrowing word and a "without" word are both carried');
end;
$do$;

-- ---------------------------------------------------------------------------
-- C4c-9: clutch fluid belongs to the cars with a manual gearbox
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book public.maintenance_manual%ROWTYPE;
  v_src public.vehicle_catalog%ROWTYPE;
  v_manual uuid;
  v_auto uuid;
  v_row uuid;
  v_written integer;
  v_refused integer;
begin
  -- A fixture book whose own platform holds a manual-only car, so the clutch-fixture car exists and the book covers it.
  select * into v_book from public.maintenance_manual m
  where m.market = 'JP' and m.status <> 'rejected'
    and exists (select 1 from public.vehicle_catalog vc
                where vc.platform_id = m.platform_id and vc.status = 'active'
                  and private.mm_condition_state('gearbox_manual', vc.drivetrain::text, vc.transmission::text,
                        vc.engine_type::text, concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel)) = 'base')
  order by m.id limit 1;
  insert into public.maintenance_manual
  select (jsonb_populate_record(null::public.maintenance_manual,
            to_jsonb(v_book) || jsonb_build_object(
              'id', gen_random_uuid(), 'title', v_book.title || ' (4d check clutch)',
              'file_key', '4d-check/' || gen_random_uuid() || '.pdf', 'file_sha256', md5(random()::text) || md5(random()::text),
              'uploaded_at', now() + interval '1 day', 'printed_date', '2099-01-01'))).*
  returning * into v_book;

  -- A manual-only car of the book's platform, copied into the catalogue for the fixture.
  select vc.* into v_src from public.vehicle_catalog vc
  where public.mm_manual_covers_car(v_book.id, vc.id) is null
    and private.mm_condition_state('gearbox_manual', vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
          concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel)) = 'base'
  order by vc.id limit 1;
  if v_src.id is null then
    select vc.* into v_src from public.vehicle_catalog vc
    where vc.status = 'active' and vc.platform_id = v_book.platform_id
      and private.mm_condition_state('gearbox_manual', vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
            concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel)) = 'base'
    order by vc.id limit 1;
  end if;
  if v_src.id is null then
    raise exception 'CHECK FAILED (C4c-9): no manual-only car in the live catalogue to copy a fixture from.';
  end if;
  insert into public.vehicle_catalog
  select (jsonb_populate_record(null::public.vehicle_catalog, to_jsonb(v_src) || jsonb_build_object('id', gen_random_uuid(),
              'chassis_code', '4D' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)))).*
  from public.vehicle_catalog vc where vc.id = v_src.id
  returning id into v_manual;

  select vc.* into v_src from public.vehicle_catalog vc
  where public.mm_manual_covers_car(v_book.id, vc.id) is null
    and private.mm_condition_state('gearbox_automatic', vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
          concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel)) = 'base'
    and private.mm_condition_state('gearbox_manual', vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
          concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel)) = 'other'
  order by vc.id limit 1;
  if v_src.id is not null then
    insert into public.vehicle_catalog
    select (jsonb_populate_record(null::public.vehicle_catalog, to_jsonb(v_src) || jsonb_build_object('id', gen_random_uuid(),
              'chassis_code', '4D' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)))).*
    from public.vehicle_catalog vc where vc.id = v_src.id
    returning id into v_auto;
  end if;

  -- The rule, car by car: manual only = the base value; both = under `gearbox_manual`; automatic only = not its car.
  perform pg_temp.mm_assert(
    private.mm_spec_condition_of('fluid', 'brake_fluid', 'Clutch fluid', v_manual) is null,
    'C4c-9: a manual-only car takes the clutch figure as its base value');
  perform pg_temp.mm_assert_can_fail(
    private.mm_spec_condition_of('fluid', 'brake_fluid', 'Clutch fluid', v_manual) = 'gearbox_manual',
    'C4c-9: a manual-only car needs no option row for it');
  if v_auto is not null then
    perform pg_temp.mm_assert(
      private.mm_spec_condition_of('fluid', 'brake_fluid', 'Clutch fluid', v_auto) = '~',
      'C4c-9: an automatic-only car is not the clutch figure''s car');
    perform pg_temp.mm_assert_can_fail(
      private.mm_spec_condition_of('fluid', 'brake_fluid', 'Clutch fluid', v_auto) is null,
      'C4c-9: an automatic-only car is really turned away');
  end if;

  -- The writer writes it under `clutch_fluid` for the manual car…
  insert into public.maintenance_manual_spec_row (manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids)
  values (v_book.id, 'fluid', 'brake_fluid', 'Clutch fluid', '{"value":"Toyota Genuine Brake Fluid 2500H-A"}'::jsonb, 12, 'draft', 'likely', ARRAY[v_manual])
  returning id into v_row;
  select count(*) into v_written
  from public.maintenance_manual_spec_approve(v_row, ARRAY[v_manual], null, 'step 4d check', null) a
  where a.refused_reason is null;
  perform pg_temp.mm_assert(v_written = 1, 'C4c-9: the clutch figure is written for the manual car');
  perform pg_temp.mm_assert(
    (select s.value from public.catalog_spec_value s
      where s.scope = 'variant' and s.spec_key = 'clutch_fluid' and s.vehicle_catalog_id = v_manual) = 'Toyota Genuine Brake Fluid 2500H-A',
    'C4c-9: the clutch figure is written under its own key, never over the car''s brake fluid');
  perform pg_temp.mm_assert_can_fail(
    (select s.value from public.catalog_spec_value s
      where s.scope = 'variant' and s.spec_key = 'brake_fluid' and s.vehicle_catalog_id = v_manual) is not null,
    'C4c-9: the car''s brake_fluid stays empty');

  -- …and refuses the automatic-only car (CR-06: the refusal names the car, the value is kept).
  if v_auto is not null then
    insert into public.maintenance_manual_spec_row (manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids)
    values (v_book.id, 'fluid', 'brake_fluid', 'Clutch fluid', '{"value":"DOT4 CLASS6"}'::jsonb, 13, 'draft', 'likely', ARRAY[v_auto])
    returning id into v_row;
    select count(*) into v_refused
    from public.maintenance_manual_spec_approve(v_row, ARRAY[v_auto], null, 'step 4d check', null) a
    where a.refused_reason is not null and a.changed = false;
    perform pg_temp.mm_assert(v_refused = 1, 'C4c-9: the writer refuses an automatic-only car and says why');
    perform pg_temp.mm_assert_can_fail(v_refused = 0, 'C4c-9: the refusal is really a refusal');
  end if;
end;
$do$;

-- ---------------------------------------------------------------------------
-- C4c-10: the plain sentence names the word
-- ---------------------------------------------------------------------------
do $do$
declare
  v_n integer;
  v_word text;
begin
  select count(*) into v_n from public.spec_condition c where btrim(COALESCE(c.word, '')) = '';
  perform pg_temp.mm_assert(v_n = 0, 'C4c-10: every condition carries the word a plain sentence names ("no diesel version")');
  select c.word into v_word from public.spec_condition c where c.code = 'fuel_diesel';
  perform pg_temp.mm_assert(v_word = 'diesel', 'C4c-10: the diesel sentence says "no diesel version"');
  perform pg_temp.mm_assert_can_fail(v_word = 'petrol', 'C4c-10: the word is the condition''s own, not another''s');
  select c.word into v_word from public.spec_condition c where c.code = 'drive_4wd';
  perform pg_temp.mm_assert(v_word = '4WD', 'C4c-10: the 4WD sentence says "no 4WD version"');
end;
$do$;

-- ---------------------------------------------------------------------------
-- C4c-11: a value under the wrong key is moved by the one writer
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book public.maintenance_manual%ROWTYPE;
  v_src public.vehicle_catalog%ROWTYPE;
  v_car uuid;
  v_row uuid;
  v_run uuid;
  v_write bigint;
  v_restored integer;
  v_now text;
  v_classified integer;
  v_undo record;
  v_status text;
begin
  -- A fixture book whose own platform holds a manual-only car, so the clutch-fixture car exists and the book covers it.
  select * into v_book from public.maintenance_manual m
  where m.market = 'JP' and m.status <> 'rejected'
    and exists (select 1 from public.vehicle_catalog vc
                where vc.platform_id = m.platform_id and vc.status = 'active'
                  and private.mm_condition_state('gearbox_manual', vc.drivetrain::text, vc.transmission::text,
                        vc.engine_type::text, concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel)) = 'base')
  order by m.id limit 1;
  insert into public.maintenance_manual
  select (jsonb_populate_record(null::public.maintenance_manual,
            to_jsonb(v_book) || jsonb_build_object(
              'id', gen_random_uuid(), 'title', v_book.title || ' (4d check rekey)',
              'file_key', '4d-check/' || gen_random_uuid() || '.pdf', 'file_sha256', md5(random()::text) || md5(random()::text),
              'uploaded_at', now() + interval '1 day', 'printed_date', '2099-01-01'))).*
  returning * into v_book;
  select vc.* into v_src from public.vehicle_catalog vc
  where public.mm_manual_covers_car(v_book.id, vc.id) is null
    and private.mm_condition_state('gearbox_manual', vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
          concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel)) = 'base'
  order by vc.id limit 1;
  if v_src.id is null then
    select vc.* into v_src from public.vehicle_catalog vc
    where vc.status = 'active' and vc.platform_id = v_book.platform_id
      and private.mm_condition_state('gearbox_manual', vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
            concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel)) = 'base'
    order by vc.id limit 1;
  end if;
  if v_src.id is null then
    raise exception 'CHECK FAILED (C4c-11): no manual-only car in the live catalogue to copy a fixture from.';
  end if;
  insert into public.vehicle_catalog
  select (jsonb_populate_record(null::public.vehicle_catalog, to_jsonb(v_src) || jsonb_build_object('id', gen_random_uuid(),
              'chassis_code', '4D' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)))).*
  from public.vehicle_catalog vc where vc.id = v_src.id
  returning id into v_car;

  -- The car's real brake fluid, and the clutch figure that Step 4c's mapping wrote over it (under the brake key).
  insert into public.catalog_spec_value (spec_key, scope, vehicle_catalog_id, value, trust, trust_route, evidence_url, source_note)
  values ('brake_fluid', 'variant', v_car, 'DOT 3', 'confirmed', 'maker_document', 'r2:private/4d-check/fixture.pdf', 'the car''s own brake fluid');
  insert into public.maintenance_manual_spec_row (manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids)
  values (v_book.id, 'fluid', 'brake_fluid', 'Manual transmission, clutch', '{"value":"DOT4 CLASS6"}'::jsonb, 14, 'active', 'confirmed', ARRAY[v_car])
  returning id into v_row;
  update public.catalog_spec_value s set value = 'DOT4 CLASS6'
  where s.scope = 'variant' and s.spec_key = 'brake_fluid' and s.vehicle_catalog_id = v_car;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'spec_approve', 'catalog_spec_value', v_car::text,
          jsonb_build_object('spec_key', 'brake_fluid', 'value', 'DOT 3'),
          jsonb_build_object('spec_key', 'brake_fluid', 'value', 'DOT4 CLASS6', 'spec_row_id', v_row::text,
                             'vehicle_catalog_id', v_car::text, 'manual_id', v_book.id::text, 'pdf_page', 14))
  returning id into v_write;

  perform pg_temp.mm_assert(
    (select s.value from public.catalog_spec_value s where s.spec_key = 'brake_fluid' and s.vehicle_catalog_id = v_car) = 'DOT4 CLASS6',
    'C4c-11: the fixture starts with the clutch figure sitting under the brake key');
  perform pg_temp.mm_assert_can_fail(
    (select s.value from public.catalog_spec_value s where s.spec_key = 'brake_fluid' and s.vehicle_catalog_id = v_car) = 'DOT 3',
    'C4c-11: the fixture really is under the wrong key');

  insert into public.mm_decide_run (mode, source, stopped)
  values ('apply', 'manual', 'Step 4d check: move one value')
  returning id into v_run;

  v_restored := private.mm_rekey_move(v_row, v_run);
  perform pg_temp.mm_assert(v_restored = 1, 'C4c-11: the car''s old-key value is put back from the history');

  select s.value into v_now from public.catalog_spec_value s where s.spec_key = 'brake_fluid' and s.vehicle_catalog_id = v_car;
  perform pg_temp.mm_assert(v_now = 'DOT 3', 'C4c-11: the brake key holds the brake fluid again');
  perform pg_temp.mm_assert_can_fail(v_now = 'DOT4 CLASS6', 'C4c-11: the clutch figure is really gone from the brake key');

  perform pg_temp.mm_assert(
    (select s.value from public.catalog_spec_value s where s.spec_key = 'clutch_fluid' and s.vehicle_catalog_id = v_car) = 'DOT4 CLASS6',
    'C4c-11: the value itself is written through the one writer under its own key');
  perform pg_temp.mm_assert_can_fail(
    (select s.value from public.catalog_spec_value s where s.spec_key = 'clutch_fluid' and s.vehicle_catalog_id = v_car) = 'DOT 3',
    'C4c-11: its own key holds the clutch figure');

  select s.status into v_status from public.maintenance_manual_spec_row s where s.id = v_row;
  perform pg_temp.mm_assert(v_status = 'active', 'C4c-11: the value is active again, on its own key');
  perform pg_temp.mm_assert(
    (select s.approval_run_id from public.maintenance_manual_spec_row s where s.id = v_row) = v_run,
    'C4c-11: the move belongs to one run, so it can be undone');
  perform pg_temp.mm_assert(
    (select count(*) from public.dominion_audit_log a
      where a.action = 'spec_approve' and a.table_name = 'catalog_spec_value'
        and a.after ->> 'spec_key' = 'brake_fluid' and a.after ->> 'vehicle_catalog_id' = v_car::text
        and a.after ->> 'restored_from_history' = v_write::text) = 1,
    'C4c-11: the restore is its own history line, naming the write it puts back');

  -- The undo path: the run puts the move back (the value returns to draft and leaves its own key).
  select * into v_undo from public.mm_decide_undo(v_run, null);
  perform pg_temp.mm_assert(v_undo.rows_returned = 1, 'C4c-11: the run''s undo returns the moved value');
  perform pg_temp.mm_assert_can_fail(v_undo.rows_returned = 0, 'C4c-11: the undo really returns it');
  perform pg_temp.mm_assert(
    (select count(*) from public.catalog_spec_value s where s.spec_key = 'clutch_fluid' and s.vehicle_catalog_id = v_car) = 0,
    'C4c-11: the undo takes the written value back');
  perform pg_temp.mm_assert(
    (select s.status from public.maintenance_manual_spec_row s where s.id = v_row) = 'draft',
    'C4c-11: the undo returns the value to draft');
end;
$do$;

select 'STEP 4d CHECK PASSED (C4c-5..C4c-11)' as result;

rollback;

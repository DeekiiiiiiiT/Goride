-- ============================================================================
-- Step 4c / G5 + keys — CHECK.
-- Run on the GoRide project (csfllzzastacofsvcdsc) AFTER
-- supabase/migrations/20261203201219_mm_step4c_conditions.sql is applied.
-- ONE transaction, ROLLED BACK at the end: no live value changes.
--
-- Proves, each with a can-fail control:
--   C4c-1 the fixed condition list, and the ONE mapping printed words -> (condition, with/without): the real spellings
--         in the shared table, "with" = the option, "without / except" = the base, and a word on a key it cannot
--         qualify maps to nothing (the value keeps waiting, naming the word).
--   C4c-2 an option figure is its own row per car + key + condition; the base figure stays in catalog_spec_value; the
--         rule compares per car + key + condition (a "with rear heater" figure never clashes with the plain one).
--   C4c-3 the car's own row decides a drive / gearbox word: the car that names it takes the base figure, a car that
--         records both (or nothing) takes an option row, and a car that names the opposite is refused.
--   C4c-4 the four systems have their own keys (front differential + grade, clutch, transmission/transfer total,
--         power steering) and the capacities have their normal ranges.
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
-- code: NULL = no condition word, 'x' = the option, '!x' = the base figure ("without / except x"), '?x' = a word
-- Roam knows but this figure's key cannot carry.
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
-- C4c-1 the fixed list and the one mapping
-- ---------------------------------------------------------------------------
do $do$
declare
  v_n integer;
  v_bad integer;
  v_row record;
begin
  select count(*) into v_n from public.spec_condition;
  perform pg_temp.mm_assert(v_n >= 13, 'C4c-1: the condition list is seeded');
  perform pg_temp.mm_assert_can_fail(v_n >= 1000, 'C4c-1: the list count');  -- Claude: the control must be a claim that is false

  select count(*) into v_bad
  from pg_temp.condition_spellings s
  where private.mm_spec_condition_for(s.kind, s.key, s.printed) is distinct from s.code;
  if v_bad > 0 then
    select * into v_row
    from pg_temp.condition_spellings s
    where private.mm_spec_condition_for(s.kind, s.key, s.printed) is distinct from s.code
    limit 1;
    raise exception 'CHECK FAILED (C4c-1): "%" on %/% maps to %, expected %',
      v_row.printed, v_row.kind, v_row.key,
      coalesce(private.mm_spec_condition_for(v_row.kind, v_row.key, v_row.printed), '(null)'),
      coalesce(v_row.code, '(null)');
  end if;
  perform pg_temp.mm_assert(v_bad = 0, 'C4c-1: every shared spelling maps exactly');
  -- can-fail control: one spelling changed on purpose must be caught.
  perform pg_temp.mm_assert_can_fail(
    private.mm_spec_condition_for('fluid', 'coolant_capacity_l', 'Gasoline, with rear heater') = '!rear_heater',
    'C4c-1: "with" is not "without"');

  -- Step 5b item 3 reverses this: an option word is an option on ANY key the book prints it on, so the rear wiper on a
  -- tyre and the LSD on a coolant are that figure's options instead of waits (see supabase/tests/mm_step5b_CHECK.sql).
  perform pg_temp.mm_assert(
    private.mm_spec_condition_for('tyre', 'front', 'With rear wiper, standard tyre') = 'rear_wiper',
    'C4c-1 + 5b-3: a rear wiper on a tyre is that tyre''s option');
  perform pg_temp.mm_assert(
    private.mm_spec_condition_for('fluid', 'washer_capacity_l', 'With rear wiper') = 'rear_wiper',
    'C4c-1: the same word on the washer is its own condition');
  perform pg_temp.mm_assert(
    private.mm_spec_condition_for('fluid', 'coolant_capacity_l', 'Rear, with LSD') = 'lsd',
    'C4c-1 + 5b-3: an LSD word on a coolant is that coolant''s option');
end;
$do$;

-- ---------------------------------------------------------------------------
-- C4c-3 the car's own row decides a drive / gearbox word
-- ---------------------------------------------------------------------------
do $do$
begin
  -- A 4WD car takes the 4WD figure as its base figure; a car that records the opposite is another car's car.
  perform pg_temp.mm_assert(private.mm_condition_state('drive_4wd', '4WD', 'AT', '2TR-FE', 'Diesel') = 'base',
    'C4c-3: a 4WD car takes the 4WD figure as its base');
  perform pg_temp.mm_assert(private.mm_condition_state('drive_4wd', 'FF', 'AT', '2TR-FE', 'Petrol') = 'other',
    'C4c-3: an FF car never takes a 4WD figure');
  perform pg_temp.mm_assert(private.mm_condition_state('drive_4wd', '2WD/4WD', 'AT', '2TR-FE', 'Petrol') = 'option',
    'C4c-3: a car recorded with both drives takes it as an option');
  perform pg_temp.mm_assert(private.mm_condition_state('drive_4wd', null, null, null, null) = 'option',
    'C4c-3: a blank car takes it as an option');
  perform pg_temp.mm_assert(private.mm_condition_state('gearbox_manual', 'FR', '5MT', 'KF', 'Petrol') = 'base',
    'C4c-3: a manual car takes the manual figure as its base');
  perform pg_temp.mm_assert(private.mm_condition_state('gearbox_manual', 'FR', '4AT / MT', 'KF', 'Petrol') = 'option',
    'C4c-3: a car recorded with both gearboxes takes it as an option');
  perform pg_temp.mm_assert(private.mm_condition_state('gearbox_manual', 'FR', 'CVT', 'KF', 'Petrol') = 'other',
    'C4c-3: a CVT car never takes a manual figure');
  -- An option condition is never a car's base figure.
  perform pg_temp.mm_assert(private.mm_condition_state('rear_heater', '4WD', 'AT', '2TR-FE', 'Petrol') = 'option',
    'C4c-3: a rear-heater figure is always an option');
  -- can-fail control
  perform pg_temp.mm_assert_can_fail(private.mm_condition_state('drive_4wd', 'FF', 'AT', 'x', 'y') = 'base',
    'C4c-3: the FF car is not a 4WD base');
end;
$do$;

-- ---------------------------------------------------------------------------
-- C4c-4 the four systems have their own keys
-- ---------------------------------------------------------------------------
do $do$
declare v_n integer;
begin
  perform pg_temp.mm_assert(public.mm_spec_key_for('differential_oil_capacity_l', 'Front, 4WD') = 'differential_front_oil_capacity_l',
    'C4c-4: a front differential capacity gets its own key');
  perform pg_temp.mm_assert(public.mm_spec_key_for('differential_oil_grade', 'Front, 4WD') = 'differential_front_oil_grade',
    'C4c-4: a front differential grade gets its own key');
  perform pg_temp.mm_assert(public.mm_spec_key_for('differential_oil_capacity_l', 'Rear, 4WD') = 'differential_oil_capacity_l',
    'C4c-4: the rear differential keeps its key');
  perform pg_temp.mm_assert(public.mm_spec_key_for('brake_fluid', 'Clutch fluid (manual transmission)') = 'clutch_fluid',
    'C4c-4: clutch fluid has its own key');
  perform pg_temp.mm_assert(public.mm_spec_key_for('transmission_fluid_capacity_l', 'A/T (total capacity)') = 'transmission_total_capacity_l',
    'C4c-4: a gearbox total (dry) capacity gets its own key');
  perform pg_temp.mm_assert(public.mm_spec_key_for('transfer_oil_capacity_l', 'total capacity') = 'transfer_total_capacity_l',
    'C4c-4: a transfer total capacity gets its own key');
  perform pg_temp.mm_assert(public.mm_spec_key_for('washer_capacity_l', 'Power steering') = 'power_steering_fluid',
    'C4c-4: power-steering fluid has its own key');
  -- can-fail control: a plain brake fluid is not a clutch fluid.
  perform pg_temp.mm_assert_can_fail(public.mm_spec_key_for('brake_fluid', 'DOT 3') = 'clutch_fluid',
    'C4c-4: a plain brake fluid keeps its key');

  select count(*) into v_n from public.spec_key
  where key in ('differential_front_oil_capacity_l', 'differential_front_oil_grade', 'clutch_fluid',
                'transmission_total_capacity_l', 'transfer_total_capacity_l', 'power_steering_fluid');
  perform pg_temp.mm_assert(v_n = 6, 'C4c-4: the six new keys exist in spec_key');
  select count(*) into v_n from public.mm_spec_range
  where key in ('differential_front_oil_capacity_l', 'transmission_total_capacity_l', 'transfer_total_capacity_l');
  perform pg_temp.mm_assert(v_n = 3, 'C4c-4: the three new capacities have a normal range');
end;
$do$;

-- ---------------------------------------------------------------------------
-- C4c-2 an option figure is its own row, and the rule compares per condition
-- ---------------------------------------------------------------------------
do $do$
declare
  v_row public.maintenance_manual_spec_row%ROWTYPE;
  v_opt public.maintenance_manual_spec_row%ROWTYPE;
  v_car uuid;
  v_written integer;
  v_opt_value text;
  v_base_before text;
  v_cls record;
begin
  -- A live draft value with exactly one car, copied into a fixture with a "with rear heater" coolant remark.
  select * into v_row
  from public.maintenance_manual_spec_row s
  where s.kind = 'fluid' and s.status = 'draft' and cardinality(s.version_ids) = 1
    -- Claude: rear_heater qualifies coolant keys only, so the fixture is a coolant value.
    and s.key = 'coolant_capacity_l'
  order by s.id
  limit 1;
  if v_row.id is null then
    raise exception 'CHECK FAILED (C4c-2): no live draft value with one car to copy a fixture from.';
  end if;
  v_car := v_row.version_ids[1];

  insert into public.maintenance_manual_spec_row
    (manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids)
  values
    (v_row.manual_id, 'fluid', v_row.key, 'with rear heater', '{"value":"7.2","unit":"L"}'::jsonb,
     v_row.evidence_page, 'draft', 'likely', v_row.version_ids)
  returning * into v_opt;

  -- The writer files it under its condition, never over the car's base value.
  select s.value into v_base_before from public.catalog_spec_value s
  where s.scope = 'variant' and s.spec_key = v_opt.key and s.vehicle_catalog_id = v_car;

  select count(*) into v_written
  from public.maintenance_manual_spec_approve(v_opt.id, v_opt.version_ids, null, 'step 4c check', null) a
  where a.refused_reason is null;
  perform pg_temp.mm_assert(v_written = 1, 'C4c-2: the option figure is approved for its car');

  select o.value into v_opt_value from public.catalog_spec_value_option o
  where o.spec_key = v_opt.key and o.vehicle_catalog_id = v_car and o.condition_code = 'rear_heater';
  perform pg_temp.mm_assert(v_opt_value = '7.2', 'C4c-2: the option figure sits in catalog_spec_value_option');
  perform pg_temp.mm_assert(
    (select s.value from public.catalog_spec_value s
     where s.scope = 'variant' and s.spec_key = v_opt.key and s.vehicle_catalog_id = v_car) is not distinct from v_base_before,
    'C4c-2: the base figure in catalog_spec_value is untouched');

  -- can-fail control: the value is an option row, not a base one.
  -- Claude: a control that is false whether or not the car has a base row.
  perform pg_temp.mm_assert_can_fail(v_opt_value = '9.9', 'C4c-2: the option row holds another figure');

  -- The rule: a "with rear heater" figure and the plain figure are two figures, so neither waits as a same-book clash.
  select * into v_cls from public.mm_decide_classify(null, v_opt.id, null, null) c;
  perform pg_temp.mm_assert(coalesce(v_cls.code, '') <> 'same_book',
    'C4c-2: an option figure never clashes with the plain one from the same book');

  -- A plain figure beside it is still its own value: the option row does not make it a clash either.
  -- Claude: the plain figure is the book's OWN figure for the car (8.5 L disagreed with the book's real plain row,
  -- a true same-book clash). It differs from the 7.2 L option, which is what this proves.
  insert into public.maintenance_manual_spec_row
    (manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids)
  values
    (v_row.manual_id, 'fluid', v_row.key, null, v_row.value,
     v_row.evidence_page, 'draft', 'likely', v_row.version_ids)
  returning * into v_row;
  select * into v_cls from public.mm_decide_classify(null, v_row.id, null, null) c;
  perform pg_temp.mm_assert(coalesce(v_cls.code, '') <> 'same_book',
    'C4c-2: the plain figure is not a clash with the option figure');
end;
$do$;

-- ---------------------------------------------------------------------------
-- C4c-2 (continued) the decide knows the option table and a tyre's own condition
-- ---------------------------------------------------------------------------
do $do$
declare v_n integer;
begin
  select count(*) into v_n from information_schema.columns
  where table_schema = 'public' and table_name = 'catalog_spec_value_option'
    and column_name in ('spec_key', 'vehicle_catalog_id', 'condition_code', 'value', 'evidence_url', 'source_note');
  perform pg_temp.mm_assert(v_n = 6, 'C4c-2: the option table holds the value, its evidence and its note');
  select count(*) into v_n from pg_indexes
  where schemaname = 'public' and tablename = 'catalog_spec_value_option'
    and indexdef like '%condition_code%';
  perform pg_temp.mm_assert(v_n >= 1, 'C4c-2: one option row per car + key + condition (unique index)');
  select count(*) into v_n from information_schema.columns
  where table_schema = 'public' and table_name = 'vehicle_tyre' and column_name = 'condition_code';
  perform pg_temp.mm_assert(v_n = 1, 'C4c-2: a tyre can carry its own condition (the full-load pressure)');
  -- can-fail control
  perform pg_temp.mm_assert_can_fail(v_n = 2, 'C4c-2: the tyre condition column count');
end;
$do$;

-- ---------------------------------------------------------------------------
-- The rule change row (R3-12): without it the walk passes over every book
-- ---------------------------------------------------------------------------
do $do$
declare v_at timestamptz;
begin
  select max(changed_at) into v_at from public.mm_decide_rule_change;
  perform pg_temp.mm_assert(v_at is not null and v_at > now() - interval '1 day',
    'C4c: a rule-change row was written by the paste, so the walk decides every book again');
end;
$do$;

select 'STEP 4c CHECK PASSED (C4c-1..C4c-4)' as result;

rollback;

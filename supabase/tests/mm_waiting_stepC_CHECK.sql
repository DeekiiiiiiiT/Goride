-- ============================================================================
-- Step C — "both figures, each with its label" (W-04, W-05, W-06, W-07, W-10, W-11) — CHECK.
-- Run AFTER supabase/migrations/20261205165620_mm_waiting_stepc_placement.sql is applied.
-- ONE transaction, ROLLED BACK at the end: no live value changes, and every fixture book, car and value it makes
-- disappears when it rolls back.
--
-- It prints PASS or FAIL for each item (the last result is the list):
--   C-1  W-04: two figures of one item under DIFFERENT printed labels are not a clash (both are kept); the SAME label
--        with a different figure is a real clash, in one book and across two books.
--   C-2  W-04 tyres: one size with two labelled pressures (a trim, a load) is not a clash; the same label with a
--        different pressure is.
--   C-3  W-05: two oil-grade rows whose grade sets overlap are one answer; sets that share no grade clash; two books
--        whose sets share a grade agree.
--   C-4  W-06: halogen and LED of one lamp are two figures (a label); the lamp's own words pick the position, not the
--        words after them; the beam word of the same lamp still picks the beam.
--   C-5  W-07: the power-steering fluid and its capacity are two items, the rear-motor transaxle is not the gearbox, a
--        footnote mark is not a condition, and the re-key pass moves those rows once (never twice).
--   C-6  W-10: "Front" / "Rear" become the item (the front washer tank) and stop being a condition or a label.
--   C-7  W-11: every lamp name the live library waited on maps, an unknown lamp still waits (null, never a guess).
--   C-8  W-04 / W-06: the ONE writer writes both labelled figures with their labels, and Undo takes each back by its
--        own label (both on one car, one at a time).
--   C-9  the paced re-key pass: a few books a call, and it says where to carry on.
--
-- Can-fail controls: every assertion is paired with a check of the OPPOSITE answer, which must be false, so a check
-- that would pass either way fails loudly. The fixtures are books and cars of their own make and model, and each item
-- has its own model, so nothing on live answers for them and no item leaks into another.
-- ============================================================================

begin;

create temp table stepC_results (id text, status text, label text) on commit drop;

create or replace function pg_temp.mm_check(p_id text, p_ok boolean, p_label text)
returns void language plpgsql as $fn$
declare v_status text := case when p_ok is true then 'PASS' else 'FAIL' end;
begin
  insert into pg_temp.stepC_results (id, status, label) values (p_id, v_status, p_label);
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
-- Fixtures: books and cars of their own make and model, so nothing on live answers for them.
-- A fixture book COPIES a real manual row and only overrides the facts a check needs: every required column
-- (platform_id, extra_platform_ids, pages, page_from, page_to and the rest) keeps the copied row's own value.
-- ---------------------------------------------------------------------------
create or replace function pg_temp.stepc_book(
  p_label text,
  p_from integer,
  p_to integer,
  p_model text,
  p_pages integer default null
) returns uuid language plpgsql as $fn$
declare
  v_base public.maintenance_manual%ROWTYPE;
  v_id uuid := gen_random_uuid();
  -- Two fixture books must never look like two copies of ONE edition (public.mm_decide_same_edition: same printed
  -- date and page count), or a second book could never agree with the first. Each label gets its own page count.
  v_pages integer := COALESCE(p_pages, 300 + (abs(hashtext(p_label)) % 700));
begin
  select * into v_base
  from public.maintenance_manual m
  where m.status <> 'rejected' and coalesce(m.make, '') not like 'StepC%'
  order by m.id
  limit 1;
  if v_base.id is null then
    raise exception 'CHECK FAILED: no manual to copy a fixture book from';
  end if;
  insert into public.maintenance_manual
  select (jsonb_populate_record(null::public.maintenance_manual,
            to_jsonb(v_base) || jsonb_build_object(
              'id', v_id,
              'title', 'Step C check book ' || p_label || ' (fixture)',
              'file_key', 'stepC-check/' || v_id || '.pdf',
              'file_sha256', md5(random()::text) || md5(random()::text),
              'make', 'StepC Check',
              'model', p_model,
              'models', NULL,
              'market', 'JP',
              'model_codes', NULL,
              'engine_codes', NULL,
              'type_codes', NULL,
              'page_engine_cc', NULL,
              'powertrain', NULL,
              'doc_type', 'owners_manual',
              'page_offset', 0,
              'page_count', v_pages,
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

create or replace function pg_temp.stepc_car(
  p_code text,
  p_model text,
  p_from integer,
  p_to integer
) returns uuid language plpgsql as $fn$
declare
  v_base public.vehicle_catalog%ROWTYPE;
  v_id uuid := gen_random_uuid();
begin
  select * into v_base
  from public.vehicle_catalog vc
  where vc.status = 'active' and vc.merged_into_id is null and coalesce(vc.make, '') not like 'StepC%'
  order by vc.id
  limit 1;
  if v_base.id is null then
    raise exception 'CHECK FAILED: no car to copy a fixture car from';
  end if;
  insert into public.vehicle_catalog
  select (jsonb_populate_record(null::public.vehicle_catalog,
            to_jsonb(v_base) || jsonb_build_object(
              'id', v_id,
              'make', 'StepC Check',
              'model', p_model,
              'platform_id', NULL,
              'chassis_code', p_code,
              'engine_code', 'SC-ENG',
              'engine_type', 'Petrol',
              'drivetrain', '2WD',
              'transmission', 'AT',
              'fuel_type', 'Petrol',
              'fuel_category', 'Gas',
              'fuel', 'petrol',
              'engine_type_source', 'owner',
              'engine_type_evidence', NULL,
              'engine_type_set_at', NULL,
              'market', 'JP',
              'market_source', 'manual',
              'market_evidence', 'Step C check fixture',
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
              'engine_displacement_cc', 1500,
              'engine_displacement_l', 1.5,
              'engine_oil_capacity_l', NULL,
              'coolant_capacity_l', NULL,
              'fuel_tank_capacity', NULL))).*
  returning id into v_id;
  return v_id;
end;
$fn$;

create or replace function pg_temp.stepc_row(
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

-- The one decide answer for a row: its code (null = a value Roam would approve).
create or replace function pg_temp.stepc_code(p_book uuid, p_row uuid)
returns text language sql as $fn$
  select c.code from public.mm_decide_classify(p_book, p_row, null, null) c;
$fn$;

-- ---------------------------------------------------------------------------
-- C-1: W-04 - two figures under different labels are kept; the same label with a different figure clashes
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepc_book('W-04 labels', 2015, 2020, 'Step C Washer');
  v_car uuid := pg_temp.stepc_car('ZZC-01', 'Step C Washer', 2016, 2020);
  v_a uuid;
  v_b uuid;
  v_c uuid;
  v_d uuid;
  v_book2 uuid;
  v_same uuid;
begin
  -- Two figures of ONE item, each with its own printed label: not a clash.
  v_a := pg_temp.stepc_row(v_book, 'fluid', 'washer_capacity_l', '{"unit":"L","value":"2.3"}'::jsonb, ARRAY[v_car], 'With rear wiper');
  v_b := pg_temp.stepc_row(v_book, 'fluid', 'washer_capacity_l', '{"unit":"L","value":"2.5"}'::jsonb, ARRAY[v_car], 'With rear wiper, G''s');
  perform pg_temp.mm_check('C-1', pg_temp.stepc_code(v_book, v_a) is distinct from 'same_book',
    'two labelled washer figures are not a clash (got ' || coalesce(pg_temp.stepc_code(v_book, v_a), 'null') || ')');
  perform pg_temp.mm_can_fail(pg_temp.stepc_code(v_book, v_a) = 'same_book', 'C-1 different labels');

  -- The SAME label with a different figure is a real clash.
  v_c := pg_temp.stepc_row(v_book, 'fluid', 'washer_capacity_l', '{"unit":"L","value":"2.9"}'::jsonb, ARRAY[v_car], 'With rear wiper, ZR');
  v_d := pg_temp.stepc_row(v_book, 'fluid', 'washer_capacity_l', '{"unit":"L","value":"3.1"}'::jsonb, ARRAY[v_car], 'With rear wiper, ZR');
  perform pg_temp.mm_check('C-1', pg_temp.stepc_code(v_book, v_c) = 'same_book',
    'the same label with two figures is still a clash (got ' || coalesce(pg_temp.stepc_code(v_book, v_c), 'null') || ')');
  perform pg_temp.mm_can_fail(pg_temp.stepc_code(v_book, v_c) is distinct from 'same_book', 'C-1 same label');

  -- Across two books: the same label and the same figure agree; another label does not clash.
  v_book2 := pg_temp.stepc_book('W-04 labels 2', 2015, 2020, 'Step C Washer');
  v_same := pg_temp.stepc_row(v_book2, 'fluid', 'washer_capacity_l', '{"unit":"L","value":"2.3"}'::jsonb, ARRAY[v_car], 'With rear wiper');
  perform pg_temp.mm_check('C-1', pg_temp.stepc_code(v_book2, v_same) is null,
    'two books printing the same label and figure agree (got ' || coalesce(pg_temp.stepc_code(v_book2, v_same), 'null') || ')');
  perform pg_temp.mm_can_fail(pg_temp.stepc_code(v_book2, v_same) is not null, 'C-1 second book agrees');
end;
$do$;

-- ---------------------------------------------------------------------------
-- C-2: W-04 on a tyre table - one size, two labelled pressures
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepc_book('W-04 tyre', 2015, 2020, 'Step C Tyre');
  v_car uuid := pg_temp.stepc_car('ZZC-02', 'Step C Tyre', 2016, 2020);
  v_a uuid;
  v_b uuid;
  v_c uuid;
  v_d uuid;
  v_pos_a text;
  v_pos_b text;
  v_label_a text;
  v_label_b text;
  v_book2 uuid;
begin
  v_a := pg_temp.stepc_row(v_book, 'tyre', 'rear', '{"size":"265/65R17","pressure_kpa":200}'::jsonb, ARRAY[v_car], 'Unladen');
  v_b := pg_temp.stepc_row(v_book, 'tyre', 'rear', '{"size":"265/65R17","pressure_kpa":250}'::jsonb, ARRAY[v_car], 'Deluxe (3 passengers)');
  perform pg_temp.mm_check('C-2', pg_temp.stepc_code(v_book, v_a) is distinct from 'same_book',
    'two labelled pressures of one size are not a clash (got ' || coalesce(pg_temp.stepc_code(v_book, v_a), 'null') || ')');
  perform pg_temp.mm_can_fail(pg_temp.stepc_code(v_book, v_a) = 'same_book', 'C-2 labelled pressures');

  select private.mm_spec_label_for('tyre', 'rear', 'Unladen', '{"size":"265/65R17","pressure_kpa":200}'::jsonb),
         private.mm_spec_label_for('tyre', 'rear', 'Deluxe (3 passengers)', '{"size":"265/65R17","pressure_kpa":250}'::jsonb)
    into v_label_a, v_label_b;
  perform pg_temp.mm_check('C-2', v_label_a = 'unladen' and v_label_b = 'deluxe (3 passengers)',
    'each pressure keeps the book''s own words as its label (got ' || coalesce(v_label_a, 'null') || ' / ' || coalesce(v_label_b, 'null') || ')');
  perform pg_temp.mm_can_fail(v_label_a is null or v_label_b is null or v_label_a = v_label_b, 'C-2 labels');

  -- Two books printing the SAME trim label with two pressures for one size are a real clash.
  v_book2 := pg_temp.stepc_book('W-04 tyre 2', 2015, 2020, 'Step C Tyre');
  v_c := pg_temp.stepc_row(v_book2, 'tyre', 'rear', '{"size":"265/65R17","pressure_kpa":230}'::jsonb, ARRAY[v_car], 'Unladen');
  perform pg_temp.mm_check('C-2', pg_temp.stepc_code(v_book2, v_c) = 'cross_book',
    'the same label with two pressures is a real clash across books (got ' || coalesce(pg_temp.stepc_code(v_book2, v_c), 'null') || ')');
  perform pg_temp.mm_can_fail(pg_temp.stepc_code(v_book2, v_c) is distinct from 'cross_book', 'C-2 same label');
end;
$do$;

-- ---------------------------------------------------------------------------
-- C-3: W-05 - oil grades are compared by the grade inside the text
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepc_book('W-05 grades', 2015, 2020, 'Step C Oil');
  v_car uuid := pg_temp.stepc_car('ZZC-03', 'Step C Oil', 2016, 2020);
  -- Each sub-test has its own car, so one item's rows never answer for another's (the book covers them all).
  v_car_2 uuid := pg_temp.stepc_car('ZZC-03B', 'Step C Oil', 2016, 2020);
  v_car_3 uuid := pg_temp.stepc_car('ZZC-03C', 'Step C Oil', 2016, 2020);
  v_a uuid;
  v_b uuid;
  v_c uuid;
  v_d uuid;
  v_book2 uuid;
  v_e uuid;
  v_agree uuid;
  v_set text[];
begin
  v_a := pg_temp.stepc_row(v_book, 'fluid', 'engine_oil_grade', '{"value":"0W-8","also":["0W-16","0W-20","5W-30"]}'::jsonb, ARRAY[v_car]);
  v_b := pg_temp.stepc_row(v_book, 'fluid', 'engine_oil_grade', '{"value":"Toyota Genuine Motor Oil SP 0W-16","also":["5W-30"]}'::jsonb, ARRAY[v_car]);
  select private.mm_spec_grade_set('{"value":"0W-8","also":["0W-16","0W-20","5W-30"]}'::jsonb) into v_set;
  perform pg_temp.mm_check('C-3', v_set = ARRAY['0w-8','0w-16','0w-20','5w-30'],
    'the grade set is the recommended grade first, then the allowed ones (got ' || coalesce(array_to_string(v_set, ','), 'null') || ')');
  perform pg_temp.mm_can_fail(cardinality(v_set) = 1, 'C-3 grade set');
  perform pg_temp.mm_check('C-3', pg_temp.stepc_code(v_book, v_a) is distinct from 'same_book',
    'two grade lists that share a grade are one answer (got ' || coalesce(pg_temp.stepc_code(v_book, v_a), 'null') || ')');
  perform pg_temp.mm_can_fail(pg_temp.stepc_code(v_book, v_a) = 'same_book', 'C-3 overlapping grades');

  -- No grade in common is a real clash.
  v_c := pg_temp.stepc_row(v_book, 'fluid', 'engine_oil_grade', '{"value":"10W-40"}'::jsonb, ARRAY[v_car_2]);
  v_d := pg_temp.stepc_row(v_book, 'fluid', 'engine_oil_grade', '{"value":"0W-16"}'::jsonb, ARRAY[v_car_2]);
  perform pg_temp.mm_check('C-3', pg_temp.stepc_code(v_book, v_c) = 'same_book',
    'grade lists that share no grade are a real clash (got ' || coalesce(pg_temp.stepc_code(v_book, v_c), 'null') || ')');
  perform pg_temp.mm_can_fail(pg_temp.stepc_code(v_book, v_c) is distinct from 'same_book', 'C-3 disjoint grades');

  -- Two books whose grade lists share a grade agree, so the figure is approved by the second book.
  v_e := pg_temp.stepc_row(v_book, 'fluid', 'engine_oil_grade', '{"value":"0W-8","also":["0W-16","0W-20","5W-30","10W-30"]}'::jsonb, ARRAY[v_car_3]);
  v_book2 := pg_temp.stepc_book('W-05 grades 2', 2015, 2020, 'Step C Oil');
  v_agree := pg_temp.stepc_row(v_book2, 'fluid', 'engine_oil_grade', '{"value":"0W-16","also":["0W-20"]}'::jsonb, ARRAY[v_car_3]);
  perform pg_temp.mm_check('C-3', pg_temp.stepc_code(v_book2, v_agree) is null,
    'two books whose grade lists meet approve the figure (got ' || coalesce(pg_temp.stepc_code(v_book2, v_agree), 'null') || ')');
  perform pg_temp.mm_can_fail(pg_temp.stepc_code(v_book2, v_agree) is not null, 'C-3 second book agrees');
end;
$do$;

-- ---------------------------------------------------------------------------
-- C-4: W-06 - two bulbs for one lamp, by the position the book prints
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepc_book('W-06 bulbs', 2015, 2020, 'Step C Bulb');
  v_car uuid := pg_temp.stepc_car('ZZC-04', 'Step C Bulb', 2016, 2020);
  v_hal uuid;
  v_led uuid;
  v_x uuid;
  v_y uuid;
  v_label_hal text;
  v_label_led text;
begin
  -- One lamp, two versions: the lamp's own words pick the position, the words after them are the label.
  perform pg_temp.mm_check('C-4',
    private.mm_bulb_position_for('Headlamp — Halogen headlamp, low beam', null) = 'headlamp_low_beam'
    and private.mm_bulb_position_for('Headlamp — LED headlamp, low beam', null) = 'headlamp_low_beam',
    'both versions of one lamp are the low beam');
  perform pg_temp.mm_can_fail(private.mm_bulb_position_for('Headlamp — Halogen headlamp, low beam', null)
                              is distinct from 'headlamp_low_beam', 'C-4 beam');
  -- A fitting word never moves the lamp to another lamp.
  perform pg_temp.mm_check('C-4',
    private.mm_bulb_position_for('Front fog lamp — with door mirror turn signal', null) = 'front_fog'
    and private.mm_bulb_position_for('Front position / clearance lamp — with fog lights', null) = 'front_position',
    'the words after the lamp are a label, never its position');
  perform pg_temp.mm_can_fail(private.mm_bulb_position_for('Front fog lamp — with door mirror turn signal', null) = 'front_turn_signal', 'C-4 fog');
  -- The book's own group row never wins over a lamp the row names.
  perform pg_temp.mm_check('C-4',
    private.mm_bulb_position_for('Interior — Deck side lamp right side (with switch)', null) = 'deck_side_lamp'
    and private.mm_bulb_position_for('Interior', null) = 'interior_lamp',
    'the group word is the lamp only when the row names no other');
  perform pg_temp.mm_can_fail(private.mm_bulb_position_for('Interior — Deck side lamp right side (with switch)', null) = 'interior_lamp', 'C-4 group word');

  select private.mm_spec_label_for('bulb', 'headlamp_low_beam', null,
           '{"bulb_ref":"H11","wattage_w":"55","printed_name":"Headlamp — Halogen headlamp, low beam","grade_note":"halogen"}'::jsonb),
         private.mm_spec_label_for('bulb', 'headlamp_low_beam', null,
           '{"bulb_ref":"LED","is_led":true,"printed_name":"Headlamp — LED headlamp, low beam","grade_note":"LED"}'::jsonb)
    into v_label_hal, v_label_led;
  perform pg_temp.mm_check('C-4', v_label_hal is not null and v_label_led is not null and v_label_hal <> v_label_led,
    'halogen and LED keep their own labels (got ' || coalesce(v_label_hal, 'null') || ' / ' || coalesce(v_label_led, 'null') || ')');
  perform pg_temp.mm_can_fail(v_label_hal is null or v_label_led is null, 'C-4 labels');
  -- Two readings of ONE lamp that differ only in the grade note beside it are the same figure, never two.
  perform pg_temp.mm_check('C-4',
    private.mm_spec_label_for('bulb', 'headlamp_low_high', 'Headlamp',
      '{"bulb_ref":"H4","wattage_w":"60/55","grade_note":"12V (gasoline/LPG)"}'::jsonb)
    is not distinct from
    private.mm_spec_label_for('bulb', 'headlamp_low_high', 'Headlamp',
      '{"bulb_ref":"H4","wattage_w":"60/55","grade_note":"12V (gasoline, LPG)"}'::jsonb),
    'the grade note beside a lamp never makes a second figure');
  perform pg_temp.mm_can_fail(
    private.mm_spec_label_for('bulb', 'headlamp_low_beam', null, '{"printed_name":"Headlamp — LED headlamp"}'::jsonb)
    is distinct from 'led headlamp', 'C-4 label words');

  -- Two figures of one lamp are not a clash.
  v_hal := pg_temp.stepc_row(v_book, 'bulb', 'Headlamp — Halogen headlamp, low beam', '{"bulb_ref":"H11","wattage_w":"55"}'::jsonb, ARRAY[v_car]);
  v_led := pg_temp.stepc_row(v_book, 'bulb', 'Headlamp — LED headlamp, low beam', '{"bulb_ref":"LED","is_led":true}'::jsonb, ARRAY[v_car]);
  perform pg_temp.mm_check('C-4', pg_temp.stepc_code(v_book, v_hal) is distinct from 'same_book',
    'halogen and LED of one lamp are not a clash (got ' || coalesce(pg_temp.stepc_code(v_book, v_hal), 'null') || ')');
  perform pg_temp.mm_can_fail(pg_temp.stepc_code(v_book, v_hal) = 'same_book', 'C-4 versions');

  -- One printed name with two figures is still a real clash (the book prints one lamp twice).
  v_x := pg_temp.stepc_row(v_book, 'bulb', 'Back-up lamp', '{"watts":16}'::jsonb, ARRAY[v_car]);
  v_y := pg_temp.stepc_row(v_book, 'bulb', 'Back-up lamp', '{"watts":21}'::jsonb, ARRAY[v_car]);
  perform pg_temp.mm_check('C-4', pg_temp.stepc_code(v_book, v_x) = 'same_book',
    'one printed name with two figures is a real clash (got ' || coalesce(pg_temp.stepc_code(v_book, v_x), 'null') || ')');
  perform pg_temp.mm_can_fail(pg_temp.stepc_code(v_book, v_x) is distinct from 'same_book', 'C-4 same name');
end;
$do$;

-- ---------------------------------------------------------------------------
-- C-5: W-07 - figures filed under the wrong item, a footnote mark, and the re-key pass
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepc_book('W-07 items', 2015, 2020, 'Step C Items');
  v_car uuid := pg_temp.stepc_car('ZZC-05', 'Step C Items', 2016, 2020);
  v_fluid uuid;
  v_capacity uuid;
  v_rear uuid;
  v_hybrid uuid;
  v_moved integer;
  v_again integer;
  v_key text;
  v_cond text;
  v_label text;
begin
  perform pg_temp.mm_check('C-5',
    public.mm_spec_key_for('washer_capacity_l', 'Power steering') = 'power_steering_capacity_l'
    and public.mm_spec_key_for('transmission_fluid_capacity_l', 'Power steering') = 'power_steering_capacity_l'
    and public.mm_spec_key_for('transmission_fluid', 'Power steering') = 'power_steering_fluid'
    and public.mm_spec_key_for('washer_fluid', 'Power steering') = 'power_steering_fluid',
    'the power-steering fluid and its capacity get their own keys');
  perform pg_temp.mm_can_fail(public.mm_spec_key_for('washer_capacity_l', 'Power steering') = 'power_steering_fluid', 'C-5 power steering key');
  perform pg_temp.mm_check('C-5',
    public.mm_spec_key_for('transmission_fluid_capacity_l', 'Rear motor transaxle') = 'rear_motor_transaxle_capacity_l'
    and public.mm_spec_key_for('differential_oil_grade', 'T24A-FTS engine, rear transaxle') = 'rear_motor_transaxle_fluid'
    and public.mm_spec_key_for('transmission_fluid_capacity_l', 'Hybrid transaxle') = 'transmission_fluid_capacity_l',
    'the rear-motor transaxle gets its own key; the gearbox keeps its own');
  perform pg_temp.mm_can_fail(public.mm_spec_key_for('transmission_fluid_capacity_l', 'Rear motor transaxle') = 'transmission_fluid_capacity_l', 'C-5 transaxle key');

  -- The two figures no longer clash: one is the fluid, the other its capacity, so they are two items.
  v_fluid := pg_temp.stepc_row(v_book, 'fluid', 'transmission_fluid', '{"value":"Toyota Genuine Power Steering Fluid"}'::jsonb, ARRAY[v_car], 'Power steering');
  v_capacity := pg_temp.stepc_row(v_book, 'fluid', 'washer_capacity_l', '{"unit":"L","value":"0.9"}'::jsonb, ARRAY[v_car], 'Power steering');
  perform pg_temp.mm_check('C-5', pg_temp.stepc_code(v_book, v_fluid) is distinct from 'same_book',
    'the power-steering fluid and its capacity are not a clash (got ' || coalesce(pg_temp.stepc_code(v_book, v_fluid), 'null') || ')');
  perform pg_temp.mm_can_fail(pg_temp.stepc_code(v_book, v_fluid) = 'same_book', 'C-5 power steering clash');

  -- The rear-motor transaxle's capacity is not the gearbox's.
  v_rear := pg_temp.stepc_row(v_book, 'fluid', 'transmission_fluid_capacity_l', '{"unit":"L","value":"1.8"}'::jsonb, ARRAY[v_car], 'Rear motor transaxle');
  v_hybrid := pg_temp.stepc_row(v_book, 'fluid', 'transmission_fluid_capacity_l', '{"unit":"L","value":"3.8"}'::jsonb, ARRAY[v_car], 'Hybrid transaxle');
  perform pg_temp.mm_check('C-5', pg_temp.stepc_code(v_book, v_rear) is distinct from 'same_book',
    'the rear-motor transaxle and the gearbox are not a clash (got ' || coalesce(pg_temp.stepc_code(v_book, v_rear), 'null') || ')');
  perform pg_temp.mm_can_fail(pg_temp.stepc_code(v_book, v_rear) = 'same_book', 'C-5 transaxle clash');

  -- A footnote mark is not a remark about the car: no condition, no label.
  select private.mm_spec_condition_for('fluid', 'coolant_capacity_l', '※1', '{"unit":"L","value":"6.4"}'::jsonb),
         private.mm_spec_label_for('fluid', 'coolant_capacity_l', '※1', '{"unit":"L","value":"6.4"}'::jsonb)
    into v_cond, v_label;
  perform pg_temp.mm_check('C-5', v_cond is null and v_label is null,
    'a footnote mark names nothing, so the figure is the plain one (got condition ' || coalesce(v_cond, 'null')
    || ', label ' || coalesce(v_label, 'null') || ')');
  perform pg_temp.mm_can_fail(v_cond = 'printed_option', 'C-5 footnote');
  perform pg_temp.mm_check('C-5', private.mm_condition_remark('fluid', '※1', null) is null
      and private.mm_condition_remark('fluid', '※2: 4WD vehicles', null) = '4WD vehicles',
    'the footnote''s own text, once the reader replaces the mark, is read');

  -- The one-time pass re-keys the row to its own item, and never twice.
  select count(*) into v_moved from public.mm_rekey_wrong_item_rows(v_book);
  select s.key into v_key from public.maintenance_manual_spec_row s where s.id = v_capacity;
  perform pg_temp.mm_check('C-5', v_moved = 1 and v_key = 'power_steering_capacity_l',
    'the pass re-keys the power-steering capacity to its own item (moved ' || v_moved || ', key ' || coalesce(v_key, 'null') || ')');
  perform pg_temp.mm_can_fail(v_moved = 0 or v_key is distinct from 'power_steering_capacity_l', 'C-5 re-key');
  v_again := public.mm_rekey_wrong_item_rows(v_book);
  perform pg_temp.mm_check('C-5', v_again = 0, 'the pass changes nothing the second time (got ' || v_again || ')');
  perform pg_temp.mm_can_fail(v_again > 0, 'C-5 re-key idempotent');
end;
$do$;

-- ---------------------------------------------------------------------------
-- C-6: W-10 - "Front" and "Rear" are the item, never a kind of car
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepc_book('W-10 positions', 2015, 2020, 'Step C Position');
  v_car uuid := pg_temp.stepc_car('ZZC-06', 'Step C Position', 2016, 2020);
  v_front uuid;
  v_rear uuid;
  v_cond text;
  v_label text;
begin
  perform pg_temp.mm_check('C-6',
    public.mm_spec_key_for('washer_capacity_l', 'Front') = 'washer_front_capacity_l'
    and public.mm_spec_key_for('washer_capacity_l', 'Rear') = 'washer_rear_capacity_l'
    and public.mm_spec_key_for('washer_capacity_l', 'Front washer tank') = 'washer_front_capacity_l',
    'the front and rear washer tanks are two items');
  perform pg_temp.mm_can_fail(public.mm_spec_key_for('washer_capacity_l', 'With rear wiper') = 'washer_rear_capacity_l', 'C-6 wiper is not a tank');
  perform pg_temp.mm_check('C-6',
    public.mm_spec_key_for('brake_type', 'Front') = 'front_brake_type'
    and public.mm_spec_key_for('differential_oil_capacity_l', 'Front differential, 4WD') = 'differential_front_oil_capacity_l',
    'a front brake and the front differential are that end''s own item');
  perform pg_temp.mm_can_fail(public.mm_spec_key_for('differential_oil_capacity_l', 'Rear differential, 4WD') = 'differential_front_oil_capacity_l', 'C-6 front differential only');

  select private.mm_spec_condition_for('fluid', 'washer_capacity_l', 'Front', '{"unit":"L","value":"2.5"}'::jsonb),
         private.mm_spec_label_for('fluid', 'washer_capacity_l', 'Front', '{"unit":"L","value":"2.5"}'::jsonb)
    into v_cond, v_label;
  perform pg_temp.mm_check('C-6', v_cond is null and v_label is null,
    'the position word is no condition and no label (got condition ' || coalesce(v_cond, 'null') || ', label ' || coalesce(v_label, 'null') || ')');
  perform pg_temp.mm_can_fail(v_cond is not null, 'C-6 front word');
  perform pg_temp.mm_check('C-6',
    private.mm_spec_condition_for('tyre', 'front', 'Front, 2WD', '{"size":"165/65R14","pressure_kpa":240}'::jsonb) = 'drive_2wd'
    and private.mm_without_tyre_position('fluid', 'differential_oil_capacity_l', 'Rear differential, with LSD') = 'differential, with LSD',
    'the position word goes and the words that say which cars stays');
  perform pg_temp.mm_can_fail(private.mm_spec_condition_for('tyre', 'front', 'Front, 2WD', '{"size":"165/65R14","pressure_kpa":240}'::jsonb) is null, 'C-6 2WD kept');

  -- The two washer tanks are two items on the car, so they never clash.
  v_front := pg_temp.stepc_row(v_book, 'fluid', 'washer_capacity_l', '{"unit":"L","value":"2.5"}'::jsonb, ARRAY[v_car], 'Front');
  v_rear := pg_temp.stepc_row(v_book, 'fluid', 'washer_capacity_l', '{"unit":"L","value":"1.0"}'::jsonb, ARRAY[v_car], 'Rear');
  perform pg_temp.mm_check('C-6', pg_temp.stepc_code(v_book, v_front) is distinct from 'same_book',
    'the front and rear washer figures are not a clash (got ' || coalesce(pg_temp.stepc_code(v_book, v_front), 'null') || ')');
  perform pg_temp.mm_can_fail(pg_temp.stepc_code(v_book, v_front) = 'same_book', 'C-6 washer tanks');
end;
$do$;

-- ---------------------------------------------------------------------------
-- C-7: W-11 - every lamp name the live library waited on, and one it does not know
-- ---------------------------------------------------------------------------
do $do$
declare
  v_missing text;
begin
  select string_agg(t.printed, ', ' order by t.printed) into v_missing
  from (values
    ('Interior', 'interior_lamp'),
    ('Interior LED lamp — 12V (gasoline, LPG)', 'interior_lamp'),
    ('Interior LED lamp — 24V (diesel)', 'interior_lamp'),
    ('Exterior', 'exterior_lamp'),
    ('Cargo space lamp', 'luggage_room_lamp'),
    ('Tailgate guide lamp', 'tailgate_guide_lamp'),
    ('Tailgate guide lamp — 15X', 'tailgate_guide_lamp'),
    ('LED illumination beam', 'led_illumination'),
    ('Ornament illumination', 'ornament_illumination'),
    ('Ornament light', 'ornament_illumination'),
    ('Rear lamp', 'rear_lamp'),
    ('Front emergency flashing indicator lamp', 'front_emergency_flasher'),
    ('Side emergency flashing indicator lamp', 'side_emergency_flasher'),
    ('Rear emergency flashing indicator lamp', 'rear_emergency_flasher'),
    ('Rear seat center armrest lamp', 'rear_seat_armrest_lamp'),
    ('Rear seat center armrest light', 'rear_seat_armrest_lamp'),
    ('Second seat', 'second_seat_lamp'),
    ('Third seat', 'third_seat_lamp'),
    ('Heater control panel lamp — 12V (gasoline, LPG)', 'heater_control_panel_lamp'),
    ('Heater control panel lamp — 24V (diesel)', 'heater_control_panel_lamp')
  ) t(printed, code)
  where private.mm_bulb_position_for(t.printed, null) is distinct from t.code;
  perform pg_temp.mm_check('C-7', v_missing is null,
    'every lamp name the live library waited on maps to its position (' || coalesce('missed: ' || v_missing, 'all 20 live spellings') || ')');
  perform pg_temp.mm_can_fail(private.mm_bulb_position_for('Interior', null) is null, 'C-7 lamp list');
  perform pg_temp.mm_check('C-7', private.mm_bulb_position_for('Masthead lantern XZ', null) is null,
    'a lamp Roam does not know is still null, never a guess');
  perform pg_temp.mm_can_fail(private.mm_bulb_position_for('Masthead lantern XZ', null) is not null, 'C-7 unknown lamp');
end;
$do$;

-- ---------------------------------------------------------------------------
-- C-8: W-04 / W-06 - the one writer writes both labelled figures, and Undo takes each back by its label
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepc_book('W-04 writer', 2015, 2020, 'Step C Writer');
  v_car uuid := pg_temp.stepc_car('ZZC-07', 'Step C Writer', 2016, 2020);
  v_a uuid;
  v_b uuid;
  v_run uuid;
  v_written integer;
  v_label_a text;
  v_label_b text;
  v_undo record;
  v_left integer;
begin
  v_a := pg_temp.stepc_row(v_book, 'fluid', 'washer_capacity_l', '{"unit":"L","value":"2.3"}'::jsonb, ARRAY[v_car], 'With rear wiper');
  v_b := pg_temp.stepc_row(v_book, 'fluid', 'washer_capacity_l', '{"unit":"L","value":"2.5"}'::jsonb, ARRAY[v_car], 'With rear wiper, G''s');
  v_run := public.mm_decide_run_start('apply', 'manual', v_book, null);

  select count(*) into v_written from public.maintenance_manual_spec_approve(v_a, ARRAY[v_car], null, 'check', v_run)
  where refused_reason is null;
  perform pg_temp.mm_check('C-8', v_written = 1, 'the first labelled figure is written (got ' || v_written || ')');
  perform pg_temp.mm_can_fail(v_written = 0, 'C-8 first write');

  -- The second figure of the SAME item under its own label is written too, not refused as a second value for the car.
  select count(*) into v_written from public.maintenance_manual_spec_approve(v_b, ARRAY[v_car], null, 'check', v_run)
  where refused_reason is null;
  perform pg_temp.mm_check('C-8', v_written = 1,
    'the second figure of the same item is written under its own label (got ' || v_written || ')');
  perform pg_temp.mm_can_fail(v_written = 0, 'C-8 second write');

  select string_agg(o.label, ' | ' order by o.label) into v_label_a
  from public.catalog_spec_value_option o
  where o.vehicle_catalog_id = v_car and o.spec_key = 'washer_capacity_l' and o.condition_code = 'rear_wiper';
  perform pg_temp.mm_check('C-8', v_label_a = 'with rear wiper | with rear wiper, g''s',
    'the car holds both figures, each with the book''s own label (got ' || coalesce(v_label_a, 'null') || ')');
  perform pg_temp.mm_can_fail(v_label_a is null or v_label_a not like '%|%', 'C-8 both figures');
  -- The car's single catalogue figure is filled only from a figure with NO label, so it stays empty.
  select count(*) into v_left from public.catalog_spec_value s
  where s.vehicle_catalog_id = v_car and s.spec_key = 'washer_capacity_l';
  perform pg_temp.mm_check('C-8', v_left = 0, 'the car''s single catalogue figure is not filled from a labelled one (got ' || v_left || ')');
  perform pg_temp.mm_can_fail(v_left > 0, 'C-8 no plain figure');

  -- Undo takes both figures back, each by its own label.
  select * into v_undo from public.mm_decide_undo(v_run, null);
  select count(*) into v_left from public.catalog_spec_value_option o
  where o.vehicle_catalog_id = v_car and o.spec_key = 'washer_capacity_l';
  perform pg_temp.mm_check('C-8', v_left = 0 and v_undo.values_restored = 2,
    'Undo takes both labelled figures back (left ' || v_left || ', restored ' || v_undo.values_restored || ')');
  perform pg_temp.mm_can_fail(v_left > 0 or v_undo.values_restored = 0, 'C-8 undo');
end;
$do$;

-- ---------------------------------------------------------------------------
-- C-9: the paced re-key pass - a few books a call, and it says where to carry on
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.stepc_book('W-07 paced', 2015, 2020, 'Step C Paced');
  v_car uuid := pg_temp.stepc_car('ZZC-08', 'Step C Paced', 2016, 2020);
  v_row uuid;
  v_batch record;
begin
  v_row := pg_temp.stepc_row(v_book, 'fluid', 'washer_capacity_l', '{"unit":"L","value":"0.9"}'::jsonb, ARRAY[v_car], 'Power steering');
  select * into v_batch from public.mm_rekey_wrong_item_rows_books(null, 3, null);
  perform pg_temp.mm_check('C-9', v_batch.books_done between 1 and 3 and v_batch.rows_rekeyed >= 1,
    'the pass measures three books at most and re-keys this one (got ' || v_batch.books_done || ' book(s), '
    || v_batch.rows_rekeyed || ' row(s))');
  perform pg_temp.mm_can_fail(v_batch.books_done > 3 or v_batch.rows_rekeyed = 0, 'C-9 paced batch');
  perform pg_temp.mm_check('C-9', v_batch.next_after is not null,
    'it says where to carry on (got ' || coalesce(v_batch.next_after::text, 'null') || ')');
  perform pg_temp.mm_check('C-9', (select s.key from public.maintenance_manual_spec_row s where s.id = v_row) = 'power_steering_capacity_l',
    'the row now sits under its own item');
end;
$do$;

-- ---------------------------------------------------------------------------
-- The result: the whole check fails if any item failed.
-- ---------------------------------------------------------------------------
do $do$
declare v_failed text;
begin
  select string_agg(r.id, ', ' order by r.id) into v_failed
  from pg_temp.stepC_results r where r.status = 'FAIL';
  perform set_config('stepC.failed', coalesce(v_failed, ''), false);
  if v_failed is not null then
    raise exception 'STEP C CHECK FAILED: % (each item was printed above)', v_failed;
  end if;
end;
$do$;

rollback;

select case
         when current_setting('stepC.failed', true) is null then 'STEP C CHECK DID NOT RUN (an error stopped it: read the messages above)'
         when current_setting('stepC.failed', true) = '' then 'STEP C CHECK PASSED (C-1 .. C-9)'
         else 'STEP C CHECK FAILED: ' || current_setting('stepC.failed', true)
       end as result;

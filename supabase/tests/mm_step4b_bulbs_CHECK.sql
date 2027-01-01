-- ============================================================================
-- Step 4b / G9 = CR-05 — CHECK.
-- Run on the GoRide project (csfllzzastacofsvcdsc) AFTER
-- supabase/migrations/20261203172734_mm_step4b_bulbs.sql is applied.
-- ONE transaction, ROLLED BACK at the end: no live value changes.
--
-- Proves, each with a can-fail control:
--   G9-1 the fixed lamp-position list: four groups, every code reached, and one code per lamp.
--   G9-2 the one mapping: the real spellings in the shared table, fitting words never pick the position, and a lamp
--        Roam does not know is NULL — never guessed.
--   G9-3 a bulb's value in one shape: watts = wattage_w, "60/55W" = "60/55", two books printing one bulb agree.
--   G9-4 a bulb joins the decide rule (no more `bulb` wait reason); without a position it waits as `unknown_lamp`
--        naming the printed lamp; approve writes vehicle_bulb under the code, keeps the printed name, and history.
--   G9-5 every car's bulb row sits on a code and no car holds two rows for one lamp (merge keeps the newest book,
--        the other row is recorded in history first).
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

-- The shared spelling table (the same rows as BULB_POSITION_SPELLINGS in
-- packages/vehicle-catalog-core/src/bulbPosition.ts; a test compares the two).
create temp table pg_temp.bulb_spellings (printed text, code text) on commit drop;

-- BEGIN SHARED SPELLINGS
-- The real spellings this build was checked against (live 3 Dec 2026, plus Step C's W-11 lamp names). The same
-- rows are BULB_POSITION_SPELLINGS in packages/vehicle-catalog-core/src/bulbPosition.ts, and a test compares the
-- two tables. NULL = Roam does not know the lamp, so the value waits instead of being guessed.
insert into pg_temp.bulb_spellings (printed, code) values
  ('Headlamp', 'headlamp_low_high'),
  ('Headlamp — Halogen headlamp', 'headlamp_low_high'),
  ('Headlamp — Halogen headlamp-equipped vehicles', 'headlamp_low_high'),
  ('Headlamp — Halogen headlamp equipped vehicles', 'headlamp_low_high'),
  ('Headlamp — Discharge headlight-equipped vehicles', 'headlamp_low_high'),
  ('Headlamp — Bulb type', 'headlamp_low_high'),
  ('Headlamp — LED headlamp', 'headlamp_low_high'),
  ('Headlights (halogen bulbs)', 'headlamp_low_high'),
  ('Headlamp low beam', 'headlamp_low_beam'),
  ('Headlamp — Low beam', 'headlamp_low_beam'),
  ('Headlamp (low beam)', 'headlamp_low_beam'),
  ('Headlamp — Halogen headlamp, low beam', 'headlamp_low_beam'),
  ('Headlamp — Discharge headlamp, low beam', 'headlamp_low_beam'),
  ('Headlamp — with halogen headlamp, low beam', 'headlamp_low_beam'),
  ('Headlamp low beam (halogen headlamp, bulb type H11)', 'headlamp_low_beam'),
  ('Headlamp — Low beam (bulb type: H11)', 'headlamp_low_beam'),
  ('Headlamp high beam', 'headlamp_high_beam'),
  ('Headlamp — High beam', 'headlamp_high_beam'),
  ('Headlamp — High beam (bulb type: HB3)', 'headlamp_high_beam'),
  ('Headlamp high beam — Halogen headlamp', 'headlamp_high_beam'),
  ('Headlamp high beam — GR SPORT', 'headlamp_high_beam'),
  ('Headlamp — LED headlamp-equipped vehicles, high beam', 'headlamp_high_beam'),
  ('Headlamp — High beam (bulb type)', 'headlamp_high_beam'),
  ('Headlamp — low beam', 'headlamp_low_beam'),
  ('Discharge headlamp low beam/high beam (bulb type: D4S)', 'headlamp_low_high'),
  ('Headlamp — LED headlamp except G''s, low/high beam', 'headlamp_low_high'),
  ('Headlamp — +Hana specification, halogen headlamp equipped (low beam)', 'headlamp_low_beam'),
  ('Front fog lamp', 'front_fog'),
  ('Front fog light', 'front_fog'),
  ('Fog lamp', 'front_fog'),
  ('Halogen front fog lamp', 'front_fog'),
  ('Front fog lamp (halogen headlamp) — Halogen headlamp', 'front_fog'),
  ('Front fog lights (bulb type) — If equipped', 'front_fog'),
  ('Front fog lamp (bulb type: H16)', 'front_fog'),
  ('Front position lamp', 'front_position'),
  ('Front position lamp — Vehicles without LED headlamps', 'front_position'),
  ('Position lamp — Halogen headlamp equipped vehicles', 'front_position'),
  ('Clearance lamp', 'front_position'),
  ('Width lamp', 'front_position'),
  ('Front side marker', 'side_marker'),
  ('Front side marker lamp', 'side_marker'),
  ('Side marker lamp', 'side_marker'),
  ('Side marker lamp (bulb type)', 'side_marker'),
  ('Side marker lamp — Halogen headlamp', 'side_marker'),
  ('Rear side marker lights', 'side_marker'),
  ('Front turn signal', 'front_turn_signal'),
  ('Front turn signal — Bulb type', 'front_turn_signal'),
  ('Front turn signal — Halogen headlamp', 'front_turn_signal'),
  ('Front turn signal / hazard lamp (bulb type)', 'front_turn_signal'),
  ('Front turn signal — Front/side turn signal/hazard', 'front_turn_signal'),
  ('Front & side turn signal / hazard', 'front_turn_signal'),
  ('Front turn signal — Amber bulb', 'front_turn_signal'),
  ('Side turn signal', 'side_turn_signal'),
  ('Side turn signal — Door mirror mounted', 'side_turn_signal'),
  ('Side turn signal — Fender mounted', 'side_turn_signal'),
  ('Side turn signal — Halogen headlamp-equipped vehicles', 'side_turn_signal'),
  ('Side turn signal — Front/side turn signal/hazard', 'side_turn_signal'),
  ('Side turn signal — Vehicles without LED headlamps', 'side_turn_signal'),
  ('Side turn signal lights', 'side_turn_signal'),
  ('Rear turn signal', 'rear_turn_signal'),
  ('Rear turn signal — Bulb type', 'rear_turn_signal'),
  ('Rear turn signal / hazard warning flasher', 'rear_turn_signal'),
  ('Rear turn signal / Hazard warning flasher (amber bulb)', 'rear_turn_signal'),
  ('Rear turn signal and emergency flashing lamp', 'rear_turn_signal'),
  ('Rear turn signal/flasher', 'rear_turn_signal'),
  ('Rear turn signal lamp (bulb type)', 'rear_turn_signal'),
  ('Stop lamp', 'stop_lamp'),
  ('Stop lamp — Without LED stop lamp', 'stop_lamp'),
  ('Tail lamp', 'tail_lamp'),
  ('Stop/tail lamp', 'stop_tail'),
  ('Stop lamp/Tail lamp', 'stop_tail'),
  ('Stop lamp/tail lamp', 'stop_tail'),
  ('Stop lamp & tail lamp', 'stop_tail'),
  ('Stop lamp — Stop lamp/tail lamp', 'stop_tail'),
  ('Tail/Stop lamp', 'stop_tail'),
  ('High mounted stop lamp', 'high_mounted_stop'),
  ('High mounted stop light', 'high_mounted_stop'),
  ('Back-up lamp', 'back_up_lamp'),
  ('Back-up lamp — Bulb type', 'back_up_lamp'),
  ('Back-up lights (bulb type)', 'back_up_lamp'),
  ('Back-up lamp — Without LED stop lamp', 'back_up_lamp'),
  ('Rear fog lamp', 'rear_fog'),
  ('Rear fog light', 'rear_fog'),
  ('Rear fog lamp — Bulb type', 'rear_fog'),
  ('Rear fog lamp — Truck', 'rear_fog'),
  ('Licence plate lamp', 'licence_plate'),
  ('Licence plate lamp — Bulb type', 'licence_plate'),
  ('Licence plate lamp — Van', 'licence_plate'),
  ('Licence plate lights', 'licence_plate'),
  ('License plate lights', 'licence_plate'),
  ('Rear wheel lamp', 'rear_wheel_lamp'),
  ('Rear wheel lamp — Diesel', 'rear_wheel_lamp'),
  ('Rear wheel lamp — LPG', 'rear_wheel_lamp'),
  ('Deck side lamp right side (with switch)', 'deck_side_lamp'),
  ('Deck side lamp left side (door-linked)', 'deck_side_lamp'),
  ('Interior — Deck side lamp right side (with switch)', 'deck_side_lamp'),
  ('Room lamp', 'room_lamp'),
  ('Room lamp — Except LED type', 'room_lamp'),
  ('Room lamp — Rear interior lamp', 'room_lamp'),
  ('Room lamp — Diesel, fluorescent', 'room_lamp'),
  ('Room lamp (center/rear)', 'room_lamp'),
  ('Rear room lamp', 'room_lamp'),
  ('Front room lamp / personal lamp', 'room_lamp'),
  ('Large dome lamp', 'room_lamp'),
  ('Interior lamp', 'room_lamp'),
  ('Room lamp — Vanity light', 'vanity_mirror_lamp'),
  ('Interior — Room lamp (except LED type)', 'room_lamp'),
  ('Room light', 'room_lamp'),
  ('Front personal lamp', 'front_personal_lamp'),
  ('Personal lamp', 'front_personal_lamp'),
  ('Personal lamp — GX, AX', 'front_personal_lamp'),
  ('Personal light — ZX', 'front_personal_lamp'),
  ('Map lamp', 'front_personal_lamp'),
  ('Front interior lamp / Map lamp', 'front_personal_lamp'),
  ('Front interior lamp (bulb type) / Personal lamp (bulb type)', 'front_personal_lamp'),
  ('Interior — Front personal lamp', 'front_personal_lamp'),
  ('Rear personal lamp', 'rear_personal_lamp'),
  ('Rear personal lamp — Second seat', 'rear_personal_lamp'),
  ('Rear interior / personal lamp', 'rear_personal_lamp'),
  ('Reading lamp', 'reading_lamp'),
  ('Reading light', 'reading_lamp'),
  ('Rear interior lamp', 'rear_interior_lamp'),
  ('Rear interior light — If equipped', 'rear_interior_lamp'),
  ('Interior — Rear interior lamp', 'rear_interior_lamp'),
  ('Luggage room lamp', 'luggage_room_lamp'),
  ('Luggage room lamp (bulb type)', 'luggage_room_lamp'),
  ('Luggage compartment lamp', 'luggage_room_lamp'),
  ('Luggage compartment lamp — Except LED type', 'luggage_room_lamp'),
  ('Luggage compartment light — If equipped', 'luggage_room_lamp'),
  ('Trunk lamp', 'luggage_room_lamp'),
  ('Back door lamp', 'luggage_room_lamp'),
  ('Interior — Luggage compartment lamp (except LED type)', 'luggage_room_lamp'),
  ('Vanity lamp', 'vanity_mirror_lamp'),
  ('Vanity mirror lamp', 'vanity_mirror_lamp'),
  ('Vanity lights — If equipped', 'vanity_mirror_lamp'),
  ('Door courtesy lamp', 'door_courtesy_lamp'),
  ('Door courtesy lamp (bulb type)', 'door_courtesy_lamp'),
  ('Courtesy lamp', 'door_courtesy_lamp'),
  ('Door courtesy light', 'door_courtesy_lamp'),
  ('Front door trim illumination', 'door_courtesy_lamp'),
  ('Step lamp', 'step_lamp'),
  ('Step light', 'step_lamp'),
  ('Slide door step lamp', 'step_lamp'),
  ('Slide door step light', 'step_lamp'),
  ('Side step illumination', 'step_lamp'),
  ('Center door step lamp — Diesel', 'step_lamp'),
  ('Rear seat step lamp (right side)', 'step_lamp'),
  ('Interior — Rear seat step lamp (right side)', 'step_lamp'),
  ('Glove box lamp', 'glove_box_lamp'),
  ('Glove box light', 'glove_box_lamp'),
  ('Lower glove box lamp', 'glove_box_lamp'),
  ('Console box lamp', 'console_illumination'),
  ('Cup holder lamp', 'console_illumination'),
  ('Centre console illumination — LED downlight', 'console_illumination'),
  ('Multi tray lamp', 'console_illumination'),
  ('Ashtray illumination', 'ashtray_illumination'),
  ('Door mirror illumination', 'door_mirror_illumination'),
  ('Door mirror foot illumination', 'door_mirror_illumination'),
  ('Door mirror foot lamp', 'door_mirror_illumination'),
  ('Door mirror illumination (bulb type)', 'door_mirror_illumination'),
  ('ドアミラー足元照明', 'door_mirror_illumination'),
  ('Shift illumination', 'shift_illumination'),
  ('Shift lever illumination', 'shift_illumination'),
  ('Shift light', 'shift_illumination'),
  ('Instrument panel and shift illumination', 'instrument_panel_illumination'),
  ('Footwell illumination', 'footwell_illumination'),
  ('Front footwell illumination', 'footwell_illumination'),
  ('Foot light', 'footwell_illumination'),
  ('Scuff plate illumination', 'scuff_plate_illumination'),
  ('Inside handle illumination', 'inside_handle_illumination'),
  ('Inside door handle illumination', 'inside_handle_illumination'),
  ('Interior door handle light', 'inside_handle_illumination'),
  ('Door pocket light', 'door_pocket_illumination'),
  ('Door pocket illumination', 'door_pocket_illumination'),
  ('Spot lamp', 'spot_lamp'),
  ('Spotlight — cars with large dome lamp', 'spot_lamp'),
  ('Spot lamp — cars with the large dome lamp', 'spot_lamp'),
  ('Interior', 'interior_lamp'),
  ('Interior LED lamp — 12V (gasoline, LPG)', 'interior_lamp'),
  ('Exterior', 'exterior_lamp'),
  ('LED illumination beam', 'led_illumination'),
  ('Cargo space lamp', 'luggage_room_lamp'),
  ('Rear lamp', 'rear_lamp'),
  ('Tailgate guide lamp', 'tailgate_guide_lamp'),
  ('Tailgate guide lamp — 15X', 'tailgate_guide_lamp'),
  ('Front emergency flashing indicator lamp', 'front_emergency_flasher'),
  ('Side emergency flashing indicator lamp', 'side_emergency_flasher'),
  ('Rear emergency flashing indicator lamp', 'rear_emergency_flasher'),
  ('Second seat', 'second_seat_lamp'),
  ('Third seat', 'third_seat_lamp'),
  ('Rear seat center armrest lamp', 'rear_seat_armrest_lamp'),
  ('Rear seat center armrest light', 'rear_seat_armrest_lamp'),
  ('Heater control panel lamp — 12V (gasoline, LPG)', 'heater_control_panel_lamp'),
  ('Heater control panel lamp — 24V (diesel)', 'heater_control_panel_lamp'),
  ('Ornament illumination', 'ornament_illumination'),
  ('Ornament light', 'ornament_illumination'),
  ('アクティブコーナリングライト — ハロゲンバルブ', 'cornering_lamp'),
  ('Active cornering light — 2.0L vehicles, Halogen bulb', 'cornering_lamp'),
  ('Accessory lamp', 'accessory_lamp'),
  ('アクセサリーランプ', 'accessory_lamp'),
  ('スライドドア開閉灯', 'step_lamp'),
  ('スライドア開閉灯 — with second seat heater', 'step_lamp'),
  ('スライドドア・アウターカーテーシーライト', 'slide_door_outer_lamp'),
  ('サブドア照明灯 — LED sub door lamp equipped cars', 'sub_door_lamp'),
  ('フロントドア照明灯', 'door_courtesy_lamp'),
  ('カーゴスペース照明灯', 'luggage_room_lamp'),
  ('テールゲート照明灯', 'tailgate_lamp'),
  ('車外ドアハンドルランプ', 'outside_handle_lamp'),
  ('車内ドアハンドルランプ', 'inside_handle_illumination'),
  ('助手席アッパーボックス照明灯', 'upper_box_lamp'),
  ('センターポケットランプ', 'center_pocket_lamp'),
  ('アンダートレイランプ', 'under_tray_lamp'),
  ('アンビエントランプ', 'ambient_lamp'),
  ('後部側方灯', 'side_marker'),
  ('車暗灯', 'front_position'),
  ('Second seat lamp / Third seat lamp', 'second_third_seat_lamp'),
  ('Accessory light / position', 'front_position'),
  ('Front fog lamp — with cornering light', 'front_fog'),
  ('Second row', NULL);
-- END SHARED SPELLINGS

-- ============================================================================
-- G9-1: the list exists, has one row per lamp, four groups, and every code round-trips.
-- ============================================================================
do $check$
declare
  v_n integer;
  v_groups integer;
  v_bad_codes integer;
  v_bad_sort integer;
begin
  select count(*) into v_n from public.bulb_position;
  perform pg_temp.mm_assert(v_n >= 30, 'G9-1 the list holds at least 30 lamp positions');
  perform pg_temp.mm_assert_can_fail(v_n = 0, 'G9-1 the list is empty');

  select count(distinct "group") into v_groups from public.bulb_position;
  perform pg_temp.mm_assert(v_groups = 4, 'G9-1 exactly the four groups (outside front / side / rear, inside)');
  perform pg_temp.mm_assert_can_fail(v_groups = 3, 'G9-1 only three groups');

  select count(*) into v_bad_codes
  from public.bulb_position p
  where private.mm_bulb_position_for(p.code, null) is distinct from p.code;
  perform pg_temp.mm_assert(v_bad_codes = 0, 'G9-1 every code reads back as itself (a filed row is never an unknown lamp)');
  perform pg_temp.mm_assert_can_fail(
    private.mm_bulb_position_for('not_a_lamp', null) = 'not_a_lamp',
    'G9-1 a code that is not in the list reads back as itself');

  select count(*) into v_bad_sort
  from (select "group", sort from public.bulb_position group by 1, 2 having count(*) > 1) x;
  perform pg_temp.mm_assert(v_bad_sort = 0, 'G9-1 no two lamps share a place in one group');
  perform pg_temp.mm_assert_can_fail(v_bad_sort = -1, 'G9-1 two lamps share a place in one group');

  perform pg_temp.mm_assert(
    (select count(*) from public.bulb_position where length(btrim(name)) < 3) = 0,
    'G9-1 every position has a name');
end;
$check$;

-- ============================================================================
-- G9-2: the one mapping over the real spellings; fitting words never pick; unknown is NULL.
-- ============================================================================
do $check$
declare
  v_bad integer;
  v_unknown integer;
  v_live_unknown_not_listed integer;
  v_live_names integer;
begin
  select count(*), count(*) filter (where expected is distinct from got)
    into v_unknown, v_bad
  from (
    select s.printed, s.code as expected, private.mm_bulb_position_for(s.printed, null) as got
    from pg_temp.bulb_spellings s
  ) x;
  perform pg_temp.mm_assert(v_unknown >= 150, 'G9-2 the shared spelling table holds the real spellings');
  perform pg_temp.mm_assert(v_bad = 0, 'G9-2 every real spelling maps onto the code the table expects');
  perform pg_temp.mm_assert_can_fail(
    (select private.mm_bulb_position_for('Rear turn signal — Bulb type', null) = 'stop_lamp'),
    'G9-2 a turn signal is mapped as a stop lamp');

  -- Fitting words say which bulb or which version, never which lamp.
  perform pg_temp.mm_assert(
    private.mm_bulb_position_for('Headlamp — Halogen headlamp', null)
      = private.mm_bulb_position_for('Headlamp — Discharge headlight-equipped vehicles', null),
    'G9-2 "Halogen" and "Discharge" do not change the position of a headlamp');
  perform pg_temp.mm_assert(
    private.mm_bulb_position_for('Rear turn signal', null)
      = private.mm_bulb_position_for('Rear turn signal — Bulb type', null),
    'G9-2 "— Bulb type" does not change the position');
  perform pg_temp.mm_assert(
    private.mm_bulb_position_for('Room lamp', null)
      = private.mm_bulb_position_for('Room lamp — Except LED type', null),
    'G9-2 "except LED type" does not change the position');
  perform pg_temp.mm_assert(
    private.mm_bulb_position_for('Headlamp low beam (halogen headlamp, bulb type H11)', null) = 'headlamp_low_beam',
    'G9-2 a printed bulb type inside the name is the bulb, not the position');
  perform pg_temp.mm_assert(
    private.mm_bulb_position_for('Headlamp — Halogen headlamp, low beam', null) <> private.mm_bulb_position_for('Headlamp — Halogen headlamp, high beam', null),
    'G9-2 the beam DOES pick the position');
  perform pg_temp.mm_assert_can_fail(
    private.mm_bulb_position_for('Headlamp — Halogen headlamp, low beam', null) = private.mm_bulb_position_for('Headlamp — Halogen headlamp, high beam', null),
    'G9-2 the beam does not pick the position');

  -- A combined lamp keeps its own code.
  perform pg_temp.mm_assert(private.mm_bulb_position_for('Stop/tail lamp', null) = 'stop_tail', 'G9-2 stop/tail is its own position');
  perform pg_temp.mm_assert(private.mm_bulb_position_for('Stop lamp', null) = 'stop_lamp', 'G9-2 a stop lamp is a stop lamp');
  perform pg_temp.mm_assert(private.mm_bulb_position_for('Tail lamp', null) = 'tail_lamp', 'G9-2 a tail lamp is a tail lamp');
  perform pg_temp.mm_assert_can_fail(private.mm_bulb_position_for('Stop/tail lamp', null) = 'stop_lamp', 'G9-2 stop/tail is only a stop lamp');

  -- An unknown lamp is NULL, and the table says which ones.
  perform pg_temp.mm_assert(private.mm_bulb_position_for('Interior', null) = 'interior_lamp', 'G9-2 (Step C W-11) the book''s own Interior row is its interior lamp');
  perform pg_temp.mm_assert(private.mm_bulb_position_for('Interior — Deck side lamp right side', null) = 'deck_side_lamp', 'G9-2 (Step C) a real lamp after the group word wins');

  -- The live library: every printed name either maps or is one of the names the table lists as unknown.
  select count(*) into v_live_names
  from (select distinct s.key from public.maintenance_manual_spec_row s where s.kind = 'bulb') x;
  perform pg_temp.mm_assert(v_live_names >= 300, 'G9-2 the live library still holds its printed lamp names');

  select count(*) into v_live_unknown_not_listed
  from (select distinct s.key as printed from public.maintenance_manual_spec_row s where s.kind = 'bulb') x
  where private.mm_bulb_position_for(x.printed, null) is null
    and not exists (
      select 1 from pg_temp.bulb_spellings b where b.printed = x.printed and b.code is null
    );
  perform pg_temp.mm_assert(v_live_unknown_not_listed = 0, 'G9-2 no live lamp name is unknown unless the table lists it as unknown');
  perform pg_temp.mm_assert_can_fail(v_live_unknown_not_listed = -1, 'G9-2 -1 live names are unknown and unlisted');
end;
$check$;

-- ============================================================================
-- G9-3: a bulb's value is one shape.
-- ============================================================================
do $check$
declare
  v_one text;
  v_two text;
begin
  -- watts = wattage_w
  perform pg_temp.mm_assert(
    private.mm_spec_value_text('bulb', '{"wattage_w":"21"}'::jsonb) = private.mm_spec_value_text('bulb', '{"watts":"21"}'::jsonb),
    'G9-3 "watts" and "wattage_w" are one field');
  perform pg_temp.mm_assert(
    private.mm_spec_value_text('bulb', '{"wattage_w":"21"}'::jsonb) = '21',
    'G9-3 a watts-only lamp is its number');
  perform pg_temp.mm_assert_can_fail(
    private.mm_spec_value_text('bulb', '{"wattage_w":"21"}'::jsonb) = '22',
    'G9-3 a watts-only lamp is a different number');

  -- a printed trailing W is not part of the value
  v_one := private.mm_spec_value_text('bulb', '{"bulb_ref":"H4","wattage_w":"60/55 W"}'::jsonb);
  v_two := private.mm_spec_value_text('bulb', '{"bulb_ref":"H4","watts":"60/55"}'::jsonb);
  perform pg_temp.mm_assert(v_one = v_two, 'G9-3 "H4 60/55 W" is "H4 60/55"');
  -- Claude: the shown text keeps the printed letters; the rule compares through mm_spec_value_core, which ignores case.
  perform pg_temp.mm_assert(
    private.mm_spec_value_core(v_one)
      = private.mm_spec_value_core(private.mm_spec_value_text('bulb', '{"bulb_ref":"h4","watts":"60/55"}'::jsonb)),
    'G9-3 "h4 60/55" and "H4 60/55 W" agree in the rule');
  perform pg_temp.mm_assert(v_one = 'H4 60/55', 'G9-3 a bulb value is [bulb ref] [watts]');
  perform pg_temp.mm_assert_can_fail(v_one = 'H4 60/55 X', 'G9-3 the value keeps a trailing X');

  -- the same bulb from two books is one value; a different bulb is not
  perform pg_temp.mm_assert(
    private.mm_spec_value_core(v_one) = private.mm_spec_value_core('H4 60/55'),
    'G9-3 two books printing H4 60/55 agree');
  perform pg_temp.mm_assert(
    private.mm_spec_value_core(private.mm_spec_value_text('bulb', '{"bulb_ref":"H11","wattage_w":"55"}'::jsonb))
      <> private.mm_spec_value_core(v_one),
    'G9-3 H11 is not H4');
  perform pg_temp.mm_assert_can_fail(
    private.mm_spec_value_core(private.mm_spec_value_text('bulb', '{"bulb_ref":"H11","wattage_w":"55"}'::jsonb))
      = private.mm_spec_value_core(v_one),
    'G9-3 H11 is H4');
end;
$check$;

-- ============================================================================
-- G9-4: bulbs join the rule; an unknown lamp waits; approve files the code.
-- ============================================================================
do $check$
declare
  v_book uuid;
  v_left integer;
  v_fixture uuid;
  v_newer text;
  v_car uuid;
  v_code text;
  v_verdict text;
  v_reason text;
  v_refused text;
  v_refused_n integer;
  v_pos text;
  v_ref text;
  v_note text;
  v_history integer;
  v_active integer;
begin
  -- (a) No live bulb value waits under the old `bulb` reason any more.
  select s.manual_id into v_book
  from public.maintenance_manual_spec_row s
  where s.kind = 'bulb' and s.status = 'draft'
  group by s.manual_id order by count(*) desc limit 1;

  select count(*) into v_left from public.mm_decide_classify(v_book, null, null, null) c where c.code = 'bulb';
  perform pg_temp.mm_assert(v_left = 0, 'G9-4 no value waits as "bulb" any more');
  perform pg_temp.mm_assert_can_fail(v_left > 0, 'G9-4 a value still waits as "bulb"');

  -- and a live bulb with a known position is decided by the ordinary rule (approve, or a real wait — never unknown).
  perform pg_temp.mm_assert(
    (select count(*) from public.mm_decide_classify(v_book, null, null, null) c
      where c.kind = 'bulb' and c.code not in ('unknown_lamp')) > 0,
    'G9-4 a bulb with a position goes through the same tests as every other value');
  perform pg_temp.mm_assert_can_fail(
    (select count(*) from public.mm_decide_classify(v_book, null, null, null) c
      where c.kind = 'bulb') = 0,
    'G9-4 the book has no bulb value at all');

  -- (b) A lamp Roam does not know waits as unknown_lamp, and the sentence names the printed lamp.
  insert into public.maintenance_manual_spec_row (
    manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids
  )
  select r.manual_id, 'bulb', 'Second seat', null, '{"bulb_ref":"T10","wattage_w":"5"}'::jsonb,
         r.evidence_page, 'draft', 'likely', r.version_ids
  from public.maintenance_manual_spec_row r
  where r.kind = 'bulb' and r.status = 'draft' and cardinality(r.version_ids) > 0
  order by r.id
  limit 1
  returning id into v_fixture;

  if v_fixture is null then
    raise exception 'CHECK FAILED (G9-4): no live draft bulb value to copy a fixture from.';
  end if;

  select c.code, c.verdict into v_code, v_verdict
  from public.mm_decide_classify(null, v_fixture, null, null) c;
  perform pg_temp.mm_assert(v_code = 'unknown_lamp', 'G9-4 an unknown lamp waits as unknown_lamp');
  perform pg_temp.mm_assert_can_fail(v_code = 'headlamp_low_beam', 'G9-4 an unknown lamp is guessed as a headlamp');

  select d.reason into v_reason from public.mm_decide_spec_row(v_fixture) d;
  perform pg_temp.mm_assert(v_reason like '%does not know the lamp%', 'G9-4 the reason says Roam does not know the lamp');
  perform pg_temp.mm_assert(v_reason like '%Second seat%', 'G9-4 the reason names the printed lamp');
  perform pg_temp.mm_assert_can_fail(v_reason like '%does not know the lamp "Not this one"%', 'G9-4 the reason names another lamp');

  -- approve refuses it per car, and the value stays a draft (no car loses anything).
  select f.refused_reason into v_refused
  from public.maintenance_manual_spec_approve(v_fixture, null, null, 'check', null) f
  where f.refused_reason is not null
  limit 1;
  perform pg_temp.mm_assert(v_refused like '%does not know the lamp%', 'G9-4 approve refuses a lamp Roam does not know');
  perform pg_temp.mm_assert(
    (select status from public.maintenance_manual_spec_row where id = v_fixture) = 'draft',
    'G9-4 a refused bulb stays a draft');
  perform pg_temp.mm_assert_can_fail(
    (select status from public.maintenance_manual_spec_row where id = v_fixture) = 'active',
    'G9-4 a refused bulb went live');

  -- (c) A known lamp is written under its code, the printed name stays in the note, history keeps it.
  -- Claude R4b-02: the newer-edition lookup only on the first 40 cheap candidates, not on every draft bulb
  -- (~4,000 calls made the SQL editor time out).
  with cand as materialized (
    select r.id, r.manual_id, r.version_ids[1] as car
    from public.maintenance_manual_spec_row r
    where r.kind = 'bulb' and r.status = 'draft'
      and cardinality(r.version_ids) = 1
      and private.mm_bulb_position_for(r.key, r.applies_to) is not null
    order by r.id
    limit 40
  )
  select c.manual_id, c.car into v_book, v_car
  from cand c
  where public.mm_decide_newer_edition(c.id, c.car) is null
  order by c.id
  limit 1;

  if v_car is null then
    select r.manual_id, r.version_ids[1] into v_book, v_car
    from public.maintenance_manual_spec_row r
    where r.kind = 'bulb' and r.status = 'draft'
      and private.mm_bulb_position_for(r.key, r.applies_to) is not null
      and cardinality(r.version_ids) > 0
    order by r.id
    limit 1;
  end if;

  if v_car is null then
    raise exception 'CHECK FAILED (G9-4): no live bulb value with a known lamp to approve.';
  end if;

  insert into public.maintenance_manual_spec_row (
    manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids
  )
  select v_book, 'bulb', 'Headlamp low beam', null,
         '{"bulb_ref":"H11","wattage_w":"55","printed_name":"Headlamp low beam (halogen headlamp, bulb type H11)"}'::jsonb,
         r.evidence_page, 'draft', 'likely', ARRAY[v_car]
  from public.maintenance_manual_spec_row r
  where r.manual_id = v_book and r.kind = 'bulb'
  order by r.id
  limit 1
  returning id into v_fixture;

  select count(*) into v_refused_n
  from public.maintenance_manual_spec_approve(v_fixture, null, null, 'check', null) f
  where f.refused_reason is not null;
  perform pg_temp.mm_assert(v_refused_n = 0, 'G9-4 a known lamp is approved for its car');

  select b.position, b.bulb_ref, b.source_note into v_pos, v_ref, v_note
  from public.vehicle_bulb b
  where b.vehicle_catalog_id = v_car and b.position = 'headlamp_low_beam';
  perform pg_temp.mm_assert(v_pos = 'headlamp_low_beam', 'G9-4 the car row is filed under the position code');
  perform pg_temp.mm_assert(v_ref = 'H11', 'G9-4 the car row holds the bulb the page printed');
  perform pg_temp.mm_assert(v_note like '%Printed as "Headlamp low beam (halogen headlamp, bulb type H11)"%',
    'G9-4 the printed lamp name stays in the note');
  perform pg_temp.mm_assert_can_fail(v_pos = 'Headlamp low beam', 'G9-4 the car row is filed under the printed words');

  select count(*) into v_history from public.dominion_audit_log a
  where a.action = 'spec_approve' and a.table_name = 'vehicle_bulb'
    and a.after ->> 'position' = 'headlamp_low_beam'
    and a.after ->> 'spec_row_id' = v_fixture::text;
  perform pg_temp.mm_assert(v_history > 0, 'G9-4 the write leaves a history line under the code');
  perform pg_temp.mm_assert_can_fail(v_history > 1000000, 'G9-4 the write leaves a million history lines');

  select count(*) into v_active from public.maintenance_manual_spec_row s
  where s.id = v_fixture and s.status = 'active' and s.approved_by_rule;
  perform pg_temp.mm_assert(v_active = 1, 'G9-4 the value goes live through the one writer, stamped by the rule');
end;
$check$;

-- ============================================================================
-- G9-5: every car row sits on a code; two spellings of one lamp on one car become one row, the other in history.
-- ============================================================================
do $check$
declare
  v_off_code integer;
  v_car uuid;
  v_old uuid;
  v_new uuid;
  v_old_row uuid;
  v_new_row uuid;
  v_kept uuid;
  v_kept_print text;
  v_rekey record;
  v_rows integer;
  v_history integer;
begin
  select count(*) into v_off_code
  from public.vehicle_bulb b
  where not exists (select 1 from public.bulb_position p where p.code = b.position);
  perform pg_temp.mm_assert(v_off_code = 0, 'G9-5 every car bulb row sits on a position code');
  perform pg_temp.mm_assert_can_fail(v_off_code = -1, 'G9-5 a car bulb row is off the code list');

  select count(*) into v_rows from public.vehicle_bulb;
  perform pg_temp.mm_assert(v_rows between 200 and 260, 'G9-5 the 240 approved car rows are still here after the re-key');

  -- A car with no bulb row at the two spellings we are about to add.
  select vc.id into v_car
  from public.vehicle_catalog vc
  where not exists (
    select 1 from public.vehicle_bulb b
    where b.vehicle_catalog_id = vc.id
      and b.position in ('headlamp_low_beam', 'Headlamp low beam — Halogen headlamp-equipped vehicles', 'Headlamp (low beam)')
  )
  order by vc.id
  limit 1;

  if v_car is null then
    raise exception 'CHECK FAILED (G9-5): no car without a headlamp low beam row.';
  end if;

  -- Two books of one market, one older than the other.
  select m.id into v_old from public.maintenance_manual m order by public.mm_edition_date(m.id) asc nulls first, m.uploaded_at asc limit 1;
  select m.id into v_new from public.maintenance_manual m order by public.mm_edition_date(m.id) desc nulls last, m.uploaded_at desc limit 1;

  insert into public.vehicle_bulb (vehicle_catalog_id, position, bulb_ref, wattage_w, manual_id, created_at, evidence_url, evidence_page)
  values (v_car, 'Headlamp (low beam)', 'H11', '55', v_old, now() - interval '2 days', 'check://g9-5-old', 1)
  returning id into v_old_row;

  insert into public.vehicle_bulb (vehicle_catalog_id, position, bulb_ref, wattage_w, manual_id, created_at, evidence_url, evidence_page)
  values (v_car, 'Headlamp low beam — Halogen headlamp-equipped vehicles', 'H4', '60/55', v_new, now(), 'check://g9-5-new', 1)
  returning id into v_new_row;

  select * into v_rekey from private.mm_bulb_rekey(v_car);

  perform pg_temp.mm_assert(v_rekey.merged >= 1, 'G9-5 two spellings of one lamp on one car are merged');
  perform pg_temp.mm_assert_can_fail(v_rekey.merged = 0, 'G9-5 two spellings of one lamp were not merged');

  select b.position into v_kept_print from public.vehicle_bulb b where b.id = v_new_row;
  perform pg_temp.mm_assert(v_kept_print = 'headlamp_low_beam', 'G9-5 the row that stays takes the code');

  select count(*) into v_rows from public.vehicle_bulb b
  where b.vehicle_catalog_id = v_car and b.position = 'headlamp_low_beam';
  perform pg_temp.mm_assert(v_rows = 1, 'G9-5 the car holds exactly one row for one lamp');
  perform pg_temp.mm_assert_can_fail(v_rows = 2, 'G9-5 the car holds two rows for one lamp');

  -- The newest book's row was the one kept.
  select case when exists (select 1 from public.vehicle_bulb b where b.id = v_new_row) then v_new_row else v_old_row end
    into v_kept;
  perform pg_temp.mm_assert(v_kept = v_new_row, 'G9-5 the newest book''s row is the one kept');
  perform pg_temp.mm_assert_can_fail(v_kept = v_old_row, 'G9-5 the oldest book''s row is the one kept');

  -- The merged-away row is in history: both spellings, and the row it went into.
  select count(*) into v_history from public.dominion_audit_log a
  where a.table_name = 'vehicle_bulb'
    and a.row_id = v_car::text
    and a.before ->> 'position' = 'Headlamp (low beam)'
    and a.after ->> 'position' = 'headlamp_low_beam'
    and a.after ->> 'merged_into' = v_new_row::text;
  perform pg_temp.mm_assert(v_history = 1, 'G9-5 the merged-away row is recorded in history, naming the row kept');
  perform pg_temp.mm_assert_can_fail(v_history = 0, 'G9-5 the merged-away row left no history');
end;
$check$;

-- Every line above ran without raising.
select 'STEP 4b / G9 CHECK PASSED (G9-1..G9-5)' as result;

-- ============================================================================
-- Measured (the audit's "keep the walk light"): the classify time of the three biggest bulb books. The walk's
-- 10 s / 20 s budget (R3-11) rests on this, so a book over 2,000 ms fails the check.
-- ============================================================================
do $timing$
declare
  b record;
  v_t0 timestamptz;
  v_ms numeric;
  v_n integer;
begin
  for b in
    select s.manual_id, m.title, count(*) as bulbs
    from public.maintenance_manual_spec_row s
    join public.maintenance_manual m on m.id = s.manual_id
    where s.kind = 'bulb' and s.status = 'draft'
    group by s.manual_id, m.title
    order by count(*) desc
    limit 3
  loop
    v_t0 := clock_timestamp();
    select count(*) into v_n from public.mm_decide_classify(b.manual_id, null, null, null);
    v_ms := round(extract(milliseconds from clock_timestamp() - v_t0)::numeric);
    raise notice 'classify "%": % ms, % values (% bulb drafts)', b.title, v_ms, v_n, b.bulbs;
    if v_ms >= 2000 then
      raise exception 'CHECK FAILED: classifying % took % ms; the budget is 2000 ms', b.title, v_ms;
    end if;
  end loop;
end;
$timing$;
rollback;

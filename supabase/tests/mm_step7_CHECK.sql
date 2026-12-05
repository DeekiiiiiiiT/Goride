-- ============================================================================
-- Step 7 — "the 18 older wrong-car rows" — CHECK.
-- Run on the GoRide project (csfllzzastacofsvcdsc) AFTER
-- supabase/migrations/20261204184452_mm_step7_wrong_cars.sql is applied.
-- ONE transaction, ROLLED BACK at the end: nothing on live changes. The item 4
-- wrong-car clean-up is RUN for real here (and
-- rolled back), so the numbers it prints are the numbers the paste files give.
--
-- It prints PASS or FAIL for each item (the last result is the list):
--   7-1  item 1: turbo can be "no". A filled engine type naming no turbo is
--        `other` for the turbo word, the plain "Except turbo" figure is that
--        car's, a turbo car is turned away, a blank engine type waits.
--   7-2  R7-01/R7-02: only a fuel / power engine type proves "not turbo"; a
--        layout word, "Supercharged" or a blank stays unknown; no car is guessed
--        from a Turbo twin (item 2 dropped in review).
--   7-3  item 3: "except / without" reads only its own phrase — the real C-HR,
--        Axio, Probox, HiAce and Pixis Van remarks, and the real cars.
--   7-4  item 4: private.mm_wrong_car_remove puts ONE car back exactly as its own
--        audit line says (a value that existed, a value it created), removes it
--        from the value's list, writes manual_wrong_car_removed and marks the
--        book "decide again". Never a guess.
--   7-5  item 5: maintenance_manual_car_match_extend refuses a car the printed
--        words exclude, before it writes anything; the car never joins the list.
--   7-6  item 6: mm_health() carries wrong_car, answers in under 2 s, and the
--        live number is the number of approved value + car links the rule
--        excludes.
--   7-7  item 7: one public.mm_decide_rule_change row ("Step 7: …") exists.
--   7-8  items 3 + 4 on the live data: the 18 values' 54 links read again —
--        kept / taken off — and the waiting "except turbo" values that can now
--        be placed. Then every excluded link is taken off and wrong_car is 0.
--
-- "Newer than" and clock_timestamp() matter (the item 4 mark must be newer than
-- a decide), so times use clock_timestamp(), never now() inside one statement.
--
-- Can-fail controls: every assertion is paired with a check of the OPPOSITE
-- answer, which must be false, so a check that would pass either way fails.
-- ============================================================================

begin;

create temp table step7_results (id text, status text, label text) on commit drop;

create or replace function pg_temp.mm_check(p_id text, p_ok boolean, p_label text)
returns void language plpgsql as $fn$
declare v_status text := case when p_ok is true then 'PASS' else 'FAIL' end;
begin
  insert into pg_temp.step7_results (id, status, label) values (p_id, v_status, p_label);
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

-- A real catalogue car, looked up by what the plan names. A missing car is a
-- real failure: the check is about the live rows, not a made-up copy.
create or replace function pg_temp.step7_car(
  p_make text, p_model text, p_engine text, p_drive text, p_gearbox text default null
) returns uuid language plpgsql as $fn$
declare v_id uuid;
begin
  select vc.id into v_id
  from public.vehicle_catalog vc
  where lower(vc.make) = lower(p_make)
    and lower(vc.model) = lower(p_model)
    and lower(coalesce(vc.engine_code, '')) = lower(p_engine)
    and lower(coalesce(vc.drivetrain, '')) = lower(p_drive)
    and (p_gearbox is null or lower(coalesce(vc.transmission, '')) = lower(p_gearbox))
    and coalesce(vc.status, 'active') = 'active'
    and vc.merged_into_id is null
  order by vc.id
  limit 1;
  if v_id is null then
    raise exception 'CHECK FAILED: no live car % % % % % (the plan''s real row is gone)', p_make, p_model, p_engine, p_drive, p_gearbox;
  end if;
  return v_id;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 7-1: item 1 — turbo can be "no"
-- ---------------------------------------------------------------------------
do $do$
declare
  v_plain text;
  v_yes text;
  v_blank text;
  v_pixis uuid := pg_temp.step7_car('Toyota', 'Pixis Van', 'KF-VE', '4WD', 'CVT');
  v_cond text;
  v_state text;
begin
  v_plain := private.mm_condition_state('turbo', 'FR', '4AT', 'Petrol', 'Petrol');
  v_yes := private.mm_condition_state('turbo', 'FR', '4AT', 'Turbo', 'Petrol');
  v_blank := private.mm_condition_state('turbo', 'FR', '4AT', null, 'Petrol');

  perform pg_temp.mm_check('7-1', v_plain = 'other' and v_yes = 'base' and v_blank = 'option',
    'turbo: a filled non-turbo engine type is other (got ' || v_plain || '), turbo is base (' || v_yes || '), blank is option (' || v_blank || ')');
  perform pg_temp.mm_can_fail(v_plain = 'option' or v_yes = 'option' or v_blank = 'other', '7-1 state');

  -- The real 2026 Pixis Van (KF-VE, Petrol, 4WD, CVT): the book's "Except turbo" coolant is its own figure.
  v_cond := private.mm_spec_condition_of('fluid', 'coolant_capacity_l',
    'Automatic transmission, with rear heater, except turbo', v_pixis);
  perform pg_temp.mm_check('7-1', v_cond = 'rear_heater',
    'the real KF-VE Pixis Van takes "Except turbo" as its own figure under rear_heater (got ' || coalesce(v_cond, 'null') || ')');
  perform pg_temp.mm_can_fail(v_cond = '~', '7-1 pixis except turbo');

  -- ... and the book's "turbo" figure is NOT that car's.
  v_cond := private.mm_spec_condition_of('fluid', 'coolant_capacity_l',
    'Automatic transmission, with rear heater, turbo', v_pixis);
  perform pg_temp.mm_check('7-1', v_cond = '~',
    'the real KF-VE Pixis Van is turned away by a "turbo" figure (got ' || coalesce(v_cond, 'null') || ')');
  perform pg_temp.mm_can_fail(v_cond is distinct from '~', '7-1 pixis turbo');

  -- The mapping still says "except turbo" is the base figure's word.
  v_state := private.mm_spec_condition_for('fluid', 'engine_oil_grade', 'Except turbo');
  perform pg_temp.mm_check('7-1', v_state = '!turbo', '"Except turbo" still maps to !turbo (got ' || coalesce(v_state, 'null') || ')');
  perform pg_temp.mm_can_fail(v_state = 'turbo', '7-1 mapping');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 7-2: Claude review R7-01 / R7-02 — only a fuel / power engine type proves "not turbo"; nothing guesses a blank car
-- ---------------------------------------------------------------------------
do $do$
declare
  v_s text;
  v_blank_pixis uuid;
  v_cond text;
begin
  -- A layout word or a charger says nothing about a turbo: unknown (option), never "not turbo".
  v_s := private.mm_condition_state('turbo', 'AWD', '8AT', 'V8', 'Petrol');
  perform pg_temp.mm_check('7-2', v_s = 'option', 'a "V8" engine type is not proof of no turbo (got ' || v_s || ')');
  perform pg_temp.mm_can_fail(v_s = 'other', '7-2 v8');
  v_s := private.mm_condition_state('turbo', 'AWD', '8AT', 'W12', 'Petrol');
  perform pg_temp.mm_check('7-2', v_s = 'option', 'a "W12" engine type is not proof of no turbo (got ' || v_s || ')');
  perform pg_temp.mm_can_fail(v_s = 'other', '7-2 w12');
  v_s := private.mm_condition_state('turbo', 'RWD', '6AT', 'Supercharged V8', 'Petrol');
  perform pg_temp.mm_check('7-2', v_s = 'option', 'a supercharged engine is neither turbo nor proved non-turbo (got ' || v_s || ')');
  perform pg_temp.mm_can_fail(v_s in ('base', 'other'), '7-2 supercharged');
  v_s := private.mm_condition_state('turbo', 'FF', 'CVT', 'Hybrid', 'Petrol');
  perform pg_temp.mm_check('7-2', v_s = 'other', 'a "Hybrid" engine type proves no turbo (got ' || v_s || ')');
  perform pg_temp.mm_can_fail(v_s = 'option', '7-2 hybrid');
  v_s := private.mm_condition_state('turbo', 'FF', 'CVT', 'Turbo Hybrid', 'Petrol');
  perform pg_temp.mm_check('7-2', v_s = 'base', 'a "Turbo Hybrid" is a turbo car (got ' || v_s || ')');
  perform pg_temp.mm_can_fail(v_s = 'other', '7-2 turbo hybrid');

  -- R7-02: no turbo-twin source exists and no blank car is filled; a blank KF Pixis Van keeps waiting.
  perform pg_temp.mm_check('7-2', not exists (select 1 from public.vehicle_catalog where engine_type_source = 'turbo_twin'),
    'no car carries engine_type_source = turbo_twin');
  perform pg_temp.mm_can_fail(exists (select 1 from public.vehicle_catalog where engine_type_source = 'turbo_twin'), '7-2 twin');
  select vc.id into v_blank_pixis from public.vehicle_catalog vc
  where lower(vc.model) = 'pixis van' and lower(vc.engine_code) = 'kf' and coalesce(btrim(vc.engine_type), '') = ''
  order by vc.id limit 1;
  if v_blank_pixis is null then
    raise exception 'CHECK FAILED: no blank KF Pixis Van on live to test';
  end if;
  v_cond := private.mm_spec_condition_of('fluid', 'engine_oil_grade', 'Except turbo', v_blank_pixis);
  perform pg_temp.mm_check('7-2', v_cond = '~',
    'a blank-engine Pixis Van is not proved non-turbo, so "Except turbo" waits for it (got ' || coalesce(v_cond, 'null') || ')');
  perform pg_temp.mm_can_fail(v_cond is null, '7-2 blank pixis');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 7-3: item 3 — "except / without" reads only its own phrase (the real rows)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_chr uuid := pg_temp.step7_car('Toyota', 'C-HR', '8NR-FTS', 'FF', 'MT');
  v_axio_1nr uuid := pg_temp.step7_car('Toyota', 'Corolla Axio', '1NR-FE', 'FF');
  v_axio_1nz uuid := pg_temp.step7_car('Toyota', 'Corolla Axio', '1NZ-FE', 'FF');
  v_probox_4wd uuid := pg_temp.step7_car('Toyota', 'Probox', '1NZ-FE', '4WD');
  v_probox_both uuid := pg_temp.step7_car('Toyota', 'Probox', '1NZ-FE', '2WD', '4AT / MT');
  v_probox_cng uuid := pg_temp.step7_car('Toyota', 'Probox', '1NZ-FNE', '2WD');
  v_probox_small uuid := pg_temp.step7_car('Toyota', 'Probox', '2NZ-FE', '2WD', '4AT / MT');
  v_hiace uuid := pg_temp.step7_car('Toyota', 'Hiace', '2TR-FE', '4WD', 'AT');
  v_note text;
  v_cond text;
begin
  -- C-HR: "Except EU area: unleaded gasoline only" is the gasoline figure, not "except gasoline".
  v_note := private.mm_spec_condition_for('fuel', 'fuel_grade', 'EU area: EN228; Except EU area: unleaded gasoline only');
  v_cond := private.mm_spec_condition_of('fuel', 'fuel_grade',
    'EU area: EN228; Except EU area: unleaded gasoline only', v_chr);
  perform pg_temp.mm_check('7-3', v_note = 'fuel_gasoline' and v_cond is null,
    'C-HR: "Except EU area: unleaded gasoline only" is the gasoline figure (note ' || coalesce(v_note, 'null') || ', car base = ' || coalesce(v_cond, 'null') || ')');
  perform pg_temp.mm_can_fail(v_note = '!fuel_gasoline', '7-3 chr note');
  perform pg_temp.mm_can_fail(v_cond = '~', '7-3 chr car');

  -- Axio: "Except 2NR-FKE engine, FF" keeps the 1NR-FE / 1NZ-FE FF cars (and the figure is FF's).
  v_note := private.mm_spec_condition_for('tyre', 'front', 'Except 2NR-FKE engine, FF');
  perform pg_temp.mm_check('7-3', v_note = 'drive_2wd+exc:e:2nrfke',
    'Axio: the remark is FF with the 2NR-FKE engine excluded (got ' || coalesce(v_note, 'null') || ')');
  perform pg_temp.mm_check('7-3',
    private.mm_spec_condition_of('tyre', 'front', 'Except 2NR-FKE engine, FF', v_axio_1nr) is null
    and private.mm_spec_condition_of('tyre', 'front', 'Except 2NR-FKE engine, FF', v_axio_1nz) is null,
    'Axio: both real FF cars keep the figure (1NR-FE and 1NZ-FE)');
  perform pg_temp.mm_can_fail(
    private.mm_spec_condition_of('tyre', 'front', 'Except 2NR-FKE engine, FF', v_axio_1nr) = '~', '7-3 axio');

  -- Probox: "except 1.5L gasoline FF automatic" excludes only a car that is ALL of them.
  v_note := private.mm_spec_condition_for('tyre', 'front',
    '100 kg or more load (or 4 or more passengers), except 1.5L gasoline FF automatic');
  perform pg_temp.mm_check('7-3', v_note = 'exc:c:drive_2wd~c:fuel_gasoline~c:gearbox_automatic~s:1.5',
    'Probox: the remark is one exception phrase of four things (got ' || coalesce(v_note, 'null') || ')');
  perform pg_temp.mm_check('7-3',
    private.mm_spec_condition_of('tyre', 'front',
      '100 kg or more load (or 4 or more passengers), except 1.5L gasoline FF automatic', v_probox_4wd) is null
    and private.mm_spec_condition_of('tyre', 'front',
      '100 kg or more load (or 4 or more passengers), except 1.5L gasoline FF automatic', v_probox_cng) is null
    and private.mm_spec_condition_of('tyre', 'front',
      '100 kg or more load (or 4 or more passengers), except 1.5L gasoline FF automatic', v_probox_small) is null,
    'Probox: the 4WD car, the CNG car and the 1.3L car all keep the figure');
  perform pg_temp.mm_check('7-3',
    private.mm_spec_condition_of('tyre', 'front',
      '100 kg or more load (or 4 or more passengers), except 1.5L gasoline FF automatic', v_probox_both) = '~',
    'Probox: the car recorded with BOTH gearboxes is not proved to be the automatic, so it waits');
  perform pg_temp.mm_can_fail(
    private.mm_spec_condition_of('tyre', 'front',
      '100 kg or more load (or 4 or more passengers), except 1.5L gasoline FF automatic', v_probox_both) is null, '7-3 probox');

  -- HiAce: "Rear differential, LSD, FR" is not a 4WD car's figure.
  v_note := private.mm_spec_condition_for('fluid', 'differential_oil_grade', 'Rear differential, LSD, FR');
  perform pg_temp.mm_check('7-3', v_note = 'drive_2wd+lsd', 'HiAce: "LSD, FR" is the rear-drive LSD figure (got ' || coalesce(v_note, 'null') || ')');
  perform pg_temp.mm_check('7-3',
    private.mm_spec_condition_of('fluid', 'differential_oil_grade', 'Rear differential, LSD, FR', v_hiace) = '~'
    and private.mm_spec_condition_of('fluid', 'differential_oil_grade', 'Rear differential, without LSD, FR, standard', v_hiace) = '~',
    'HiAce: the real 4WD 2TR-FE car is turned away by both FR differential figures');
  perform pg_temp.mm_can_fail(
    private.mm_spec_condition_of('fluid', 'differential_oil_grade', 'Rear differential, LSD, FR', v_hiace) is null, '7-3 hiace');

  -- The spelled-out "except" cases are one phrase each, and the old readings are gone.
  perform pg_temp.mm_check('7-3',
    private.mm_spec_condition_for('fluid', 'coolant_capacity_l', 'Gasoline, without rear heater') = 'fuel_gasoline+!rear_heater'
    and private.mm_spec_condition_for('fluid', 'differential_oil_grade', 'Without LSD, 4WD') = 'drive_4wd+!lsd'
    and private.mm_spec_condition_for('fluid', 'differential_oil_grade', 'Rear differential, without differential lock and LSD') = '!diff_lock'
    and private.mm_spec_condition_for('tyre', 'rear', 'Long van, except Just Low, Super GL, full load') = 'full_load',
    'a phrase of one word still negates that word, and the differential pair is still one phrase');
  perform pg_temp.mm_can_fail(private.mm_spec_condition_for('fluid', 'differential_oil_grade', 'Without LSD, 4WD') = '!drive_4wd+!lsd', '7-3 one word');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 7-4: item 4 — ONE link, put right from its own audit line's "before"
-- ---------------------------------------------------------------------------
do $do$
declare
  v_car uuid := pg_temp.step7_car('Toyota', 'Hiace', '2TR-FE', '4WD', 'AT');
  v_book uuid;
  v_row uuid := gen_random_uuid();
  v_before text := 'Check 7 old differential oil ' || gen_random_uuid();
  v_after text := 'Check 7 new differential oil ' || gen_random_uuid();
  v_removed boolean;
  v_restored text;
  v_table text;
  v_now text;
  v_left uuid[];
  v_status text;
begin
  -- A fixture book of its own (copied row by row, so nothing on live answers for it), and a real car whose own value
  -- the pass must give back exactly as the audit line recorded it.
  insert into public.maintenance_manual
  select (jsonb_populate_record(null::public.maintenance_manual,
            to_jsonb(m) || jsonb_build_object(
              'id', gen_random_uuid(),
              'title', 'Step 7 check book (fixture)',
              'file_key', 'step7-check/' || gen_random_uuid() || '.pdf',
              'file_sha256', md5(random()::text) || md5(random()::text),
              'make', 'Step7 Check',
              'model', 'Step 7 Car',
              'models', null,
              'status', 'waiting_check',
              'checked_at', null,
              'checked_by', null))).*
  from public.maintenance_manual m
  where m.platform_id is not null
  order by m.id
  limit 1
  returning id into v_book;

  -- The car's own figure before the (wrong) approval.
  insert into public.catalog_spec_value (spec_key, scope, vehicle_catalog_id, value, trust, trust_route, evidence_url)
  values ('engine_oil_grade', 'variant', v_car, v_before, 'confirmed', 'maker_document', 'check:step7/fixture')
  on conflict (spec_key, vehicle_catalog_id) where scope = 'variant' do update set value = excluded.value;

  -- The approved value whose words exclude this 4WD car (an FR differential figure), with its own history line.
  insert into public.maintenance_manual_spec_row
    (id, manual_id, evidence_page, kind, key, value, applies_to, version_ids, status, confidence)
  values
    (v_row, v_book, 1, 'fluid', 'differential_oil_grade', jsonb_build_object('value', v_after),
     'Rear differential, LSD, FR', array[v_car], 'active', 'confirmed');
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'spec_approve', 'catalog_spec_value', v_car::text,
          jsonb_build_object('spec_key', 'engine_oil_grade', 'value', v_before),
          jsonb_build_object('spec_key', 'engine_oil_grade', 'value', v_after,
                             'spec_row_id', v_row, 'manual_id', v_book, 'vehicle_catalog_id', v_car));
  update public.catalog_spec_value s set value = v_after
  where s.spec_key = 'engine_oil_grade' and s.vehicle_catalog_id = v_car and s.scope = 'variant';

  select * into v_removed, v_table, v_restored from private.mm_wrong_car_remove(v_row, v_car, null);

  select s.value into v_now from public.catalog_spec_value s
  where s.spec_key = 'engine_oil_grade' and s.vehicle_catalog_id = v_car and s.scope = 'variant';
  select s.version_ids, s.status into v_left, v_status from public.maintenance_manual_spec_row s where s.id = v_row;

  perform pg_temp.mm_check('7-4', v_removed and v_now = v_before,
    'the car got its own audit line''s before back (got ' || coalesce(v_now, 'null') || ')');
  perform pg_temp.mm_can_fail(v_now = v_after, '7-4 restore');

  perform pg_temp.mm_check('7-4', not (v_car = any (v_left)) and v_status = 'draft',
    'the car left the value''s list, and a value with no car left is a draft again (status ' || v_status || ', cars ' || cardinality(v_left) || ')');
  perform pg_temp.mm_can_fail(v_car = any (v_left) or v_status = 'active', '7-4 list');

  perform pg_temp.mm_check('7-4', exists (
      select 1 from public.dominion_audit_log a
      where a.action = 'manual_wrong_car_removed'
        and a.row_id = v_row::text
        and a.before ->> 'car_id' = v_car::text
        and a.before ->> 'restored' = v_before),
    'a history line manual_wrong_car_removed says what came off and what went back');
  perform pg_temp.mm_can_fail(not exists (
      select 1 from public.dominion_audit_log a
      where a.action = 'manual_wrong_car_removed' and a.row_id = v_row::text), '7-4 history');

  perform pg_temp.mm_check('7-4', exists (select 1 from public.mm_decide_book_todo t where t.manual_id = v_book),
    'the value''s book is marked "decide again"');
  perform pg_temp.mm_can_fail(not exists (select 1 from public.mm_decide_book_todo t where t.manual_id = v_book), '7-4 mark');

  -- Read again: the link is gone (a draft with no car), so nothing is removed a second time and nothing is guessed.
  perform pg_temp.mm_check('7-4',
    (select (private.mm_wrong_car_remove(v_row, v_car, null)).removed) = false,
    'a taken-off link is not taken off twice');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 7-5: item 5 — the extend refuses a car the words exclude, before it writes
-- ---------------------------------------------------------------------------
do $do$
declare
  v_car uuid := pg_temp.step7_car('Toyota', 'Hiace', '2TR-FE', '4WD', 'AT');
  v_fr uuid := pg_temp.step7_car('Toyota', 'C-HR', '8NR-FTS', 'FF', 'MT');
  v_book uuid;
  v_row uuid := gen_random_uuid();
  v_left uuid[];
  v_message text;
begin
  -- A fixture value inside a REAL book that covers the 4WD car (the extend first asks that the book covers the car),
  -- with the FR differential remark: the 4WD car is not this figure's.
  select b.manual_id into v_book
  from public.mm_books_for_car(v_car) b
  order by b.manual_id
  limit 1;
  if v_book is null then
    raise exception 'CHECK FAILED: the 7-5 fixture needs a real book that covers the 4WD HiAce';
  end if;

  insert into public.maintenance_manual_spec_row
    (id, manual_id, evidence_page, kind, key, value, applies_to, version_ids, status, confidence,
     verified_by, verified_at, approved_by_rule)
  values
    (v_row, v_book, 1, 'fluid', 'differential_oil_grade',
     jsonb_build_object('value', 'Check 7 LSD oil ' || gen_random_uuid()),
     'Rear differential, LSD, FR', array[v_fr], 'active', 'confirmed', null, now(), false);

  begin
    perform public.maintenance_manual_car_match_extend(v_row, v_car);
    perform pg_temp.mm_check('7-5', false, 'the extend must refuse the 4WD car');
  exception when others then
    v_message := sqlerrm;
    perform pg_temp.mm_check('7-5', position('exclude that car' in v_message) > 0,
      'the extend refuses the car the words exclude (' || left(v_message, 90) || ')');
  end;

  select s.version_ids into v_left from public.maintenance_manual_spec_row s where s.id = v_row;
  perform pg_temp.mm_check('7-5', not (v_car = any (v_left)),
    'the refused car never joins the value''s list');
  perform pg_temp.mm_can_fail(v_car = any (v_left), '7-5 list');

  -- The worker treats that answer as done (maintenance_manual_car_match.ts): the DB messages it matches.
  perform pg_temp.mm_check('7-5', v_message ~* 'exclude that car',
    'the worker''s "done, not a failure" test matches the database''s words');
  perform pg_temp.mm_can_fail(v_message !~* 'exclude that car', '7-5 worker');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 7-6: item 6 — the health card's new line
-- ---------------------------------------------------------------------------
do $do$
declare
  v_started timestamptz := clock_timestamp();
  v_health jsonb;
  v_ms numeric;
  v_links integer;
  v_health_links integer;
begin
  v_health := public.mm_health();
  v_ms := extract(epoch from (clock_timestamp() - v_started)) * 1000;

  select count(*) into v_links
  from public.maintenance_manual_spec_row s
  cross join lateral unnest(s.version_ids) c(car_id)
  where s.status = 'active'
    and private.mm_spec_condition_of(s.kind, s.key, s.applies_to, c.car_id, s.value) = '~';
  v_health_links := coalesce((v_health ->> 'wrong_car')::integer, -1);

  perform pg_temp.mm_check('7-6', v_health ? 'wrong_car',
    'mm_health() carries wrong_car');
  perform pg_temp.mm_check('7-6', v_health_links = v_links,
    'the card''s number is exactly the approved value + car links the rule excludes (health ' || v_health_links || ', counted ' || v_links || ')');
  perform pg_temp.mm_can_fail(v_health_links <> v_links, '7-6 count');
  perform pg_temp.mm_check('7-6', v_ms < 2000,
    'the card still answers in under 2 s (got ' || round(v_ms) || ' ms)');
  perform pg_temp.mm_can_fail(v_ms >= 2000, '7-6 speed');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 7-7: the rule-change row that makes every book decide again
-- ---------------------------------------------------------------------------
do $do$
declare v_rows integer;
begin
  select count(*) into v_rows from public.mm_decide_rule_change rc where rc.note like 'Step 7%';
  perform pg_temp.mm_check('7-7', v_rows = 1, 'one "Step 7: …" rule-change row (got ' || v_rows || ')');
  perform pg_temp.mm_can_fail(v_rows = 0, '7-7 rule row');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 7-8: the live data — the 18 values' links, the waiting "except turbo" values,
--      then the clean-up itself (item 4) and the card at 0
-- ---------------------------------------------------------------------------
do $do$
declare
  v_old18 uuid[] := array[
    '02dfaca4-3ac8-4d5e-9d03-9d3cd7a1ec87','43a72b5e-c418-4df8-9743-17f71fa741ef','b6d5790e-f7c1-4af9-b055-3ddb71d2b15e',
    '0ee26057-a784-4b0d-a65c-adf84f7f3bef','109004a5-e3c9-4f00-b597-8f050d617d0d','18888273-0889-4ea3-af9d-d627b3f9705e',
    '2a10781d-895a-4dee-8709-f220a6c0df12','2e58a579-a6b8-4b47-adac-2825ff2601b8','3193ca6a-430d-47c7-bdde-7f7870c7b1ec',
    '3c2b4ee0-0bdc-4f45-850e-7d49300f1d62','4076f146-2fe0-423b-8657-54563812e5f3','46cf7b0e-98b0-4e3a-bf3f-b68cc420c935',
    '5517017e-91b6-4a19-bd8e-d08e2873e5f7','64399a5f-918b-4c9f-b698-151cd62a4034','a27c76f5-7644-4226-b11b-c89b63067174',
    '21722a06-f51b-4070-85b5-b1d30a407de3','c14d6bbc-c297-4d3f-ab4e-a5b3e5ae14e8','cb2265d3-38fe-4d9a-a86f-aa42c23dc19e'];
  v_bad integer := 0;
  v_kept integer := 0;
  v_old_bad integer := 0;
  v_old_kept integer := 0;
  v_except_now integer := 0;
  v_wrong_before integer := 0;
  v_wrong_after integer := 0;
  v_links_before integer := 0;
  v_links_after integer := 0;
  v_taken integer := 0;
begin
  -- The 18 values the plan names, read again after items 1 + 2.
  select count(*) filter (where cond = '~'), count(*) filter (where cond is distinct from '~')
    into v_old_bad, v_old_kept
  from (
    select private.mm_spec_condition_of(s.kind, s.key, s.applies_to, c.car_id, s.value) as cond
    from public.maintenance_manual_spec_row s
    cross join lateral unnest(s.version_ids) c(car_id)
    where s.status = 'active' and s.id = any (v_old18)
  ) x;

  -- Every approved link, and the waiting "except turbo" values that can be placed again.
  select count(*) filter (where cond = '~'), count(*) filter (where cond is distinct from '~')
    into v_bad, v_kept
  from (
    select private.mm_spec_condition_of(s.kind, s.key, s.applies_to, c.car_id, s.value) as cond
    from public.maintenance_manual_spec_row s
    cross join lateral unnest(s.version_ids) c(car_id)
    where s.status = 'active'
  ) x;

  -- A waiting "except turbo" value is placeable again when a car its book covers is no longer turned away by the words
  -- (before Step 7 every car was). Its own version_ids are empty — that is exactly why it waited.
  select count(*) into v_except_now
  from public.maintenance_manual_spec_row s
  join public.maintenance_manual m on m.id = s.manual_id
  where s.status = 'draft'
    and s.applies_to ~* 'except turbo'
    and exists (
      select 1 from public.vehicle_catalog vc
      where coalesce(vc.status, 'active') = 'active'
        and vc.merged_into_id is null
        and lower(vc.make) = lower(m.make)
        and lower(vc.model) = lower(m.model)
        and public.mm_manual_covers_car(s.manual_id, vc.id) is null
        and private.mm_spec_condition_of(s.kind, s.key, s.applies_to, vc.id, s.value) is distinct from '~');

  v_wrong_before := (public.mm_health() ->> 'wrong_car')::integer;

  -- The clean-up itself runs in its own statement (see below): a STABLE rule function only sees this statement's rows.
  select count(*) into v_links_before
  from public.maintenance_manual_spec_row s
  cross join lateral unnest(s.version_ids) c(car_id)
  where s.status = 'active'
    and private.mm_spec_condition_of(s.kind, s.key, s.applies_to, c.car_id, s.value) = '~';

  -- Expected after Claude's review (measured 4 Dec ~19:30 UTC, 61 links live): the 5 group-A links, the 1 Probox link
  -- and the 38 links on the 4 blank-engine KF Pixis Vans (not proved non-turbo, R7-02: they wait until their engine
  -- type is filled) are taken off = 44; the other 17 stay.
  perform pg_temp.mm_check('7-8', v_old_bad = 44 and v_old_kept >= 17,
    'the 18 values'' links: ' || v_old_kept || ' kept / ' || v_old_bad || ' taken off (expected 17 kept / 44 taken off)');
  perform pg_temp.mm_can_fail(v_old_bad <> 44, '7-8 the 18');

  perform pg_temp.mm_check('7-8', v_except_now > 0,
    'waiting "except turbo" values with a car they can now be placed on: ' || v_except_now);
  perform pg_temp.mm_can_fail(v_except_now = 0, '7-8 except turbo');

  raise notice 'Step 7 numbers: links kept / taken off (all approved) = % / %, wrong_car before = %, waiting "except turbo" values that can now be placed = %.',
    v_kept, v_bad, v_wrong_before, v_except_now;
  raise notice 'Step 7 numbers: the 18 values'' 54 links = % kept / % taken off.', v_old_kept, v_old_bad;

  -- Remember the numbers for the next statement (the temp table survives inside this transaction).
  create temp table step7_numbers on commit drop as
  select v_bad::integer as bad, v_kept::integer as kept, v_old_bad::integer as old_bad,
         v_old_kept::integer as old_kept, v_except_now::integer as except_now,
         v_wrong_before::integer as wrong_before, v_links_before::integer as links_before;
end;
$do$;

-- The clean-up: every approved link the rule excludes is taken off (the item 4 paste file does exactly this).
do $do$
declare
  w record;
  v_taken integer := 0;
begin
  for w in
    select s.id as spec_id, c.car_id
    from public.maintenance_manual_spec_row s
    cross join lateral unnest(s.version_ids) c(car_id)
    where s.status = 'active'
      and private.mm_spec_condition_of(s.kind, s.key, s.applies_to, c.car_id, s.value) = '~'
    order by s.id, c.car_id
  loop
    if (select removed from private.mm_wrong_car_remove(w.spec_id, w.car_id, null)) then
      v_taken := v_taken + 1;
    end if;
  end loop;
  perform set_config('step7.taken', v_taken::text, false);
end;
$do$;

do $do$
declare
  v_taken integer := coalesce(current_setting('step7.taken', true), '0')::integer;
  v_links_after integer;
  v_wrong_after integer;
begin
  select count(*) into v_links_after
  from public.maintenance_manual_spec_row s
  cross join lateral unnest(s.version_ids) c(car_id)
  where s.status = 'active'
    and private.mm_spec_condition_of(s.kind, s.key, s.applies_to, c.car_id, s.value) = '~';
  v_wrong_after := (public.mm_health() ->> 'wrong_car')::integer;

  perform pg_temp.mm_check('7-8', v_links_after = 0 and v_wrong_after = 0
      and v_taken = (select links_before from step7_numbers),
    'every excluded link is taken off: ' || v_taken || ' taken off, ' || v_links_after || ' left, the card at ' || v_wrong_after);
  perform pg_temp.mm_can_fail(v_links_after > 0 or v_wrong_after > 0, '7-8 clean-up');
end;
$do$;

-- ---------------------------------------------------------------------------
-- The result: the whole check fails if any item failed. The per-item PASS/FAIL was printed as each one ran (and is
-- written into a session setting, because the temp table dies with the rollback below).
-- ---------------------------------------------------------------------------
do $do$
declare v_failed text;
begin
  select string_agg(r.id, ', ' order by r.id) into v_failed
  from pg_temp.step7_results r where r.status = 'FAIL';
  perform set_config('step7.failed', coalesce(v_failed, ''), false);
  if v_failed is not null then
    raise exception 'STEP 7 CHECK FAILED: % (each item was printed above)', v_failed;
  end if;
end;
$do$;

rollback;

select case
         when coalesce(current_setting('step7.failed', true), '') = '' then 'STEP 7 CHECK PASSED (7-1 .. 7-8)'
         else 'STEP 7 CHECK FAILED: ' || current_setting('step7.failed', true)
       end as result;

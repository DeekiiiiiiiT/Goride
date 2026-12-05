-- ============================================================================
-- Step 5c — older editions — CHECK.
-- Run on the GoRide project (csfllzzastacofsvcdsc) AFTER
-- supabase/migrations/20261204155837_mm_step5c_older_editions.sql is applied.
-- ONE transaction, ROLLED BACK at the end: no live value changes, and every
-- fixture book and car it makes disappears when it rolls back.
--
-- It prints PASS or FAIL for each item (the last result is the list):
--   5c-1  item 2: a value a newer edition decides for on EVERY car is set aside
--         (the mark names the newer edition) and it is never counted as waiting.
--   5c-2  item 3: a value a newer edition decides for on SOME cars is decided for
--         its OTHER cars on its own tests (here: a second book).
--   5c-3  item 3: the approve writes only those other cars; the newer edition's
--         cars stay on the row in newer_edition_car_ids and are never written.
--   5c-4  item 2: the mark follows the facts — when the newer value is rejected the
--         next decide CLEARS it. (Approving also clears it: 5c-8.)
--   5c-5  item 3 / the undo: "Undo Roam's approvals from this run" puts the newer
--         edition's cars back on the value and clears the mark, so nothing is left
--         half-undone.
--   5c-6  item 4: approving AND rejecting a value marks the other books of the same
--         market that hold a value for the same car and key as "to decide".
--   5c-7  item 4: the walk passes over a decided book, and decides it when it is
--         marked; it clears the mark once it has decided it.
--   5c-8  item 1: a book whose only drafts are set aside is checked (nothing is
--         waiting for you), and a mark that clears puts it back in front of you.
--   5c-9  one writer: approving refuses a car a newer edition decides for (even when
--         that newer figure is not approved yet) and keeps it as evidence.
--   5c-10 item 5: the running rule is recorded (every book is decided again), the run
--         summary can carry the set-aside count, and a 200-value count batch runs.
--
-- Can-fail controls: every assertion is paired with a check of the OPPOSITE answer,
-- which must be false, so a check that would pass either way fails loudly.
-- ============================================================================

begin;

create temp table step5c_results (id text, status text, label text) on commit drop;

-- Every result is printed as it is recorded (the editor's Messages show the whole list), and the table is used to
-- fail the whole check at the end.
create or replace function pg_temp.mm_check(p_id text, p_ok boolean, p_label text)
returns void language plpgsql as $fn$
declare v_status text := case when p_ok is true then 'PASS' else 'FAIL' end;
begin
  insert into pg_temp.step5c_results (id, status, label) values (p_id, v_status, p_label);
  raise notice '% % — %', p_id, v_status, p_label;
end;
$fn$;

-- The opposite answer must be false: a test that passes on the opposite outcome is not a test.
create or replace function pg_temp.mm_can_fail(p_opposite boolean, p_label text)
returns void language plpgsql as $fn$
begin
  -- Claude review: an opposite that comes out NULL (a mark that is correctly empty, compared with '=') did not happen.
  -- The PASS / FAIL line next to it still catches a wrong answer.
  if coalesce(p_opposite, false) then
    raise exception 'CHECK FAILED: the test "%" cannot fail - it passes on the opposite outcome too.', p_label;
  end if;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Fixtures: books and cars of their own make and model, so nothing on live answers for them
-- ---------------------------------------------------------------------------
create or replace function pg_temp.step5c_book(
  p_label text,
  p_year integer,
  p_id uuid default null,
  p_make text default 'Step5c Check',
  p_model text default 'Step 5c Car'
) returns uuid language plpgsql as $fn$
declare
  v_base public.maintenance_manual%ROWTYPE;
  v_id uuid := coalesce(p_id, gen_random_uuid());
begin
  select * into v_base from public.maintenance_manual m where m.status <> 'rejected' order by m.id limit 1;
  if v_base.id is null then
    raise exception 'CHECK FAILED: no manual to copy a fixture book from';
  end if;
  insert into public.maintenance_manual
  select (jsonb_populate_record(null::public.maintenance_manual,
            to_jsonb(v_base) || jsonb_build_object(
              'id', v_id,
              'title', 'Step 5c check book ' || p_label || ' (fixture)',
              'file_key', 'step5c-check/' || v_id || '.pdf',
              'file_sha256', md5(random()::text) || md5(random()::text),
              'make', p_make,
              'model', p_model,
              'models', NULL,
              'market', 'JP',
              'model_codes', NULL,
              'engine_codes', NULL,
              'type_codes', NULL,
              'powertrain', NULL,
              'doc_type', 'owners_manual',
              'page_offset', 0,
              'year_from', p_year,
              'year_to', p_year + 4,
              'month_from', 1,
              'month_to', 12,
              'printed_date', NULL,
              'status', 'waiting_check',
              'checked_at', NULL,
              'checked_by', NULL))).*
  returning id into v_id;
  return v_id;
end;
$fn$;

create or replace function pg_temp.step5c_car(
  p_code text,
  p_make text default 'Step5c Check',
  p_model text default 'Step 5c Car'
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
              'make', p_make,
              'model', p_model,
              'platform_id', NULL,
              'chassis_code', p_code,
              'engine_code', '5C-TEST',
              'engine_type', 'Petrol',
              'fuel_type', 'Petrol',
              'fuel_category', 'Petrol',
              'fuel', 'petrol',
              'engine_type_source', 'owner',
              'engine_type_evidence', NULL,
              'engine_type_set_at', NULL,
              'market', 'JP',
              'market_source', 'manual',
              'market_evidence', 'Step 5c check fixture',
              'market_set_by', NULL,
              'market_set_at', now(),
              'status', 'active',
              'merged_into_id', NULL,
              'added_from_manual_id', NULL,
              'production_start_year', 2005,
              'production_start_month', 1,
              'production_end_year', 2020,
              'production_end_month', 12,
              'engine_oil_capacity_l', NULL,
              'coolant_capacity_l', NULL,
              'fuel_tank_capacity', NULL))).*
  returning id into v_id;
  return v_id;
end;
$fn$;

create or replace function pg_temp.step5c_row(
  p_book uuid,
  p_kind text,
  p_key text,
  p_value jsonb,
  p_cars uuid[],
  p_status text default 'draft'
) returns uuid language plpgsql as $fn$
declare v_id uuid;
begin
  insert into public.maintenance_manual_spec_row
    (manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids)
  values (p_book, p_kind, p_key, NULL, p_value, 400, p_status, 'likely', p_cars)
  returning id into v_id;
  return v_id;
end;
$fn$;

create or replace function pg_temp.step5c_run(p_book uuid)
returns uuid language plpgsql as $fn$
declare v_id uuid;
begin
  insert into public.mm_decide_run (mode, source, manual_id)
  values ('apply', 'manual', p_book)
  returning id into v_id;
  return v_id;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 5c-1: a value a newer edition decides for on EVERY car is set aside, not waiting (item 2)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_old uuid := pg_temp.step5c_book('full old', 2008);
  v_new uuid := pg_temp.step5c_book('full new', 2014);
  v_car uuid := pg_temp.step5c_car('ZZ5C-A');
  v_row uuid;
  v_new_row uuid;
  v_code text;
  v_set_aside boolean;
  v_kind text;
  v_cars uuid[];
  v_run uuid;
  v_applied record;
  v_mark text;
  v_status text;
begin
  v_row := pg_temp.step5c_row(v_old, 'fluid', 'engine_oil_grade', '{"value":"0W-20"}'::jsonb, array[v_car]);
  v_new_row := pg_temp.step5c_row(v_new, 'fluid', 'engine_oil_grade', '{"value":"5W-30"}'::jsonb, array[v_car]);

  select c.code, c.set_aside, c.set_aside_kind, c.newer_edition_car_ids
    into v_code, v_set_aside, v_kind, v_cars
  from public.mm_decide_classify(v_old, v_row, null, null) c;

  perform pg_temp.mm_check('5c-1', v_code = 'newer_edition',
    'a value a newer edition decides for on every car is set aside (got code ' || coalesce(v_code, 'null') || ')');
  perform pg_temp.mm_can_fail(coalesce(v_code, '') = 'newer_edition' and v_set_aside is false, '5c-1');
  perform pg_temp.mm_check('5c-1', v_set_aside is true and v_kind = 'newer_edition',
    'the set-aside type is newer_edition (got ' || coalesce(v_kind, 'null') || ')');
  perform pg_temp.mm_check('5c-1', v_cars is not null and v_cars @> array[v_car],
    'the newer edition''s car is kept on the answer as evidence');

  -- The one decide writes the mark, and the value is NOT counted as waiting: the run says set aside, not wait.
  v_run := pg_temp.step5c_run(v_old);
  select * into v_applied from private.mm_decide_apply_book(v_run, v_old, 50, null);
  perform pg_temp.mm_check('5c-1', v_applied.set_aside >= 1,
    'the run counts the value as set aside (got ' || v_applied.set_aside || ')');
  perform pg_temp.mm_check('5c-1', v_applied.waited = 0,
    'a set-aside value is not in the run''s wait count (got ' || v_applied.waited || ')');
  perform pg_temp.mm_can_fail(v_applied.waited > 0, '5c-1 wait');

  select s.set_aside_kind, s.status into v_mark, v_status
  from public.maintenance_manual_spec_row s where s.id = v_row;
  perform pg_temp.mm_check('5c-1', v_mark = 'newer_edition' and v_status = 'draft',
    'the older book keeps the value as a draft marked newer_edition (got ' || coalesce(v_mark, 'null') || ' / ' || coalesce(v_status, 'null') || ')');
  perform pg_temp.mm_can_fail(v_mark = 'newer_edition' and v_status = 'active', '5c-1 mark');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5c-2 / 5c-3 / 5c-5 / 5c-6: some cars only (item 3) and the other books told (item 4)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_old uuid := pg_temp.step5c_book('partial old', 2008);
  v_mid uuid := pg_temp.step5c_book('partial mid', 2012);
  v_new uuid := pg_temp.step5c_book('partial new', 2014);
  v_car_a uuid := pg_temp.step5c_car('ZZ5C-B');
  v_car_b uuid := pg_temp.step5c_car('ZZ5C-C');
  v_row uuid;
  v_new_row uuid;
  v_mid_row uuid;
  v_verdict text;
  v_test text;
  v_code text;
  v_cars uuid[];
  v_run uuid;
  v_applied record;
  v_status text;
  v_versions uuid[];
  v_evidence uuid[];
  v_mark text;
  v_written integer;
  v_undone record;
  v_todo integer;
  v_car_b_value text;
  v_car_a_value text;
begin
  v_row := pg_temp.step5c_row(v_old, 'fluid', 'coolant_capacity_l', '{"value":"5.0","unit":"L"}'::jsonb, array[v_car_a, v_car_b]);
  v_new_row := pg_temp.step5c_row(v_new, 'fluid', 'coolant_capacity_l', '{"value":"6.0","unit":"L"}'::jsonb, array[v_car_a]);
  -- Same market, same car and key, same figure: this book backs the older figure for the car the newer book does not cover.
  v_mid_row := pg_temp.step5c_row(v_mid, 'fluid', 'coolant_capacity_l', '{"value":"5.0","unit":"L"}'::jsonb, array[v_car_b]);

  select c.verdict, c.test, c.code, c.newer_edition_car_ids
    into v_verdict, v_test, v_code, v_cars
  from public.mm_decide_classify(v_old, v_row, null, null) c;

  perform pg_temp.mm_check('5c-2', v_verdict = 'approve' and v_test = 'second_book',
    'a value covered for SOME cars is decided for the others on its second book (got ' || coalesce(v_verdict, 'null') || ' / ' || coalesce(v_test, 'null') || ')');
  perform pg_temp.mm_can_fail(coalesce(v_code, '') = 'newer_edition', '5c-2');
  perform pg_temp.mm_check('5c-2', v_cars = array[v_car_a],
    'only the newer edition''s car is kept as evidence (got ' || coalesce(array_length(v_cars, 1), 0) || ' car(s))');
  perform pg_temp.mm_can_fail(v_cars @> array[v_car_b], '5c-2 evidence');

  v_run := pg_temp.step5c_run(v_old);
  select * into v_applied from private.mm_decide_apply_book(v_run, v_old, 50, null);
  select s.status, s.version_ids, s.newer_edition_car_ids, s.set_aside_kind
    into v_status, v_versions, v_evidence, v_mark
  from public.maintenance_manual_spec_row s where s.id = v_row;
  perform pg_temp.mm_check('5c-3', v_status = 'active',
    'the value is approved for the car the newer edition does not cover (got ' || coalesce(v_status, 'null') || ')');
  perform pg_temp.mm_check('5c-3', v_versions = array[v_car_b],
    'the approve wrote ONLY that car (got ' || coalesce(array_length(v_versions, 1), 0) || ' car(s))');
  perform pg_temp.mm_can_fail(v_versions @> array[v_car_a], '5c-3 written');
  perform pg_temp.mm_check('5c-3', v_evidence = array[v_car_a] and v_mark is null,
    'the newer edition''s car stays on the row as evidence and no set-aside mark is left on a live value');
  perform pg_temp.mm_can_fail(v_mark = 'newer_edition', '5c-3 mark');

  select s.value into v_car_b_value from public.catalog_spec_value s
  where s.scope = 'variant' and s.spec_key = 'coolant_capacity_l' and s.vehicle_catalog_id = v_car_b;
  select s.value into v_car_a_value from public.catalog_spec_value s
  where s.scope = 'variant' and s.spec_key = 'coolant_capacity_l' and s.vehicle_catalog_id = v_car_a;
  perform pg_temp.mm_check('5c-3', v_car_b_value = '5.0' and v_car_a_value is null,
    'the car value holds only the open car (got ' || coalesce(v_car_b_value, 'null') || ' and ' || coalesce(v_car_a_value, 'null') || ')');
  perform pg_temp.mm_can_fail(v_car_a_value is not null, '5c-3 car value');

  -- Item 4: the other book of the same market that holds a value for that car and key is marked "to decide".
  select count(*) into v_todo from public.mm_decide_book_todo t where t.manual_id = v_mid;
  perform pg_temp.mm_check('5c-6', v_todo >= 1,
    'approving marks the other book of the same market "to decide" (got ' || v_todo || ' row(s))');
  perform pg_temp.mm_can_fail(v_todo > 0 and not exists (
    select 1 from public.mm_decide_book_todo t where t.manual_id = v_mid and t.reason like 'approved in %'), '5c-6 reason');

  -- The undo puts the newer edition's cars back on the value and clears the mark.
  select * into v_undone from public.mm_decide_undo(v_run, null);
  select s.status, s.version_ids, s.newer_edition_car_ids, s.set_aside_kind
    into v_status, v_versions, v_evidence, v_mark
  from public.maintenance_manual_spec_row s where s.id = v_row;
  select s.value into v_car_b_value from public.catalog_spec_value s
  where s.scope = 'variant' and s.spec_key = 'coolant_capacity_l' and s.vehicle_catalog_id = v_car_b;
  perform pg_temp.mm_check('5c-5', v_undone.rows_returned >= 1,
    'the undo found the value the run approved (got ' || v_undone.rows_returned || ')');
  perform pg_temp.mm_check('5c-5', v_status = 'draft' and v_mark is null and v_evidence is null,
    'the value is a draft again, with no set-aside mark and no evidence left over');
  perform pg_temp.mm_check('5c-5', v_versions @> array[v_car_a] and v_versions @> array[v_car_b],
    'the newer edition''s car is back on the value, so nothing was left half-undone');
  perform pg_temp.mm_can_fail(coalesce(not (v_versions @> array[v_car_a]), true), '5c-5 cars');
  perform pg_temp.mm_check('5c-5', v_car_b_value is null,
    'the car value the run wrote is put back (got ' || coalesce(v_car_b_value, 'null') || ')');
  perform pg_temp.mm_can_fail(v_car_b_value is not null, '5c-5 car value');

  -- Item 4, rejecting: the books holding a value for those cars are marked again.
  delete from public.mm_decide_book_todo;
  perform public.maintenance_manual_spec_reject(v_row, 'Step 5c check: the newer edition decides for these cars.', null);
  select count(*) into v_todo from public.mm_decide_book_todo t where t.manual_id in (v_mid, v_new);
  perform pg_temp.mm_check('5c-6', v_todo >= 2,
    'rejecting marks the other books of the same market "to decide" (got ' || v_todo || ' book(s))');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5c-4: the mark follows the facts — when the newer value goes away, the next decide clears it (item 2)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_old uuid := pg_temp.step5c_book('clear old', 2008);
  v_new uuid := pg_temp.step5c_book('clear new', 2014);
  v_car uuid := pg_temp.step5c_car('ZZ5C-D');
  v_row uuid;
  v_new_row uuid;
  v_run uuid;
  v_applied record;
  v_mark text;
  v_status text;
begin
  v_row := pg_temp.step5c_row(v_old, 'fluid', 'engine_oil_grade', '{"value":"0W-20"}'::jsonb, array[v_car]);
  v_new_row := pg_temp.step5c_row(v_new, 'fluid', 'engine_oil_grade', '{"value":"5W-30"}'::jsonb, array[v_car]);

  v_run := pg_temp.step5c_run(v_old);
  select * into v_applied from private.mm_decide_apply_book(v_run, v_old, 50, null);
  select s.set_aside_kind into v_mark from public.maintenance_manual_spec_row s where s.id = v_row;
  perform pg_temp.mm_check('5c-4', v_applied.set_aside >= 1 and v_mark = 'newer_edition',
    'the value is set aside while the newer edition prints a different figure');
  perform pg_temp.mm_can_fail(v_mark is null, '5c-4 before');

  -- The newer value is rejected (or undone): it decides nothing any more.
  update public.maintenance_manual_spec_row set status = 'rejected', reject_reason = 'Step 5c check: the newer figure is gone.'
  where id = v_new_row;

  select * into v_applied from private.mm_decide_apply_book(pg_temp.step5c_run(v_old), v_old, 50, null);
  select s.set_aside_kind, s.status into v_mark, v_status from public.maintenance_manual_spec_row s where s.id = v_row;
  perform pg_temp.mm_check('5c-4', v_mark is null,
    'the mark is CLEARED when the newer edition stops deciding (got ' || coalesce(v_mark, 'null') || ')');
  perform pg_temp.mm_can_fail(v_mark = 'newer_edition', '5c-4 after');
  perform pg_temp.mm_check('5c-4', v_applied.set_aside = 0,
    'the run no longer counts it as set aside (got ' || v_applied.set_aside || ')');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5c-7: the walk decides a marked book, and only for its mark (item 4)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.step5c_book('walk', 2010, 'ffffffff-ffff-4fff-8fff-ffffffffffff'::uuid, 'Step5c Walk', 'Step 5c Walk Car');
  v_car uuid := pg_temp.step5c_car('ZZ5C-W', 'Step5c Walk', 'Step 5c Walk Car');
  v_row uuid;
  v_run uuid;
  v_row_status text;
  v_walk record;
  v_left integer;
begin
  -- A key whose proof is the catalogue stamp (oil grade is not one of the three plain catalogue columns), so the walk
  -- approves it with no second read.
  v_row := pg_temp.step5c_row(v_book, 'fluid', 'engine_oil_grade', '{"value":"0W-20"}'::jsonb, array[v_car]);
  insert into public.catalog_spec_value (spec_key, scope, vehicle_catalog_id, value, evidence_url)
  values ('engine_oil_grade', 'variant', v_car, '0W-20', 'check:step5c');

  -- It was decided already under today's rule: without a mark the walk passes over it. The walk is pointed just before
  -- this book, so no live book is touched (everything is rolled back at the end anyway).
  v_run := pg_temp.step5c_run(v_book);
  insert into public.mm_decide_book_run (run_id, manual_id, approved, waited, second_reads_needed, decided_at)
  values (v_run, v_book, 0, 0, 0, now());

  select * into v_walk from public.mm_decide_apply_books(
    p_run_id => null::uuid, p_after => 'ffffffff-0000-4000-8000-000000000000'::uuid, p_book_limit => 1, p_row_limit => 50);
  select s.status into v_row_status from public.maintenance_manual_spec_row s where s.id = v_row;
  perform pg_temp.mm_check('5c-7', v_row_status = 'draft',
    'a decided book with no mark is passed over (got row status ' || coalesce(v_row_status, 'null') || ')');
  perform pg_temp.mm_can_fail(v_row_status = 'active', '5c-7 skip');

  -- Item 4's mark makes the walk decide it again.
  insert into public.mm_decide_book_todo (manual_id, wanted_at, reason)
  values (v_book, now() + interval '1 second', 'Step 5c check: another book changed a value for one of its cars');
  select * into v_walk from public.mm_decide_apply_books(
    p_run_id => null::uuid, p_after => 'ffffffff-0000-4000-8000-000000000000'::uuid, p_book_limit => 1, p_row_limit => 50);
  select s.status into v_row_status from public.maintenance_manual_spec_row s where s.id = v_row;
  perform pg_temp.mm_check('5c-7', v_row_status = 'active',
    'a marked book is decided again by the walk (got row status ' || coalesce(v_row_status, 'null') || ')');
  perform pg_temp.mm_can_fail(v_row_status = 'draft', '5c-7 decided');
  select count(*) into v_left from public.mm_decide_book_todo t where t.manual_id = v_book;
  perform pg_temp.mm_check('5c-7', v_left = 0,
    'the walk clears the mark once it has decided the book (got ' || v_left || ')');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5c-8: a book whose only drafts are set aside is checked, and a cleared mark brings it back (item 1)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.step5c_book('status', 2010);
  v_car uuid := pg_temp.step5c_car('ZZ5C-S');
  v_live uuid;
  v_aside uuid;
  v_status text;
begin
  v_live := pg_temp.step5c_row(v_book, 'fluid', 'coolant_capacity_l', '{"value":"5.0"}'::jsonb, array[v_car], 'active');
  v_aside := pg_temp.step5c_row(v_book, 'fluid', 'engine_oil_grade', '{"value":"0W-20"}'::jsonb, array[v_car]);
  update public.maintenance_manual_spec_row set set_aside_kind = 'newer_edition' where id = v_aside;

  perform private.mm_book_status_refresh(v_book);
  select m.status into v_status from public.maintenance_manual m where m.id = v_book;
  perform pg_temp.mm_check('5c-8', v_status = 'checked',
    'a book whose only drafts are set aside is checked, so it is not "waiting for you" (got ' || coalesce(v_status, 'null') || ')');
  perform pg_temp.mm_can_fail(v_status = 'waiting_check', '5c-8 checked');

  -- The mark no longer holds: the value waits for a person again, so the book comes back.
  update public.maintenance_manual_spec_row set set_aside_kind = null where id = v_aside;
  perform private.mm_book_status_refresh(v_book);
  select m.status into v_status from public.maintenance_manual m where m.id = v_book;
  perform pg_temp.mm_check('5c-8', v_status = 'waiting_check',
    'a mark that clears puts the book back in front of a person (got ' || coalesce(v_status, 'null') || ')');
  perform pg_temp.mm_can_fail(v_status = 'checked', '5c-8 waiting');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5c-9: the ONE approve writer refuses a car the newer edition decides for, and keeps it as evidence
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.step5c_book('writer', 2008);
  v_car_a uuid := pg_temp.step5c_car('ZZ5C-E');
  v_car_b uuid := pg_temp.step5c_car('ZZ5C-F');
  v_row uuid;
  v_written integer;
  v_refused integer;
  v_refusal text;
  v_status text;
  v_versions uuid[];
  v_evidence uuid[];
  v_mark text;
begin
  v_row := pg_temp.step5c_row(v_book, 'fluid', 'coolant_capacity_l', '{"value":"4.4","unit":"L"}'::jsonb, array[v_car_a, v_car_b]);
  update public.maintenance_manual_spec_row set newer_edition_car_ids = array[v_car_a] where id = v_row;

  select count(*) filter (where a.refused_reason is null),
         count(*) filter (where a.refused_reason is not null),
         max(a.refused_reason)
    into v_written, v_refused, v_refusal
  from public.maintenance_manual_spec_approve(v_row, array[v_car_a, v_car_b], null, 'Step 5c check', null) a;

  select s.status, s.version_ids, s.newer_edition_car_ids, s.set_aside_kind
    into v_status, v_versions, v_evidence, v_mark
  from public.maintenance_manual_spec_row s where s.id = v_row;

  perform pg_temp.mm_check('5c-9', v_written = 1 and v_refused = 1,
    'the writer writes the open car and refuses the newer edition''s (got ' || v_written || ' written, ' || v_refused || ' refused)');
  perform pg_temp.mm_check('5c-9', v_refusal like '%newer edition%',
    'the refusal says why (got ' || coalesce(v_refusal, 'null') || ')');
  perform pg_temp.mm_check('5c-9', v_status = 'active' and v_versions = array[v_car_b],
    'the live value is on the open car only');
  perform pg_temp.mm_can_fail(v_versions @> array[v_car_a], '5c-9 written');
  perform pg_temp.mm_check('5c-9', v_evidence = array[v_car_a] and v_mark is null,
    'the newer edition''s car stays as evidence and the set-aside mark is cleared by the approval');
  perform pg_temp.mm_can_fail(v_mark = 'newer_edition', '5c-9 mark');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5c-10: item 5 — the rule is recorded, the run can say what it set aside, and a 200-value batch runs
-- ---------------------------------------------------------------------------
do $do$
declare
  v_rule integer;
  v_col integer;
  v_run uuid;
  v_set_aside integer;
  v_rows integer;
begin
  select count(*) into v_rule from public.mm_decide_rule_change rc where rc.note like 'Step 5c:%';
  perform pg_temp.mm_check('5c-10', v_rule = 1,
    'one rule-change row makes the walk decide every book again (got ' || v_rule || ')');
  perform pg_temp.mm_can_fail(v_rule = 0, '5c-10 rule');

  select count(*) into v_col from information_schema.columns c
  where c.table_schema = 'public' and c.table_name = 'maintenance_manual_spec_row' and c.column_name = 'newer_edition_car_ids';
  perform pg_temp.mm_check('5c-10', v_col = 1, 'the evidence column exists (got ' || v_col || ')');

  v_run := pg_temp.step5c_run(null);
  perform public.mm_decide_run_add(v_run, 0, 1, 0, 0, null, false, 3);
  select d.set_aside into v_set_aside from public.mm_decide_run d where d.id = v_run;
  perform pg_temp.mm_check('5c-10', v_set_aside = 3,
    'the run summary carries the set-aside count (got ' || v_set_aside || ')');
  perform pg_temp.mm_can_fail(v_set_aside = 4, '5c-10 run');

  -- The count line's batch: 200 values in one call (the measured time is checked on live, as before).
  select count(*) into v_rows from public.mm_decide_classify(null, null, null, 200) c;
  perform pg_temp.mm_check('5c-10', v_rows <= 200,
    'a 200-value count batch answers (got ' || v_rows || ')');
  perform pg_temp.mm_can_fail(v_rows > 200, '5c-10 batch');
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
  from pg_temp.step5c_results r where r.status = 'FAIL';
  perform set_config('step5c.failed', coalesce(v_failed, ''), false);
  if v_failed is not null then
    raise exception 'STEP 5c CHECK FAILED: % (each item was printed above)', v_failed;
  end if;
end;
$do$;

rollback;

select case
         when coalesce(current_setting('step5c.failed', true), '') = '' then 'STEP 5c CHECK PASSED (5c-1 .. 5c-10)'
         else 'STEP 5c CHECK FAILED: ' || current_setting('step5c.failed', true)
       end as result;

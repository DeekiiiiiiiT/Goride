-- ============================================================================
-- Step 4e (C4c-12) - the maker's book is the truth - CHECK.
-- Run on the GoRide project (csfllzzastacofsvcdsc) AFTER
-- supabase/migrations/20261204003546_mm_step4e_book_is_truth.sql is applied.
-- ONE transaction, ROLLED BACK at the end: no live value changes.
--
-- Proves, each with a can-fail control that really can fail:
--   4e-1  a value only this book prints gets verdict second_read (it is no longer a wait), inside the range.
--   4e-2  the same value OUTSIDE the normal range gets the same answer: out_of_range / no_range / no_number are not
--         answers of the rule any more, in its body or in a 1,200-row read of the library.
--   4e-3  a second book printing the same figure approves an OUTSIDE-range value (was out_of_range before).
--   4e-4  the catalogue already holding an outside-range figure approves it.
--   4e-5  the other reader agreeing on the same page approves an outside-range value, with test "second_read".
--   4e-6  the other reader disagreeing waits as second_read_disagrees, never as a range answer.
--   4e-7  the other gates still wait: unknown lamp, unknown condition, not sure, no car, the note, a bad tyre key, a
--         book that does not cover its cars, one book giving a car two figures, a newer edition, another book
--         disagreeing.
--   4e-8  the range is information, not a gate: mm_spec_outside_range / mm_spec_outside_range_rows /
--         mm_car_outside_range say true outside and false inside, and the plain sentence names the range.
--   4e-9  one mm_decide_rule_change row for this rule, so every book is decided again.
--   4e-10 the second-read list: deciding a book that still needs a read records it, the worker's list answers with that
--         book, and once the read agrees and the value is approved the book leaves the list.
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
-- Fixtures: a book and a car of its own, so nothing on live can answer for them
-- ---------------------------------------------------------------------------
-- Every fixture book is a copy of ONE live JP book (its make/model/platform/market/型式), under its own id, title and
-- file, so the fixture books cover the fixture cars. The car is a copy of a live car on that platform under its own
-- id: no live spec row names it, so the only values in play are the rows a test inserts. The three catalogue columns a
-- maker value is compared with are cleared, so "the catalogue already holds it" is only true when a test says so.
create or replace function pg_temp.fixture_book(
  p_label text,
  p_printed date default '2099-01-01',
  p_uploaded timestamptz default '2099-01-01 00:00:00+00',
  p_pages integer default null
) returns uuid language plpgsql as $fn$
declare
  v_base public.maintenance_manual%ROWTYPE;
  v_id uuid;
begin
  select * into v_base from public.maintenance_manual m
  where m.market = 'JP' and m.status <> 'rejected' and m.engine_codes is null
  order by m.id limit 1;
  if v_base.id is null then
    select * into v_base from public.maintenance_manual m where m.market = 'JP' and m.status <> 'rejected' order by m.id limit 1;
  end if;
  insert into public.maintenance_manual
  select (jsonb_populate_record(null::public.maintenance_manual,
            to_jsonb(v_base) || jsonb_build_object(
              'id', gen_random_uuid(),
              'title', v_base.title || ' (' || p_label || ')',
              'file_key', '4e-check/' || gen_random_uuid() || '.pdf',
              'file_sha256', md5(random()::text) || md5(random()::text),
              'page_count', COALESCE(p_pages, v_base.page_count),
              'uploaded_at', p_uploaded,
              'printed_date', p_printed))).*
  returning id into v_id;
  return v_id;
end;
$fn$;

create or replace function pg_temp.fixture_car(p_book uuid, p_label text default '4e')
returns uuid language plpgsql as $fn$
declare
  v_platform uuid;
  v_base public.vehicle_catalog%ROWTYPE;
  v_id uuid;
begin
  select platform_id into v_platform from public.maintenance_manual m where m.id = p_book;
  select vc.* into v_base from public.vehicle_catalog vc
  where vc.status = 'active' and public.mm_manual_covers_car(p_book, vc.id) is null
  order by (vc.platform_id = v_platform) desc, vc.id
  limit 1;
  if v_base.id is null then
    select vc.* into v_base from public.vehicle_catalog vc where vc.status = 'active' order by vc.id limit 1;
  end if;
  insert into public.vehicle_catalog
  select (jsonb_populate_record(null::public.vehicle_catalog,
            to_jsonb(v_base) || jsonb_build_object(
              'id', gen_random_uuid(),
              'platform_id', v_platform,
              'engine_oil_capacity_l', NULL,
              'coolant_capacity_l', NULL,
              'fuel_tank_capacity', NULL,
              'chassis_code', upper(substr(p_label, 1, 2)) || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)))).*
  returning id into v_id;
  return v_id;
end;
$fn$;

-- One spec row on a fixture book and car.
create or replace function pg_temp.fixture_row(
  p_book uuid, p_car uuid, p_kind text, p_key text, p_value jsonb,
  p_page integer default 10, p_status text default 'draft', p_conf text default 'likely',
  p_ids uuid[] default null, p_note text default null, p_applies text default null
) returns uuid language plpgsql as $fn$
declare v_id uuid;
begin
  insert into public.maintenance_manual_spec_row
    (manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids, draft_note)
  values (p_book, p_kind, p_key, p_applies, p_value, p_page, p_status, p_conf,
          COALESCE(p_ids, ARRAY[p_car]), p_note)
  returning id into v_id;
  return v_id;
end;
$fn$;

-- The rule, for one row (the fields the checks read).
create or replace function pg_temp.verdict_of(p_row uuid)
returns table (verdict text, test text, code text, needs_second_read boolean)
language sql stable as $fn$
  select c.verdict, c.test, c.code, c.needs_second_read
  from public.mm_decide_classify(NULL, p_row, NULL, NULL) c;
$fn$;

-- ---------------------------------------------------------------------------
-- 4e-1 / 4e-2: a value only this book prints waits for a second read, in or out of the range
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.fixture_book('4e second read');
  v_car uuid := pg_temp.fixture_car(v_book, '4eSR');
  v_in uuid;
  v_out uuid;
  v record;
  v_range_codes integer;
  v_body text;
begin
  -- Engine oil 4.6 L is inside the range (2.0-10.0 L); washer 0.25 L is outside its range (0.5-8.0 L).
  v_in := pg_temp.fixture_row(v_book, v_car, 'fluid', 'engine_oil_capacity_l', '{"value":"4.6"}'::jsonb, 11);
  v_out := pg_temp.fixture_row(v_book, v_car, 'fluid', 'washer_capacity_l', '{"value":"0.25"}'::jsonb, 12);

  select * into v from pg_temp.verdict_of(v_in);
  perform pg_temp.mm_assert(v.verdict = 'second_read',
    '4e-1: a value only this book prints gets a second read (got ' || COALESCE(v.verdict, 'nothing') || ' / ' || COALESCE(v.code, 'no code') || ')');
  perform pg_temp.mm_assert(v.needs_second_read, '4e-1: the verdict says a second read is needed');
  perform pg_temp.mm_assert_can_fail(v.verdict = 'wait', '4e-1: it is not a wait any more');

  select * into v from pg_temp.verdict_of(v_out);
  perform pg_temp.mm_assert(v.verdict = 'second_read',
    '4e-2: the same value OUTSIDE the normal range gets the same second read (got ' || COALESCE(v.verdict, 'nothing') || ' / ' || COALESCE(v.code, 'no code') || ')');
  perform pg_temp.mm_assert(public.mm_spec_outside_range('fluid', 'washer_capacity_l', 0.25),
    '4e-2: the range really is outside (0.25 L against 0.5-8.0 L), so this is the outside-range case');
  perform pg_temp.mm_assert_can_fail(public.mm_spec_outside_range('fluid', 'washer_capacity_l', 3.2),
    '4e-2: a value inside the same range is not outside it');

  -- The rule has no range answers left: not in its own body, and not in a 1,200-row read of the library.
  v_body := pg_get_functiondef('public.mm_decide_classify(uuid, uuid, uuid, integer)'::regprocedure);
  perform pg_temp.mm_assert(position('''out_of_range''' in v_body) = 0
                            and position('''no_range''' in v_body) = 0
                            and position('''no_number''' in v_body) = 0,
    '4e-2: the rule''s body cannot answer out_of_range / no_range / no_number any more');
  -- 4 Dec R5: mm_assert_can_fail wants the OPPOSITE outcome (it passes only when that outcome is refused). The line
  -- used to hand it the real outcome (> 0), so it failed on a correct body.
  perform pg_temp.mm_assert_can_fail(position('''needs_second_read''' in v_body) = 0,
    '4e-2: the body really is the rule (it does answer needs_second_read)');
  select count(*) into v_range_codes from public.mm_decide_classify(NULL, NULL, NULL, 1200) c
  where c.code in ('out_of_range', 'no_range', 'no_number');
  perform pg_temp.mm_assert(v_range_codes = 0,
    '4e-2: no waiting value in 1,200 read from the library answers with a range code (found ' || v_range_codes || ')');
  perform pg_temp.mm_assert_can_fail(v_range_codes > 0, '4e-2: the range read is clean');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 4e-3: a second book printing the same OUTSIDE-range figure approves it
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.fixture_book('4e second book', '2099-02-01'::date, '2099-02-01 00:00:00+00'::timestamptz);
  -- An older edition of the same market that prints the same figure: not a newer edition, not a copy.
  v_other uuid := pg_temp.fixture_book('4e second book other', '2098-01-01'::date, '2098-01-01 00:00:00+00'::timestamptz, 111);
  v_car uuid := pg_temp.fixture_car(v_book, '4eSB');
  v_row uuid;
  v_other_row uuid;
  v record;
begin
  v_row := pg_temp.fixture_row(v_book, v_car, 'fluid', 'washer_capacity_l', '{"value":"0.25"}'::jsonb, 20);
  v_other_row := pg_temp.fixture_row(v_other, v_car, 'fluid', 'washer_capacity_l', '{"value":"0.25"}'::jsonb, 30);

  select * into v from pg_temp.verdict_of(v_row);
  perform pg_temp.mm_assert(public.mm_spec_outside_range('fluid', 'washer_capacity_l', 0.25),
    '4e-3: the fixture value is outside the normal range');
  perform pg_temp.mm_assert(v.verdict = 'approve' and v.test = 'second_book',
    '4e-3: a second book printing it approves the outside-range value (got ' || COALESCE(v.verdict, 'nothing') || ' / ' || COALESCE(v.test, 'no test') || ' / ' || COALESCE(v.code, 'no code') || ')');
  perform pg_temp.mm_assert_can_fail(v.test = 'catalogue', '4e-3: it is approved by the second book, not by the catalogue');
  perform pg_temp.mm_assert_can_fail(v.verdict = 'second_read', '4e-3: the second book is enough, so no read is needed');
  delete from public.maintenance_manual_spec_row where id = v_other_row;
end;
$do$;

-- ---------------------------------------------------------------------------
-- 4e-4: the catalogue already holding an OUTSIDE-range figure approves it
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.fixture_book('4e catalogue');
  v_car uuid := pg_temp.fixture_car(v_book, '4eCA');
  v_row uuid;
  v record;
begin
  -- The car's own column is the catalogue's answer; 12.5 L is outside the engine oil range (2.0-10.0 L).
  update public.vehicle_catalog set engine_oil_capacity_l = 12.5 where id = v_car;
  v_row := pg_temp.fixture_row(v_book, v_car, 'fluid', 'engine_oil_capacity_l', '{"value":"12.5"}'::jsonb, 40);

  select * into v from pg_temp.verdict_of(v_row);
  perform pg_temp.mm_assert(public.mm_spec_outside_range('fluid', 'engine_oil_capacity_l', 12.5),
    '4e-4: the fixture value is outside the normal range');
  perform pg_temp.mm_assert(v.verdict = 'approve' and v.test = 'catalogue',
    '4e-4: the catalogue holding the figure approves the outside-range value (got ' || COALESCE(v.verdict, 'nothing') || ' / ' || COALESCE(v.test, 'no test') || ' / ' || COALESCE(v.code, 'no code') || ')');
  perform pg_temp.mm_assert_can_fail(v.test = 'second_book', '4e-4: it is approved by the catalogue, not by a second book');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 4e-5 / 4e-6: the other reader decides an outside-range value; a disagreement waits
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.fixture_book('4e second read agrees');
  v_car uuid := pg_temp.fixture_car(v_book, '4eRA');
  v_row uuid;
  v record;
  v_again record;
begin
  v_row := pg_temp.fixture_row(v_book, v_car, 'fluid', 'washer_capacity_l', '{"value":"0.25"}'::jsonb, 50);
  perform public.mm_second_read_save(v_row, 'gemini', '0.25', 'L', true);

  select * into v from pg_temp.verdict_of(v_row);
  perform pg_temp.mm_assert(v.verdict = 'approve' and v.test = 'second_read',
    '4e-5: two readers agreeing on the same page approves the outside-range value, test "second_read" (got ' || COALESCE(v.verdict, 'nothing') || ' / ' || COALESCE(v.test, 'no test') || ')');
  perform pg_temp.mm_assert_can_fail(v.test = 'second_book', '4e-5: no second book printed it, so the test is the second read');
  perform pg_temp.mm_assert_can_fail(v.verdict = 'second_read', '4e-5: it is approved now, not waiting for a read');

  -- The same row with a reader that disagrees waits, and says only that.
  perform public.mm_second_read_save(v_row, 'gemini', '3.2', 'L', false);
  select * into v_again from pg_temp.verdict_of(v_row);
  perform pg_temp.mm_assert(v_again.verdict = 'wait' and v_again.code = 'second_read_disagrees',
    '4e-6: a reader that disagrees waits as second_read_disagrees (got ' || COALESCE(v_again.verdict, 'nothing') || ' / ' || COALESCE(v_again.code, 'no code') || ')');
  perform pg_temp.mm_assert_can_fail(v_again.code = 'out_of_range' or v_again.code = 'needs_second_read',
    '4e-6: the wait is the disagreement, not the range and not another read');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 4e-7: every other gate still waits (each one its own row)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.fixture_book('4e gates', '2099-03-01'::date, '2099-03-01 00:00:00+00'::timestamptz);
  v_car uuid := pg_temp.fixture_car(v_book, '4eGK');
  v_other_car uuid;
  v_row uuid;
  v_other uuid;
  v record;
  v_ok boolean := true;
  v_got text := '';
begin
  -- unknown lamp: a printed lamp Roam has no position for.
  v_row := pg_temp.fixture_row(v_book, v_car, 'bulb', 'Ornament', '{"bulb_ref":"W5W","watts":"5"}'::jsonb, 61);
  select * into v from pg_temp.verdict_of(v_row);
  v_ok := v_ok AND v.code = 'unknown_lamp';
  v_got := v_got || ' unknown_lamp=' || COALESCE(v.code, '-');
  delete from public.maintenance_manual_spec_row where id = v_row;

  -- unknown condition: two option words on one figure (Roam must not pick one). Step 5b made "with rear wiper"
  -- alone an option on any key, so the 4e example moved to the case 5b still holds back.
  v_row := pg_temp.fixture_row(v_book, v_car, 'tyre', 'front', '{"size":"195/65R15","pressure_kpa":"230"}'::jsonb, 62,
                               'draft', 'likely', null, null, 'With rear wiper, with rear heater');
  select * into v from pg_temp.verdict_of(v_row);
  v_ok := v_ok AND v.code = 'unknown_condition';
  v_got := v_got || ' unknown_condition=' || COALESCE(v.code, '-');
  delete from public.maintenance_manual_spec_row where id = v_row;

  -- not sure: stored as unsure.
  v_row := pg_temp.fixture_row(v_book, v_car, 'fluid', 'engine_oil_grade', '{"value":"0W-20"}'::jsonb, 63, 'draft', 'uncertain');
  select * into v from pg_temp.verdict_of(v_row);
  v_ok := v_ok AND v.code = 'not_sure';
  v_got := v_got || ' not_sure=' || COALESCE(v.code, '-');
  delete from public.maintenance_manual_spec_row where id = v_row;

  -- no car: no version ticked.
  v_row := pg_temp.fixture_row(v_book, v_car, 'fluid', 'engine_oil_grade', '{"value":"0W-20"}'::jsonb, 64, 'draft', 'likely', ARRAY[]::uuid[]);
  select * into v from pg_temp.verdict_of(v_row);
  v_ok := v_ok AND v.code = 'no_car';
  v_got := v_got || ' no_car=' || COALESCE(v.code, '-');
  delete from public.maintenance_manual_spec_row where id = v_row;

  -- the note says a person must choose.
  v_row := pg_temp.fixture_row(v_book, v_car, 'fluid', 'engine_oil_grade', '{"value":"0W-20"}'::jsonb, 65, 'draft', 'likely', null,
                               'Choose the cars for this value.');
  select * into v from pg_temp.verdict_of(v_row);
  v_ok := v_ok AND v.code = 'waits_note';
  v_got := v_got || ' waits_note=' || COALESCE(v.code, '-');
  delete from public.maintenance_manual_spec_row where id = v_row;

  -- a bad tyre key: no valid position.
  v_row := pg_temp.fixture_row(v_book, v_car, 'tyre', 'side', '{"size":"195/65R15","pressure_kpa":"230"}'::jsonb, 66);
  select * into v from pg_temp.verdict_of(v_row);
  v_ok := v_ok AND v.code = 'bad_key';
  v_got := v_got || ' bad_key=' || COALESCE(v.code, '-');
  delete from public.maintenance_manual_spec_row where id = v_row;

  -- not covered: a copy of a car the book does not cover.
  select vc.id into v_other_car from public.vehicle_catalog vc
  where vc.status = 'active' and public.mm_manual_covers_car(v_book, vc.id) is not null
  order by vc.id limit 1;
  if v_other_car is not null then
    insert into public.vehicle_catalog
    select (jsonb_populate_record(null::public.vehicle_catalog,
              to_jsonb(vc) || jsonb_build_object('id', gen_random_uuid(),
                'chassis_code', '4EG' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 9)))).*
    from public.vehicle_catalog vc where vc.id = v_other_car
    returning id into v_other_car;
    v_row := pg_temp.fixture_row(v_book, v_other_car, 'fluid', 'engine_oil_grade', '{"value":"0W-20"}'::jsonb, 67);
    select * into v from pg_temp.verdict_of(v_row);
    v_ok := v_ok AND v.code = 'not_covered';
    v_got := v_got || ' not_covered=' || COALESCE(v.code, '-');
    delete from public.maintenance_manual_spec_row where id = v_row;
  end if;

  -- one book giving the car two figures: two different values for one car and key.
  v_row := pg_temp.fixture_row(v_book, v_car, 'fluid', 'engine_oil_grade', '{"value":"0W-20"}'::jsonb, 68);
  v_other := pg_temp.fixture_row(v_book, v_car, 'fluid', 'engine_oil_grade', '{"value":"5W-30"}'::jsonb, 68);
  select * into v from pg_temp.verdict_of(v_row);
  v_ok := v_ok AND v.code = 'same_book';
  v_got := v_got || ' same_book=' || COALESCE(v.code, '-');
  delete from public.maintenance_manual_spec_row where id in (v_row, v_other);

  perform pg_temp.mm_assert(v_ok, '4e-7: every other gate still waits:' || v_got);
  -- 4 Dec R5: hand the helper the opposite outcome (it passes only when that is refused); `not` was missing.
  perform pg_temp.mm_assert_can_fail(not (v_got like '%same_book=same_book%' and v_got like '%unknown_lamp=unknown_lamp%'),
    '4e-7: the gates really answered with their own codes');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 4e-7 (continued): a newer edition and another book disagreeing still wait
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.fixture_book('4e older edition', '2098-06-01'::date, '2098-06-01 00:00:00+00'::timestamptz);
  v_newer uuid := pg_temp.fixture_book('4e newer edition', '2099-06-01'::date, '2099-06-01 00:00:00+00'::timestamptz, 122);
  v_peer uuid;
  v_car uuid := pg_temp.fixture_car(v_book, '4eNE');
  v_car2 uuid := pg_temp.fixture_car(v_book, '4eXB');
  v_row uuid;
  v record;
begin
  -- A newer edition of the same market prints a different figure for the car: the older value is set aside.
  v_row := pg_temp.fixture_row(v_book, v_car, 'fluid', 'engine_oil_capacity_l', '{"value":"4.6"}'::jsonb, 70);
  perform pg_temp.fixture_row(v_newer, v_car, 'fluid', 'engine_oil_capacity_l', '{"value":"4.2"}'::jsonb, 71);
  select * into v from pg_temp.verdict_of(v_row);
  perform pg_temp.mm_assert(v.code = 'newer_edition',
    '4e-7: a newer edition printing another figure still sets the older value aside (got ' || COALESCE(v.code, 'no code') || ')');
  perform pg_temp.mm_assert_can_fail(v.code = 'needs_second_read', '4e-7: it does not fall through to a second read');

  -- Another book disagreeing: two books of one market, same edition date, same upload time and different page counts
  -- (so neither is a newer edition and neither is a copy), printing different figures for the car.
  v_peer := pg_temp.fixture_book('4e peer book', '2099-07-01'::date, '2099-07-01 00:00:00+00'::timestamptz, 131);
  v_row := pg_temp.fixture_row(v_peer, v_car2, 'fluid', 'engine_oil_capacity_l', '{"value":"4.6"}'::jsonb, 72);
  perform pg_temp.fixture_row(v_book, v_car2, 'fluid', 'engine_oil_capacity_l', '{"value":"4.2"}'::jsonb, 73);
  update public.maintenance_manual set printed_date = '2099-07-01', uploaded_at = '2099-07-01 00:00:00+00'
  where id in (v_book, v_peer);
  select * into v from pg_temp.verdict_of(v_row);
  perform pg_temp.mm_assert(v.code = 'cross_book',
    '4e-7: another book printing a different figure still waits as cross_book (got ' || COALESCE(v.code, 'no code') || ')');
  perform pg_temp.mm_assert_can_fail(v.code = 'newer_edition', '4e-7: a book of the same edition is not a newer edition');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 4e-8: the range is information - the flag and the plain sentence
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.fixture_book('4e range flag');
  v_car uuid := pg_temp.fixture_car(v_book, '4eRF');
  v_row uuid;
  v_written integer;
  v_flag boolean;
  v_car_flag boolean;
  v_reason text;
begin
  -- Inside the range first: the flag says false and the car page agrees.
  v_row := pg_temp.fixture_row(v_book, v_car, 'fluid', 'engine_oil_capacity_l', '{"value":"4.6"}'::jsonb, 80);
  select count(*) into v_written from public.maintenance_manual_spec_approve(v_row, ARRAY[v_car], NULL, 'step 4e check', NULL) a
  where a.refused_reason is null;
  perform pg_temp.mm_assert(v_written = 1, '4e-8: the inside-range value is written');
  select f.outside_range into v_flag from public.mm_spec_outside_range_rows(ARRAY[v_row]) f;
  perform pg_temp.mm_assert(v_flag IS FALSE, '4e-8: a value inside its range is not "outside"');
  select f.outside_range into v_car_flag from public.mm_car_outside_range(v_car) f
  where f.spec_key = 'engine_oil_capacity_l' and f.condition_code is null;
  perform pg_temp.mm_assert(v_car_flag IS FALSE, '4e-8: the car page agrees that the inside value is not outside (got '
    || COALESCE(v_car_flag::text, 'null') || '; car rows: '
    || (select coalesce(string_agg(f.spec_key || '/' || coalesce(f.condition_code, '-') || '=' || coalesce(f.outside_range::text, 'null'), ', '), 'none')
        from public.mm_car_outside_range(v_car) f) || ')');

  -- Now an outside-range value the catalogue already holds: approved, flagged, and the sentence says why.
  update public.vehicle_catalog set engine_oil_capacity_l = 12.5 where id = v_car;
  -- 4 Dec R5: a book of its own. The same book already gave this car 4.6 above, and one book never gives one car two
  -- figures (S4), so the old line was refused for that reason, not for the range.
  v_row := pg_temp.fixture_row(pg_temp.fixture_book('4e range flag 2'), v_car, 'fluid', 'engine_oil_capacity_l', '{"value":"12.5"}'::jsonb, 81);
  select count(*) into v_written from public.maintenance_manual_spec_approve(v_row, ARRAY[v_car], NULL, 'step 4e check', NULL) a
  where a.refused_reason is null;
  perform pg_temp.mm_assert(v_written = 1, '4e-8: the outside-range value the catalogue holds is written');
  select f.outside_range into v_flag from public.mm_spec_outside_range_rows(ARRAY[v_row]) f;
  perform pg_temp.mm_assert(v_flag IS TRUE, '4e-8: the approved outside-range value is flagged');
  perform pg_temp.mm_assert_can_fail(v_flag IS FALSE, '4e-8: the inside value was not flagged');
  select f.outside_range into v_car_flag from public.mm_car_outside_range(v_car) f
  where f.spec_key = 'engine_oil_capacity_l' and f.condition_code is null;
  perform pg_temp.mm_assert(v_car_flag IS TRUE, '4e-8: the car page shows the same flag');
  perform pg_temp.mm_assert_can_fail(v_car_flag IS FALSE, '4e-8: the car page flag can fail (it said true)');

  -- The plain sentence for a value waiting on its second read names the range when the figure is outside it.
  v_row := pg_temp.fixture_row(v_book, pg_temp.fixture_car(v_book, '4eRS'), 'fluid', 'washer_capacity_l', '{"value":"0.25"}'::jsonb, 82);
  select d.reason into v_reason from public.mm_decide_spec_row(v_row) d;
  perform pg_temp.mm_assert(v_reason like '%outside Roam''s normal range%',
    '4e-8: the sentence names the range when the figure is outside it (' || COALESCE(v_reason, 'no reason') || ')');
  perform pg_temp.mm_assert(v_reason like '%other reader%',
    '4e-8: and it still says what the value is waiting for (the second read)');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 4e-9: one rule-change row, so every book is decided again
-- ---------------------------------------------------------------------------
do $do$
declare
  v_n integer;
  v_latest boolean;
begin
  select count(*) into v_n from public.mm_decide_rule_change where note like 'Step 4e:%';
  perform pg_temp.mm_assert(v_n = 1, '4e-9: exactly one rule-change row for step 4e (found ' || v_n || ')');
  perform pg_temp.mm_assert_can_fail(v_n = 0, '4e-9: the row is really there');
  -- Claude review (4 Dec): a later step (5a) adds its own newer "decide everything again" row, so the 4e row is no
  -- longer required to be the LATEST one; it only has to be there with a time stamp.
  select exists (select 1 from public.mm_decide_rule_change where note like 'Step 4e:%' and changed_at is not null)
  into v_latest;
  perform pg_temp.mm_assert(v_latest, '4e-9: the step 4e row has its time stamp');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 4e-10: the second-read list, the worker's list, and the book leaving the list
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.fixture_book('4e second read list');
  v_car uuid := pg_temp.fixture_car(v_book, '4eSL');
  v_row uuid;
  v_run uuid;
  v_counts record;
  v_queued integer;
  v_ready integer;
  v_second integer;
  v_status text;
begin
  v_row := pg_temp.fixture_row(v_book, v_car, 'fluid', 'engine_oil_capacity_l', '{"value":"4.6"}'::jsonb, 90);
  v_run := public.mm_decide_run_start('apply', 'manual', v_book, NULL);

  -- Decide the book: nothing to approve (the value needs a read), and the book goes on the second-read list.
  select * into v_counts from private.mm_decide_apply_book(v_run, v_book, 500, NULL);
  perform pg_temp.mm_assert(v_counts.second_reads_needed = 1,
    '4e-10: the book reports one value waiting for a read (got ' || COALESCE(v_counts.second_reads_needed, -1) || ')');
  select count(*) into v_queued from public.mm_second_read_book q where q.manual_id = v_book and q.needed = 1;
  perform pg_temp.mm_assert(v_queued = 1, '4e-10: the book is on the second-read list');
  perform pg_temp.mm_assert_can_fail(v_queued = 0, '4e-10: the list really holds the book');
  -- Claude R4e-01: the worker's queue answers 20 books at most, and after the Run hundreds of real books wait for a
  -- read (and new uploads come first). Inside this rolled-back transaction only the test book is left on the list.
  delete from public.mm_second_read_book q where q.manual_id <> v_book;
  -- 4 Dec R5: just-read real books come before the second-read list, and on 4 Dec 82 of them were waiting, so the
  -- 20-book answer never reached the test book. Inside this rolled-back transaction every other book counts as decided.
  insert into public.mm_decide_book_run (run_id, manual_id)
  select v_run, m.id from public.maintenance_manual m where m.id <> v_book;
  select count(*) into v_ready from public.mm_decide_books_ready(20) r where r.manual_id = v_book;
  perform pg_temp.mm_assert(v_ready = 1, '4e-10: the worker is told to come back to that book');
  select count(*) into v_second from public.mm_decide_second_read_books(NULL, 50) b where b.manual_id = v_book;
  perform pg_temp.mm_assert(v_second = 1, '4e-10: the "Do the second reads" cursor answers with that book too');

  -- The other reader agrees; deciding the book again approves the value and takes the book off the list.
  perform public.mm_second_read_save(v_row, 'gemini', '4.6', 'L', true);
  select * into v_counts from private.mm_decide_apply_book(v_run, v_book, 500, NULL);
  perform pg_temp.mm_assert(v_counts.approved = 1,
    '4e-10: the agreeing read is approved through the one writer (got ' || COALESCE(v_counts.approved, -1) || ')');
  select s.status into v_status from public.maintenance_manual_spec_row s where s.id = v_row;
  perform pg_temp.mm_assert(v_status = 'active', '4e-10: the value is live');
  perform pg_temp.mm_assert(
    (select s.approval_reason from public.maintenance_manual_spec_row s where s.id = v_row) = 'second read',
    '4e-10: its approval says why (second read)');
  select count(*) into v_queued from public.mm_second_read_book q where q.manual_id = v_book;
  perform pg_temp.mm_assert(v_queued = 0, '4e-10: the book leaves the second-read list');
  perform pg_temp.mm_assert_can_fail(v_queued = 1, '4e-10: the list is really empty for that book');
  select count(*) into v_ready from public.mm_decide_books_ready(20) r where r.manual_id = v_book;
  perform pg_temp.mm_assert(v_ready = 0, '4e-10: and the worker is no longer sent back to it');
end;
$do$;

rollback;

select 'STEP 4e CHECK PASSED (4e-1 .. 4e-10)' as result;

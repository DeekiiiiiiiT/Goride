-- ============================================================================
-- Step 5a — cars and markets from the book — CHECK.
-- Run on the GoRide project (csfllzzastacofsvcdsc) AFTER
-- supabase/migrations/20261204120747_mm_step5a_cars_and_markets.sql is applied.
-- ONE transaction, ROLLED BACK at the end: no live value changes.
--
-- Proves, each with a can-fail control that really can fail:
--   5a-1  item 1: a car with no market takes the book's market when the book prints the car's own chassis_code AND
--         the car's engine code; the proof stamp names the code, the book and the page; a before/after audit row is
--         written and the car is queued so its book's waiting values are placed again. A second run proves nothing.
--   5a-2  item 1: the code alone does not prove a market (the car's engine is not one the book prints).
--   5a-3  item 1: the engine alone does not prove a market (the book prints no such chassis code).
--   5a-4  item 1: an owner's answer is never overwritten, and neither is a market that is already proven.
--   5a-5  item 2: the 型式 rows a page prints are kept on the book with their page, one printed build once, and a
--         book whose cover prints no model code gets the codes its own rows print — a cover's list is never replaced.
--   5a-6  item 1 + 2: the proof names the 型式 page when the book printed one.
--   5a-7  item 3: an empty engine_type is filled from a printed row, stamped with its evidence; a value the catalogue
--         already holds is never changed.
--   5a-8  item 6 / R5-03: approving the oil figure writes the catalog_spec_value stamp when the car had no row.
--   5a-9  item 6 / R5-03: the same for the fuel tank figure — the three catalogue columns behave the same way.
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
-- Every fixture book is a copy of ONE live book under its own id, title and file, saved with a make and model no live
-- car has ("Step5a Check" / "Step 5a Car"), the years and engine the test needs. Every fixture car is a copy of ONE
-- live car under its own id, on that make and model, with the chassis code the test prints. No live spec row names
-- either of them, so the only cars a fixture book can prove are the ones a test inserts.
create or replace function pg_temp.step5a_book(
  p_label text,
  p_market text default 'JP',
  p_models text[] default null,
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
              'title', 'Step 5a check book ' || p_label || ' (fixture)',
              'file_key', 'step5a-check/' || v_id || '.pdf',
              'file_sha256', md5(random()::text) || md5(random()::text),
              'make', 'Step5a Check',
              'model', 'Step 5a Car',
              'models', NULL,
              'market', p_market,
              'model_codes', p_models,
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

create or replace function pg_temp.step5a_car(
  p_code text,
  p_engine text default '1ZZ-FE',
  p_market text default null,
  p_market_source text default null,
  p_engine_type text default null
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
              'make', 'Step5a Check',
              'model', 'Step 5a Car',
              -- Claude review: no body of its own (a live body holds one maker only, reject_mixed_maker_platform).
              'platform_id', NULL,
              'chassis_code', p_code,
              'engine_code', p_engine,
              'engine_type', p_engine_type,
              'engine_type_source', NULL,
              'engine_type_evidence', NULL,
              'engine_type_set_at', NULL,
              'market', p_market,
              'market_source', p_market_source,
              'market_evidence', NULL,
              'market_set_by', NULL,
              'market_set_at', NULL,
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

-- One spec row on a fixture book and car.
create or replace function pg_temp.step5a_row(
  p_book uuid, p_car uuid, p_kind text, p_key text, p_value jsonb, p_page integer default 400
) returns uuid language plpgsql as $fn$
declare v_id uuid;
begin
  insert into public.maintenance_manual_spec_row
    (manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids)
  values (p_book, p_kind, p_key, NULL, p_value, p_page, 'draft', 'likely', ARRAY[p_car])
  returning id into v_id;
  return v_id;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 5a-1: the book proves the car's market; the proof is stamped, audited and queued
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.step5a_book('proves', 'JP', array['ZZZ5A'], array['1ZZ-FE']);
  v_car uuid := pg_temp.step5a_car('ZZZ5A');
  v_market text;
  v_source text;
  v_evidence text;
  v_set_at timestamptz;
  v_n integer;
  v_again integer;
  v_audit integer;
  v_queued integer;
begin
  v_n := public.mm_prove_car_markets(v_book, null);
  perform pg_temp.mm_assert(v_n = 1, '5a-1: one car takes the market its book proves (got ' || v_n || ')');

  select vc.market, vc.market_source, vc.market_evidence, vc.market_set_at
    into v_market, v_source, v_evidence, v_set_at
  from public.vehicle_catalog vc where vc.id = v_car;
  perform pg_temp.mm_assert(v_market = 'JP', '5a-1: the car is JP, the book''s market (got ' || coalesce(v_market, 'null') || ')');
  perform pg_temp.mm_assert(v_source = 'manual', '5a-1: market_source is manual (got ' || coalesce(v_source, 'null') || ')');
  perform pg_temp.mm_assert(v_evidence like '%型式 ZZZ5A%' and v_evidence like '%1ZZ-FE%',
    '5a-1: the evidence names the printed code and engine (' || coalesce(v_evidence, 'null') || ')');
  perform pg_temp.mm_assert(v_evidence like '%Step 5a check book proves%',
    '5a-1: the evidence names the book (' || coalesce(v_evidence, 'null') || ')');
  perform pg_temp.mm_assert(v_evidence like '%the cover%',
    '5a-1: with no 型式 row the evidence says the cover (' || coalesce(v_evidence, 'null') || ')');
  perform pg_temp.mm_assert(v_set_at is not null, '5a-1: market_set_at is stamped');
  perform pg_temp.mm_assert_can_fail(v_market = 'EU', '5a-1: the market is really the book''s');

  select count(*) into v_audit
  from public.dominion_audit_log l
  where l.action = 'manual_market_from_book' and l.row_id = v_car::text and l.table_name = 'vehicle_catalog';
  perform pg_temp.mm_assert(v_audit = 1, '5a-1: one before/after row is written for the car (got ' || v_audit || ')');
  perform pg_temp.mm_assert_can_fail(v_audit = 0, '5a-1: the audit row is really there');

  select count(*) into v_queued from public.maintenance_manual_car_match q where q.vehicle_catalog_id = v_car;
  perform pg_temp.mm_assert(v_queued = 1, '5a-1: the car is queued so its book''s waiting values are placed again');
  perform pg_temp.mm_assert_can_fail(v_queued = 0, '5a-1: the queue really holds the car');

  -- A market that is already proven is never written again (and nothing is audited twice).
  v_again := public.mm_prove_car_markets(v_book, null);
  perform pg_temp.mm_assert(v_again = 0, '5a-1: a second run proves nothing more (got ' || v_again || ')');
  select count(*) into v_audit
  from public.dominion_audit_log l
  where l.action = 'manual_market_from_book' and l.row_id = v_car::text;
  perform pg_temp.mm_assert(v_audit = 1, '5a-1: still one audit row after the second run (got ' || v_audit || ')');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5a-2 / 5a-3: the code alone, or the engine alone, never proves a market
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book_code uuid := pg_temp.step5a_book('code only', 'JP', array['ZZZ5B'], array['9ZZ-ZZ']);
  v_car_code uuid := pg_temp.step5a_car('ZZZ5B');
  v_book_engine uuid := pg_temp.step5a_book('engine only', 'JP', array['ZZZ9Z'], array['1ZZ-FE']);
  v_car_engine uuid := pg_temp.step5a_car('ZZZ5C');
  v_n integer;
  v_market text;
begin
  v_n := public.mm_prove_car_markets(v_book_code, null);
  select vc.market into v_market from public.vehicle_catalog vc where vc.id = v_car_code;
  perform pg_temp.mm_assert(v_n = 0, '5a-2: the code without the car''s engine proves no market (got ' || v_n || ')');
  perform pg_temp.mm_assert(v_market is null, '5a-2: the car still has no market (got ' || coalesce(v_market, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_n = 1, '5a-2: the code+engine pair is what proves it, not the code');

  v_n := public.mm_prove_car_markets(v_book_engine, null);
  select vc.market into v_market from public.vehicle_catalog vc where vc.id = v_car_engine;
  perform pg_temp.mm_assert(v_n = 0, '5a-3: the engine without the car''s chassis code proves no market (got ' || v_n || ')');
  perform pg_temp.mm_assert(v_market is null, '5a-3: the car still has no market (got ' || coalesce(v_market, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_n = 1, '5a-3: the engine alone is never enough');

  -- A book whose market is not one of the seven (the retired "OTHER") proves nothing: it cannot give a market it has
  -- not got, and the writer refuses anything outside the seven.
  v_n := public.mm_prove_car_markets(pg_temp.step5a_book('other market', 'OTHER', array['ZZZ5A'], array['1ZZ-FE']), null);
  perform pg_temp.mm_assert(v_n = 0, '5a-2: a book of a retired market proves none (got ' || v_n || ')');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5a-4: an owner's answer is never overwritten, and neither is a proven market
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.step5a_book('owner', 'JP', array['ZZZ5D', 'ZZZ5E'], array['1ZZ-FE']);
  v_owner uuid := pg_temp.step5a_car('ZZZ5D', '1ZZ-FE', 'JP', 'owner');
  v_proven uuid := pg_temp.step5a_car('ZZZ5E', '1ZZ-FE', 'JP', 'jp_type_code');
  v_n integer;
  v_source text;
  v_evidence text;
  v_set boolean;
begin
  update public.vehicle_catalog set market_evidence = 'the owner said Japan' where id = v_owner;

  v_n := public.mm_prove_car_markets(v_book, null);
  perform pg_temp.mm_assert(v_n = 0, '5a-4: no car is re-proven when all of them already have a market (got ' || v_n || ')');

  select vc.market_source, vc.market_evidence into v_source, v_evidence
  from public.vehicle_catalog vc where vc.id = v_owner;
  perform pg_temp.mm_assert(v_source = 'owner', '5a-4: the owner''s answer stands (got ' || coalesce(v_source, 'null') || ')');
  perform pg_temp.mm_assert(v_evidence = 'the owner said Japan',
    '5a-4: the owner''s evidence is untouched (got ' || coalesce(v_evidence, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_source = 'manual', '5a-4: the writer really keeps the owner''s answer');

  select vc.market_source into v_source from public.vehicle_catalog vc where vc.id = v_proven;
  perform pg_temp.mm_assert(v_source = 'jp_type_code', '5a-4: a proven market is not rewritten either (got ' || coalesce(v_source, 'null') || ')');

  -- The writer itself refuses, whatever it is handed.
  v_set := public.mm_car_market_set(v_owner, 'EU', '型式 ZZZ5D, 1ZZ-FE — printed in a book (PDF p. 1)', v_book, null);
  perform pg_temp.mm_assert(v_set is false, '5a-4: the writer refuses a car that already has a market');
  select vc.market_source into v_source from public.vehicle_catalog vc where vc.id = v_owner;
  perform pg_temp.mm_assert(v_source = 'owner', '5a-4: still the owner''s answer after the writer was called');
  perform pg_temp.mm_assert_can_fail(v_set is true, '5a-4: the refusal is real');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5a-5: the 型式 rows are kept on the book, and a book with no cover codes gets them
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.step5a_book('type rows', 'JP', null, null);
  v_cover uuid := pg_temp.step5a_book('cover list', 'JP', array['ZZZ5F'], array['1ZZ-FE']);
  v_n integer;
  v_models text[];
  v_codes jsonb;
  v_again integer;
  v_more integer;
  v_cover_models text[];
begin
  v_n := public.maintenance_manual_type_codes_save(v_book, 339,
    '[{"code":"ncp58g","engine":"1nz-fe","drive":"2wd","gearbox":"at","fuel":"ガソリン"}]'::jsonb);
  perform pg_temp.mm_assert(v_n = 1, '5a-5: one printed build is kept (got ' || v_n || ')');

  select m.model_codes, m.type_codes into v_models, v_codes from public.maintenance_manual m where m.id = v_book;
  perform pg_temp.mm_assert(v_models = array['NCP58G'],
    '5a-5: a book with no cover code gets the code its own page printed (got ' || coalesce(array_to_string(v_models, ','), 'null') || ')');
  perform pg_temp.mm_assert((v_codes -> 0 ->> 'code') = 'NCP58G', '5a-5: the 型式 row keeps the code');
  perform pg_temp.mm_assert((v_codes -> 0 ->> 'engine') = '1NZ-FE', '5a-5: the 型式 row keeps the engine');
  perform pg_temp.mm_assert((v_codes -> 0 ->> 'page') = '339', '5a-5: the 型式 row keeps the PDF page (got '
    || coalesce(v_codes -> 0 ->> 'page', 'null') || ')');
  perform pg_temp.mm_assert_can_fail((v_codes -> 0 ->> 'page') = '1', '5a-5: the page is the page it was read on');

  -- The same printed build is one row, however many pages print it.
  v_again := public.maintenance_manual_type_codes_save(v_book, 340,
    '[{"code":"NCP58G","engine":"1NZ-FE","drive":"2WD"}]'::jsonb);
  perform pg_temp.mm_assert(v_again = 0, '5a-5: the same build from a second page adds nothing (got ' || v_again || ')');
  select count(*) into v_n
  from public.maintenance_manual m
  cross join lateral jsonb_array_elements(m.type_codes) t
  where m.id = v_book;
  perform pg_temp.mm_assert(v_n = 1, '5a-5: the book still holds exactly one row (got ' || v_n || ')');
  perform pg_temp.mm_assert_can_fail(v_n = 2, '5a-5: the duplicate really was dropped');

  -- A later page printing another code of the same book grows the list it filled itself.
  v_more := public.maintenance_manual_type_codes_save(v_book, 341, '[{"code":"NCP81G"}]'::jsonb);
  select m.model_codes into v_models from public.maintenance_manual m where m.id = v_book;
  perform pg_temp.mm_assert(v_more = 1, '5a-5: another printed code is kept (got ' || v_more || ')');
  perform pg_temp.mm_assert(v_models @> array['NCP58G', 'NCP81G'],
    '5a-5: the codes the book printed itself keep growing (got ' || coalesce(array_to_string(v_models, ','), 'null') || ')');

  -- A cover's own list is never replaced by a page.
  v_n := public.maintenance_manual_type_codes_save(v_cover, 10, '[{"code":"ZZZ9Y"}]'::jsonb);
  select m.model_codes into v_cover_models from public.maintenance_manual m where m.id = v_cover;
  perform pg_temp.mm_assert(v_n = 1, '5a-5: the page''s row is still kept on a book with cover codes');
  perform pg_temp.mm_assert(v_cover_models = array['ZZZ5F'],
    '5a-5: the cover''s own model_codes are never replaced (got ' || coalesce(array_to_string(v_cover_models, ','), 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_cover_models @> array['ZZZ9Y'], '5a-5: a page code does not join a cover list');

  -- A word is not a 型式 code.
  v_n := public.maintenance_manual_type_codes_save(v_book, 342, '[{"code":"engine","engine":"1ZZ-FE"}]'::jsonb);
  perform pg_temp.mm_assert(v_n = 0, '5a-5: a word is never kept as a 型式 code (got ' || v_n || ')');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5a-6: the proof names the 型式 page when the book printed one
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.step5a_book('page proof', 'JP', array['ZZZ5L'], array['1ZZ-FE']);
  v_car uuid := pg_temp.step5a_car('ZZZ5L');
  v_n integer;
  v_evidence text;
begin
  perform public.maintenance_manual_type_codes_save(v_book, 356, '[{"code":"ZZZ5L","engine":"1ZZ-FE"}]'::jsonb);
  v_n := public.mm_prove_car_markets(v_book, null);
  select vc.market_evidence into v_evidence from public.vehicle_catalog vc where vc.id = v_car;
  perform pg_temp.mm_assert(v_n = 1, '5a-6: the car takes the market (got ' || v_n || ')');
  perform pg_temp.mm_assert(v_evidence like '%PDF p. 356%',
    '5a-6: the evidence names the page the 型式 row was printed on (' || coalesce(v_evidence, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_evidence like '%the cover%', '5a-6: a printed page beats the cover');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5a-7: an empty engine_type is filled from a printed row, and never overwritten
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.step5a_book('engine type', 'JP', array['ZZZ5M'], array['1ZZ-FE']);
  v_empty uuid := pg_temp.step5a_car('ZZZ5M');
  v_held uuid := pg_temp.step5a_car('ZZZ5N', '1ZZ-FE', null, null, 'Petrol');
  v_set boolean;
  v_type text;
  v_source text;
  v_evidence text;
  v_audit integer;
begin
  v_set := public.mm_car_engine_type_set(v_empty, 'Diesel',
    '型式 ZZZ5M, 1ZZ-FE（ディーゼル） — printed in "Step 5a check book engine type (fixture)" (PDF p. 402)', v_book, null);
  perform pg_temp.mm_assert(v_set is true, '5a-7: an empty engine_type is filled from the printed row');

  select vc.engine_type, vc.engine_type_source, vc.engine_type_evidence
    into v_type, v_source, v_evidence
  from public.vehicle_catalog vc where vc.id = v_empty;
  perform pg_temp.mm_assert(v_type = 'Diesel', '5a-7: the car holds the printed engine type (got ' || coalesce(v_type, 'null') || ')');
  perform pg_temp.mm_assert(v_source = 'manual', '5a-7: engine_type_source is manual (got ' || coalesce(v_source, 'null') || ')');
  perform pg_temp.mm_assert(v_evidence like '%ディーゼル%', '5a-7: the fuel word the page printed is the evidence');
  perform pg_temp.mm_assert_can_fail(v_source = 'owner', '5a-7: the stamp is the book''s, not an owner''s');

  select count(*) into v_audit
  from public.dominion_audit_log l
  where l.action = 'manual_engine_type_from_book' and l.row_id = v_empty::text;
  perform pg_temp.mm_assert(v_audit = 1, '5a-7: one before/after row is written (got ' || v_audit || ')');
  perform pg_temp.mm_assert_can_fail(v_audit = 0, '5a-7: the audit row is really there');

  -- A value the catalogue already holds is never changed: the book fills what is empty, nothing else.
  v_set := public.mm_car_engine_type_set(v_held, 'Diesel', '型式 ZZZ5N, 1ZZ-FE（ディーゼル）', v_book, null);
  select vc.engine_type into v_type from public.vehicle_catalog vc where vc.id = v_held;
  perform pg_temp.mm_assert(v_set is false, '5a-7: a car that already has an engine type is refused');
  perform pg_temp.mm_assert(v_type = 'Petrol', '5a-7: its own label stands (got ' || coalesce(v_type, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_set is true, '5a-7: the refusal is real');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5a-8: approving the oil figure writes the catalog_spec_value stamp when the car had no row (R5-03)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.step5a_book('oil stamp', 'JP', array['ZZZ5P'], array['1ZZ-FE']);
  v_car uuid := pg_temp.step5a_car('ZZZ5P');
  v_row uuid;
  v_before integer;
  v_written integer;
  v_value text;
  v_route text;
  v_evidence text;
  v_file_key text;
  v_cover text;
begin
  -- The car can pay for the value: the book covers it (its market and engine are the car's).
  update public.vehicle_catalog set market = 'JP', market_source = 'manual' where id = v_car;
  select m.file_key into v_file_key from public.maintenance_manual m where m.id = v_book;
  v_cover := public.mm_manual_covers_car(v_book, v_car);
  perform pg_temp.mm_assert(v_cover is null, '5a-8: the book covers the car, so nothing is refused (' || coalesce(v_cover, '') || ')');

  v_row := pg_temp.step5a_row(v_book, v_car, 'fluid', 'engine_oil_capacity_l', '{"value":"4.6"}'::jsonb, 401);
  select count(*) into v_before
  from public.catalog_spec_value s
  where s.scope = 'variant' and s.spec_key = 'engine_oil_capacity_l' and s.vehicle_catalog_id = v_car;
  perform pg_temp.mm_assert(v_before = 0, '5a-8: the car has no stamp for the key before the approval (got ' || v_before || ')');
  perform pg_temp.mm_assert_can_fail(v_before = 1, '5a-8: the "before" is really empty');

  select count(*) into v_written
  from public.maintenance_manual_spec_approve(v_row, array[v_car], null, 'step 5a check', null) a
  where a.refused_reason is null;
  perform pg_temp.mm_assert(v_written = 1, '5a-8: the value is written through the one writer (got ' || v_written || ')');

  select s.value, s.trust_route, s.evidence_url
    into v_value, v_route, v_evidence
  from public.catalog_spec_value s
  where s.scope = 'variant' and s.spec_key = 'engine_oil_capacity_l' and s.vehicle_catalog_id = v_car;
  perform pg_temp.mm_assert(v_value = '4.6', '5a-8: the stamp holds the printed figure (got ' || coalesce(v_value, 'null') || ')');
  perform pg_temp.mm_assert(v_route = 'maker_document', '5a-8: the stamp says it came from the maker''s book (got ' || coalesce(v_route, 'null') || ')');
  perform pg_temp.mm_assert(v_evidence = 'r2:private/' || v_file_key, '5a-8: the stamp points at the book''s own file');
  perform pg_temp.mm_assert_can_fail(v_value = '2.9', '5a-8: the figure is the page''s, not another car''s');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5a-9: the same for the fuel tank figure
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.step5a_book('fuel stamp', 'JP', array['ZZZ5Q'], array['1ZZ-FE']);
  v_car uuid := pg_temp.step5a_car('ZZZ5Q');
  v_row uuid;
  v_written integer;
  v_value text;
  v_route text;
begin
  update public.vehicle_catalog set market = 'JP', market_source = 'manual' where id = v_car;
  v_row := pg_temp.step5a_row(v_book, v_car, 'fuel', 'fuel_tank_capacity', '{"value":"36"}'::jsonb, 402);

  select count(*) into v_written
  from public.maintenance_manual_spec_approve(v_row, array[v_car], null, 'step 5a check', null) a
  where a.refused_reason is null;
  perform pg_temp.mm_assert(v_written = 1, '5a-9: the fuel tank value is written (got ' || v_written || ')');

  select s.value, s.trust_route into v_value, v_route
  from public.catalog_spec_value s
  where s.scope = 'variant' and s.spec_key = 'fuel_tank_capacity' and s.vehicle_catalog_id = v_car;
  perform pg_temp.mm_assert(v_value = '36', '5a-9: the fuel tank stamp holds the printed figure (got ' || coalesce(v_value, 'null') || ')');
  perform pg_temp.mm_assert(v_route = 'maker_document', '5a-9: the fuel tank stamp is the maker''s book''s (got ' || coalesce(v_route, 'null') || ')');
  perform pg_temp.mm_assert_can_fail(v_route = 'catalogue', '5a-9: it is not a catalogue value');
end;
$do$;

rollback;

select 'STEP 5a CHECK PASSED (5a-1 .. 5a-9)' as result;

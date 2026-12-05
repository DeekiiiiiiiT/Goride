-- ============================================================================
-- BU-ENG-69 (Camry, part 1) — the 2010 Camry book's two cars: ACV40 gets market JP, ACV45 (4WD) is added
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026):
--   * 12 Toyota "Camry" books (JP). The 2010 book (d8deab4f, camry_201008.pdf, 2AZ-FE) has 28 values waiting
--     "no proven market yet" and no 型式 codes on record. 0 approved.
--   * Catalogue: 0f519002 ACV40 2AZ-FE 2WD 5AT Sedan (family 8bcda7e6, 2006–2011), no market. No ACV45.
--
-- WHAT THE BOOK PRINTS (pdf.js + apps/admin/public/pdfjs-cmaps; PDF page, printed page in brackets):
--   p.431 (429) 車両仕様: 名称 カムリ / 型式 ＡＣＶ40 ＦＦ（前輪駆動）, ＡＣＶ45 4ＷＤ（4輪駆動） / エンジン 2ＡＺ-ＦＥ（2.4Ｌガソリン）.
--   p.428 (426) fluids: オートマチックトランスアクスルフルード（ＦＦ車）7.8, ＆トランスファーオイル（4ＷＤ車）6.2 + 0.5,
--   リヤディファレンシャルオイル（4ＷＤ車）0.8 — so ACV45 is an automatic with a transfer case.
--
-- NOT IN THIS FILE (Camry part 2): AXVH70 / AXVH75. The 2017–2022 books print them, but the 2026 book
-- (750cfad5, CAMRY-HEV_OM_JP_M06331_1_2610.pdf) prints no 型式 table and different specs (SAE 0W-8 oil), and has
-- no codes to keep it off AXVH70. Giving AXVH70 a market now would put that book's values on it. It waits for
-- BU-ENG-70 (re-identify the book).
--
-- WHAT THIS DOES:
--   1. The 2010 book gets model_codes ['ACV40','ACV45'] (what p.431 prints).
--   2. ACV40 gets market JP (source 'manual', the page as evidence). Nothing else on it changes.
--   3. Adds ACV45 (2AZ-FE 4WD AT Sedan) to ACV40's family, from 2010-08 (the book), end year copies ACV40's (2011).
--   4. Queues both cars so the worker re-places the waiting values.
-- ============================================================================

begin;

do $do$
declare
  v_acv40 uuid := '0f519002-ad3f-4d68-aaa0-71c10b2ae152';
  v_fam uuid := '8bcda7e6-97f4-496f-8679-971bf98cbc8f';
  v_eng uuid := 'c45f017d-acca-4485-a6d8-f4131e1ad837';
  v_book uuid := 'd8deab4f-7e93-4ea8-b415-9037cf74c6d9';  -- Toyota Camry 2010 owner's manual (camry_201008.pdf)
  v_car_acv45 uuid := gen_random_uuid();
  v_ev text := '車両仕様 型式 ＡＣＶ40 ＦＦ（前輪駆動） / ＡＣＶ45 4ＷＤ（4輪駆動）, エンジン 2ＡＺ-ＦＥ（2.4Ｌガソリン） — Camry owner''s manual (JP, camry_201008.pdf) PDF p. 431 (printed p. 429); fluids p. 428 (426): ATF WS, 4WD transfer oil';
  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_camry%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 Camry audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Camry' and upper(coalesce(chassis_code, '')) = 'ACV45';
  if v_n <> 0 then
    raise exception 'a Camry ACV45 already exists: already applied, or the catalogue changed. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog where make = 'Toyota' and model = 'Camry' and merged_into_id is null;
  if v_n <> 3 then
    raise exception 'the catalogue holds % Toyota Camry cars, not the 3 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select to_jsonb(c) into v_row from public.vehicle_catalog c
  where c.id = v_acv40 and c.platform_id = v_fam and upper(c.chassis_code) = 'ACV40' and c.engine_family_id = v_eng
    and c.market is null and c.merged_into_id is null;
  if v_row is null then
    raise exception 'ACV40 is not the no-market row read on 2 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.engine_family where id = v_eng and upper(code) = '2AZ-FE';
  if v_n <> 1 then
    raise exception 'the engine family 2AZ-FE is not the row this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual where make = 'Toyota' and model = 'Camry' and market = 'JP';
  if v_n <> 12 then
    raise exception 'the Camry books are % JP rows, not the 12 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where id = v_book and model_codes is null and engine_codes = array['2AZ-FE'];
  if v_n <> 1 then
    raise exception 'the 2010 Camry book is not the row read on 2 Dec (no codes, 2AZ-FE). Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model = 'Camry' and r.status = 'active';
  if v_n <> 0 then
    raise exception '% Camry value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- 1. The 2010 book: the codes its 型式 table prints.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_camry_book_before', 'maintenance_manual', m.id::text, to_jsonb(m), null
  from public.maintenance_manual m where m.id = v_book;
  update public.maintenance_manual set model_codes = array['ACV40', 'ACV45'], updated_at = now() where id = v_book;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_camry_book_set', 'maintenance_manual', m.id::text, null, to_jsonb(m)
  from public.maintenance_manual m where m.id = v_book;

  -- 2. ACV40: market JP from the book.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_camry_market_before', 'vehicle_catalog', v_acv40::text, v_row, null);
  update public.vehicle_catalog
     set market = 'JP', market_source = 'manual', market_set_at = now(), market_evidence = v_ev, updated_at = now()
   where id = v_acv40;
  select to_jsonb(c) into v_row from public.vehicle_catalog c where c.id = v_acv40;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_camry_market_set', 'vehicle_catalog', v_acv40::text, null, v_row);

  -- 3. ACV45, the 4WD car the book prints and the catalogue lacks.
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel, fuel_type, fuel_category, fuel_grade, drivetrain, transmission, body_type, doors,
    vehicle_class, generation, powertrain,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  ) values
  (v_car_acv45, 'Toyota', 'Camry', 'ACV45', '2AZ-FE', v_eng, 2362, 2.4,
   'petrol', 'Petrol', 'Gas', '87', '4WD', 'AT', 'Sedan', 4,
   'car', '6th Gen', 'ice',
   2010, 8::smallint, 2011::integer, null::smallint,
   v_fam, 'JP', 'manual', v_ev, now(), v_book,
   'manual', 'active', now(), now());
  select to_jsonb(c) into v_row from public.vehicle_catalog c where c.id = v_car_acv45;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_camry_car_created', 'vehicle_catalog', v_car_acv45::text, null, v_row);
  if v_row ->> 'powertrain' is distinct from 'ice' or v_row ->> 'powertrain_status' is distinct from 'derived' then
    raise exception 'ACV45 did not derive as an ice car (% / %). Nothing changed.', v_row ->> 'powertrain', v_row ->> 'powertrain_status';
  end if;

  -- 4. Queue both cars.
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  values (v_acv40, now(), 0, null), (v_car_acv45, now(), 0, null)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_camry_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', 2, 'reason', 'BU-ENG-69: the 2010 Camry book''s 型式 table, market JP from the book'));

  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Camry' and merged_into_id is null and market = 'JP';
  if v_n <> 3 then
    raise exception 'after the change % Camry cars are JP, not 3 (AVV50, ACV40, ACV45). Nothing changed.', v_n;
  end if;
  raise notice 'BU-ENG-69 Camry part 1: book codes set, ACV40 set JP, ACV45 added, 2 queued.';
end
$do$;

commit;

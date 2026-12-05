-- ============================================================================
-- BU-ENG-69 (GR Yaris) — the 6 GR Yaris books reach the catalogue's GXPA16 (filed as "Yaris"), and MXPA12 is added
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026):
--   * 6 Toyota "GR Yaris" books (JP, family cdabeed3 "GXPA16 — Toyota Yaris"), badge list (models) empty, so they
--     only reach cars whose model is "GR Yaris" — and there are none. 185 values wait "This book covers none…".
--     0 approved.
--   * Catalogue: cb235a04 GXPA16 G16E-GTS AWD 6MT, model "Yaris", JP, in the books' own family cdabeed3.
--     No MXPA12.
--
-- WHAT THE BOOKS PRINT (pdf.js + apps/admin/public/pdfjs-cmaps; PDF page):
--   GR-YARIS_OM_JP_M52P59_1_2210.pdf p.352: 型式 MXPA12 M15A-FKS（1.5L ガソリン）FF（前輪駆動） / GXPA16 G16E-GTS（1.6L）AWD;
--     p.349: "M15A-FKS エンジン搭載車 トヨタ純正 CVT フルード FE 8.42" — MXPA12 is the CVT car.
--   The five books from 2024-03 on (…M52L30_2_2405 p.395, …M52Q94_1_2412 p.399, …M52Q15_1_2505 p.399,
--     …M52R52_1_2510 p.401, …M52Q97_1_2604 p.405) print GXPA16 only.
--
-- WHAT THIS DOES:
--   1. Each GR Yaris book gets the badge list ['GR Yaris', 'Yaris'], so it reaches the cars the catalogue files as
--      "Yaris". Its 型式 codes, engines and family still decide which of those cars: GXPA16 (and MXPA12) only.
--   2. Adds MXPA12 (M15A-FKS 1.5, FWD, CVT), model "Yaris" like GXPA16, in family cdabeed3, from 2022-10 (the
--      book) to 2024-02 (every book from 2024-03 drops it). Body / doors / generation copy GXPA16.
--   3. Queues GXPA16 and MXPA12 so the worker re-places the waiting values.
-- ============================================================================

begin;

do $do$
declare
  v_gxpa16 uuid := 'cb235a04-d0a2-4dce-ba11-8e9b9e6acc0a';
  v_fam uuid := 'cdabeed3-f2a5-4c5d-9f8c-e24fec28745e';
  v_eng_m15a uuid := '0679b59d-b6bd-4230-8e2d-afd6392e787b';
  v_book_2022 uuid := 'c769d5e9-d9fd-489c-9d8b-94842d604ee4';  -- GR-YARIS_OM_JP_M52P59_1_2210.pdf
  v_mxpa12 uuid := gen_random_uuid();
  v_ev text := '型式 MXPA12 M15A-FKS（1.5L ガソリン）FF（前輪駆動） / GXPA16 G16E-GTS（1.6L ガソリン）AWD — GR Yaris owner''s manual (JP, GR-YARIS_OM_JP_M52P59_1_2210.pdf) PDF p. 352; "M15A-FKS エンジン搭載車 トヨタ純正 CVT フルード FE" p. 349';
  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_gryaris%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 GR Yaris audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog where make = 'Toyota' and upper(coalesce(chassis_code, '')) = 'MXPA12';
  if v_n <> 0 then
    raise exception 'a Toyota MXPA12 already exists: already applied, or the catalogue changed. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model in ('GR Yaris', 'GR-Yaris', 'GRYaris') and merged_into_id is null;
  if v_n <> 0 then
    raise exception 'the catalogue now has % "GR Yaris" car(s): re-read before running. Nothing changed.', v_n;
  end if;
  select to_jsonb(c) into v_row from public.vehicle_catalog c
  where c.id = v_gxpa16 and c.make = 'Toyota' and c.model = 'Yaris' and upper(c.chassis_code) = 'GXPA16'
    and c.platform_id = v_fam and c.market = 'JP' and c.merged_into_id is null;
  if v_row is null then
    raise exception 'GXPA16 is not the Yaris / JP / family cdabeed3 row read on 2 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.engine_family where id = v_eng_m15a and upper(code) = 'M15A-FKS';
  if v_n <> 1 then
    raise exception 'the engine family M15A-FKS is not the row this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual
  where make = 'Toyota' and model = 'GR Yaris' and market = 'JP' and platform_id = v_fam
    and coalesce(cardinality(models), 0) = 0 and 'GXPA16' = any(model_codes);
  if v_n <> 6 then
    raise exception 'the GR Yaris books are % rows like those read on 2 Dec, not 6. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where id = v_book_2022 and model_codes @> array['MXPA12', 'GXPA16'] and engine_codes @> array['M15A-FKS'];
  if v_n <> 1 then
    raise exception 'the 2022 GR Yaris book does not carry MXPA12 / M15A-FKS. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model = 'GR Yaris' and r.status = 'active';
  if v_n <> 0 then
    raise exception '% GR Yaris value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- 1. The books: the badge the catalogue files these cars under.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_gryaris_book_before', 'maintenance_manual', m.id::text, to_jsonb(m), null
  from public.maintenance_manual m where m.make = 'Toyota' and m.model = 'GR Yaris';
  update public.maintenance_manual set models = array['GR Yaris', 'Yaris'], updated_at = now()
   where make = 'Toyota' and model = 'GR Yaris';
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_gryaris_book_set', 'maintenance_manual', m.id::text, null, to_jsonb(m)
  from public.maintenance_manual m where m.make = 'Toyota' and m.model = 'GR Yaris';

  -- 2. MXPA12, the 1.5 FF CVT car the 2022 book prints and the catalogue lacks.
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel, fuel_type, fuel_category, fuel_grade, drivetrain, transmission, body_type, doors,
    vehicle_class, generation, powertrain,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  ) values
  (v_mxpa12, 'Toyota', 'Yaris', 'MXPA12', 'M15A-FKS', v_eng_m15a, 1490, 1.5,
   'petrol', 'Petrol', 'Gas', '87', 'FWD', 'CVT', 'Hatchback', 5,
   'car', '4th Gen', 'ice',
   2022, 10::smallint, 2024::integer, 2::smallint,
   v_fam, 'JP', 'manual', v_ev, now(), v_book_2022,
   'manual', 'active', now(), now());
  select to_jsonb(c) into v_row from public.vehicle_catalog c where c.id = v_mxpa12;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_gryaris_car_created', 'vehicle_catalog', v_mxpa12::text, null, v_row);
  if v_row ->> 'powertrain' is distinct from 'ice' or v_row ->> 'powertrain_status' is distinct from 'derived' then
    raise exception 'MXPA12 did not derive as an ice car (% / %). Nothing changed.', v_row ->> 'powertrain', v_row ->> 'powertrain_status';
  end if;

  -- 3. Queue both cars.
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  values (v_gxpa16, now(), 0, null), (v_mxpa12, now(), 0, null)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_gryaris_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', 2, 'reason', 'BU-ENG-69: GR Yaris books reach the cars filed as Yaris; MXPA12 from the 2022 book'));
  raise notice 'BU-ENG-69 GR Yaris: 6 books badged, MXPA12 added, 2 queued.';
end
$do$;

commit;

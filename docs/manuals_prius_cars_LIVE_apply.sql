-- ============================================================================
-- BU-ENG-69 (Prius) — the Prius cars the books' own 型式 tables print
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026 ~03:00 UTC):
--   * 22 Toyota "Prius" books (JP); 320 values wait "no proven market yet" (NHW20 / ZVW30 books), 26 "no 4WD version".
--   * Catalogue: NHW20 1NZ-FXE, ZVW30 2ZR-FXE, ZVW50 2ZR-FXE — all 2WD eCVT, no market; ZVW51, ZVW60, MXWH60 — JP, FF.
--   * No Prius car carries ZVW55 / ZVW65 / MXWH65. 0 audit rows like 'bu_eng_69_prius%'.
--
-- WHAT THE BOOKS PRINT (pdf.js + apps/admin/public/pdfjs-cmaps; PDF page, printed page in brackets):
--   prius_200905.pdf p.353 (351): ＮＨＷ20, 1ＮＺ－ＦＸＥ（1.5Ｌガソリン）, motor 3ＣＭ, ＦＦ.
--   prius_201005.pdf p.473 (471): ZVW30 2ZR-FXE（1.8L ガソリン） motor 3JM FF.
--   prius_201512.pdf p.554 (552): ZVW50 / ZVW51 2ZR-FXE（1.8L ガソリン） front 1NM, FF; ZVW55 rear 1MM 4WD
--     (cells read by position: FF y 266 between ZVW50 275 / ZVW51 258; 4WD on the ZVW55 row 241).
--   prius_201812.pdf p.616 (614): ZVW51 FF / ZVW55 rear 1MM 4WD.
--   PRIUS_OM_JP_M47E40V_2_2310.pdf p.513 (511): ZVW60 2ZR-FXE（1.8L） FF / ZVW65 rear 1WM 4WD;
--     MXWH60 M20A-FXS（2.0L） FF / MXWH65 rear 1WM 4WD.
--
-- WHAT THIS DOES:
--   1. NHW20, ZVW30, ZVW50 get market JP (source 'manual', the page as evidence).
--   2. Adds ZVW55 (2ZR-FXE hybrid 4WD eCVT, 2015-12–) to family ZVW50, and ZVW65 (2ZR-FXE) / MXWH65 (M20A-FXS)
--      hybrid 4WD eCVT, 2023-01–, to the ZVW60 / MXWH60 families. Body / doors copy the family car (Hatchback, 5).
--   3. Queues the six cars so the worker re-places the waiting values.
--   4. Fixes Harrier AXUH85 (added by the Harrier paste with fuel_category 'Gas', so its powertrain never derived):
--      fuel_category / engine_type 'Hybrid' like AXUH80, so it derives to hev; re-queues it.
-- ============================================================================

begin;

do $do$
declare
  v_nhw20 uuid := 'ca6e2a78-5899-4d56-b17c-a2c0d79f724e';
  v_zvw30 uuid := '30536da7-0e4d-430a-af33-6e0736836a74';
  v_zvw50 uuid := '529c7454-7105-4f79-a187-8578c7630a54';
  v_fam_zvw50 uuid := 'cb51df65-709f-447a-825a-0b27f7cfc893';
  v_fam_zvw60 uuid := '8f1b5ba1-284b-4936-8635-ec86a3efa122';
  v_fam_mxwh60 uuid := '7714b4e6-20cb-4bf5-a5c6-ad8086b4d63c';
  v_eng_2zr uuid := '34aad2e1-c9c7-4a71-8d18-d30786bdf7d7';
  v_eng_m20a uuid := '2bb102f1-bcf8-4c3f-8f4b-10fa6e747a3d';
  v_book_zvw5x uuid := '845e5790-ad2c-4230-9ece-cc34b087b134';  -- Prius 2016 owner's manual (2015-12)
  v_book_zvw6x uuid := '25f8a71f-9b3d-4cf0-a4e6-5101e438242d';  -- Prius 2023 owner's manual (2023-01)

  v_car_zvw55 uuid := gen_random_uuid();
  v_car_zvw65 uuid := gen_random_uuid();
  v_car_mxwh65 uuid := gen_random_uuid();
  v_cars uuid[];

  v_ev_nhw text := '型式 ＮＨＷ20, 1ＮＺ－ＦＸＥ（1.5Ｌガソリン）, motor 3ＣＭ, ＦＦ — printed in the Prius owner''s manual of 2009-05 (JP, prius_200905.pdf), PDF p. 353 (printed p. 351)';
  v_ev_zvw30 text := '型式 ZVW30 2ZR-FXE（1.8L ガソリン） motor 3JM FF — printed in the Prius owner''s manual of 2010-05 (JP, prius_201005.pdf), PDF p. 473 (printed p. 471); every book to 2014 prints the same';
  v_ev_zvw5x text := '型式 table: ZVW50 / ZVW51 2ZR-FXE（1.8L ガソリン） front motor 1NM FF; ZVW55 rear motor 1MM 4WD — printed in the Prius owner''s manual of 2015-12 (JP, prius_201512.pdf), PDF p. 554 (printed p. 552); the 2018-12 book prints ZVW51 / ZVW55 (p. 616)';
  v_ev_zvw6x text := '型式 table: ZVW60 2ZR-FXE（1.8L） FF / ZVW65 rear motor 1WM 4WD; MXWH60 M20A-FXS（2.0L） FF / MXWH65 rear motor 1WM 4WD — printed in the Prius owner''s manual of 2023-10 (JP, PRIUS_OM_JP_M47E40V_2_2310.pdf), PDF p. 513 (printed p. 511)';

  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_prius%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 Prius audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Prius' and upper(coalesce(chassis_code, '')) in ('ZVW55', 'ZVW65', 'MXWH65');
  if v_n <> 0 then
    raise exception 'a Prius car ZVW55 / ZVW65 / MXWH65 already exists (%). Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog where make = 'Toyota' and model = 'Prius' and merged_into_id is null;
  if v_n <> 6 then
    raise exception 'the catalogue holds % Toyota Prius cars, not the 6 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where id in (v_nhw20, v_zvw30, v_zvw50) and market is null and make = 'Toyota' and model = 'Prius'
    and upper(chassis_code) in ('NHW20', 'ZVW30', 'ZVW50');
  if v_n <> 3 then
    raise exception 'NHW20 / ZVW30 / ZVW50 are not the no-market rows read on 2 Dec (% match). Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_platform where id in (v_fam_zvw50, v_fam_zvw60, v_fam_mxwh60);
  if v_n <> 3 then
    raise exception 'the three Prius families are not there. Nothing changed.';
  end if;
  select count(*) into v_n from public.engine_family
  where (id = v_eng_2zr and upper(code) = '2ZR-FXE') or (id = v_eng_m20a and upper(code) = 'M20A-FXS');
  if v_n <> 2 then
    raise exception 'the engine families 2ZR-FXE / M20A-FXS are not the rows this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual where make = 'Toyota' and model = 'Prius' and market = 'JP';
  if v_n <> 22 then
    raise exception 'the Prius books are % JP rows, not the 22 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where (id = v_book_zvw5x and model_codes @> array['ZVW55'])
     or (id = v_book_zvw6x and model_codes @> array['ZVW65', 'MXWH65']);
  if v_n <> 2 then
    raise exception 'the two Prius books do not carry the codes this file relies on. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model = 'Prius' and r.status = 'active';
  if v_n <> 0 then
    raise exception '% Prius value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- 1. Market JP from the books.
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_nhw20, v_zvw30, v_zvw50) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_prius_market_before', 'vehicle_catalog', v_row ->> 'id', v_row, null);
  end loop;
  update public.vehicle_catalog
     set market = 'JP', market_source = 'manual', market_set_at = now(),
         market_evidence = case id when v_nhw20 then v_ev_nhw when v_zvw30 then v_ev_zvw30 else v_ev_zvw5x end,
         updated_at = now()
   where id in (v_nhw20, v_zvw30, v_zvw50);
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_nhw20, v_zvw30, v_zvw50) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_prius_market_set', 'vehicle_catalog', v_row ->> 'id', null, v_row);
  end loop;

  -- 2. The three 4WD cars the books print and the catalogue lacks.
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel, fuel_type, fuel_category, fuel_grade, drivetrain, transmission, body_type, doors,
    vehicle_class, generation, powertrain,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  ) values
  (v_car_zvw55, 'Toyota', 'Prius', 'ZVW55', '2ZR-FXE', v_eng_2zr, null, 1.8,
   'petrol', 'Hybrid(petrol)', 'Hybrid', '87', '4WD', 'eCVT', 'Hatchback', 5, 'car', '4th Gen', 'hev',
   2015, 12::smallint, null::integer, null::smallint,
   v_fam_zvw50, 'JP', 'manual', v_ev_zvw5x, now(), v_book_zvw5x, 'manual', 'active', now(), now()),
  (v_car_zvw65, 'Toyota', 'Prius', 'ZVW65', '2ZR-FXE', v_eng_2zr, null, 1.8,
   'petrol', 'Hybrid(petrol)', 'Hybrid', '87', '4WD', 'eCVT', 'Hatchback', 5, 'car', '5th Gen', 'hev',
   2023, 1::smallint, null::integer, null::smallint,
   v_fam_zvw60, 'JP', 'manual', v_ev_zvw6x, now(), v_book_zvw6x, 'manual', 'active', now(), now()),
  (v_car_mxwh65, 'Toyota', 'Prius', 'MXWH65', 'M20A-FXS', v_eng_m20a, null, 2.0,
   'petrol', 'Hybrid(petrol)', 'Hybrid', '87', '4WD', 'eCVT', 'Hatchback', 5, 'car', '5th Gen', 'hev',
   2023, 1::smallint, null::integer, null::smallint,
   v_fam_mxwh60, 'JP', 'manual', v_ev_zvw6x, now(), v_book_zvw6x, 'manual', 'active', now(), now());
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_car_zvw55, v_car_zvw65, v_car_mxwh65) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_prius_car_created', 'vehicle_catalog', v_row ->> 'id', null, v_row);
  end loop;

  -- 4. BU-ENG-69 Harrier follow-up: AXUH85 was added with fuel_category 'Gas', so the powertrain rule could not
  --    derive it (powertrain NULL, 'needs_check') and its 114 links fail mm_manual_covers_car ("the book is for a hev
  --    car, and this car is not derived yet"). Same words as AXUH80: fuel_category 'Hybrid' → powertrain 'hev'.
  select to_jsonb(c) into v_row from public.vehicle_catalog c
  where c.make = 'Toyota' and c.model = 'Harrier' and c.chassis_code = 'AXUH85' and c.powertrain is null and c.fuel_category = 'Gas';
  if v_row is null then
    raise exception 'Harrier AXUH85 is not the row read on 2 Dec (Gas, no powertrain). Nothing changed.';
  end if;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_prius_axuh85_before', 'vehicle_catalog', v_row ->> 'id', v_row, null);
  update public.vehicle_catalog set fuel_category = 'Hybrid', engine_type = 'Hybrid', updated_at = now()
   where id = (v_row ->> 'id')::uuid;
  select to_jsonb(c) into v_row from public.vehicle_catalog c where c.id = (v_row ->> 'id')::uuid;
  if v_row ->> 'powertrain' is distinct from 'hev' then
    raise exception 'AXUH85 did not derive to hev (%). Nothing changed.', v_row ->> 'powertrain';
  end if;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_prius_axuh85_fixed', 'vehicle_catalog', v_row ->> 'id', null, v_row);
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  values ((v_row ->> 'id')::uuid, now(), 0, null)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;

  -- 3. Queue the six cars.
  v_cars := array[v_nhw20, v_zvw30, v_zvw50, v_car_zvw55, v_car_zvw65, v_car_mxwh65];
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c where c.id = any(v_cars)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_prius_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', cardinality(v_cars),
            'reason', 'BU-ENG-69: the Prius 4WD cars the books'' own 型式 tables print, and market JP from the books'));

  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Prius' and merged_into_id is null and market = 'JP';
  if v_n <> 9 then
    raise exception 'after the change % Prius cars are JP, not 9. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where id in (v_car_zvw55, v_car_zvw65, v_car_mxwh65) and powertrain = 'hev' and powertrain_status = 'derived';
  if v_n <> 3 then
    raise exception 'only % of the three new Prius cars derived to hev. Nothing changed.', v_n;
  end if;
  raise notice 'BU-ENG-69 Prius: 3 cars set JP, 3 cars added (hev), 6 queued; Harrier AXUH85 now hev.';
end
$do$;

commit;

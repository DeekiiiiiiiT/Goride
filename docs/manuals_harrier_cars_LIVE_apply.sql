-- ============================================================================
-- BU-ENG-69 (Harrier) — the Harrier cars the books' own 型式 tables print
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026 ~02:30 UTC):
--   * 22 Toyota "Harrier" books (JP); 321 values wait "no proven market yet", 21 "covers none", 4 "no CVT version".
--   * Catalogue: ACU30W 2AZ-FE 2WD 4AT (no market), ZSU60W 3ZR-FAE 2WD CVT (no market), AXUH80 A25A-FXS 2WD eCVT
--     (no market), MXUA80 M20A-FKS FF (JP, no gearbox), MHU38W / AVU65W / AXUP85 (JP, already place).
--   * No Harrier car carries ACU35W / ZSU65W / ASU60W / ASU65W / MXUA85 / AXUH85. 0 audit rows like 'bu_eng_69_harrier%'.
--   * The 2010 book ("Toyota Harrier 2020 owner's manual", harrier_202009_201008.pdf) has no model codes saved: its
--     table prints them in full-width letters (ＡＣＵ 30W), which the reader did not match.
--
-- WHAT THE BOOKS PRINT (pdf.js + apps/admin/public/pdfjs-cmaps; PDF page, printed page in brackets):
--   harrier_202009_201008.pdf p.437 (435): ハリアー ＡＣＵ30W FF / ＡＣＵ35W 4WD, 2ＡＺ－ＦＥ（2.4L ガソリン）, 240G;
--     fluid: トヨタ純正オートフルードタイプ T-IV (an automatic).
--   harrier_201311.pdf p.407 (405): ZSU60W 3ZR-FAE（2.0L ガソリン） FF / ZSU65W 4WD; fluid: CVT フルード FE 7.1.
--   harrier_201706.pdf p.432 (430), _201709 p.436: + ASU60W 8AR-FTS（2.0L ガソリン） FF / ASU65W 4WD;
--     fluid: CVT フルード FE 3ZR-FAE 7.1, オートフルード WS 8AR-FTS 6.7 (the 8AR-FTS car is an automatic).
--   harrier_202106.pdf p.405 (403), HARRIER_OM_JP_M48J54_1_2209 p.419 (417): MXUA80 M20A-FKS（2.0L ガソリン） FF /
--     MXUA85 4WD; fluid: CVT フルード FE 8.6.
--   HARRIER-HEV_OM_JP_M48J55_1_2209.pdf p.457 (455): AXUH80 A25A-FXS（2.5L ガソリン） motor 3NM FF / AXUH85 rear 4NM 4WD.
--
-- WHAT THIS DOES:
--   1. ACU30W, ZSU60W, AXUH80 get market JP; MXUA80 gets gearbox CVT (its books print CVT fluid); the 2010 book gets
--      model codes ACU30W / ACU35W.
--   2. Adds ACU35W (2AZ-FE 4WD AT, 2010-08–2013), ZSU65W (3ZR-FAE 4WD CVT, 2013-11–2020), ASU60W / ASU65W (8AR-FTS
--      FF / 4WD AT, 2017-06–2020), MXUA85 (M20A-FKS 4WD CVT, 2020-06–) and AXUH85 (A25A-FXS hybrid 4WD eCVT, 2020-06–).
--      Body / doors copy the family car (SUV, 5).
--   3. Queues the Harrier cars so the worker re-places the waiting values.
-- ============================================================================

begin;

do $do$
declare
  v_acu30 uuid := '84de0ef5-3cc2-4b17-99bd-32271c76de3a';
  v_zsu60 uuid := '0ad4a1e1-f28b-420e-8f3e-c77e367bd50e';
  v_axuh80 uuid := '92a05a07-fea2-4a1a-a274-504e988caa31';
  v_mxua80 uuid := '326fd5ce-c214-436e-9a4c-ea25a7df2bde';
  v_fam_acu uuid := '8180b987-c054-41c5-b1ce-fc1589cb212a';
  v_fam_zsu uuid := '590411a4-ac72-489b-b450-b9b867c40c8e';
  v_fam_axuh uuid := 'ce801d73-c57a-41ab-a3f9-76fbd02b4141';
  v_fam_mxua uuid := '301d7fe7-66ac-4a60-aaff-04497e88f2a2';
  v_eng_2az uuid := 'c45f017d-acca-4485-a6d8-f4131e1ad837';
  v_eng_3zr uuid := '66cc27fc-91f9-4d95-8458-b6ec796d47ff';
  v_eng_8ar uuid := '8bc6bd4e-31bf-4c80-aa3a-84388964085b';
  v_eng_m20a uuid := 'ed7ca98b-0192-4d47-a16c-f6a3563db6fe';
  v_eng_a25a uuid := '3e1d9e28-7011-49af-95ab-191cb2a467cf';
  v_book_acu uuid := 'e4208312-9b6a-4582-86b7-3528302dbedc';   -- harrier_202009_201008.pdf (2010-08)
  v_book_zsu uuid := 'b5f8faad-8dc9-47b3-b9b0-9741473f7c61';   -- Harrier 2014 petrol book
  v_book_asu uuid := '6991b616-36c3-4a6f-abaf-1d9edbe4f267';   -- Harrier 2017 petrol book (2017-06)
  v_book_mxua uuid := '5086816c-1f16-4a33-8b8d-35bccba629b2';  -- Harrier 2021 petrol book (2020-06)
  v_book_axuh uuid := '8d9d2a5b-27ae-4b66-8905-24ccbd4d0dc7';  -- Harrier 2020 hybrid book (2020-06)

  v_car_acu35 uuid := gen_random_uuid();
  v_car_zsu65 uuid := gen_random_uuid();
  v_car_asu60 uuid := gen_random_uuid();
  v_car_asu65 uuid := gen_random_uuid();
  v_car_mxua85 uuid := gen_random_uuid();
  v_car_axuh85 uuid := gen_random_uuid();
  v_cars uuid[];

  v_ev_acu text := '型式 table: ＡＣＵ30W FF / ＡＣＵ35W 4WD, 2ＡＺ－ＦＥ（2.4Lガソリン）; fluid: オートフルード T-IV — printed in the Harrier owner''s manual of 2010-08 (JP, harrier_202009_201008.pdf), PDF p. 437 (printed p. 435)';
  v_ev_zsu text := '型式 table: ZSU60W 3ZR-FAE（2.0L ガソリン） FF / ZSU65W 4WD; fluid: CVT フルード FE — printed in the Harrier owner''s manual of 2013-11 (JP, harrier_201311.pdf), PDF p. 407 (printed p. 405); the 2015 / 2017 books print the same rows';
  v_ev_asu text := '型式 table: ASU60W 8AR-FTS（2.0L ガソリン） FF / ASU65W 4WD; fluid: オートフルード WS 8AR-FTS 6.7 — printed in the Harrier owner''s manual of 2017-06 (JP, harrier_201706.pdf), PDF p. 432 (printed p. 430); the 2017-09 book prints the same';
  v_ev_mxua text := '型式 table: MXUA80 M20A-FKS（2.0L ガソリン） FF / MXUA85 4WD; fluid: CVT フルード FE 8.6 — printed in the Harrier owner''s manual of 2021-06 (JP, harrier_202106.pdf), PDF p. 405 (printed p. 403); every petrol book to 2026 prints the same';
  v_ev_axuh text := '型式 table: AXUH80 A25A-FXS（2.5L ガソリン） motor 3NM FF / AXUH85 rear motor 4NM 4WD — printed in the Harrier hybrid owner''s manual of 2022-09 (JP, HARRIER-HEV_OM_JP_M48J55_1_2209.pdf), PDF p. 457 (printed p. 455)';

  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_harrier%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 Harrier audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Harrier'
    and upper(coalesce(chassis_code, '')) in ('ACU35W', 'ZSU65W', 'ASU60W', 'ASU65W', 'MXUA85', 'AXUH85');
  if v_n <> 0 then
    raise exception 'a Harrier car with one of the six new codes already exists (%). Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog where make = 'Toyota' and model = 'Harrier' and merged_into_id is null;
  if v_n <> 7 then
    raise exception 'the catalogue holds % Toyota Harrier cars, not the 7 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where (id = v_acu30 and platform_id = v_fam_acu and upper(chassis_code) = 'ACU30W' and market is null)
     or (id = v_zsu60 and platform_id = v_fam_zsu and upper(chassis_code) = 'ZSU60W' and market is null)
     or (id = v_axuh80 and platform_id = v_fam_axuh and upper(chassis_code) = 'AXUH80' and market is null)
     or (id = v_mxua80 and platform_id = v_fam_mxua and upper(chassis_code) = 'MXUA80' and market = 'JP' and transmission is null);
  if v_n <> 4 then
    raise exception 'ACU30W / ZSU60W / AXUH80 / MXUA80 are not the rows read on 2 Dec (% match). Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.engine_family
  where (id = v_eng_2az and upper(code) = '2AZ-FE') or (id = v_eng_3zr and upper(code) = '3ZR-FAE')
     or (id = v_eng_8ar and upper(code) = '8AR-FTS') or (id = v_eng_m20a and upper(code) = 'M20A-FKS')
     or (id = v_eng_a25a and upper(code) = 'A25A-FXS');
  if v_n <> 5 then
    raise exception 'the five engine families are not the rows this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual where make = 'Toyota' and model = 'Harrier' and market = 'JP';
  if v_n <> 22 then
    raise exception 'the Harrier books are % JP rows, not the 22 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where (id = v_book_acu and model_codes is null and engine_codes @> array['2AZ-FE'])
     or (id = v_book_zsu and model_codes @> array['ZSU65W'])
     or (id = v_book_asu and model_codes @> array['ASU60W', 'ASU65W'])
     or (id = v_book_mxua and model_codes @> array['MXUA85'])
     or (id = v_book_axuh and model_codes @> array['AXUH85']);
  if v_n <> 5 then
    raise exception 'the five Harrier books are not the rows read on 2 Dec (% match). Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model = 'Harrier' and r.status = 'active';
  if v_n <> 0 then
    raise exception '% Harrier value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- 1. Market JP / gearbox from the books; the 2010 book's model codes.
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_acu30, v_zsu60, v_axuh80, v_mxua80) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_harrier_car_before', 'vehicle_catalog', v_row ->> 'id', v_row, null);
  end loop;
  update public.vehicle_catalog
     set market = 'JP', market_source = 'manual', market_set_at = now(),
         market_evidence = case id when v_acu30 then v_ev_acu when v_zsu60 then v_ev_zsu else v_ev_axuh end,
         updated_at = now()
   where id in (v_acu30, v_zsu60, v_axuh80);
  update public.vehicle_catalog set transmission = 'CVT', updated_at = now() where id = v_mxua80;
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_acu30, v_zsu60, v_axuh80, v_mxua80) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_harrier_car_updated', 'vehicle_catalog', v_row ->> 'id', null, v_row);
  end loop;
  select to_jsonb(m) into v_row from public.maintenance_manual m where m.id = v_book_acu;
  update public.maintenance_manual set model_codes = array['ACU30W', 'ACU35W'], updated_at = now() where id = v_book_acu;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_harrier_book_codes', 'maintenance_manual', v_book_acu::text,
          jsonb_build_object('model_codes', v_row -> 'model_codes'), jsonb_build_object('model_codes', array['ACU30W', 'ACU35W']));

  -- 2. The six cars the books print and the catalogue lacks.
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel, fuel_type, fuel_category, fuel_grade, drivetrain, transmission, body_type, doors,
    vehicle_class, generation, powertrain,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  ) values
  (v_car_acu35, 'Toyota', 'Harrier', 'ACU35W', '2AZ-FE', v_eng_2az, 2362, 2.4,
   'petrol', 'Petrol', 'Gas', '87', '4WD', 'AT', 'SUV', 5, 'car', '2nd Gen', 'ice',
   2010, 8::smallint, 2013::integer, null::smallint,
   v_fam_acu, 'JP', 'manual', v_ev_acu, now(), v_book_acu, 'manual', 'active', now(), now()),
  (v_car_zsu65, 'Toyota', 'Harrier', 'ZSU65W', '3ZR-FAE', v_eng_3zr, 1986, 2.0,
   'petrol', 'Petrol', 'Gas', '87', '4WD', 'CVT', 'SUV', 5, 'car', '3rd Gen', 'ice',
   2013, 11::smallint, 2020::integer, null::smallint,
   v_fam_zsu, 'JP', 'manual', v_ev_zsu, now(), v_book_zsu, 'manual', 'active', now(), now()),
  (v_car_asu60, 'Toyota', 'Harrier', 'ASU60W', '8AR-FTS', v_eng_8ar, 1998, 2.0,
   'petrol', 'Petrol', 'Gas', '87', '2WD', 'AT', 'SUV', 5, 'car', '3rd Gen', 'ice',
   2017, 6::smallint, 2020::integer, null::smallint,
   v_fam_zsu, 'JP', 'manual', v_ev_asu, now(), v_book_asu, 'manual', 'active', now(), now()),
  (v_car_asu65, 'Toyota', 'Harrier', 'ASU65W', '8AR-FTS', v_eng_8ar, 1998, 2.0,
   'petrol', 'Petrol', 'Gas', '87', '4WD', 'AT', 'SUV', 5, 'car', '3rd Gen', 'ice',
   2017, 6::smallint, 2020::integer, null::smallint,
   v_fam_zsu, 'JP', 'manual', v_ev_asu, now(), v_book_asu, 'manual', 'active', now(), now()),
  (v_car_mxua85, 'Toyota', 'Harrier', 'MXUA85', 'M20A-FKS', v_eng_m20a, 1986, 2.0,
   'petrol', 'Petrol', 'Gas', '87', '4WD', 'CVT', 'SUV', 5, 'car', '4th Gen', 'ice',
   2020, 6::smallint, null::integer, null::smallint,
   v_fam_mxua, 'JP', 'manual', v_ev_mxua, now(), v_book_mxua, 'manual', 'active', now(), now()),
  (v_car_axuh85, 'Toyota', 'Harrier', 'AXUH85', 'A25A-FXS', v_eng_a25a, 2487, 2.5,
   'hybrid', 'Hybrid(petrol)', 'Gas', '87', '4WD', 'eCVT', 'SUV', 5, 'car', '4th Gen', 'hev',
   2020, 6::smallint, null::integer, null::smallint,
   v_fam_axuh, 'JP', 'manual', v_ev_axuh, now(), v_book_axuh, 'manual', 'active', now(), now());
  for v_row in select to_jsonb(c) from public.vehicle_catalog c
               where c.id in (v_car_acu35, v_car_zsu65, v_car_asu60, v_car_asu65, v_car_mxua85, v_car_axuh85) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_harrier_car_created', 'vehicle_catalog', v_row ->> 'id', null, v_row);
  end loop;

  -- 3. Queue the ten changed / new cars.
  v_cars := array[v_acu30, v_zsu60, v_axuh80, v_mxua80, v_car_acu35, v_car_zsu65, v_car_asu60, v_car_asu65,
                  v_car_mxua85, v_car_axuh85];
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c where c.id = any(v_cars)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_harrier_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', cardinality(v_cars),
            'reason', 'BU-ENG-69: the Harrier cars the books'' own 型式 tables print, and market JP from the books'));

  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Harrier' and merged_into_id is null and market = 'JP';
  if v_n <> 13 then
    raise exception 'after the change % Harrier cars are JP, not 13. Nothing changed.', v_n;
  end if;
  raise notice 'BU-ENG-69 Harrier: 3 cars set JP, MXUA80 CVT, 6 cars added, 10 queued.';
end
$do$;

commit;

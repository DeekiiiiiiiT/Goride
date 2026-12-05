-- ============================================================================
-- BU-ENG-69 (Sienta) — the 1st / 2nd generation Sienta cars the books' own 型式 tables print
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026 ~01:50 UTC):
--   * 24 Toyota "Sienta" books (JP). The 3rd generation (MXPC / MXPL, 12 books) already places (JP cars exist).
--     The 1st / 2nd generation books (12) hold 360 values waiting "no proven market yet". 0 approved.
--   * Catalogue (no market): 81a2bf1f NCP81G 1NZ-FE 2WD 4AT Minivan (family f02cd118), 2003–2015;
--     7598937a NSP170G 2NR-FKE 2WD CVT (family eef6b6fd), 2015–; 939c5abf NHP170G 1NZ-FXE 2WD eCVT (family 2a5cd121), 2015–.
--   * No Sienta car carries NCP85G / NSP172G / NCP175G. 0 audit rows like 'bu_eng_69_sienta%'.
--
-- WHAT THE BOOKS PRINT (pdf.js + apps/admin/public/pdfjs-cmaps; PDF page, printed page in brackets; the cells were
-- read from their text positions, because the engine / drive cells span rows):
--   sienta_201104.pdf p.318 (316), _201309 p.326 (324), _201405 p.326:
--     NCP81G / NCP85G, one 1NZ-FE（1.5L ガソリン） cell for both; NCP81G FF, NCP85G 4WD.
--     Fluid table (p.315): トヨタ純正 CVT フルード TC — FF 車 6.7; トヨタ純正オートフルード T-IV — 4WD 車 6.9
--     → the FF car is a CVT, the 4WD car an automatic.
--   sienta_201507.pdf p.403 (401), _201809 p.507 (505), _202010 p.519 (517):
--     NSP170G / NSP172G, one 2NR-FKE（1.5L ガソリン） cell and one FF cell for both (y 243 / 237 between rows 246 / 229);
--     NCP175G 1NZ-FE（1.5L ガソリン） 4WD. Fluid table: CVT フルード FE — 2NR-FKE 7.47, 1NZ-FE 7.88.
--   The hybrid books (sienta_hybrid_2015…2021) print NHP170G only.
--
-- WHAT THIS DOES:
--   1. NCP81G, NSP170G, NHP170G get market JP (source 'manual'). NCP81G's gearbox becomes CVT: the books print a
--      CVT fluid for the FF car (the manual is law; the before row is in the audit log).
--   2. Adds NCP85G (1NZ-FE 4WD AT) to family NCP81G from 2011-04 to 2015, and NSP172G (2NR-FKE 2WD CVT) and
--      NCP175G (1NZ-FE 4WD CVT) to family NSP170G from 2015-07. Body / doors copy the family car (Minivan, 5).
--   3. Queues the six cars so the worker re-places the waiting values.
-- ============================================================================

begin;

do $do$
declare
  v_ncp81 uuid := '81a2bf1f-1ca9-44e0-92ff-52a771617951';
  v_nsp170 uuid := '7598937a-f8a5-4f95-a215-fe5d222e0212';
  v_nhp170 uuid := '939c5abf-49cb-41b9-bf4c-7c87bd640b2f';
  v_fam_ncp81 uuid := 'f02cd118-3aee-4909-87f7-50858236fa0f';
  v_fam_nsp170 uuid := 'eef6b6fd-8ba4-46ed-ad5a-50d7240593a8';
  v_eng_1nz uuid := '14709fa0-9366-4237-a4c5-a0c68048cbad';
  v_eng_2nr uuid := '42a5587c-cbba-4ee8-bfa1-f291d309690c';
  v_book_2011 uuid := '4ea830ba-b43c-4506-b092-d746220464d9';  -- Sienta 2013 owner's manual (year_from 2011-04)
  v_book_2015 uuid := '92b0eb68-b57f-458b-9015-eb50e4c2c5d8';  -- Sienta 2017 owner's manual (year_from 2015-07)

  v_car_ncp85 uuid := gen_random_uuid();
  v_car_nsp172 uuid := gen_random_uuid();
  v_car_ncp175 uuid := gen_random_uuid();
  v_cars uuid[];

  v_ev_g1 text := '型式 table: NCP81G 1NZ-FE（1.5L ガソリン） FF / NCP85G 4WD; fluid table: CVT フルード TC FF 車, オートフルード T-IV 4WD 車 — printed in the Sienta owner''s manual of 2011-04 (JP, sienta_201104.pdf), PDF p. 318 (printed p. 316) and p. 315; the 2013 and 2014 books print the same';
  v_ev_g2 text := '型式 table: NSP170G / NSP172G 2NR-FKE（1.5L ガソリン） FF, NCP175G 1NZ-FE（1.5L ガソリン） 4WD; fluid table: CVT フルード FE (2NR-FKE, 1NZ-FE) — printed in the Sienta owner''s manual of 2015-07 (JP, sienta_201507.pdf), PDF p. 403 (printed p. 401); every book to 2021 prints the same table';
  v_ev_hv text := 'Printed in every Sienta hybrid owner''s manual (JP), 2015-07 to 2021-06 (sienta_hybrid_201507.pdf … _202106.pdf): 型式 NHP170G';

  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_sienta%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 Sienta audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Sienta' and upper(coalesce(chassis_code, '')) in ('NCP85G', 'NSP172G', 'NCP175G');
  if v_n <> 0 then
    raise exception 'a Sienta car NCP85G / NSP172G / NCP175G already exists (%). Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog where make = 'Toyota' and model = 'Sienta' and merged_into_id is null;
  if v_n <> 5 then
    raise exception 'the catalogue holds % Toyota Sienta cars, not the 5 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where (id = v_ncp81 and platform_id = v_fam_ncp81 and upper(chassis_code) = 'NCP81G' and engine_family_id = v_eng_1nz and transmission = '4AT')
     or (id = v_nsp170 and platform_id = v_fam_nsp170 and upper(chassis_code) = 'NSP170G' and engine_family_id = v_eng_2nr)
     or (id = v_nhp170 and upper(chassis_code) = 'NHP170G');
  if v_n <> 3 then
    raise exception 'NCP81G / NSP170G / NHP170G are not the rows read on 2 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog where id in (v_ncp81, v_nsp170, v_nhp170) and market is not null;
  if v_n <> 0 then
    raise exception 'a Sienta car already has a market (%). Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.engine_family
  where (id = v_eng_1nz and upper(code) = '1NZ-FE') or (id = v_eng_2nr and upper(code) = '2NR-FKE');
  if v_n <> 2 then
    raise exception 'the engine families 1NZ-FE / 2NR-FKE are not the rows this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual where make = 'Toyota' and model = 'Sienta' and market = 'JP';
  if v_n <> 24 then
    raise exception 'the Sienta books are % JP rows, not the 24 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where (id = v_book_2011 and model_codes @> array['NCP85G'])
     or (id = v_book_2015 and model_codes @> array['NSP172G', 'NCP175G']);
  if v_n <> 2 then
    raise exception 'the two Sienta books do not carry the codes this file relies on. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model = 'Sienta' and r.status = 'active';
  if v_n <> 0 then
    raise exception '% Sienta value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- 1. Market JP on the three cars; NCP81G's gearbox from its books.
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_ncp81, v_nsp170, v_nhp170) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_sienta_car_before', 'vehicle_catalog', v_row ->> 'id', v_row, null);
  end loop;
  update public.vehicle_catalog
     set market = 'JP', market_source = 'manual', market_set_at = now(),
         market_evidence = case id when v_ncp81 then v_ev_g1 when v_nsp170 then v_ev_g2 else v_ev_hv end,
         transmission = case when id = v_ncp81 then 'CVT' else transmission end,
         updated_at = now()
   where id in (v_ncp81, v_nsp170, v_nhp170);
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_ncp81, v_nsp170, v_nhp170) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_sienta_car_updated', 'vehicle_catalog', v_row ->> 'id', null, v_row);
  end loop;

  -- 2. The three cars the books print and the catalogue lacks.
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel, fuel_type, fuel_category, fuel_grade, drivetrain, transmission, body_type, doors,
    vehicle_class, generation, powertrain,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  ) values
  (v_car_ncp85, 'Toyota', 'Sienta', 'NCP85G', '1NZ-FE', v_eng_1nz, null, 1.5,
   'petrol', 'Petrol', 'Gas', '87', '4WD', 'AT', 'Minivan', 5,
   'car', '1st Gen', 'ice',
   2011, 4::smallint, 2015::integer, null::smallint,
   v_fam_ncp81, 'JP', 'manual', v_ev_g1, now(), v_book_2011,
   'manual', 'active', now(), now()),
  (v_car_nsp172, 'Toyota', 'Sienta', 'NSP172G', '2NR-FKE', v_eng_2nr, null, 1.5,
   'petrol', 'Petrol', 'Gas', '87', '2WD', 'CVT', 'Minivan', 5,
   'car', '2nd Gen', 'ice',
   2015, 7::smallint, null::integer, null::smallint,
   v_fam_nsp170, 'JP', 'manual', v_ev_g2, now(), v_book_2015,
   'manual', 'active', now(), now()),
  (v_car_ncp175, 'Toyota', 'Sienta', 'NCP175G', '1NZ-FE', v_eng_1nz, null, 1.5,
   'petrol', 'Petrol', 'Gas', '87', '4WD', 'CVT', 'Minivan', 5,
   'car', '2nd Gen', 'ice',
   2015, 7::smallint, null::integer, null::smallint,
   v_fam_nsp170, 'JP', 'manual', v_ev_g2, now(), v_book_2015,
   'manual', 'active', now(), now());
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_car_ncp85, v_car_nsp172, v_car_ncp175) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_sienta_car_created', 'vehicle_catalog', v_row ->> 'id', null, v_row);
  end loop;

  -- 3. Queue the six cars.
  v_cars := array[v_ncp81, v_nsp170, v_nhp170, v_car_ncp85, v_car_nsp172, v_car_ncp175];
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c where c.id = any(v_cars)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_sienta_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', cardinality(v_cars),
            'reason', 'BU-ENG-69: the Sienta cars the books'' own 型式 tables print, and market JP from the books'));

  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Sienta' and merged_into_id is null and market = 'JP';
  if v_n <> 8 then
    raise exception 'after the change % Sienta cars are JP, not 8. Nothing changed.', v_n;
  end if;
  raise notice 'BU-ENG-69 Sienta: 3 cars set JP (NCP81G CVT), 3 cars added, 6 queued.';
end
$do$;

commit;

-- ============================================================================
-- BU-ENG-69 (Passo) — the Passo cars the books' own 型式 tables print
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026 ~01:30 UTC):
--   * 10 Toyota "Passo" books (JP), 389 values waiting for a car ("no proven market yet"), 0 approved.
--   * Catalogue: 3 cars, all with no market —
--       0e9753bc KGC30 1KR-FE 2WD CVT Hatchback (family c9ecaf8a), 2010–2016
--       059e5fb1 M700A 1KR-FE 2WD CVT Hatchback (family 0d8b7ccf), 2016–
--       92eaddb5 KGC10 1KR-FE 2WD 4AT (family 4cdea99a), 2004–2010 — no book prints KGC10: left as it is.
--   * No car carries KGC35 / NGC30 / M710A. 0 audit rows like 'bu_eng_69_passo%'.
--
-- WHAT THE BOOKS PRINT (pdf.js + apps/admin/public/pdfjs-cmaps; PDF page, printed page in brackets):
--   型式 / エンジン / 駆動方式 table —
--     passo_201002.pdf p.284 (282), _201005 p.284, _201206 p.314 (312), _201404 p.332 (330):
--       KGC30 1KR-FE (1.0L ガソリン) FF / KGC35 4WD / NGC30 1NR-FE (1.3L ガソリン) FF
--     passo_201604.pdf p.359 (357), _201703, _201810 p.367 (365), _202104, PASSO_OM_JP_MB1220_1_2204 p.367,
--     PASSO_OM_JP_MB1236_2_2212 p.369 (367):
--       M700A 1KR-FE (1.0L ガソリン) FF / M710A 1KR-FE (1.0L ガソリン) 4WD
--   Fluid tables: "CVT フルード TC  1KR-FE 6.2 / 1NR-FE 6.4" (2010 book), "CVT フルード FE 5.8" (2016 book).
--
-- WHAT THIS DOES:
--   1. KGC30 and M700A get market JP (source 'manual', the page as evidence). Nothing else on them changes.
--   2. Adds KGC35 (1KR-FE 4WD CVT) and NGC30 (1NR-FE 1.3 2WD CVT) to family KGC30, built from 2010-02 (the
--      earliest book), and M710A (1KR-FE 4WD CVT) to family M700A, from 2016-04. Body / doors copy the family's
--      car (Hatchback, 5 doors). End year copies the family car's (2016) for the KGC cars; none for M710A.
--   3. Queues the five Passo cars so the worker re-places the waiting values.
-- ============================================================================

begin;

do $do$
declare
  v_kgc30 uuid := '0e9753bc-5754-48eb-a1a6-489efb93aaef';
  v_m700a uuid := '059e5fb1-f4c9-46b3-947b-8282fa65e3b5';
  v_fam_kgc uuid := 'c9ecaf8a-de29-4e6a-9e2c-cc88dee10c74';
  v_fam_m700 uuid := '0d8b7ccf-0ce2-41f7-9c47-ac31eb07097a';
  v_eng_1kr uuid := '4e9b4dcd-67c7-44c7-9406-f2b7acb647a0';
  v_eng_1nr uuid := '927c8c67-1cad-4ce2-a295-67a5ae799774';
  v_book_2010 uuid := '7ed2f233-9b74-40f1-b4cd-f42e9736de0f';  -- Passo 2010 owner's manual (passo_201002.pdf)
  v_book_2016 uuid := 'f2d60651-223c-45d0-9f0c-a39a482f1645';  -- Passo 2018 owner's manual (year_from 2016)

  v_car_kgc35 uuid := gen_random_uuid();
  v_car_ngc30 uuid := gen_random_uuid();
  v_car_m710a uuid := gen_random_uuid();
  v_cars uuid[];

  v_ev_old text := '型式 table: KGC30 1KR-FE (1.0L ガソリン) FF / KGC35 4WD / NGC30 1NR-FE (1.3L ガソリン) FF; fluid table: CVT フルード TC — printed in the Passo 2010 owner''s manual (JP, passo_201002.pdf), PDF p. 284 (printed p. 282); the 2012 and 2014 books print the same table (p. 314, p. 332)';
  v_ev_new text := '型式 table: M700A 1KR-FE (1.0L ガソリン) FF / M710A 1KR-FE (1.0L ガソリン) 4WD; fluid table: CVT フルード FE — printed in the Passo owner''s manual of 2016-04 (JP, passo_201604.pdf), PDF p. 359 (printed p. 357); every book to 2022-12 prints the same table';

  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_passo%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 Passo audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Passo' and upper(coalesce(chassis_code, '')) in ('KGC35', 'NGC30', 'M710A');
  if v_n <> 0 then
    raise exception 'a Passo car KGC35 / NGC30 / M710A already exists (%): already applied, or the catalogue changed. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog where make = 'Toyota' and model = 'Passo' and merged_into_id is null;
  if v_n <> 3 then
    raise exception 'the catalogue holds % Toyota Passo cars, not the 3 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where (id = v_kgc30 and platform_id = v_fam_kgc and upper(chassis_code) = 'KGC30' and engine_family_id = v_eng_1kr)
     or (id = v_m700a and platform_id = v_fam_m700 and upper(chassis_code) = 'M700A' and engine_family_id = v_eng_1kr);
  if v_n <> 2 then
    raise exception 'KGC30 / M700A are not the rows read on 2 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog where id in (v_kgc30, v_m700a) and market is not null;
  if v_n <> 0 then
    raise exception 'a Passo car already has a market (%): someone set it after 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.engine_family
  where (id = v_eng_1kr and upper(code) = '1KR-FE') or (id = v_eng_1nr and upper(code) = '1NR-FE');
  if v_n <> 2 then
    raise exception 'the engine families 1KR-FE / 1NR-FE are not the rows this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual where make = 'Toyota' and model = 'Passo' and market = 'JP';
  if v_n <> 10 then
    raise exception 'the Passo books are % JP rows, not the 10 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where (id = v_book_2010 and model_codes @> array['KGC35', 'NGC30'])
     or (id = v_book_2016 and model_codes @> array['M710A']);
  if v_n <> 2 then
    raise exception 'the two Passo books do not carry the codes this file relies on. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model = 'Passo' and r.status = 'active';
  if v_n <> 0 then
    raise exception '% Passo value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- 1. KGC30 and M700A: market JP from the books.
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_kgc30, v_m700a) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_passo_market_before', 'vehicle_catalog', v_row ->> 'id', v_row, null);
  end loop;
  update public.vehicle_catalog
     set market = 'JP', market_source = 'manual', market_set_at = now(),
         market_evidence = case when id = v_kgc30 then v_ev_old else v_ev_new end,
         updated_at = now()
   where id in (v_kgc30, v_m700a);
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_kgc30, v_m700a) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_passo_market_set', 'vehicle_catalog', v_row ->> 'id', null, v_row);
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
  (v_car_kgc35, 'Toyota', 'Passo', 'KGC35', '1KR-FE', v_eng_1kr, 996, 1.0,
   'petrol', 'Petrol', 'Gas', '87', '4WD', 'CVT', 'Hatchback', 5,
   'car', '2nd Gen', 'ice',
   2010, 2::smallint, 2016::integer, null::smallint,
   v_fam_kgc, 'JP', 'manual', v_ev_old, now(), v_book_2010,
   'manual', 'active', now(), now()),
  (v_car_ngc30, 'Toyota', 'Passo', 'NGC30', '1NR-FE', v_eng_1nr, 1329, 1.3,
   'petrol', 'Petrol', 'Gas', '87', '2WD', 'CVT', 'Hatchback', 5,
   'car', '2nd Gen', 'ice',
   2010, 2::smallint, 2016::integer, null::smallint,
   v_fam_kgc, 'JP', 'manual', v_ev_old, now(), v_book_2010,
   'manual', 'active', now(), now()),
  (v_car_m710a, 'Toyota', 'Passo', 'M710A', '1KR-FE', v_eng_1kr, 996, 1.0,
   'petrol', 'Petrol', 'Gas', '87', '4WD', 'CVT', 'Hatchback', 5,
   'car', '3rd Gen', 'ice',
   2016, 4::smallint, null::integer, null::smallint,
   v_fam_m700, 'JP', 'manual', v_ev_new, now(), v_book_2016,
   'manual', 'active', now(), now());
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_car_kgc35, v_car_ngc30, v_car_m710a) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_passo_car_created', 'vehicle_catalog', v_row ->> 'id', null, v_row);
  end loop;

  -- 3. Queue the five Passo cars.
  v_cars := array[v_kgc30, v_m700a, v_car_kgc35, v_car_ngc30, v_car_m710a];
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c where c.id = any(v_cars)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_passo_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', cardinality(v_cars),
            'reason', 'BU-ENG-69: the Passo cars the books'' own 型式 tables print, and market JP from the books'));

  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Passo' and merged_into_id is null and market = 'JP';
  if v_n <> 5 then
    raise exception 'after the change % Passo cars are JP, not 5 (KGC10 stays without one). Nothing changed.', v_n;
  end if;
  raise notice 'BU-ENG-69 Passo: 2 cars set JP, 3 cars added, 5 queued.';
end
$do$;

commit;

-- ============================================================================
-- BU-ENG-69 (Corolla sedan) — the 2019–2021 sedan books' two cars: ZRE212 gets market JP, NRE210 is added
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026):
--   * 3 Toyota "Corolla" sedan books (JP; 6fa65547, 692c8441, 967f9db0; family 8690ff54), model_codes
--     [ZRE212, NRE210], engine_codes [2ZR-FAE, 8NR-FTS]. 99 values wait "no proven market yet". 0 approved.
--   * Catalogue: 86ccc5ba ZRE212 2ZR-FAE FWD CVT Sedan (family 8690ff54), no market. No NRE210 sedan.
--     ZRE210 (1ZR-FE, another family) — no book prints it: left as it is.
--
-- WHAT THE BOOKS PRINT (pdf.js + apps/admin/public/pdfjs-cmaps; PDF page):
--   車両仕様 型式 ZRE212 2ZR-FAE（1.8L ガソリン） / NRE210 8NR-FTS（1.2L ガソリン）, FF（前輪駆動）:
--   corolla_202103.pdf p.341, corolla_202104.pdf p.349, corolla_202107.pdf p.345.
--   Fluids (corolla_202103 p.337–338): CVT フルード FE 7.5 and マニュアルトランスミッション LV 2.4 + clutch — the book
--   does not say which engine has which gearbox, so NRE210 gets no transmission (as Corolla Touring NRE210W has).
--   Fuel p.336: 無鉛レギュラーガソリン.
--
-- WHAT THIS DOES:
--   1. ZRE212 gets market JP (source 'manual', the page as evidence). Nothing else on it changes.
--   2. Adds NRE210 (8NR-FTS 1.2, FF, no transmission, Sedan 4 doors) to ZRE212's family, from 2019-09 (the
--      earliest book's date), no end year. Body / doors / generation copy ZRE212.
--   3. Queues both cars so the worker re-places the waiting values.
-- ============================================================================

begin;

do $do$
declare
  v_zre212 uuid := '86ccc5ba-81a0-4cb6-91fa-005812fe12ab';
  v_fam uuid := '8690ff54-4ef9-472f-9cc5-8c37afafaf99';
  v_eng_2zr uuid := '2522087e-61dd-47b0-b9f4-9187bc20627f';
  v_eng_8nr uuid := '22e41c38-a38b-488d-bef1-1283b284e05b';
  v_books uuid[] := array['6fa65547-d440-4de2-b1d5-75a7d5219d81', '692c8441-bfcc-440f-9e56-19953d6e588a',
                          '967f9db0-d838-404e-97a0-1326be697399']::uuid[];
  v_book_first uuid := '6fa65547-d440-4de2-b1d5-75a7d5219d81';
  v_nre210 uuid := gen_random_uuid();
  v_ev text := '車両仕様 型式 ZRE212 2ZR-FAE（1.8L ガソリン） / NRE210 8NR-FTS（1.2L ガソリン）, FF（前輪駆動） — Corolla owner''s manuals (JP): corolla_202103.pdf PDF p. 341, corolla_202104.pdf p. 349, corolla_202107.pdf p. 345';
  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_corolla%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 Corolla audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Corolla' and upper(coalesce(chassis_code, '')) = 'NRE210';
  if v_n <> 0 then
    raise exception 'a Corolla NRE210 already exists: already applied, or the catalogue changed. Nothing changed.';
  end if;
  select to_jsonb(c) into v_row from public.vehicle_catalog c
  where c.id = v_zre212 and c.make = 'Toyota' and c.model = 'Corolla' and c.platform_id = v_fam
    and upper(c.chassis_code) = 'ZRE212' and c.engine_family_id = v_eng_2zr and c.market is null and c.merged_into_id is null;
  if v_row is null then
    raise exception 'ZRE212 is not the no-market row read on 2 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.engine_family
  where (id = v_eng_2zr and upper(code) = '2ZR-FAE') or (id = v_eng_8nr and upper(code) = '8NR-FTS');
  if v_n <> 2 then
    raise exception 'the engine families 2ZR-FAE / 8NR-FTS are not the rows this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual
  where id = any(v_books) and make = 'Toyota' and model = 'Corolla' and market = 'JP' and platform_id = v_fam
    and model_codes @> array['ZRE212', 'NRE210'] and engine_codes @> array['2ZR-FAE', '8NR-FTS'];
  if v_n <> 3 then
    raise exception 'the 3 Corolla sedan books are not the rows read on 2 Dec (% match). Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  where r.manual_id = any(v_books) and r.status = 'active';
  if v_n <> 0 then
    raise exception '% Corolla sedan value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- 1. ZRE212: market JP from the books.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_corolla_market_before', 'vehicle_catalog', v_zre212::text, v_row, null);
  update public.vehicle_catalog
     set market = 'JP', market_source = 'manual', market_set_at = now(), market_evidence = v_ev, updated_at = now()
   where id = v_zre212;
  select to_jsonb(c) into v_row from public.vehicle_catalog c where c.id = v_zre212;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_corolla_market_set', 'vehicle_catalog', v_zre212::text, null, v_row);

  -- 2. NRE210, the 1.2 turbo sedan the books print and the catalogue lacks.
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel, fuel_type, fuel_category, fuel_grade, drivetrain, transmission, body_type, doors,
    vehicle_class, generation, powertrain,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  ) values
  (v_nre210, 'Toyota', 'Corolla', 'NRE210', '8NR-FTS', v_eng_8nr, 1196, 1.2,
   'petrol', 'Petrol', 'Gas', '87', 'FWD', null, 'Sedan', 4,
   'car', '12th Gen (E210)', 'ice',
   2019, 9::smallint, null::integer, null::smallint,
   v_fam, 'JP', 'manual', v_ev, now(), v_book_first,
   'manual', 'active', now(), now());
  select to_jsonb(c) into v_row from public.vehicle_catalog c where c.id = v_nre210;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_corolla_car_created', 'vehicle_catalog', v_nre210::text, null, v_row);
  if v_row ->> 'powertrain' is distinct from 'ice' or v_row ->> 'powertrain_status' is distinct from 'derived' then
    raise exception 'NRE210 did not derive as an ice car (% / %). Nothing changed.', v_row ->> 'powertrain', v_row ->> 'powertrain_status';
  end if;

  -- 3. Queue both cars.
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  values (v_zre212, now(), 0, null), (v_nre210, now(), 0, null)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_corolla_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', 2, 'reason', 'BU-ENG-69: the Corolla sedan books'' 型式 table, market JP from the books'));
  raise notice 'BU-ENG-69 Corolla: ZRE212 set JP, NRE210 added, 2 queued.';
end
$do$;

commit;

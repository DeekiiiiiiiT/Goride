-- ============================================================================
-- BU-ENG-69 (Vitz) — the 3rd-gen Vitz books get the 型式 codes and engines they print; 4 cars for their own years
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026):
--   * 7 petrol Vitz books carry engine_codes [1KR-FE] (or [1NR-FE]) only, no model_codes, while their pages print 3–4
--     engines. ~126 values wait "no 1NR-FE / 1NZ-FE / 1NR-FKE / 4WD version" and the 2017-01 book's 48 "covers none".
--     The 2017-09 and 2018-06 books already carry every engine and place. 0 approved.
--   * Catalogue (all JP): KSP130 1KR-FE (several rows), NSP130 1NR-FKE FF (2017-9→), NSP135 1NR-FE 4WD (2017-9→),
--     NCP131 1NZ-FE FF (2017-9→). No NSP130 with the 1NR-FE.
--
-- WHAT THE BOOKS PRINT (pdf.js + apps/admin/public/pdfjs-cmaps; PDF page):
--   vitz_201012 p.353, vitz_201109 p.359, vitz_201205 p.377 (and vitz_201107, same table):
--     KSP130 1KR-FE FF / NSP130 1NR-FE FF / NSP135 (1NR-FE) 4WD / NCP131 1NZ-FE FF.
--   vitz_201404 p.370, vitz_201507 p.408: KSP130 1KR-FE FF / NSP130 1NR-FKE FF / NSP135 1NR-FE 4WD / NCP131 1NZ-FE FF.
--   vitz_201701 p.405: KSP130 1KR-FE FF / NSP130 1NR-FKE FF / NSP135 1NR-FE 4WD (no NCP131).
--   vitz_201012 p.347 fluids: トヨタ純正 CVT フルード TC — 1KR-FE FF 6.30, 1NR-FE FF 6.50, 4WD 7.98, 1NZ-FE FF 8.09.
--   NOT TOUCHED: vitz_201008 (book 98106e43, the 2nd gen) prints no 型式 table — its cars cannot be proved.
--
-- WHAT THIS DOES:
--   1. Each of the 7 books gets the model_codes and engine_codes its own table prints.
--   2. Every book carries an end date (2010-12→2014-03, 2014-04→2017-01, 2017-01), and the catalogue's NSP130 1NR-FKE /
--      NSP135 / NCP131 rows start 2017-09 — so the books' own years have no car of those codes. Adds, in family 91ada08b
--      like KSP130 (body / doors / generation / fuel grade copied from KSP130 8e7ee144):
--        NSP130 1NR-FE  FF  CVT       2010-12 → 2014-03 (the 2014-04 book prints NSP130 with the 1NR-FKE)
--        NSP135 1NR-FE  4WD CVT       2010-12 → 2017-08 (every book to 2017-01 prints it; the catalogue's row starts 2017-09)
--        NCP131 1NZ-FE  FF  CVT / MT  2010-12 → 2016-12 (the 2017-01 book drops it; p.347 prints 1NZ-FE CVT 8.09 and
--                                                        "1NZ-FE (マニュアル車)")
--        NSP130 1NR-FKE FF  CVT       2014-04 → 2017-08 (the catalogue's row starts 2017-09)
--   3. KSP130 bb08ca91 (2014-04 → 2016-12) ends a month before the 2017-01 book, which prints KSP130 1KR-FE FF
--      (vitz_201701 p.405); the next KSP130 row starts 2017-09. Its end moves to 2017-08.
--   4. Queues every Vitz car so the worker re-places the waiting values.
-- ============================================================================

begin;

do $do$
declare
  v_fam uuid := '91ada08b-5137-469e-89d8-04c3cde253b9';
  v_ksp130 uuid := '8e7ee144-8c32-4ff5-92d7-7d58aa7d7aaf';
  v_eng_1nr uuid := '927c8c67-1cad-4ce2-a295-67a5ae799774';
  v_eng_1nrk uuid := 'a1073218-0ed5-47b8-844b-9c90e7c98d3f';
  v_eng_1nz uuid := '14709fa0-9366-4237-a4c5-a0c68048cbad';
  v_nsp135 uuid := gen_random_uuid();
  v_ncp131 uuid := gen_random_uuid();
  v_nsp130k uuid := gen_random_uuid();
  v_ksp130_14 uuid := 'bb08ca91-a1b3-4962-bcc6-eca4622314d3';
  v_ev14 text := '型式 table: KSP130 1KR-FE FF / NSP130 1NR-FKE（1.3L ガソリン）FF / NSP135 1NR-FE 4WD / NCP131 1NZ-FE FF — Vitz owner''s manuals (JP): vitz_201404.pdf PDF p. 370, vitz_201507 p. 408; vitz_201701 p. 405 prints NSP130 1NR-FKE and NSP135 without NCP131';
  v_b2010 uuid := 'b75b9b85-d55c-44f2-ac3a-1aa0f743ddb2';  -- vitz_201012
  v_b2011a uuid := 'aa62d200-3491-4003-844c-06c5a661635f'; -- vitz_201107
  v_b2011b uuid := 'b6d2bd0e-43a1-46fa-8497-7c1d013c7ae2'; -- vitz_201109
  v_b2012 uuid := 'a320069f-a727-4473-8713-1b6769bd6328';  -- vitz_201205
  v_b2014 uuid := '8dfb460d-d7b2-44df-99d8-40b0eaf8d5a7';  -- vitz_201404
  v_b2015 uuid := '2ef21569-649b-4801-8730-b28024325aed';  -- vitz_201507
  v_b2017 uuid := '2383240f-f152-4205-bbbf-e0f18ecc6607';  -- vitz_201701
  v_old uuid[];
  v_new uuid[];
  v_books uuid[];
  v_nsp130 uuid := gen_random_uuid();
  v_ev text := '型式 table: KSP130 1KR-FE FF / NSP130 1NR-FE（1.3L ガソリン）FF / NSP135 4WD / NCP131 1NZ-FE FF; fluids: CVT フルード TC 1NR-FE FF 6.50 — Vitz owner''s manuals (JP): vitz_201012.pdf PDF p. 353 (fluids p. 347), vitz_201109 p. 359, vitz_201205 p. 377; vitz_201404 p. 370 prints NSP130 with the 1NR-FKE';
  v_row jsonb;
  v_n integer;
begin
  v_old := array[v_b2010, v_b2011a, v_b2011b, v_b2012];
  v_new := array[v_b2014, v_b2015];
  v_books := v_old || v_new || array[v_b2017];

  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_vitz%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 Vitz audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Vitz' and upper(coalesce(chassis_code, '')) = 'NSP130' and engine_code = '1NR-FE';
  if v_n <> 0 then
    raise exception 'a Vitz NSP130 1NR-FE already exists: already applied, or the catalogue changed. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog where make = 'Toyota' and model = 'Vitz' and merged_into_id is null;
  if v_n <> 15 then
    raise exception 'the catalogue holds % Toyota Vitz cars, not the 15 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select to_jsonb(c) into v_row from public.vehicle_catalog c
  where c.id = v_ksp130 and c.platform_id = v_fam and upper(c.chassis_code) = 'KSP130' and c.market = 'JP';
  if v_row is null then
    raise exception 'KSP130 8e7ee144 is not the row read on 2 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where id = v_ksp130_14 and upper(chassis_code) = 'KSP130' and production_start_year = 2014 and production_start_month = 4
    and production_end_year = 2016 and production_end_month = 12 and merged_into_id is null;
  if v_n <> 1 then
    raise exception 'KSP130 bb08ca91 is not the 2014-04 → 2016-12 row read on 2 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.engine_family
  where (id = v_eng_1nr and upper(code) = '1NR-FE') or (id = v_eng_1nrk and upper(code) = '1NR-FKE') or (id = v_eng_1nz and upper(code) = '1NZ-FE');
  if v_n <> 3 then
    raise exception 'the engine families 1NR-FE / 1NR-FKE / 1NZ-FE are not the rows this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual
  where id = any(v_books) and make = 'Toyota' and model = 'Vitz' and market = 'JP' and model_codes is null
    and engine_codes = case when id = v_b2017 then array['1NR-FE'] else array['1KR-FE'] end;
  if v_n <> 7 then
    raise exception 'the 7 Vitz books are not the rows read on 2 Dec (% match). Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model = 'Vitz' and r.status = 'active';
  if v_n <> 0 then
    raise exception '% Vitz value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- 1. The books: the codes and engines their own 型式 tables print.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_vitz_book_before', 'maintenance_manual', m.id::text, to_jsonb(m), null
  from public.maintenance_manual m where m.id = any(v_books);
  update public.maintenance_manual
     set model_codes = case when id = v_b2017 then array['KSP130', 'NSP130', 'NSP135']
                            else array['KSP130', 'NSP130', 'NSP135', 'NCP131'] end,
         engine_codes = case when id = any(v_old) then array['1KR-FE', '1NR-FE', '1NZ-FE']
                             when id = any(v_new) then array['1KR-FE', '1NR-FKE', '1NR-FE', '1NZ-FE']
                             else array['1KR-FE', '1NR-FKE', '1NR-FE'] end,
         updated_at = now()
   where id = any(v_books);
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_vitz_book_set', 'maintenance_manual', m.id::text, null, to_jsonb(m)
  from public.maintenance_manual m where m.id = any(v_books);

  -- 2. The cars the books print for their own years.
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel, fuel_type, fuel_category, fuel_grade, drivetrain, transmission, body_type, doors,
    vehicle_class, generation, powertrain,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  ) values
  (v_nsp130, 'Toyota', 'Vitz', 'NSP130', '1NR-FE', v_eng_1nr, 1329, 1.3,
   'petrol', 'Petrol', 'Gas', v_row ->> 'fuel_grade', '2WD', 'CVT', v_row ->> 'body_type', (v_row ->> 'doors')::int,
   'car', v_row ->> 'generation', 'ice',
   2010, 12::smallint, 2014::integer, 3::smallint,
   v_fam, 'JP', 'manual', v_ev, now(), v_b2010,
   'manual', 'active', now(), now()),
  (v_nsp135, 'Toyota', 'Vitz', 'NSP135', '1NR-FE', v_eng_1nr, 1329, 1.3,
   'petrol', 'Petrol', 'Gas', v_row ->> 'fuel_grade', '4WD', 'CVT', v_row ->> 'body_type', (v_row ->> 'doors')::int,
   'car', v_row ->> 'generation', 'ice',
   2010, 12::smallint, 2017::integer, 8::smallint,
   v_fam, 'JP', 'manual', v_ev, now(), v_b2010,
   'manual', 'active', now(), now()),
  (v_ncp131, 'Toyota', 'Vitz', 'NCP131', '1NZ-FE', v_eng_1nz, 1496, 1.5,
   'petrol', 'Petrol', 'Gas', v_row ->> 'fuel_grade', '2WD', 'CVT / MT', v_row ->> 'body_type', (v_row ->> 'doors')::int,
   'car', v_row ->> 'generation', 'ice',
   2010, 12::smallint, 2016::integer, 12::smallint,
   v_fam, 'JP', 'manual', v_ev, now(), v_b2010,
   'manual', 'active', now(), now()),
  (v_nsp130k, 'Toyota', 'Vitz', 'NSP130', '1NR-FKE', v_eng_1nrk, 1329, 1.3,
   'petrol', 'Petrol', 'Gas', v_row ->> 'fuel_grade', '2WD', 'CVT', v_row ->> 'body_type', (v_row ->> 'doors')::int,
   'car', v_row ->> 'generation', 'ice',
   2014, 4::smallint, 2017::integer, 8::smallint,
   v_fam, 'JP', 'manual', v_ev14, now(), v_b2014,
   'manual', 'active', now(), now());
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_nsp130, v_nsp135, v_ncp131, v_nsp130k) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_vitz_car_created', 'vehicle_catalog', v_row ->> 'id', null, v_row);
    if v_row ->> 'powertrain' is distinct from 'ice' or v_row ->> 'powertrain_status' is distinct from 'derived' then
      raise exception '% % did not derive as an ice car (% / %). Nothing changed.',
        v_row ->> 'chassis_code', v_row ->> 'engine_code', v_row ->> 'powertrain', v_row ->> 'powertrain_status';
    end if;
  end loop;

  -- 3. KSP130 bb08ca91 runs to 2017-08 (the 2017-01 book prints KSP130; the next row starts 2017-09).
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_vitz_ksp130_before', 'vehicle_catalog', c.id::text, to_jsonb(c), null
  from public.vehicle_catalog c where c.id = v_ksp130_14;
  update public.vehicle_catalog set production_end_year = 2017, production_end_month = 8, updated_at = now()
   where id = v_ksp130_14;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_vitz_ksp130_set', 'vehicle_catalog', c.id::text, null, to_jsonb(c)
  from public.vehicle_catalog c where c.id = v_ksp130_14;

  -- 4. Queue every Vitz car.
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c
  where c.make = 'Toyota' and c.model = 'Vitz' and c.merged_into_id is null
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  get diagnostics v_n = row_count;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_vitz_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', v_n, 'reason', 'BU-ENG-69: the Vitz books'' own 型式 tables and engines'));
  raise notice 'BU-ENG-69 Vitz: 7 books coded, 4 cars added, % cars queued.', v_n;
end
$do$;

commit;

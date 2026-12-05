-- ============================================================================
-- BU-ENG-69 (Wish) — the cars the 4 Japanese Wish books print: ZGE20W gets market JP, 5 cars added
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026):
--   * 4 Toyota "Wish" books (JP, 2010-04 / 2012-04 / 2014-07 / 2015-05), family 23ce46ed, engine_codes [2ZR-FAE]
--     only, no model_codes. 183 values wait, every one "no proven market yet". 0 approved. Values carry the
--     engine or drive they apply to (applies_to 2ZR-FAE / 3ZR-FAE / 4WD).
--   * Catalogue: a321acb2 ZGE20W 2ZR-FAE 2WD CVT Minivan (2009–2017), no market. ZNE10G (1st gen) — no book
--     prints it: left as it is.
--
-- WHAT THE BOOKS PRINT (pdf.js + apps/admin/public/pdfjs-cmaps; PDF page, printed page in brackets):
--   wish_201004 p.323 (321) 車両仕様: ZGE21G, ZGE22W 3ZR-FAE（2.0L ガソリン）FF / ZGE20G, ZGE20W 2ZR-FAE（1.8L ガソリン）FF
--     / ZGE25G, ZGE25W 2ZR-FAE 4WD.
--   wish_201204 p.355 (353), wish_201408 p.355 (353), wish_201505 p.368 (366): the same table without ZGE21G.
--   wish_201004 p.319 (317) fluids: トヨタ純正 CVT フルード TC — 3ZR-FAE FF 8.7, 2ZR-FAE FF 8.1, 4WD 8.0 (all CVT);
--     transfer and rear differential (4WD車) SX 85W-90.
--
-- WHAT THIS DOES:
--   1. Each book gets the model_codes its own table prints, and engine_codes [2ZR-FAE, 3ZR-FAE] (both printed).
--   2. ZGE20W gets market JP (source 'manual', the page as evidence). Nothing else on it changes.
--   3. Adds ZGE20G (2ZR FF), ZGE25G and ZGE25W (2ZR 4WD), ZGE22W (3ZR FF) — all CVT, from 2010-04 (the earliest
--      book), end year copies ZGE20W's (2017) — and ZGE21G (3ZR FF, CVT) 2010-04 to 2012-03: the 2012-04 book and
--      every later one drop it. Body / doors / generation copy ZGE20W.
--   4. Queues the six cars so the worker re-places the waiting values.
-- ============================================================================

begin;

do $do$
declare
  v_zge20w uuid := 'a321acb2-62f6-4c56-984e-3e3f977277fb';
  v_fam uuid := '23ce46ed-83e0-40d3-a3ba-55a7caef9a74';
  v_eng_2zr uuid := '2522087e-61dd-47b0-b9f4-9187bc20627f';
  v_eng_3zr uuid := '66cc27fc-91f9-4d95-8458-b6ec796d47ff';
  v_book_2010 uuid := '64f29ccd-b637-4ae3-b012-0a8a51af0eed';  -- wish_201004.pdf
  v_books_new uuid[] := array['1de91234-d15b-45a5-9599-184397ae373f', '96b7b5fd-8d5d-45bb-ba43-789366f4937c',
                              'ed02f317-6471-4445-a42c-d24248b8be96']::uuid[];  -- 2012-04, 2014-07, 2015-05
  v_books uuid[];

  v_zge20g uuid := gen_random_uuid();
  v_zge25g uuid := gen_random_uuid();
  v_zge25w uuid := gen_random_uuid();
  v_zge22w uuid := gen_random_uuid();
  v_zge21g uuid := gen_random_uuid();
  v_new uuid[];
  v_cars uuid[];

  v_ev text := '車両仕様 型式 table: ZGE21G (2010 book only), ZGE22W 3ZR-FAE（2.0L ガソリン）FF / ZGE20G, ZGE20W 2ZR-FAE（1.8L ガソリン）FF / ZGE25G, ZGE25W 2ZR-FAE 4WD; fluids: トヨタ純正 CVT フルード TC — Wish owner''s manuals (JP): wish_201004.pdf PDF p. 323 (printed p. 321), fluids p. 319 (317); wish_201204 and wish_201408 p. 355 (353); wish_201505 p. 368 (366)';

  v_row jsonb;
  v_n integer;
begin
  v_books := array[v_book_2010] || v_books_new;

  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_wish%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 Wish audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Wish' and upper(coalesce(chassis_code, '')) in ('ZGE20G', 'ZGE25G', 'ZGE25W', 'ZGE22W', 'ZGE21G');
  if v_n <> 0 then
    raise exception 'a Wish car ZGE20G / ZGE25G / ZGE25W / ZGE22W / ZGE21G already exists (%): already applied, or the catalogue changed. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog where make = 'Toyota' and model = 'Wish' and merged_into_id is null;
  if v_n <> 2 then
    raise exception 'the catalogue holds % Toyota Wish cars, not the 2 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select to_jsonb(c) into v_row from public.vehicle_catalog c
  where c.id = v_zge20w and c.platform_id = v_fam and upper(c.chassis_code) = 'ZGE20W' and c.engine_family_id = v_eng_2zr
    and c.market is null and c.merged_into_id is null;
  if v_row is null then
    raise exception 'ZGE20W is not the no-market row read on 2 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.engine_family
  where (id = v_eng_2zr and upper(code) = '2ZR-FAE') or (id = v_eng_3zr and upper(code) = '3ZR-FAE');
  if v_n <> 2 then
    raise exception 'the engine families 2ZR-FAE / 3ZR-FAE are not the rows this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual where make = 'Toyota' and model = 'Wish' and market = 'JP';
  if v_n <> 4 then
    raise exception 'the Wish books are % JP rows, not the 4 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where id = any(v_books) and platform_id = v_fam and model_codes is null and engine_codes = array['2ZR-FAE'];
  if v_n <> 4 then
    raise exception 'the 4 Wish books are not the rows read on 2 Dec (no codes, 2ZR-FAE). Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model = 'Wish' and r.status = 'active';
  if v_n <> 0 then
    raise exception '% Wish value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- 1. The books: the codes their own 型式 tables print.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_wish_book_before', 'maintenance_manual', m.id::text, to_jsonb(m), null
  from public.maintenance_manual m where m.id = any(v_books);
  update public.maintenance_manual
     set model_codes = case when id = v_book_2010
                            then array['ZGE21G', 'ZGE22W', 'ZGE20G', 'ZGE20W', 'ZGE25G', 'ZGE25W']
                            else array['ZGE22W', 'ZGE20G', 'ZGE20W', 'ZGE25G', 'ZGE25W'] end,
         engine_codes = array['2ZR-FAE', '3ZR-FAE'],
         updated_at = now()
   where id = any(v_books);
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_wish_book_set', 'maintenance_manual', m.id::text, null, to_jsonb(m)
  from public.maintenance_manual m where m.id = any(v_books);

  -- 2. ZGE20W: market JP from the books.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_wish_market_before', 'vehicle_catalog', v_zge20w::text, v_row, null);
  update public.vehicle_catalog
     set market = 'JP', market_source = 'manual', market_set_at = now(), market_evidence = v_ev, updated_at = now()
   where id = v_zge20w;
  select to_jsonb(c) into v_row from public.vehicle_catalog c where c.id = v_zge20w;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_wish_market_set', 'vehicle_catalog', v_zge20w::text, null, v_row);

  -- 3. The five cars the books print and the catalogue lacks.
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel, fuel_type, fuel_category, fuel_grade, drivetrain, transmission, body_type, doors,
    vehicle_class, generation, powertrain,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  ) values
  (v_zge20g, 'Toyota', 'Wish', 'ZGE20G', '2ZR-FAE', v_eng_2zr, 1797, 1.8,
   'petrol', 'Petrol', 'Gas', '87', '2WD', 'CVT', 'Minivan', 5, 'car', '2nd Gen', 'ice',
   2010, 4::smallint, 2017::integer, null::smallint,
   v_fam, 'JP', 'manual', v_ev, now(), v_book_2010, 'manual', 'active', now(), now()),
  (v_zge25g, 'Toyota', 'Wish', 'ZGE25G', '2ZR-FAE', v_eng_2zr, 1797, 1.8,
   'petrol', 'Petrol', 'Gas', '87', '4WD', 'CVT', 'Minivan', 5, 'car', '2nd Gen', 'ice',
   2010, 4::smallint, 2017::integer, null::smallint,
   v_fam, 'JP', 'manual', v_ev, now(), v_book_2010, 'manual', 'active', now(), now()),
  (v_zge25w, 'Toyota', 'Wish', 'ZGE25W', '2ZR-FAE', v_eng_2zr, 1797, 1.8,
   'petrol', 'Petrol', 'Gas', '87', '4WD', 'CVT', 'Minivan', 5, 'car', '2nd Gen', 'ice',
   2010, 4::smallint, 2017::integer, null::smallint,
   v_fam, 'JP', 'manual', v_ev, now(), v_book_2010, 'manual', 'active', now(), now()),
  (v_zge22w, 'Toyota', 'Wish', 'ZGE22W', '3ZR-FAE', v_eng_3zr, 1986, 2.0,
   'petrol', 'Petrol', 'Gas', '87', '2WD', 'CVT', 'Minivan', 5, 'car', '2nd Gen', 'ice',
   2010, 4::smallint, 2017::integer, null::smallint,
   v_fam, 'JP', 'manual', v_ev, now(), v_book_2010, 'manual', 'active', now(), now()),
  (v_zge21g, 'Toyota', 'Wish', 'ZGE21G', '3ZR-FAE', v_eng_3zr, 1986, 2.0,
   'petrol', 'Petrol', 'Gas', '87', '2WD', 'CVT', 'Minivan', 5, 'car', '2nd Gen', 'ice',
   2010, 4::smallint, 2012::integer, 3::smallint,
   v_fam, 'JP', 'manual', v_ev, now(), v_book_2010, 'manual', 'active', now(), now());
  v_new := array[v_zge20g, v_zge25g, v_zge25w, v_zge22w, v_zge21g];
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id = any(v_new) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_wish_car_created', 'vehicle_catalog', v_row ->> 'id', null, v_row);
    if v_row ->> 'powertrain' is distinct from 'ice' or v_row ->> 'powertrain_status' is distinct from 'derived' then
      raise exception '% did not derive as an ice car (% / %). Nothing changed.',
        v_row ->> 'chassis_code', v_row ->> 'powertrain', v_row ->> 'powertrain_status';
    end if;
  end loop;

  -- 4. Queue the six cars.
  v_cars := array[v_zge20w] || v_new;
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c where c.id = any(v_cars)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_wish_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', cardinality(v_cars),
            'reason', 'BU-ENG-69: the Wish cars the books'' own 型式 tables print, and market JP from the books'));

  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Wish' and merged_into_id is null and market = 'JP';
  if v_n <> 6 then
    raise exception 'after the change % Wish cars are JP, not 6 (ZNE10G stays without one). Nothing changed.', v_n;
  end if;
  raise notice 'BU-ENG-69 Wish: 4 books coded, ZGE20W set JP, 5 cars added, 6 queued.';
end
$do$;

commit;

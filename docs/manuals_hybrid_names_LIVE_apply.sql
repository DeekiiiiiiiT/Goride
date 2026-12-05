-- ============================================================================
-- BU-ENG-44 — the "<model> Hybrid" books keep the name their own cover prints, become badge twins of the
-- catalogue's car, and carry the 型式 codes their own tables print; the Harrier Hybrid book gets the car its table prints
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, no function change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 1 Dec 2026 ~01:00–01:20 UTC; every fact below is guarded before anything changes):
--   * 7 Toyota books, all market JP, ZERO approved values:
--       - 4 "Camry Hybrid" (2011-09 47 values, 2012-03 46, 2012-09 32, 2013-09 41 = 166), family AVV50 (e5656453),
--         engines ["2AR-FXE"], models NULL, model_codes NULL, powertrain NULL, status waiting_check;
--       - 1 "Corolla Axio Hybrid" (2013-08, 28 values), family NKE165 (7f71a2ac), ["1NZ-FXE"], NULL/NULL/NULL;
--       - 1 "Corolla Fielder Hybrid" (2013-08, 29 values), family NKE165G (7bf0812b), ["1NZ-FXE"], NULL/NULL/NULL;
--       - 1 "Harrier Hybrid" (b9aa6ee9, first edition 2010-08, **0 values, status reading**), family "HARRIER HYBRID"
--         (58fc3abb), ["3MZ-FE"], powertrain hev, models NULL, model_codes NULL.
--     223 values in all (166 + 28 + 29), none approved.
--   * Cars: Toyota Camry AVV50 (d6120937) 2AR-FXE hev eCVT, **market NULL**; Toyota Corolla Axio NKE165 (65110e8f)
--     1NZ-FXE hev, JP; Toyota Corolla Fielder NKE165G (ffa90eae) 1NZ-FXE hev, JP; and the bare car the 2012 Harrier
--     Hybrid book created at 1 Dec 05:43 — (b6ba0b9d) model "Harrier Hybrid", **no chassis code, no fuel / drivetrain /
--     powertrain**, family "HARRIER HYBRID" (58fc3abb), engine 3MZ-FE (engine family 810afacc), start 2010-08, market JP
--     (source manual, evidence the book's 型式 page), added_from_manual_id b9aa6ee9.
--   * No car, no family and no 型式 code "MHU38W" anywhere in the catalogue.
--
-- WHAT THE BOOKS PRINT (read with pdf.js + apps/admin/public/pdfjs-cmaps, every page text; the covers are outlined
-- artwork, so they were rendered from the PDFs themselves and read as pictures, as BU-ENG-43 did; page numbers are the
-- PDF's):
--
--   Cover / back page (the book's own printed name) and its first edition:
--     camry_hybrid_201109.pdf  cover **CAMRY HYBRID**, back page カムリハイブリッド, 2011年9月5日 初版
--     camry_hybrid_201203.pdf  cover **CAMRY HYBRID**, back page カムリハイブリッド, 2012年3月28日 初版
--     camry_hybrid_201209.pdf  cover **CAMRY HYBRID**, back page カムリハイブリッド, 2012年9月3日 初版
--     camry_hybrid_201309.pdf  cover **CAMRY HYBRID**, back page カムリハイブリッド, 2013年9月2日 初版
--     corollaaxio_hybrid_201308.pdf  cover **COROLLA AXIO HYBRID**, back page カローラアクシオハイブリッド, 2013年8月6日 初版
--     corollafielder_hybrid_201308.pdf  cover **COROLLA FIELDER HYBRID**, back page カローラフィールダーハイブリッド,
--       2013年8月6日 初版
--     harrier_hybrid_201008.pdf  cover **HARRIER HYBRID**, back page ハリアーハイブリッド, 初版 2010年8月26日, this copy
--       printed 2012年3月2日 (6版) — the "2012 Harrier Hybrid book".
--
--   車両仕様 型式 tables:
--     camry_hybrid_201109.pdf p.344 (printed p.342) — 車両仕様 型式 エンジン 電動機型式 駆動方式
--       AVV50 2AR-FXE（2.5L ガソリン） 2JM FF（前輪駆動）
--     camry_hybrid_201203.pdf p.344 the same row; camry_hybrid_201209.pdf p.354 (printed p.352) and
--       camry_hybrid_201309.pdf p.358 (printed p.356) the same row.
--     corollaaxio_hybrid_201308.pdf p.350 (printed p.348) — 車両仕様 名称 型式 エンジン 電動機型式 駆動方式
--       カローラ アクシオ ハイブリッド NKE165 1NZ-FXE（1.5L ガソリン） 1LM FF（前輪駆動）
--     corollafielder_hybrid_201308.pdf p.354 (printed p.352) —
--       カローラ フィールダー ハイブリッド NKE165G 1NZ-FXE（1.5L ガソリン） 1LM FF（前輪駆動）
--     harrier_hybrid_201008.pdf p.516 (printed p.514) — 名称 型式 エンジン型式 電気モーター 駆動方式
--       ハリアー ハイブリッド MHU38W 3MZ-FE（3.3Lガソリン） 前輪用 1JM / 後輪用 2FM 4WD（4輪駆動）
--     The books' prose names the car the same way (`カムリハイブリッドのハイブリッドシステムは…`,
--     camry_hybrid_201109 p.26; `ハリアーハイブリッドは、モーターとガソリンエンジンを…`, harrier_hybrid_201008 p.3).
--
-- WHAT IT DOES (the rule: the manual is law; the book's own printed name and table decide; the catalogue is raw data):
--   1. The six books keep the name their cover prints — "Camry Hybrid", "Corolla Axio Hybrid", "Corolla Fielder
--      Hybrid" — and become badge twins of the catalogue's car (BU-ENG-32's `models`): ["Camry Hybrid","Camry"],
--      ["Corolla Axio Hybrid","Corolla Axio"], ["Corolla Fielder Hybrid","Corolla Fielder"]. The same for the Harrier
--      book: ["Harrier Hybrid","Harrier"]. Nothing is renamed and no printed name is lost.
--   2. Each book gets the powertrain its own contents prove (hev — BU-ENG-41) and the 型式 codes its own table prints:
--      AVV50, NKE165, NKE165G, MHU38W. The placement gate then reaches only the hybrid cars of each model and never a
--      petrol one (`2AR-FXE` / `1NZ-FXE` / `3MZ-FE`, hev, and the car's own 型式 code).
--   3. Camry AVV50 gets market JP from its own book (the 車両仕様 page above as evidence), so the Camry books' values
--      can reach the car at all.
--   4. The bare "Harrier Hybrid" car becomes the car the book's table prints: model "Harrier" (the catalogue's name;
--      the printed hybrid name stays on the book as a badge), chassis_code MHU38W, drivetrain 4WD, engine 3MZ-FE,
--      3.3L / 3310 cc, the catalogue's hybrid fuel words (Hybrid(petrol) / Hybrid / Hybrid), the family the create
--      route makes for a printed code — code MHU38W, label "Toyota · MHU38W", maker Toyota, no parent — instead of
--      "HARRIER HYBRID", the book's own build dates (first edition 2010-08; it prints no end) and its market JP (kept,
--      the book's 型式 page already evidences it), and added_from_manual_id b9aa6ee9 kept. No body, gearbox, seats or
--      doors are copied: the table prints none (fail-closed).
--   5. The four cars (Camry AVV50, Corolla Axio NKE165, Corolla Fielder NKE165G, Harrier MHU38W) are queued for the
--      car-match worker, which re-places these books' waiting values within a minute.
--   Nothing is approved, and no value's cars are written by this file.
--
-- EXPECTED RESULT (the same rule replayed over the 223 live values with the post-fix cars, BU-ENG-44's audit entry):
--   217 of 223 values then tick a car (Camry AVV50 47+46+32+39, Corolla Axio NKE165 26, Corolla Fielder NKE165G 27);
--   6 wait, each with a plain reason and never on a wrong car: 2 engine-oil rows whose remark is only "Oil change
--   only" / "Oil and filter change" (the page's own column labels, which name no car) and 4 cold-climate coolant rows
--   ("Cold climate specification vehicle(s)" / "Except …", a version the catalogue has no flag for — the owner picks).
--   The Harrier Hybrid book has 0 values today (still reading); when it finishes, its values will tick MHU38W only.
--
-- Order (owner): paste this file. No worker / fleet-ops / platform-catalog deploy is needed: BU-ENG-41's and
-- BU-ENG-43's code already does the work (this fix is data only). The paste queues its own four cars to start it.
--
-- A failed guard rolls the whole paste back. The trial run ends in a forced exception (see the audit entry).
-- ============================================================================

begin;

do $do$
declare
  -- The live rows this file guards, read 1 Dec 2026.
  v_camry_car   uuid := 'd6120937-ef84-44de-a63b-6414972dd6db';  -- Toyota Camry AVV50, market NULL
  v_axio_car    uuid := '65110e8f-592a-4eb7-b010-cc70bf7ac12f';  -- Toyota Corolla Axio NKE165, JP
  v_fielder_car uuid := 'ffa90eae-0f85-42fa-a0ca-501e812a12bb';  -- Toyota Corolla Fielder NKE165G, JP
  v_harrier_car uuid := 'b6ba0b9d-15c5-4a56-bd5b-4b2406312fd8';  -- the bare "Harrier Hybrid" car

  v_fam_camry   uuid := 'e5656453-95cb-4311-a226-461f89ae2829';  -- AVV50 — Toyota Camry
  v_fam_axio    uuid := '7f71a2ac-3119-45e6-846a-add8ecb952de';  -- NKE165 — Toyota Corolla Axio
  v_fam_fielder uuid := '7bf0812b-ac02-45c2-b65b-087ff949b845';  -- NKE165G — Toyota Corolla Fielder
  v_fam_harrier_old uuid := '58fc3abb-99b0-4576-93c8-d33f97ec326f';  -- HARRIER HYBRID (the bare car's family)
  v_eng_3mz     uuid := '810afacc-3c3f-4b43-a7e5-3f05be8fafae';  -- 3MZ-FE

  v_camry uuid[] := array[
    'd9cb0997-5869-4541-9006-d9b0728f3eeb'::uuid,  -- 2011-09, 47 values
    '081a2355-a5a3-4558-a178-58be701e01c4'::uuid,  -- 2012-03, 46 values
    '4b4ed1c2-f2c3-4b02-9afd-73f14f2746e8'::uuid,  -- 2012-09, 32 values
    '23ac05a6-45ff-468f-a69f-211ec2aac43b'::uuid]; -- 2013-09, 41 values
  v_axio uuid := 'e7d2292b-2570-418b-8a00-87e1e0361ff2';       -- 2013-08, 28 values
  v_fielder uuid := '1241fecf-ff0e-44ee-877a-be27d2218da2';    -- 2013-08, 29 values
  v_harrier_book uuid := 'b9aa6ee9-3d19-48d9-b4bc-feff447acacd'; -- 2012 printing, 0 values, reading

  v_books uuid[];
  v_cars uuid[];

  v_fam_mhu38w uuid := gen_random_uuid();

  v_ev_camry text := '車両仕様 型式 エンジン 電動機型式 駆動方式 — AVV50 2AR-FXE（2.5L ガソリン） 2JM FF（前輪駆動）, printed in "Toyota Camry Hybrid 2011" owner''s manual, PDF p. 344 (printed p. 342); the 2012-03 (p. 344), 2012-09 (p. 354, printed p. 352) and 2013-09 (p. 358, printed p. 356) books print the same row';

  v_row jsonb;
  v_before jsonb;
  v_before_harrier jsonb;
  v_n integer;
  v_books_other_md5 text;
  v_cars_other_md5 text;
begin
  v_books := v_camry || array[v_axio, v_fielder, v_harrier_book];
  v_cars := array[v_camry_car, v_axio_car, v_fielder_car, v_harrier_car];

  ------------------------------------------------------------------ guards: the exact live state read above
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_44%';
  if v_n > 0 then
    raise exception 'BU-ENG-44 audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;

  -- MHU38W is nowhere yet (the paste creates it).
  select count(*) into v_n from public.vehicle_platform where upper(coalesce(code, '')) = 'MHU38W';
  if v_n <> 0 then
    raise exception 'a family with code MHU38W already exists: this paste looks already applied, or the catalogue changed. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog where upper(coalesce(chassis_code, '')) = 'MHU38W';
  if v_n <> 0 then
    raise exception 'a car with chassis MHU38W already exists: this paste looks already applied, or the catalogue changed. Nothing changed.';
  end if;

  -- The four families the books are saved on, and the one the bare Harrier car hangs off.
  select count(*) into v_n from public.vehicle_platform p
  where p.id in (v_fam_camry, v_fam_axio, v_fam_fielder) and p.maker = 'Toyota';
  if v_n <> 3 then
    raise exception 'the three families the books are saved on are not the Toyota rows this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_platform p
  where p.id = v_fam_harrier_old and p.maker = 'Toyota' and p.code = 'HARRIER HYBRID' and p.parent_id is null;
  if v_n <> 1 then
    raise exception 'the bare car''s family is not the HARRIER HYBRID row read on 1 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.engine_family e where e.id = v_eng_3mz and upper(coalesce(e.code, '')) = '3MZ-FE';
  if v_n <> 1 then
    raise exception 'the 3MZ-FE engine family (810afacc) is not there. Nothing changed.';
  end if;

  -- The 7 books, exactly as read: no names, no 型式 codes, no powertrain (the Harrier book already proved hev).
  select count(*) into v_n from public.maintenance_manual m
  where m.id = any(v_books) and m.make = 'Toyota' and m.market = 'JP' and m.models is null and m.model_codes is null;
  if v_n <> 7 then
    raise exception 'the 7 books are not the rows read on 1 Dec (JP, no models, no 型式 codes): % are. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id = any(v_camry) and m.model = 'Camry Hybrid' and m.powertrain is null and m.status = 'waiting_check'
    and m.platform_id = v_fam_camry and m.engine_codes = array['2AR-FXE'];
  if v_n <> 4 then
    raise exception 'the four Camry Hybrid books are not the rows read on 1 Dec: % are. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id = v_axio and m.model = 'Corolla Axio Hybrid' and m.powertrain is null and m.status = 'waiting_check'
    and m.platform_id = v_fam_axio and m.engine_codes = array['1NZ-FXE'];
  if v_n <> 1 then
    raise exception 'the Corolla Axio Hybrid book is not the row read on 1 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id = v_fielder and m.model = 'Corolla Fielder Hybrid' and m.powertrain is null and m.status = 'waiting_check'
    and m.platform_id = v_fam_fielder and m.engine_codes = array['1NZ-FXE'];
  if v_n <> 1 then
    raise exception 'the Corolla Fielder Hybrid book is not the row read on 1 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual m
  -- Claude, 1 Dec 06:36: the book was still reading when this was written; it may finish before the paste. Either
  -- state is fine — the car keeps its id and is queued, so any values that arrived are re-placed on MHU38W.
  where m.id = v_harrier_book and m.model = 'Harrier Hybrid' and m.powertrain = 'hev' and m.status in ('reading', 'waiting_check')
    and m.platform_id = v_fam_harrier_old and m.engine_codes = array['3MZ-FE'];
  if v_n <> 1 then
    raise exception 'the Harrier Hybrid book is not the row read on 1 Dec. Nothing changed.';
  end if;
  -- Each book's own build start (first edition) is the one the live row holds.
  select count(*) into v_n
  from public.maintenance_manual m
  join (values
    ('d9cb0997-5869-4541-9006-d9b0728f3eeb'::uuid, 2011, 9::smallint),
    ('081a2355-a5a3-4558-a178-58be701e01c4'::uuid, 2012, 3::smallint),
    ('4b4ed1c2-f2c3-4b02-9afd-73f14f2746e8'::uuid, 2012, 9::smallint),
    ('23ac05a6-45ff-468f-a69f-211ec2aac43b'::uuid, 2013, 9::smallint),
    ('e7d2292b-2570-418b-8a00-87e1e0361ff2'::uuid, 2013, 8::smallint),
    ('1241fecf-ff0e-44ee-877a-be27d2218da2'::uuid, 2013, 8::smallint),
    ('b9aa6ee9-3d19-48d9-b4bc-feff447acacd'::uuid, 2010, 8::smallint)
  ) t(id, y, mo) on m.id = t.id and m.year_from = t.y and m.month_from = t.mo;
  if v_n <> 7 then
    raise exception 'the 7 books'' build starts are not the first editions read on 1 Dec: % match. Nothing changed.', v_n;
  end if;

  -- Nothing in these books is approved: this file never runs over approved values.
  select count(*) into v_n from public.maintenance_manual_spec_row r
  where r.manual_id = any(v_books) and r.status = 'active';
  if v_n <> 0 then
    raise exception '% value(s) of these books are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;
  -- The values the audit entry counts, per book (read 1 Dec: 47/46/32/41 + 28 + 29 = 223; the Harrier book still reading).
  select count(*) into v_n
  from (values
    ('d9cb0997-5869-4541-9006-d9b0728f3eeb'::uuid, 47),
    ('081a2355-a5a3-4558-a178-58be701e01c4'::uuid, 46),
    ('4b4ed1c2-f2c3-4b02-9afd-73f14f2746e8'::uuid, 32),
    ('23ac05a6-45ff-468f-a69f-211ec2aac43b'::uuid, 41),
    ('e7d2292b-2570-418b-8a00-87e1e0361ff2'::uuid, 28),
    ('1241fecf-ff0e-44ee-877a-be27d2218da2'::uuid, 29)
    -- Claude, 1 Dec 06:36: the Harrier book (b9aa6ee9) is left out — it was still reading (0 values) and may hold
    -- values by paste time; its car keeps its id and is queued, so they are re-placed on MHU38W.
  ) t(id, n)
  where (select count(*) from public.maintenance_manual_spec_row r where r.manual_id = t.id) = t.n;
  if v_n <> 6 then
    raise exception 'the 6 finished books hold %/6 of the value counts this file was built on (223 in all). Nothing changed.', v_n;
  end if;

  -- Camry AVV50: the hybrid car the books print, market not proven yet.
  select to_jsonb(c) into v_before from public.vehicle_catalog c where c.id = v_camry_car;
  if v_before is null or v_before ->> 'make' <> 'Toyota' or v_before ->> 'model' <> 'Camry'
     or v_before ->> 'chassis_code' <> 'AVV50' or v_before ->> 'engine_code' <> '2AR-FXE'
     or v_before ->> 'powertrain' <> 'hev' or v_before ->> 'market' is not null
     or v_before ->> 'platform_id' <> v_fam_camry::text or v_before ->> 'merged_into_id' is not null then
    raise exception 'Camry AVV50 (d6120937) is not the hybrid car read on 1 Dec (2AR-FXE, hev, market NULL): %', v_before;
  end if;

  -- The bare Harrier Hybrid car, exactly as the 2012 book's create left it.
  select to_jsonb(c) into v_before_harrier from public.vehicle_catalog c where c.id = v_harrier_car;
  if v_before_harrier is null
     or v_before_harrier ->> 'make' <> 'Toyota' or v_before_harrier ->> 'model' <> 'Harrier Hybrid'
     or v_before_harrier ->> 'chassis_code' is not null or v_before_harrier ->> 'engine_code' <> '3MZ-FE'
     or v_before_harrier ->> 'engine_family_id' <> v_eng_3mz::text
     or v_before_harrier ->> 'platform_id' <> v_fam_harrier_old::text
     or v_before_harrier ->> 'market' <> 'JP' or v_before_harrier ->> 'market_source' <> 'manual'
     or v_before_harrier ->> 'production_start_year' <> '2010' or v_before_harrier ->> 'production_start_month' <> '8'
     or v_before_harrier ->> 'production_end_year' is not null
     or v_before_harrier ->> 'fuel_type' is not null or v_before_harrier ->> 'fuel_category' is not null
     or v_before_harrier ->> 'engine_type' is not null or v_before_harrier ->> 'drivetrain' is not null
     or v_before_harrier ->> 'powertrain' is not null
     or v_before_harrier ->> 'added_from_manual_id' <> v_harrier_book::text
     or v_before_harrier ->> 'merged_into_id' is not null then
    raise exception 'the bare Harrier Hybrid car (b6ba0b9d) is not the row read on 1 Dec: %', v_before_harrier;
  end if;

  -- The other books and cars of these four vehicles, by id, before anything is changed: they must all come out unchanged.
  select md5(coalesce(string_agg(to_jsonb(m)::text, '|' order by m.id), '')) into v_books_other_md5
  from public.maintenance_manual m
  where lower(btrim(m.make)) = 'toyota'
    and m.model in ('Camry', 'Camry Hybrid', 'Corolla Axio', 'Corolla Axio Hybrid', 'Corolla Fielder',
                    'Corolla Fielder Hybrid', 'Harrier', 'Harrier Hybrid')
    and not (m.id = any(v_books));
  select md5(coalesce(string_agg(to_jsonb(c)::text, '|' order by c.id), '')) into v_cars_other_md5
  from public.vehicle_catalog c
  where lower(btrim(c.make)) = 'toyota'
    and c.model in ('Camry', 'Corolla Axio', 'Corolla Fielder', 'Harrier', 'Harrier Hybrid')
    and not (c.id = any(v_cars));

  ------------------------------------------------------------------ 1. the family a printed code makes (resolve_vehicle_catalog_links' own rule)
  insert into public.vehicle_platform (id, code, label, maker)
  values (v_fam_mhu38w, 'MHU38W', 'Toyota · MHU38W', 'Toyota');
  select to_jsonb(p) into v_row from public.vehicle_platform p where p.id = v_fam_mhu38w;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_44_harrier_family_created', 'vehicle_platform', v_fam_mhu38w::text, null,
          v_row || jsonb_build_object('reason',
            'BU-ENG-44: the Harrier Hybrid book''s 車両仕様 table prints 型式 MHU38W (PDF p. 516, printed p. 514), so the car takes the family the create route makes for a printed code, not "HARRIER HYBRID"'));

  ------------------------------------------------------------------ 2. Camry AVV50 market JP from its own book
  update public.vehicle_catalog
  set market = 'JP', market_source = 'manual', market_evidence = v_ev_camry, market_set_at = now(), updated_at = now()
  where id = v_camry_car;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_44_camry_market', 'vehicle_catalog', c.id::text, v_before,
         to_jsonb(c) || jsonb_build_object('reason',
           'BU-ENG-44: the book''s own 車両仕様 table prints AVV50 2AR-FXE FF in the Japanese-market Camry Hybrid manual (PDF p. 344, printed p. 342)')
  from public.vehicle_catalog c where c.id = v_camry_car;

  ------------------------------------------------------------------ 3. the bare Harrier car becomes the car the table prints
  update public.vehicle_catalog
  set model = 'Harrier', chassis_code = 'MHU38W', platform_id = v_fam_mhu38w,
      engine_displacement_cc = 3310, engine_displacement_l = 3.3,
      fuel_type = 'Hybrid(petrol)', fuel_category = 'Hybrid', engine_type = 'Hybrid',
      drivetrain = '4WD', updated_at = now()
  where id = v_harrier_car;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_44_harrier_car', 'vehicle_catalog', c.id::text, v_before_harrier,
         to_jsonb(c) || jsonb_build_object('reason',
           'BU-ENG-44: the book''s own 車両仕様 table prints ハリアー ハイブリッド MHU38W 3MZ-FE（3.3Lガソリン） 1JM/2FM 4WD（4輪駆動） (PDF p. 516, printed p. 514); model, chassis, drive, fuel/powertrain words and family are the catalogue''s/the table''s own, the build start 2010-08 is the first edition the book prints, added_from_manual_id kept')
  from public.vehicle_catalog c where c.id = v_harrier_car;

  ------------------------------------------------------------------ 4. every book: the name its cover prints, its powertrain, the 型式 codes its table prints
  select jsonb_agg(to_jsonb(m)) into v_before from public.maintenance_manual m where m.id = any(v_books);

  -- The four Camry Hybrid books: cover CAMRY HYBRID / back page カムリハイブリッド, table AVV50 2AR-FXE, hev.
  update public.maintenance_manual
  set models = array['Camry Hybrid', 'Camry'], model_codes = array['AVV50'], powertrain = 'hev', updated_at = now()
  where id = any(v_camry);
  -- Corolla Axio Hybrid: cover COROLLA AXIO HYBRID / back page カローラアクシオハイブリッド, table NKE165 1NZ-FXE, hev.
  update public.maintenance_manual
  set models = array['Corolla Axio Hybrid', 'Corolla Axio'], model_codes = array['NKE165'], powertrain = 'hev', updated_at = now()
  where id = v_axio;
  -- Corolla Fielder Hybrid: cover COROLLA FIELDER HYBRID / back page カローラフィールダーハイブリッド, table NKE165G 1NZ-FXE, hev.
  update public.maintenance_manual
  set models = array['Corolla Fielder Hybrid', 'Corolla Fielder'], model_codes = array['NKE165G'], powertrain = 'hev', updated_at = now()
  where id = v_fielder;
  -- Harrier Hybrid: cover HARRIER HYBRID / back page ハリアーハイブリッド, table MHU38W 3MZ-FE 4WD, hev; the family its code makes.
  update public.maintenance_manual
  set models = array['Harrier Hybrid', 'Harrier'], model_codes = array['MHU38W'], powertrain = 'hev',
      platform_id = v_fam_mhu38w, updated_at = now()
  where id = v_harrier_book;

  for v_row in select jsonb_array_elements(v_before) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    select null, 'bu_eng_44_book_names_and_codes', 'maintenance_manual', m.id::text, v_row, to_jsonb(m)
    from public.maintenance_manual m where m.id::text = v_row ->> 'id';
  end loop;

  ------------------------------------------------------------------ 5. queue the four cars for the car-match worker
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c where c.id = any(v_cars)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_44_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', cardinality(v_cars),
            'reason', 'BU-ENG-44: the Camry AVV50 car (now JP), the Corolla Axio NKE165 and Corolla Fielder NKE165G cars, and the Harrier MHU38W car'));

  ------------------------------------------------------------------ 6. after-check: the state this file set out to make
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_camry_car and c.market = 'JP' and c.market_source = 'manual' and c.market_evidence is not null
    and c.powertrain = 'hev';
  if v_n <> 1 then
    raise exception 'after the fix Camry AVV50 is not JP with the book''s page. Rolled back.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_harrier_car and c.model = 'Harrier' and c.chassis_code = 'MHU38W' and c.platform_id = v_fam_mhu38w
    and c.engine_code = '3MZ-FE' and c.engine_family_id = v_eng_3mz and c.drivetrain = '4WD'
    and c.fuel_type = 'Hybrid(petrol)' and c.fuel_category = 'Hybrid' and c.engine_type = 'Hybrid'
    and c.fuel = 'petrol' and c.powertrain = 'hev'
    and c.production_start_year = 2010 and c.production_start_month = 8
    and c.production_end_year is null and c.production_end_month is null
    and c.market = 'JP' and c.market_source = 'manual' and c.market_evidence is not null
    and c.added_from_manual_id = v_harrier_book and c.merged_into_id is null;
  if v_n <> 1 then
    raise exception 'after the fix the Harrier car is not the MHU38W 4WD hybrid car the table prints. Rolled back.';
  end if;
  select count(*) into v_n from public.vehicle_platform p
  where p.id = v_fam_mhu38w and p.code = 'MHU38W' and p.label = 'Toyota · MHU38W' and p.maker = 'Toyota'
    and p.parent_id is null;
  if v_n <> 1 then
    raise exception 'after the fix the MHU38W family is not the one the create route makes. Rolled back.';
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id = any(v_camry) and m.models = array['Camry Hybrid', 'Camry'] and m.model_codes = array['AVV50']
    and m.powertrain = 'hev';
  if v_n <> 4 then
    raise exception 'after the fix % of the four Camry Hybrid books carry both names, AVV50 and hev, not four. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where (m.id = v_axio and m.models = array['Corolla Axio Hybrid', 'Corolla Axio']
          and m.model_codes = array['NKE165'] and m.powertrain = 'hev')
     or (m.id = v_fielder and m.models = array['Corolla Fielder Hybrid', 'Corolla Fielder']
          and m.model_codes = array['NKE165G'] and m.powertrain = 'hev');
  if v_n <> 2 then
    raise exception 'after the fix the Corolla Axio / Fielder Hybrid books are not the rows this file set. Rolled back.';
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id = v_harrier_book and m.models = array['Harrier Hybrid', 'Harrier'] and m.model_codes = array['MHU38W']
    and m.powertrain = 'hev' and m.platform_id = v_fam_mhu38w;
  if v_n <> 1 then
    raise exception 'after the fix the Harrier Hybrid book does not carry both names, MHU38W and its own family. Rolled back.';
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r where r.manual_id = any(v_books) and r.status = 'active';
  if v_n <> 0 then
    raise exception 'after the fix % value(s) are approved: nothing is approved by this file. Rolled back.', v_n;
  end if;
  -- No other book or car of these four vehicles changed, by id.
  select count(*) into v_n from (
    select md5(coalesce(string_agg(to_jsonb(m)::text, '|' order by m.id), '')) as h
    from public.maintenance_manual m
    where lower(btrim(m.make)) = 'toyota'
      and m.model in ('Camry', 'Camry Hybrid', 'Corolla Axio', 'Corolla Axio Hybrid', 'Corolla Fielder',
                      'Corolla Fielder Hybrid', 'Harrier', 'Harrier Hybrid')
      and not (m.id = any(v_books))
  ) x where x.h = v_books_other_md5;
  if v_n <> 1 then
    raise exception 'another book of these vehicles changed during the paste. Rolled back.';
  end if;
  select count(*) into v_n from (
    select md5(coalesce(string_agg(to_jsonb(c)::text, '|' order by c.id), '')) as h
    from public.vehicle_catalog c
    where lower(btrim(c.make)) = 'toyota'
      and c.model in ('Camry', 'Corolla Axio', 'Corolla Fielder', 'Harrier', 'Harrier Hybrid')
      and not (c.id = any(v_cars))
  ) x where x.h = v_cars_other_md5;
  if v_n <> 1 then
    raise exception 'another car of these vehicles changed during the paste. Rolled back.';
  end if;
  select count(*) into v_n from public.maintenance_manual_car_match q where q.vehicle_catalog_id = any(v_cars);
  if v_n <> cardinality(v_cars) then
    raise exception 'after the fix % of the % cars are queued for the worker. Rolled back.', v_n, cardinality(v_cars);
  end if;
end $do$;

-- The report the owner reads after pasting.
-- 1. The seven books: the names they answer to, the 型式 codes they print, their powertrain and family.
select m.model, m.year_from, m.month_from, coalesce(array_to_string(m.models, ' + '), '—') as names,
       array_to_string(m.model_codes, ', ') as printed_codes, m.powertrain,
       p.code as family_code, p.label as family_label,
       (select count(*) from public.maintenance_manual_spec_row r where r.manual_id = m.id) as values_in_book,
       (select count(*) from public.maintenance_manual_spec_row r where r.manual_id = m.id and r.status = 'active') as approved
from public.maintenance_manual m
left join public.vehicle_platform p on p.id = m.platform_id
where m.id in ('d9cb0997-5869-4541-9006-d9b0728f3eeb', '081a2355-a5a3-4558-a178-58be701e01c4',
               '4b4ed1c2-f2c3-4b02-9afd-73f14f2746e8', '23ac05a6-45ff-468f-a69f-211ec2aac43b',
               'e7d2292b-2570-418b-8a00-87e1e0361ff2', '1241fecf-ff0e-44ee-877a-be27d2218da2',
               'b9aa6ee9-3d19-48d9-b4bc-feff447acacd')
order by m.model, m.year_from, m.month_from;

-- 2. The cars of the four vehicles now: the chassis code, engine, drive, powertrain and market.
select c.model, c.chassis_code, c.engine_code, c.drivetrain, c.powertrain,
       c.fuel_type, c.body_type, c.market,
       c.production_start_year as start_year, c.production_start_month as start_month,
       c.production_end_year as end_year, c.production_end_month as end_month,
       c.added_from_manual_id is not null as from_a_book
from public.vehicle_catalog c
where c.make = 'Toyota' and c.model in ('Camry', 'Corolla Axio', 'Corolla Fielder', 'Harrier')
  and c.merged_into_id is null
order by c.model, c.chassis_code, c.engine_code;

-- 3. The queue the worker empties within a minute (this paste queues only its own four cars; the after-checks above
--    count those four, never the whole queue, which need not be empty).
select count(*) as cars_in_the_queue from public.maintenance_manual_car_match;

-- 4. What this paste changed, one row per change.
select action, count(*) from public.dominion_audit_log where action like 'bu_eng_44%' group by action order by action;

commit;

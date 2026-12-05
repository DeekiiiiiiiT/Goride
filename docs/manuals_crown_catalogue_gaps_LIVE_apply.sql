-- ============================================================================
-- BU-ENG-42 — the Crown books' own 車両仕様 tables add the cars the catalogue was missing, and correct the cars it had
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, no function change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 1 Dec 2026 ~03:50–04:30 UTC; every fact below is guarded before anything changes):
--   * 31 Crown books, all model 'Crown' / 'Crown Hybrid' / 'Crown Estate', market JP, status waiting_check:
--       23 'Crown' + 2 'Crown Hybrid' + 6 'Crown Estate'; 918 values, ALL draft, ZERO approved (status 'active').
--   * 14 Crown / Crown Estate cars. The five the books print FR are recorded '2WD':
--       GRS210 ab25d011 (4GR-FSE, 2012-12…2015-09), ARS210 d4711fd7 (8AR-FTS, 2015-10…2018-05),
--       AZSH20 6319b38e (A25A-FXS, 2018-06…2022-06), GWS224 1f7f0af6 (8GR-FXS, 2018-06…2022-06),
--       AWS210 0d2c29ff (2AR-FSE, 2013-01…2018-05).  ARS220 49649843 and AZSH32 36ca7f14 are already FR.
--   * ARS220 49649843 (8AR-FTS, FR, from book 384a5de9): transmission NULL, engine_type NULL.
--   * No car, and no family, carries GRS211 / GRS214 / AZSH21 / AWS211.
--   * The three ARS220 books 384a5de9 (2018-06), 80c8fd1a (2018-11), 0ecc9609 (2020-04) carry
--     model_codes ["ARS220","AC100V"]; the fourth, 3089b2d7 (2020-11), carries ["ARS220"] only.
--   * The two 'Crown Hybrid' books 52024865 (2013-01) and 1271ed55 (2013-09) are on the AWS210 family ee575a11,
--     powertrain hev, engine 2AR-FSE, model 'Crown Hybrid', models NULL.
--
-- WHAT THE BOOKS PRINT (read with pdf.js + apps/admin/public/pdfjs-cmaps, page text and the table's own cell
-- coordinates; each page below is the book's 車両仕様 / 仕様一覧 page as the PDF numbers it):
--
--   crown_201212.pdf  p.394 (printed p.392) — 車両仕様 名称 型式 エンジン 駆動方式
--       クラウン  GRS210  4GR-FSE（2.5L ガソリン）  FR（後輪駆動）
--                 GRS211                          4WD（4 輪駆動）      ← the エンジン cell spans GRS210 and GRS211
--                 GRS214  2GR-FSE（3.5L ガソリン）  FR（後輪駆動）
--     The same three rows print on p.394 of crown_201309, p.398 of crown_201407, p.434 of crown_201510 and p.454 of
--     crown_201608.
--   crown_201510.pdf p.434, crown_201608.pdf p.454 — the same table plus `ARS210 8AR-FTS（2.0L ガソリン） FR（後輪駆動）`.
--   crown_hybrid_201407.pdf p.426 (printed p.424) — 名称 型式 エンジン 電動機型式 駆動方式
--       クラウン  AWS210  2AR-FSE（2.5L ガソリン） 1KM  FR（後輪駆動）
--                 AWS211                          4WD（4 輪駆動）      ← エンジン and 電動機 cells span both rows
--     The same rows print on p.436 of crown_hybrid_201510 and p.454 of crown_hybrid_201608.
--   crown_hybrid_201806.pdf p.668 (printed p.666) — 名称 型式 エンジン 電動機型式 駆動方式
--       クラウン  AZSH20  A25A-FXS（2.5L ガソリン） 1KM  FR（後輪駆動）
--                 AZSH21                          4WD（4 輪駆動）
--                 GWS224  8GR-FXS（3.5L ガソリン） 2NM  FR（後輪駆動）
--     The same rows print on p.668 of crown_hybrid_201811, p.668 of crown_hybrid_201901, p.670 of
--     crown_hybrid_202004 and p.646 of crown_hybrid_202103.
--   crown_201806.pdf p.603 (printed p.601) — `クラウン ARS220 8AR-FTS（2.0L ガソリン） FR（後輪駆動）`; p.601 (printed
--     p.599) — ラジエーター `エンジン 8.5 / インタークーラー 3.4`, and `オートマチックトランスミッション トヨタ純正
--     オートフルード WS 8.65`; p.209 (printed p.207) — `オートマチックトランスミッション … M1 から M8 の中で選択したギヤ段`;
--     p.197 — `■ ターボ装置の故障を防ぐために`. So ARS220 is an 8-speed automatic turbo car.
--   crown_201806.pdf p.476 (printed p.474) — the outlet: `AC100V で最大消費電力 100W 以下の電気製品を使うときの電源と
--     してお使いください` (アクセサリーコンセント). The three books' AC100V did NOT come from a specifications table: the
--     books' own index page (p.636, printed p.634) prints `車両型式 601`, `車両仕様（スペック） 596` and
--     `AC100V .................................473`, so the reader's page picker took it for a specifications page and its
--     outlet entry became a 型式 code. bookCar.ts now rejects a token that is only a voltage (item 5's code change).
--   crown_hybrid_201212.pdf p.424 (printed p.422) and crown_hybrid_201309.pdf p.424 — 名称 cell `クラウン / ハイブリッド`,
--     and the book's own prose calls the car クラウンハイブリッド (`クラウンハイブリッドのハイブリッドシステムは…`, p.60;
--     `クラウンハイブリッド純正品以外…`, p.43; `クラウンハイブリッド専用品`, p.300), so the car's own name is kept and the
--     book becomes a badge twin of the catalogue's `Crown`, exactly as BU-ENG-32's `models` list does.
--
-- WHAT IT DOES (the five causes of BU-ENG-42, and one date the same tables prove):
--   1. Four families are created exactly as resolve_vehicle_catalog_links makes a printed code's family (code, label,
--      maker Toyota, no parent), and the four cars the tables print are created from the catalogue's own words:
--        GRS211  4GR-FSE  4WD  6AT  2012-12…2018-05   (the book prints FR 車 5.9/6.3 and 4WD 車 6.0/6.4 engine oil;
--                                                       the 4GR-FSE car's shift range is S1–S6, `S1 から S6`, p.156)
--        GRS214  2GR-FSE  FR   8AT  2012-12…2018-05   (the 2GR-FSE car's ranges are D1–D8 / M1–M8, p.155 and p.157)
--        AZSH21  A25A-FXS 4WD  eCVT 2018-06…2022-06   (the same hybrid powertrain AWS210/AZSH20 already carry)
--        AWS211  2AR-FSE  4WD  eCVT 2014-07…2018-05
--      Engine family, displacement, fuel words and the gearbox word are the catalogue's data of the same engine /
--      powertrain (as BU-ENG-39 did); the body is NOT copied (no Crown 車両仕様 table prints 車両形式) and stays empty.
--      Start = the first edition that prints the code, end = the last edition's own model-year run.
--   2. The five cars the tables print 後輪駆動（FR） are recorded 'FR' — the catalogue's own word for a rear-drive car
--      (ARS220 and AZSH32 already use it). A bare '2WD' remark still ticks an FR car (BU-ENG-36's rule), so nothing
--      that ticks today stops ticking; a 'Rear differential' figure can now tick them (BU-ENG-38's rule).
--   3. GRS210's run becomes 2012-12…2018-05: the 2016-02 (p.434) and 2016-08 (p.454) books print GRS210, which the
--      catalogue's 2015-09 end contradicted. Without it the two books' 4GR-FSE figures ask for an FR car that exists.
--   4. ARS220 gets its book's gearbox (8AT) and the turbo word its intercooler proves, so `Automatic transmission`
--      (3 values) and `Intercooler` (4 values) tick it.
--   5. The three ARS220 books lose AC100V; the two Crown Hybrid books get models ['Crown Hybrid','Crown'], so their
--      values tick the same AWS210 car the other three AWS210 books tick.
--   6. The ten changed/new cars are queued for the car-match worker, which re-places the books' waiting values.
-- Nothing is approved, and no value's cars are written by this file: the worker does that within a minute.
--
-- Order (owner): deploy the maintenance-manual-worker FIRST (the BU-ENG-42 placement rule), then paste this file.
-- The families are NOT added to any book's extra_platform_ids: the gate already covers the new cars by their own
-- 型式 code (mm_manual_covers_car / gateCovers), and the worker's scope is the book's make + model, not its families.
--
-- A failed guard rolls the whole paste back.
-- ============================================================================

begin;

do $do$
declare
  -- The live rows this file guards, read 1 Dec 2026.
  v_grs210 uuid := 'ab25d011-4b8f-4124-98b0-d471381b5a9c';
  v_ars210 uuid := 'd4711fd7-8504-4639-8f4f-ceb62012fd04';
  v_azsh20 uuid := '6319b38e-55cf-496a-bc22-dafffeb3efd3';
  v_gws224 uuid := '1f7f0af6-2143-4057-8a1a-689a9e133584';
  v_aws210 uuid := '0d2c29ff-5e56-4b0b-b3d0-35530a3c4be2';
  v_ars220 uuid := '49649843-fb17-4e6b-a8a7-ad0eb748db76';

  v_book_grs uuid := '1102a94b-79d0-4a12-85d7-09ad20ccb3d7';   -- crown_201212.pdf
  v_book_azsh uuid := 'bd7421f7-b15f-4efb-9487-be52ebf18dfd';  -- crown_hybrid_201806.pdf
  v_book_aws uuid := '5940e565-e681-4a4f-bf63-2412dd32cbf3';   -- crown_hybrid_201407.pdf

  v_book_ars220_a uuid := '384a5de9-fba8-4a8e-9370-31c2e6925c72';  -- crown_201806.pdf
  v_book_ars220_b uuid := '80c8fd1a-08c5-4637-946c-fd8f36824820';  -- crown_201811.pdf
  v_book_ars220_c uuid := '0ecc9609-c758-470c-8246-0e9d7959689d';  -- crown_202004.pdf
  v_book_hybrid_a uuid := '52024865-5028-4592-87e3-155b7201e6c9';  -- crown_hybrid_201212.pdf
  v_book_hybrid_b uuid := '1271ed55-f2b2-47f0-aa1b-8ec228805282';  -- crown_hybrid_201309.pdf

  v_eng_4gr uuid := '5f796ae5-9c1e-4c33-87aa-3d03e48a5586';
  v_eng_2gr uuid := '8fc788b9-0940-4433-894e-cec7e6b6ac38';
  v_eng_a25a uuid := '3e1d9e28-7011-49af-95ab-191cb2a467cf';
  v_eng_2ar uuid := '5f006698-cdda-4ebb-842a-7d69a0d33173';

  v_fam_grs211 uuid := gen_random_uuid();
  v_fam_grs214 uuid := gen_random_uuid();
  v_fam_azsh21 uuid := gen_random_uuid();
  v_fam_aws211 uuid := gen_random_uuid();

  v_car_grs211 uuid := gen_random_uuid();
  v_car_grs214 uuid := gen_random_uuid();
  v_car_azsh21 uuid := gen_random_uuid();
  v_car_aws211 uuid := gen_random_uuid();

  v_cars uuid[];

  v_ev_grs text := '車両仕様 名称 型式 エンジン 駆動方式 — クラウン GRS210 4GR-FSE（2.5L ガソリン） FR（後輪駆動） / GRS211 4WD（4 輪駆動） / GRS214 2GR-FSE（3.5L ガソリン） FR（後輪駆動）, printed in "Toyota Crown 2012" owner''s manual, PDF p. 394 (printed p. 392); the 2013 (p. 394), 2014 (p. 398), 2015-10 (p. 434) and 2016 (p. 454) books print the same rows';
  v_ev_azsh text := '車両仕様 名称 型式 エンジン 電動機型式 駆動方式 — クラウン AZSH20 A25A-FXS（2.5L ガソリン） 1KM FR（後輪駆動） / AZSH21 4WD（4 輪駆動） / GWS224 8GR-FXS（3.5L ガソリン） 2NM FR（後輪駆動）, printed in "Toyota Crown 2018" owner''s manual, PDF p. 668 (printed p. 666); the 2018-11 (p. 668), 2019 (p. 668), 2020-04 (p. 670) and 2020-11 (p. 646) books print the same rows';
  v_ev_aws text := '車両仕様 名称 型式 エンジン 電動機型式 駆動方式 — クラウン AWS210 2AR-FSE（2.5L ガソリン） 1KM FR（後輪駆動） / AWS211 4WD（4 輪駆動）, printed in "Toyota Crown 2014" owner''s manual, PDF p. 426 (printed p. 424); the 2015-10 (p. 436) and 2016 (p. 454) books print the same rows';

  v_row jsonb;
  v_before jsonb;
  v_before_ars220 jsonb;
  v_n integer;
begin
  ------------------------------------------------------------------ guards: the exact live state read above
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_42%';
  if v_n > 0 then
    raise exception 'BU-ENG-42 audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;

  select count(*) into v_n from public.vehicle_platform where upper(code) in ('GRS211', 'GRS214', 'AZSH21', 'AWS211');
  if v_n <> 0 then
    raise exception 'a family with code GRS211 / GRS214 / AZSH21 / AWS211 already exists: this paste looks already applied, or the catalogue changed. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog where upper(coalesce(chassis_code, '')) in ('GRS211', 'GRS214', 'AZSH21', 'AWS211');
  if v_n <> 0 then
    raise exception 'a car with chassis GRS211 / GRS214 / AZSH21 / AWS211 already exists: this paste looks already applied, or the catalogue changed. Nothing changed.';
  end if;

  -- The five cars whose drive the book proves, in the exact state read.
  select count(*) into v_n from public.vehicle_catalog c
  where c.id in (v_grs210, v_ars210, v_azsh20, v_gws224, v_aws210)
    and c.model = 'Crown' and c.make = 'Toyota' and c.drivetrain = '2WD' and c.market = 'JP' and c.merged_into_id is null;
  if v_n <> 5 then
    raise exception 'the five Crown cars the books print FR are not the rows read on 1 Dec (Crown / Toyota / 2WD / JP): % are. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_grs210 and c.chassis_code = 'GRS210' and c.engine_code = '4GR-FSE' and c.transmission = '6AT'
    and c.production_start_year = 2012 and c.production_start_month = 12
    and c.production_end_year = 2015 and c.production_end_month = 9;
  if v_n <> 1 then
    raise exception 'GRS210 (ab25d011) is not the 2012-12…2015-09 / 4GR-FSE / 6AT car this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_ars210 and c.chassis_code = 'ARS210' and c.engine_code = '8AR-FTS' and c.transmission = '8AT';
  if v_n <> 1 then
    raise exception 'ARS210 (d4711fd7) is not the 8AR-FTS / 8AT car this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_azsh20 and c.chassis_code = 'AZSH20' and c.engine_code = 'A25A-FXS' and c.powertrain = 'hev';
  if v_n <> 1 then
    raise exception 'AZSH20 (6319b38e) is not the A25A-FXS hybrid car this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_gws224 and c.chassis_code = 'GWS224' and c.engine_code = '8GR-FXS' and c.powertrain = 'hev';
  if v_n <> 1 then
    raise exception 'GWS224 (1f7f0af6) is not the 8GR-FXS hybrid car this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_aws210 and c.chassis_code = 'AWS210' and c.engine_code = '2AR-FSE' and c.powertrain = 'hev';
  if v_n <> 1 then
    raise exception 'AWS210 (0d2c29ff) is not the 2AR-FSE hybrid car this file guards. Nothing changed.';
  end if;

  -- ARS220: FR, no gearbox and no engine word on record.
  select to_jsonb(c) into v_before_ars220 from public.vehicle_catalog c where c.id = v_ars220;
  if v_before_ars220 is null or v_before_ars220 ->> 'chassis_code' <> 'ARS220' or v_before_ars220 ->> 'engine_code' <> '8AR-FTS'
     or v_before_ars220 ->> 'drivetrain' <> 'FR' or v_before_ars220 ->> 'transmission' is not null
     or v_before_ars220 ->> 'engine_type' is not null or v_before_ars220 ->> 'powertrain' <> 'ice'
     or v_before_ars220 ->> 'market' <> 'JP' or v_before_ars220 ->> 'merged_into_id' is not null then
    raise exception 'ARS220 (49649843) is not the FR / 8AR-FTS / no-gearbox row read on 1 Dec: %', v_before_ars220;
  end if;

  -- The three ARS220 books and the two Crown Hybrid books, exactly as read.
  select count(*) into v_n from public.maintenance_manual m
  where m.id in (v_book_ars220_a, v_book_ars220_b, v_book_ars220_c)
    and m.model = 'Crown' and m.market = 'JP' and m.status = 'waiting_check'
    and m.model_codes = array['ARS220', 'AC100V'] and m.engine_codes = array['8AR-FTS'] and m.powertrain = 'ice'
    and m.platform_id = '1581d622-6422-401d-8968-5a4aedd010b7';
  if v_n <> 3 then
    raise exception 'the three ARS220 books are not the rows read on 1 Dec (model_codes ["ARS220","AC100V"], 8AR-FTS, ice): % are. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id in (v_book_hybrid_a, v_book_hybrid_b)
    and m.model = 'Crown Hybrid' and m.models is null and m.market = 'JP' and m.status = 'waiting_check'
    and m.model_codes = array['AWS210'] and m.engine_codes = array['2AR-FSE'] and m.powertrain = 'hev'
    and m.platform_id = 'ee575a11-c374-4255-820f-2e1b749fe565';
  if v_n <> 2 then
    raise exception 'the two Crown Hybrid books are not the rows read on 1 Dec (model "Crown Hybrid", models NULL, AWS210, hev): % are. Nothing changed.', v_n;
  end if;

  -- The engine families the new cars take, by code.
  select count(*) into v_n from public.engine_family where id = v_eng_4gr and upper(code) = '4GR-FSE';
  if v_n <> 1 then raise exception 'the 4GR-FSE engine family (5f796ae5) is not there. Nothing changed.'; end if;
  select count(*) into v_n from public.engine_family where id = v_eng_2gr and upper(code) = '2GR-FSE';
  if v_n <> 1 then raise exception 'the 2GR-FSE engine family (8fc788b9) is not there. Nothing changed.'; end if;
  select count(*) into v_n from public.engine_family where id = v_eng_a25a and upper(code) = 'A25A-FXS';
  if v_n <> 1 then raise exception 'the A25A-FXS engine family (3e1d9e28) is not there. Nothing changed.'; end if;
  select count(*) into v_n from public.engine_family where id = v_eng_2ar and upper(code) = '2AR-FSE';
  if v_n <> 1 then raise exception 'the 2AR-FSE engine family (5f006698) is not there. Nothing changed.'; end if;

  -- The three books the new cars are filed from exist with the codes they print.
  select count(*) into v_n from public.maintenance_manual m where m.id = v_book_grs and m.model = 'Crown' and m.model_codes = array['GRS210', 'GRS211', 'GRS214'];
  if v_n <> 1 then raise exception 'the GRS books'' first edition (1102a94b) does not print GRS210, GRS211, GRS214. Nothing changed.'; end if;
  select count(*) into v_n from public.maintenance_manual m where m.id = v_book_azsh and m.model = 'Crown' and m.model_codes = array['AZSH20', 'AZSH21', 'GWS224'];
  if v_n <> 1 then raise exception 'the AZSH books'' first edition (bd7421f7) does not print AZSH20, AZSH21, GWS224. Nothing changed.'; end if;
  select count(*) into v_n from public.maintenance_manual m where m.id = v_book_aws and m.model = 'Crown' and m.model_codes = array['AWS210', 'AWS211'];
  if v_n <> 1 then raise exception 'the AWS books'' first edition (5940e565) does not print AWS210, AWS211. Nothing changed.'; end if;

  -- Nothing in these books is approved: this file never runs over approved values.
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.model in ('Crown', 'Crown Hybrid', 'Crown Estate') and r.status = 'active';
  if v_n <> 0 then
    raise exception '% value(s) of the 31 Crown books are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  v_cars := array[v_grs210, v_ars210, v_azsh20, v_gws224, v_aws210, v_ars220, v_car_grs211, v_car_grs214, v_car_azsh21, v_car_aws211];

  ------------------------------------------------------------------ 1. the four families a printed code makes
  insert into public.vehicle_platform (id, code, label, maker)
  values (v_fam_grs211, 'GRS211', 'Toyota · GRS211', 'Toyota'),
         (v_fam_grs214, 'GRS214', 'Toyota · GRS214', 'Toyota'),
         (v_fam_azsh21, 'AZSH21', 'Toyota · AZSH21', 'Toyota'),
         (v_fam_aws211, 'AWS211', 'Toyota · AWS211', 'Toyota');

  for v_row in select to_jsonb(p) from public.vehicle_platform p
               where p.id in (v_fam_grs211, v_fam_grs214, v_fam_azsh21, v_fam_aws211) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_42_family_created', 'vehicle_platform', v_row ->> 'id', null, v_row);
  end loop;

  ------------------------------------------------------------------ 2. the four cars the tables print
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel_type, fuel_category, engine_type, drivetrain, transmission, body_type, vehicle_class,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, added_from_manual_id,
    source, status, created_at, updated_at
  ) values
  -- 4GR-FSE 2.5 L, 4WD, 6AT: the 4GR-FSE car's shift range is S1–S6 (crown_201212.pdf p.156).
  (v_car_grs211, 'Toyota', 'Crown', 'GRS211', '4GR-FSE', v_eng_4gr, 2499, 2.5,
   'Petrol', 'Gas', null, '4WD', '6AT', null, 'car',
   2012, 12::smallint, 2018, 5::smallint, v_fam_grs211, 'JP', 'manual', v_ev_grs, v_book_grs,
   'manual', 'active', now(), now()),
  -- 2GR-FSE 3.5 L, FR, 8AT: the 2GR-FSE car's ranges are D1–D8 and M1–M8 (crown_201212.pdf p.155 and p.157).
  (v_car_grs214, 'Toyota', 'Crown', 'GRS214', '2GR-FSE', v_eng_2gr, 3456, 3.5,
   'Petrol', 'Gas', null, 'FR', '8AT', null, 'car',
   2012, 12::smallint, 2018, 5::smallint, v_fam_grs214, 'JP', 'manual', v_ev_grs, v_book_grs,
   'manual', 'active', now(), now()),
  -- A25A-FXS 2.5 L hybrid, 4WD: the powertrain the catalogue's AZSH20 already records (eCVT), the book prints 1KM.
  (v_car_azsh21, 'Toyota', 'Crown', 'AZSH21', 'A25A-FXS', v_eng_a25a, 2487, 2.5,
   'Hybrid(petrol)', 'Hybrid', 'Hybrid', '4WD', 'eCVT', null, 'car',
   2018, 6::smallint, 2022, 6::smallint, v_fam_azsh21, 'JP', 'manual', v_ev_azsh, v_book_azsh,
   'manual', 'active', now(), now()),
  -- 2AR-FSE 2.5 L hybrid, 4WD: the powertrain the catalogue's AWS210 already records (eCVT), the book prints 1KM.
  (v_car_aws211, 'Toyota', 'Crown', 'AWS211', '2AR-FSE', v_eng_2ar, 2494, 2.5,
   'Hybrid(petrol)', 'Hybrid', 'Hybrid', '4WD', 'eCVT', null, 'car',
   2014, 7::smallint, 2018, 5::smallint, v_fam_aws211, 'JP', 'manual', v_ev_aws, v_book_aws,
   'manual', 'active', now(), now());

  for v_row in select to_jsonb(c) from public.vehicle_catalog c
               where c.id in (v_car_grs211, v_car_grs214, v_car_azsh21, v_car_aws211) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_42_car_created', 'vehicle_catalog', v_row ->> 'id', null, v_row);
  end loop;

  ------------------------------------------------------------------ 3. the five cars the books print FR
  select jsonb_object_agg(c.id::text, to_jsonb(c)) into v_before
  from public.vehicle_catalog c
  where c.id in (v_grs210, v_ars210, v_azsh20, v_gws224, v_aws210);

  update public.vehicle_catalog
  set drivetrain = 'FR', updated_at = now()
  where id in (v_grs210, v_ars210, v_azsh20, v_gws224, v_aws210);

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_42_drive_fr', 'vehicle_catalog', c.id::text, v_before -> c.id::text,
         to_jsonb(c) || jsonb_build_object('reason',
           'BU-ENG-42: the book''s own 車両仕様 table prints FR（後輪駆動） for this car — see the paste''s header for its page')
  from public.vehicle_catalog c where c.id in (v_grs210, v_ars210, v_azsh20, v_gws224, v_aws210);

  ------------------------------------------------------------------ 4. GRS210's run: the 2016 books print it
  select to_jsonb(c) into v_before from public.vehicle_catalog c where c.id = v_grs210;
  update public.vehicle_catalog
  set production_end_year = 2018, production_end_month = 5, updated_at = now()
  where id = v_grs210;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_42_grs210_run', 'vehicle_catalog', c.id::text, v_before,
         to_jsonb(c) || jsonb_build_object('reason',
           'BU-ENG-42: GRS210 is printed in the 2016-02 (PDF p. 434) and 2016-08 (p. 454) books, whose own run ends 2018-05; the catalogue''s 2015-09 end contradicted them')
  from public.vehicle_catalog c where c.id = v_grs210;

  ------------------------------------------------------------------ 5. ARS220: its book's 8-speed automatic and its intercooler's turbo
  update public.vehicle_catalog
  set transmission = '8AT', engine_type = 'Turbo', updated_at = now()
  where id = v_ars220;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_42_ars220_gearbox_and_turbo', 'vehicle_catalog', c.id::text, v_before_ars220,
         to_jsonb(c) || jsonb_build_object('reason',
           'BU-ENG-42: crown_201806.pdf p.209 (printed p.207) prints オートマチックトランスミッション with M1 から M8, and p.601 prints インタークーラー 3.4 / p.197 ターボ装置')
  from public.vehicle_catalog c where c.id = v_ars220;

  ------------------------------------------------------------------ 6. the three ARS220 books lose the outlet's label; the two Crown Hybrid books get both names
  select jsonb_agg(to_jsonb(m)) into v_before from public.maintenance_manual m
  where m.id in (v_book_ars220_a, v_book_ars220_b, v_book_ars220_c, v_book_hybrid_a, v_book_hybrid_b);

  update public.maintenance_manual
  set model_codes = array['ARS220'], updated_at = now()
  where id in (v_book_ars220_a, v_book_ars220_b, v_book_ars220_c);

  update public.maintenance_manual
  set models = array['Crown Hybrid', 'Crown'], updated_at = now()
  where id in (v_book_hybrid_a, v_book_hybrid_b);

  for v_row in select jsonb_array_elements(v_before) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    select null, 'bu_eng_42_book_codes_and_badges', 'maintenance_manual', m.id::text,
           v_row, to_jsonb(m)
    from public.maintenance_manual m
    where m.id::text = v_row ->> 'id';
  end loop;

  ------------------------------------------------------------------ 7. queue the ten cars for the car-match worker
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c where c.id = any(v_cars)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_42_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', cardinality(v_cars), 'reason', 'BU-ENG-42: the four new cars, the five cars now FR, ARS220''s gearbox and GRS210''s run'));

  ------------------------------------------------------------------ 8. after-check: the state this file set out to make
  select count(*) into v_n from public.vehicle_catalog c
  where (c.id = v_car_grs211 and c.chassis_code = 'GRS211' and c.engine_code = '4GR-FSE' and c.drivetrain = '4WD'
           and c.transmission = '6AT' and c.production_start_year = 2012 and c.production_start_month = 12
           and c.production_end_year = 2018 and c.production_end_month = 5 and c.powertrain = 'ice')
     or (c.id = v_car_grs214 and c.chassis_code = 'GRS214' and c.engine_code = '2GR-FSE' and c.drivetrain = 'FR'
           and c.transmission = '8AT' and c.production_start_year = 2012 and c.production_start_month = 12
           and c.production_end_year = 2018 and c.production_end_month = 5 and c.powertrain = 'ice')
     or (c.id = v_car_azsh21 and c.chassis_code = 'AZSH21' and c.engine_code = 'A25A-FXS' and c.drivetrain = '4WD'
           and c.transmission = 'eCVT' and c.production_start_year = 2018 and c.production_start_month = 6
           and c.production_end_year = 2022 and c.production_end_month = 6 and c.powertrain = 'hev')
     or (c.id = v_car_aws211 and c.chassis_code = 'AWS211' and c.engine_code = '2AR-FSE' and c.drivetrain = '4WD'
           and c.transmission = 'eCVT' and c.production_start_year = 2014 and c.production_start_month = 7
           and c.production_end_year = 2018 and c.production_end_month = 5 and c.powertrain = 'hev');
  if v_n <> 4 then
    raise exception 'after the fix % of the four new cars are not the car the book prints. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id in (v_car_grs211, v_car_grs214, v_car_azsh21, v_car_aws211)
    and c.market = 'JP' and c.market_source = 'manual' and c.added_from_manual_id is not null
    and c.merged_into_id is null and c.platform_id in (v_fam_grs211, v_fam_grs214, v_fam_azsh21, v_fam_aws211);
  if v_n <> 4 then
    raise exception 'after the fix % of the four new cars are not JP / from a book / in their own family. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.platform_id in (v_fam_grs211, v_fam_grs214, v_fam_azsh21, v_fam_aws211);
  if v_n <> 4 then
    raise exception 'after the fix the four new families hold % cars, not four. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id in (v_grs210, v_ars210, v_azsh20, v_gws224, v_aws210) and c.drivetrain = 'FR';
  if v_n <> 5 then
    raise exception 'after the fix % of the five cars are FR, not five. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_grs210 and c.production_end_year = 2018 and c.production_end_month = 5;
  if v_n <> 1 then
    raise exception 'after the fix GRS210 does not end 2018-05. Rolled back.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_ars220 and c.transmission = '8AT' and c.engine_type = 'Turbo' and c.powertrain = 'ice';
  if v_n <> 1 then
    raise exception 'after the fix ARS220 is not 8AT / Turbo / ice. Rolled back.';
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id in (v_book_ars220_a, v_book_ars220_b, v_book_ars220_c) and m.model_codes = array['ARS220'];
  if v_n <> 3 then
    raise exception 'after the fix % of the three ARS220 books lost AC100V, not three. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id in (v_book_hybrid_a, v_book_hybrid_b) and m.model = 'Crown Hybrid'
    and m.models = array['Crown Hybrid', 'Crown'] and m.powertrain = 'hev';
  if v_n <> 2 then
    raise exception 'after the fix % of the two Crown Hybrid books carry both names, not two. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.model in ('Crown', 'Crown Hybrid', 'Crown Estate') and r.status = 'active';
  if v_n <> 0 then
    raise exception 'after the fix % value(s) are approved: nothing is approved by this file. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_car_match q where q.vehicle_catalog_id = any(v_cars);
  if v_n <> cardinality(v_cars) then
    raise exception 'after the fix % of the % cars are queued for the worker. Rolled back.', v_n, cardinality(v_cars);
  end if;
end $do$;

-- The report the owner reads after pasting.
-- 1. Every Crown car now in the catalogue: the codes the books print, with the drive and gearbox the books prove.
select c.model, c.chassis_code, c.engine_code, c.drivetrain, c.transmission, c.powertrain,
       c.production_start_year as start_year, c.production_start_month as start_month,
       c.production_end_year as end_year, c.production_end_month as end_month,
       c.market, c.added_from_manual_id is not null as from_a_book
from public.vehicle_catalog c
where c.make = 'Toyota' and c.model in ('Crown', 'Crown Estate') and c.merged_into_id is null
order by c.model, c.chassis_code, c.production_start_year;

-- 2. The 25 Crown / Crown Hybrid books: the names they answer to, the 型式 codes they print, and their values.
select m.model, m.year_from, m.month_from, m.models, m.model_codes, m.powertrain,
       (select count(*) from public.maintenance_manual_spec_row r where r.manual_id = m.id) as values_in_book,
       (select count(*) from public.maintenance_manual_spec_row r where r.manual_id = m.id and r.status = 'active') as approved
from public.maintenance_manual m
where m.model in ('Crown', 'Crown Hybrid')
order by m.model, m.year_from, m.month_from;

-- 3. The queue the worker empties within a minute (the paste queues only its own ten cars; the after-check above
--    counts those ten, never the whole queue).
select count(*) as cars_in_the_queue from public.maintenance_manual_car_match;

-- 4. What this paste changed, one row per change.
select action, count(*) from public.dominion_audit_log where action like 'bu_eng_42%' group by action order by action;

commit;

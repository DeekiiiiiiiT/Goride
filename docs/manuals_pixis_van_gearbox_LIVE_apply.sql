-- ============================================================================
-- BU-ENG-38 — the Pixis Van cars get the gearboxes and drives their own books print (30 Nov 2026)
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- A DATA FIX: no migration file, no schema_migrations line. Nothing in the schema changes.
--
-- The manual is law: the catalogue says what each car is, and the book's own service-data pages say the van was sold
-- with TWO gearboxes, TWO drives and turbo / non-turbo. `place()` could not tick ~250 of the 293 waiting Pixis Van
-- values because no Pixis Van car recorded a gearbox (and the 2011 cars recorded no drive either), so every remark
-- that names one answered "Roam cannot tell". The cars below carry exactly the combinations the pages print.
--
-- WHAT THE BOOKS PRINT (read 30 Nov 2026 with pdf.js + apps/admin/public/pdfjs-cmaps; pages quoted in
-- docs/manuals-bulk-upload-audit.md, BU-ENG-38):
--
--   Generation 2011-12 → 2021-11 (the 10 older books; the 2011 / 2018 / 2020 books were read):
--     p.255 (2011) / p.323 (2018) / p.323 (2020), トランスミッションオイル:
--       M/T車  2WD 約1.1 / 4WD 約1.95（トランスファ含む）
--       A/T車  約1.7（ドレーン）、約4.6（全容量）   [2018/2020: 2WD 1.2 / 4.1, 4WD 1.0 / 3.9]
--     p.255/324, トランスファオイル: M/T車 約1.95（トランスミッション含む） / A/T車 約1.6
--       (a transfer exists on a 4WD only, so an A/T 4WD van exists)
--     p.256 (2011) / p.324 (2018/2020), 冷却水: ターボ車以外 M/T車・A/T車, ターボ車 M/T車・A/T車
--       (so each gearbox exists with and without the turbo)
--     p.144 (2011): ON 4速オートマチック / OFF 3速オートマチック → the automatic is a 4-speed (4AT)
--     p.139 (2011): シフト位置 1速 2速 3速 4速 5速 → the manual is a 5-speed (5MT)
--     → 8 cars: {non-turbo, turbo} × {FR (2WD), 4WD} × {5MT, 4AT}
--
--   Generation 2021-12 → (the 7 later books; the 2021-12 and 2024-11 books were read):
--     p.404 (2021) / p.402 (2024), トランスミッション（オートマチックトランスミッション）: トヨタ純正 CVT フルード FE,
--       2WD 車（後輪駆動）5.12 / 4WD 車（4 輪駆動）5.76 → the automatic is a CVT
--     p.404/402, トランスファー（オートマチックトランスミッション車の 4WD 車）: 0.7 (a CVT 4WD van exists)
--     p.404/402, マニュアルトランスミッション＆トランスファー: 2WD 1.1 / 4WD 1.95
--     p.404/402, 冷却水: マニュアル (with / without rear heater), オートマチック (with / without rear heater) × ターボ車以外 / ターボ車
--     p.171 (2021): 5 速から R へは直接操作することができません → the manual is a 5-speed (5MT)
--     → the four 車両仕様 cars (S700M KF-VE / KF-VET, S710M KF-VE / KF-VET) each get a CVT car and a 5MT car: 8 cars
--
-- The catalogue's own words are used, checked live: transmission `4AT` (167 cars), `CVT` (339), `5MT` (323);
-- drivetrain `FR` (6) and `4WD` (306). The placement rule maps the books' `A/T` / `M/T` / `A車` / `M車` / `AT` / `MT`
-- to them (BU-ENG-38, canonicalRemarkWords + gearboxOf).
--
-- LIVE STATE THIS FILE WAS WRITTEN AGAINST (read-only, 30 Nov 2026 ~14:50 UTC):
--   7 Toyota Pixis Van cars, all market JP, all transmission null:
--     4412b252-7ed9-4b4d-adb7-b83c3543f910  2011-12 → 2021-11  KF        (no type)    drivetrain null  family 11f02538
--     3f016dd3-2742-448e-8247-fef62d387112  2011-12 → 2021-11  KF        Turbo        drivetrain null  family 11f02538
--     42f00040-7a7e-472d-bda2-09731d25912c  2021-12 → now      S700M  KF-VE   (no type)  FR   family 4a40f456
--     c5e0f0f7-b457-40c1-8eb9-0303621ad574  2021-12 → now      S700M  KF-VET  Turbo      FR   family 4a40f456
--     dfbfb724-8742-49ad-940f-fbd149756409  2021-12 → now      S710M  KF-VE   (no type)  4WD  family 00fe9c3e
--     9758ff36-12a8-4d4b-bcaf-293b65046679  2021-12 → now      S710M  KF-VET  Turbo      4WD  family 00fe9c3e
--     5afcdd0f-05e6-4bc4-af3c-5bec769b8640  2026-02 → now      S781M  1CG   (no type)  FR   family 13c8b063 (BEV, untouched)
--     every other Pixis Van field as the guard below reads it (658 cc, Petrol/Gas, added_from_manual_id, no end date
--     on the 2021 cars, 2021-11 on the 2011 cars).
--   18 books, all status waiting_check: 10 on 11f02538 with engine_codes ["KF"], 7 on 4a40f456 (+ 00fe9c3e) with
--     ["KF-VE","KF-VET"], 1 BEV on 13c8b063 with ["1CG"].
--   595 values in these books, 0 approved (0 active). 0 rows changed by a gearbox word tick a car today (the 7 that
--     tick one name a differential: 4WD / Front (4WD vehicles), which BU-ENG-38's differential rule keeps right).
--   0 rows in maintenance_manual_car_match (the queue the worker drains).
--
-- What it does, in this order:
--   1. The two 2011 cars take 5MT + FR (the book prints M/T first, 2WD first); the four 2021 cars take CVT.
--   2. 10 twin rows are added, each copied from its own sibling: 2011 non-turbo and turbo each get 4WD/5MT, FR/4AT,
--      4WD/4AT; each of the four 2021 cars gets its 5MT twin (CVT is on the sibling). Same family, chassis, engine,
--      turbo, cc, fuel, dates, market and book; only the gearbox and drive are the other row the page prints.
--   3. Every Pixis Van car (17) is queued for the car-match worker, so the waiting values are placed again against
--      the cars as they now are — including the BEV car, whose 13 values were never re-placed (BU-ENG-38 §4).
--
-- Every change is guarded: the paste stops (and rolls back) if any row is not the state read above, if any Pixis Van
-- value is approved, or if a value ticking a car this paste changes names a gearbox (it would have to be re-read).
-- Every change writes a dominion_audit_log row. Undo: the `before` JSON of each audit row holds the row as it was;
-- re-paste after reverting docs/manuals-bulk-upload-audit.md.
-- ============================================================================

begin;

do $do$
declare
  v_na public.vehicle_catalog%rowtype;
  v_tb public.vehicle_catalog%rowtype;
  v_s700ve public.vehicle_catalog%rowtype;
  v_s700vet public.vehicle_catalog%rowtype;
  v_s710ve public.vehicle_catalog%rowtype;
  v_s710vet public.vehicle_catalog%rowtype;
  v_bev public.vehicle_catalog%rowtype;
  v_n integer;
  v_r record;
  v_new uuid[];
  v_na_4wd_5mt uuid := gen_random_uuid();
  v_na_fr_4at uuid := gen_random_uuid();
  v_na_4wd_4at uuid := gen_random_uuid();
  v_tb_4wd_5mt uuid := gen_random_uuid();
  v_tb_fr_4at uuid := gen_random_uuid();
  v_tb_4wd_4at uuid := gen_random_uuid();
  v_s700ve_5mt uuid := gen_random_uuid();
  v_s700vet_5mt uuid := gen_random_uuid();
  v_s710ve_5mt uuid := gen_random_uuid();
  v_s710vet_5mt uuid := gen_random_uuid();
  v_fam_2011 constant uuid := '11f02538-a956-4aee-8e4a-f75f44f9bd1f';
  v_fam_s700 constant uuid := '4a40f456-7225-4f7f-8fbc-4453a300c28b';
  v_fam_s710 constant uuid := '00fe9c3e-bbd8-4563-9144-47445aedea02';
  v_fam_bev constant uuid := '13c8b063-0c31-4666-bb2c-b4b2f86312cf';
  v_book_2011 constant uuid := 'eb1088a4-9a3b-4007-beaa-8e5a412366e0';
  v_book_2021 constant uuid := '568fda87-c88a-4d32-a49b-3beb21a17c39';
begin
  v_new := array[v_na_4wd_5mt, v_na_fr_4at, v_na_4wd_4at, v_tb_4wd_5mt, v_tb_fr_4at, v_tb_4wd_4at,
                 v_s700ve_5mt, v_s700vet_5mt, v_s710ve_5mt, v_s710vet_5mt];

  ---------------------------------------------------------------- guards: the exact live state read above
  select * into v_na from public.vehicle_catalog where id = '4412b252-7ed9-4b4d-adb7-b83c3543f910' for update;
  if not found then
    raise exception 'the 2011 KF non-turbo Pixis Van car (4412b252) is not there: this paste is for the state read on 30 Nov. Nothing changed.';
  end if;
  if v_na.make <> 'Toyota' or v_na.model <> 'Pixis Van' or v_na.chassis_code is not null
     or v_na.engine_code <> 'KF' or v_na.engine_type is not null
     or v_na.drivetrain is not null or v_na.transmission is not null or v_na.market <> 'JP'
     or v_na.platform_id <> v_fam_2011 or v_na.engine_displacement_cc <> 658
     or v_na.production_start_year <> 2011 or v_na.production_start_month <> 12
     or v_na.production_end_year <> 2021 or v_na.production_end_month <> 11
     or v_na.merged_into_id is not null or v_na.added_from_manual_id <> v_book_2011 then
    raise exception 'the 2011 non-turbo car is not the KF / FR-less 2011-12 → 2021-11 row this file guards: %', to_jsonb(v_na);
  end if;

  select * into v_tb from public.vehicle_catalog where id = '3f016dd3-2742-448e-8247-fef62d387112' for update;
  if not found then
    raise exception 'the 2011 KF Turbo Pixis Van car (3f016dd3) is not there: this paste is for the state read on 30 Nov. Nothing changed.';
  end if;
  if v_tb.make <> 'Toyota' or v_tb.model <> 'Pixis Van' or v_tb.chassis_code is not null
     or v_tb.engine_code <> 'KF' or v_tb.engine_type is distinct from 'Turbo'
     or v_tb.drivetrain is not null or v_tb.transmission is not null or v_tb.market <> 'JP'
     or v_tb.platform_id <> v_fam_2011 or v_tb.engine_displacement_cc <> 658
     or v_tb.production_start_year <> 2011 or v_tb.production_start_month <> 12
     or v_tb.production_end_year <> 2021 or v_tb.production_end_month <> 11
     or v_tb.merged_into_id is not null or v_tb.added_from_manual_id <> v_book_2011 then
    raise exception 'the 2011 turbo car is not the KF Turbo 2011-12 → 2021-11 row this file guards: %', to_jsonb(v_tb);
  end if;

  select * into v_s700ve from public.vehicle_catalog where id = '42f00040-7a7e-472d-bda2-09731d25912c' for update;
  if not found then
    raise exception 'the S700M KF-VE Pixis Van car (42f00040) is not there: this paste is for the state read on 30 Nov. Nothing changed.';
  end if;
  if v_s700ve.make <> 'Toyota' or v_s700ve.model <> 'Pixis Van' or v_s700ve.chassis_code <> 'S700M'
     or v_s700ve.engine_code <> 'KF-VE' or v_s700ve.engine_type is not null
     or v_s700ve.drivetrain <> 'FR' or v_s700ve.transmission is not null or v_s700ve.market <> 'JP'
     or v_s700ve.platform_id <> v_fam_s700 or v_s700ve.engine_displacement_cc <> 658
     or v_s700ve.production_start_year <> 2021 or v_s700ve.production_start_month <> 12
     or v_s700ve.production_end_year is not null or v_s700ve.merged_into_id is not null
     or v_s700ve.added_from_manual_id <> v_book_2021 then
    raise exception 'the S700M KF-VE car is not the KF-VE / FR 2021-12 row this file guards: %', to_jsonb(v_s700ve);
  end if;

  select * into v_s700vet from public.vehicle_catalog where id = 'c5e0f0f7-b457-40c1-8eb9-0303621ad574' for update;
  if not found then
    raise exception 'the S700M KF-VET Pixis Van car (c5e0f0f7) is not there: this paste is for the state read on 30 Nov. Nothing changed.';
  end if;
  if v_s700vet.make <> 'Toyota' or v_s700vet.model <> 'Pixis Van' or v_s700vet.chassis_code <> 'S700M'
     or v_s700vet.engine_code <> 'KF-VET' or v_s700vet.engine_type is distinct from 'Turbo'
     or v_s700vet.drivetrain <> 'FR' or v_s700vet.transmission is not null or v_s700vet.market <> 'JP'
     or v_s700vet.platform_id <> v_fam_s700 or v_s700vet.engine_displacement_cc <> 658
     or v_s700vet.production_start_year <> 2021 or v_s700vet.production_start_month <> 12
     or v_s700vet.production_end_year is not null or v_s700vet.merged_into_id is not null
     or v_s700vet.added_from_manual_id <> v_book_2021 then
    raise exception 'the S700M KF-VET car is not the KF-VET Turbo / FR 2021-12 row this file guards: %', to_jsonb(v_s700vet);
  end if;

  select * into v_s710ve from public.vehicle_catalog where id = 'dfbfb724-8742-49ad-940f-fbd149756409' for update;
  if not found then
    raise exception 'the S710M KF-VE Pixis Van car (dfbfb724) is not there: this paste is for the state read on 30 Nov. Nothing changed.';
  end if;
  if v_s710ve.make <> 'Toyota' or v_s710ve.model <> 'Pixis Van' or v_s710ve.chassis_code <> 'S710M'
     or v_s710ve.engine_code <> 'KF-VE' or v_s710ve.engine_type is not null
     or v_s710ve.drivetrain <> '4WD' or v_s710ve.transmission is not null or v_s710ve.market <> 'JP'
     or v_s710ve.platform_id <> v_fam_s710 or v_s710ve.engine_displacement_cc <> 658
     or v_s710ve.production_start_year <> 2021 or v_s710ve.production_start_month <> 12
     or v_s710ve.production_end_year is not null or v_s710ve.merged_into_id is not null
     or v_s710ve.added_from_manual_id <> v_book_2021 then
    raise exception 'the S710M KF-VE car is not the KF-VE / 4WD 2021-12 row this file guards: %', to_jsonb(v_s710ve);
  end if;

  select * into v_s710vet from public.vehicle_catalog where id = '9758ff36-12a8-4d4b-bcaf-293b65046679' for update;
  if not found then
    raise exception 'the S710M KF-VET Pixis Van car (9758ff36) is not there: this paste is for the state read on 30 Nov. Nothing changed.';
  end if;
  if v_s710vet.make <> 'Toyota' or v_s710vet.model <> 'Pixis Van' or v_s710vet.chassis_code <> 'S710M'
     or v_s710vet.engine_code <> 'KF-VET' or v_s710vet.engine_type is distinct from 'Turbo'
     or v_s710vet.drivetrain <> '4WD' or v_s710vet.transmission is not null or v_s710vet.market <> 'JP'
     or v_s710vet.platform_id <> v_fam_s710 or v_s710vet.engine_displacement_cc <> 658
     or v_s710vet.production_start_year <> 2021 or v_s710vet.production_start_month <> 12
     or v_s710vet.production_end_year is not null or v_s710vet.merged_into_id is not null
     or v_s710vet.added_from_manual_id <> v_book_2021 then
    raise exception 'the S710M KF-VET car is not the KF-VET Turbo / 4WD 2021-12 row this file guards: %', to_jsonb(v_s710vet);
  end if;

  -- The BEV car is NOT part of this fix: guard it so the paste can never touch a fifth family.
  select * into v_bev from public.vehicle_catalog where id = '5afcdd0f-05e6-4bc4-af3c-5bec769b8640' for update;
  if not found or v_bev.model <> 'Pixis Van (BEV)' or v_bev.chassis_code <> 'S781M'
     or v_bev.engine_code <> '1CG' or v_bev.drivetrain <> 'FR' or v_bev.transmission is not null
     or v_bev.platform_id <> v_fam_bev then
    raise exception 'the BEV Pixis Van car is not the S781M / 1CG / FR row this file guards: %', to_jsonb(v_bev);
  end if;

  -- Exactly seven Pixis Van cars, none with a gearbox yet: this paste is for the state read on 30 Nov.
  select count(*) into v_n from public.vehicle_catalog
  where model ilike 'Pixis Van%' and merged_into_id is null;
  if v_n <> 7 then
    raise exception 'expected 7 Pixis Van cars, found %: this paste is for the state read on 30 Nov. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where model ilike 'Pixis Van%' and transmission is not null;
  if v_n <> 0 then
    raise exception '% Pixis Van car(s) already record a gearbox: this paste looks already applied. Nothing changed.', v_n;
  end if;

  -- The 18 books, exactly as read.
  select count(*) into v_n from public.maintenance_manual
  where model ilike 'Pixis Van%' and status = 'waiting_check';
  if v_n <> 18 then
    raise exception 'expected 18 Pixis Van books waiting_check, found %: the batch is not the state read on 30 Nov. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where model = 'Pixis Van' and platform_id = v_fam_2011 and market = 'JP'
    and engine_codes = array['KF'] and year_to = 2021 and month_to = 11;
  if v_n <> 10 then
    raise exception 'expected 10 older-generation JP Pixis Van books ending 2021-11 with KF, found %. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where model = 'Pixis Van' and platform_id = v_fam_s700 and extra_platform_ids = array[v_fam_s710]
    and market = 'JP' and engine_codes = array['KF-VE', 'KF-VET'];
  if v_n <> 7 then
    raise exception 'expected 7 later-generation JP Pixis Van books on S700M / S710M with KF-VE + KF-VET, found %. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where model = 'Pixis Van (BEV)' and platform_id = v_fam_bev and market = 'JP' and engine_codes = array['1CG'];
  if v_n <> 1 then
    raise exception 'the BEV book is not the JP book with 1CG this file guards. Nothing changed.';
  end if;

  -- 595 values, none approved. Approve no Pixis Van value until the paste's report reads right.
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.model ilike 'Pixis Van%';
  if v_n <> 595 then
    raise exception '% Pixis Van value(s), not the 595 read on 30 Nov: this paste is for that state. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.model ilike 'Pixis Van%' and r.status in ('active', 'approved');
  if v_n <> 0 then
    raise exception '% Pixis Van value(s) are already approved: approve no value from this batch, and run the fix before approving any. Nothing changed.', v_n;
  end if;

  -- A value ticking one of the six cars whose gearbox / drive this paste sets, whose own words name a gearbox, would
  -- have to be re-read first. Read live: none (the only values ticking them that name a version word are differential
  -- Front / 4WD figures, which the BU-ENG-38 differential rule handles).
  select count(*) into v_n from public.maintenance_manual_spec_row r
  where r.version_ids && array[v_na.id, v_tb.id, v_s700ve.id, v_s700vet.id, v_s710ve.id, v_s710vet.id]
    and coalesce(r.key, '') not ilike 'differential%'
    and coalesce(r.applies_to, '') ~* 'a/t|m/t|a車|m車|t/m|t車|automatic transmission|manual transmission';
  if v_n <> 0 then
    raise exception '% value(s) tick a car this paste changes and name a gearbox: re-read those values first. Nothing changed.', v_n;
  end if;

  -- Other models' cars may sit in the queue (a book that finishes reading queues its cars, BU-ENG-38 fix 2), so only
  -- the Pixis Van cars are counted: the after-check then counts exactly the cars this paste queues.
  select count(*) into v_n from public.maintenance_manual_car_match q
    join public.vehicle_catalog c on c.id = q.vehicle_catalog_id
   where c.model ilike 'Pixis Van%' and c.merged_into_id is null;
  if v_n <> 0 then
    raise exception 'the car-match queue already holds % Pixis Van car(s): wait a minute for the worker to empty it, then paste again. Nothing changed.', v_n;
  end if;

  ---------------------------------------------------------------- 1. the six cars take their first gearbox / drive
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_38_pixis_gearbox_set', 'vehicle_catalog', c.id::text, to_jsonb(c),
         to_jsonb(c) || jsonb_build_object(
           'transmission', u.transmission,
           'drivetrain', u.drivetrain,
           'reason', 'BU-ENG-38: the book prints M/T車 and A/T車 (2011 p.255-256; 4速オートマチック p.144, 5速 p.139) and the 2021 cars print CVT (p.404/402); the existing row takes the first gearbox / drive the page prints, the twins take the rest')
  from public.vehicle_catalog c
  join (values
    (v_na.id, '5MT', 'FR'),
    (v_tb.id, '5MT', 'FR'),
    (v_s700ve.id, 'CVT', 'FR'),
    (v_s700vet.id, 'CVT', 'FR'),
    (v_s710ve.id, 'CVT', '4WD'),
    (v_s710vet.id, 'CVT', '4WD')
  ) as u(id, transmission, drivetrain) on u.id = c.id;

  update public.vehicle_catalog c
  set transmission = u.transmission, drivetrain = u.drivetrain, updated_at = now()
  from (values
    (v_na.id, '5MT', 'FR'),
    (v_tb.id, '5MT', 'FR'),
    (v_s700ve.id, 'CVT', 'FR'),
    (v_s700vet.id, 'CVT', 'FR'),
    (v_s710ve.id, 'CVT', '4WD'),
    (v_s710vet.id, 'CVT', '4WD')
  ) as u(id, transmission, drivetrain)
  where c.id = u.id;

  ---------------------------------------------------------------- 2. the twins, copied from their own sibling
  for v_r in
    select * from (values
      (v_na.id, v_na_4wd_5mt, '5MT', '4WD'),
      (v_na.id, v_na_fr_4at, '4AT', 'FR'),
      (v_na.id, v_na_4wd_4at, '4AT', '4WD'),
      (v_tb.id, v_tb_4wd_5mt, '5MT', '4WD'),
      (v_tb.id, v_tb_fr_4at, '4AT', 'FR'),
      (v_tb.id, v_tb_4wd_4at, '4AT', '4WD'),
      (v_s700ve.id, v_s700ve_5mt, '5MT', 'FR'),
      (v_s700vet.id, v_s700vet_5mt, '5MT', 'FR'),
      (v_s710ve.id, v_s710ve_5mt, '5MT', '4WD'),
      (v_s710vet.id, v_s710vet_5mt, '5MT', '4WD')
    ) as t(src, new_id, transmission, drivetrain)
  loop
    insert into public.vehicle_catalog (
      id, make, model, chassis_code, engine_code, engine_type, engine_displacement_cc, engine_displacement_l,
      fuel, fuel_category, fuel_type, drivetrain, transmission, body_type, vehicle_class, doors, seating_capacity,
      production_start_year, production_start_month, production_end_year, production_end_month,
      platform_id, engine_family_id, market, market_source, market_evidence, added_from_manual_id,
      source, status, powertrain, powertrain_status, created_at, updated_at
    )
    select v_r.new_id, s.make, s.model, s.chassis_code, s.engine_code, s.engine_type, s.engine_displacement_cc,
           s.engine_displacement_l, s.fuel, s.fuel_category, s.fuel_type, v_r.drivetrain, v_r.transmission,
           s.body_type, s.vehicle_class, s.doors, s.seating_capacity,
           s.production_start_year, s.production_start_month, s.production_end_year, s.production_end_month,
           s.platform_id, s.engine_family_id, s.market, s.market_source, s.market_evidence, s.added_from_manual_id,
           s.source, s.status, s.powertrain, s.powertrain_status, now(), now()
    from public.vehicle_catalog s where s.id = v_r.src;
  end loop;

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_38_pixis_gearbox_car_created', 'vehicle_catalog', c.id::text, null,
         to_jsonb(c) || jsonb_build_object(
           'reason', 'BU-ENG-38: the twin row of its sibling, the other gearbox / drive the book prints (2011 p.255-256; 2021 p.404/402)')
  from public.vehicle_catalog c where c.id = any(v_new);

  ---------------------------------------------------------------- 3. queue every Pixis Van car for the worker
  insert into public.maintenance_manual_car_match (vehicle_catalog_id)
  select c.id from public.vehicle_catalog c
  where c.model ilike 'Pixis Van%' and c.merged_into_id is null
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;

  select count(*) into v_n from public.maintenance_manual_car_match q
    join public.vehicle_catalog c on c.id = q.vehicle_catalog_id
   where c.model ilike 'Pixis Van%' and c.merged_into_id is null;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_38_pixis_cars_requeued', 'maintenance_manual_car_match', 'pixis-van', null,
          jsonb_build_object('queued_cars', v_n, 'reason', 'BU-ENG-38: the values are placed again against the cars that now carry their gearbox and drive (and the BEV car, whose book finished reading after its market was set)'));

  ---------------------------------------------------------------- after: the paste must have changed exactly this
  select count(*) into v_n from public.vehicle_catalog
  where platform_id = v_fam_2011 and merged_into_id is null;
  if v_n <> 8 then
    raise exception 'after the fix the 2011 family should hold 8 cars (2 engines × 2 drives × 2 gearboxes); found %. Rolled back.', v_n;
  end if;
  select count(*) into v_n from (
    select engine_type, drivetrain, transmission from public.vehicle_catalog
    where platform_id = v_fam_2011 and merged_into_id is null
    group by 1, 2, 3 having count(*) = 1
  ) x;
  if v_n <> 8 then
    raise exception 'the 8 cars of the 2011 family are not 8 distinct (turbo, drive, gearbox) rows; found % distinct. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where platform_id = v_fam_2011 and merged_into_id is null
    and ((drivetrain = 'FR' and transmission = '5MT') or (drivetrain = '4WD' and transmission = '5MT')
      or (drivetrain = 'FR' and transmission = '4AT') or (drivetrain = '4WD' and transmission = '4AT'))
    and engine_code = 'KF' and market = 'JP' and engine_displacement_cc = 658;
  if v_n <> 8 then
    raise exception 'the 2011 family cars are not the eight KF / FR / 4WD / 5MT / 4AT JP rows; found %. Rolled back.', v_n;
  end if;

  select count(*) into v_n from public.vehicle_catalog
  where platform_id = v_fam_s700 and merged_into_id is null and drivetrain = 'FR'
    and engine_code in ('KF-VE', 'KF-VET') and transmission in ('CVT', '5MT') and market = 'JP';
  if v_n <> 4 then
    raise exception 'after the fix the S700M family should hold 4 cars (KF-VE / KF-VET × CVT / 5MT); found %. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where platform_id = v_fam_s710 and merged_into_id is null and drivetrain = '4WD'
    and engine_code in ('KF-VE', 'KF-VET') and transmission in ('CVT', '5MT') and market = 'JP';
  if v_n <> 4 then
    raise exception 'after the fix the S710M family should hold 4 cars (KF-VE / KF-VET × CVT / 5MT); found %. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where model ilike 'Pixis Van%' and merged_into_id is null;
  if v_n <> 17 then
    raise exception 'after the fix there should be 17 Pixis Van cars (8 + 4 + 4 + the BEV); found %. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where id = v_bev.id and transmission is null and drivetrain = 'FR' and engine_code = '1CG';
  if v_n <> 1 then
    raise exception 'the BEV car must stay the S781M / 1CG / FR row with no gearbox it was. Rolled back.';
  end if;
  select count(*) into v_n from public.maintenance_manual_car_match q
    join public.vehicle_catalog c on c.id = q.vehicle_catalog_id
   where c.model ilike 'Pixis Van%' and c.merged_into_id is null;
  if v_n <> 17 then
    raise exception 'after the fix the car-match queue should hold the 17 Pixis Van cars; found %. Rolled back.', v_n;
  end if;
end $do$;

-- The report the owner reads after pasting: every Pixis Van car the catalogue now holds.
select case
         when platform_id = '11f02538-a956-4aee-8e4a-f75f44f9bd1f' then '2011-12 … 2021-11'
         when platform_id = '4a40f456-7225-4f7f-8fbc-4453a300c28b' then '2021-12 … · S700M'
         when platform_id = '00fe9c3e-bbd8-4563-9144-47445aedea02' then '2021-12 … · S710M'
         else '2026-02 … · BEV'
       end as generation,
       coalesce(chassis_code, '(no type code)') as type_code,
       engine_code as engine,
       coalesce(engine_type, 'non-turbo') as turbo,
       coalesce(drivetrain, '—') as drive,
       coalesce(transmission, '—') as gearbox,
       coalesce(production_start_year::text, '—') || '-' || lpad(coalesce(production_start_month::text, ''), 2, '0') as built_from,
       coalesce(production_end_year::text || '-' || lpad(production_end_month::text, 2, '0'), 'now') as built_to,
       market
from public.vehicle_catalog
where model ilike 'Pixis Van%' and merged_into_id is null
order by generation, type_code, engine, turbo, drive, gearbox;

select 'Pixis Van cars' as check,
       count(*) as cars,
       count(*) filter (where platform_id = '11f02538-a956-4aee-8e4a-f75f44f9bd1f') as cars_2011_family,
       count(*) filter (where platform_id = '4a40f456-7225-4f7f-8fbc-4453a300c28b') as cars_s700m,
       count(*) filter (where platform_id = '00fe9c3e-bbd8-4563-9144-47445aedea02') as cars_s710m,
       count(*) filter (where transmission is null) as without_gearbox
from public.vehicle_catalog where model ilike 'Pixis Van%' and merged_into_id is null;

select 'books' as check,
       count(*) filter (where model = 'Pixis Van') as pixis_books,
       count(*) filter (where model = 'Pixis Van (BEV)') as bev_books,
       count(*) filter (where status = 'waiting_check') as waiting_check
from public.maintenance_manual where model ilike 'Pixis Van%';

-- The values: 293 wait at this moment. The queue this paste filled is drained by the worker within a minute, and it
-- re-places every waiting value against the cars above: ~581 of the 595 then tick cars and ~14 keep waiting (the rows
-- whose own words are `T車` / `T/M`, which no book prints — see docs/manuals-bulk-upload-audit.md, BU-ENG-38).
select 'values' as check,
       count(*) as total,
       count(*) filter (where r.status in ('active', 'approved')) as approved,
       count(*) filter (where cardinality(coalesce(r.version_ids, '{}'::uuid[])) = 0) as waiting_for_a_car_now,
       'the worker re-places them within a minute; ~14 keep waiting (T車 / T/M)' as after_the_worker
from public.maintenance_manual_spec_row r
join public.maintenance_manual m on m.id = r.manual_id
where m.model ilike 'Pixis Van%';

select 'audit rows' as check, count(*) as rows
from public.dominion_audit_log where action like 'bu_eng_38_%';

select 'queued Pixis Van cars' as check, count(*) as rows
from public.maintenance_manual_car_match q join public.vehicle_catalog c on c.id = q.vehicle_catalog_id
where c.model ilike 'Pixis Van%';

commit;

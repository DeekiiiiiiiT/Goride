-- ============================================================================
-- BU-ENG-36 — the Pixis Van batch after the BU-ENG-35 deploy (30 Nov 2026, ~13:10 UTC)
--
-- NOTE (BU-ENG-37, 30 Nov 2026): this paste HAS been applied to live. Do not paste it again — its guards stop it now
-- (the 2011 car is filled). The four-car correction that follows it is
-- docs/manuals_pixis_van_four_cars_LIVE_apply.sql.
--
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- A DATA FIX: no migration file, no schema_migrations line. Nothing in the schema changes.
--
-- The manual is law: the book decides what the car is. This paste makes the live catalogue look like what
-- `pixisvan_201112.pdf` … `pixisvan_202112.pdf` and the BEV book print, the same way the code now would.
--
-- Live state this file was written against (read 30 Nov 2026, 08:17–08:34 America/Jamaica = 13:17–13:34 UTC;
-- the owner's batch ended 13:11:14):
--   * ONE Toyota Pixis Van, id 4412b252-7ed9-4b4d-adb7-b83c3543f910, family PIXIS VAN
--     11f02538-a956-4aee-8e4a-f75f44f9bd1f, created 13:08:17; chassis_code, engine_code, engine_type,
--     engine_displacement_cc/l and market all null; production 2011-12 → no end; added_from_manual_id null.
--   * ONE Toyota Pixis Van (BEV), id 5afcdd0f-05e6-4bc4-af3c-5bec769b8640, family PIXIS VAN (BEV)
--     13c8b063-0c31-4666-bb2c-b4b2f86312cf, created 13:10:44; same empty fields; production 2026-02; market null.
--   * 17 books are on family 11f02538, all market JP, all status `reading`, all engine_codes null:
--       2011-generation (10): eb1088a4 2011-12, 12ad5acd 2012-04, 1d084a6b 2012-12, 414204c7 2014-05,
--                             53311efe 2015-04, 29e99a0d 2015-11, 0f13cd83 2016-10, 8446d9ef 2017-11,
--                             2eace531 2018-12, dcf8635c 2020-09
--       later generation (7): 568fda87 2021-12, fd5c4bdd 2022-01, e8c470cf 2022-04, 926c5ea3 2024-09,
--                             a8043997 2024-11, 9526afb3 2024-11, d5ff127b 2026-06
--   * 1 BEV book is on family 13c8b063: bc037ad9, 2026-02, market JP, engine_codes null.
--   * 0 approved values and 0 draft values in any of the 18 books; 0 values tick the 2011 car.
--
-- What the books print (read with pdf.js + apps/admin/public/pdfjs-cmaps; the page text is quoted in
-- docs/manuals-bulk-upload-audit.md):
--   * pixisvan_201112.pdf PDF p.254, サービス データ: `エンジン型式 KF型 （ターボ車以外）` and `KF型 （ターボ車）`,
--     `（無鉛ガソリン使用）`; the displacement `658` is printed on the owner's memo, PDF p.3 (`総排気量 658`).
--     No 型式 table anywhere in the book, so no model code.
--   * pixisvan_202112.pdf PDF p.407 (printed 403), 車両仕様: `型式 エンジン 駆動方式 S700M KF-VE（ガソリン）
--     2WD 車（後輪駆動） KF-VET（ガソリン） S710M KF-VE（ガソリン） 4WD 車（4 輪駆動） KF-VET（ガソリン）`;
--     the memo PDF p.3 prints `総排気量 658cc`; the back page (PDF p.440) prints `2021年12月20日 初版`, so the
--     later generation starts 2021-12 and the 2011–2021 generation ends 2021-11.
--   * PIXISVAN_OM_OMB5259_260109.pdf PDF p.454 (printed 452), 車両仕様: `型式 電動機型式 駆動方式 S781M 1CG
--     2WD 車（後輪駆動）`.
--
-- What it does, in this order:
--   1. car 4412b252 becomes the book's non-turbo KF car: engine KF, 658 cc, Gas/Petrol, market JP with the book's
--      page as evidence, added_from_manual_id = the 2011 book, and production end 2021-11 (the later generation's
--      first book proves the end).
--   2. a second car is created from the same book: the KF turbo car. The two differ only by engine_type, which the
--      live unique index includes.
--   3. the later generation's cars are created from the 2021-12 book: S700M (2WD, rear drive) and S710M (4WD), engine
--      KF (the engine family every printed code shares), 658 cc, JP, starting 2021-12, in the code's own families.
--   4. the 7 later-generation books are moved onto those cars' families, the 10 older-generation books end at 2021-11
--      (the later generation's first book proves it, and without it their run would reach "now" and cover the new
--      cars), and every one of the 18 books saves the engine code(s) its own pages print.
--   5. the BEV car is filled from its book: S781M, motor 1CG, rear drive, electric, JP.
--
-- Every change is guarded: the paste stops (and rolls back) if any row is not the state read above, if any value
-- already ticks the 2011 car, or if any value of these books is already approved. Every change writes a
-- dominion_audit_log row. Undo: see docs/manuals-bulk-upload-audit.md (BU-ENG-36 BUILT note).
-- ============================================================================

begin;

do $do$
declare
  v_old public.vehicle_catalog%rowtype;
  v_bev public.vehicle_catalog%rowtype;
  v_n integer;
  v_turbo_id uuid := gen_random_uuid();
  v_s700_id uuid := gen_random_uuid();
  v_s710_id uuid := gen_random_uuid();
  v_fam_s700 uuid;
  v_fam_s710 uuid;
  v_engine_family uuid;
  v_engine text;
  v_book_2011 constant uuid := 'eb1088a4-9a3b-4007-beaa-8e5a412366e0';
  v_book_2021 constant uuid := '568fda87-c88a-4d32-a49b-3beb21a17c39';
  v_book_bev constant uuid := 'bc037ad9-42cd-4400-9169-5aadcf716e71';
  v_fam_2011 constant uuid := '11f02538-a956-4aee-8e4a-f75f44f9bd1f';
  v_fam_bev constant uuid := '13c8b063-0c31-4666-bb2c-b4b2f86312cf';
  v_market_evidence text := 'エンジン型式 KF — printed in "Toyota Pixis Van owner''s manual" (PDF p. 254); 総排気量 658 — printed on the owner''s memo, PDF p. 3';
  v_market_evidence_2021 text := '型式 S700M / S710M, KF-VE / KF-VET — printed in "Toyota Pixis Van 2021 owner''s manual" (PDF p. 407, printed p. 403)';
  v_market_evidence_bev text := '型式 S781M, 電動機型式 1CG — printed in "Toyota Pixis Van (BEV) 2026 owner''s manual" (PDF p. 454, printed p. 452)';
begin
  ---------------------------------------------------------------- guards: the exact live state read above
  select * into v_old from public.vehicle_catalog
  where id = '4412b252-7ed9-4b4d-adb7-b83c3543f910' for update;
  if not found then
    raise exception 'the 2011 Pixis Van car (4412b252) is not there: this paste looks already applied. Nothing changed.';
  end if;
  if v_old.make <> 'Toyota' or v_old.model <> 'Pixis Van' or v_old.chassis_code is not null
     or v_old.engine_code is not null or v_old.engine_type is not null
     or v_old.engine_displacement_cc is not null or v_old.engine_displacement_l is not null
     or v_old.market is not null or v_old.added_from_manual_id is not null
     or v_old.production_start_year <> 2011 or v_old.production_start_month <> 12
     or v_old.production_end_year is not null or v_old.production_end_month is not null
     or v_old.platform_id <> v_fam_2011 or v_old.merged_into_id is not null then
    raise exception 'the 2011 Pixis Van car is not the empty 2011-12 row this file guards: %', to_jsonb(v_old);
  end if;

  select * into v_bev from public.vehicle_catalog
  where id = '5afcdd0f-05e6-4bc4-af3c-5bec769b8640' for update;
  if not found then
    raise exception 'the BEV Pixis Van car (5afcdd0f) is not there: this paste looks already applied. Nothing changed.';
  end if;
  if v_bev.make <> 'Toyota' or v_bev.model <> 'Pixis Van (BEV)' or v_bev.chassis_code is not null
     or v_bev.engine_code is not null or v_bev.market is not null or v_bev.added_from_manual_id is not null
     or v_bev.production_start_year <> 2026 or v_bev.production_start_month <> 2
     or v_bev.platform_id <> v_fam_bev or v_bev.merged_into_id is not null then
    raise exception 'the BEV car is not the empty 2026-02 row this file guards: %', to_jsonb(v_bev);
  end if;

  select count(*) into v_n from public.vehicle_catalog where platform_id = v_fam_2011 and merged_into_id is null;
  if v_n <> 1 then
    raise exception 'expected exactly one car in the PIXIS VAN family, found %: this paste is for the state read on 30 Nov. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog where platform_id = v_fam_bev and merged_into_id is null;
  if v_n <> 1 then
    raise exception 'expected exactly one car in the PIXIS VAN (BEV) family, found %: this paste is for the state read on 30 Nov. Nothing changed.', v_n;
  end if;
  -- A partially applied paste would have made these already.
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Pixis Van'
    and (engine_type ilike 'turbo' or upper(coalesce(chassis_code, '')) in ('S700M', 'S710M'));
  if v_n <> 0 then
    raise exception 'a Pixis Van turbo or S700M/S710M car already exists: this paste looks already applied. Nothing changed.';
  end if;

  select count(*) into v_n from public.vehicle_platform
  where id = v_fam_2011 and maker = 'Toyota' and upper(code) = 'PIXIS VAN' and label = 'Toyota Pixis Van' and parent_id is null;
  if v_n <> 1 then
    raise exception 'family 11f02538 is not the Toyota Pixis Van family this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_platform
  where id = v_fam_bev and maker = 'Toyota' and upper(code) = 'PIXIS VAN (BEV)' and label = 'Toyota Pixis Van (BEV)' and parent_id is null;
  if v_n <> 1 then
    raise exception 'family 13c8b063 is not the Toyota Pixis Van (BEV) family this file guards. Nothing changed.';
  end if;

  -- The 17 Pixis Van books and the 1 BEV book, all exactly as read.
  select count(*) into v_n from public.maintenance_manual
  where id in (
    'eb1088a4-9a3b-4007-beaa-8e5a412366e0','12ad5acd-1ecd-49e3-b957-b3ce35210bd2','1d084a6b-e252-46a8-803c-b63bfe2161da',
    '414204c7-6543-4e99-b249-ed4f5021096c','53311efe-9655-47da-8f82-abb087f09cab','29e99a0d-3967-48a8-ab6d-7c77e5ffd712',
    '0f13cd83-18b0-4237-9013-0ca896a36279','8446d9ef-1923-43e2-8673-6fc1d7b1cd5b','2eace531-fa8a-4487-a429-3e926791433a',
    'dcf8635c-fce8-4a0f-bd7f-91f9a4d0579e','568fda87-c88a-4d32-a49b-3beb21a17c39','fd5c4bdd-4504-4b18-942d-e9458e2587af',
    'e8c470cf-44ad-4ddd-a866-e070cdd7c9bf','926c5ea3-4bdb-49ca-9f04-aca06ee3e724','a8043997-0041-4d3d-a209-01b45f810c05',
    '9526afb3-346f-4e4a-a21b-1b3c94f73c9c','d5ff127b-96c8-4d82-b702-a79ad16af243'
  )
    and make = 'Toyota' and model = 'Pixis Van' and platform_id = v_fam_2011
    and market = 'JP' and engine_codes is null and coalesce(array_length(extra_platform_ids, 1), 0) = 0;
  if v_n <> 17 then
    raise exception 'expected 17 untouched JP Pixis Van books on family 11f02538, found %: the batch is not the state read on 30 Nov. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where id = v_book_bev and make = 'Toyota' and model = 'Pixis Van (BEV)' and platform_id = v_fam_bev
    and market = 'JP' and engine_codes is null and year_from = 2026 and month_from = 2;
  if v_n <> 1 then
    raise exception 'the BEV book is not the untouched 2026-02 JP book this file guards. Nothing changed.';
  end if;

  -- No value of these books is approved, and no value already points at the 2011 car.
  select count(*) into v_n from public.maintenance_manual_spec_row
  where manual_id in (select id from public.maintenance_manual where make = 'Toyota' and model like 'Pixis Van%')
    and status = 'active';
  if v_n <> 0 then
    raise exception '% Pixis Van value(s) are already approved: approve no value from this batch, and run the fix before approving any. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row
  where '4412b252-7ed9-4b4d-adb7-b83c3543f910'::uuid = any(coalesce(version_ids, '{}'::uuid[]));
  if v_n <> 0 then
    raise exception '% value(s) already tick the 2011 car: this paste would move cars under them. Nothing changed.', v_n;
  end if;

  ---------------------------------------------------------------- the families the printed codes name
  -- The same family lookup the create route uses for a printed code: maker + code, created once (inside this
  -- transaction, so a failed guard rolls them back). The KF engine family is created here too.
  v_engine := public.resolve_vehicle_catalog_links('Toyota', 'KF', 'S700M') ->> 'platform_id';
  v_fam_s700 := v_engine::uuid;
  v_engine := public.resolve_vehicle_catalog_links('Toyota', 'KF', 'S700M') ->> 'engine_family_id';
  v_engine_family := v_engine::uuid;
  v_engine := public.resolve_vehicle_catalog_links('Toyota', 'KF', 'S710M') ->> 'platform_id';
  v_fam_s710 := v_engine::uuid;
  if v_fam_s700 is null or v_fam_s710 is null or v_fam_s700 = v_fam_s710 or v_engine_family is null then
    raise exception 'the S700M / S710M families could not be resolved. Nothing changed.';
  end if;

  ---------------------------------------------------------------- 1. the 2011 car: the book's non-turbo KF car
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_36_pixis_2011_car_filled', 'vehicle_catalog', v_old.id::text, to_jsonb(v_old),
          to_jsonb(v_old) || jsonb_build_object(
            'engine_code', 'KF', 'engine_displacement_cc', 658, 'engine_displacement_l', 0.658,
            'fuel_category', 'Gas', 'fuel_type', 'Petrol',
            'market', 'JP', 'market_source', 'manual', 'market_evidence', v_market_evidence,
            'added_from_manual_id', v_book_2011,
            'production_end_year', 2021, 'production_end_month', 11,
            'reason', 'BU-ENG-36: the 2011 book prints KF (ターボ車以外), 無鉛ガソリン and 658 cc; the 2021-12 book starts the next generation in 2021-12'));

  update public.vehicle_catalog
  set engine_code = 'KF',
      engine_family_id = v_engine_family,
      engine_displacement_cc = 658,
      engine_displacement_l = 0.658,
      fuel_category = 'Gas',
      fuel_type = 'Petrol',
      market = 'JP',
      market_source = 'manual',
      market_evidence = v_market_evidence,
      added_from_manual_id = v_book_2011,
      production_end_year = 2021,
      production_end_month = 11,
      updated_at = now()
  where id = '4412b252-7ed9-4b4d-adb7-b83c3543f910';

  ---------------------------------------------------------------- 2. the book's turbo KF car (same book, second car)
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_type, engine_displacement_cc, engine_displacement_l,
    fuel_category, fuel_type, drivetrain, transmission, body_type, vehicle_class,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, engine_family_id, market, market_source, market_evidence, added_from_manual_id,
    source, status, created_at, updated_at
  )
  select v_turbo_id, v_old.make, v_old.model, v_old.chassis_code, 'KF', 'Turbo', 658, 0.658,
         'Gas', 'Petrol', v_old.drivetrain, v_old.transmission, v_old.body_type, coalesce(v_old.vehicle_class, 'car'),
         2011, 12, 2021, 11,
         v_old.platform_id, v_engine_family, 'JP', 'manual', v_market_evidence, v_book_2011,
         coalesce(v_old.source, 'manual'), coalesce(v_old.status, 'active'), now(), now();

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_36_pixis_turbo_car_created', 'vehicle_catalog', v_turbo_id::text, null, to_jsonb(c)
  from public.vehicle_catalog c where c.id = v_turbo_id;

  ---------------------------------------------------------------- 3. the later generation's cars (the 2021-12 book)
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_type, engine_displacement_cc, engine_displacement_l,
    fuel_category, fuel_type, drivetrain, body_type, vehicle_class,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, engine_family_id, market, market_source, market_evidence, added_from_manual_id,
    source, status, created_at, updated_at
  ) values
  (v_s700_id, 'Toyota', 'Pixis Van', 'S700M', 'KF', null, 658, 0.658,
   'Gas', 'Petrol', 'FR', null, 'car',
   2021, 12, null, null,
   v_fam_s700, v_engine_family,
   'JP', 'manual', v_market_evidence_2021, v_book_2021,
   'manual', 'active', now(), now()),
  (v_s710_id, 'Toyota', 'Pixis Van', 'S710M', 'KF', null, 658, 0.658,
   'Gas', 'Petrol', '4WD', null, 'car',
   2021, 12, null, null,
   v_fam_s710, v_engine_family,
   'JP', 'manual', v_market_evidence_2021, v_book_2021,
   'manual', 'active', now(), now());

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_36_pixis_new_generation_car_created', 'vehicle_catalog', c.id::text, null, to_jsonb(c)
  from public.vehicle_catalog c where c.id in (v_s700_id, v_s710_id);

  ---------------------------------------------------------------- 4. move the later books onto them; save every printed engine
  -- The 7 later-generation books: their cars are S700M (main) and S710M (also covered).
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_36_pixis_later_book_moved', 'maintenance_manual', m.id::text, to_jsonb(m),
         to_jsonb(m) || jsonb_build_object('platform_id', v_fam_s700, 'extra_platform_ids', jsonb_build_array(v_fam_s710),
                                           'engine_codes', jsonb_build_array('KF'))
  from public.maintenance_manual m
  where m.id in ('568fda87-c88a-4d32-a49b-3beb21a17c39','fd5c4bdd-4504-4b18-942d-e9458e2587af',
                 'e8c470cf-44ad-4ddd-a866-e070cdd7c9bf','926c5ea3-4bdb-49ca-9f04-aca06ee3e724',
                 'a8043997-0041-4d3d-a209-01b45f810c05','9526afb3-346f-4e4a-a21b-1b3c94f73c9c',
                 'd5ff127b-96c8-4d82-b702-a79ad16af243');

  update public.maintenance_manual
  set platform_id = v_fam_s700,
      extra_platform_ids = array[v_fam_s710],
      engine_codes = array['KF'],
      updated_at = now()
  where id in ('568fda87-c88a-4d32-a49b-3beb21a17c39','fd5c4bdd-4504-4b18-942d-e9458e2587af',
               'e8c470cf-44ad-4ddd-a866-e070cdd7c9bf','926c5ea3-4bdb-49ca-9f04-aca06ee3e724',
               'a8043997-0041-4d3d-a209-01b45f810c05','9526afb3-346f-4e4a-a21b-1b3c94f73c9c',
               'd5ff127b-96c8-4d82-b702-a79ad16af243');

  -- The 10 older-generation books: they stay on the 2011 family, end where the later generation starts (the later
  -- generation's first book proves it), and save the KF their pages print. Without the end date an older book's run
  -- would reach "now" and its values would tick the new cars too.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_36_pixis_older_book_engine_saved', 'maintenance_manual', m.id::text, to_jsonb(m),
         to_jsonb(m) || jsonb_build_object('engine_codes', jsonb_build_array('KF'),
                                           'year_to', 2021, 'month_to', 11)
  from public.maintenance_manual m
  where m.id in ('eb1088a4-9a3b-4007-beaa-8e5a412366e0','12ad5acd-1ecd-49e3-b957-b3ce35210bd2',
                 '1d084a6b-e252-46a8-803c-b63bfe2161da','414204c7-6543-4e99-b249-ed4f5021096c',
                 '53311efe-9655-47da-8f82-abb087f09cab','29e99a0d-3967-48a8-ab6d-7c77e5ffd712',
                 '0f13cd83-18b0-4237-9013-0ca896a36279','8446d9ef-1923-43e2-8673-6fc1d7b1cd5b',
                 '2eace531-fa8a-4487-a429-3e926791433a','dcf8635c-fce8-4a0f-bd7f-91f9a4d0579e');

  update public.maintenance_manual
  set engine_codes = array['KF'],
      year_to = 2021,
      month_to = 11,
      updated_at = now()
  where id in ('eb1088a4-9a3b-4007-beaa-8e5a412366e0','12ad5acd-1ecd-49e3-b957-b3ce35210bd2',
               '1d084a6b-e252-46a8-803c-b63bfe2161da','414204c7-6543-4e99-b249-ed4f5021096c',
               '53311efe-9655-47da-8f82-abb087f09cab','29e99a0d-3967-48a8-ab6d-7c77e5ffd712',
               '0f13cd83-18b0-4237-9013-0ca896a36279','8446d9ef-1923-43e2-8673-6fc1d7b1cd5b',
               '2eace531-fa8a-4487-a429-3e926791433a','dcf8635c-fce8-4a0f-bd7f-91f9a4d0579e');

  ---------------------------------------------------------------- 5. the BEV car, from its own book
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_36_pixis_bev_car_filled', 'vehicle_catalog', v_bev.id::text, to_jsonb(v_bev),
          to_jsonb(v_bev) || jsonb_build_object(
            'chassis_code', 'S781M', 'engine_code', '1CG',
            'fuel_category', 'Electric', 'fuel_type', 'Electric', 'drivetrain', 'FR',
            'market', 'JP', 'market_source', 'manual', 'market_evidence', v_market_evidence_bev,
            'added_from_manual_id', v_book_bev,
            'reason', 'BU-ENG-36: the BEV book prints 型式 S781M and 電動機型式 1CG, 2WD 車（後輪駆動）'));

  update public.vehicle_catalog
  set chassis_code = 'S781M',
      engine_code = '1CG',
      fuel_category = 'Electric',
      fuel_type = 'Electric',
      drivetrain = 'FR',
      market = 'JP',
      market_source = 'manual',
      market_evidence = v_market_evidence_bev,
      added_from_manual_id = v_book_bev,
      updated_at = now()
  where id = '5afcdd0f-05e6-4bc4-af3c-5bec769b8640';

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_36_pixis_bev_book_engine_saved', 'maintenance_manual', m.id::text, to_jsonb(m),
         to_jsonb(m) || jsonb_build_object('engine_codes', jsonb_build_array('1CG'))
  from public.maintenance_manual m where m.id = v_book_bev;

  update public.maintenance_manual
  set engine_codes = array['1CG'], updated_at = now()
  where id = v_book_bev;

  ---------------------------------------------------------------- after: the paste must have changed exactly this
  select count(*) into v_n from public.vehicle_catalog
  where platform_id = v_fam_2011 and merged_into_id is null
    and upper(coalesce(engine_code, '')) = 'KF' and engine_displacement_cc = 658
    and market = 'JP' and added_from_manual_id = v_book_2011;
  if v_n <> 2 then
    raise exception 'after the fix, the PIXIS VAN family should hold the two KF cars from the 2011 book; found %. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where id in (v_s700_id, v_s710_id) and upper(coalesce(engine_code, '')) = 'KF'
    and upper(coalesce(chassis_code, '')) in ('S700M', 'S710M') and market = 'JP' and production_start_year = 2021;
  if v_n <> 2 then
    raise exception 'the two later-generation cars were not written as guarded. Rolled back.';
  end if;
  select count(*) into v_n from public.maintenance_manual
  where make = 'Toyota' and model = 'Pixis Van' and engine_codes is null;
  if v_n <> 0 then
    raise exception '% Pixis Van book(s) still have null engine_codes. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where id in ('eb1088a4-9a3b-4007-beaa-8e5a412366e0','12ad5acd-1ecd-49e3-b957-b3ce35210bd2',
               '1d084a6b-e252-46a8-803c-b63bfe2161da','414204c7-6543-4e99-b249-ed4f5021096c',
               '53311efe-9655-47da-8f82-abb087f09cab','29e99a0d-3967-48a8-ab6d-7c77e5ffd712',
               '0f13cd83-18b0-4237-9013-0ca896a36279','8446d9ef-1923-43e2-8673-6fc1d7b1cd5b',
               '2eace531-fa8a-4487-a429-3e926791433a','dcf8635c-fce8-4a0f-bd7f-91f9a4d0579e')
    and year_to = 2021 and month_to = 11 and engine_codes = array['KF'];
  if v_n <> 10 then
    raise exception 'the 10 older books were not ended at 2021-11 with KF. Rolled back.';
  end if;
  select count(*) into v_n from public.maintenance_manual
  where id in ('568fda87-c88a-4d32-a49b-3beb21a17c39','fd5c4bdd-4504-4b18-942d-e9458e2587af',
               'e8c470cf-44ad-4ddd-a866-e070cdd7c9bf','926c5ea3-4bdb-49ca-9f04-aca06ee3e724',
               'a8043997-0041-4d3d-a209-01b45f810c05','9526afb3-346f-4e4a-a21b-1b3c94f73c9c',
               'd5ff127b-96c8-4d82-b702-a79ad16af243')
    and platform_id = v_fam_s700 and extra_platform_ids = array[v_fam_s710] and engine_codes = array['KF'];
  if v_n <> 7 then
    raise exception 'the 7 later-generation books were not moved onto S700M / S710M. Rolled back.';
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where id = v_bev.id and chassis_code = 'S781M' and engine_code = '1CG' and market = 'JP'
    and added_from_manual_id = v_book_bev;
  if v_n <> 1 then
    raise exception 'the BEV car was not filled as guarded. Rolled back.';
  end if;
end $do$;

-- The report the owner reads after pasting.
select 'car 4412b252 (2011, non-turbo)' as what,
       make || ' ' || model || coalesce(' ' || chassis_code, '') as car,
       coalesce(engine_code, '—') || ' · ' || coalesce(engine_displacement_cc::text, '—') || ' cc · ' ||
       coalesce(engine_type, 'non-turbo') || ' · ' || coalesce(market, '—') ||
       ' · ' || coalesce(production_start_year::text || '-' || production_start_month::text, '—') ||
       ' → ' || coalesce(production_end_year::text || '-' || lpad(production_end_month::text, 2, '0'), 'now') as facts
from public.vehicle_catalog where id = '4412b252-7ed9-4b4d-adb7-b83c3543f910'
union all
select 'car created from the same book',
       make || ' ' || model || coalesce(' ' || chassis_code, ''),
       coalesce(engine_code, '—') || ' · ' || coalesce(engine_displacement_cc::text, '—') || ' cc · ' ||
       coalesce(engine_type, 'non-turbo') || ' · ' || coalesce(market, '—') ||
       ' · ' || coalesce(production_start_year::text || '-' || production_start_month::text, '—') ||
       ' → ' || coalesce(production_end_year::text || '-' || lpad(production_end_month::text, 2, '0'), 'now')
from public.vehicle_catalog
where make = 'Toyota' and model = 'Pixis Van' and engine_type ilike 'turbo' and platform_id = '11f02538-a956-4aee-8e4a-f75f44f9bd1f'
union all
select 'car created from the 2021-12 book',
       make || ' ' || model || coalesce(' ' || chassis_code, ''),
       coalesce(engine_code, '—') || ' · ' || coalesce(engine_displacement_cc::text, '—') || ' cc · ' ||
       coalesce(engine_type, 'non-turbo') || ' · ' || coalesce(market, '—') ||
       ' · ' || coalesce(production_start_year::text || '-' || production_start_month::text, '—') ||
       ' → ' || coalesce(production_end_year::text || '-' || lpad(production_end_month::text, 2, '0'), 'now')
from public.vehicle_catalog
where make = 'Toyota' and model = 'Pixis Van' and chassis_code in ('S700M', 'S710M')
union all
select 'BEV car from its book',
       make || ' ' || model || coalesce(' ' || chassis_code, ''),
       coalesce(engine_code, '—') || ' · ' || coalesce(market, '—') || ' · ' || coalesce(drivetrain, '—')
from public.vehicle_catalog where id = '5afcdd0f-05e6-4bc4-af3c-5bec769b8640';

select 'Pixis Van books' as books,
       count(*) filter (where model = 'Pixis Van') as pixis_books,
       count(*) filter (where engine_codes is null) as books_without_engine_codes,
       count(*) filter (where platform_id = '11f02538-a956-4aee-8e4a-f75f44f9bd1f') as on_2011_family,
       count(*) filter (where platform_id = (select id from public.vehicle_platform where maker = 'Toyota' and upper(code) = 'S700M')) as on_2021_family
from public.maintenance_manual where make = 'Toyota' and model like 'Pixis Van%';

select 'audit rows' as audit, count(*) as rows
from public.dominion_audit_log where action like 'bu_eng_36_%';

commit;

-- ============================================================================
-- BU-ENG-37 — the Pixis Van 2021-12 books print FOUR cars, and the catalogue makes two (30 Nov 2026)
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- A DATA FIX: no migration file, no schema_migrations line, no logbook row. Nothing in the schema changes.
--
-- The manual is law: every car the book's table prints is its own car. `pixisvan_202112.pdf` PDF p.407 (printed p.403),
-- 車両仕様, prints FOUR rows:
--   S700M  KF-VE（ガソリン）  2WD 車（後輪駆動）
--   S700M  KF-VET（ガソリン） 2WD 車（後輪駆動）
--   S710M  KF-VE（ガソリン）  4WD 車（4 輪駆動）
--   S710M  KF-VET（ガソリン） 4WD 車（4 輪駆動）
-- Every later Pixis Van book in the folder prints the same four rows on its 車両仕様 page (read 30 Nov 2026 with
-- pdf.js + apps/admin/public/pdfjs-cmaps; the page and edition of each book are recorded in
-- docs/manuals-bulk-upload-audit.md, BU-ENG-37):
--   pixisvan_202201.pdf (MB5252, 2022年1月26日 初版)                        PDF p.407 (printed 403)
--   PIXIS-VAN_OM_JP_MB5256_6_2401.pdf (MB5256, 2022年4月8日 初版 / 6版 2024年1月25日) PDF p.407 (printed 403)
--   PIXIS-VAN_OM_JP_MB5096_1_2409.pdf (MB5096, 2024年9月2日 初版)            PDF p.407 (printed 403)
--   PIXIS-VAN_OM_JP_MB5265_2_2506.pdf (MB5265, 2024年11月4日 初版 / 2版 2025年6月20日) PDF p.405 (printed 401)
--   PIXIS-VAN_OM_JP_MB5265_3_2602.pdf (MB5265, 2024年11月4日 初版 / 3版 2026年2月17日) PDF p.405 (printed 401)
--   PIXIS-VAN_OM_JP_MB5285_1_2606.pdf (MB5285, 2026-06)                       PDF p.409 (printed 405)
--
-- What went wrong (BU-ENG-36's "one-family condensation"): the code made ONE car per model code with the engine family
-- `KF` (engine_code "KF"), and this paste's predecessor wrote the same two rows, S700M KF and S710M KF. A value the
-- book tags `KF-VET` or ターボ車 therefore has no turbo car to go on, and a value tagged `KF-VE` never ticks a `KF`
-- car, because engine codes match whole. Nothing wrong was written: those values wait with no car.
--
-- Live state this file was written against (read-only, 30 Nov 2026, 09:0x America/Jamaica; the owner pasted
-- docs/manuals_pixis_van_repair_LIVE_apply.sql before this file was written, so BU-ENG-36's paste IS applied):
--   cars (5 Toyota Pixis Van, all market JP, all added_from_manual_id set):
--     4412b252-7ed9-4b4d-adb7-b83c3543f910  2011 non-turbo  KF       family PIXIS VAN 11f02538  2011-12 → 2021-11
--     3f016dd3-2742-448e-8247-fef62d387112  2011 turbo      KF Turbo family PIXIS VAN 11f02538  2011-12 → 2021-11
--     42f00040-7a7e-472d-bda2-09731d25912c  S700M  KF  FR    family S700M  4a40f456  2021-12 → now
--     dfbfb724-8742-49ad-940f-fbd149756409  S710M  KF  4WD   family S710M  00fe9c3e  2021-12 → now
--     5afcdd0f-05e6-4bc4-af3c-5bec769b8640  Pixis Van (BEV) S781M 1CG FR  family PIXIS VAN (BEV) 13c8b063  2026-02
--   books (18): the 10 older (2011-12 … 2020-09) on 11f02538 with engine_codes ["KF"] and year_to 2021-11; the 7 later
--     (2021-12 … 2026-06) on 4a40f456 with extra_platform_ids [00fe9c3e] and engine_codes ["KF"]; the BEV book
--     bc037ad9 on 13c8b063 with ["1CG"].
--   values: 595 draft rows in these books, 0 approved. 155 draft rows tick the S700M car and 162 tick the S710M car;
--     none of them names an engine or a turbo word, so changing the engine code under them keeps every tick true.
--     140 draft rows tick the 2011 cars, which this paste does not touch.
--   no Toyota Pixis Van car carries a `KF-…` engine code yet.
--
-- What it does, in this order:
--   1. the S700M car's engine_code becomes `KF-VE` — the book's own non-turbo code on that row.
--   2. the S710M car's engine_code becomes `KF-VE`.
--   3. a `KF-VET` turbo twin is added to each family, copied from its own sibling (same chassis, family, 658 cc,
--      Gas/Petrol, drive, market, page and book), stamped engine_type `Turbo`.
--   4. the 7 later-generation books save engine_codes ["KF-VE","KF-VET"] — exactly what their p.407 table prints.
--   5. the 10 older-generation books keep ["KF"]: the 2011 book prints `KF型（ターボ車以外）` / `KF型（ターボ車）` with
--      no 型式 table, and its two cars (told apart by engine_type) stay exactly as BU-ENG-35 made them.
--
-- Every change is guarded: the paste stops (and rolls back) if any row is not the state read above, if any value of
-- these books is approved, or if a value that ticks a car being changed names an engine or a turbo word (that value
-- would have to be re-read first). Every change writes a dominion_audit_log row. A failed guard rolls the whole paste
-- back. Undo: revert docs and re-paste; each changed row's "before" JSON in dominion_audit_log holds it as it was.
-- ============================================================================

begin;

do $do$
declare
  v_s700 public.vehicle_catalog%rowtype;
  v_s710 public.vehicle_catalog%rowtype;
  v_old2011 public.vehicle_catalog%rowtype;
  v_turbo2011 public.vehicle_catalog%rowtype;
  v_bev public.vehicle_catalog%rowtype;
  v_n integer;
  v_turbo_s700 uuid := gen_random_uuid();
  v_turbo_s710 uuid := gen_random_uuid();
  v_book_2021 constant uuid := '568fda87-c88a-4d32-a49b-3beb21a17c39';
  v_fam_2011 constant uuid := '11f02538-a956-4aee-8e4a-f75f44f9bd1f';
  v_fam_bev constant uuid := '13c8b063-0c31-4666-bb2c-b4b2f86312cf';
  v_fam_s700 constant uuid := '4a40f456-7225-4f7f-8fbc-4453a300c28b';
  v_fam_s710 constant uuid := '00fe9c3e-bbd8-4563-9144-47445aedea02';
  v_older constant uuid[] := array[
    'eb1088a4-9a3b-4007-beaa-8e5a412366e0','12ad5acd-1ecd-49e3-b957-b3ce35210bd2',
    '1d084a6b-e252-46a8-803c-b63bfe2161da','414204c7-6543-4e99-b249-ed4f5021096c',
    '53311efe-9655-47da-8f82-abb087f09cab','29e99a0d-3967-48a8-ab6d-7c77e5ffd712',
    '0f13cd83-18b0-4237-9013-0ca896a36279','8446d9ef-1923-43e2-8673-6fc1d7b1cd5b',
    '2eace531-fa8a-4487-a429-3e926791433a','dcf8635c-fce8-4a0f-bd7f-91f9a4d0579e']::uuid[];
  v_later constant uuid[] := array[
    '568fda87-c88a-4d32-a49b-3beb21a17c39','fd5c4bdd-4504-4b18-942d-e9458e2587af',
    'e8c470cf-44ad-4ddd-a866-e070cdd7c9bf','926c5ea3-4bdb-49ca-9f04-aca06ee3e724',
    'a8043997-0041-4d3d-a209-01b45f810c05','9526afb3-346f-4e4a-a21b-1b3c94f73c9c',
    'd5ff127b-96c8-4d82-b702-a79ad16af243']::uuid[];
  v_book_bev constant uuid := 'bc037ad9-42cd-4400-9169-5aadcf716e71';
begin
  ---------------------------------------------------------------- guards: the exact live state read above
  select * into v_s700 from public.vehicle_catalog
  where id = '42f00040-7a7e-472d-bda2-09731d25912c' for update;
  if not found then
    raise exception 'the S700M Pixis Van car (42f00040) is not there: this paste is for the state read on 30 Nov. Nothing changed.';
  end if;
  if v_s700.make <> 'Toyota' or v_s700.model <> 'Pixis Van' or v_s700.chassis_code <> 'S700M'
     or upper(coalesce(v_s700.engine_code, '')) <> 'KF' or v_s700.engine_type is not null
     or v_s700.drivetrain <> 'FR' or v_s700.market <> 'JP' or v_s700.platform_id <> v_fam_s700
     or v_s700.engine_displacement_cc <> 658
     or v_s700.production_start_year <> 2021 or v_s700.production_start_month <> 12
     or v_s700.production_end_year is not null or v_s700.merged_into_id is not null then
    raise exception 'the S700M car is not the KF / FR 2021-12 row this file guards: %', to_jsonb(v_s700);
  end if;

  select * into v_s710 from public.vehicle_catalog
  where id = 'dfbfb724-8742-49ad-940f-fbd149756409' for update;
  if not found then
    raise exception 'the S710M Pixis Van car (dfbfb724) is not there: this paste is for the state read on 30 Nov. Nothing changed.';
  end if;
  if v_s710.make <> 'Toyota' or v_s710.model <> 'Pixis Van' or v_s710.chassis_code <> 'S710M'
     or upper(coalesce(v_s710.engine_code, '')) <> 'KF' or v_s710.engine_type is not null
     or v_s710.drivetrain <> '4WD' or v_s710.market <> 'JP' or v_s710.platform_id <> v_fam_s710
     or v_s710.engine_displacement_cc <> 658
     or v_s710.production_start_year <> 2021 or v_s710.production_start_month <> 12
     or v_s710.production_end_year is not null or v_s710.merged_into_id is not null then
    raise exception 'the S710M car is not the KF / 4WD 2021-12 row this file guards: %', to_jsonb(v_s710);
  end if;

  -- The two 2011 cars and the BEV car are NOT part of this fix: guard them so the paste can never mix generations.
  select * into v_old2011 from public.vehicle_catalog
  where id = '4412b252-7ed9-4b4d-adb7-b83c3543f910' for update;
  if not found or v_old2011.engine_code <> 'KF' or v_old2011.engine_type is not null
     or v_old2011.platform_id <> v_fam_2011 or v_old2011.production_end_year <> 2021
     or v_old2011.production_end_month <> 11 then
    raise exception 'the 2011 Pixis Van car is not the KF non-turbo 2011-12 → 2021-11 row this file guards: %', to_jsonb(v_old2011);
  end if;
  select * into v_turbo2011 from public.vehicle_catalog
  where id = '3f016dd3-2742-448e-8247-fef62d387112' for update;
  if not found or v_turbo2011.engine_code <> 'KF' or v_turbo2011.engine_type is distinct from 'Turbo'
     or v_turbo2011.platform_id <> v_fam_2011 then
    raise exception 'the 2011 Pixis Van turbo car is not the KF Turbo row this file guards: %', to_jsonb(v_turbo2011);
  end if;
  select * into v_bev from public.vehicle_catalog
  where id = '5afcdd0f-05e6-4bc4-af3c-5bec769b8640' for update;
  if not found or v_bev.model <> 'Pixis Van (BEV)' or v_bev.chassis_code <> 'S781M'
     or v_bev.engine_code <> '1CG' or v_bev.platform_id <> v_fam_bev then
    raise exception 'the BEV Pixis Van car is not the S781M / 1CG row this file guards: %', to_jsonb(v_bev);
  end if;

  select count(*) into v_n from public.vehicle_catalog
  where platform_id = v_fam_s700 and merged_into_id is null;
  if v_n <> 1 then
    raise exception 'the S700M family holds % cars, not the one this file guards: this paste is for the state read on 30 Nov. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where platform_id = v_fam_s710 and merged_into_id is null;
  if v_n <> 1 then
    raise exception 'the S710M family holds % cars, not the one this file guards: this paste is for the state read on 30 Nov. Nothing changed.', v_n;
  end if;
  -- A partially applied paste would have made these already.
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model like 'Pixis Van%' and engine_code ilike 'KF-%';
  if v_n <> 0 then
    raise exception 'a Pixis Van car with a KF-… engine code already exists: this paste looks already applied. Nothing changed.';
  end if;

  select count(*) into v_n from public.vehicle_platform
  where id = v_fam_s700 and maker = 'Toyota' and upper(code) = 'S700M' and parent_id is null;
  if v_n <> 1 then
    raise exception 'family 4a40f456 is not the S700M family this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_platform
  where id = v_fam_s710 and maker = 'Toyota' and upper(code) = 'S710M' and parent_id is null;
  if v_n <> 1 then
    raise exception 'family 00fe9c3e is not the S710M family this file guards. Nothing changed.';
  end if;

  -- The 17 Pixis Van books (10 older + 7 later) and the 1 BEV book, all exactly as read.
  select count(*) into v_n from public.maintenance_manual
  where id = any(v_older) and make = 'Toyota' and model = 'Pixis Van' and platform_id = v_fam_2011
    and market = 'JP' and engine_codes = array['KF']
    and year_to = 2021 and month_to = 11 and coalesce(array_length(extra_platform_ids, 1), 0) = 0;
  if v_n <> 10 then
    raise exception 'expected 10 older-generation JP Pixis Van books ending 2021-11 with KF, found %: the batch is not the state read on 30 Nov. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where id = any(v_later) and make = 'Toyota' and model = 'Pixis Van' and platform_id = v_fam_s700
    and extra_platform_ids = array[v_fam_s710] and market = 'JP' and engine_codes = array['KF'];
  if v_n <> 7 then
    raise exception 'expected 7 later-generation JP Pixis Van books on S700M / S710M with KF, found %: the batch is not the state read on 30 Nov. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where id = v_book_bev and make = 'Toyota' and model = 'Pixis Van (BEV)' and platform_id = v_fam_bev
    and market = 'JP' and engine_codes = array['1CG'];
  if v_n <> 1 then
    raise exception 'the BEV book is not the JP book with 1CG this file guards. Nothing changed.';
  end if;

  -- No value is approved. Approve no Pixis Van value until the paste's report reads right.
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model like 'Pixis Van%' and r.status in ('active', 'approved');
  if v_n <> 0 then
    raise exception '% Pixis Van value(s) are already approved: approve no value from this batch, and run the fix before approving any. Nothing changed.', v_n;
  end if;
  -- A value that already ticks a car whose engine this paste changes, and whose own words name an engine or a turbo car,
  -- would have to be re-read against the new code first. Read live: none does (the ticks are ordinary untagged rows).
  select count(*) into v_n from public.maintenance_manual_spec_row r
  where ('42f00040-7a7e-472d-bda2-09731d25912c'::uuid = any(coalesce(r.version_ids, '{}'::uuid[]))
         or 'dfbfb724-8742-49ad-940f-fbd149756409'::uuid = any(coalesce(r.version_ids, '{}'::uuid[])))
    and (coalesce(r.key, '') || ' ' || coalesce(r.applies_to, '') || ' ' || coalesce(r.value::text, '')) ~* 'KF|ターボ|turbo';
  if v_n <> 0 then
    raise exception '% value(s) tick a car whose engine this paste changes and name an engine or a turbo car: re-read those values first. Nothing changed.', v_n;
  end if;

  ---------------------------------------------------------------- 1 + 2. the two cars the book prints as KF-VE
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_37_pixis_kfve_engine_set', 'vehicle_catalog', c.id::text, to_jsonb(c),
         to_jsonb(c) || jsonb_build_object(
           'engine_code', 'KF-VE',
           'reason', 'BU-ENG-37: the book prints S700M / S710M with KF-VE（ガソリン） and KF-VET（ガソリン）; this row is the KF-VE car (PDF p. 407, printed p. 403)')
  from public.vehicle_catalog c where c.id in (v_s700.id, v_s710.id);

  update public.vehicle_catalog
  set engine_code = 'KF-VE', updated_at = now()
  where id in (v_s700.id, v_s710.id);

  ---------------------------------------------------------------- 3. the KF-VET turbo twin of each family
  -- Copied from its own sibling row, so nothing is guessed: same chassis, family, engine family, 658 cc, fuel, drive,
  -- dates, market, evidence and book. Only the engine code and the turbo word are the book's other row.
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_type, engine_displacement_cc, engine_displacement_l,
    fuel_category, fuel_type, drivetrain, transmission, body_type, vehicle_class, doors, seating_capacity,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, engine_family_id, market, market_source, market_evidence, added_from_manual_id,
    source, status, created_at, updated_at
  )
  select v_turbo_s700, s.make, s.model, s.chassis_code, 'KF-VET', 'Turbo', s.engine_displacement_cc, s.engine_displacement_l,
         s.fuel_category, s.fuel_type, s.drivetrain, s.transmission, s.body_type, s.vehicle_class, s.doors, s.seating_capacity,
         s.production_start_year, s.production_start_month, s.production_end_year, s.production_end_month,
         s.platform_id, s.engine_family_id, s.market, s.market_source, s.market_evidence, v_book_2021,
         s.source, s.status, now(), now()
  from public.vehicle_catalog s where s.id = v_s700.id;

  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_type, engine_displacement_cc, engine_displacement_l,
    fuel_category, fuel_type, drivetrain, transmission, body_type, vehicle_class, doors, seating_capacity,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, engine_family_id, market, market_source, market_evidence, added_from_manual_id,
    source, status, created_at, updated_at
  )
  select v_turbo_s710, s.make, s.model, s.chassis_code, 'KF-VET', 'Turbo', s.engine_displacement_cc, s.engine_displacement_l,
         s.fuel_category, s.fuel_type, s.drivetrain, s.transmission, s.body_type, s.vehicle_class, s.doors, s.seating_capacity,
         s.production_start_year, s.production_start_month, s.production_end_year, s.production_end_month,
         s.platform_id, s.engine_family_id, s.market, s.market_source, s.market_evidence, v_book_2021,
         s.source, s.status, now(), now()
  from public.vehicle_catalog s where s.id = v_s710.id;

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_37_pixis_kfvet_car_created', 'vehicle_catalog', c.id::text, null, to_jsonb(c)
  from public.vehicle_catalog c where c.id in (v_turbo_s700, v_turbo_s710);

  ---------------------------------------------------------------- 4. the later books save what their page prints
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_37_pixis_later_book_engines_saved', 'maintenance_manual', m.id::text, to_jsonb(m),
         to_jsonb(m) || jsonb_build_object('engine_codes', jsonb_build_array('KF-VE', 'KF-VET'))
  from public.maintenance_manual m where m.id = any(v_later);

  update public.maintenance_manual
  set engine_codes = array['KF-VE', 'KF-VET'], updated_at = now()
  where id = any(v_later);

  ---------------------------------------------------------------- after: the paste must have changed exactly this
  select count(*) into v_n from public.vehicle_catalog
  where platform_id = v_fam_s700 and merged_into_id is null
    and upper(engine_code) = 'KF-VE' and engine_type is null and drivetrain = 'FR' and market = 'JP';
  if v_n <> 1 then
    raise exception 'after the fix, the S700M family should hold one KF-VE car; found %. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where platform_id = v_fam_s700 and merged_into_id is null
    and upper(engine_code) = 'KF-VET' and engine_type = 'Turbo' and drivetrain = 'FR'
    and engine_displacement_cc = 658 and market = 'JP' and added_from_manual_id = v_book_2021;
  if v_n <> 1 then
    raise exception 'after the fix, the S700M family should hold one KF-VET turbo car; found %. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where platform_id = v_fam_s710 and merged_into_id is null
    and upper(engine_code) in ('KF-VE', 'KF-VET') and drivetrain = '4WD' and market = 'JP';
  if v_n <> 2 then
    raise exception 'after the fix, the S710M family should hold its KF-VE and KF-VET cars; found %. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Pixis Van' and upper(engine_code) = 'KF';
  if v_n <> 2 then
    raise exception 'the two 2011 KF cars must stay as they were (found %): this paste never touches the older generation. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where id = any(v_later) and engine_codes = array['KF-VE', 'KF-VET'];
  if v_n <> 7 then
    raise exception 'the 7 later-generation books were not saved with KF-VE + KF-VET. Rolled back.';
  end if;
  select count(*) into v_n from public.maintenance_manual
  where id = any(v_older) and engine_codes = array['KF'] and year_to = 2021 and month_to = 11;
  if v_n <> 10 then
    raise exception 'the 10 older-generation books must keep KF and end at 2021-11. Rolled back.';
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where id = v_bev.id and chassis_code = 'S781M' and engine_code = '1CG';
  if v_n <> 1 then
    raise exception 'the BEV car must stay the S781M / 1CG row it was. Rolled back.';
  end if;
end $do$;

-- The report the owner reads after pasting: the four cars the book prints.
select 'S700M · KF-VE' as book_row,
       make || ' ' || model || ' ' || chassis_code as car,
       engine_code || ' · ' || coalesce(engine_displacement_cc::text, '—') || ' cc · ' ||
       coalesce(engine_type, 'non-turbo') || ' · ' || coalesce(drivetrain, '—') || ' · ' || coalesce(market, '—') as facts
from public.vehicle_catalog
where id in ('42f00040-7a7e-472d-bda2-09731d25912c')
union all
select 'S700M · KF-VET', make || ' ' || model || ' ' || chassis_code,
       engine_code || ' · ' || coalesce(engine_displacement_cc::text, '—') || ' cc · ' ||
       coalesce(engine_type, 'non-turbo') || ' · ' || coalesce(drivetrain, '—') || ' · ' || coalesce(market, '—')
from public.vehicle_catalog
where make = 'Toyota' and model = 'Pixis Van' and chassis_code = 'S700M' and engine_code = 'KF-VET'
union all
select 'S710M · KF-VE', make || ' ' || model || ' ' || chassis_code,
       engine_code || ' · ' || coalesce(engine_displacement_cc::text, '—') || ' cc · ' ||
       coalesce(engine_type, 'non-turbo') || ' · ' || coalesce(drivetrain, '—') || ' · ' || coalesce(market, '—')
from public.vehicle_catalog
where id in ('dfbfb724-8742-49ad-940f-fbd149756409')
union all
select 'S710M · KF-VET', make || ' ' || model || ' ' || chassis_code,
       engine_code || ' · ' || coalesce(engine_displacement_cc::text, '—') || ' cc · ' ||
       coalesce(engine_type, 'non-turbo') || ' · ' || coalesce(drivetrain, '—') || ' · ' || coalesce(market, '—')
from public.vehicle_catalog
where make = 'Toyota' and model = 'Pixis Van' and chassis_code = 'S710M' and engine_code = 'KF-VET';

select 'Pixis Van books' as books,
       count(*) filter (where model = 'Pixis Van') as pixis_books,
       count(*) filter (where engine_codes = array['KF']) as books_with_kf,
       count(*) filter (where engine_codes = array['KF-VE', 'KF-VET']) as books_with_kf_ve_kf_vet,
       count(*) filter (where platform_id = '4a40f456-7225-4f7f-8fbc-4453a300c28b') as on_2021_family
from public.maintenance_manual where make = 'Toyota' and model like 'Pixis Van%';

select 'audit rows' as audit, count(*) as rows
from public.dominion_audit_log where action like 'bu_eng_37_%';

commit;

-- ============================================================================
-- BU-ENG-39 — the Lite Ace / Town Ace books decide which vehicles exist, and the catalogue is filled from them
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, no function change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 30 Nov 2026 ~14:45–15:05 UTC; every fact below is guarded before anything changes):
--   * Family b707cc77-2a20-4b60-b973-1a14f1a49c06 (code S402M, maker Toyota, no parent) holds exactly TWO cars:
--       - d38d4646-61a0-433e-b2ed-eff1dc39dfb6  Toyota Liteace  S402M 3SZ-VE Van 2WD
--       - a47706c4-b209-40f1-96d9-355c3b9841d9  Toyota Townace  S402M 3SZ-VE Van 2WD
--     both market NULL, build start 2008, no end, added_from_manual_id NULL, merged_into_id NULL.
--   * The five books are all on that family, market JP, status waiting_check, engine_codes ["3SZ-VE"],
--     extra_platform_ids empty:
--       28e08610 2010, models ["Liteace","Townace"];  da15dc8e 2012, models ["Liteace","Townace"];
--       68ed5ac4 2016-02, models NULL;  8463daee 2016-12, models NULL;  08de113c 2018-05, models NULL.
--   * 211 values in those books, ALL draft, ZERO approved (status 'active').
--   * S403M (catalogue car 2d78b2ab, "Toyota Town Ace owner's manual", market JP) starts 2020-06: that is where the
--     S402M generation ends.
--   * No car carries chassis S412M / S402U / S412U, and no family has those codes.
--
-- WHAT THE BOOKS PRINT (read with pdf.js + apps/admin/public/pdfjs-cmaps; all five print the SAME four rows):
--   LiteAce Truck\liteacetruck_201006.pdf  PDF p.222 (printed p.220) — 車両仕様
--     車両型式 エンジン 車両形状 駆動方式
--     S402M 3SZ-VE バン   FR （後輪駆動）
--     S412M        バン   4WD （4輪駆動）
--     S402U        トラック FR （後輪駆動）
--     S412U        トラック 4WD （4輪駆動）
--   liteacetruck_201204.pdf PDF p.234 (printed p.232) — the same four rows.
--   liteacetruck_201602.pdf PDF p.246 (printed p.244) — the same four rows.
--   liteacetruck_201612.pdf PDF p.246 (printed p.244) — the same four rows.
--   liteacetruck_201805.pdf PDF p.246 (printed p.244) — the same four rows.
--   The 2010 back page p.244, and the 2016/2018 back pages p.268, print `ライ トエース／タウンエース`: one book, both badges.
--   The five truck PDFs are byte-identical to the van files of the same date (same sha256), which is why they were
--   "Already in library" — the duplicate check is right and is NOT changed here.
--
-- WHAT IT DOES (one fix, BU-ENG-39):
--   1. Both S402M vans get market JP with the book's page as the evidence, and production end 2020-05 (S403M 2020-06).
--   2. Three families are created exactly as resolve_vehicle_catalog_links makes a printed code's family:
--      code S412M / S402U / S412U, label "Toyota · <code>", maker Toyota, no parent.
--   3. Six cars are created from the table's own rows, for both badges: S412M Van 4WD, S402U Truck FR, S412U Truck
--      4WD, each as Liteace and Townace. Body ("Van" / "Truck") and drive ("FR" / "4WD") are the row's own.
--      Engine 3SZ-VE and its family, displacement, fuel and generation are the catalogue's data of the same engine.
--   4. The three one-badge books get models ["Liteace","Townace"] (the 2010 and 2012 books already carry it), and
--      all five books get the three families as extra_platform_ids, so every section of the table is theirs.
--   5. The eight cars are queued for the car-match worker, which places the books' waiting values again.
--   6. Every change writes a dominion_audit_log row (before/after), and an after-check stops the paste if the
--      catalogue is not the state this file set out to make.
-- A failed guard rolls the whole paste back. Nothing is approved, and no value is moved by this file.
--
-- Order (owner): deploy fleet-ops (BU-ENG-40's library sections) and maintenance-manual-worker (BU-ENG-39's body
-- rule) FIRST, then paste this file. The worker re-places the waiting values within a minute.
-- ============================================================================

begin;

do $do$
declare
  -- The live rows this file guards, read 30 Nov 2026.
  v_fam_s402m uuid := 'b707cc77-2a20-4b60-b973-1a14f1a49c06';
  v_lite_van   uuid := 'd38d4646-61a0-433e-b2ed-eff1dc39dfb6';
  v_town_van   uuid := 'a47706c4-b209-40f1-96d9-355c3b9841d9';
  v_s403m_car  uuid := '2d78b2ab-3a63-4097-8a19-4a879df88381';
  v_engine_family uuid := '8122eeb4-ab6a-4b39-923a-42680248af64';

  v_book_2010 uuid := '28e08610-9b03-4b16-a426-2f21fa865fd3';
  v_book_2012 uuid := 'da15dc8e-4541-4b64-8f06-65fafb4074aa';
  v_book_201602 uuid := '68ed5ac4-2773-4584-b06f-be4cc36caf56';
  v_book_201612 uuid := '8463daee-b7a8-4cea-bc71-059f831e54dd';
  v_book_201805 uuid := '08de113c-22ea-4eef-b2ee-b00a0275e8fa';
  v_books uuid[] := array[
    '28e08610-9b03-4b16-a426-2f21fa865fd3'::uuid, 'da15dc8e-4541-4b64-8f06-65fafb4074aa'::uuid,
    '68ed5ac4-2773-4584-b06f-be4cc36caf56'::uuid, '8463daee-b7a8-4cea-bc71-059f831e54dd'::uuid,
    '08de113c-22ea-4eef-b2ee-b00a0275e8fa'::uuid];

  v_fam_s412m uuid := gen_random_uuid();
  v_fam_s402u uuid := gen_random_uuid();
  v_fam_s412u uuid := gen_random_uuid();

  v_car_s412m_lite uuid := gen_random_uuid();
  v_car_s412m_town uuid := gen_random_uuid();
  v_car_s402u_lite  uuid := gen_random_uuid();
  v_car_s402u_town  uuid := gen_random_uuid();
  v_car_s412u_lite  uuid := gen_random_uuid();
  v_car_s412u_town  uuid := gen_random_uuid();

  v_ev_s412m text := '型式 S412M バン 4WD（4輪駆動） — printed in "Toyota Lite Ace / Town Ace" owner''s manual, PDF p. 222 (printed p. 220); the 2012 (p. 234), 2016 (p. 246) and 2018 (p. 246) books print the same row';
  v_ev_s402u text := '型式 S402U トラック FR（後輪駆動） — printed in "Toyota Lite Ace / Town Ace" owner''s manual, PDF p. 222 (printed p. 220); the 2012 (p. 234), 2016 (p. 246) and 2018 (p. 246) books print the same row';
  v_ev_s412u text := '型式 S412U トラック 4WD（4輪駆動） — printed in "Toyota Lite Ace / Town Ace" owner''s manual, PDF p. 222 (printed p. 220); the 2012 (p. 234), 2016 (p. 246) and 2018 (p. 246) books print the same row';
  v_ev_s402m text := '型式 S402M 3SZ-VE バン FR（後輪駆動） — printed in "Toyota Lite Ace / Town Ace 2010" owner''s manual, PDF p. 222 (printed p. 220); the 2012 (p. 234), 2016 (p. 246) and 2018 (p. 246) books print the same row; S403M starts 2020-06';

  v_row jsonb;
  v_before_lite jsonb;
  v_before_town jsonb;
  v_before_books jsonb;
  v_n integer;
  v_book text;
begin
  ------------------------------------------------------------------ guards: the exact live state read above
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_39%';
  if v_n > 0 then
    raise exception 'BU-ENG-39 audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;

  select count(*) into v_n from public.vehicle_platform where upper(code) in ('S412M', 'S402U', 'S412U');
  if v_n <> 0 then
    raise exception 'a family with code S412M / S402U / S412U already exists: this paste looks already applied, or the catalogue changed. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog where upper(coalesce(chassis_code, '')) in ('S412M', 'S402U', 'S412U');
  if v_n <> 0 then
    raise exception 'a car with chassis S412M / S402U / S412U already exists: this paste looks already applied, or the catalogue changed. Nothing changed.';
  end if;

  select count(*) into v_n from public.vehicle_platform p
  where p.id = v_fam_s402m and p.code = 'S402M' and p.maker = 'Toyota' and p.parent_id is null;
  if v_n <> 1 then
    raise exception 'family b707cc77 is not the S402M / Toyota family this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog where platform_id = v_fam_s402m and merged_into_id is null;
  if v_n <> 2 then
    raise exception 'the S402M family holds % cars, not the two this file guards. Nothing changed.', v_n;
  end if;

  select to_jsonb(c) into v_before_lite from public.vehicle_catalog c where c.id = v_lite_van;
  if v_before_lite is null or v_before_lite ->> 'model' <> 'Liteace' or v_before_lite ->> 'chassis_code' <> 'S402M'
     or v_before_lite ->> 'engine_code' <> '3SZ-VE' or v_before_lite ->> 'body_type' <> 'Van'
     or v_before_lite ->> 'drivetrain' <> '2WD' or v_before_lite ->> 'market' is not null
     or (v_before_lite ->> 'production_start_year')::int <> 2008
     or v_before_lite ->> 'production_end_year' is not null or v_before_lite ->> 'production_end_month' is not null
     or v_before_lite ->> 'platform_id' <> v_fam_s402m::text
     or v_before_lite ->> 'added_from_manual_id' is not null or v_before_lite ->> 'merged_into_id' is not null then
    raise exception 'the Liteace S402M van is not the row read on 30 Nov (market null, 2008, no end): %', v_before_lite;
  end if;
  select to_jsonb(c) into v_before_town from public.vehicle_catalog c where c.id = v_town_van;
  if v_before_town is null or v_before_town ->> 'model' <> 'Townace' or v_before_town ->> 'chassis_code' <> 'S402M'
     or v_before_town ->> 'engine_code' <> '3SZ-VE' or v_before_town ->> 'body_type' <> 'Van'
     or v_before_town ->> 'drivetrain' <> '2WD' or v_before_town ->> 'market' is not null
     or (v_before_town ->> 'production_start_year')::int <> 2008
     or v_before_town ->> 'production_end_year' is not null or v_before_town ->> 'production_end_month' is not null
     or v_before_town ->> 'platform_id' <> v_fam_s402m::text
     or v_before_town ->> 'added_from_manual_id' is not null or v_before_town ->> 'merged_into_id' is not null then
    raise exception 'the Townace S402M van is not the row read on 30 Nov (market null, 2008, no end): %', v_before_town;
  end if;

  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_s403m_car and c.chassis_code = 'S403M' and c.production_start_year = 2020 and c.production_start_month = 6;
  if v_n <> 1 then
    raise exception 'the S403M car (2d78b2ab) is not the 2020-06 car that ends the S402M generation. Nothing changed.';
  end if;
  select count(*) into v_n from public.engine_family where id = v_engine_family and upper(code) = '3SZ-VE';
  if v_n <> 1 then
    raise exception 'the 3SZ-VE engine family (8122eeb4) is not there. Nothing changed.';
  end if;

  -- The five books: the same family, JP, waiting_check, engine 3SZ-VE, no extra families, no approved value.
  select count(*) into v_n from public.maintenance_manual m
  where m.id = any(v_books) and m.platform_id = v_fam_s402m and m.market = 'JP' and m.status = 'waiting_check'
    and m.engine_codes = array['3SZ-VE'] and coalesce(cardinality(m.extra_platform_ids), 0) = 0;
  if v_n <> 5 then
    raise exception 'the five Lite Ace / Town Ace books are not the rows read on 30 Nov (family, JP, waiting_check, 3SZ-VE, no extra family): % are.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id in (v_book_2010, v_book_2012) and m.models = array['Liteace', 'Townace'];
  if v_n <> 2 then
    raise exception 'the 2010 and 2012 books do not carry models ["Liteace","Townace"]. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id in (v_book_201602, v_book_201612, v_book_201805) and m.models is null;
  if v_n <> 3 then
    raise exception 'the 2016-02, 2016-12 and 2018-05 books are not the one-badge rows this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r where r.manual_id = any(v_books) and r.status = 'active';
  if v_n <> 0 then
    raise exception '% value(s) of these books are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  ------------------------------------------------------------------ 1. both S402M vans: JP, the book's page, and the end the books prove
  update public.vehicle_catalog
  set market = 'JP',
      market_source = 'manual',
      market_evidence = v_ev_s402m,
      production_end_year = 2020,
      production_end_month = 5,
      updated_at = now()
  where id in (v_lite_van, v_town_van);

  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_lite_van, v_town_van) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_39_van_market_and_end', 'vehicle_catalog',
            v_row ->> 'id',
            case when v_row ->> 'id' = v_lite_van::text then v_before_lite else v_before_town end,
            v_row);
  end loop;

  ------------------------------------------------------------------ 2. the three families a printed code makes (resolve_vehicle_catalog_links' own rule)
  insert into public.vehicle_platform (id, code, label, maker)
  values (v_fam_s412m, 'S412M', 'Toyota · S412M', 'Toyota'),
         (v_fam_s402u, 'S402U', 'Toyota · S402U', 'Toyota'),
         (v_fam_s412u, 'S412U', 'Toyota · S412U', 'Toyota');

  for v_row in select to_jsonb(p) from public.vehicle_platform p where p.id in (v_fam_s412m, v_fam_s402u, v_fam_s412u) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_39_family_created', 'vehicle_platform', v_row ->> 'id', null, v_row);
  end loop;

  ------------------------------------------------------------------ 3. the six cars the table prints, both badges, from the catalogue's own data
  -- The two S402M vans are the same engine and generation; only chassis, body and drive come from the table.
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel_type, fuel_category, fuel_grade, drivetrain, body_type, vehicle_class,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, added_from_manual_id,
    source, status, generation, created_at, updated_at
  )
  select v_car_s412m_lite, v.make, v.model, 'S412M', v.engine_code, v.engine_family_id,
         v.engine_displacement_cc, v.engine_displacement_l, v.fuel_type, v.fuel_category, v.fuel_grade,
         '4WD', 'Van', v.vehicle_class,
         2008, null::smallint, 2020, 5, v_fam_s412m, 'JP', 'manual', v_ev_s412m, v_book_2010,
         'manual', 'active', v.generation, now(), now()
  from public.vehicle_catalog v where v.id = v_lite_van
  union all
  select v_car_s412m_town, v.make, v.model, 'S412M', v.engine_code, v.engine_family_id,
         v.engine_displacement_cc, v.engine_displacement_l, v.fuel_type, v.fuel_category, v.fuel_grade,
         '4WD', 'Van', v.vehicle_class,
         2008, null::smallint, 2020, 5, v_fam_s412m, 'JP', 'manual', v_ev_s412m, v_book_2010,
         'manual', 'active', v.generation, now(), now()
  from public.vehicle_catalog v where v.id = v_town_van
  union all
  select v_car_s402u_lite, v.make, v.model, 'S402U', v.engine_code, v.engine_family_id,
         v.engine_displacement_cc, v.engine_displacement_l, v.fuel_type, v.fuel_category, v.fuel_grade,
         'FR', 'Truck', v.vehicle_class,
         2008, null::smallint, 2020, 5, v_fam_s402u, 'JP', 'manual', v_ev_s402u, v_book_2010,
         'manual', 'active', v.generation, now(), now()
  from public.vehicle_catalog v where v.id = v_lite_van
  union all
  select v_car_s402u_town, v.make, v.model, 'S402U', v.engine_code, v.engine_family_id,
         v.engine_displacement_cc, v.engine_displacement_l, v.fuel_type, v.fuel_category, v.fuel_grade,
         'FR', 'Truck', v.vehicle_class,
         2008, null::smallint, 2020, 5, v_fam_s402u, 'JP', 'manual', v_ev_s402u, v_book_2010,
         'manual', 'active', v.generation, now(), now()
  from public.vehicle_catalog v where v.id = v_town_van
  union all
  select v_car_s412u_lite, v.make, v.model, 'S412U', v.engine_code, v.engine_family_id,
         v.engine_displacement_cc, v.engine_displacement_l, v.fuel_type, v.fuel_category, v.fuel_grade,
         '4WD', 'Truck', v.vehicle_class,
         2008, null::smallint, 2020, 5, v_fam_s412u, 'JP', 'manual', v_ev_s412u, v_book_2010,
         'manual', 'active', v.generation, now(), now()
  from public.vehicle_catalog v where v.id = v_lite_van
  union all
  select v_car_s412u_town, v.make, v.model, 'S412U', v.engine_code, v.engine_family_id,
         v.engine_displacement_cc, v.engine_displacement_l, v.fuel_type, v.fuel_category, v.fuel_grade,
         '4WD', 'Truck', v.vehicle_class,
         2008, null::smallint, 2020, 5, v_fam_s412u, 'JP', 'manual', v_ev_s412u, v_book_2010,
         'manual', 'active', v.generation, now(), now()
  from public.vehicle_catalog v where v.id = v_town_van;

  for v_row in select to_jsonb(c) from public.vehicle_catalog c
               where c.id in (v_car_s412m_lite, v_car_s412m_town, v_car_s402u_lite, v_car_s402u_town, v_car_s412u_lite, v_car_s412u_town) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_39_car_created', 'vehicle_catalog', v_row ->> 'id', null, v_row);
  end loop;

  ------------------------------------------------------------------ 4. every book: both badges and every family its table proves
  select jsonb_agg(to_jsonb(m)) into v_before_books from public.maintenance_manual m where m.id = any(v_books);

  update public.maintenance_manual
  set models = array['Liteace', 'Townace'],
      updated_at = now()
  where id in (v_book_201602, v_book_201612, v_book_201805) and models is null;

  update public.maintenance_manual
  set extra_platform_ids = array(
        select distinct x from unnest(
          coalesce(extra_platform_ids, '{}'::uuid[])
          || array[v_fam_s412m, v_fam_s402u, v_fam_s412u]
        ) as x
      ),
      updated_at = now()
  where id = any(v_books);

  for v_book in select m.id::text from public.maintenance_manual m where m.id = any(v_books) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    select null, 'bu_eng_39_book_badges_and_families', 'maintenance_manual', m.id::text,
           (select jsonb_agg(x) from jsonb_array_elements(v_before_books) x where x ->> 'id' = m.id::text),
           to_jsonb(m)
    from public.maintenance_manual m where m.id::text = v_book;
  end loop;

  ------------------------------------------------------------------ 5. queue the eight cars for the car-match worker
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null
  from public.vehicle_catalog c
  where c.id in (v_lite_van, v_town_van, v_car_s412m_lite, v_car_s412m_town, v_car_s402u_lite, v_car_s402u_town, v_car_s412u_lite, v_car_s412u_town)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_39_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', 8, 'reason', 'BU-ENG-39: the new truck / 4WD van cars and the two re-marked vans'));

  ------------------------------------------------------------------ 6. after-check: the state this file set out to make
  select count(*) into v_n from public.vehicle_catalog c
  where c.id in (v_lite_van, v_town_van) and c.market = 'JP' and c.market_source = 'manual'
    and c.production_end_year = 2020 and c.production_end_month = 5;
  if v_n <> 2 then
    raise exception 'after the fix the two S402M vans are not JP / 2020-05. Rolled back.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id in (v_car_s412m_lite, v_car_s412m_town, v_car_s402u_lite, v_car_s402u_town, v_car_s412u_lite, v_car_s412u_town)
    and c.market = 'JP' and c.added_from_manual_id = v_book_2010 and c.production_start_year = 2008
    and c.production_end_year = 2020 and c.production_end_month = 5;
  if v_n <> 6 then
    raise exception 'after the fix the six new cars are not JP / 2008 / 2020-05 / from the 2010 book. Rolled back.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.platform_id in (v_fam_s412m, v_fam_s402u, v_fam_s412u) and c.merged_into_id is null;
  if v_n <> 6 then
    raise exception 'after the fix the three new families hold % cars, not six. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.body_type = 'Truck' and c.chassis_code in ('S402U', 'S412U')
    and c.drivetrain = case when c.chassis_code = 'S402U' then 'FR' else '4WD' end;
  if v_n <> 4 then
    raise exception 'after the fix the trucks are not Truck / FR (S402U) and Truck / 4WD (S412U). Rolled back.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.chassis_code = 'S412M' and c.body_type = 'Van' and c.drivetrain = '4WD';
  if v_n <> 2 then
    raise exception 'after the fix the 4WD vans are not Van / 4WD. Rolled back.';
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id = any(v_books) and m.models = array['Liteace', 'Townace']
    and v_fam_s412m = any(m.extra_platform_ids) and v_fam_s402u = any(m.extra_platform_ids) and v_fam_s412u = any(m.extra_platform_ids);
  if v_n <> 5 then
    raise exception 'after the fix % of the five books carry both badges and the three families. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r where r.manual_id = any(v_books) and r.status = 'active';
  if v_n <> 0 then
    raise exception 'after the fix % value(s) are approved: nothing is approved by this file. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_car_match q where q.vehicle_catalog_id in (
    v_lite_van, v_town_van, v_car_s412m_lite, v_car_s412m_town, v_car_s402u_lite, v_car_s402u_town, v_car_s412u_lite, v_car_s412u_town);
  if v_n <> 8 then
    raise exception 'after the fix % of the eight cars are queued for the worker, not eight. Rolled back.', v_n;
  end if;
end $do$;

-- The report the owner reads after pasting.
-- 1. Every Lite Ace / Town Ace car now in the catalogue: the table's four shapes, for both badges.
select c.model, c.chassis_code, c.body_type, c.drivetrain, c.engine_code, c.market,
       c.production_start_year as start_year, c.production_start_month as start_month,
       c.production_end_year as end_year, c.production_end_month as end_month,
       c.added_from_manual_id is not null as from_a_book
from public.vehicle_catalog c
where c.make = 'Toyota' and c.model in ('Liteace', 'Townace')
order by c.model, c.chassis_code;

-- 2. The five books: both badges, and the families the table proves.
select m.id, m.year_from, m.month_from, m.title, m.models,
       cardinality(m.extra_platform_ids) as extra_families,
       (select count(*) from public.maintenance_manual_spec_row r where r.manual_id = m.id) as values_in_book,
       (select count(*) from public.maintenance_manual_spec_row r where r.manual_id = m.id and r.status = 'active') as approved
from public.maintenance_manual m
where m.id in ('28e08610-9b03-4b16-a426-2f21fa865fd3', 'da15dc8e-4541-4b64-8f06-65fafb4074aa',
               '68ed5ac4-2773-4584-b06f-be4cc36caf56', '8463daee-b7a8-4cea-bc71-059f831e54dd',
               '08de113c-22ea-4eef-b2ee-b00a0275e8fa')
order by m.year_from;

-- 3. The queue the worker empties within a minute.
select count(*) as cars_queued_for_the_worker from public.maintenance_manual_car_match;

-- 4. What this paste changed, one row per change.
select action, count(*) from public.dominion_audit_log where action like 'bu_eng_39%' group by action order by action;

commit;

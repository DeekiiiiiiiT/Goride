-- ============================================================================
-- BU-ENG-51 — the Raize cars' own build start, their JP market, and A200A's end
-- Live project csfllzzastacofsvcdsc. The owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, no function change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 1 Dec 2026 ~17:15 UTC; every fact below is guarded before anything changes):
--   * Car Toyota Raize A200A — id 91bbb6e1-5605-4862-bbe7-bd0081ab2036, engine 1KR-VET, fuel Petrol / Gas, gearbox CVT,
--     drivetrain `2WD`, body SUV, doors 5, seats 5, class car, generation + trim series `1st Gen`, 996 cc / 1.0 L,
--     family 330f463c-9178-4dea-8448-13d5c7f0147a (`A200A — Toyota Raize`), **market NULL**, build 2019 (month NULL),
--     end NULL, added_from_manual_id NULL, source csv_import, status active.
--   * No car and no family carries A201A, A202A or A210A (0 rows). **0 Raize books** in the library (0 rows by model,
--     title or SHA-256), 0 values, 0 approved values. 0 rows in dominion_audit_log with action like 'bu_eng_51%'. None
--     of the four cars is in the car-match queue.
--   * Engine families exist: 1KR-VET 2978f5ee-2d51-46ac-92bd-2a81c8c9c2f3, WA-VE 3b7ad05f-68ce-4c66-b6a3-b822719983b8,
--     WA-VEX 599e49e9-e3ff-4f54-9398-3af776a2a118.
--
-- WHAT THE BOOKS PRINT (read with pdf.js + apps/admin/public/pdfjs-cmaps; the PDF's own page, the printed number in
-- brackets; the six real books, the `… hybrid.pdf` copies skipped as byte-identical):
--   * raize_202103.pdf (540 pages, the 2021 book, petrol only) PDF p.506 (printed p.502):
--       `型式 エンジン 駆動方式 / A200A 1KR-VET（ガソリン） FF（前輪駆動） / A210A 4WD（4 輪駆動）`
--     — one engine cell over both rows (BU-ENG-50 makes A210A that engine's 4WD car). Its back page (p.540) prints
--     `2019年00月00日 初版` with `11` and `5` overprinted: first edition 2019-11-05. So A200A and A210A were built from
--     2019-11.
--   * RAIZE_OM_JP_MB1206_4_2205.pdf (652 pages) PDF p.612 (printed p.608) — the same page in 2311 / 2411 / 2509, and
--     PDF p.596 (printed p.592) in 2610:
--       `A201A WA-VE（ガソリン） FF（前輪駆動） / A202A WA-VEX（ガソリン） FF（前輪駆動） / A210A 1KR-VET（ガソリン） 4WD`
--     — A200A is gone. Its back page (p.652) prints `2021年 月 日 初版` with `11` and `1`: first edition 2021-11-01, the
--     FIRST edition that prints A201A / A202A / A210A. So those three were built from 2021-11, and A200A's last month is
--     2021-10 (the first book that drops a car proves its end, the same reading BU-ENG-42 used for GRS210).
--   * The transmission page (2205 PDF p.610 / printed p.606) prints the petrol cars' gearbox and the hybrid's own part:
--       `オートマチックトランスミッション … トヨタ純正 CVT フルード FE 6.0`
--       `ハイブリッドトランスミッション … トヨタ純正オートフルード WS 3.78`
--     so the petrol cars' auto gearbox is a CVT (the catalogue's own word — its A200A already carries `CVT`), and A202A
--     has its own hybrid transaxle (BU-ENG-49). A202A carries the catalogue's own word for a Toyota hybrid transaxle,
--     `eCVT`, exactly as every Toyota hybrid car in the catalogue does (Camry AVV50, Aqua NHP10, Crown AWS210, Harrier
--     MHU38W …), so the petrol CVT fluid can never land on it.
--   * The radiator page (2205 PDF p.609 / printed p.605) is what proves A202A is the hybrid: its `ガソリン車` part names
--     `WA-VE エンジン 4.2` and `1KR-VET エンジン 4.7`, and its `ハイブリッド車` part prints `ガソリンエンジン 4.1` — the one
--     engine the petrol parts leave out is WA-VEX (BU-ENG-48).
--   * The owner's memo (each book's p.3) prints `996cc（1KR 型エンジン）` / `1196cc（WA 型エンジン）` and the two
--     transmission choices (`オートマチックトランスミッション` / `ハイブリッドトランスミッション`).
--
-- WHY: the build start taken from 初版 is the book's, not the car's (BU-ENG-51). Five newer Raize books are five part
-- numbers with five different 初版 lines (B1206 2021-11, B1245 2022-11, B1253 2024-11, B1289 and B1269 none at all), yet
-- all of them add the same three cars — so no later part number's edition may read as a car's start (BU-ENG-33).
--
-- WHAT IT DOES:
--   1. A200A: its printed month 11 (2019-11), its end 2021-10, its JP market with the 型式 page as market_evidence, and
--      its own printed `FF（前輪駆動）` (it is recorded `2WD`, which the placement rule reads as rear-drive for an `FR`
--      remark — the book prints a front-wheel-drive car).
--   2. If the owner has not added them yet: the three cars the 2022+ books print — A201A (WA-VE, CVT, FF, 1196 cc,
--      2021-11), A202A (WA-VEX, hybrid, eCVT, FF, 1196 cc, 2021-11) and A210A (1KR-VET, CVT, 4WD, 996 cc, 2019-11) —
--      each on the per-code family `resolve_vehicle_catalog_links` makes, with its page as market_evidence.
--      If a car with one of those codes is already there (the owner pressed "Add car to catalogue"), it is LEFT ALONE
--      (BU-ENG-33: a later part number's 初版 never moves a car that already exists) and only a NULL market is filled.
--      Nothing is ever inserted twice.
--   3. Queues its own four cars, so the car-match worker re-places any Raize book the owner uploads within a minute.
--
-- NOTHING IS GUESSED: code, engine, drive and fuel are the 型式 tables' own cells; the sizes are the owners' memos' own
-- figures; the body (SUV), doors (5), seats (5), class (car), generation + trim series (1st Gen) and fuel grade (87)
-- are the catalogue's own data of the same model / the same engine's car (A200A for 1KR-VET; Rocky A202S for WA-VEX).
-- No horsepower, torque, dimensions or tyre sizes are copied: the catalogue's own A200A carries none.
--
-- A failed guard rolls the whole paste back. A trial run ends in a forced exception (see the audit entry), so the trial
-- proves the guards, the changes and the after-checks while leaving live untouched.
-- ============================================================================

begin;

do $do$
declare
  -- The live row this file guards, read 1 Dec 2026.
  v_car_a200a uuid := '91bbb6e1-5605-4862-bbe7-bd0081ab2036';
  v_fam_a200a uuid := '330f463c-9178-4dea-8448-13d5c7f0147a';
  v_eng_1krvet uuid := '2978f5ee-2d51-46ac-92bd-2a81c8c9c2f3';
  v_created integer := 0;

  v_car_a201a uuid;
  v_car_a202a uuid;
  v_car_a210a uuid;
  v_links jsonb;

  v_ev_a200a text := '型式 A200A 1KR-VET（ガソリン） FF（前輪駆動） — printed in the 2021 Raize owner''s manual (raize_202103.pdf), PDF p. 506 (printed p. 502), first edition 2019年11月5日; the 2022+ Raize books (RAIZE_OM_JP_MB1206_4_2205.pdf PDF p. 612 / printed p. 608) drop A200A, so its run ends the month before their 2021年11月1日 初版';
  v_ev_a201a text := '型式 A201A WA-VE（ガソリン） FF（前輪駆動） — printed in RAIZE_OM_JP_MB1206_4_2205.pdf, PDF p. 612 (printed p. 608), and in every 2022+ Raize book; its first edition 2021年11月1日 is the first that prints the code';
  v_ev_a202a text := '型式 A202A WA-VEX（ガソリン） FF（前輪駆動） — printed in RAIZE_OM_JP_MB1206_4_2205.pdf, PDF p. 612 (printed p. 608); it is the hybrid: the petrol-car parts of the radiator table (PDF p. 609 / printed p. 605) name WA-VE and 1KR-VET and leave WA-VEX out, and the ハイブリッド車 part prints ガソリンエンジン 4.1';
  v_ev_a210a text := '型式 A210A 1KR-VET（ガソリン） 4WD（4 輪駆動） — printed in the 2021 Raize owner''s manual (raize_202103.pdf), PDF p. 506 (printed p. 502), first edition 2019年11月5日, and in every 2022+ Raize book (PDF p. 612 / printed p. 608)';

  v_cars uuid[];
  v_n integer;
  v_before jsonb;
  v_row jsonb;
begin
  ------------------------------------------------------------------ guards: the exact live state read above
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_51%';
  if v_n > 0 then
    raise exception 'BU-ENG-51 audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;

  -- The A200A car exactly as read.
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_car_a200a and c.make = 'Toyota' and c.model = 'Raize' and upper(coalesce(c.chassis_code, '')) = 'A200A'
    and c.engine_code = '1KR-VET' and c.market is null and c.production_start_year = 2019
    and c.production_start_month is null and c.production_end_year is null and c.production_end_month is null
    and c.merged_into_id is null and c.platform_id = v_fam_a200a;
  if v_n <> 1 then
    raise exception 'the Toyota Raize A200A car is not the row read on 1 Dec (market NULL, build 2019, end NULL, its own family): this catalogue changed. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_platform p where p.id = v_fam_a200a and upper(coalesce(p.code, '')) = 'A200A' and p.maker = 'Toyota';
  if v_n <> 1 then
    raise exception 'the A200A family is not the Toyota row this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.engine_family e where e.id = v_eng_1krvet and upper(e.code) = '1KR-VET';
  if v_n <> 1 then
    raise exception 'the 1KR-VET engine family is not the row this file guards. Nothing changed.';
  end if;

  -- The other three codes: absent today, or already the owner's own car (never a duplicate, never another maker's).
  select count(*) into v_n from public.vehicle_catalog c
  where upper(coalesce(c.chassis_code, '')) in ('A201A', 'A202A', 'A210A') and c.merged_into_id is null
    and not (c.make = 'Toyota' and c.model = 'Raize');
  if v_n > 0 then
    raise exception '% car(s) carry A201A / A202A / A210A and are not a Toyota Raize: another maker''s car. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where upper(coalesce(c.chassis_code, '')) in ('A201A', 'A202A', 'A210A') and c.merged_into_id is null;
  if v_n > 3 then
    raise exception '% cars already carry A201A / A202A / A210A. Nothing changed.', v_n;
  end if;

  -- Approved values are never touched by this file. There are no Raize books today; if the owner has uploaded some,
  -- none of their values may be approved.
  select count(*) into v_n from public.maintenance_manual_spec_row r
  where r.status = 'active'
    and r.manual_id in (select m.id from public.maintenance_manual m
                        where m.make = 'Toyota' and lower(coalesce(m.model, '')) = 'raize');
  if v_n > 0 then
    raise exception '% approved value(s) sit on Raize books: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  ------------------------------------------------------------------ 1. A200A: the book's own month, end, market and FF
  select to_jsonb(c) into v_before from public.vehicle_catalog c where c.id = v_car_a200a;
  update public.vehicle_catalog c
     set production_start_month = 11,
         production_end_year = 2021,
         production_end_month = 10,
         drivetrain = 'FF',
         market = 'JP',
         market_source = 'manual',
         market_evidence = v_ev_a200a,
         market_set_at = now(),
         updated_at = now()
   where c.id = v_car_a200a;
  select to_jsonb(c) into v_row from public.vehicle_catalog c where c.id = v_car_a200a;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_51_car_updated', 'vehicle_catalog', v_car_a200a, v_before, v_row);

  ------------------------------------------------------------------ 2. the three cars the 2022+ books print
  -- A201A: WA-VE, CVT, FF, 2021-11. The per-code family is the one `resolve_vehicle_catalog_links` makes for it.
  select c.id into v_car_a201a from public.vehicle_catalog c
   where c.make = 'Toyota' and c.model = 'Raize' and upper(coalesce(c.chassis_code, '')) = 'A201A' and c.merged_into_id is null
   order by c.production_start_year nulls last limit 1;
  if v_car_a201a is null then
    v_links := public.resolve_vehicle_catalog_links('Toyota', 'WA-VE', 'A201A');
    insert into public.vehicle_catalog (
      id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
      engine_configuration, fuel_type, fuel_category, fuel_grade, drivetrain, transmission, body_type, doors,
      seating_capacity, vehicle_class, generation, trim_series,
      production_start_year, production_start_month, production_end_year, production_end_month,
      platform_id, market, market_source, market_evidence, added_from_manual_id,
      source, status, created_at, updated_at
    ) values (
      gen_random_uuid(), 'Toyota', 'Raize', 'A201A', 'WA-VE', (v_links ->> 'engine_family_id')::uuid, 1196, 1.2,
      'Inline-3', 'Petrol', 'Gas', '87', 'FF', 'CVT', 'SUV', 5,
      5, 'car', '1st Gen', '1st Gen',
      2021, 11, null, null,
      (v_links ->> 'platform_id')::uuid, 'JP', 'manual', v_ev_a201a, null,
      'manual', 'active', now(), now()
    ) returning id into v_car_a201a;
    v_created := v_created + 1;
  else
    update public.vehicle_catalog c
       set market = 'JP', market_source = 'manual', market_evidence = v_ev_a201a, market_set_at = now(), updated_at = now()
     where c.id = v_car_a201a and c.market is null;
  end if;
  select to_jsonb(c) into v_row from public.vehicle_catalog c where c.id = v_car_a201a;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_51_car_kept', 'vehicle_catalog', v_car_a201a, null, v_row);

  -- A202A: WA-VEX, the hybrid (the catalogues' hybrid words, so the trigger derives hev), eCVT, FF, 2021-11.
  select c.id into v_car_a202a from public.vehicle_catalog c
   where c.make = 'Toyota' and c.model = 'Raize' and upper(coalesce(c.chassis_code, '')) = 'A202A' and c.merged_into_id is null
   order by c.production_start_year nulls last limit 1;
  if v_car_a202a is null then
    v_links := public.resolve_vehicle_catalog_links('Toyota', 'WA-VEX', 'A202A');
    insert into public.vehicle_catalog (
      id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
      engine_configuration, engine_type, fuel_type, fuel_category, fuel_grade, drivetrain, transmission, body_type,
      doors, seating_capacity, vehicle_class, generation, trim_series,
      production_start_year, production_start_month, production_end_year, production_end_month,
      platform_id, market, market_source, market_evidence, added_from_manual_id,
      source, status, created_at, updated_at
    ) values (
      gen_random_uuid(), 'Toyota', 'Raize', 'A202A', 'WA-VEX', (v_links ->> 'engine_family_id')::uuid, 1196, 1.2,
      'Inline-3', 'Hybrid', 'Hybrid(petrol)', 'Hybrid', '87', 'FF', 'eCVT', 'SUV',
      5, 5, 'car', '1st Gen', '1st Gen',
      2021, 11, null, null,
      (v_links ->> 'platform_id')::uuid, 'JP', 'manual', v_ev_a202a, null,
      'manual', 'active', now(), now()
    ) returning id into v_car_a202a;
    v_created := v_created + 1;
  else
    update public.vehicle_catalog c
       set market = 'JP', market_source = 'manual', market_evidence = v_ev_a202a, market_set_at = now(), updated_at = now()
     where c.id = v_car_a202a and c.market is null;
  end if;
  select to_jsonb(c) into v_row from public.vehicle_catalog c where c.id = v_car_a202a;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_51_car_kept', 'vehicle_catalog', v_car_a202a, null, v_row);

  -- A210A: 1KR-VET, CVT, 4WD, 2019-11 (the 2021 book prints it beside A200A).
  select c.id into v_car_a210a from public.vehicle_catalog c
   where c.make = 'Toyota' and c.model = 'Raize' and upper(coalesce(c.chassis_code, '')) = 'A210A' and c.merged_into_id is null
   order by c.production_start_year nulls last limit 1;
  if v_car_a210a is null then
    v_links := public.resolve_vehicle_catalog_links('Toyota', '1KR-VET', 'A210A');
    insert into public.vehicle_catalog (
      id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
      engine_configuration, fuel_type, fuel_category, fuel_grade, drivetrain, transmission, body_type, doors,
      seating_capacity, vehicle_class, generation, trim_series,
      production_start_year, production_start_month, production_end_year, production_end_month,
      platform_id, market, market_source, market_evidence, added_from_manual_id,
      source, status, created_at, updated_at
    ) values (
      gen_random_uuid(), 'Toyota', 'Raize', 'A210A', '1KR-VET', v_eng_1krvet, 996, 1,
      'Inline-3', 'Petrol', 'Gas', '87', '4WD', 'CVT', 'SUV', 5,
      5, 'car', '1st Gen', '1st Gen',
      2019, 11, null, null,
      (v_links ->> 'platform_id')::uuid, 'JP', 'manual', v_ev_a210a, null,
      'manual', 'active', now(), now()
    ) returning id into v_car_a210a;
    v_created := v_created + 1;
  else
    update public.vehicle_catalog c
       set market = 'JP', market_source = 'manual', market_evidence = v_ev_a210a, market_set_at = now(), updated_at = now()
     where c.id = v_car_a210a and c.market is null;
  end if;
  select to_jsonb(c) into v_row from public.vehicle_catalog c where c.id = v_car_a210a;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_51_car_kept', 'vehicle_catalog', v_car_a210a, null, v_row);

  ------------------------------------------------------------------ 3. queue its own four cars
  v_cars := array[v_car_a200a, v_car_a201a, v_car_a202a, v_car_a210a];
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c where c.id = any(v_cars)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_51_car_queued', 'maintenance_manual_car_match', null, null,
         jsonb_build_object('cars', count(*), 'created', v_created,
           'reason', 'BU-ENG-51: the Raize cars'' own build start, JP market and A200A''s end')
  from public.vehicle_catalog c where c.id = any(v_cars);

  ------------------------------------------------------------------ after-checks: what this file proved
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_car_a200a and c.production_start_year = 2019 and c.production_start_month = 11
    and c.production_end_year = 2021 and c.production_end_month = 10 and c.market = 'JP' and c.drivetrain = 'FF';
  if v_n <> 1 then
    raise exception 'after the fix A200A is not 2019-11 … 2021-10, JP, FF. Rolled back.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id in (v_car_a201a, v_car_a202a) and c.production_start_year = 2021 and c.production_start_month = 11
    and c.production_end_year is null and c.market = 'JP' and c.drivetrain = 'FF';
  if v_n <> 2 then
    raise exception 'after the fix % of A201A / A202A are 2021-11 …, JP, FF, not two. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_car_a210a and c.production_start_year = 2019 and c.production_start_month = 11
    and c.production_end_year is null and c.market = 'JP' and c.drivetrain = '4WD';
  if v_n <> 1 then
    raise exception 'after the fix A210A is not 2019-11 …, JP, 4WD. Rolled back.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_car_a202a and c.engine_code = 'WA-VEX' and c.powertrain = 'hev' and c.transmission = 'eCVT'
    and c.fuel_type = 'Hybrid(petrol)' and c.fuel_category = 'Hybrid';
  if v_n <> 1 then
    raise exception 'after the fix A202A is not the WA-VEX hybrid in eCVT, or the catalogue did not derive hev. Rolled back.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id in (v_car_a201a, v_car_a210a) and c.engine_code in ('WA-VE', '1KR-VET') and c.powertrain = 'ice'
    and c.transmission = 'CVT' and c.fuel_type = 'Petrol';
  if v_n <> 2 then
    raise exception 'after the fix % of A201A / A210A are not the petrol CVT cars. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_car_a201a and c.engine_code = 'WA-VE' and c.engine_displacement_cc = 1196
    and c.engine_family_id = (select id from public.engine_family where upper(code) = 'WA-VE')
    and c.platform_id in (select id from public.vehicle_platform where upper(coalesce(code, '')) = 'A201A' and maker = 'Toyota');
  if v_n <> 1 then
    raise exception 'after the fix A201A is not on the WA-VE engine family and its own A201A family. Rolled back.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = any(v_cars) and c.market_source = 'manual' and c.market_evidence is not null;
  if v_n <> 4 then
    raise exception 'after the fix % of the four cars carry their page as market evidence, not four. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_car_match q where q.vehicle_catalog_id = any(v_cars);
  if v_n <> 4 then
    raise exception 'after the fix % of the four cars are queued for the worker. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_51%';
  if v_n <> 5 then
    raise exception 'after the fix % BU-ENG-51 audit rows exist, not five (A200A updated, three cars kept/created, the queue). Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  where r.status = 'active'
    and r.manual_id in (select m.id from public.maintenance_manual m
                        where m.make = 'Toyota' and lower(coalesce(m.model, '')) = 'raize');
  if v_n <> 0 then
    raise exception 'after the fix % approved value(s) sit on Raize books: nothing is approved by this file. Rolled back.', v_n;
  end if;
end $do$;

-- The report the owner reads after pasting.
-- 1. The four Raize cars now in the catalogue: code, engine, drive, gearbox, market and run.
select c.chassis_code, c.engine_code, c.powertrain, c.drivetrain, c.transmission, c.fuel_type,
       c.market, c.production_start_year as start_year, c.production_start_month as start_month,
       c.production_end_year as end_year, c.production_end_month as end_month,
       c.added_from_manual_id is not null as from_a_book
from public.vehicle_catalog c
where c.make = 'Toyota' and lower(c.model) = 'raize' and c.merged_into_id is null
order by c.chassis_code;

-- 2. The queue the worker empties within a minute (this paste queues only its four cars).
select count(*) as cars_in_the_queue from public.maintenance_manual_car_match;

-- 3. What this paste changed, one row per change.
select action, count(*) from public.dominion_audit_log where action like 'bu_eng_51%' group by action order by action;

commit;

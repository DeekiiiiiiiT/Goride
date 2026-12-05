-- ============================================================================
-- BU-ENG-45 — the HiAce / Regius Ace / HiAce Commuter values that still wait: the 4WD vans, the 2TR-FE cars and the
-- FR / 4WD / speed wordings the books' own tables print
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, no function change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 1 Dec 2026 ~13:45 UTC; every fact below is guarded before anything changes):
--   * 41 Toyota books — model `Hiace` (12 van + 11 wagon), `Regiusace` (8 van + 6 "HiAce Commuter / Regius Ace") and
--     `HiAce Commuter` (4) — 2,203 values in them, **604 waiting for a car**, 0 approved. The queue was empty.
--   * Cars (11): Toyota Hiace — KDH201V 1KD-FTV 2WD Van JP 4AT, TRH200V 1TR-FE 2WD Van JP 4AT, GDH201V 1GD-FTV 2WD
--     Van JP 6AT, TRH214W 2TR-FE FR (no body), TRH223B 2TR-FE 2WD Bus JP 4AT, TRH228B 2TR-FE 4WD Bus JP, KDH223B
--     1KD-FTV 2WD Bus JP, GDH223B 1GD-FTV 2WD Bus JP; Toyota Regiusace — KDH201V 1KD-FTV 2WD Van JP 4AT, TRH200V
--     1TR-FE 2WD Van JP, GDH201V 1GD-FTV 2WD Van JP.
--   * No car and no family carries TRH221K / TRH216K / TRH226K / KDH206V / GDH206V / TRH219W / TRH229W (read: 0 rows).
--     0 rows in dominion_audit_log with an action like 'bu_eng_45%'.
--
-- WHAT THE BOOKS PRINT (read with pdf.js + apps/admin/public/pdfjs-cmaps, every page below is the PDF's own page
-- number, the printed number in brackets; the 型式 / エンジン / 駆動方式 cells were read from the PDF's text positions,
-- not from the line order, because the エンジン and 駆動方式 cells span rows):
--
--   Van books (12 HiAce + 8 Regius Ace). 2004–2016 generation, table at hiacevan_201007.pdf p.371 (369),
--   hiacevan_201101 p.371, _201204 p.393 (391), _201311 p.401, _201412 p.409, _201606 p.413, hiacevan_201811 p.467
--   (465), _201903 p.467, _202012 p.521, _202109 p.494 (492), HIACE-VAN_OM_JP_M26B03_1_2203 p.492 (490),
--   HIACE-VAN_OM_JP_M26B49_1_2401 p.494 (492); the same seven pages of every Regius Ace book
--   (regiusace_201007 p.371 (369) … regiusace_201903 p.467):
--     TRH200V 1TR-FE（2.0L ガソリン） FR / TRH200K・TRH211K 1TR-FE FR
--     TRH221K 2TR-FE（2.7L ガソリン） FR / TRH216K・TRH226K 2TR-FE 4WD（4 輪駆動）
--     KDH201V・KDH201K・KDH211K・KDH221K 1KD-FTV（3.0L ディーゼル） FR / KDH206V・KDH206K 1KD-FTV 4WD
--   The 2017+ books print GDH for KDH (hiacevan_201811 p.467 / regiusace_201903 p.467):
--     TRH200V・TRH200K・TRH211K 1TR-FE FR / TRH221K・TRH216K 2TR-FE（2.7L ガソリン） FR・4WD / TRH226K 2TR-FE 4WD
--     GDH201V・GDH201K・GDH211K・GDH221K 1GD-FTV（2.8L ディーゼル） FR / GDH206V・GDH206K 1GD-FTV 4WD
--     (the 2020+ books add GDH226K 4WD: hiacevan_202012 p.521, hiacevan_202109 p.494)
--   Wagon books (11 HiAce books), table at hiacewagon_201007.pdf p.324 (322), _201204 p.356 (354), _201311 p.363,
--   _201412 p.373, _201606 p.379, _201712 p.415, _202011 p.473, _202201 p.449, HIACE-WAGON_OM_JP_M26C27_2_2609
--   p.314 (312):
--     TRH214W・TRH224W 2TR-FE（2.7L ガソリン） FR（後輪駆動） / TRH219W・TRH229W 2TR-FE 4WD（4 輪駆動）
--   The service pages the waiting wordings come from (same book): engine oil by engine and drive (hiacevan_201204
--   p.383-384 / p.414), the gearbox table (`4速オートマチック` … `6速オートマチック`, hiacevan_201204 p.365 (363):
--   AT fluid 1TR-FE 6.9 / 2TR-FE 8.0 / 1KD-FTV; MT 1TR-FE FR 2.2 / 1KD-FTV FR 2.6 / 1KD-FTV 4WD 2.2), and the
--   rear-differential table hiacevan_201007.pdf p.366 (364): 標準ボデー FR 3.10 / ワイドボデー FR 3.25 / 標準ボデー
--   4WD 3.35 / ワイドボデー 4WD 3.55 without LSD, and 標準ボデー 3.35 / ワイドボデー 3.55 with LSD.
--
-- WHY THE WAITING VALUES WAITED (the three causes, none of them guessed away):
--   1. **4WD figures (132) had no 4WD car in scope.** The van books print KDH206V (1KD-FTV, 4WD) and the 2017+ books
--      GDH206V (1GD-FTV, 4WD), but the catalogue had only the 2WD vans — so `4WD`, `Diesel vehicles, 4WD`,
--      `Transfer (4WD)`, `Front differential, 4WD` asked for a car that was the book's own printed row. The wagon
--      books print TRH219W / TRH229W 4WD and the catalogue had only the FR TRH214W.
--   2. **2TR-FE figures (11 "covers none" + 19 engine rows) had no 2TR-FE car in scope.** The van/Regius books' tables
--      print TRH221K (FR) and TRH216K / TRH226K (4WD) as 2TR-FE cars; the only 2TR-FE car live is the bus TRH223B,
--      which a van book's own table does not print (the 型式 gate rightly turned it away).
--   3. **Wordings the rule did not read.** `Diesel, FR` / `Gasoline, FR` / `FR` (a rear-drive word, not only `2WD`);
--      `4-speed automatic` / `6-speed automatic` (the book's `4速/6速オートマチック` — the rule read `4-speed` as an
--      engine code and asked for a "4-SPEED" car); `3-seater` / `6-seater` (the same misread). The rule change is in
--      packages/vehicle-catalog-core/src/manualPlacement.ts and its edge mirror (BU-ENG-45, see the audit entry).
--
-- WHAT IT DOES:
--   1. Adds the seven 型式 families a printed code makes (`resolve_vehicle_catalog_links`' own shape: code, label,
--      maker) and the twelve cars the tables print that the catalogue lacked — Hiace TRH221K (2TR-FE, FR), TRH216K /
--      TRH226K (2TR-FE, 4WD), KDH206V (1KD-FTV, 4WD, Van), GDH206V (1GD-FTV, 4WD, Van), TRH219W / TRH229W (2TR-FE,
--      4WD, wagon) and the same five Regius Ace rows (TRH221K, TRH216K, TRH226K, KDH206V, GDH206V).
--   2. Queues those twelve cars so the worker re-places every van / wagon / bus book within a minute.
--
-- NOTHING IS GUESSED: the code, engine and drive are the tables' own rows. The engine family, displacement, fuel
-- words, fuel grade, doors, seats, vehicle class and generation are the catalogue's own data of the same engine's car
-- in the same 型式 table (1TR-FE → TRH200V; 2TR-FE → TRH223B / TRH214W; 1KD-FTV → KDH201V; 1GD-FTV → GDH201V). A
-- body is recorded only where the catalogue's own car of the same code letter has one (the two *V 4WD vans copy the
-- Van of KDH201V / GDH201V); the *K and *W rows keep no body, exactly as the book prints no body for them (the same
-- reason TRH214W has none). No gearbox is copied: the 型式 tables print none, so a gearbox figure waits for the owner.
-- The truck codes the same tables print (TRH200K, TRH211K, KDH201K, KDH211K, KDH221K, KDH206K, GDH201K, GDH211K,
-- GDH221K, GDH206K, GDH226K) are NOT added: no waiting figure names them, and their body is not printed — they are
-- listed in the audit entry for the owner.
--
-- A failed guard rolls the whole paste back. A trial run ends in a forced exception (see the audit entry), so the
-- trial proves the guards, the changes and the after-checks while leaving live untouched.
-- ============================================================================

begin;

do $do$
declare
  -- The live rows this file guards, read 1 Dec 2026 ~13:45 UTC.
  v_hiace_kdh   uuid := 'e1709502-f970-4a1d-a470-f49bd0d009f6';  -- Toyota Hiace KDH201V 1KD-FTV Van JP 4AT
  v_hiace_trh   uuid := '37a5d48f-602a-464c-bf0b-a9ead06e4691';  -- Toyota Hiace TRH200V 1TR-FE Van JP 4AT
  v_hiace_gdh   uuid := '0a54abe5-9763-4f41-abbb-6a9f782724f0';  -- Toyota Hiace GDH201V 1GD-FTV Van JP 6AT
  v_hiace_wagon uuid := '93cfe181-7400-4954-bbe6-01b2489f9d14';  -- Toyota Hiace TRH214W 2TR-FE FR (no body)
  v_reg_kdh     uuid := 'bf5d2ee0-df8b-458b-83ab-e4078e229d37';  -- Toyota Regiusace KDH201V 1KD-FTV Van JP
  v_reg_gdh     uuid := '6a008d63-5f91-408a-b6b9-501ad2a0eca5';  -- Toyota Regiusace GDH201V 1GD-FTV Van JP

  v_fam_kdh201v uuid := 'cafe1d8a-9590-40a1-8acd-ea3defeb6f10';
  v_fam_gdh201v uuid := 'a1146cdd-ef8f-41b9-ab64-2abd6652d778';
  v_fam_trh200v uuid := '91079ea9-c246-4859-b1a1-c1c49772604a';

  v_eng_2tr uuid := '347eb9d7-fb6a-440f-ad2c-4378b14c0014';
  v_eng_1kd uuid := '3f84717c-38f4-44fd-80bc-178e6fcd2480';
  v_eng_1tr uuid := '51b225f8-fcf8-465d-a122-c62a85f7c843';
  v_eng_1gd uuid := '2281ea73-c8d0-440f-bc45-9a9ac9f60ca1';

  -- The books the new cars come from (added_from_manual_id): the first edition of each table.
  v_book_hiace_old  uuid := '93420011-a6a0-48fb-a29b-1a547f45a659';  -- Toyota HiAce 2010 (hiacevan_201007.pdf)
  v_book_hiace_new  uuid := '1c3e2f97-ce16-436b-8c65-2d9ce86a1d2c';  -- Toyota HiAce 2018 (hiacevan_201811.pdf)
  v_book_wagon      uuid := 'fbdd1587-69b2-4692-9ea3-1d47df7f61cc';  -- Toyota HiAce Wagon 2010 (hiacewagon_201007.pdf)
  v_book_reg_old    uuid := '19accac2-ba25-4999-84d1-fe5e01b3dfa5';  -- Toyota Regius Ace 2010 (regiusace_201007.pdf)
  v_book_reg_new    uuid := '0910f7b8-152f-4f8e-98a1-05db96294a79';  -- Toyota Regius Ace 2018 (regiusace_201712.pdf)

  v_fam_trh221k uuid := gen_random_uuid();
  v_fam_trh216k uuid := gen_random_uuid();
  v_fam_trh226k uuid := gen_random_uuid();
  v_fam_kdh206v uuid := gen_random_uuid();
  v_fam_gdh206v uuid := gen_random_uuid();
  v_fam_trh219w uuid := gen_random_uuid();
  v_fam_trh229w uuid := gen_random_uuid();

  v_car_trh221k   uuid := gen_random_uuid();
  v_car_trh216k   uuid := gen_random_uuid();
  v_car_trh226k   uuid := gen_random_uuid();
  v_car_kdh206v   uuid := gen_random_uuid();
  v_car_gdh206v   uuid := gen_random_uuid();
  v_car_trh219w   uuid := gen_random_uuid();
  v_car_trh229w   uuid := gen_random_uuid();
  v_car_reg_trh221k uuid := gen_random_uuid();
  v_car_reg_trh216k uuid := gen_random_uuid();
  v_car_reg_trh226k uuid := gen_random_uuid();
  v_car_reg_kdh206v uuid := gen_random_uuid();
  v_car_reg_gdh206v uuid := gen_random_uuid();

  v_cars uuid[];
  v_codes text[] := array['TRH221K', 'TRH216K', 'TRH226K', 'KDH206V', 'GDH206V', 'TRH219W', 'TRH229W'];

  v_ev_trh221k text := '型式 TRH221K 2TR-FE（2.7L ガソリン） FR（後輪駆動） — printed in the "Toyota HiAce 2013" owner''s manual, PDF p. 393 (printed p. 391), and in every HiAce / Regius Ace van book that prints the 2TR-FE rows (2010: p. 371 / printed p. 369; 2018: p. 467 / printed p. 465)';
  v_ev_trh216k text := '型式 TRH216K 2TR-FE（2.7L ガソリン） 4WD（4 輪駆動） — printed in the "Toyota HiAce 2013" owner''s manual, PDF p. 393 (printed p. 391); the 2010 book prints the same row (p. 371 / printed p. 369)';
  v_ev_trh226k text := '型式 TRH226K 2TR-FE（2.7L ガソリン） 4WD（4 輪駆動） — printed in the "Toyota HiAce 2013" owner''s manual, PDF p. 393 (printed p. 391); the 2010 book prints the same row (p. 371 / printed p. 369)';
  v_ev_kdh206v text := '型式 KDH206V 1KD-FTV（3.0L ディーゼル） 4WD（4 輪駆動） — printed in the "Toyota HiAce 2013" owner''s manual, PDF p. 393 (printed p. 391); every van book of 2010–2017 prints the same row (2010: p. 371 / printed p. 369)';
  v_ev_gdh206v text := '型式 GDH206V 1GD-FTV（2.8L ディーゼル） 4WD（4 輪駆動） — printed in the "Toyota HiAce 2018" owner''s manual, PDF p. 467 (printed p. 465); the 2019–2024 van books print the same row (2024: p. 494 / printed p. 492)';
  v_ev_trh219w text := '型式 TRH219W 2TR-FE（2.7L ガソリン） 4WD（4 輪駆動） — printed in the "Toyota HiAce Wagon 2010" owner''s manual, PDF p. 324 (printed p. 322); every wagon book prints the same row (2022: p. 449)';
  v_ev_trh229w text := '型式 TRH229W 2TR-FE（2.7L ガソリン） 4WD（4 輪駆動） — printed in the "Toyota HiAce Wagon 2010" owner''s manual, PDF p. 324 (printed p. 322); every wagon book prints the same row (2022: p. 449)';
  v_ev_reg_trh221k text := '型式 TRH221K 2TR-FE（2.7L ガソリン） FR（後輪駆動） — printed in the "Toyota Regius Ace 2013" owner''s manual, PDF p. 393 (printed p. 391); the 2010 book prints the same row (p. 371 / printed p. 369)';
  v_ev_reg_trh216k text := '型式 TRH216K 2TR-FE（2.7L ガソリン） 4WD（4 輪駆動） — printed in the "Toyota Regius Ace 2013" owner''s manual, PDF p. 393 (printed p. 391); the 2010 book prints the same row (p. 371 / printed p. 369)';
  v_ev_reg_trh226k text := '型式 TRH226K 2TR-FE（2.7L ガソリン） 4WD（4 輪駆動） — printed in the "Toyota Regius Ace 2013" owner''s manual, PDF p. 393 (printed p. 391); the 2010 book prints the same row (p. 371 / printed p. 369)';
  v_ev_reg_kdh206v text := '型式 KDH206V 1KD-FTV（3.0L ディーゼル） 4WD（4 輪駆動） — printed in the "Toyota Regius Ace 2013" owner''s manual, PDF p. 393 (printed p. 391); every Regius Ace book of 2010–2017 prints the same row';
  v_ev_reg_gdh206v text := '型式 GDH206V 1GD-FTV（2.8L ディーゼル） 4WD（4 輪駆動） — printed in the "Toyota Regius Ace 2018" owner''s manual, PDF p. 467 (printed p. 465); the 2019 book prints the same row';

  v_row jsonb;
  v_n integer;
  v_v2 integer;
  v_books_total integer;
begin
  ------------------------------------------------------------------ guards: the exact live state read above
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_45%';
  if v_n > 0 then
    raise exception 'BU-ENG-45 audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;

  select count(*) into v_n from public.vehicle_catalog
  where upper(coalesce(chassis_code, '')) = any(v_codes);
  if v_n <> 0 then
    raise exception 'a car with one of the seven codes (TRH221K / TRH216K / TRH226K / KDH206V / GDH206V / TRH219W / TRH229W) already exists (%): this paste looks already applied, or the catalogue changed. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_platform where upper(coalesce(code, '')) = any(v_codes);
  if v_n <> 0 then
    raise exception 'a family with one of the seven codes already exists (%): this paste looks already applied. Nothing changed.', v_n;
  end if;

  -- The 41 books, exactly as read: 2,203 values, 604 of them waiting for a car, none approved.
  select count(*) into v_books_total from public.maintenance_manual
  where make = 'Toyota' and model in ('Hiace', 'Regiusace', 'HiAce Commuter');
  if v_books_total <> 41 then
    raise exception 'the Toyota Hiace / Regiusace / HiAce Commuter books are % rows, not the 41 read on 1 Dec. Nothing changed.', v_books_total;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  where r.manual_id in (select id from public.maintenance_manual
                        where make = 'Toyota' and model in ('Hiace', 'Regiusace', 'HiAce Commuter'));
  -- 2,203 when read. A book finishing its read can add its own values (the worker writes them in one go), so the guard
  -- accepts a narrow band around the figure the file was built on, exactly as BU-ENG-43's waiting guard did.
  if v_n < 2203 or v_n > 2260 then
    raise exception 'these books hold % values, not the 2,203–2,260 this file was built on. Nothing changed.', v_n;
  end if;
  select count(*) into v_v2 from public.maintenance_manual_spec_row r
  where r.manual_id in (select id from public.maintenance_manual
                        where make = 'Toyota' and model in ('Hiace', 'Regiusace', 'HiAce Commuter'))
    and r.status <> 'approved' and cardinality(coalesce(r.version_ids, '{}'::uuid[])) = 0;
  if v_v2 < 595 or v_v2 > 615 then
    raise exception '% of these books'' values are waiting for a car, not the 595–615 this file was built on (604 when read). Nothing changed.', v_v2;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  where r.manual_id in (select id from public.maintenance_manual
                        where make = 'Toyota' and model in ('Hiace', 'Regiusace', 'HiAce Commuter'))
    and r.status = 'active';
  if v_n <> 0 then
    raise exception '% value(s) of these books are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- The eleven cars the catalogue had (and the five JP rows the new cars copy their engine data from).
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model in ('Hiace', 'Regiusace') and merged_into_id is null;
  if v_n <> 11 then
    raise exception 'the catalogue holds % Toyota Hiace / Regiusace cars, not the 11 read on 1 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id in (v_hiace_kdh, v_hiace_trh, v_hiace_gdh, v_hiace_wagon, v_reg_kdh, v_reg_gdh)
    and c.make = 'Toyota' and c.body_type is null
    and c.merged_into_id is null;
  if v_n <> 1 then
    raise exception 'the wagon car TRH214W (the only one of the six without a body) is not the row read on 1 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id in (v_hiace_kdh, v_hiace_trh, v_hiace_gdh, v_reg_kdh, v_reg_gdh)
    and c.body_type = 'Van' and c.market = 'JP' and c.merged_into_id is null
    and c.engine_family_id in (v_eng_1kd, v_eng_1tr, v_eng_1gd);
  if v_n <> 5 then
    raise exception 'the five JP vans (KDH201V / TRH200V / GDH201V on HiAce and Regius Ace) are not the rows read on 1 Dec: % are. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.engine_family
  where (id = v_eng_2tr and upper(code) = '2TR-FE') or (id = v_eng_1kd and upper(code) = '1KD-FTV')
     or (id = v_eng_1tr and upper(code) = '1TR-FE') or (id = v_eng_1gd and upper(code) = '1GD-FTV');
  if v_n <> 4 then
    raise exception 'the four engine families (2TR-FE / 1KD-FTV / 1TR-FE / 1GD-FTV) are not the rows this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_platform p
  where p.id in (v_fam_kdh201v, v_fam_gdh201v, v_fam_trh200v) and p.maker = 'Toyota';
  if v_n <> 3 then
    raise exception 'the three families the van cars sit on are not the Toyota rows this file guards. Nothing changed.';
  end if;
  -- The five books the new cars are added from: the editions whose own table prints the rows.
  select count(*) into v_n from public.maintenance_manual m
  where m.id in (v_book_hiace_old, v_book_hiace_new, v_book_wagon, v_book_reg_old, v_book_reg_new)
    and m.make = 'Toyota' and m.market = 'JP';
  if v_n <> 5 then
    raise exception 'the five books the new cars come from are not the JP rows read on 1 Dec: % are. Nothing changed.', v_n;
  end if;
  -- The books already carry the codes their own tables print (BU-ENG-43), so the new cars pass the 型式 gate at once.
  select count(*) into v_n from public.maintenance_manual m
  where m.id = v_book_hiace_old and not (m.model_codes @> array['TRH221K', 'TRH216K', 'TRH226K', 'KDH206V']);
  if v_n <> 0 then
    raise exception 'the 2010 HiAce book does not carry the van codes this file relies on. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id = v_book_wagon and not (m.model_codes @> array['TRH219W', 'TRH229W']);
  if v_n <> 0 then
    raise exception 'the 2010 HiAce Wagon book does not carry TRH219W / TRH229W. Nothing changed.';
  end if;

  ------------------------------------------------------------------ 1. the seven families a printed code makes
  insert into public.vehicle_platform (id, code, label, maker)
  values (v_fam_trh221k, 'TRH221K', 'Toyota · TRH221K', 'Toyota'),
         (v_fam_trh216k, 'TRH216K', 'Toyota · TRH216K', 'Toyota'),
         (v_fam_trh226k, 'TRH226K', 'Toyota · TRH226K', 'Toyota'),
         (v_fam_kdh206v, 'KDH206V', 'Toyota · KDH206V', 'Toyota'),
         (v_fam_gdh206v, 'GDH206V', 'Toyota · GDH206V', 'Toyota'),
         (v_fam_trh219w, 'TRH219W', 'Toyota · TRH219W', 'Toyota'),
         (v_fam_trh229w, 'TRH229W', 'Toyota · TRH229W', 'Toyota');
  for v_row in select to_jsonb(p) from public.vehicle_platform p
               where p.id in (v_fam_trh221k, v_fam_trh216k, v_fam_trh226k, v_fam_kdh206v, v_fam_gdh206v,
                              v_fam_trh219w, v_fam_trh229w) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_45_family_created', 'vehicle_platform', v_row ->> 'id', null, v_row);
  end loop;

  ------------------------------------------------------------------ 2. the twelve cars the tables print
  -- Engine family, displacement, fuel words, fuel grade, doors, seats, class and generation are the catalogue's own
  -- data of the same engine's car of the same 型式 table; the body only where a *V car's own Van proves it.
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel_type, fuel_category, fuel_grade, drivetrain, body_type, doors, seating_capacity, vehicle_class, generation,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, added_from_manual_id,
    source, status, created_at, updated_at
  ) values
  -- HiAce: the 2TR-FE cars the van table prints (FR TRH221K; 4WD TRH216K / TRH226K), no body printed.
  (v_car_trh221k, 'Toyota', 'Hiace', 'TRH221K', '2TR-FE', v_eng_2tr, 2693, 2.7,
   'Petrol', 'Gas', '87', 'FR', null, null, null, 'car', '5th Gen',
   2004, null::smallint, null::integer, null::smallint,
   v_fam_trh221k, 'JP', 'manual', v_ev_trh221k, v_book_hiace_old,
   'manual', 'active', now(), now()),
  (v_car_trh216k, 'Toyota', 'Hiace', 'TRH216K', '2TR-FE', v_eng_2tr, 2693, 2.7,
   'Petrol', 'Gas', '87', '4WD', null, null, null, 'car', '5th Gen',
   2004, null::smallint, null::integer, null::smallint,
   v_fam_trh216k, 'JP', 'manual', v_ev_trh216k, v_book_hiace_old,
   'manual', 'active', now(), now()),
  (v_car_trh226k, 'Toyota', 'Hiace', 'TRH226K', '2TR-FE', v_eng_2tr, 2693, 2.7,
   'Petrol', 'Gas', '87', '4WD', null, null, null, 'car', '5th Gen',
   2004, null::smallint, null::integer, null::smallint,
   v_fam_trh226k, 'JP', 'manual', v_ev_trh226k, v_book_hiace_old,
   'manual', 'active', now(), now()),
  -- HiAce: the two 4WD diesel vans (the *V code and the Van of the catalogue's own KDH201V / GDH201V).
  (v_car_kdh206v, 'Toyota', 'Hiace', 'KDH206V', '1KD-FTV', v_eng_1kd, 2982, 3.0,
   'Diesel', 'Diesel', 'Diesel', '4WD', 'Van', 5, 3, 'car', '5th Gen',
   2004, null::smallint, null::integer, null::smallint,
   v_fam_kdh206v, 'JP', 'manual', v_ev_kdh206v, v_book_hiace_old,
   'manual', 'active', now(), now()),
  (v_car_gdh206v, 'Toyota', 'Hiace', 'GDH206V', '1GD-FTV', v_eng_1gd, 2754, 2.8,
   'Diesel', 'Diesel', 'Diesel', '4WD', 'Van', 5, 3, 'car', '5th Gen',
   2017, null::smallint, null::integer, null::smallint,
   v_fam_gdh206v, 'JP', 'manual', v_ev_gdh206v, v_book_hiace_new,
   'manual', 'active', now(), now()),
  -- HiAce Wagon: the two 4WD wagons the wagon table prints, no body printed (TRH214W has none either).
  (v_car_trh219w, 'Toyota', 'Hiace', 'TRH219W', '2TR-FE', v_eng_2tr, 2693, 2.7,
   'Petrol', 'Gas', '87', '4WD', null, null, null, 'car', '5th Gen',
   2004, null::smallint, null::integer, null::smallint,
   v_fam_trh219w, 'JP', 'manual', v_ev_trh219w, v_book_wagon,
   'manual', 'active', now(), now()),
  (v_car_trh229w, 'Toyota', 'Hiace', 'TRH229W', '2TR-FE', v_eng_2tr, 2693, 2.7,
   'Petrol', 'Gas', '87', '4WD', null, null, null, 'car', '5th Gen',
   2004, null::smallint, null::integer, null::smallint,
   v_fam_trh229w, 'JP', 'manual', v_ev_trh229w, v_book_wagon,
   'manual', 'active', now(), now()),
  -- Regius Ace: the same five rows its own tables print.
  (v_car_reg_trh221k, 'Toyota', 'Regiusace', 'TRH221K', '2TR-FE', v_eng_2tr, 2693, 2.7,
   'Petrol', 'Gas', '87', 'FR', null, null, null, 'car', '5th Gen',
   2004, null::smallint, null::integer, null::smallint,
   v_fam_trh221k, 'JP', 'manual', v_ev_reg_trh221k, v_book_reg_old,
   'manual', 'active', now(), now()),
  (v_car_reg_trh216k, 'Toyota', 'Regiusace', 'TRH216K', '2TR-FE', v_eng_2tr, 2693, 2.7,
   'Petrol', 'Gas', '87', '4WD', null, null, null, 'car', '5th Gen',
   2004, null::smallint, null::integer, null::smallint,
   v_fam_trh216k, 'JP', 'manual', v_ev_reg_trh216k, v_book_reg_old,
   'manual', 'active', now(), now()),
  (v_car_reg_trh226k, 'Toyota', 'Regiusace', 'TRH226K', '2TR-FE', v_eng_2tr, 2693, 2.7,
   'Petrol', 'Gas', '87', '4WD', null, null, null, 'car', '5th Gen',
   2004, null::smallint, null::integer, null::smallint,
   v_fam_trh226k, 'JP', 'manual', v_ev_reg_trh226k, v_book_reg_old,
   'manual', 'active', now(), now()),
  (v_car_reg_kdh206v, 'Toyota', 'Regiusace', 'KDH206V', '1KD-FTV', v_eng_1kd, 2982, 3.0,
   'Diesel', 'Diesel', 'Diesel', '4WD', 'Van', 5, 3, 'car', '5th Gen',
   2004, null::smallint, null::integer, null::smallint,
   v_fam_kdh206v, 'JP', 'manual', v_ev_reg_kdh206v, v_book_reg_old,
   'manual', 'active', now(), now()),
  (v_car_reg_gdh206v, 'Toyota', 'Regiusace', 'GDH206V', '1GD-FTV', v_eng_1gd, 2754, 2.8,
   'Diesel', 'Diesel', 'Diesel', '4WD', 'Van', 5, 3, 'car', '5th Gen',
   2017, null::smallint, null::integer, null::smallint,
   v_fam_gdh206v, 'JP', 'manual', v_ev_reg_gdh206v, v_book_reg_new,
   'manual', 'active', now(), now());
  for v_row in select to_jsonb(c) from public.vehicle_catalog c
               where c.id in (v_car_trh221k, v_car_trh216k, v_car_trh226k, v_car_kdh206v, v_car_gdh206v,
                              v_car_trh219w, v_car_trh229w, v_car_reg_trh221k, v_car_reg_trh216k,
                              v_car_reg_trh226k, v_car_reg_kdh206v, v_car_reg_gdh206v) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_45_car_created', 'vehicle_catalog', v_row ->> 'id', null, v_row);
  end loop;

  ------------------------------------------------------------------ 3. queue the twelve cars for the car-match worker
  v_cars := array[v_car_trh221k, v_car_trh216k, v_car_trh226k, v_car_kdh206v, v_car_gdh206v,
                  v_car_trh219w, v_car_trh229w, v_car_reg_trh221k, v_car_reg_trh216k,
                  v_car_reg_trh226k, v_car_reg_kdh206v, v_car_reg_gdh206v];
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c where c.id = any(v_cars)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_45_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', cardinality(v_cars),
            'reason', 'BU-ENG-45: the 4WD vans, the 2TR-FE cars and the 4WD wagons the books'' own 型式 tables print'));

  ------------------------------------------------------------------ 4. after-check: the state this file set out to make
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = any(v_cars) and c.make = 'Toyota' and c.market = 'JP' and c.market_source = 'manual'
    and c.market_evidence is not null and c.added_from_manual_id is not null
    and c.merged_into_id is null and c.status = 'active';
  if v_n <> 12 then
    raise exception 'after the fix % of the twelve new cars are JP / from a book / active, not twelve. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id in (v_car_trh221k, v_car_reg_trh221k) and c.chassis_code = 'TRH221K' and c.engine_code = '2TR-FE'
    and c.drivetrain = 'FR' and c.body_type is null;
  if v_n <> 2 then
    raise exception 'after the fix % of the two 2TR-FE FR cars (HiAce + Regius Ace TRH221K) are right, not two. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id in (v_car_trh216k, v_car_trh226k, v_car_trh219w, v_car_trh229w,
                 v_car_reg_trh216k, v_car_reg_trh226k)
    and c.engine_code = '2TR-FE' and c.drivetrain = '4WD' and c.body_type is null;
  if v_n <> 6 then
    raise exception 'after the fix % of the six 2TR-FE 4WD cars are right, not six. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id in (v_car_kdh206v, v_car_reg_kdh206v) and c.chassis_code = 'KDH206V' and c.engine_code = '1KD-FTV'
    and c.drivetrain = '4WD' and c.body_type = 'Van' and c.seating_capacity = 3 and c.doors = 5;
  if v_n <> 2 then
    raise exception 'after the fix % of the two KDH206V 4WD vans are right, not two. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id in (v_car_gdh206v, v_car_reg_gdh206v) and c.chassis_code = 'GDH206V' and c.engine_code = '1GD-FTV'
    and c.drivetrain = '4WD' and c.body_type = 'Van' and c.production_start_year = 2017;
  if v_n <> 2 then
    raise exception 'after the fix % of the two GDH206V 4WD vans are right, not two. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = any(v_cars) and c.platform_id in (v_fam_trh221k, v_fam_trh216k, v_fam_trh226k, v_fam_kdh206v,
                                                 v_fam_gdh206v, v_fam_trh219w, v_fam_trh229w);
  if v_n <> 12 then
    raise exception 'after the fix % of the twelve new cars sit on the seven new families, not twelve. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_platform p
  where (p.id = v_fam_trh221k and p.code = 'TRH221K') or (p.id = v_fam_trh216k and p.code = 'TRH216K')
     or (p.id = v_fam_trh226k and p.code = 'TRH226K') or (p.id = v_fam_kdh206v and p.code = 'KDH206V')
     or (p.id = v_fam_gdh206v and p.code = 'GDH206V') or (p.id = v_fam_trh219w and p.code = 'TRH219W')
     or (p.id = v_fam_trh229w and p.code = 'TRH229W');
  if v_n <> 7 then
    raise exception 'after the fix % of the seven new families carry their code, not seven. Rolled back.', v_n;
  end if;
  -- 4WD is on the ten 4WD cars only, never on a 2WD car; FR is on the two TRH221K only.
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = any(v_cars) and c.drivetrain = '4WD';
  if v_n <> 10 then
    raise exception 'after the fix % of the twelve new cars are 4WD, not ten. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.make = 'Toyota' and c.model in ('Hiace', 'Regiusace') and c.drivetrain = '4WD'
    and c.chassis_code is not null and upper(c.chassis_code) not like '%206%'
    and upper(c.chassis_code) not in ('TRH216K', 'TRH226K', 'TRH228B', 'TRH219W', 'TRH229W');
  if v_n <> 0 then
    raise exception '% car(s) are 4WD without the books'' own 4WD code. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  where r.manual_id in (select id from public.maintenance_manual
                        where make = 'Toyota' and model in ('Hiace', 'Regiusace', 'HiAce Commuter'))
    and r.status = 'active';
  if v_n <> 0 then
    raise exception 'after the fix % value(s) are approved: nothing is approved by this file. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_car_match q where q.vehicle_catalog_id = any(v_cars);
  if v_n <> 12 then
    raise exception 'after the fix % of the twelve cars are queued for the worker. Rolled back.', v_n;
  end if;
end $do$;

-- The report the owner reads after pasting.
-- 1. Every Hiace / Regiusace car now in the catalogue: the codes the books print, with body and drive.
select c.model, c.chassis_code, c.engine_code, c.body_type, c.drivetrain, c.transmission,
       c.market, c.production_start_year as start_year, c.production_end_year as end_year,
       c.added_from_manual_id is not null as from_a_book
from public.vehicle_catalog c
where c.make = 'Toyota' and lower(c.model) in ('hiace', 'regiusace') and c.merged_into_id is null
order by c.model, c.chassis_code, c.engine_code;

-- 2. The 41 books: how many of their values are on a car, and how many still wait.
select m.model, m.year_from, m.month_from,
       (select count(*) from public.maintenance_manual_spec_row r where r.manual_id = m.id) as values_in_book,
       (select count(*) from public.maintenance_manual_spec_row r
         where r.manual_id = m.id and cardinality(coalesce(r.version_ids, '{}'::uuid[])) > 0) as on_a_car,
       (select count(*) from public.maintenance_manual_spec_row r
         where r.manual_id = m.id and cardinality(coalesce(r.version_ids, '{}'::uuid[])) = 0) as waiting
from public.maintenance_manual m
where m.make = 'Toyota' and m.model in ('Hiace', 'Regiusace', 'HiAce Commuter')
order by m.model, m.year_from, m.month_from;

-- 3. The queue the worker empties within a minute (this paste queues only its own twelve cars).
select count(*) as cars_in_the_queue from public.maintenance_manual_car_match;

-- 4. What this paste changed, one row per change.
select action, count(*) from public.dominion_audit_log where action like 'bu_eng_45%' group by action order by action;

commit;

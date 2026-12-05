-- ============================================================================
-- BU-ENG-43 — the bus books and the van books are two vehicles: the section rule, the commuter's cars, and the
-- Regius Ace cars the catalogue lacked
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, no function change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 1 Dec 2026; every fact below is guarded before anything changes):
--   * 30 Toyota books, all market JP, status waiting_check, models NULL, model_codes NULL, ZERO approved values:
--       - 4 "HiAce Commuter" (2020, 2021, 2022, 2024), family TRH223B, engines 2TR-FE / 1GD-FTV;
--       - 6 "HiAce Commuter / Regius Ace" (2010, 2012, 2013, 2014, 2016, 2017), model "Regiusace", family TRH223B,
--         engines 2TR-FE / 1KD-FTV (2017: 2TR-FE / 1GD-FTV);
--       - 8 "Toyota Regius Ace" (2010–2019), model "Regiusace", families KDH201V (6) and GDH201V (2), extra TRH200V;
--       - 12 "Toyota HiAce" (2010–2024), model "Hiace", families KDH201V (6) and GDH201V (6), extra TRH200V.
--     1,810 values in them, 1,300 waiting for a car.
--   * Cars: Toyota Hiace — KDH201V 1KD-FTV Van JP, TRH200V 1TR-FE Van JP, GDH201V 1GD-FTV Van JP, and TRH223B 2TR-FE
--     **Bus, market NULL**; Toyota Regiusace — KDH201V 1KD-FTV Van, **market NULL**. No car carries TRH228B / KDH223B /
--     GDH223B, no car is a Regiusace on TRH200V or GDH201V, and no family has those codes.
--   * The car-match queue was empty; this file queues only the seven cars it touches.
--
-- WHAT THE BOOKS PRINT (read with pdf.js + apps/admin/public/pdfjs-cmaps for every page, and the covers rendered from
-- the PDFs themselves — the covers print the title as outlined artwork, so it is not in the text layer):
--
--   Covers (page 1 of each PDF):
--     hiacecommuter_201007 / _201204 / _201311 / _201412 / _201606 / _201712  取扱書 **HIACE** / **REGIUS ACE**
--     (one book, both names) — the six "HiAce Commuter / Regius Ace" books.
--     hiacecommuter_202012, _202109, HIACE-COMMUTER_OM_JP_M26B05_1_2203, HIACE-COMMUTER_OM_JP_M26B70_1_2401
--     取扱書 **HIACE** — the four "HiAce Commuter" books.
--     regiusace_201007 … _201903 (8 books)  取扱書 **REGIUS ACE**.
--     hiacevan_201007 … HIACE-VAN_OM_JP_M26B49_1_2401 (12 books)  取扱書 **HIACE**.
--
--   車両仕様 型式 tables (型式 / エンジン / 駆動方式; the エンジン and 駆動方式 cells span rows):
--     Commuter books — the bus codes only:
--       hiacecommuter_201007.pdf p.325 (printed p.323), _201204 p.347 (p.345), _201311 p.349 (p.347),
--       _201412 p.357 (p.355), _201606 p.365 (p.363):
--         TRH223B 2TR-FE（2.7L ガソリン） FR（後輪駆動） / TRH228B 4WD（4 輪駆動） / KDH223B 1KD-FTV（3.0L ディーゼル） FR
--       hiacecommuter_201712.pdf p.425 (p.423), _202012 p.478 (p.476), _202109 p.456 (p.454),
--       HIACE-COMMUTER_OM_JP_M26B05_1_2203.pdf p.454 (p.452), HIACE-COMMUTER_OM_JP_M26B70_1_2401.pdf p.430 (p.428):
--         TRH223B 2TR-FE（2.7L ガソリン） FR（後輪駆動） / TRH228B 4WD（4 輪駆動） / GDH223B 1GD-FTV（2.8L ディーゼル） FR
--     Van books — the van codes only:
--       regiusace_201007.pdf p.371 (p.369) and hiacevan_201007.pdf p.371, …_201101 p.371, …_201204 p.393,
--       …_201311 p.401, …_201412 p.409, …_201606 p.413:
--         TRH200V 1TR-FE（2.0L ガソリン） FR / TRH200K・TRH211K 1TR-FE FR / TRH221K 2TR-FE（2.7L ガソリン） FR /
--         TRH216K・TRH226K 2TR-FE 4WD / KDH201V 1KD-FTV（3.0L ディーゼル） FR / KDH201K・KDH211K・KDH221K 1KD-FTV FR /
--         KDH206V・KDH206K 1KD-FTV 4WD
--       regiusace_201712.pdf p.467 (p.465), _201903 p.467, hiacevan_201811 p.467, …_201903 p.467, …_202012 p.521,
--       …_202109 p.494, HIACE-VAN_OM_JP_M26B03_1_2203.pdf p.492 (p.490), HIACE-VAN_OM_JP_M26B49_1_2401.pdf p.494:
--         TRH200V 1TR-FE FR / TRH200K・TRH211K 1TR-FE FR / TRH221K 2TR-FE FR / TRH216K・TRH226K 2TR-FE 4WD /
--         GDH201V 1GD-FTV（2.8L ディーゼル） FR / GDH201K・GDH211K・GDH221K 1GD-FTV FR / GDH206V・GDH206K 1GD-FTV 4WD
--     So: every commuter book proves the bus (TRH223B / TRH228B / KDH223B or GDH223B) and NO van code; every Regius Ace
--     and HiAce van book proves the van codes and NO bus code. Each book's own table decides which vehicle it belongs to.
--
-- WHAT IT DOES (the three causes of BU-ENG-43):
--   1. Cause 2 — the commuter's car. The four "HiAce Commuter" books print TRH223B (and TRH228B / GDH223B): they get
--      `models ['Hiace']` (the BU-ENG-32 badge list, which is also what their cover prints), so their values reach the
--      cars their table prints, and TRH223B + the three new bus cars get market JP with the book's own page as
--      evidence. Every bus code with no car is added from the table (BU-ENG-39 pattern): TRH228B (2TR-FE, 4WD, Bus),
--      KDH223B (1KD-FTV, 2WD, Bus) and GDH223B (1GD-FTV, 2WD, Bus).
--   2. Cause 3 — the six "HiAce Commuter / Regius Ace" books. Their covers print BOTH names and their tables print the
--      bus codes (TRH223B / TRH228B / KDH223B, 2017 GDH223B), so they are the bus's books too: `models
--      ['Hiace','Regiusace']` (both names on the cover) with the bus codes, and no family moves — the TRH223B family
--      link is the one their own table proves. The two Regius Ace cars the books print but the catalogue lacked are
--      added (1TR-FE on TRH200V, 1GD-FTV on GDH201V, per BU-ENG-34), and the Regiusace KDH201V car gets market JP.
--   3. Cause 1 — the library section rule (code, in fleet-ops + the Dominion screens): a book whose model no car
--      carries is its OWN section, never its family's main vehicle. This file makes each book carry the 型式 codes its
--      own table prints (BU-ENG-41's `model_codes`), so the body proof and the placement gate keep each book on its own
--      vehicle: a commuter (bus) figure can never land on a Hiace or Regius Ace van, and a van figure never on a bus.
--      The 12 HiAce and 8 Regius Ace van books get their van codes for the same reason (the bus cars are in their
--      make + model scope).
--
-- NOTHING IS GUESSED: the codes, engines, drive and body words are the tables' own; the engine family, displacement,
-- fuel words, seats, doors and build years of the new cars are the catalogue's own data of the same engine / the same
-- 型式 table's car (the TRH223B bus's row, which the same books print). No gearbox is copied: the tables print none, so
-- the new cars' transmission stays empty and a gearbox figure waits for the owner (fail-closed).
--
-- Order (owner): deploy fleet-ops (the section rule) and the Dominion build (the same rule in the screens), then paste.
-- The worker is NOT needed: the placement rule itself is unchanged (BU-ENG-41's 型式 gate already does the work); the
-- worker re-places these books' waiting values within a minute because the paste queues their cars.
--
-- A failed guard rolls the whole paste back. The trial run ends in a forced exception (see the audit entry).
-- ============================================================================

begin;

do $do$
declare
  -- The live rows this file guards, read 1 Dec 2026.
  v_hiace_bus   uuid := '398d231f-ef39-4bd7-8787-b052e024ec81';  -- Toyota Hiace TRH223B 2TR-FE Bus, market NULL
  v_hiace_kdh   uuid := 'e1709502-f970-4a1d-a470-f49bd0d009f6';  -- Toyota Hiace KDH201V 1KD-FTV Van, JP
  v_hiace_trh   uuid := '37a5d48f-602a-464c-bf0b-a9ead06e4691';  -- Toyota Hiace TRH200V 1TR-FE Van, JP
  v_hiace_gdh   uuid := '0a54abe5-9763-4f41-abbb-6a9f782724f0';  -- Toyota Hiace GDH201V 1GD-FTV Van, JP
  v_reg_kdh     uuid := 'bf5d2ee0-df8b-458b-83ab-e4078e229d37';  -- Toyota Regiusace KDH201V 1KD-FTV Van, market NULL

  v_fam_trh223b uuid := '8c4f1558-7880-4abb-9f79-e3d2738aba9c';
  v_fam_kdh201v uuid := 'cafe1d8a-9590-40a1-8acd-ea3defeb6f10';
  v_fam_gdh201v uuid := 'a1146cdd-ef8f-41b9-ab64-2abd6652d778';
  v_fam_trh200v uuid := '91079ea9-c246-4859-b1a1-c1c49772604a';

  v_eng_2tr uuid := '347eb9d7-fb6a-440f-ad2c-4378b14c0014';
  v_eng_1kd uuid := '3f84717c-38f4-44fd-80bc-178e6fcd2480';
  v_eng_1tr uuid := '51b225f8-fcf8-465d-a122-c62a85f7c843';
  v_eng_1gd uuid := '2281ea73-c8d0-440f-bc45-9a9ac9f60ca1';

  -- The four "HiAce Commuter" books (cover HIACE, table TRH223B / TRH228B / GDH223B).
  v_commuter uuid[] := array[
    '3c61da1b-0bf4-403e-90f2-2de36ea5c5ff'::uuid,  -- 2020, hiacecommuter_202012.pdf
    'ab86d30d-6741-46c3-b694-4a1675d3603f'::uuid,  -- 2021, hiacecommuter_202109.pdf
    '676b112a-cbf1-47b6-8664-e9796e1920a6'::uuid,  -- 2022, HIACE-COMMUTER_OM_JP_M26B05_1_2203.pdf
    '3df8073c-346f-4438-afb0-8432995bcefa'::uuid]; -- 2024, HIACE-COMMUTER_OM_JP_M26B70_1_2401.pdf

  -- The six "HiAce Commuter / Regius Ace" books (cover HIACE + REGIUS ACE; the first five print KDH223B).
  v_combined_old uuid[] := array[
    'b771d634-b4c3-407b-ad55-7f09b53099f1'::uuid,  -- 2010, hiacecommuter_201007.pdf
    'fa2001ba-e7b2-4887-8787-07db314c2f50'::uuid,  -- 2012, hiacecommuter_201204.pdf
    '6f41547f-696e-41aa-aa9e-cf19078ae921'::uuid,  -- 2013, hiacecommuter_201311.pdf
    'c7141e8a-ad74-488a-8f30-c7410fcd05b6'::uuid,  -- 2014, hiacecommuter_201412.pdf
    '44e369f8-0af9-4f48-bba8-67e89a8f0395'::uuid]; -- 2016, hiacecommuter_201606.pdf
  v_combined_new uuid := 'd08efe6a-3a52-4e5e-a017-1fa6d0d568fd';  -- 2017, hiacecommuter_201712.pdf (GDH223B)

  -- The 8 Regius Ace van books (cover REGIUS ACE).
  v_reg_old uuid[] := array[
    '19accac2-ba25-4999-84d1-fe5e01b3dfa5'::uuid,  -- 2010, regiusace_201007.pdf
    'c996526c-009d-4b19-9148-382ce891c273'::uuid,  -- 2011, regiusace_201101.pdf
    '75150512-68f7-4b8a-9599-dde8059f6d8d'::uuid,  -- 2012, regiusace_201204.pdf
    '4d5ef193-30cf-4a59-83b2-4a1b225ffbb2'::uuid,  -- 2013, regiusace_201311.pdf
    '302e8411-772d-4a41-b76a-8c8af082f448'::uuid,  -- 2014, regiusace_201412.pdf
    '58a91cd5-88a0-4894-a619-e6eb51e90099'::uuid]; -- 2016, regiusace_201606.pdf
  v_reg_new uuid[] := array[
    '0910f7b8-152f-4f8e-98a1-05db96294a79'::uuid,  -- 2017, regiusace_201712.pdf
    '5a76a8c5-969e-43d0-b483-60d60c3bb091'::uuid]; -- 2019, regiusace_201903.pdf

  -- The 12 HiAce van books (cover HIACE).
  v_hiace_old uuid[] := array[
    '93420011-a6a0-48fb-a29b-1a547f45a659'::uuid,  -- 2010, hiacevan_201007.pdf
    '60f44493-f6ce-4789-8017-8dc958bb3cad'::uuid,  -- 2011, hiacevan_201101.pdf
    'f9c90ec6-c824-4b40-a81c-8a6203220a80'::uuid,  -- 2012, hiacevan_201204.pdf
    'c7833ece-91fa-4bf3-b9a9-075be6c918a7'::uuid,  -- 2013, hiacevan_201311.pdf
    '22826bbc-de93-4a58-a91c-29b545271aca'::uuid,  -- 2014, hiacevan_201412.pdf
    'b572ccd0-0079-4e76-a5e5-663131f11045'::uuid]; -- 2016, hiacevan_201606.pdf
  v_hiace_new uuid[] := array[
    '1c3e2f97-ce16-436b-8c65-2d9ce86a1d2c'::uuid,  -- 2017, hiacevan_201811.pdf
    '9c06a5da-a95d-4f8b-9b75-17cc9a9490b0'::uuid,  -- 2019, hiacevan_201903.pdf
    '4739f55d-37ed-452f-8b97-2c9efdc383eb'::uuid,  -- 2020, hiacevan_202012.pdf
    '118d199d-f989-401e-bfa6-0093fc791f29'::uuid,  -- 2021, hiacevan_202109.pdf
    '078e767d-2310-4b64-965c-10cb80f1580f'::uuid,  -- 2022, HIACE-VAN_OM_JP_M26B03_1_2203.pdf
    '0f15772d-b31b-40f5-9b6b-4aa126caa709'::uuid]; -- 2024, HIACE-VAN_OM_JP_M26B49_1_2401.pdf

  v_books uuid[];

  -- The 型式 codes each book's own table prints (BU-ENG-41 model_codes).
  v_bus_codes_new text[] := array['TRH223B', 'TRH228B', 'GDH223B'];
  v_bus_codes_old text[] := array['TRH223B', 'TRH228B', 'KDH223B'];
  v_van_codes_old text[] := array['TRH200V', 'TRH200K', 'TRH211K', 'TRH221K', 'TRH216K', 'TRH226K',
                                   'KDH201V', 'KDH201K', 'KDH211K', 'KDH221K', 'KDH206V', 'KDH206K'];
  v_van_codes_new text[] := array['TRH200V', 'TRH200K', 'TRH211K', 'TRH221K', 'TRH216K', 'TRH226K',
                                   'GDH201V', 'GDH201K', 'GDH211K', 'GDH221K', 'GDH206V', 'GDH206K'];

  v_fam_trh228b uuid := gen_random_uuid();
  v_fam_kdh223b uuid := gen_random_uuid();
  v_fam_gdh223b uuid := gen_random_uuid();

  v_car_trh228b uuid := gen_random_uuid();
  v_car_kdh223b uuid := gen_random_uuid();
  v_car_gdh223b uuid := gen_random_uuid();
  v_car_reg_trh200v uuid := gen_random_uuid();
  v_car_reg_gdh201v uuid := gen_random_uuid();

  v_ev_hiace_bus text := '車両仕様 型式 エンジン 駆動方式 — TRH223B 2TR-FE（2.7L ガソリン） FR（後輪駆動） / TRH228B 4WD（4 輪駆動） / GDH223B 1GD-FTV（2.8L ディーゼル） FR（後輪駆動）, printed in "Toyota HiAce Commuter 2020" owner''s manual, PDF p. 478 (printed p. 476); the 2021 (p. 456), 2022 (p. 454) and 2024 (p. 430) books print the same rows';
  v_ev_reg_kdh text := '車両仕様 型式 エンジン 駆動方式 — TRH200V 1TR-FE（2.0L ガソリン） FR / TRH216K・TRH226K 2TR-FE 4WD / GDH201V 1GD-FTV（2.8L ディーゼル） FR, printed in "Toyota Regius Ace 2019" owner''s manual, PDF p. 467 (printed p. 465); the 2010 book (p. 371, printed p. 369) prints TRH200V 1TR-FE and KDH201V 1KD-FTV';
  v_ev_trh228b text := '型式 TRH228B 2TR-FE（2.7L ガソリン） 4WD（4 輪駆動） — printed in the "Toyota HiAce Commuter" owner''s manual, PDF p. 325 (printed p. 323), and in every later commuter book (2024: p. 430)';
  v_ev_kdh223b text := '型式 KDH223B 1KD-FTV（3.0L ディーゼル） FR（後輪駆動） — printed in the "Toyota HiAce Commuter / Regius Ace 2011" owner''s manual, PDF p. 325 (printed p. 323); the 2012 (p. 347), 2013 (p. 349), 2014 (p. 357) and 2016 (p. 365) books print the same row';
  v_ev_gdh223b text := '型式 GDH223B 1GD-FTV（2.8L ディーゼル） FR（後輪駆動） — printed in the "Toyota HiAce Commuter / Regius Ace 2019" owner''s manual, PDF p. 425 (printed p. 423), and in every commuter book from 2020 (2024: p. 430)';
  v_ev_reg_trh200v text := '型式 TRH200V 1TR-FE（2.0L ガソリン） FR（後輪駆動） — printed in "Toyota Regius Ace 2010" owner''s manual, PDF p. 371 (printed p. 369); the later Regius Ace books print the same row (2018: p. 467)';
  v_ev_reg_gdh201v text := '型式 GDH201V 1GD-FTV（2.8L ディーゼル） FR（後輪駆動） — printed in "Toyota Regius Ace 2018" owner''s manual, PDF p. 467 (printed p. 465); the 2019 book prints the same row';

  v_row jsonb;
  v_before jsonb;
  v_n integer;
  v_v2 integer;
  v_cars uuid[];
begin
  v_books := v_commuter || v_combined_old || array[v_combined_new] || v_reg_old || v_reg_new || v_hiace_old || v_hiace_new;
  v_cars := array[v_hiace_bus, v_reg_kdh, v_car_trh228b, v_car_kdh223b, v_car_gdh223b, v_car_reg_trh200v, v_car_reg_gdh201v,
                  -- Claude, 1 Dec ~05:50: the owner's HiAce Wagon batch added the wagon car TRH214W (93cfe181) at 05:35, and
                  -- the worker put the Hiace VAN books' values on it (they had no 型式 codes yet). The van books get their
                  -- codes below; queuing the three Hiace vans re-places every van book's values from scratch (retickDrafts),
                  -- which takes the wagon back off them. The wagon is queued too, for its own books.
                  'e1709502-f970-4a1d-a470-f49bd0d009f6'::uuid,  -- Hiace KDH201V Van
                  '0a54abe5-9763-4f41-abbb-6a9f782724f0'::uuid,  -- Hiace GDH201V Van
                  '37a5d48f-602a-464c-bf0b-a9ead06e4691'::uuid,  -- Hiace TRH200V Van
                  '93cfe181-7400-4954-bbe6-01b2489f9d14'::uuid]; -- Hiace TRH214W (wagon)

  ------------------------------------------------------------------ guards: the exact live state read above
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_43%';
  if v_n > 0 then
    raise exception 'BU-ENG-43 audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;

  select count(*) into v_n from public.vehicle_platform where upper(code) in ('TRH228B', 'KDH223B', 'GDH223B');
  if v_n <> 0 then
    raise exception 'a family with code TRH228B / KDH223B / GDH223B already exists: this paste looks already applied, or the catalogue changed. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog where upper(coalesce(chassis_code, '')) in ('TRH228B', 'KDH223B', 'GDH223B');
  if v_n <> 0 then
    raise exception 'a car with chassis TRH228B / KDH223B / GDH223B already exists: this paste looks already applied, or the catalogue changed. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where lower(make) = 'toyota' and lower(model) = 'regiusace' and upper(coalesce(chassis_code, '')) in ('TRH200V', 'GDH201V');
  if v_n <> 0 then
    raise exception 'a Regiusace car on TRH200V or GDH201V already exists: this paste looks already applied. Nothing changed.';
  end if;

  select count(*) into v_n from public.vehicle_platform p
  where p.id in (v_fam_trh223b, v_fam_kdh201v, v_fam_gdh201v, v_fam_trh200v) and p.maker = 'Toyota';
  if v_n <> 4 then
    raise exception 'the four families the books are saved on are not the Toyota rows this file guards. Nothing changed.';
  end if;

  -- The bus car: Toyota Hiace TRH223B, 2TR-FE, Bus, market NULL.
  select to_jsonb(c) into v_before from public.vehicle_catalog c where c.id = v_hiace_bus;
  if v_before is null or v_before ->> 'make' <> 'Toyota' or v_before ->> 'model' <> 'Hiace'
     or v_before ->> 'chassis_code' <> 'TRH223B' or v_before ->> 'engine_code' <> '2TR-FE'
     or v_before ->> 'body_type' <> 'Bus' or v_before ->> 'market' is not null
     or v_before ->> 'platform_id' <> v_fam_trh223b::text or v_before ->> 'merged_into_id' is not null then
    raise exception 'the Hiace TRH223B bus is not the row read on 1 Dec (2TR-FE, Bus, market NULL): %', v_before;
  end if;
  -- The Regius Ace van: KDH201V 1KD-FTV, market NULL.
  select to_jsonb(c) into v_before from public.vehicle_catalog c where c.id = v_reg_kdh;
  if v_before is null or v_before ->> 'make' <> 'Toyota' or v_before ->> 'model' <> 'Regiusace'
     or v_before ->> 'chassis_code' <> 'KDH201V' or v_before ->> 'engine_code' <> '1KD-FTV'
     or v_before ->> 'body_type' <> 'Van' or v_before ->> 'market' is not null
     or v_before ->> 'platform_id' <> v_fam_kdh201v::text or v_before ->> 'merged_into_id' is not null then
    raise exception 'the Regiusace KDH201V van is not the row read on 1 Dec (1KD-FTV, Van, market NULL): %', v_before;
  end if;
  -- The three JP cars the new cars copy their engine data from (and that no figure may move off them).
  select count(*) into v_n from public.vehicle_catalog c
  where c.id in (v_hiace_kdh, v_hiace_trh, v_hiace_gdh) and c.make = 'Toyota' and c.model = 'Hiace'
    and c.body_type = 'Van' and c.market = 'JP'
    and c.engine_family_id in (v_eng_1kd, v_eng_1tr, v_eng_1gd) and c.merged_into_id is null;
  if v_n <> 3 then
    raise exception 'the three JP Hiace vans (KDH201V / TRH200V / GDH201V) are not the rows read on 1 Dec: % are. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.engine_family
  where (id = v_eng_2tr and upper(code) = '2TR-FE') or (id = v_eng_1kd and upper(code) = '1KD-FTV')
     or (id = v_eng_1tr and upper(code) = '1TR-FE') or (id = v_eng_1gd and upper(code) = '1GD-FTV');
  if v_n <> 4 then
    raise exception 'the four engine families (2TR-FE / 1KD-FTV / 1TR-FE / 1GD-FTV) are not the rows this file guards. Nothing changed.';
  end if;

  -- The 30 books, exactly as read: market JP, waiting_check, no models, no 型式 codes, the family and engines on record.
  select count(*) into v_n from public.maintenance_manual m
  where m.id = any(v_books) and m.make = 'Toyota' and m.market = 'JP' and m.status = 'waiting_check'
    and m.models is null and m.model_codes is null;
  if v_n <> 30 then
    raise exception 'the 30 books are not the rows read on 1 Dec (JP, waiting_check, no models, no 型式 codes): % are. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id = any(v_commuter) and m.model = 'HiAce Commuter' and m.platform_id = v_fam_trh223b
    and cardinality(coalesce(m.extra_platform_ids, '{}'::uuid[])) = 0 and m.engine_codes = array['2TR-FE', '1GD-FTV'];
  if v_n <> 4 then
    raise exception 'the four HiAce Commuter books are not the rows read on 1 Dec: % are. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id = any(v_combined_old) and m.model = 'Regiusace' and m.platform_id = v_fam_trh223b
    and cardinality(coalesce(m.extra_platform_ids, '{}'::uuid[])) = 0 and m.engine_codes = array['2TR-FE', '1KD-FTV'];
  if v_n <> 5 then
    raise exception 'the five pre-2017 "HiAce Commuter / Regius Ace" books are not the rows read on 1 Dec: % are. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id = v_combined_new and m.model = 'Regiusace' and m.platform_id = v_fam_trh223b
    and m.engine_codes = array['2TR-FE', '1GD-FTV'];
  if v_n <> 1 then
    raise exception 'the 2017 "HiAce Commuter / Regius Ace" book is not the row read on 1 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id = any(v_reg_old) and m.model = 'Regiusace' and m.platform_id = v_fam_kdh201v
    and m.extra_platform_ids = array[v_fam_trh200v] and m.engine_codes = array['1TR-FE', '2TR-FE', '1KD-FTV'];
  if v_n <> 6 then
    raise exception 'the six Regius Ace books on KDH201V are not the rows read on 1 Dec: % are. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id = any(v_reg_new) and m.model = 'Regiusace' and m.platform_id = v_fam_gdh201v
    and m.extra_platform_ids = array[v_fam_trh200v] and m.engine_codes = array['1TR-FE', '2TR-FE', '1GD-FTV'];
  if v_n <> 2 then
    raise exception 'the two Regius Ace books on GDH201V are not the rows read on 1 Dec: % are. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id = any(v_hiace_old) and m.model = 'Hiace' and m.platform_id = v_fam_kdh201v
    and m.extra_platform_ids = array[v_fam_trh200v] and m.engine_codes = array['1KD-FTV', '1TR-FE', '2TR-FE'];
  if v_n <> 6 then
    raise exception 'the six HiAce books on KDH201V are not the rows read on 1 Dec: % are. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id = any(v_hiace_new) and m.model = 'Hiace' and m.platform_id = v_fam_gdh201v
    and m.extra_platform_ids = array[v_fam_trh200v] and m.engine_codes = array['1GD-FTV', '1TR-FE', '2TR-FE'];
  if v_n <> 6 then
    raise exception 'the six HiAce books on GDH201V are not the rows read on 1 Dec: % are. Nothing changed.', v_n;
  end if;

  -- No value in these books is approved: this file never runs over approved values.
  select count(*) into v_n from public.maintenance_manual_spec_row r where r.manual_id = any(v_books) and r.status = 'active';
  if v_n <> 0 then
    raise exception '% value(s) of these books are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;
  -- The values the audit entry counts (read 1 Dec: 1,810 values, 1,300 waiting for a car).
  select count(*) into v_n from public.maintenance_manual_spec_row r where r.manual_id = any(v_books);
  if v_n <> 1810 then
    raise exception 'these books hold % values, not the 1,810 this file was built on. Nothing changed.', v_n;
  end if;
  select count(*) into v_v2 from public.maintenance_manual_spec_row r
  where r.manual_id = any(v_books) and (r.version_ids is null or cardinality(r.version_ids) = 0);
  -- 1,300 when read; 1,269 at 05:46 after the worker put 31 waiting Hiace VAN values on the new wagon car TRH214W
  -- (see v_cars). Anything outside that range is a state this file was not built for.
  if v_v2 < 1269 or v_v2 > 1300 then
    raise exception '% of these books'' values are waiting for a car, not the 1,269–1,300 this file was built on. Nothing changed.', v_v2;
  end if;
  -- The only car outside this file's own that may tick these books' values is the wagon TRH214W (93cfe181).
  select count(*) into v_n
  from public.maintenance_manual_spec_row r
  cross join lateral unnest(r.version_ids) vid
  join public.vehicle_catalog c on c.id = vid
  where r.manual_id = any(v_books) and c.model = 'Hiace' and c.chassis_code not in ('KDH201V', 'GDH201V', 'TRH200V', 'TRH223B', 'TRH214W');
  if v_n <> 0 then
    raise exception '% value tick(s) of these books are on a Hiace car this file does not know. Nothing changed.', v_n;
  end if;

  ------------------------------------------------------------------ 1. the bus car and the Regius Ace van: market JP + the book's page
  select to_jsonb(c) into v_before from public.vehicle_catalog c where c.id = v_hiace_bus;
  update public.vehicle_catalog
  set market = 'JP', market_source = 'manual', market_evidence = v_ev_hiace_bus,
      market_set_at = now(), updated_at = now()
  where id = v_hiace_bus;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_43_car_market', 'vehicle_catalog', c.id::text, v_before, to_jsonb(c)
  from public.vehicle_catalog c where c.id = v_hiace_bus;

  select to_jsonb(c) into v_before from public.vehicle_catalog c where c.id = v_reg_kdh;
  update public.vehicle_catalog
  set market = 'JP', market_source = 'manual', market_evidence = v_ev_reg_kdh,
      market_set_at = now(), updated_at = now()
  where id = v_reg_kdh;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_43_car_market', 'vehicle_catalog', c.id::text, v_before, to_jsonb(c)
  from public.vehicle_catalog c where c.id = v_reg_kdh;

  ------------------------------------------------------------------ 2. the three families a printed code makes (resolve_vehicle_catalog_links' own rule)
  insert into public.vehicle_platform (id, code, label, maker)
  values (v_fam_trh228b, 'TRH228B', 'Toyota · TRH228B', 'Toyota'),
         (v_fam_kdh223b, 'KDH223B', 'Toyota · KDH223B', 'Toyota'),
         (v_fam_gdh223b, 'GDH223B', 'Toyota · GDH223B', 'Toyota');
  for v_row in select to_jsonb(p) from public.vehicle_platform p
               where p.id in (v_fam_trh228b, v_fam_kdh223b, v_fam_gdh223b) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_43_family_created', 'vehicle_platform', v_row ->> 'id', null, v_row);
  end loop;

  ------------------------------------------------------------------ 3. the three bus cars and the two Regius Ace cars the tables print
  -- Engine family, displacement, fuel words, seats, doors, class and generation are the catalogue's own data of the
  -- same engine / the sibling car of the same 型式 table (the TRH223B bus for the bus rows, the Hiace vans for the van
  -- rows). The body and the drive are the table's (Bus on a *B code, Van on a *V code; 4WD where the table prints it).
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel_type, fuel_category, fuel_grade, drivetrain, body_type, doors, seating_capacity, vehicle_class, generation,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, added_from_manual_id,
    source, status, created_at, updated_at
  ) values
  (v_car_trh228b, 'Toyota', 'Hiace', 'TRH228B', '2TR-FE', v_eng_2tr, 2693, 2.7,
   'Petrol', 'Gas', '87', '4WD', 'Bus', 4, 14, 'car', '5th Gen',
   2004, null::smallint, null::integer, null::smallint,
   v_fam_trh228b, 'JP', 'manual', v_ev_trh228b, 'b771d634-b4c3-407b-ad55-7f09b53099f1',
   'manual', 'active', now(), now()),
  (v_car_kdh223b, 'Toyota', 'Hiace', 'KDH223B', '1KD-FTV', v_eng_1kd, 2982, 3.0,
   'Diesel', 'Diesel', 'Diesel', '2WD', 'Bus', 4, 14, 'car', '5th Gen',
   2004, null::smallint, null::integer, null::smallint,
   v_fam_kdh223b, 'JP', 'manual', v_ev_kdh223b, 'b771d634-b4c3-407b-ad55-7f09b53099f1',
   'manual', 'active', now(), now()),
  (v_car_gdh223b, 'Toyota', 'Hiace', 'GDH223B', '1GD-FTV', v_eng_1gd, 2754, 2.8,
   'Diesel', 'Diesel', 'Diesel', '2WD', 'Bus', 4, 14, 'car', '5th Gen',
   2004, null::smallint, null::integer, null::smallint,
   v_fam_gdh223b, 'JP', 'manual', v_ev_gdh223b, 'd08efe6a-3a52-4e5e-a017-1fa6d0d568fd',
   'manual', 'active', now(), now()),
  (v_car_reg_trh200v, 'Toyota', 'Regiusace', 'TRH200V', '1TR-FE', v_eng_1tr, 1998, 2.0,
   'Petrol', 'Gas', '87', '2WD', 'Van', 5, 3, 'car', '5th Gen',
   2004, null::smallint, null::integer, null::smallint,
   v_fam_trh200v, 'JP', 'manual', v_ev_reg_trh200v, '19accac2-ba25-4999-84d1-fe5e01b3dfa5',
   'manual', 'active', now(), now()),
  (v_car_reg_gdh201v, 'Toyota', 'Regiusace', 'GDH201V', '1GD-FTV', v_eng_1gd, 2754, 2.8,
   'Diesel', 'Diesel', 'Diesel', '2WD', 'Van', 5, 3, 'car', '5th Gen',
   2004, null::smallint, null::integer, null::smallint,
   v_fam_gdh201v, 'JP', 'manual', v_ev_reg_gdh201v, '0910f7b8-152f-4f8e-98a1-05db96294a79',
   'manual', 'active', now(), now());
  for v_row in select to_jsonb(c) from public.vehicle_catalog c
               where c.id in (v_car_trh228b, v_car_kdh223b, v_car_gdh223b, v_car_reg_trh200v, v_car_reg_gdh201v) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_43_car_created', 'vehicle_catalog', v_row ->> 'id', null, v_row);
  end loop;

  ------------------------------------------------------------------ 4. every book: the names its cover prints and the 型式 codes its table prints
  select jsonb_agg(to_jsonb(m)) into v_before from public.maintenance_manual m where m.id = any(v_books);

  -- The four HiAce Commuter books: the cover prints HIACE, the table TRH223B / TRH228B / GDH223B.
  update public.maintenance_manual
  set models = array['Hiace'], model_codes = v_bus_codes_new, updated_at = now()
  where id = any(v_commuter);
  -- The six "HiAce Commuter / Regius Ace" books: the cover prints both names, the table the bus codes.
  update public.maintenance_manual
  set models = array['Hiace', 'Regiusace'], model_codes = v_bus_codes_old, updated_at = now()
  where id = any(v_combined_old);
  update public.maintenance_manual
  set models = array['Hiace', 'Regiusace'], model_codes = v_bus_codes_new, updated_at = now()
  where id = v_combined_new;
  -- The van books: the van codes, so a bus figure never reaches them (and their van figures never reach a bus).
  update public.maintenance_manual
  set model_codes = v_van_codes_old, updated_at = now()
  where id = any(v_reg_old) or id = any(v_hiace_old);
  update public.maintenance_manual
  set model_codes = v_van_codes_new, updated_at = now()
  where id = any(v_reg_new) or id = any(v_hiace_new);

  for v_row in select jsonb_array_elements(v_before) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    select null, 'bu_eng_43_book_codes_and_badges', 'maintenance_manual', m.id::text, v_row, to_jsonb(m)
    from public.maintenance_manual m where m.id::text = v_row ->> 'id';
  end loop;

  ------------------------------------------------------------------ 5. queue the seven cars for the car-match worker
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c where c.id = any(v_cars)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_43_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', cardinality(v_cars),
            'reason', 'BU-ENG-43: the bus car, the Regius Ace van, and the five cars the tables print'));

  ------------------------------------------------------------------ 6. after-check: the state this file set out to make
  select count(*) into v_n from public.vehicle_catalog c
  where c.id in (v_hiace_bus, v_reg_kdh) and c.market = 'JP' and c.market_source = 'manual' and c.market_evidence is not null;
  if v_n <> 2 then
    raise exception 'after the fix % of the two cars are JP with the book''s page, not two. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_car_trh228b and c.chassis_code = 'TRH228B' and c.engine_code = '2TR-FE' and c.body_type = 'Bus'
    and c.drivetrain = '4WD' and c.platform_id = v_fam_trh228b;
  if v_n <> 1 then
    raise exception 'after the fix TRH228B is not the 2TR-FE 4WD bus of its own family. Rolled back.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_car_kdh223b and c.chassis_code = 'KDH223B' and c.engine_code = '1KD-FTV' and c.body_type = 'Bus'
    and c.drivetrain = '2WD' and c.platform_id = v_fam_kdh223b;
  if v_n <> 1 then
    raise exception 'after the fix KDH223B is not the 1KD-FTV 2WD bus of its own family. Rolled back.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_car_gdh223b and c.chassis_code = 'GDH223B' and c.engine_code = '1GD-FTV' and c.body_type = 'Bus'
    and c.drivetrain = '2WD' and c.platform_id = v_fam_gdh223b;
  if v_n <> 1 then
    raise exception 'after the fix GDH223B is not the 1GD-FTV 2WD bus of its own family. Rolled back.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_car_reg_trh200v and c.make = 'Toyota' and c.model = 'Regiusace' and c.chassis_code = 'TRH200V'
    and c.engine_code = '1TR-FE' and c.body_type = 'Van' and c.drivetrain = '2WD' and c.platform_id = v_fam_trh200v;
  if v_n <> 1 then
    raise exception 'after the fix the Regiusace TRH200V car is not the 1TR-FE van of the TRH200V family. Rolled back.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_car_reg_gdh201v and c.make = 'Toyota' and c.model = 'Regiusace' and c.chassis_code = 'GDH201V'
    and c.engine_code = '1GD-FTV' and c.body_type = 'Van' and c.drivetrain = '2WD' and c.platform_id = v_fam_gdh201v;
  if v_n <> 1 then
    raise exception 'after the fix the Regiusace GDH201V car is not the 1GD-FTV van of the GDH201V family. Rolled back.';
  end if;
  -- No bus code is a van and no van code is a bus (the data's own "never the wrong body").
  select count(*) into v_n from public.vehicle_catalog c
  where c.make = 'Toyota'
    and ((upper(coalesce(c.chassis_code, '')) in ('TRH223B', 'TRH228B', 'KDH223B', 'GDH223B') and c.body_type <> 'Bus')
      or (upper(coalesce(c.chassis_code, '')) in ('TRH200V', 'KDH201V', 'GDH201V') and c.body_type <> 'Van'));
  if v_n <> 0 then
    raise exception '% car(s) carry a bus code on a van body or the other way round. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id in (v_car_trh228b, v_car_kdh223b, v_car_gdh223b, v_car_reg_trh200v, v_car_reg_gdh201v)
    and c.market = 'JP' and c.market_source = 'manual' and c.added_from_manual_id is not null
    and c.merged_into_id is null and c.powertrain = 'ice';
  if v_n <> 5 then
    raise exception 'after the fix % of the five new cars are not JP / from a book / petrol-or-diesel, not five. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_platform p
  where (p.id = v_fam_trh228b and p.code = 'TRH228B') or (p.id = v_fam_kdh223b and p.code = 'KDH223B')
     or (p.id = v_fam_gdh223b and p.code = 'GDH223B');
  if v_n <> 3 then
    raise exception 'after the fix % of the three new families carry their code, not three. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id = any(v_commuter) and m.models = array['Hiace'] and m.model_codes = v_bus_codes_new;
  if v_n <> 4 then
    raise exception 'after the fix % of the four HiAce Commuter books carry HIACE and the bus codes, not four. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where (m.id = any(v_combined_old) and m.models = array['Hiace', 'Regiusace'] and m.model_codes = v_bus_codes_old)
     or (m.id = v_combined_new and m.models = array['Hiace', 'Regiusace'] and m.model_codes = v_bus_codes_new);
  if v_n <> 6 then
    raise exception 'after the fix % of the six "HiAce Commuter / Regius Ace" books carry both names and the bus codes, not six. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where (m.id = any(v_reg_old) or m.id = any(v_hiace_old)) and m.model_codes = v_van_codes_old;
  if v_n <> 12 then
    raise exception 'after the fix % of the twelve pre-2017 van books carry the old van codes, not twelve. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where (m.id = any(v_reg_new) or m.id = any(v_hiace_new)) and m.model_codes = v_van_codes_new;
  if v_n <> 8 then
    raise exception 'after the fix % of the eight 2017+ van books carry the new van codes, not eight. Rolled back.', v_n;
  end if;
  -- No bus code on a van book and no van code on a bus book: the two vehicles stay apart in the library and the gate.
  select count(*) into v_n from public.maintenance_manual m
  where (m.id = any(v_commuter) or m.id = any(v_combined_old) or m.id = v_combined_new)
    and ((m.model_codes && v_van_codes_old) or (m.model_codes && v_van_codes_new));
  if v_n <> 0 then
    raise exception 'a bus book now prints a van code (%). Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where (m.id = any(v_reg_old) or m.id = any(v_reg_new) or m.id = any(v_hiace_old) or m.id = any(v_hiace_new))
    and m.model_codes && array['TRH223B', 'TRH228B', 'KDH223B', 'GDH223B'];
  if v_n <> 0 then
    raise exception 'a van book now prints a bus code (%). Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r where r.manual_id = any(v_books) and r.status = 'active';
  if v_n <> 0 then
    raise exception 'after the fix % value(s) are approved: nothing is approved by this file. Rolled back.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_car_match q where q.vehicle_catalog_id = any(v_cars);
  if v_n <> cardinality(v_cars) then
    raise exception 'after the fix % of the % cars are queued for the worker. Rolled back.', v_n, cardinality(v_cars);
  end if;
end $do$;

-- The report the owner reads after pasting.
-- 1. Every Hiace / Regius Ace car now in the catalogue: the codes the books print, with body and drive.
select c.model, c.chassis_code, c.engine_code, c.body_type, c.drivetrain, c.market,
       c.production_start_year as start_year, c.production_end_year as end_year,
       c.added_from_manual_id is not null as from_a_book
from public.vehicle_catalog c
where c.make = 'Toyota' and lower(c.model) in ('hiace', 'regiusace') and c.merged_into_id is null
order by c.model, c.chassis_code, c.engine_code;

-- 2. The 30 books: the names they answer to, the 型式 codes they print, and their values.
select m.model, m.year_from, m.month_from, coalesce(array_to_string(m.models, ' + '), '—') as names,
       array_to_string(m.model_codes, ', ') as printed_codes,
       (select count(*) from public.maintenance_manual_spec_row r where r.manual_id = m.id) as values_in_book,
       (select count(*) from public.maintenance_manual_spec_row r where r.manual_id = m.id and r.status = 'active') as approved
from public.maintenance_manual m
where lower(m.make) = 'Toyota' and (lower(coalesce(m.model, '')) like '%hiace%' or lower(coalesce(m.model, '')) like '%regius%')
order by m.model, m.year_from, m.month_from;

-- 3. The queue the worker empties within a minute (this paste queues only its own seven cars).
select count(*) as cars_in_the_queue from public.maintenance_manual_car_match;

-- 4. What this paste changed, one row per change.
select action, count(*) from public.dominion_audit_log where action like 'bu_eng_43%' group by action order by action;

commit;

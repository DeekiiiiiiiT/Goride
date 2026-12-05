-- ============================================================================
-- BU-ENG-69 (closing paste) — the last cars the books print, so their 4WD / engine / turbo / hybrid / market figures land
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026): ~200 values still wait "the cars this book covers have no <4WD / engine /
-- TURBO / HYBRID> version", "covers none" or "no proven market". Each is a car the book prints that the catalogue lacks,
-- or a car missing the one fact (turbo, hybrid, gearbox, drive, market) the figure names. 0 approved values.
--
-- WHAT THE BOOKS PRINT -> WHAT THIS DOES
--   ADDS 19 CARS (each a copy of its twin: family, body, fuel words, market JP; own engine, drive, gearbox, run):
--     Succeed NCP55V / NCP59G 1NZ-FE 4WD 4AT 2002-07→2014-08  succeed_201006 p.317 型式 table; p.312 ATF 4WD車 6.9
--     Succeed NCP165V 1NZ-FE 4WD CVT from 2014-09            probox_201408 p.252 / 201811 p.314 (160 series: NCP165V 4WD);
--                                                             CVT フルード FE 4WD 7.88 (p.249); Succeed books' own 4WD figures
--     Axio NRE160 1NR-FE FF CVT 2012-05→2019-08               corollaaxio_201205 p.362 … 201710 (NRE160); 201909 drops it
--     Axio ZRE142 / ZRE144 2ZR-FAE FF / 4WD CVT 2010-05→2012-04  corollaaxio_201005 型式 table; CVT フルード TC 8.11 / 7.98
--     Fielder ZRE142G / ZRE144G 2ZR-FAE, NZE144G 1NZ-FE 4WD, CVT 2010-05→2012-04  corollafielder_201005 型式 table, p.279
--     Corolla Sport NRE214H 8NR-FTS 4WD CVT (Multidrive) 2018-06→2022-09  corollasport_201806 / 202107 型式 table
--     Corolla ZWE214 2ZR-FXE 4WD (rear 1MM) 2019-09→2022-09; ZWE215 4WD (rear 1WM) from 2022-10
--                                                             corolla_hybrid_202111; COROLLA-HEV_OM_JP_M12Q47_3_2307, M12V37_1_2605
--     Corolla Touring ZWE214W / ZWE215W, the same            corollatouring_hybrid_202007; COROLLA-TOURING-HEV M12Q49_3_2307, M12V38_1_2605
--     Aqua MXPK16 M15A-FXE 4WD from 2021-07                   AQUA_OM_JP_M52L42_5_2209; AQUA-HEV_OM_JP_M52J84_1_2509
--     Corolla Cross ZVG15 2ZR-FXE 4WD 2021-09→2023-09         COROLLA-CROSS-HEV_OM_JP_M16547_5_2211 (ZVG11 FF / ZVG15 4WD)
--     Corolla Cross ZVG16 2ZR-FXE 4WD from 2023-10            COROLLA-CROSS-HEV_OM_JP_M16607_4_2411 (ZVG13 FF / ZVG16 4WD)
--     Corolla Cross MXGH15 M20A-FXS 4WD hybrid from 2025-08   COROLLA-CROSS-HEV_OM_JP_M16582_1_2508, M16585_2_2609
--     Town Ace S413M 2NR-VE 4WD from 2020-06                  TOWN-ACE_OM_JP_MBZ226_5_2311, MBZ412_1_2506 (S413M 4WD)
--   SETS FACTS ON 16 CARS:
--     Corolla Cross ZVG13: AWD → FF, start 2021-09 → 2023-10 (the 2024+ books print ZVG13 FF; ZVG11 / ZVG15 before);
--       ZVG11 ends 2023-09.
--     Town Ace / Lite Ace S412M / S412U (3SZ-VE 4WD): no gearbox → AT / MT (townacevan_201006 p.218: T-IV ATF,
--       トランスファー（オートマチック車の4WD車）, and マニュアルトランスミッション 4WD 2.4).
--     Succeed NHP160V: engine type Hybrid, gearbox eCVT (its book prints the inverter coolant).
--     Turbo: Hilux GUN125 2GD-FTV, Land Cruiser FJA300W F33A-FTV, LC250 GDJ250W 1GD-FTV, LC70 GDJ76W 1GD-FTV,
--       Prado GDJ150W / GDJ151W 1GD-FTV → Turbo Diesel; LC VJA300W V35A-FTS → Turbo; LC VJH300W → Hybrid Turbo.
--       Their books print an intercooler coolant figure (only a turbo engine has one).
--     Mark X GRX130 4GR-FSE: market JP, drive FR (markx_201208 / 201409 / 201611 型式 table: GRX130 4GR-FSE FR).
--   Then queues the 35 cars.
-- ============================================================================

begin;

do $do$
declare
  v_row jsonb;
  v_n integer;
  v_set uuid[] := array[
    '7c63a405-8e30-4005-b4f0-e305e9ada459','db3eab89-2a1e-4a1e-9298-c82736fd35ad',
    'fb8fa2ac-56a1-4c32-9c54-264eda0191fb','21830078-958e-4f23-8439-33c35acd8a9c','fa5fe4cd-5641-4d08-b2e5-5f992bd6252b','7060dce9-0a63-4df6-b35f-333836eb0bff',
    '4aa8df7b-6e6c-4f9b-9a8c-40deebbf0dda',
    '6d65eb6e-9162-447a-976a-d7294cca8a0d','26fd8050-221b-4d91-af70-be3139eb8091','af8847c3-e85b-43a1-8c23-4d568b0364b2','9a18cb1d-748a-481f-a96d-76c796dbd298',
    '3620c6ee-14ba-4621-a858-36775624df17','93d70552-9885-48be-bd87-4f9c79bdd0e0','87566c2c-4e13-4088-a2fb-284950fa0fdf','70459373-b004-4909-8e80-6a9c88d1f41e',
    'c1ed4006-a4c1-4a52-adcc-9d1c6365ebfe']::uuid[];
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_final%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 closing audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;

  -- ---------- the 19 new cars ----------
  create temp table bu69_n (
    id uuid primary key default gen_random_uuid(), twin uuid, code text, eng text, efam uuid, cc integer, l numeric,
    dr text, tm text, et text, sy integer, sm integer, ey integer, em integer, book uuid, ev text) on commit drop;
  insert into bu69_n (twin, code, eng, efam, cc, l, dr, tm, et, sy, sm, ey, em, book, ev) values
   ('ef73313c-94ef-4ff8-9a93-357ee12e063e','NCP55V','1NZ-FE',null,null,null,'4WD','4AT',null,2002,7,2014,8,'c2573c23-7ed0-4aa6-8365-09f772e4e93f','型式 NCP55V 1NZ-FE 4WD (succeed_201006.pdf PDF p. 317); 4WD automatic only: ATF 4WD車 6.9 L (p. 312)'),
   ('3f2eb434-7782-4ab8-b774-658f5f9c586e','NCP59G','1NZ-FE',null,null,null,'4WD','4AT',null,2002,7,2014,8,'c2573c23-7ed0-4aa6-8365-09f772e4e93f','型式 NCP59G 1NZ-FE 4WD (succeed_201006.pdf PDF p. 317); 4WD automatic only: ATF 4WD車 6.9 L (p. 312)'),
   ('d411c7b1-8d92-429d-b1c4-38cba2f3ac14','NCP165V','1NZ-FE',null,null,null,'4WD','CVT',null,2014,9,null,null,'d9f04953-623c-4962-967a-ddaa7c1a8d0c','型式 NCP165V 1NZ-FE 4WD in the 160-series table (probox_201408.pdf PDF p. 252, probox_201811 p. 314); CVT フルード FE 4WD 7.88 L (p. 249); the Succeed 2014+ books print 4WD figures'),
   ('0e2717b2-e94d-436a-8434-3cb4d638b395','NRE160','1NR-FE','927c8c67-1cad-4ce2-a295-67a5ae799774',1329,1.3,'2WD','CVT',null,2012,5,2019,8,'d86ce70e-3e44-498a-ad1d-f807a816a060','型式 NRE160 1NR-FE FF (corollaaxio_201205.pdf PDF p. 362, 201503, 201605, 201710; not in 201909); CVT フルード 1NR-FE FF 6.42 L'),
   ('1981e5c4-3b9e-4e60-adeb-0d4af42618b4','ZRE142','2ZR-FAE','2522087e-61dd-47b0-b9f4-9187bc20627f',1798,1.8,'2WD','CVT',null,2010,5,2012,4,'899c65d3-66df-440a-b30b-b220d6e32470','型式 ZRE142 2ZR-FAE FF (corollaaxio_201005.pdf 型式 table); CVT フルード TC 2ZR-FAE FF 8.11 L'),
   ('1981e5c4-3b9e-4e60-adeb-0d4af42618b4','ZRE144','2ZR-FAE','2522087e-61dd-47b0-b9f4-9187bc20627f',1798,1.8,'4WD','CVT',null,2010,5,2012,4,'899c65d3-66df-440a-b30b-b220d6e32470','型式 ZRE144 2ZR-FAE 4WD (corollaaxio_201005.pdf 型式 table); CVT フルード TC 2ZR-FAE 4WD 7.98 L'),
   ('1d2b45f9-9262-4864-9736-4881524ff7ab','ZRE142G','2ZR-FAE','2522087e-61dd-47b0-b9f4-9187bc20627f',1798,1.8,'2WD','CVT',null,2010,5,2012,4,'517a3a94-6d6e-4f6a-9f9a-b16552967e06','型式 ZRE142G 2ZR-FAE FF (corollafielder_201005.pdf 型式 table); CVT フルード TC 8.11 L (PDF p. 279)'),
   ('1d2b45f9-9262-4864-9736-4881524ff7ab','ZRE144G','2ZR-FAE','2522087e-61dd-47b0-b9f4-9187bc20627f',1798,1.8,'4WD','CVT',null,2010,5,2012,4,'517a3a94-6d6e-4f6a-9f9a-b16552967e06','型式 ZRE144G 2ZR-FAE 4WD (corollafielder_201005.pdf 型式 table); CVT フルード TC 7.98 L (PDF p. 279)'),
   ('1d2b45f9-9262-4864-9736-4881524ff7ab','NZE144G','1NZ-FE',null,null,null,'4WD','CVT',null,2010,5,2012,4,'517a3a94-6d6e-4f6a-9f9a-b16552967e06','型式 NZE144G 1NZ-FE 4WD (corollafielder_201005.pdf 型式 table); CVT フルード TC 1NZ-FE 4WD 7.98 L (PDF p. 279)'),
   ('decf22bb-add9-4218-9c5f-339888e9cdce','NRE214H','8NR-FTS',null,null,null,'4WD','CVT','Turbo',2018,6,2022,9,'a05cc98b-4c73-4ae9-8e8d-cb3701567485','型式 NRE214H 8NR-FTS 4WD (corollasport_201806.pdf, corollasport_202107.pdf 型式 table); Multidrive 4WD 7.4 L'),
   ('733c20a6-94be-4ec2-81f1-9925ccfb2171','ZWE214','2ZR-FXE',null,null,null,'4WD',null,'Hybrid',2019,9,2022,9,'1a5b9943-3a29-47d3-9cc6-b60c715d16ee','型式 ZWE214 2ZR-FXE, rear motor 1MM, 4WD (corolla_hybrid_202111.pdf 型式 table)'),
   ('f4637d1c-f5d0-4a35-9268-fe743b1fbf1f','ZWE215','2ZR-FXE',null,null,null,'4WD',null,'Hybrid',2022,10,null,null,'b8e38bf0-da74-4ea3-937f-eba74d9c3377','型式 ZWE215 2ZR-FXE, rear motor 1WM, 4WD (COROLLA-HEV_OM_JP_M12Q47_3_2307, M12V37_1_2605 型式 table)'),
   ('d99aaea8-d036-4d7f-a55b-b7e3a69f90a4','ZWE214W','2ZR-FXE',null,null,null,'4WD',null,'Hybrid',2019,9,2022,9,'2d1db6dd-69ad-4b06-accd-4b316a16d3ec','型式 ZWE214W 2ZR-FXE, rear motor 1MM, 4WD (corollatouring_hybrid_202007.pdf 型式 table)'),
   ('536750d9-8acc-4a9c-902f-10f584754442','ZWE215W','2ZR-FXE',null,null,null,'4WD',null,'Hybrid',2022,10,null,null,'9eada42f-93d5-4951-b52b-89f325e45bcc','型式 ZWE215W 2ZR-FXE, rear motor 1WM, 4WD (COROLLA-TOURING-HEV_OM_JP_M12Q49_3_2307, M12V38_1_2605 型式 table)'),
   ('9228d1df-0480-46f0-9fe6-bf6d34e41af4','MXPK16','M15A-FXE',null,null,null,'4WD','eCVT','Hybrid',2021,7,null,null,'2bec097d-c7a3-4078-b8ad-3dbdf07c88e6','型式 MXPK16 M15A-FXE 4WD (AQUA_OM_JP_M52L42_5_2209, AQUA-HEV_OM_JP_M52J84_1_2509 型式 table)'),
   ('db3eab89-2a1e-4a1e-9298-c82736fd35ad','ZVG15','2ZR-FXE',null,null,null,'4WD','eCVT','Hybrid',2021,9,2023,9,'7aeb871c-0eea-4c26-98f5-5e44aea45598','型式 ZVG15 2ZR-FXE 4WD (COROLLA-CROSS-HEV_OM_JP_M16547_5_2211 型式 table)'),
   ('7c63a405-8e30-4005-b4f0-e305e9ada459','ZVG16','2ZR-FXE',null,null,null,'4WD','eCVT','Hybrid',2023,10,null,null,'3b28c2f7-7f20-4548-b81b-c378e7d082b6','型式 ZVG16 2ZR-FXE 4WD (COROLLA-CROSS-HEV_OM_JP_M16607_4_2411, M16585_2_2609 型式 table)'),
   ('7c63a405-8e30-4005-b4f0-e305e9ada459','MXGH15','M20A-FXS','2bb102f1-bcf8-4c3f-8f4b-10fa6e747a3d',1986,2.0,'4WD','eCVT','Hybrid',2025,8,null,null,'8173f4eb-f042-4561-a9c2-edb8e25f6675','型式 MXGH15 M20A-FXS, motors 1VM / 1WM, 4WD (COROLLA-CROSS-HEV_OM_JP_M16582_1_2508, M16585_2_2609 型式 table)'),
   ('2d78b2ab-3a63-4097-8a19-4a879df88381','S413M','2NR-VE',null,null,null,'4WD',null,null,2020,6,null,null,'707b3cea-ef68-480f-bfcb-e6167412f67e','型式 S413M 2NR-VE 4WD (TOWN-ACE_OM_JP_MBZ226_5_2311, MBZ412_1_2506 型式 table)');

  -- Guards: 19 twins as read, none of the new 型式 already in the catalogue, 0 approved values.
  select count(*) into v_n from bu69_n n join public.vehicle_catalog c on c.id = n.twin and c.merged_into_id is null;
  if v_n <> 19 then
    raise exception 'only % of the 19 twin cars found. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c join bu69_n n
    on upper(c.chassis_code) = n.code and c.engine_code = n.eng and c.make = 'Toyota' and c.merged_into_id is null
   and c.drivetrain = n.dr and c.model = (select model from public.vehicle_catalog where id = n.twin);
  if v_n <> 0 then
    raise exception '% of the 19 new cars already exist. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and r.status = 'active'
    and m.model in ('Aqua','Corolla','Corolla Axio','Corolla Cross','Corolla Fielder','Corolla Sport','Corolla Touring','Succeed',
                    'Townace','Liteace','Mark X','Hilux','Land Cruiser','Land Cruiser 250','Land Cruiser 70','Land Cruiser Prado');
  if v_n <> 0 then
    raise exception '% value(s) on these books are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- Guards: the 16 cars to set, exactly as read on 2 Dec.
  select count(*) into v_n from public.vehicle_catalog c where c.id = any(v_set) and c.merged_into_id is null and (
       (c.id = '7c63a405-8e30-4005-b4f0-e305e9ada459' and c.drivetrain = 'AWD' and c.production_start_year = 2021 and c.production_start_month = 9)
    or (c.id = 'db3eab89-2a1e-4a1e-9298-c82736fd35ad' and c.production_end_year is null)
    or (c.id in ('fb8fa2ac-56a1-4c32-9c54-264eda0191fb','21830078-958e-4f23-8439-33c35acd8a9c','fa5fe4cd-5641-4d08-b2e5-5f992bd6252b','7060dce9-0a63-4df6-b35f-333836eb0bff')
        and c.transmission is null and c.drivetrain = '4WD' and c.engine_code = '3SZ-VE')
    or (c.id = '4aa8df7b-6e6c-4f9b-9a8c-40deebbf0dda' and c.engine_type is null and c.transmission is null)
    or (c.id in ('6d65eb6e-9162-447a-976a-d7294cca8a0d','26fd8050-221b-4d91-af70-be3139eb8091','af8847c3-e85b-43a1-8c23-4d568b0364b2','9a18cb1d-748a-481f-a96d-76c796dbd298',
                 '3620c6ee-14ba-4621-a858-36775624df17','93d70552-9885-48be-bd87-4f9c79bdd0e0','87566c2c-4e13-4088-a2fb-284950fa0fdf') and c.engine_type is null)
    or (c.id = '70459373-b004-4909-8e80-6a9c88d1f41e' and c.engine_type = 'Hybrid')
    or (c.id = 'c1ed4006-a4c1-4a52-adcc-9d1c6365ebfe' and c.market is null and c.drivetrain = '2WD' and c.chassis_code = 'GRX130'));
  if v_n <> 16 then
    raise exception 'only % of the 16 cars to set match what was read on 2 Dec. Nothing changed.', v_n;
  end if;

  -- ---------- 1. set the 16 cars ----------
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_final_car_before', 'vehicle_catalog', c.id::text, to_jsonb(c), null
  from public.vehicle_catalog c where c.id = any(v_set);

  update public.vehicle_catalog set drivetrain = 'FF', production_start_year = 2023, production_start_month = 10,
    market_evidence = coalesce(market_evidence || ' | ', '') || 'Drive / run: the 2024+ books print ZVG13 FF (COROLLA-CROSS-HEV_OM_JP_M16607_4_2411); the 2022 book prints ZVG11 / ZVG15', updated_at = now()
   where id = '7c63a405-8e30-4005-b4f0-e305e9ada459';
  update public.vehicle_catalog set production_end_year = 2023, production_end_month = 9,
    market_evidence = coalesce(market_evidence || ' | ', '') || 'Run: from 2023-10 the books print ZVG13 in place of ZVG11 (COROLLA-CROSS-HEV_OM_JP_M16607_4_2411)', updated_at = now()
   where id = 'db3eab89-2a1e-4a1e-9298-c82736fd35ad';
  update public.vehicle_catalog set transmission = 'AT / MT',
    market_evidence = coalesce(market_evidence || ' | ', '') || 'Gearbox: townacevan_201006.pdf PDF p. 218 prints T-IV ATF, トランスファー（オートマチック車の4WD車） 1.6 L and manual 4WD 2.4 L', updated_at = now()
   where id in ('fb8fa2ac-56a1-4c32-9c54-264eda0191fb','21830078-958e-4f23-8439-33c35acd8a9c','fa5fe4cd-5641-4d08-b2e5-5f992bd6252b','7060dce9-0a63-4df6-b35f-333836eb0bff');
  update public.vehicle_catalog set engine_type = 'Hybrid', transmission = 'eCVT',
    market_evidence = coalesce(market_evidence || ' | ', '') || 'Hybrid: its 2020 book prints the inverter coolant 1.6 L', updated_at = now()
   where id = '4aa8df7b-6e6c-4f9b-9a8c-40deebbf0dda';
  update public.vehicle_catalog set engine_type = 'Turbo Diesel',
    market_evidence = coalesce(market_evidence || ' | ', '') || 'Turbo: its books print an intercooler coolant figure', updated_at = now()
   where id in ('6d65eb6e-9162-447a-976a-d7294cca8a0d','26fd8050-221b-4d91-af70-be3139eb8091','af8847c3-e85b-43a1-8c23-4d568b0364b2','9a18cb1d-748a-481f-a96d-76c796dbd298',
                '3620c6ee-14ba-4621-a858-36775624df17','93d70552-9885-48be-bd87-4f9c79bdd0e0');
  update public.vehicle_catalog set engine_type = 'Turbo',
    market_evidence = coalesce(market_evidence || ' | ', '') || 'Turbo: its book prints an intercooler coolant figure (Gasoline, intercooler 3.8 L)', updated_at = now()
   where id = '87566c2c-4e13-4088-a2fb-284950fa0fdf';
  update public.vehicle_catalog set engine_type = 'Hybrid Turbo',
    market_evidence = coalesce(market_evidence || ' | ', '') || 'Turbo: its 2026 book prints an intercooler coolant figure 3.8 L', updated_at = now()
   where id = '70459373-b004-4909-8e80-6a9c88d1f41e';
  update public.vehicle_catalog set market = 'JP', market_source = 'manual', market_set_at = now(), drivetrain = 'FR',
    market_evidence = coalesce(market_evidence || ' | ', '') || '型式 GRX130 4GR-FSE FR (markx_201208.pdf, markx_201409.pdf, markx_201611.pdf 型式 table)', updated_at = now()
   where id = 'c1ed4006-a4c1-4a52-adcc-9d1c6365ebfe';

  -- ---------- 2. add the 19 cars ----------
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, generation_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel, fuel_type, fuel_category, fuel_grade, powertrain, drivetrain, transmission, engine_type, body_type, doors, vehicle_class, generation,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  )
  select n.id, c.make, c.model, n.code, n.code, n.eng, coalesce(n.efam, c.engine_family_id),
    coalesce(n.cc::text, c.engine_displacement_cc::text)::numeric, coalesce(n.l, c.engine_displacement_l),
    c.fuel, c.fuel_type, c.fuel_category, c.fuel_grade, c.powertrain, n.dr, n.tm, coalesce(n.et, c.engine_type), c.body_type, c.doors, c.vehicle_class, c.generation,
    n.sy, n.sm, n.ey, n.em,
    c.platform_id, 'JP', 'manual', n.ev, now(), n.book,
    'manual', 'active', now(), now()
  from bu69_n n join public.vehicle_catalog c on c.id = n.twin;
  get diagnostics v_n = row_count;
  if v_n <> 19 then
    raise exception 'added % cars, not 19. Nothing changed.', v_n;
  end if;

  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id = any(v_set) or c.id in (select id from bu69_n) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, case when (v_row ->> 'id')::uuid = any(v_set) then 'bu_eng_69_final_car_set' else 'bu_eng_69_final_car_created' end,
            'vehicle_catalog', v_row ->> 'id', null, v_row);
    if v_row ->> 'powertrain_status' is distinct from 'derived' then
      raise exception '% % did not derive its powertrain (% / %). Nothing changed.',
        v_row ->> 'chassis_code', v_row ->> 'engine_code', v_row ->> 'powertrain', v_row ->> 'powertrain_status';
    end if;
  end loop;

  -- Each new car is covered by the book it was added from.
  select count(*) into v_n from bu69_n n where public.mm_manual_covers_car(n.book, n.id) is not null;
  if v_n <> 0 then
    raise exception '% new car(s) are not covered by the book they were read from. Nothing changed.', v_n;
  end if;

  -- ---------- 3. queue all 35 ----------
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select x, now(), 0, null from unnest(v_set) x
  union all select n.id, now(), 0, null from bu69_n n
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  get diagnostics v_n = row_count;
  if v_n <> 35 then
    raise exception 'queued % cars, not 35. Nothing changed.', v_n;
  end if;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_final_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', v_n, 'reason', 'BU-ENG-69 closing paste: last 4WD / engine / turbo / hybrid / market cars'));
  raise notice 'BU-ENG-69 closing paste: 16 cars set, 19 added, % queued.', v_n;
end
$do$;

commit;

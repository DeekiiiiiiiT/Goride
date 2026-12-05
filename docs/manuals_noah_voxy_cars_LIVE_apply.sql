-- ============================================================================
-- BU-ENG-69 (Noah + Voxy) — the 4WD cars every 2014+ Noah / Voxy book prints
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026):
--   * 134 values wait "The manual gives this figure for 4WD, and the cars this book covers have no 4WD version"
--     (Noah 70, Voxy 64): 4 per petrol book, 2 per hybrid book from 2022. 0 approved.
--   * The catalogue has only the FF cars: ZRR80G (2014-01→2017-06, family d57cdd55), ZRR80W (2017-07→2021-12,
--     family c876b049), MZRA90W (2022-01→, 7dfe9277), Noah MZRA92W (2026-05→, b77a74ce), ZWR90W (2022-01→, 845d2d1b).
--     The books carry the same families and no model_codes.
--
-- WHAT THE BOOKS PRINT (車両仕様 table, 名称 / 型式 / エンジン / 駆動方式; PDF page):
--   noah_201401 p.353 … noah_202010 p.461, voxy_201401 p.353 … voxy_201901 p.455:
--     ZRR80G / ZRR80W 3ZR-FAE FF, ZRR85G / ZRR85W 4WD. voxy_202010 p.429: ZRR80W FF, ZRR85W 4WD.
--   NOAH_JP_M28A17_2_2203 p.484 … NOAH_OM_JP_M28A69_2_2511 p.499, VOXY_JP_M28A18_2_2204 p.458 … VOXY_OM_JP_M28A70_2_2512
--     p.472: MZRA90W M20A-FKS FF, MZRA95W 4WD.
--   NOAH_OM_JP_M28A81_1_2605 p.362: MZRA92W M20A-FKS FF, MZRA97W 4WD.
--   NOAH-HEV_OM_JP_M28842_4_2307 p.528 … M28A73_2_2506 p.538, VOXY-HEV_OM_JP_M28A16_5_2307 p.508 … M28A74_2_2506 p.520:
--     ZWR90W 2ZR-FXE FF, ZWR95W 4WD. (The 2026-05 hybrid books also print ZWR91W / 92W / 96W — not added here:
--     no value waits for them; ZWR95W sits in the same family and catches those books' 4WD figures.)
--
-- WHAT THIS DOES:
--   1. Adds 9 cars, each a copy of its FF twin (engine, family, build dates, body, gearbox, fuel, market JP) with
--      drive 4WD and the 4WD 型式: Noah ZRR85G, ZRR85W, MZRA95W, MZRA97W, ZWR95W; Voxy ZRR85G, ZRR85W, MZRA95W, ZWR95W.
--      The twin's dates are kept so each book reaches the 4WD car of its own years (the catalogue splits ZRR80G /
--      ZRR80W by date; the 4WD pair follows the same split).
--   2. The 6 Noah petrol books of the 4th gen get the 型式 they print. Today they carry no model_codes, so the
--      2022–2024 books' figures sit on the 2026 MZRA92W (16 each) and the 2026 book's on MZRA90W (11): each book
--      prints only its own pair. 2022-01 … 2024-04 books (594f2c7f, ad681349, 7d6e5fb1, 3c7f786b, daa3cfec) →
--      [MZRA90W, MZRA95W]; the 2026-05 book b0369fe5 (NOAH_OM_JP_M28A81_1_2605 p.362) → [MZRA92W, MZRA97W].
--   3. Queues every Noah and Voxy car so the worker re-places the waiting values.
-- ============================================================================

begin;

do $do$
declare
  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_noahvoxy%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 Noah/Voxy audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model in ('Noah', 'Voxy') and upper(coalesce(chassis_code, '')) in ('ZRR85G', 'ZRR85W', 'MZRA95W', 'MZRA97W', 'ZWR95W');
  if v_n <> 0 then
    raise exception '% Noah / Voxy 4WD car(s) already exist: already applied, or the catalogue changed. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog where make = 'Toyota' and model in ('Noah', 'Voxy') and merged_into_id is null;
  if v_n <> 20 then
    raise exception 'the catalogue holds % Noah / Voxy cars, not the 20 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model in ('Noah', 'Voxy') and r.status = 'active';
  if v_n <> 0 then
    raise exception '% Noah / Voxy value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  create temp table bu69_nv (twin uuid, chassis text, book uuid, ev text) on commit drop;
  insert into bu69_nv values
  ('06475c9a-72c8-4cc2-84f2-21f273f6492b', 'ZRR85G', 'bca179c3-cf6f-4a46-bc9e-5e20016aa192', 'ZRR85G 3ZR-FAE 4WD — Noah owner''s manuals (JP): noah_201401.pdf PDF p. 353 … noah_202010 p. 461'),
  ('80eef596-17d6-46de-b2f3-203a67435b0f', 'ZRR85W', '9db5bc52-f1d3-452a-bfc4-0d73bee22bfc', 'ZRR85W 3ZR-FAE 4WD — Noah owner''s manuals (JP): noah_201401.pdf PDF p. 353 … noah_202010 p. 461'),
  ('3c5f6b7d-8989-4088-9874-9b64700ddc5f', 'MZRA95W', '594f2c7f-8288-46f0-9c6d-a61881a06ef5', 'MZRA95W M20A-FKS 4WD — Noah owner''s manuals (JP): NOAH_JP_M28A17_2_2203.pdf PDF p. 484 … NOAH_OM_JP_M28A69_2_2511 p. 499'),
  ('7be66af9-057b-4075-896a-30eb20c61063', 'MZRA97W', 'b0369fe5-a553-4361-8ed7-256215aba4e9', 'MZRA97W M20A-FKS 4WD — Noah owner''s manual (JP): NOAH_OM_JP_M28A81_1_2605.pdf PDF p. 362'),
  ('54f5e423-039b-42ad-8f3e-daaf7317c33d', 'ZWR95W', '9ed52474-eb7f-49af-aa2c-3700183f08c7', 'ZWR95W 2ZR-FXE 4WD — Noah owner''s manuals (JP): NOAH-HEV_OM_JP_M28842_4_2307.pdf PDF p. 528 … M28A79_1_2605 p. 558'),
  ('ef5b024a-31e9-438e-85fa-eac245943e1f', 'ZRR85G', 'a821d7a3-75e3-4fd5-b1f0-de0b16f66d2d', 'ZRR85G 3ZR-FAE 4WD — Voxy owner''s manuals (JP): voxy_201401.pdf PDF p. 353 … voxy_201901 p. 455'),
  ('2406bd91-2ba8-402d-87f1-bfe46b13a8bf', 'ZRR85W', 'b81ee09d-128b-4ac5-8bf4-98b8696e1c9d', 'ZRR85W 3ZR-FAE 4WD — Voxy owner''s manuals (JP): voxy_201401.pdf PDF p. 353 … voxy_202010 p. 429'),
  ('b38f523a-9f92-4064-b6eb-2fc7fc7fac8c', 'MZRA95W', '6f7360e8-819c-456e-b3d9-8b9a0930a4d2', 'MZRA95W M20A-FKS 4WD — Voxy owner''s manuals (JP): VOXY_JP_M28A18_2_2204.pdf PDF p. 458 … VOXY_OM_JP_M28A70_2_2512 p. 472'),
  ('00739c9f-b45d-40d6-b01c-70df2890cd1c', 'ZWR95W', '63d8db23-8d8e-466f-8b25-2deba1689c87', 'ZWR95W 2ZR-FXE 4WD — Voxy owner''s manuals (JP): VOXY-HEV_OM_JP_M28A16_5_2307.pdf PDF p. 508 … M28A80_1_2605 p. 528');

  -- Every twin is the FF row read on 2 Dec, and every book is that model's.
  select count(*) into v_n from bu69_nv t
  join public.vehicle_catalog c on c.id = t.twin
  join public.maintenance_manual m on m.id = t.book
  where c.make = 'Toyota' and c.merged_into_id is null and c.market = 'JP' and c.drivetrain in ('2WD', 'FF')
    and m.model = c.model and m.platform_id = c.platform_id
    and left(upper(c.chassis_code), length(t.chassis) - 2) = left(t.chassis, length(t.chassis) - 2);
  if v_n <> 9 then
    raise exception 'the 9 FF twins / books are not the rows read on 2 Dec (% match). Nothing changed.', v_n;
  end if;

  -- 1. The 9 4WD cars.
  create temp table bu69_nv_new on commit drop as
  select gen_random_uuid() as id, t.* from bu69_nv t;
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel, fuel_type, fuel_category, fuel_grade, drivetrain, transmission, body_type, doors,
    vehicle_class, generation, powertrain,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  )
  select n.id, c.make, c.model, n.chassis, c.engine_code, c.engine_family_id, c.engine_displacement_cc, c.engine_displacement_l,
    c.fuel, c.fuel_type, c.fuel_category, c.fuel_grade, '4WD', c.transmission, c.body_type, c.doors,
    c.vehicle_class, c.generation, c.powertrain,
    c.production_start_year, c.production_start_month, c.production_end_year, c.production_end_month,
    c.platform_id, 'JP', 'manual', n.ev, now(), n.book,
    'manual', 'active', now(), now()
  from bu69_nv_new n join public.vehicle_catalog c on c.id = n.twin;
  for v_row in
    select to_jsonb(c) || jsonb_build_object('_twin_powertrain', w.powertrain)
    from bu69_nv_new n join public.vehicle_catalog c on c.id = n.id join public.vehicle_catalog w on w.id = n.twin
  loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_noahvoxy_car_created', 'vehicle_catalog', v_row ->> 'id', null, v_row - '_twin_powertrain');
    if v_row ->> 'powertrain' is distinct from v_row ->> '_twin_powertrain' or v_row ->> 'powertrain_status' is distinct from 'derived' then
      raise exception '% % did not derive like its twin (% / %). Nothing changed.',
        v_row ->> 'model', v_row ->> 'chassis_code', v_row ->> 'powertrain', v_row ->> 'powertrain_status';
    end if;
  end loop;

  -- 2. The 4th-gen Noah petrol books: the 型式 each prints.
  select count(*) into v_n from public.maintenance_manual
  where make = 'Toyota' and model = 'Noah' and engine_codes = array['M20A-FKS'] and model_codes is null
    and id in ('594f2c7f-8288-46f0-9c6d-a61881a06ef5', 'ad681349-85e5-4de0-8497-3abea1e685a8', '7d6e5fb1-53c9-4287-9b84-df48a1044138',
               '3c7f786b-faad-4dc3-baeb-4309469d8121', 'daa3cfec-e108-49f3-96d0-c73c4217b44c', 'b0369fe5-a553-4361-8ed7-256215aba4e9');
  if v_n <> 6 then
    raise exception 'the 6 Noah M20A-FKS books are not the rows read on 2 Dec (% match). Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where make = 'Toyota' and model = 'Noah' and 'M20A-FKS' = any(engine_codes);
  if v_n <> 6 then
    raise exception 'Noah has % M20A-FKS books, not the 6 read on 2 Dec. Nothing changed.', v_n;
  end if;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_noahvoxy_book_before', 'maintenance_manual', m.id::text, to_jsonb(m), null
  from public.maintenance_manual m where m.make = 'Toyota' and m.model = 'Noah' and 'M20A-FKS' = any(m.engine_codes);
  update public.maintenance_manual
     set model_codes = case when id = 'b0369fe5-a553-4361-8ed7-256215aba4e9' then array['MZRA92W', 'MZRA97W']
                            else array['MZRA90W', 'MZRA95W'] end,
         updated_at = now()
   where make = 'Toyota' and model = 'Noah' and 'M20A-FKS' = any(engine_codes);
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_noahvoxy_book_set', 'maintenance_manual', m.id::text, null, to_jsonb(m)
  from public.maintenance_manual m where m.make = 'Toyota' and m.model = 'Noah' and 'M20A-FKS' = any(m.engine_codes);

  -- 3. Queue every Noah and Voxy car.
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c
  where c.make = 'Toyota' and c.model in ('Noah', 'Voxy') and c.merged_into_id is null
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  get diagnostics v_n = row_count;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_noahvoxy_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', v_n, 'reason', 'BU-ENG-69: the 4WD cars the Noah / Voxy books print'));
  raise notice 'BU-ENG-69 Noah/Voxy: 9 cars added, 6 books coded, % cars queued.', v_n;
end
$do$;

commit;

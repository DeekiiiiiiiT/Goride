-- ============================================================================
-- BU-ENG-69 (Yaris) — the cars the 4th-gen Yaris books print and the catalogue lacks
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026):
--   * The 6 petrol books (2020-11 … 2026-03) carry model_codes [KSP210, MXPA10, MXPA15] and the 7 hybrid books
--     [MXPH10, MXPH15] or [MXPH14, MXPH17] — but the catalogue has only MXPA10 (CVT), MXPH10 and MXPH14. ~94 values
--     wait: "for 1KR-FE" (30), AWD / 4WD "covers none" or "for 4WD" (~40), manual gearbox (~20). 0 approved.
--
-- WHAT THE BOOKS PRINT (PDF page):
--   YARIS_OM_JP_M52L23_2_2303 p.385, yaris_202102 p.357 (車両仕様): KSP210 1KR-FE（1.0L）FF / MXPA10 M15A-FKS（1.5L）FF /
--     MXPA15 AWD（4 輪駆動）. Same book p.382: CVT フルード FE for 1KR-FE and M15A-FKS cars, and マニュアルトランスミッション
--     ギヤオイル LV 75W 2.1 L; the coolant rows print "M15A-FKS, manual transmission" — an MXPA10 with a manual gearbox.
--   yaris_hybrid_202102 p.404, YARIS-HEV_OM_JP_M52L24_3_2311 p.422: MXPH10 M15A-FXE 1NM FF / MXPH15 1MM AWD.
--   YARIS-HEV_OM_JP_M52Q68_1_2503 p.446, M52Q86_1_2603 p.426: MXPH14 FF / MXPH17 1MM AWD.
--
-- WHAT THIS DOES:
--   1. Adds 5 cars, each a copy of its twin (family, build dates, body, fuel, market JP):
--        KSP210 1KR-FE FF CVT       (twin MXPA10 332c36e2; engine 1KR-FE 4e9b4dcd, 996 cc)
--        MXPA15 M15A-FKS AWD CVT    (twin MXPA10)
--        MXPA10 M15A-FKS FF MT      (twin MXPA10; the manual-gearbox version)
--        MXPH15 M15A-FXE AWD eCVT   (twin MXPH10 4568bc58)
--        MXPH17 M15A-FXE AWD        (twin MXPH14 764c337a)
--   2. Queues every Yaris car so the worker re-places the waiting values.
-- ============================================================================

begin;

do $do$
declare
  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_yaris%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 Yaris audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and upper(coalesce(chassis_code, '')) in ('KSP210', 'MXPA15', 'MXPH15', 'MXPH17');
  if v_n <> 0 then
    raise exception '% Yaris KSP210 / MXPA15 / MXPH15 / MXPH17 car(s) already exist. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Yaris' and upper(coalesce(chassis_code, '')) = 'MXPA10' and merged_into_id is null;
  if v_n <> 1 then
    raise exception 'Yaris MXPA10 is % rows, not the 1 (CVT) read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog where make = 'Toyota' and model = 'Yaris' and merged_into_id is null;
  if v_n <> 12 then
    raise exception 'the catalogue holds % Toyota Yaris cars, not the 12 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.engine_family where id = '4e9b4dcd-67c7-44c7-9406-f2b7acb647a0' and upper(code) = '1KR-FE';
  if v_n <> 1 then
    raise exception 'the engine family 1KR-FE is not the row this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model = 'Yaris' and r.status = 'active';
  if v_n <> 0 then
    raise exception '% Yaris value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  create temp table bu69_y (twin uuid, chassis text, drive text, gearbox text, book uuid, ev text) on commit drop;
  insert into bu69_y values
  ('332c36e2-beff-41bd-adc9-1e624a1c58e6', 'KSP210', null, 'CVT', 'bb61a89f-25ce-4ebe-93a1-006e32fc6f16',
   'KSP210 1KR-FE（1.0L ガソリン）FF — Yaris owner''s manuals (JP): yaris_202102.pdf PDF p. 357, YARIS_OM_JP_M52L23_2_2303 p. 385; CVT フルード FE for 1KR-FE p. 382'),
  ('332c36e2-beff-41bd-adc9-1e624a1c58e6', 'MXPA15', 'AWD', 'CVT', 'bb61a89f-25ce-4ebe-93a1-006e32fc6f16',
   'MXPA15 M15A-FKS AWD（4 輪駆動）— Yaris owner''s manuals (JP): yaris_202102.pdf PDF p. 357, YARIS_OM_JP_M52L23_2_2303 p. 385'),
  ('332c36e2-beff-41bd-adc9-1e624a1c58e6', 'MXPA10', null, 'MT', 'bb61a89f-25ce-4ebe-93a1-006e32fc6f16',
   'MXPA10 M15A-FKS FF, manual gearbox: マニュアルトランスミッション ギヤオイル LV 75W 2.1 L and coolant "M15A-FKS, manual transmission" — Yaris owner''s manual (JP): YARIS_OM_JP_M52L23_2_2303.pdf PDF p. 382; 型式 p. 385'),
  ('4568bc58-34e6-4f87-9e47-4d2087199e32', 'MXPH15', 'AWD', null, 'f3229089-de3d-4c86-8e7f-07cebe50cd14',
   'MXPH15 M15A-FXE 1MM AWD（4 輪駆動）— Yaris hybrid owner''s manuals (JP): yaris_hybrid_202102.pdf PDF p. 404, YARIS-HEV_OM_JP_M52L24_3_2311 p. 422'),
  ('764c337a-c38e-412a-ad25-cdac50383093', 'MXPH17', 'AWD', null, '71c4042c-0822-4792-9fbb-47dd673d32cc',
   'MXPH17 M15A-FXE 1MM AWD（4 輪駆動）— Yaris hybrid owner''s manuals (JP): YARIS-HEV_OM_JP_M52Q68_1_2503.pdf PDF p. 446, M52Q86_1_2603 p. 426');

  -- Every twin and book is the row read on 2 Dec.
  select count(*) into v_n from bu69_y t
  join public.vehicle_catalog c on c.id = t.twin
  join public.maintenance_manual m on m.id = t.book
  where c.make = 'Toyota' and c.model = 'Yaris' and c.merged_into_id is null and c.market = 'JP'
    and m.model = 'Yaris' and m.platform_id = c.platform_id and t.chassis = any(m.model_codes) and upper(c.chassis_code) = any(m.model_codes);
  if v_n <> 5 then
    raise exception 'the 5 twins / books are not the rows read on 2 Dec (% match). Nothing changed.', v_n;
  end if;

  -- 1. The 5 cars.
  create temp table bu69_y_new on commit drop as select gen_random_uuid() as id, t.* from bu69_y t;
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel, fuel_type, fuel_category, fuel_grade, drivetrain, transmission, body_type, doors,
    vehicle_class, generation, powertrain,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  )
  select n.id, c.make, c.model, n.chassis,
    case when n.chassis = 'KSP210' then '1KR-FE' else c.engine_code end,
    case when n.chassis = 'KSP210' then '4e9b4dcd-67c7-44c7-9406-f2b7acb647a0'::uuid else c.engine_family_id end,
    case when n.chassis = 'KSP210' then 996 else c.engine_displacement_cc end,
    case when n.chassis = 'KSP210' then 1.0 else c.engine_displacement_l end,
    c.fuel, c.fuel_type, c.fuel_category, c.fuel_grade, coalesce(n.drive, c.drivetrain), coalesce(n.gearbox, c.transmission),
    c.body_type, c.doors, c.vehicle_class, c.generation, c.powertrain,
    c.production_start_year, c.production_start_month, c.production_end_year, c.production_end_month,
    c.platform_id, 'JP', 'manual', n.ev, now(), n.book,
    'manual', 'active', now(), now()
  from bu69_y_new n join public.vehicle_catalog c on c.id = n.twin;
  for v_row in
    select to_jsonb(c) || jsonb_build_object('_twin_powertrain', w.powertrain)
    from bu69_y_new n join public.vehicle_catalog c on c.id = n.id join public.vehicle_catalog w on w.id = n.twin
  loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_yaris_car_created', 'vehicle_catalog', v_row ->> 'id', null, v_row - '_twin_powertrain');
    if v_row ->> 'powertrain' is distinct from v_row ->> '_twin_powertrain' or v_row ->> 'powertrain_status' is distinct from 'derived' then
      raise exception '% % did not derive like its twin (% / %). Nothing changed.',
        v_row ->> 'chassis_code', v_row ->> 'transmission', v_row ->> 'powertrain', v_row ->> 'powertrain_status';
    end if;
  end loop;

  -- 2. Queue every Yaris car.
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c
  where c.make = 'Toyota' and c.model = 'Yaris' and c.merged_into_id is null
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  get diagnostics v_n = row_count;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_yaris_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', v_n, 'reason', 'BU-ENG-69: the cars the Yaris books print'));
  raise notice 'BU-ENG-69 Yaris: 5 cars added, % cars queued.', v_n;
end
$do$;

commit;

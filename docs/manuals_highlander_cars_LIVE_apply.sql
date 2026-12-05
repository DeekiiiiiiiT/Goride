-- ============================================================================
-- BU-ENG-69 (Highlander) + BU-ENG-73 re-queue — the 2026 JP Highlander's two cars, and the Yaris cars again
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once, AFTER
-- maintenance-manual-worker is deployed with the BU-ENG-73 fix ("AWD (4-wheel drive)").
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026):
--   * Book 5d11c7c7 (HIGHLANDER-HEV_OM_JP_M48L53_1_2605_3.pdf, JP, from 2026-05, engine_codes [A25A-FXS], family
--     cdf3f248): all 28 values wait "covers none". Its only car is 1ef6c19f — added from this book on 1 Dec with no
--     engine, fuel, drive or market, so the covers check reads "this car is not derived yet".
--   * The book prints no 型式 table (an imported model), so no chassis code is added.
--
-- WHAT THE BOOK PRINTS (PDF page): p.393 エンジン モデル A25A-FXS, 2487 cm³; p.56 / p.59 フロント電気モーター,
--   リヤ電気モーター（4WD 車）; p.61 前輪（FF 車）または 4 輪（4WD 車）; p.246 E-Four（電気式 4WD システム）（4WD 車）.
--
-- WHAT THIS DOES:
--   1. 1ef6c19f becomes the FF car the book prints: A25A-FXS (3e1d9e28), 2487 cc, petrol hybrid, FF, market JP.
--   2. Adds its 4WD (E-Four) twin, same family and dates, drive 4WD.
--   3. Queues both, plus every Yaris car (BU-ENG-73: three "AWD (4-wheel drive)" figures re-place on MXPA15).
-- ============================================================================

begin;

do $do$
declare
  v_car uuid := '1ef6c19f-05f1-4b26-b876-260fedf5dfab';
  v_book uuid := '5d11c7c7-c2c5-4ec5-8658-b40d381661ac';
  v_fam uuid;  -- read from 1ef6c19f below (family cdf3f248…)
  v_eng uuid := '3e1d9e28-7011-49af-95ab-191cb2a467cf';
  v_awd uuid := gen_random_uuid();
  v_ev text := 'A25A-FXS 2487 cm³ hybrid; FF 車 / 4WD 車（E-Four, リヤ電気モーター） — Highlander owner''s manual (JP): HIGHLANDER-HEV_OM_JP_M48L53_1_2605_3.pdf PDF p. 393 (engine), p. 61 and p. 246 (FF / 4WD); no 型式 table printed';
  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_highlander%' or action like 'bu_eng_73%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 Highlander / BU-ENG-73 audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select to_jsonb(c) into v_row from public.vehicle_catalog c
  where c.id = v_car and c.make = 'Toyota' and c.model = 'Highlander' and c.chassis_code is null and c.engine_code is null
    and c.market is null and c.added_from_manual_id = v_book and c.merged_into_id is null;
  if v_row is null then
    raise exception 'Highlander 1ef6c19f is not the empty car read on 2 Dec. Nothing changed.';
  end if;
  v_fam := (v_row ->> 'platform_id')::uuid;
  select count(*) into v_n from public.maintenance_manual
  where id = v_book and model = 'Highlander' and market = 'JP' and platform_id = v_fam and engine_codes = array['A25A-FXS'];
  if v_n <> 1 then
    raise exception 'the 2026 Highlander book is not the row read on 2 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog where platform_id = v_fam and merged_into_id is null;
  if v_n <> 1 then
    raise exception 'family cdf3f248 holds % cars, not the 1 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.engine_family where id = v_eng and upper(code) = 'A25A-FXS';
  if v_n <> 1 then
    raise exception 'the engine family A25A-FXS is not the row this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model in ('Highlander', 'Yaris') and r.status = 'active';
  if v_n <> 0 then
    raise exception '% Highlander / Yaris value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- 1. The FF car.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_highlander_car_before', 'vehicle_catalog', v_car::text, v_row, null);
  update public.vehicle_catalog
     set engine_code = 'A25A-FXS', engine_family_id = v_eng, engine_displacement_cc = 2487, engine_displacement_l = 2.5,
         fuel = 'petrol', fuel_type = 'Hybrid(petrol)', fuel_category = 'Hybrid', drivetrain = 'FF', powertrain = 'hev',
         market = 'JP', market_source = 'manual', market_evidence = v_ev, market_set_at = now(), updated_at = now()
   where id = v_car;

  -- 2. The 4WD twin.
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel, fuel_type, fuel_category, drivetrain, vehicle_class, powertrain,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  )
  select v_awd, c.make, c.model, null, c.engine_code, c.engine_family_id, c.engine_displacement_cc, c.engine_displacement_l,
    c.fuel, c.fuel_type, c.fuel_category, '4WD', c.vehicle_class, c.powertrain,
    c.production_start_year, c.production_start_month, c.production_end_year, c.production_end_month,
    c.platform_id, 'JP', 'manual', v_ev, now(), v_book,
    'manual', 'active', now(), now()
  from public.vehicle_catalog c where c.id = v_car;

  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_car, v_awd) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, case when (v_row ->> 'id')::uuid = v_car then 'bu_eng_69_highlander_car_set' else 'bu_eng_69_highlander_car_created' end,
            'vehicle_catalog', v_row ->> 'id', null, v_row);
    if v_row ->> 'powertrain' is distinct from 'hev' or v_row ->> 'powertrain_status' is distinct from 'derived' then
      raise exception 'Highlander % did not derive as a hybrid (% / %). Nothing changed.',
        v_row ->> 'drivetrain', v_row ->> 'powertrain', v_row ->> 'powertrain_status';
    end if;
    if public.mm_manual_covers_car(v_book, (v_row ->> 'id')::uuid) is not null then
      raise exception 'the 2026 Highlander book still does not cover the % car: %. Nothing changed.',
        v_row ->> 'drivetrain', public.mm_manual_covers_car(v_book, (v_row ->> 'id')::uuid);
    end if;
  end loop;

  -- 3. Queue the two Highlanders and every Yaris car.
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c
  where c.merged_into_id is null and (c.id in (v_car, v_awd) or (c.make = 'Toyota' and c.model = 'Yaris'))
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  get diagnostics v_n = row_count;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_73_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', v_n, 'reason', 'BU-ENG-69 Highlander cars + BU-ENG-73 "AWD (4-wheel drive)" re-placed after the worker fix'));
  raise notice 'BU-ENG-69 Highlander: 1 car set, 1 added; BU-ENG-73: % cars queued.', v_n;
end
$do$;

commit;

-- ============================================================================
-- BU-ENG-72 (after the worker deploy) — GR Yaris automatic GXPA16 added, and the cars of the 7 models whose values
-- name an engine next to a gearbox are queued again so the fixed worker re-places them
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once, AFTER
-- maintenance-manual-worker is deployed with the BU-ENG-72 fix.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHY: "M15A-FKS, Automatic transmission" (and ~50 rows like it: Vitz 18, Yaris 10, Regius Ace 9, Corolla Axio 6,
-- Fielder 3, Hiace 2, GR Yaris 2) waited "no <engine> version" because the gearbox branch read the engine code from
-- the flattened remark. Fixed in manualPlacement.ts (BU-ENG-72); the rows re-place only when a car of the book is queued.
--
-- THE CAR (GR Yaris books from 2024-03): GR-Yaris_OM_JP_M52L30_2_2405.pdf PDF p.392 prints
--   "オートマチックトランスミッション トヨタ純正オートフルード WS 7.4" — an automatic GXPA16. The catalogue has only the
--   6MT GXPA16 (cb235a04). Every 2024-03+ book prints its own AT figures (ATF WS 7.4, coolant with / without
--   sub-radiator 6.8 / 5.8), 15 values that wait "covers none". Added as GXPA16 G16E-GTS AWD 'AT', from 2024-03,
--   model "Yaris" and body / doors / generation / fuel grade copied from cb235a04.
-- ============================================================================

begin;

do $do$
declare
  v_gxpa16_mt uuid := 'cb235a04-d0a2-4dce-ba11-8e9b9e6acc0a';
  v_fam uuid := 'cdabeed3-f2a5-4c5d-9f8c-e24fec28745e';
  v_eng_g16e uuid := 'f1a27085-8336-4443-b770-c7351b40b74e';
  v_book_2024 uuid := '687fd739-4e80-4d2b-9d12-407fc254e53b';  -- GR Yaris, year_from 2024-03
  v_gxpa16_at uuid := gen_random_uuid();
  v_ev text := 'オートマチックトランスミッション トヨタ純正オートフルード WS 7.4 — GR Yaris owner''s manual (JP, GR-Yaris_OM_JP_M52L30_2_2405.pdf) PDF p. 392; 型式 GXPA16 G16E-GTS 4WD p. 395';
  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_72%';
  if v_n > 0 then
    raise exception 'BU-ENG-72 audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and upper(coalesce(chassis_code, '')) = 'GXPA16' and merged_into_id is null;
  if v_n <> 1 then
    raise exception 'Toyota GXPA16 is % rows, not the 1 (6MT) read on 2 Dec. Nothing changed.', v_n;
  end if;
  select to_jsonb(c) into v_row from public.vehicle_catalog c
  where c.id = v_gxpa16_mt and c.platform_id = v_fam and c.engine_family_id = v_eng_g16e and c.transmission = '6MT' and c.market = 'JP';
  if v_row is null then
    raise exception 'GXPA16 cb235a04 is not the 6MT / JP / family cdabeed3 row read on 2 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual
  where id = v_book_2024 and model = 'GR Yaris' and 'GXPA16' = any(model_codes) and year_from = 2024 and month_from = 3;
  if v_n <> 1 then
    raise exception 'the 2024-03 GR Yaris book is not the row read on 2 Dec. Nothing changed.';
  end if;

  -- 1. The automatic GXPA16.
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel, fuel_type, fuel_category, fuel_grade, drivetrain, transmission, body_type, doors,
    vehicle_class, generation, powertrain,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  ) values
  (v_gxpa16_at, 'Toyota', 'Yaris', 'GXPA16', 'G16E-GTS', v_eng_g16e, 1618, 1.6,
   'petrol', 'Petrol', 'Gas', v_row ->> 'fuel_grade', 'AWD', 'AT', v_row ->> 'body_type', (v_row ->> 'doors')::int,
   'car', v_row ->> 'generation', 'ice',
   2024, 3::smallint, null::integer, null::smallint,
   v_fam, 'JP', 'manual', v_ev, now(), v_book_2024,
   'manual', 'active', now(), now());
  select to_jsonb(c) into v_row from public.vehicle_catalog c where c.id = v_gxpa16_at;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_72_gryaris_at_created', 'vehicle_catalog', v_gxpa16_at::text, null, v_row);
  if v_row ->> 'powertrain' is distinct from 'ice' or v_row ->> 'powertrain_status' is distinct from 'derived' then
    raise exception 'GXPA16 AT did not derive as an ice car (% / %). Nothing changed.', v_row ->> 'powertrain', v_row ->> 'powertrain_status';
  end if;

  -- 2. Queue every car of the 7 models (plus the new GXPA16) so the fixed worker re-places their books.
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c
  where c.make = 'Toyota' and c.merged_into_id is null
    and (c.model in ('Vitz', 'Yaris', 'Regiusace', 'Corolla Axio', 'Corolla Fielder', 'Hiace') or c.platform_id = v_fam)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  get diagnostics v_n = row_count;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_72_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', v_n, 'reason', 'BU-ENG-72: engine code next to a gearbox word re-placed after the worker fix'));
  raise notice 'BU-ENG-72: GXPA16 AT added, % cars queued.', v_n;
end
$do$;

commit;

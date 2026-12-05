-- ============================================================================
-- BU-ENG-69 (Land Cruiser 70) — GRJ76K / GRJ79K get the fuel, drive and gearbox their book prints
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026):
--   * Book f337b93d (landcruiser70_201408.pdf, JP, model_codes [GRJ76K, GRJ79K], engine 1GR-FE): all 38 values wait
--     "covers none". Its two cars 07d9ea60 (GRJ76K) and 0c4cfab3 (GRJ79K) have no fuel, so their powertrain is
--     "needs_check" and the covers check cannot pass; GRJ79K has no drive either. 0 approved.
--
-- WHAT THE BOOK PRINTS (landcruiser70_201408.pdf, PDF page):
--   p.259 車両仕様: GRJ76K バン / GRJ79K トラック, 1GR-FE（4.0L ガソリン）, 4WD（4 輪駆動）.
--   The driving pages print only マニュアルトランスミッション (shift lever H2 / H4 / L4) — no automatic.
--
-- WHAT THIS DOES:
--   1. Both cars: fuel petrol (Petrol / Gas), powertrain ice, drive 4WD, gearbox MT.
--   2. Queues both so the worker re-places the 38 values.
-- ============================================================================

begin;

do $do$
declare
  v_cars uuid[] := array['07d9ea60-9974-4826-85c6-7d2064d26f41', '0c4cfab3-b419-4e9a-a691-863b8edfbbf2']::uuid[];
  v_book uuid;
  v_ev text := 'GRJ76K バン / GRJ79K トラック 1GR-FE（4.0L ガソリン）4WD — Land Cruiser 70 owner''s manual (JP): landcruiser70_201408.pdf PDF p. 259; manual transmission only (shift lever H2 / H4 / L4)';
  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_lc70%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 LC70 audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where id = any(v_cars) and make = 'Toyota' and model = 'Land Cruiser 70' and engine_code = '1GR-FE' and fuel is null
    and market = 'JP' and upper(chassis_code) in ('GRJ76K', 'GRJ79K') and merged_into_id is null;
  if v_n <> 2 then
    raise exception 'GRJ76K / GRJ79K are not the 2 fuel-less rows read on 2 Dec (% match). Nothing changed.', v_n;
  end if;
  select id into v_book from public.maintenance_manual
  where make = 'Toyota' and model = 'Land Cruiser 70' and model_codes = array['GRJ76K', 'GRJ79K'] and engine_codes = array['1GR-FE'] and market = 'JP';
  if v_book is null then
    raise exception 'the 2014 Land Cruiser 70 book is not the row read on 2 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r where r.manual_id = v_book and r.status = 'active';
  if v_n <> 0 then
    raise exception '% value(s) of the book are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- 1. The two cars.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_lc70_car_before', 'vehicle_catalog', c.id::text, to_jsonb(c), null
  from public.vehicle_catalog c where c.id = any(v_cars);
  update public.vehicle_catalog
     set fuel = 'petrol', fuel_type = 'Petrol', fuel_category = 'Gas', powertrain = 'ice', drivetrain = '4WD',
         transmission = 'MT', market_evidence = coalesce(market_evidence, v_ev), updated_at = now()
   where id = any(v_cars);
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id = any(v_cars) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_lc70_car_set', 'vehicle_catalog', v_row ->> 'id', null, v_row);
    if v_row ->> 'powertrain' is distinct from 'ice' or v_row ->> 'powertrain_status' is distinct from 'derived' then
      raise exception '% did not derive as an ice car (% / %). Nothing changed.',
        v_row ->> 'chassis_code', v_row ->> 'powertrain', v_row ->> 'powertrain_status';
    end if;
    if public.mm_manual_covers_car(v_book, (v_row ->> 'id')::uuid) is not null then
      raise exception 'the book still does not cover %: %. Nothing changed.',
        v_row ->> 'chassis_code', public.mm_manual_covers_car(v_book, (v_row ->> 'id')::uuid);
    end if;
  end loop;

  -- 2. Queue both.
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c where c.id = any(v_cars)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  get diagnostics v_n = row_count;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_lc70_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', v_n, 'reason', 'BU-ENG-69: GRJ76K / GRJ79K fuel, drive and gearbox from their book'));
  raise notice 'BU-ENG-69 LC70: 2 cars set, % queued.', v_n;
end
$do$;

commit;

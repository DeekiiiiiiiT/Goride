-- ============================================================================
-- BU-ENG-69 (last) — Town Ace / Lite Ace vans get the gearboxes and drive their books print
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (2 Dec 2026): after the closing paste, 22 Town Ace / Lite Ace values wait "no FR / AUTOMATIC
-- GEARBOX / MANUAL GEARBOX version": the 2WD cars carry only 4AT or no gearbox, S402M is recorded '2WD'.
-- WHAT THE BOOKS PRINT: townacevan_201006 p.218 (and the 2012–2018 books): T-IV ATF, and マニュアルトランスミッション
--   FR（後輪駆動）1.1 L / 4WD 2.4 L; the 型式 table prints S402M / S402U FR（後輪駆動）. The 2020 2NR-VE book
--   (TOWN-ACE_OM_JP_MBZ226_5_2311) prints automatic and manual figures for S403M / S413M.
-- WHAT THIS DOES: S402M (Town Ace + Lite Ace) 4AT → 4AT / MT and 2WD → FR; S402U (both) → AT / MT;
--   S403M / S413M → AT / MT. Queues the 6 cars.
-- ============================================================================

begin;

do $do$
declare
  v_ids uuid[] := array['a47706c4-b209-40f1-96d9-355c3b9841d9','d38d4646-61a0-433e-b2ed-eff1dc39dfb6',
                        '7b4816c2-7e65-475f-97be-6d9fba1d5762','6380e813-1259-41ed-bd2d-018d1af3abc4',
                        '2d78b2ab-3a63-4097-8a19-4a879df88381','16b206c4-1e65-4a24-aad2-3e12dc418b0c']::uuid[];
  v_ev text := 'Gearbox / drive: townacevan_201006.pdf PDF p. 218 prints T-IV ATF and manual FR 1.1 L / 4WD 2.4 L; 型式 table S402M / S402U FR; TOWN-ACE_OM_JP_MBZ226_5_2311 prints 2NR-VE automatic and manual figures';
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_townace_gb%';
  if v_n > 0 then
    raise exception 'audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c where c.id = any(v_ids) and c.merged_into_id is null and (
       (c.chassis_code = 'S402M' and c.transmission = '4AT' and c.drivetrain = '2WD')
    or (c.chassis_code in ('S402U','S403M','S413M') and c.transmission is null));
  if v_n <> 6 then
    raise exception 'only % of the 6 vans match what was read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model in ('Townace','Liteace') and r.status = 'active';
  if v_n <> 0 then
    raise exception '% value(s) approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_townace_gb_car_before', 'vehicle_catalog', c.id::text, to_jsonb(c), null
  from public.vehicle_catalog c where c.id = any(v_ids);
  update public.vehicle_catalog c
     set transmission = case when c.chassis_code = 'S402M' then '4AT / MT' else 'AT / MT' end,
         drivetrain = case when c.chassis_code = 'S402M' then 'FR' else c.drivetrain end,
         market_evidence = coalesce(c.market_evidence || ' | ', '') || v_ev, updated_at = now()
   where c.id = any(v_ids);
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_townace_gb_car_set', 'vehicle_catalog', c.id::text, null, to_jsonb(c)
  from public.vehicle_catalog c where c.id = any(v_ids);
  select count(*) into v_n from public.vehicle_catalog c where c.id = any(v_ids) and c.powertrain_status = 'derived' and c.powertrain = 'ice';
  if v_n <> 6 then
    raise exception 'only % of the 6 vans stayed ice. Nothing changed.', v_n;
  end if;

  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select x, now(), 0, null from unnest(v_ids) x
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  get diagnostics v_n = row_count;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_townace_gb_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', v_n, 'reason', 'BU-ENG-69: Town Ace / Lite Ace gearboxes and drive from their books'));
  raise notice 'BU-ENG-69 Town Ace / Lite Ace: 6 vans set, % queued.', v_n;
end
$do$;

commit;

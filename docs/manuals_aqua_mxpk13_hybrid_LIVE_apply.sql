-- BU-ENG-74 follow-up (2 Dec 2026): Aqua MXPK13 is a hybrid, not a petrol car.
-- Proof: AQUA-HEV_OM_JP_M52N85V_1_2607.pdf (book 982b8698), printed p.512 車両仕様 table:
--   型式 MXPK13 · エンジン M15A-FXE（1.5L ガソリン）· 電動機型式 1NM · FF;  MXPK18 · 1MM (rear) · 4WD.
-- The 1 Dec reader read "ガソリン" alone and made the car fuel_category 'Gas' → powertrain ice.
-- Fix: fuel_category / fuel_type / engine_type to the hybrid words (the catalogue trigger derives hev),
-- then queue the car so the worker re-places its book values. One transaction; nothing changes if a guard fails.
do $do$
declare
  v_id  constant uuid := 'ca46d762-b7e1-4367-addf-75455d87c1a6';
  v_row jsonb;
begin
  select to_jsonb(c) into v_row from public.vehicle_catalog c
   where c.id = v_id and c.make = 'Toyota' and c.model = 'Aqua' and c.chassis_code = 'MXPK13'
     and c.engine_code = 'M15A-FXE';
  if v_row is null then
    raise exception 'Aqua MXPK13 (ca46d762) not found as expected. Nothing changed.';
  end if;
  if v_row ->> 'powertrain' = 'hev' then
    raise notice 'Aqua MXPK13 is already hev. Nothing to do.';
    return;
  end if;

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_74_aqua_mxpk13_before', 'vehicle_catalog', v_id::text, v_row, null);

  update public.vehicle_catalog
     set fuel_category = 'Hybrid', fuel_type = 'Hybrid(petrol)', engine_type = 'Hybrid', updated_at = now()
   where id = v_id;

  select to_jsonb(c) into v_row from public.vehicle_catalog c where c.id = v_id;
  if v_row ->> 'powertrain' is distinct from 'hev' then
    raise exception 'Aqua MXPK13 did not derive to hev (%). Nothing changed.', v_row ->> 'powertrain';
  end if;

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_74_aqua_mxpk13_fixed', 'vehicle_catalog', v_id::text, null, v_row);

  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  values (v_id, now(), 0, null)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;

  raise notice 'Aqua MXPK13 now hybrid (hev) and queued for car match.';
end
$do$;

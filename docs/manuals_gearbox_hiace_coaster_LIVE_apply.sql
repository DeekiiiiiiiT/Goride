-- ============================================================================
-- BU-ENG-69 (gearbox) — Hiace / Regius Ace (200 series) and Coaster cars get the gearboxes their books print
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026):
--   * Almost every value still waiting on these books is a gearbox figure ("covers none" / "for AUTOMATIC GEARBOX" /
--     "for MANUAL GEARBOX"): the cars have no gearbox recorded. Hiace / Regius Ace: 23 cars of 型式 TRH2xx / KDH2xx /
--     GDH2xx, 18 with no gearbox, 5 with 4AT / 6AT. Coaster: 28 N04C / 1BZ-FPE cars, none with a gearbox, 8 with no drive.
--     0 approved.
--
-- WHAT THE BOOKS PRINT (fluid tables, PDF page):
--   Hiace Van / Regius Ace (regiusace_201311 p.395, hiacevan_201311 p.395; the 2010–2013 books the same):
--     オートマチックトランスミッション（オートマチック車）: 1TR-FE 6.9, 2TR-FE 8.0, 1KD-FTV;
--     マニュアルトランスミッション（マニュアル車）: 1TR-FE FR 2.2, 1KD-FTV FR 2.6 / 4WD 2.2 — no manual for 2TR-FE.
--     regiusace_201712 p.461: automatic for petrol and diesel (FR / 4WD); a manual 2.2 tied to no engine (so the 1GD-FTV
--     cars are not given a manual).
--   Hiace Commuter (hiacecommuter_201311 p.347, hiacecommuter_201712 p.423) and Hiace Wagon (hiacewagon_201311 p.360):
--     only オートマチックトランスミッション — no manual gearbox.
--   Coaster: coaster_201108 p.216 / coaster_201501 p.232 (both ATF T-IV and MG gear oil, diesel and LPG), coaster_201612
--     p.329 and coaster_201908 p.377 (オートマチック車 / マニュアル車): both gearboxes, tied to no 型式 or engine; every
--     型式 is FR（後輪駆動）.
--
-- WHAT THIS DOES (only blank facts are filled, except where a gearbox is appended):
--   1. Hiace / Regius Ace: 1TR-FE and 1KD-FTV van cars → automatic + manual ("AT / MT", or "4AT / MT" where 4AT is
--      already recorded); 2TR-FE cars, Commuter (…B) cars and 1GD-FTV cars → "AT" where blank. 4AT / 6AT already on
--      2TR-FE / 1GD-FTV cars are kept. The two 1GD-FTV cars dated 2004 start 2017 (1GD-FTV is first printed in the
--      2017-12 books; the other 1GD-FTV rows already start 2017).
--   2. Coaster: every N04C-xx / 1BZ-FPE car → "AT / MT"; blank drive → FR.
--   3. Queues all 51 cars.
-- ============================================================================

begin;

do $do$
declare
  v_ev_h text := 'Gearbox: Hiace Van / Regius Ace books print AT for 1TR-FE / 2TR-FE / 1KD-FTV and MT for 1TR-FE FR and 1KD-FTV FR / 4WD only (regiusace_201311.pdf / hiacevan_201311.pdf PDF p. 395); Commuter and Wagon books print AT only (hiacecommuter_201311 p. 347, hiacecommuter_201712 p. 423, hiacewagon_201311 p. 360)';
  v_ev_c text := 'Gearbox: Coaster books print both オートマチック車 and マニュアル車 fluids, tied to no 型式 or engine; every 型式 FR (coaster_201108.pdf PDF p. 216, coaster_201501 p. 232, coaster_201612 p. 329, coaster_201908 p. 377)';
  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_gearbox%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 gearbox audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;

  create temp table bu69_g on commit drop as
  select c.id,
         case
           when c.model = 'Coaster' then 'AT / MT'
           when c.engine_code in ('1TR-FE', '1KD-FTV') and c.chassis_code !~ 'B$' then
             case when c.transmission is null then 'AT / MT' else c.transmission || ' / MT' end
           else coalesce(c.transmission, 'AT')
         end as tm,
         case when c.model = 'Coaster' then coalesce(c.drivetrain, 'FR') else c.drivetrain end as dr,
         case when c.engine_code = '1GD-FTV' and c.production_start_year = 2004 then 2017 else c.production_start_year end as sy,
         case when c.model = 'Coaster' then v_ev_c else v_ev_h end as ev
  from public.vehicle_catalog c
  where c.make = 'Toyota' and c.merged_into_id is null
    and ((c.model in ('Hiace', 'Regiusace') and c.chassis_code ~ '^(TRH|KDH|GDH)2\d\d')
      or (c.model = 'Coaster' and c.engine_code ~ '^(N04C-|1BZ-FPE)'));

  -- Guard: exactly the 51 cars read on 2 Dec, and only the gearboxes read then.
  select count(*) into v_n from bu69_g;
  if v_n <> 51 then
    raise exception 'found % Hiace / Regius Ace / Coaster cars, not the 51 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c join bu69_g g on g.id = c.id
  where c.transmission is not null and c.transmission not in ('4AT', '6AT');
  if v_n <> 0 then
    raise exception '% of these cars carry a gearbox other than 4AT / 6AT: not the rows read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c join bu69_g g on g.id = c.id where c.transmission is not null;
  if v_n <> 5 then
    raise exception '% of these cars carry a gearbox, not the 5 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model in ('Hiace', 'Regiusace', 'Coaster') and r.status = 'active';
  if v_n <> 0 then
    raise exception '% Hiace / Regius Ace / Coaster value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- 1 + 2. The cars.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_gearbox_car_before', 'vehicle_catalog', c.id::text, to_jsonb(c), null
  from public.vehicle_catalog c where c.id in (select id from bu69_g);
  update public.vehicle_catalog c
     set transmission = g.tm, drivetrain = g.dr, production_start_year = g.sy,
         market_evidence = case when c.market_evidence is null then g.ev else c.market_evidence || ' | ' || g.ev end,
         updated_at = now()
    from bu69_g g where c.id = g.id;
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (select id from bu69_g) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_gearbox_car_set', 'vehicle_catalog', v_row ->> 'id', null, v_row);
    if v_row ->> 'powertrain' is distinct from 'ice' then
      raise exception '% % is not an ice car (%). Nothing changed.', v_row ->> 'chassis_code', v_row ->> 'engine_code', v_row ->> 'powertrain';
    end if;
  end loop;

  -- No 2TR-FE, Commuter or 1GD-FTV car was given a manual gearbox.
  select count(*) into v_n from public.vehicle_catalog c where c.id in (select id from bu69_g)
    and c.transmission like '%MT%' and c.model <> 'Coaster'
    and (c.engine_code not in ('1TR-FE', '1KD-FTV') or c.chassis_code ~ 'B$');
  if v_n <> 0 then
    raise exception '% car(s) got a manual gearbox their books do not print. Nothing changed.', v_n;
  end if;

  -- 3. Queue all 51.
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select g.id, now(), 0, null from bu69_g g
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  get diagnostics v_n = row_count;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_gearbox_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', v_n, 'reason', 'BU-ENG-69: Hiace / Regius Ace / Coaster gearboxes from their books'));
  raise notice 'BU-ENG-69 gearbox: 51 cars set, % queued.', v_n;
end
$do$;

commit;

-- ============================================================================
-- BU-ENG-69 Camry part 2 — AXVH70 gets its market and run; AXVH75 4WD added; each book gets the 型式 it prints
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (2 Dec 2026): 167 values on the 8 A25A-FXS Camry books wait "no proven market": Roam's only
--   car is AXVH70 (csv import) with no market, no end and no month; there is no AXVH75.
-- WHAT THE BOOKS PRINT (型式 table, all JP books):
--   AXVH70 only (FF):        camry_hybrid_201707 p. 481, 201808 p. 481, 201901 p. 481   (39affad4, 5215a889, de848e86)
--   AXVH70 FF + AXVH75 4WD:  camry_hybrid_201910 p. 480, 202008 p. 480, 202102 p. 530,
--                            CAMRY_OM_JP_M33D73_1_2208 p. 532                         (b395073c, 913c684c, d33d4c34, d36a74a0)
-- THE 2026 BOOK (750cfad5, CAMRY-HEV_OM_JP_M06331_1_2610) is another car: no 型式 table, SAE 0W-8 JASO GLV-1 (p. 400),
--   e-transaxle fluid TE 3.7 L (p. 401), FMVSS brake fluid (p. 402). It must not fill AXVH70 / AXVH75, so their run
--   ends 2023-12 (Toyota Japan ended the XV70 Camry in December 2023; the last XV70 book is 2022-08). Its 19 values keep
--   waiting until its own car is in Roam.
-- WHAT THIS DOES: AXVH70 → market JP, run 2017-07 → 2023-12. Adds family "AXVH75 — Toyota Camry" (as C-HR NGX50 has
--   its own) and AXVH75 4WD eCVT 2019-10 → 2023-12 in it (copied from AXVH70). The 3 early books get 型式 [AXVH70];
--   the 4 later books get 型式 [AXVH70, AXVH75] and the AXVH75 family. Queues both cars.
-- ============================================================================

begin;

do $do$
declare
  v_old uuid := 'f5117f8a-c5d1-4c4d-9ee3-1cf03b64b373';
  v_new uuid := gen_random_uuid();
  v_fam uuid := gen_random_uuid();
  v_book2026 uuid := '750cfad5-bbfb-4cbd-957d-194e1288bc6d';
  v_early uuid[];
  v_late uuid[];
  v_ev70 text := 'Market / run: camry_hybrid_201707 PDF p. 481 (JP book) prints 型式 AXVH70 A25A-FXS FF, first JP book 2017-07; last XV70 book CAMRY_OM_JP_M33D73_1_2208; Toyota Japan ended the XV70 Camry 2023-12 (the 2026-10 book prints another car)';
  v_ev75 text := 'Added from camry_hybrid_201910 PDF p. 480, 202008 p. 480, 202102 p. 530 and CAMRY_OM_JP_M33D73_1_2208 p. 532: 型式 AXVH75 A25A-FXS 1MM 4WD; run ends with AXVH70 2023-12';
  v_row jsonb;
  v_n integer;
begin
  select array_agg(id) into v_early from public.maintenance_manual
  where id::text like any (array['39affad4-%', '5215a889-%', 'de848e86-%']);
  select array_agg(id) into v_late from public.maintenance_manual
  where id::text like any (array['b395073c-%', '913c684c-%', 'd33d4c34-%', 'd36a74a0-%']);

  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_camry2%';
  if v_n > 0 then
    raise exception 'audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_old and c.merged_into_id is null and c.chassis_code = 'AXVH70' and c.market is null
    and c.production_end_year is null and c.production_start_year = 2017;
  if v_n <> 1 then
    raise exception 'AXVH70 is not as read on 2 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.make = 'Toyota' and c.chassis_code = 'AXVH75' and c.merged_into_id is null;
  if v_n <> 0 then
    raise exception 'an AXVH75 car already exists (%). Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_platform p where p.code = 'AXVH75';
  if v_n <> 0 then
    raise exception 'an AXVH75 family already exists (%). Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id = any(v_early || v_late) and m.make = 'Toyota' and m.model ilike 'Camry%'
    and m.engine_codes = array['A25A-FXS'] and m.model_codes is null
    and coalesce(array_length(m.extra_platform_ids, 1), 0) = 0;
  if v_n <> 7 or cardinality(v_early) <> 3 or cardinality(v_late) <> 4 then
    raise exception 'only % of the 7 XV70 books match what was read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model ilike 'Camry%' and r.status = 'active';
  if v_n <> 0 then
    raise exception '% value(s) approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- AXVH70: market and run.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_camry2_car_before', 'vehicle_catalog', c.id::text, to_jsonb(c), null
  from public.vehicle_catalog c where c.id = v_old;
  update public.vehicle_catalog c
     set market = 'JP', market_source = 'manual', market_set_at = now(),
         production_start_month = 7, production_end_year = 2023, production_end_month = 12,
         market_evidence = coalesce(c.market_evidence || ' | ', '') || v_ev70, updated_at = now()
   where c.id = v_old;

  -- AXVH75: its own family, then the car.
  insert into public.vehicle_platform (id, code, label, maker, notes, parent_id, created_at)
  values (v_fam, 'AXVH75', 'AXVH75 — Toyota Camry', 'Toyota', 'BU-ENG-69 Camry part 2: 4WD Camry printed in the 2019-10 to 2022-08 JP books', null, now());
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_camry2_family_created', 'vehicle_platform', p.id::text, null, to_jsonb(p)
  from public.vehicle_platform p where p.id = v_fam;

  insert into public.vehicle_catalog (
    id, make, model, chassis_code, generation_code, engine_code, engine_family_id, engine_displacement_l,
    fuel, fuel_type, fuel_category, powertrain, drivetrain, transmission, body_type, vehicle_class,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  )
  select v_new, c.make, c.model, 'AXVH75', c.generation_code, c.engine_code, c.engine_family_id, c.engine_displacement_l,
    c.fuel, c.fuel_type, c.fuel_category, 'hev', '4WD', c.transmission, c.body_type, c.vehicle_class,
    2019, 10, 2023, 12,
    v_fam, 'JP', 'manual', v_ev75, now(), 'b395073c-a8e5-41c0-b967-015b018b7a5a',
    'manual', 'active', now(), now()
  from public.vehicle_catalog c where c.id = v_old;

  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_old, v_new) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, case when (v_row ->> 'id')::uuid = v_new then 'bu_eng_69_camry2_car_created' else 'bu_eng_69_camry2_car_set' end,
            'vehicle_catalog', v_row ->> 'id', null, v_row);
    if v_row ->> 'powertrain' is distinct from 'hev' or v_row ->> 'powertrain_status' is distinct from 'derived' then
      raise exception '% did not stay a hybrid (% / %). Nothing changed.',
        v_row ->> 'chassis_code', v_row ->> 'powertrain', v_row ->> 'powertrain_status';
    end if;
  end loop;

  -- The 7 XV70 books: the 型式 each prints.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_camry2_book_before', 'maintenance_manual', m.id::text, to_jsonb(m), null
  from public.maintenance_manual m where m.id = any(v_early || v_late);
  update public.maintenance_manual m set model_codes = array['AXVH70'], updated_at = now()
   where m.id = any(v_early);
  update public.maintenance_manual m set model_codes = array['AXVH70', 'AXVH75'], extra_platform_ids = array[v_fam], updated_at = now()
   where m.id = any(v_late);
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_camry2_book_set', 'maintenance_manual', m.id::text, null, to_jsonb(m)
  from public.maintenance_manual m where m.id = any(v_early || v_late);

  -- Every book covers exactly the cars it prints; the 2026 book covers neither.
  select count(*) into v_n from unnest(v_early || v_late) b where public.mm_manual_covers_car(b, v_old) is not null;
  if v_n <> 0 then
    raise exception '% XV70 book(s) do not cover AXVH70. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from unnest(v_late) b where public.mm_manual_covers_car(b, v_new) is not null;
  if v_n <> 0 then
    raise exception '% later book(s) do not cover AXVH75. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from unnest(v_early) b where public.mm_manual_covers_car(b, v_new) is null;
  if v_n <> 0 then
    raise exception '% early book(s) would fill AXVH75, which they do not print. Nothing changed.', v_n;
  end if;
  if public.mm_manual_covers_car(v_book2026, v_old) is null or public.mm_manual_covers_car(v_book2026, v_new) is null then
    raise exception 'the 2026 book would still cover an XV70 car. Nothing changed.';
  end if;

  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  values (v_old, now(), 0, null), (v_new, now(), 0, null)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  get diagnostics v_n = row_count;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_camry2_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', v_n, 'reason', 'BU-ENG-69 Camry part 2: AXVH70 market and run, AXVH75 4WD from their books'));
  raise notice 'BU-ENG-69 Camry part 2: AXVH70 set, AXVH75 family + car added, 7 books coded, % queued.', v_n;
end
$do$;

commit;

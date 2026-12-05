-- ============================================================================
-- BU-ENG-69 (gearbox, part 2) — Corolla-family cars get the gearboxes their books print
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026): 16 cars below with no gearbox, or a gearbox the book contradicts,
-- or an end year the book contradicts. Their books' gearbox figures wait ("for AUTOMATIC / MANUAL GEARBOX").
--
-- WHAT THE BOOKS PRINT -> WHAT THIS DOES:
--   1NZ-FE manual cars
--     Fielder NZE141G          CVT        -> CVT / MT   (corollafielder_201005: 1NZ-FE manual figure; 型式 table p.283 NZE141G 1NZ-FE FF)
--     Fielder NZE161G          end 2015-03 -> no end    (corollafielder_202009 p.358 still prints NZE161G)
--     Axio NZE161              end 2015-03 -> no end    (corollaaxio_201605 p.333, 201909 p.342 print NZE161 1NZ-FE FF)
--     Succeed NCP51V / NCP58G  4AT        -> 4AT / MT   (succeed_201006 / 201310: T-IV ATF and MG gear oil, manual figures)
--     Vitz NCP131 (2 rows)     none       -> CVT / MT   (vitz_201709 p.432 NCP131 1NZ-FE FF; automatic and manual figures)
--   Corolla Touring (corollatouring_202107: CVT table lists only 2ZR-FAE 7.5 and M20A-FKS 8.5; a manual table exists)
--     NRE210W 8NR-FTS          none       -> MT
--     ZRE212W 2ZR-FAE          none       -> CVT
--     MZEA12W M20A-FKS         none       -> CVT
--     MZEA17W M15A-FKS         none       -> CVT        (2023 book: CVT fluid FE 8.44)
--   M15A / M20A CVT cars
--     Corolla MZEA17           none       -> CVT        (COROLLA_OM_JP_M12Q48_3_2307: CVT fluid FE 8.44)
--     Sienta MXPC10G           none       -> CVT        (SIENTA_OM_JP_M52L93V_1_2207: CVT fluid FE 8.4; MXPC10G M15A-FKS FF)
--     Noah MZRA92W / MZRA97W   none       -> CVT        (NOAH_OM_JP_M28A81_1_2605: CVT fluid FE 8.5)
--   GR Corolla GZEA14H (G16E-GTS, 4WD)
--     existing row             none       -> MT, ends 2025-02 (M12P74_2_2302 and M12S28_1_2309 print manual only)
--     NEW twin from 2025-03    AT / MT                  (M12S81_1_2503 and M12P89_1_2510: ATF WS 7.4 plus manual)
--   Then queues all 17 cars.
-- ============================================================================

begin;

do $do$
declare
  v_row jsonb;
  v_n integer;
  v_twin uuid := gen_random_uuid();
  v_ev_gr2 text := 'Gearbox: GR Corolla books from 2025-03 print Toyota Genuine Auto Fluid WS 7.4 L (automatic) as well as manual gear oil (GR-COROLLA_OM_JP_M12S81_1_2503, M12P89_1_2510)';
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_gearbox_corolla%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 Corolla gearbox audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;

  create temp table bu69_gc (id uuid primary key, old_tm text, new_tm text, old_ey integer, new_ey integer, new_em integer, ev text) on commit drop;
  insert into bu69_gc values
    ('1d2b45f9-9262-4864-9736-4881524ff7ab', 'CVT',       'CVT / MT',  2012, 2012, 4,    'Gearbox: corollafielder_201005 prints a 1NZ-FE manual figure; 型式 table PDF p. 283 lists NZE141G 1NZ-FE FF'),
    ('9353e65a-145f-4272-a204-a4771fcadbb7', 'CVT / 5MT', 'CVT / 5MT', 2015, null, null, 'Build run: corollafielder_202009 PDF p. 358 still prints NZE161G, so no end year'),
    ('0e2717b2-e94d-436a-8434-3cb4d638b395', 'CVT / 5MT', 'CVT / 5MT', 2015, null, null, 'Build run: corollaaxio_201605 PDF p. 333 and corollaaxio_201909 p. 342 still print NZE161 1NZ-FE FF, so no end year'),
    ('ef73313c-94ef-4ff8-9a93-357ee12e063e', '4AT',       '4AT / MT',  2014, 2014, 8,    'Gearbox: succeed_201006 / succeed_201310 print T-IV ATF and MG gear oil with manual figures'),
    ('3f2eb434-7782-4ab8-b774-658f5f9c586e', '4AT',       '4AT / MT',  2014, 2014, 8,    'Gearbox: succeed_201006 / succeed_201310 print T-IV ATF and MG gear oil with manual figures'),
    ('7f0dc616-3c26-48b8-bdf2-06803f899751', null,        'CVT / MT',  null, null, null, 'Gearbox: vitz_201709 PDF p. 432 lists NCP131 1NZ-FE FF; the book prints 1NZ-FE automatic and manual figures'),
    ('2df65347-6606-4847-9442-38ce7749deb5', null,        'CVT / MT',  null, null, null, 'Gearbox: vitz_201709 PDF p. 432 lists NCP131 1NZ-FE FF; the book prints 1NZ-FE automatic and manual figures'),
    ('9f3ff4f3-9b37-4c27-86c2-268da387d54b', null,        'MT',        null, null, null, 'Gearbox: corollatouring_202107 CVT table lists only 2ZR-FAE and M20A-FKS; the manual table is the 8NR-FTS car'),
    ('0998f40c-2445-4e09-8de0-967e59f53ab1', null,        'CVT',       null, null, null, 'Gearbox: corollatouring_202107 CVT table lists 2ZR-FAE 7.5 L'),
    ('d58d6aae-8644-4d77-b8a3-8c83a4c4db1a', null,        'CVT',       null, null, null, 'Gearbox: corollatouring_202107 CVT table lists M20A-FKS 8.5 L'),
    ('97b3a554-6565-48f9-8de9-72491a74406e', null,        'CVT',       null, null, null, 'Gearbox: Corolla Touring 2023 book prints CVT fluid FE 8.44 L for M15A-FKS'),
    ('086b3743-5f12-4657-b035-6541ed6b4914', null,        'CVT',       null, null, null, 'Gearbox: COROLLA_OM_JP_M12Q48_3_2307 prints CVT fluid FE 8.44 L'),
    ('f6206309-ad3e-46f4-96ed-e9e34a136211', null,        'CVT',       null, null, null, 'Gearbox: SIENTA_OM_JP_M52L93V_1_2207 prints CVT fluid FE 8.4 L; MXPC10G M15A-FKS FF'),
    ('7be66af9-057b-4075-896a-30eb20c61063', null,        'CVT',       null, null, null, 'Gearbox: NOAH_OM_JP_M28A81_1_2605 prints CVT fluid FE 8.5 L'),
    ('d2ac6bb5-2d23-463d-89a9-da3f25c27b2d', null,        'CVT',       null, null, null, 'Gearbox: NOAH_OM_JP_M28A81_1_2605 prints CVT fluid FE 8.5 L'),
    ('7c6f2594-a96c-411c-8eba-d34b250224f4', null,        'MT',        null, 2025, 2,    'Gearbox: GR-COROLLA_OM_JP_M12P74_2_2302 and M12S28_1_2309 print manual gear oil only; automatic first printed 2025-03');

  -- Guard: every car exactly as read on 2 Dec.
  select count(*) into v_n from public.vehicle_catalog c join bu69_gc g on g.id = c.id
  where c.merged_into_id is null
    and c.transmission is not distinct from g.old_tm
    and c.production_end_year is not distinct from g.old_ey;
  if v_n <> 16 then
    raise exception 'only % of the 16 Corolla-family cars match what was read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'GR Corolla' and chassis_code = 'GZEA14H' and merged_into_id is null;
  if v_n <> 1 then
    raise exception 'found % GR Corolla GZEA14H cars, not the 1 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and r.status = 'active'
    and m.model in ('Corolla', 'Corolla Axio', 'Corolla Fielder', 'Corolla Touring', 'GR Corolla', 'Succeed', 'Vitz', 'Sienta', 'Noah');
  if v_n <> 0 then
    raise exception '% value(s) on these books are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- The 16 cars.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_gearbox_corolla_car_before', 'vehicle_catalog', c.id::text, to_jsonb(c), null
  from public.vehicle_catalog c where c.id in (select id from bu69_gc);
  update public.vehicle_catalog c
     set transmission = g.new_tm,
         production_end_year = g.new_ey,
         production_end_month = case when g.new_ey is null then null else g.new_em end,
         market_evidence = case when c.market_evidence is null then g.ev else c.market_evidence || ' | ' || g.ev end,
         updated_at = now()
    from bu69_gc g where c.id = g.id;

  -- The GR Corolla twin from 2025-03 (automatic added).
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, generation_code, engine_code, engine_family_id, engine_displacement_l,
    fuel, fuel_type, fuel_category, powertrain, drivetrain, transmission, body_type, vehicle_class,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  )
  select v_twin, c.make, c.model, c.chassis_code, c.generation_code, c.engine_code, c.engine_family_id, c.engine_displacement_l,
    c.fuel, c.fuel_type, c.fuel_category, 'ice', c.drivetrain, 'AT / MT', c.body_type, c.vehicle_class,
    2025, 3, null, null,
    c.platform_id, c.market, 'manual', v_ev_gr2, now(), 'eb6e0156-9416-4c17-b86f-e2c57efacc9a',
    'manual', 'active', now(), now()
  from public.vehicle_catalog c where c.id = '7c6f2594-a96c-411c-8eba-d34b250224f4';

  for v_row in select to_jsonb(c) from public.vehicle_catalog c
               where c.id in (select id from bu69_gc) or c.id = v_twin loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, case when (v_row ->> 'id')::uuid = v_twin then 'bu_eng_69_gearbox_corolla_car_created'
                       else 'bu_eng_69_gearbox_corolla_car_set' end,
            'vehicle_catalog', v_row ->> 'id', null, v_row);
    if v_row ->> 'powertrain' is distinct from 'ice' or v_row ->> 'powertrain_status' is distinct from 'derived' then
      raise exception '% % did not stay an ice car (% / %). Nothing changed.',
        v_row ->> 'chassis_code', v_row ->> 'engine_code', v_row ->> 'powertrain', v_row ->> 'powertrain_status';
    end if;
  end loop;

  -- Queue all 17.
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select g.id, now(), 0, null from bu69_gc g
  union all select v_twin, now(), 0, null
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  get diagnostics v_n = row_count;
  if v_n <> 17 then
    raise exception 'queued % cars, not 17. Nothing changed.', v_n;
  end if;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_gearbox_corolla_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', v_n, 'reason', 'BU-ENG-69: Corolla-family gearboxes from their books'));
  raise notice 'BU-ENG-69 Corolla gearbox: 16 cars set, 1 added, % queued.', v_n;
end
$do$;

commit;

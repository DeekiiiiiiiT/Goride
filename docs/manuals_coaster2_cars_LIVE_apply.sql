-- ============================================================================
-- BU-ENG-69 (Coaster, 2016-12+ generation) — fuel, turbo, gearbox and build run for the cars the 2016 … 2026
-- Coaster books print, plus the 3 N04C-VK / N04C-WB buses that are missing
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026):
--   * 9 books, JP, no model_codes, 0 approved: c6a98c54 (2016-12), eadff31c (2018-06) [N04C-VJ, N04C-VK];
--     a3383d6b (2019-07), 9f7f7fc2 (2020-05), 79566319 (2020-12) [N04C-WA, N04C-WB]; d7be5838 (2023-03), 6a926979
--     (2024-01) [1GD-FTV]; f828b77a (2025-01), 15324bc1 (2026-08) [3GD-FTV].
--   * 19 cars from those books already exist (each 型式 in its own family; every book already reaches the right ones),
--     all with no fuel (powertrain "needs_check"), no engine type, no gearbox and no end date; the 1GD-FTV cars start
--     2024-01 although the 2023-03 book prints them. No XZB70 / XZB80 carries N04C-VK or N04C-WB (the only N04C-VK
--     cars are the older XZB50 / XZB51 added by manuals_coaster_cars_LIVE_apply.sql).
--   * Still waiting on these books for a car fact: AT gearbox figures (2025 / 2026 books) and the 2026 intercooler
--     figure (needs a turbo car).
--
-- WHAT THE BOOKS PRINT (車両仕様 型式 table, read by word position; PDF page), all FR（後輪駆動）:
--   coaster_201612 p.334 / coaster_201807 p.376: N04C-VJ XZB60 / XZB70 bus, XZB60 / XZB70 infant bus, XZB60V / XZB70V
--     van; N04C-VK XZB70 bus.
--   coaster_201908 p.382 / coaster_202005 p.384 / coaster_202012 p.382: N04C-WA XZB60 / XZB70 / XZB80 bus, XZB60 /
--     XZB70 infant bus, XZB60V / XZB70V van; N04C-WB XZB70 / XZB80 bus.
--   COASTER_OM_JP_M36782_1_2303 p.388 / M36772_1_2401 p.398: 1GD-FTV GDB60 / GDB70 / GDB80 bus, GDB60V / GDB70V van.
--   COASTER_OM_JP_M36785_1_2501 p.402 / M36798_1_2608 p.384: 3GD-FTV GDB100 / GDB110 / GDB120 bus, GDB100V / GDB110V van.
--   Every book: fuel 軽油 (diesel) and "ターボ装置" (turbo) on the engine-oil page; the 2026 book adds an インタークーラー
--   figure (p.380). The N04C books print both ATF T-IV and MT gear oil and do not tie either to a 型式 → no gearbox.
--   The 1GD / 3GD books print only オートマチックトランスミッション (no manual gearbox anywhere) → AT.
--
-- WHAT THIS DOES:
--   1. The 19 cars: fuel diesel, engine type Turbo Diesel, body Bus where blank; 1GD / 3GD cars gearbox AT; build run
--      from the books (the next engine's first book ends the run): VJ / VK 2016-12 → 2019-06, WA / WB 2019-07 → 2023-02,
--      1GD-FTV 2023-03 → 2024-12, 3GD-FTV from 2025-01.
--   2. Adds XZB70 N04C-VK, XZB70 N04C-WB and XZB80 N04C-WB, each in the family of its 型式, same facts.
--   3. Queues all 22.
-- ============================================================================

begin;

do $do$
declare
  v_ev16 text := '型式 table: N04C-VJ XZB60 / XZB70 bus, XZB60V / XZB70V van, N04C-VK XZB70 bus, FR; 軽油, ターボ装置 — Coaster owner''s manuals (JP): coaster_201612.pdf PDF p. 334, coaster_201807.pdf p. 376';
  v_ev19 text := '型式 table: N04C-WA XZB60 / XZB70 / XZB80 bus, XZB60V / XZB70V van, N04C-WB XZB70 / XZB80 bus, FR; 軽油, ターボ装置 — Coaster owner''s manuals (JP): coaster_201908.pdf PDF p. 382, coaster_202005.pdf p. 384, coaster_202012.pdf p. 382';
  v_ev23 text := '型式 table: 1GD-FTV GDB60 / GDB70 / GDB80 bus, GDB60V / GDB70V van, FR; 軽油, ターボ装置; automatic transmission only — Coaster owner''s manuals (JP): COASTER_OM_JP_M36782_1_2303.pdf PDF p. 388, COASTER_OM_JP_M36772_1_2401.pdf p. 398';
  v_ev25 text := '型式 table: 3GD-FTV GDB100 / GDB110 / GDB120 bus, GDB100V / GDB110V van, FR; 軽油, ターボ装置, インタークーラー; automatic transmission only — Coaster owner''s manuals (JP): COASTER_OM_JP_M36785_1_2501.pdf PDF p. 402, COASTER_OM_JP_M36798_1_2608.pdf p. 384 / 380';
  v_b16 uuid := 'c6a98c54-3689-4327-ba54-2784b5abf80d';
  v_b19 uuid := 'a3383d6b-dbdd-4ae3-b83a-00cb9ca27e8a';
  v_xzb70_vj uuid := '6e02d92d-5954-4d3b-837f-c547847cdd1a';
  v_xzb80_wa uuid := 'b6adab98-e9bd-46d2-98c2-95f5961341b2';
  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_coaster2%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 Coaster (2016+) audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;

  -- The 19 cars read on 2 Dec, with the build run each one gets.
  create temp table bu69_c2 (id uuid, code text, eng text, y1 int, m1 smallint, y2 int, m2 smallint, gearbox text, ev text) on commit drop;
  insert into bu69_c2 values
  ('a8e794cf-aeaa-4425-8b7a-76014cae9ff3', 'XZB60',   'N04C-VJ', 2016, 12, 2019, 6,  null, v_ev16),
  ('6e02d92d-5954-4d3b-837f-c547847cdd1a', 'XZB70',   'N04C-VJ', 2016, 12, 2019, 6,  null, v_ev16),
  ('8e4cc234-18eb-4fb8-8fdb-03b725e9bed0', 'XZB60V',  'N04C-VJ', 2016, 12, 2019, 6,  null, v_ev16),
  ('dd238c5e-576d-4eb9-bd13-fdb0bef775d1', 'XZB70V',  'N04C-VJ', 2016, 12, 2019, 6,  null, v_ev16),
  ('c3629d6b-0d56-4b34-a015-ab131d51aa7a', 'XZB60',   'N04C-WA', 2019, 7,  2023, 2,  null, v_ev19),
  ('29b8ea18-2b73-49d4-ba56-8abe98cf7ff7', 'XZB70',   'N04C-WA', 2019, 7,  2023, 2,  null, v_ev19),
  ('b6adab98-e9bd-46d2-98c2-95f5961341b2', 'XZB80',   'N04C-WA', 2019, 7,  2023, 2,  null, v_ev19),
  ('82fcc4f2-b766-410e-9147-f22ad59bd9d6', 'XZB60V',  'N04C-WA', 2019, 7,  2023, 2,  null, v_ev19),
  ('2ccad07d-f004-4b3c-9010-e5df2bb80cde', 'XZB70V',  'N04C-WA', 2019, 7,  2023, 2,  null, v_ev19),
  ('ba20cf14-cbf9-490f-83f0-53b152290cb1', 'GDB60',   '1GD-FTV', 2023, 3,  2024, 12, 'AT', v_ev23),
  ('5af97bdb-ba42-4b8d-885a-253c9a7fbbba', 'GDB70',   '1GD-FTV', 2023, 3,  2024, 12, 'AT', v_ev23),
  ('37f59ac5-24d5-454d-a211-9b2416bc1411', 'GDB80',   '1GD-FTV', 2023, 3,  2024, 12, 'AT', v_ev23),
  ('9b8592ec-9323-4bee-9e05-d447f3eec563', 'GDB60V',  '1GD-FTV', 2023, 3,  2024, 12, 'AT', v_ev23),
  ('c523c7dd-b1c0-4ca7-9304-76ceafe83f4b', 'GDB70V',  '1GD-FTV', 2023, 3,  2024, 12, 'AT', v_ev23),
  ('a2134ed0-d2a9-49f4-b134-53991f7937b8', 'GDB100',  '3GD-FTV', 2025, 1,  null, null, 'AT', v_ev25),
  ('b89d09f8-fd2c-4add-9a11-a862af54afb6', 'GDB110',  '3GD-FTV', 2025, 1,  null, null, 'AT', v_ev25),
  ('8819e3e3-afb8-489c-9552-d27b13459a48', 'GDB120',  '3GD-FTV', 2025, 1,  null, null, 'AT', v_ev25),
  ('5bad1abd-121a-4dd7-80dd-314b499cfeef', 'GDB100V', '3GD-FTV', 2025, 1,  null, null, 'AT', v_ev25),
  ('858d8cf5-ada2-4acb-813f-b9a1a3d6e22b', 'GDB110V', '3GD-FTV', 2025, 1,  null, null, 'AT', v_ev25);

  select count(*) into v_n from public.vehicle_catalog c join bu69_c2 t on t.id = c.id
  where c.make = 'Toyota' and c.model = 'Coaster' and c.chassis_code = t.code and c.engine_code = t.eng and c.market = 'JP'
    and c.fuel is null and c.transmission is null and c.production_end_year is null and c.merged_into_id is null;
  if v_n <> 19 then
    raise exception 'the 19 Coaster cars are not the fuel-less rows read on 2 Dec (% match). Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and model = 'Coaster' and merged_into_id is null and production_start_year >= 2016;
  if v_n <> 19 then
    raise exception 'there are % 2016+ Coaster cars, not the 19 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and upper(coalesce(chassis_code, '')) in ('XZB70', 'XZB80') and engine_code in ('N04C-VK', 'N04C-WB');
  if v_n <> 0 then
    raise exception '% XZB70 / XZB80 N04C-VK / N04C-WB car(s) already exist. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where make = 'Toyota' and model = 'Coaster' and market = 'JP' and model_codes is null
    and engine_codes in (array['N04C-VJ', 'N04C-VK'], array['N04C-WA', 'N04C-WB'], array['1GD-FTV'], array['3GD-FTV']);
  if v_n <> 9 then
    raise exception 'the 9 Coaster books are not the rows read on 2 Dec (% match). Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model = 'Coaster' and r.status = 'active';
  if v_n <> 0 then
    raise exception '% Coaster value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- 1. The 19 cars.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_coaster2_car_before', 'vehicle_catalog', c.id::text, to_jsonb(c), null
  from public.vehicle_catalog c where c.id in (select id from bu69_c2);
  update public.vehicle_catalog c
     set fuel = 'diesel', fuel_type = 'Diesel', fuel_category = 'Diesel', engine_type = 'Turbo Diesel', powertrain = 'ice',
         body_type = coalesce(c.body_type, 'Bus'), transmission = t.gearbox,
         production_start_year = t.y1, production_start_month = t.m1, production_end_year = t.y2, production_end_month = t.m2,
         market_evidence = coalesce(c.market_evidence, t.ev), updated_at = now()
    from bu69_c2 t where c.id = t.id;

  -- 2. XZB70 N04C-VK, XZB70 N04C-WB, XZB80 N04C-WB — copied from XZB70 N04C-VJ / XZB80 N04C-WA (family, body, class).
  create temp table bu69_c2_new on commit drop as
  select gen_random_uuid() as id, x.* from (values
    ('XZB70', 'N04C-VK', v_xzb70_vj, 2016, 12::smallint, 2019, 6::smallint, v_ev16, v_b16),
    ('XZB70', 'N04C-WB', v_xzb70_vj, 2019, 7::smallint,  2023, 2::smallint, v_ev19, v_b19),
    ('XZB80', 'N04C-WB', v_xzb80_wa, 2019, 7::smallint,  2023, 2::smallint, v_ev19, v_b19)
  ) x(code, eng, twin, y1, m1, y2, m2, ev, book);
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_type,
    fuel, fuel_type, fuel_category, powertrain, drivetrain, body_type, vehicle_class,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  )
  select n.id, 'Toyota', 'Coaster', n.code, n.eng, 'Turbo Diesel',
    'diesel', 'Diesel', 'Diesel', 'ice', 'FR', c.body_type, c.vehicle_class,
    n.y1, n.m1, n.y2, n.m2,
    c.platform_id, 'JP', 'manual', n.ev, now(), n.book,
    'manual', 'active', now(), now()
  from bu69_c2_new n join public.vehicle_catalog c on c.id = n.twin;
  get diagnostics v_n = row_count;
  if v_n <> 3 then
    raise exception 'added % VK / WB cars, not 3. Nothing changed.', v_n;
  end if;

  for v_row in select to_jsonb(c) from public.vehicle_catalog c
               where c.id in (select id from bu69_c2) or c.id in (select id from bu69_c2_new) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, case when (v_row ->> 'id')::uuid in (select id from bu69_c2)
                       then 'bu_eng_69_coaster2_car_set' else 'bu_eng_69_coaster2_car_created' end,
            'vehicle_catalog', v_row ->> 'id', null, v_row);
    if v_row ->> 'powertrain' is distinct from 'ice' or v_row ->> 'powertrain_status' is distinct from 'derived' then
      raise exception '% % did not derive as an ice car (% / %). Nothing changed.',
        v_row ->> 'chassis_code', v_row ->> 'engine_code', v_row ->> 'powertrain', v_row ->> 'powertrain_status';
    end if;
  end loop;

  -- Each book reaches exactly the 2016+ cars of its own engines.
  select count(*) into v_n from public.maintenance_manual m
  cross join public.vehicle_catalog c
  where m.make = 'Toyota' and m.model = 'Coaster' and m.year_from >= 2016
    and c.make = 'Toyota' and c.model = 'Coaster' and c.merged_into_id is null and c.production_start_year >= 2016
    and (public.mm_manual_covers_car(m.id, c.id) is null) <> (c.engine_code = any(m.engine_codes));
  if v_n <> 0 then
    raise exception '% book / car pair(s) do not follow the books'' engines. Nothing changed.', v_n;
  end if;

  -- 3. Queue all 22.
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c
  where c.id in (select id from bu69_c2) or c.id in (select id from bu69_c2_new)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  get diagnostics v_n = row_count;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_coaster2_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', v_n, 'reason', 'BU-ENG-69: fuel / turbo / gearbox / run for the 2016+ Coaster cars, plus N04C-VK / WB'));
  raise notice 'BU-ENG-69 Coaster (2016+): 19 cars set, 3 added, % queued.', v_n;
end
$do$;

commit;

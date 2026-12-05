-- ============================================================================
-- BU-ENG-69 (Coaster, B40 / B50 generation) — the cars the 2011 / 2012 / 2015 Coaster books print
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026):
--   * Books 8e3d344b (2011-08), c39441b5 (2012-09) — engine_codes [N04C-UP, N04C-VF, 1BZ-FPE] — and 3d1c1c72
--     (2015-11) — [N04C-VJ, N04C-VK, 1BZ-FPE] — all family ec6c08cb, JP, no model_codes: ~100 values wait "covers
--     none". The family holds one car, XZB50 7a8a01f7 (engine "N04C", no market, from 2007, csv import) — not a car
--     these books print (no N04C-UP / VF / VJ / VK engine), so it is left as it is.
--   * Engine families exist only for N04C (59a9a7e1) and N04C-VJ (0a075bc9); none for N04C-UP / VF / VK / 1BZ-FPE,
--     so those cars carry no engine family (the gates read the engine code). No LPG car exists yet; fuel_type 'LPG'
--     derives as ice (vehicle_catalog_derive_powertrain, BU-ENG-41).
--
-- WHAT THE BOOKS PRINT (型式 table, read by word position; PDF page):
--   coaster_201108 p.219 / coaster_201209 p.219 (bus) and p.220 (infant bus, van), all FR（後輪駆動）:
--     N04C-UP（4.0L ディーゼルターボ）: XZB40（標準）, XZB50（ロング）, XZB51（ロング）; infant bus XZB40, XZB50;
--       van XZB46V（標準）, XZB56V（ロング）
--     N04C-VF（4.0L ディーゼルターボ）: XZB50, XZB51（ロング）
--     1BZ-FPE（4.1L LPG）: BZB40（標準）, BZB50（ロング）
--   coaster_201501 p.235 (book 3d1c1c72): the same table with N04C-VJ in place of N04C-UP and N04C-VK in place of
--     N04C-VF; BZB40 / BZB50 1BZ-FPE unchanged.
--   Neither book prints which gearbox goes with which 型式 (p.232 prints both ATF T-IV and MT gear oil), so no
--   gearbox is set on a new car.
--
-- WHAT THIS DOES:
--   1. The 3 books get the 型式 they print: [XZB40, XZB50, XZB51, XZB46V, XZB56V, BZB40, BZB50].
--   2. Adds 16 cars in family ec6c08cb, JP, FR, body Bus / Van, 4th Gen (vehicle class / generation from 7a8a01f7):
--        2011-08 → 2015-10: XZB40 / XZB50 / XZB51 / XZB46V / XZB56V N04C-UP; XZB50 / XZB51 N04C-VF
--        2015-11 → 2016-11: XZB40 / XZB50 / XZB51 / XZB46V / XZB56V N04C-VJ; XZB50 / XZB51 N04C-VK
--        2011-08 → 2016-11: BZB40 / BZB50 1BZ-FPE LPG
--      (the 2015-11 start is book 3d1c1c72's own; the next generation, XZB60 …, starts 2016-12). The book's engine
--      gate keeps the 2011 / 2012 books off the VJ / VK cars and the 2015 book off the UP / VF cars.
--   3. Queues every car of the family.
-- ============================================================================

begin;

do $do$
declare
  v_fam uuid;  -- read from XZB50 7a8a01f7 below (family ec6c08cb…)
  v_xzb50 uuid := '7a8a01f7-a005-41e4-b381-10bd4efd6f76';
  v_b11 uuid := '8e3d344b-788a-4d69-9487-19f93f948722';
  v_b12 uuid := 'c39441b5-6594-41f6-bf10-6db757602310';
  v_b15 uuid := '3d1c1c72-85c6-41ba-bcb4-13779df655eb';
  v_eng_vj uuid := '0a075bc9-e9aa-4a62-8de3-c11db17e86ef';
  v_ev11 text := '型式 table: N04C-UP XZB40 / XZB50 / XZB51 / XZB46V / XZB56V, N04C-VF XZB50 / XZB51, 1BZ-FPE（4.1L LPG）BZB40 / BZB50, FR — Coaster owner''s manuals (JP): coaster_201108.pdf PDF p. 219–220, coaster_201209 p. 219–220';
  v_ev15 text := '型式 table: N04C-VJ XZB40 / XZB50 / XZB51 / XZB46V / XZB56V, N04C-VK XZB50 / XZB51, 1BZ-FPE BZB40 / BZB50, FR — Coaster owner''s manual (JP): coaster_201501.pdf PDF p. 235';
  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_coaster%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 Coaster audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select to_jsonb(c) into v_row from public.vehicle_catalog c
  where c.id = v_xzb50 and c.make = 'Toyota' and c.model = 'Coaster' and upper(c.chassis_code) = 'XZB50'
    and c.engine_code = 'N04C' and c.market is null and c.production_start_year = 2007 and c.merged_into_id is null;
  if v_row is null then
    raise exception 'XZB50 7a8a01f7 is not the no-market 2007 N04C row read on 2 Dec. Nothing changed.';
  end if;
  v_fam := (v_row ->> 'platform_id')::uuid;
  select count(*) into v_n from public.vehicle_catalog where platform_id = v_fam and merged_into_id is null;
  if v_n <> 1 then
    raise exception 'the Coaster family holds % cars, not the 1 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog
  where make = 'Toyota' and (upper(coalesce(chassis_code, '')) in ('XZB40', 'XZB51', 'XZB46V', 'XZB56V', 'BZB40', 'BZB50')
    or (upper(coalesce(chassis_code, '')) = 'XZB50' and engine_code <> 'N04C'));
  if v_n <> 0 then
    raise exception '% of the B40 / B50 Coaster cars already exist. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual
  where platform_id = v_fam and model = 'Coaster' and market = 'JP' and model_codes is null
    and ((id in (v_b11, v_b12) and engine_codes = array['N04C-UP', 'N04C-VF', '1BZ-FPE'])
      or (id = v_b15 and engine_codes = array['N04C-VJ', 'N04C-VK', '1BZ-FPE']));
  if v_n <> 3 then
    raise exception 'the 3 Coaster books are not the rows read on 2 Dec (% match). Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.engine_family where id = v_eng_vj and upper(code) = 'N04C-VJ';
  if v_n <> 1 then
    raise exception 'the engine family N04C-VJ is not the row this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id where m.platform_id = v_fam and r.status = 'active';
  if v_n <> 0 then
    raise exception '% Coaster value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- 1. The books.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_coaster_book_before', 'maintenance_manual', m.id::text, to_jsonb(m), null
  from public.maintenance_manual m where m.id in (v_b11, v_b12, v_b15);
  update public.maintenance_manual
     set model_codes = array['XZB40', 'XZB50', 'XZB51', 'XZB46V', 'XZB56V', 'BZB40', 'BZB50'], updated_at = now()
   where id in (v_b11, v_b12, v_b15);
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_69_coaster_book_set', 'maintenance_manual', m.id::text, null, to_jsonb(m)
  from public.maintenance_manual m where m.id in (v_b11, v_b12, v_b15);

  -- 2. The 16 cars.
  create temp table bu69_c (code text, eng text, eng_id uuid, fuel_type text, fuel_category text, litres numeric,
                            body text, y1 int, m1 smallint, y2 int, m2 smallint, ev text, book uuid) on commit drop;
  insert into bu69_c values
  ('XZB40',  'N04C-UP', null, 'Diesel', 'Diesel', 4.0, 'Bus', 2011, 8, 2015, 10, v_ev11, v_b11),
  ('XZB50',  'N04C-UP', null, 'Diesel', 'Diesel', 4.0, 'Bus', 2011, 8, 2015, 10, v_ev11, v_b11),
  ('XZB51',  'N04C-UP', null, 'Diesel', 'Diesel', 4.0, 'Bus', 2011, 8, 2015, 10, v_ev11, v_b11),
  ('XZB46V', 'N04C-UP', null, 'Diesel', 'Diesel', 4.0, 'Van', 2011, 8, 2015, 10, v_ev11, v_b11),
  ('XZB56V', 'N04C-UP', null, 'Diesel', 'Diesel', 4.0, 'Van', 2011, 8, 2015, 10, v_ev11, v_b11),
  ('XZB50',  'N04C-VF', null, 'Diesel', 'Diesel', 4.0, 'Bus', 2011, 8, 2015, 10, v_ev11, v_b11),
  ('XZB51',  'N04C-VF', null, 'Diesel', 'Diesel', 4.0, 'Bus', 2011, 8, 2015, 10, v_ev11, v_b11),
  ('XZB40',  'N04C-VJ', v_eng_vj, 'Diesel', 'Diesel', 4.0, 'Bus', 2015, 11, 2016, 11, v_ev15, v_b15),
  ('XZB50',  'N04C-VJ', v_eng_vj, 'Diesel', 'Diesel', 4.0, 'Bus', 2015, 11, 2016, 11, v_ev15, v_b15),
  ('XZB51',  'N04C-VJ', v_eng_vj, 'Diesel', 'Diesel', 4.0, 'Bus', 2015, 11, 2016, 11, v_ev15, v_b15),
  ('XZB46V', 'N04C-VJ', v_eng_vj, 'Diesel', 'Diesel', 4.0, 'Van', 2015, 11, 2016, 11, v_ev15, v_b15),
  ('XZB56V', 'N04C-VJ', v_eng_vj, 'Diesel', 'Diesel', 4.0, 'Van', 2015, 11, 2016, 11, v_ev15, v_b15),
  ('XZB50',  'N04C-VK', null, 'Diesel', 'Diesel', 4.0, 'Bus', 2015, 11, 2016, 11, v_ev15, v_b15),
  ('XZB51',  'N04C-VK', null, 'Diesel', 'Diesel', 4.0, 'Bus', 2015, 11, 2016, 11, v_ev15, v_b15),
  ('BZB40',  '1BZ-FPE', null, 'LPG', 'LPG', 4.1, 'Bus', 2011, 8, 2016, 11, v_ev11, v_b11),
  ('BZB50',  '1BZ-FPE', null, 'LPG', 'LPG', 4.1, 'Bus', 2011, 8, 2016, 11, v_ev11, v_b11);
  create temp table bu69_c_new on commit drop as select gen_random_uuid() as id, t.* from bu69_c t;
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_l,
    fuel_type, fuel_category, drivetrain, body_type, vehicle_class, generation,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  )
  select n.id, 'Toyota', 'Coaster', n.code, n.eng, n.eng_id, n.litres,
    n.fuel_type, n.fuel_category, 'FR', n.body, v_row ->> 'vehicle_class', v_row ->> 'generation',
    n.y1, n.m1, n.y2, n.m2,
    v_fam, 'JP', 'manual', n.ev, now(), n.book,
    'manual', 'active', now(), now()
  from bu69_c_new n;

  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (select id from bu69_c_new) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_coaster_car_created', 'vehicle_catalog', v_row ->> 'id', null, v_row);
    if v_row ->> 'powertrain' is distinct from 'ice' or v_row ->> 'powertrain_status' is distinct from 'derived' then
      raise exception '% % did not derive as an ice car (% / %). Nothing changed.',
        v_row ->> 'chassis_code', v_row ->> 'engine_code', v_row ->> 'powertrain', v_row ->> 'powertrain_status';
    end if;
  end loop;

  -- Each book reaches exactly the cars of its own engines.
  select count(*) into v_n from public.maintenance_manual m
  cross join public.vehicle_catalog c
  where m.id in (v_b11, v_b12, v_b15) and c.platform_id = v_fam and c.merged_into_id is null
    and (public.mm_manual_covers_car(m.id, c.id) is null) <> (c.engine_code = any(m.engine_codes));
  if v_n <> 0 then
    raise exception '% book / car pair(s) do not follow the books'' engines. Nothing changed.', v_n;
  end if;

  -- 3. Queue every car of the family.
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c where c.platform_id = v_fam and c.merged_into_id is null
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  get diagnostics v_n = row_count;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_coaster_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', v_n, 'reason', 'BU-ENG-69: the B40 / B50 Coaster cars the 2011 / 2012 / 2015 books print'));
  raise notice 'BU-ENG-69 Coaster: 3 books coded, 16 cars added, % queued.', v_n;
end
$do$;

commit;

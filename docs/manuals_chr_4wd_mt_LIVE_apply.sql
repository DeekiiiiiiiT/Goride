-- ============================================================================
-- BU-ENG-70 — C-HR 1.2 turbo books 2019-10 to 2022-08: the 4WD car and the manual gearbox they print
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (2 Dec 2026): the four JP C-HR 8NR-FTS books 828155ac (2019-10), 341d608c (2020-08),
--   eb14ab4b (2021-06), 7fa3dd90 (2022-08) hold about 34 waiting values each: "Roam does not know which engine"
--   (never re-matched since the engine was saved), "no 4WD version", and "covers none" for the manual figures.
--   Roam has NGX50 4WD only to 2019-09, the books are not linked to the NGX50 family, and the 2019-10 NGX10 is CVT only.
-- WHAT THE BOOKS PRINT: c-hr_201910 PDF p. 443 (and 202008 / 202106 p. 467, M10605_1_2208 p. 468) 型式 table:
--   NGX10 8NR-FTS FF and NGX50 4WD. p. 440: CVT fluid FE, FF 7.5 L / 4WD 7.4 L. p. 441: manual gear oil LV 2.4 L,
--   transfer and rear diff (4WD). p. 155: iMT (manual). The 2016-12 and 2018-05 books print no manual gearbox.
-- WHAT THIS DOES: links the 4 books to the NGX50 family too (as the 2017 / 2019 books already are);
--   NGX10 2019-10 → CVT / MT; adds NGX50 4WD CVT 2019-10 → 2023-09 (copied from the 2016 NGX50);
--   queues the five C-HR 1.2 turbo cars.
-- ============================================================================

begin;

do $do$
declare
  v_books uuid[] := array['828155ac-b94c-4c5a-a7b8-ae694469a76f','341d608c-8984-4a01-9d24-30750ddaa8b9',
                          'eb14ab4b-126a-459b-a321-2eb41b72ce6f','7fa3dd90-c39b-456d-8213-dd53a5160409']::uuid[];
  v_ngx50_fam uuid := 'b4918cef-1e72-40c3-b4a8-49070e5c57cd';
  v_ngx10 uuid := '945784c0-816d-44cf-9efb-7073d1e9ca3b';
  v_ngx50_old uuid := '3a167c66-346f-4122-a957-324a368e0822';
  v_new uuid := gen_random_uuid();
  v_cars uuid[];
  v_ev_mt text := 'Gearbox: c-hr_201910 PDF p. 441 (and 202008 / 202106 / M10605_1_2208 p. 465) prints manual gear oil LV 2.4 L; p. 155 iMT';
  v_ev_new text := 'Added from the C-HR books 2019-10 to 2022-08: 型式 table c-hr_201910 PDF p. 443 lists NGX50 8NR-FTS 4WD; p. 440 CVT fluid FE 4WD 7.4 L';
  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_70_chr%';
  if v_n > 0 then
    raise exception 'audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id = any(v_books) and m.platform_id = '8f6366ab-31e5-4ab7-a0dd-6732e2b11f88'
    and coalesce(array_length(m.extra_platform_ids, 1), 0) = 0;
  if v_n <> 4 then
    raise exception 'only % of the 4 books match what was read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id = v_ngx10 and c.merged_into_id is null and c.transmission = 'CVT' and c.production_start_year = 2019;
  if v_n <> 1 then
    raise exception 'the 2019-10 NGX10 is not as read on 2 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.chassis_code = 'NGX50' and c.merged_into_id is null;
  if v_n <> 1 then
    raise exception 'found % NGX50 cars, not the 1 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model = 'C-HR' and m.id = any(v_books) and r.status = 'active';
  if v_n <> 0 then
    raise exception '% value(s) approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- The 4 books: also the NGX50 family.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_70_chr_book_before', 'maintenance_manual', m.id::text, to_jsonb(m), null
  from public.maintenance_manual m where m.id = any(v_books);
  update public.maintenance_manual m set extra_platform_ids = array[v_ngx50_fam], updated_at = now()
   where m.id = any(v_books);
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_70_chr_book_set', 'maintenance_manual', m.id::text, null, to_jsonb(m)
  from public.maintenance_manual m where m.id = any(v_books);

  -- NGX10 2019-10: CVT / MT.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_70_chr_car_before', 'vehicle_catalog', c.id::text, to_jsonb(c), null
  from public.vehicle_catalog c where c.id = v_ngx10;
  update public.vehicle_catalog c
     set transmission = 'CVT / MT',
         market_evidence = coalesce(c.market_evidence || ' | ', '') || v_ev_mt, updated_at = now()
   where c.id = v_ngx10;

  -- NGX50 4WD 2019-10 → 2023-09.
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, generation_code, engine_code, engine_family_id, engine_displacement_l,
    fuel, fuel_type, fuel_category, powertrain, drivetrain, transmission, body_type, vehicle_class,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  )
  select v_new, c.make, c.model, c.chassis_code, c.generation_code, c.engine_code, c.engine_family_id, c.engine_displacement_l,
    c.fuel, c.fuel_type, c.fuel_category, 'ice', c.drivetrain, c.transmission, c.body_type, c.vehicle_class,
    2019, 10, 2023, 9,
    c.platform_id, c.market, 'manual', v_ev_new, now(), '828155ac-b94c-4c5a-a7b8-ae694469a76f',
    'manual', 'active', now(), now()
  from public.vehicle_catalog c where c.id = v_ngx50_old;

  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_ngx10, v_new) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, case when (v_row ->> 'id')::uuid = v_new then 'bu_eng_70_chr_car_created' else 'bu_eng_70_chr_car_set' end,
            'vehicle_catalog', v_row ->> 'id', null, v_row);
    if v_row ->> 'powertrain' is distinct from 'ice' or v_row ->> 'powertrain_status' is distinct from 'derived' then
      raise exception '% did not stay an ice car (% / %). Nothing changed.',
        v_row ->> 'chassis_code', v_row ->> 'powertrain', v_row ->> 'powertrain_status';
    end if;
  end loop;

  -- Every book must now cover both 2019-on cars.
  select count(*) into v_n from unnest(v_books) b cross join unnest(array[v_ngx10, v_new]) c
  where public.mm_manual_covers_car(b, c) is not null;
  if v_n <> 0 then
    raise exception '% book / car pair(s) still not covered. Nothing changed.', v_n;
  end if;

  -- Queue the five C-HR 1.2 turbo cars.
  select array_agg(c.id) into v_cars from public.vehicle_catalog c
  where c.make = 'Toyota' and c.model = 'C-HR' and c.engine_code = '8NR-FTS' and c.merged_into_id is null;
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select x, now(), 0, null from unnest(v_cars) x
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  get diagnostics v_n = row_count;
  if v_n <> 5 then
    raise exception 'queued % cars, not 5. Nothing changed.', v_n;
  end if;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_70_chr_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', v_n, 'reason', 'BU-ENG-70: C-HR 2019-on 4WD and manual gearbox from their books'));
  raise notice 'BU-ENG-70 C-HR: 4 books linked, 1 car set, 1 added, % queued.', v_n;
end
$do$;

commit;

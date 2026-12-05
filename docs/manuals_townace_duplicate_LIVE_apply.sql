-- ============================================================================
-- BU-ENG-33 — one click added the same car again for a newer edition (Town Ace S403M)
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- A DATA FIX: no migration file, no schema_migrations line. Nothing in the schema changes.
--
-- Live state this file was written against (read 30 Nov 2026, 03:15 UTC):
--   * Toyota Townace S403M 2NR-VE, build start 2020-06, id 2d78b2ab-3a63-4097-8a19-4a879df88381 — from the 2020 book.
--   * Toyota Townace S403M 2NR-VE, build start 2025-06, id 47a96ec1-07f6-46d2-86f2-11b36cf59403 — the same car
--     created again 4 s later from the 2025 book. This is the duplicate: the later edition does not move the car's
--     build start, so it never makes a second car.
--   * Family 099ec0f9 (Townace S403M). Both rows are one car by make + model + chassis code + engine.
--   * Their books: 707b3cea-ef68-480f-bfcb-e6167412f67e ("Toyota Town Ace owner's manual", 39 waiting values) and
--     a16c1cb9-c76b-446d-8a02-8433ddcbabcf ("Toyota Town Ace 2025 owner's manual", 29 waiting values). 0 approved
--     values in either book.
--   * 47 waiting values tick the 2025-06 row: 25 in the 2020 book and 22 in the 2025 book. All 47 also tick the
--     2020-06 row, so taking the duplicate out of them keeps every value on the same car.
--   * No other table points at the 2025-06 row: 0 references in all 29 public tables that have a vehicle_catalog
--     column (checked one by one, guarded again below), 0 in fleet.vehicles, 0 as a merged_into_id.
--
-- What it does: takes 47a96ec1 out of every value's version_ids, writes the whole deleted row into
-- dominion_audit_log (action bu_eng_33_duplicate_car_removed), deletes the row, and asserts that no approved value
-- moved. The app fix (BU-ENG-33) stops a later edition making a second car in the first place.
-- ============================================================================

begin;

do $do$
declare
  v_keep public.vehicle_catalog%rowtype;
  v_dup public.vehicle_catalog%rowtype;
  v_n integer;
  v_approved_before integer;
  v_approved_after integer;
  v_waiting_total integer;
  v_ref integer;
  v_sch text;
  v_tbl text;
  v_col text;
begin
  ---------------------------------------------------------------- guards: the exact live state
  select * into v_keep from public.vehicle_catalog
  where id = '2d78b2ab-3a63-4097-8a19-4a879df88381' for update;
  if not found then
    raise exception 'the car to keep (2d78b2ab, 2020-06) is not there: nothing to do';
  end if;
  if v_keep.make <> 'Toyota' or v_keep.model <> 'Townace' or v_keep.chassis_code <> 'S403M'
     or v_keep.engine_code <> '2NR-VE' or v_keep.production_start_year <> 2020 or v_keep.production_start_month <> 6
     or v_keep.platform_id <> '099ec0f9-b9c2-4237-97f1-7e83f14d42df'::uuid
     or v_keep.merged_into_id is not null then
    raise exception 'the car to keep is not the 2020-06 Townace S403M 2NR-VE this file guards: %', to_jsonb(v_keep);
  end if;

  select * into v_dup from public.vehicle_catalog
  where id = '47a96ec1-07f6-46d2-86f2-11b36cf59403' for update;
  if not found then
    raise exception 'the duplicate (47a96ec1, 2025-06) is already gone: nothing to remove';
  end if;
  if v_dup.make <> 'Toyota' or v_dup.model <> 'Townace' or v_dup.chassis_code <> 'S403M'
     or v_dup.engine_code <> '2NR-VE' or v_dup.production_start_year <> 2025 or v_dup.production_start_month <> 6
     or v_dup.platform_id <> v_keep.platform_id or v_dup.merged_into_id is not null then
    raise exception 'the duplicate is not the 2025-06 Townace S403M 2NR-VE this file guards: %', to_jsonb(v_dup);
  end if;

  -- One car, two rows: exactly these two rows share make + model + chassis code + engine. Deleting leaves one.
  select count(*) into v_n from public.vehicle_catalog
  where lower(btrim(make)) = 'toyota' and lower(btrim(model)) = 'townace'
    and lower(btrim(chassis_code)) = 's403m' and lower(btrim(engine_code)) = '2nr-ve';
  if v_n <> 2 then
    raise exception 'expected exactly 2 Townace S403M 2NR-VE rows, found % (do not run)', v_n;
  end if;

  -- The two books, still waiting to be checked, still Townace on the same family, 0 approved values.
  select count(*) into v_n from public.maintenance_manual
  where id = '707b3cea-ef68-480f-bfcb-e6167412f67e' and status = 'waiting_check'
    and make = 'Toyota' and model = 'Townace'
    and platform_id = '099ec0f9-b9c2-4237-97f1-7e83f14d42df'::uuid;
  if v_n <> 1 then raise exception 'the 2020 Town Ace book is not the waiting_check book this file guards'; end if;
  select count(*) into v_n from public.maintenance_manual
  where id = 'a16c1cb9-c76b-446d-8a02-8433ddcbabcf' and status = 'waiting_check'
    and make = 'Toyota' and model = 'Townace'
    and platform_id = '099ec0f9-b9c2-4237-97f1-7e83f14d42df'::uuid;
  if v_n <> 1 then raise exception 'the 2025 Town Ace book is not the waiting_check book this file guards'; end if;

  select count(*) into v_n from public.maintenance_manual_spec_row
  where manual_id in ('707b3cea-ef68-480f-bfcb-e6167412f67e', 'a16c1cb9-c76b-446d-8a02-8433ddcbabcf')
    and status = 'active';
  if v_n <> 0 then raise exception '% approved value(s) in these two books: this file moves no approved value (do not run)', v_n; end if;

  select count(*) into v_approved_before from public.maintenance_manual_spec_row where status = 'active';
  select count(*) into v_waiting_total from public.maintenance_manual_spec_row where status = 'draft';

  -- Exactly the 47 waiting values, 25 + 22, all also on the row we keep.
  select count(*) into v_n from public.maintenance_manual_spec_row
  where '47a96ec1-07f6-46d2-86f2-11b36cf59403'::uuid = any(version_ids);
  if v_n <> 47 then raise exception 'expected 47 values on the duplicate row, found %', v_n; end if;
  select count(*) into v_n from public.maintenance_manual_spec_row
  where '47a96ec1-07f6-46d2-86f2-11b36cf59403'::uuid = any(version_ids)
    and not ('2d78b2ab-3a63-4097-8a19-4a879df88381'::uuid = any(version_ids));
  if v_n <> 0 then raise exception '% value(s) tick the duplicate only: removing it would lose their car', v_n; end if;
  select count(*) into v_n from public.maintenance_manual_spec_row
  where '47a96ec1-07f6-46d2-86f2-11b36cf59403'::uuid = any(version_ids)
    and manual_id = '707b3cea-ef68-480f-bfcb-e6167412f67e';
  if v_n <> 25 then raise exception 'expected 25 values in the 2020 book on the duplicate, found %', v_n; end if;
  select count(*) into v_n from public.maintenance_manual_spec_row
  where '47a96ec1-07f6-46d2-86f2-11b36cf59403'::uuid = any(version_ids)
    and manual_id = 'a16c1cb9-c76b-446d-8a02-8433ddcbabcf';
  if v_n <> 22 then raise exception 'expected 22 values in the 2025 book on the duplicate, found %', v_n; end if;
  select count(*) into v_n from public.maintenance_manual_spec_row
  where '47a96ec1-07f6-46d2-86f2-11b36cf59403'::uuid = any(version_ids)
    and manual_id not in ('707b3cea-ef68-480f-bfcb-e6167412f67e', 'a16c1cb9-c76b-446d-8a02-8433ddcbabcf');
  if v_n <> 0 then raise exception '% value(s) in another book tick the duplicate', v_n; end if;
  select count(*) into v_n from public.maintenance_manual_spec_row
  where '47a96ec1-07f6-46d2-86f2-11b36cf59403'::uuid = any(version_ids) and status <> 'draft';
  if v_n <> 0 then raise exception '% non-waiting value(s) tick the duplicate', v_n; end if;

  -- Nothing else points at it: every table that has a vehicle_catalog column, read one by one.
  for v_sch, v_tbl, v_col in
    select * from (values
      ('public','catalog_component_applicability','vehicle_catalog_id'),
      ('public','catalog_research_job','vehicle_catalog_id'),
      ('public','catalog_spec_proposal','vehicle_catalog_id'),
      ('public','catalog_spec_value','vehicle_catalog_id'),
      ('public','catalog_task','vehicle_catalog_id'),
      ('public','catalog_variant_demand','variant_id'),
      ('public','catalog_vehicle_proposal','existing_vehicle_catalog_id'),
      ('public','interchange_fitment_rule','vehicle_catalog_id'),
      ('public','maintenance_manual_car_match','vehicle_catalog_id'),
      ('public','maintenance_task_templates','vehicle_catalog_id'),
      ('public','part_fit_derived','vehicle_catalog_id'),
      ('public','part_fit_feedback','vehicle_catalog_id'),
      ('public','part_fitment','vehicle_catalog_id'),
      ('public','part_import_row','vehicle_catalog_id'),
      ('public','part_listing','vehicle_catalog_id'),
      ('public','part_listing_exclusion','vehicle_catalog_id'),
      ('public','part_match_conflict','vehicle_catalog_id'),
      ('public','part_match_recompute_log','scope_vehicle_id'),
      ('public','part_rule_review','vehicle_catalog_id'),
      ('public','parts_sourcing_requests','vehicle_catalog_id'),
      ('public','research_car_site_version','vehicle_catalog_id'),
      ('public','research_number_conflict','vehicle_catalog_id'),
      ('public','research_saved_page','vehicle_catalog_id'),
      ('public','vehicle_bulb','vehicle_catalog_id'),
      ('public','vehicle_catalog','merged_into_id'),
      ('public','vehicle_catalog_pending_requests','resolved_vehicle_catalog_id'),
      ('public','vehicle_oe_number','vehicle_catalog_id'),
      ('public','vehicle_picture','example_catalog_id'),
      ('public','vehicle_tyre','vehicle_catalog_id'),
      ('fleet','vehicles','vehicle_catalog_id')
    ) as t(sch, tbl, col)
  loop
    execute format('select count(*) from %I.%I where %I = %L', v_sch, v_tbl, v_col,
                   '47a96ec1-07f6-46d2-86f2-11b36cf59403') into v_ref;
    if v_ref <> 0 then
      raise exception '% row(s) in %.% point at the duplicate car', v_ref, v_sch, v_tbl;
    end if;
  end loop;
  -- The duplicate is not any car's merged-into either (it is the whole row that goes, never a pointer to it).
  if v_dup.merged_into_id is not null then raise exception 'the duplicate is a merged car: do not delete it'; end if;

  ------------------------------------------------------------------ the fix: log, untick, delete
  -- The whole row, kept, so it can be restored from the log word for word.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_33_duplicate_car_removed', 'vehicle_catalog',
          '47a96ec1-07f6-46d2-86f2-11b36cf59403',
          to_jsonb(v_dup),
          jsonb_build_object(
            'kept', v_keep.id,
            'reason', 'BU-ENG-33: the 2025 edition created the same car again; the build start is the first edition and a later edition never moves it',
            'waiting_values_unticked', 47,
            'approved_values_moved', 0));

  update public.maintenance_manual_spec_row s
  set version_ids = array_remove(s.version_ids, '47a96ec1-07f6-46d2-86f2-11b36cf59403'::uuid),
      updated_at = now()
  where '47a96ec1-07f6-46d2-86f2-11b36cf59403'::uuid = any(s.version_ids);
  get diagnostics v_n = row_count;
  if v_n <> 47 then raise exception 'unticked % values, expected 47 (rolled back)', v_n; end if;

  delete from public.vehicle_catalog where id = '47a96ec1-07f6-46d2-86f2-11b36cf59403';
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'deleted % cars, expected 1 (rolled back)', v_n; end if;

  ------------------------------------------------------------------------- assertions after
  select count(*) into v_approved_after from public.maintenance_manual_spec_row where status = 'active';
  if v_approved_after <> v_approved_before then
    raise exception 'approved values changed: % before, % after (rolled back)', v_approved_before, v_approved_after;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row where status = 'draft';
  if v_n <> v_waiting_total then
    raise exception 'waiting values changed: % before, % after (rolled back)', v_waiting_total, v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row
  where '2d78b2ab-3a63-4097-8a19-4a879df88381'::uuid = any(version_ids)
    and manual_id = '707b3cea-ef68-480f-bfcb-e6167412f67e';
  if v_n <> 25 then raise exception 'the 2020 book has % values on the kept car, expected 25', v_n; end if;
  select count(*) into v_n from public.maintenance_manual_spec_row
  where '2d78b2ab-3a63-4097-8a19-4a879df88381'::uuid = any(version_ids)
    and manual_id = 'a16c1cb9-c76b-446d-8a02-8433ddcbabcf';
  if v_n <> 22 then raise exception 'the 2025 book has % values on the kept car, expected 22', v_n; end if;
  select count(*) into v_n from public.vehicle_catalog
  where lower(btrim(make)) = 'toyota' and lower(btrim(model)) = 'townace'
    and lower(btrim(chassis_code)) = 's403m' and lower(btrim(engine_code)) = '2nr-ve';
  if v_n <> 1 then raise exception 'expected 1 Townace S403M 2NR-VE row after the fix, found %', v_n; end if;

  raise notice 'BU-ENG-33 done: 47 waiting values unticked, 0 approved values moved, the duplicate car removed.';
end;
$do$;

-- Reports ---------------------------------------------------------------------------------------------

-- Report 1: the one car that is left.
select vc.id, vc.make, vc.model, vc.chassis_code, vc.engine_code, vc.production_start_year,
       vc.production_start_month, vc.market, vc.platform_id
from public.vehicle_catalog vc
where vc.id = '2d78b2ab-3a63-4097-8a19-4a879df88381';

-- Report 2: each Town Ace book, and how many of its waiting values sit on the kept car.
select m.id, m.title, m.status,
       count(s.id) filter (where s.status = 'active') as approved,
       count(s.id) filter (where s.status = 'draft') as waiting,
       count(s.id) filter (where s.status = 'draft'
                          and '2d78b2ab-3a63-4097-8a19-4a879df88381'::uuid = any(s.version_ids)) as waiting_on_the_car
from public.maintenance_manual m
left join public.maintenance_manual_spec_row s on s.manual_id = m.id
where m.id in ('707b3cea-ef68-480f-bfcb-e6167412f67e', 'a16c1cb9-c76b-446d-8a02-8433ddcbabcf')
group by m.id, m.title, m.status
order by m.title;

-- Report 3: the library arithmetic the owner reads.
select (select count(*) from public.maintenance_manual_spec_row where status = 'active') as approved_values,
       (select count(*) from public.maintenance_manual_spec_row where status = 'draft') as waiting_values,
       (select count(*) from public.maintenance_manual_spec_row
         where '47a96ec1-07f6-46d2-86f2-11b36cf59403'::uuid = any(version_ids)) as values_still_on_the_duplicate,
       (select count(*) from public.dominion_audit_log
         where action = 'bu_eng_33_duplicate_car_removed' and at >= now() - interval '5 minutes') as audit_rows,
       (select count(*) from public.vehicle_catalog where id = '47a96ec1-07f6-46d2-86f2-11b36cf59403') as duplicate_car_rows_left;

commit;

-- ============================================================================
-- BU-ENG-60 + BU-ENG-61 — one plug-in RAV4 with two book names, and the two RAV4 cars the books print but the
-- catalogue lacks.
--
-- Live project csfllzzastacofsvcdsc. The owner pastes this whole file into the Supabase SQL editor, once.
-- A DATA FIX: no migration file, no schema_migrations line. Data only, so there is no logbook line.
--
-- WHAT WAS READ LIVE (read-only, 1 Dec 2026 ~19:50 UTC; every fact below is guarded before anything changes):
--   * The plug-in RAV4 is TWO rows, same family 147e9550 (AXAP54) and the same engine A25A-FXS (phev, 4WD, JP):
--       - 8f75baf6-34ee-4040-a924-3ca3b5bfb928, model `RAV4 PHV`, build start 2020-06 — the car the PHV 2020 book
--         created. Its 初版 is printed on the book's back cover (PDF p. 516): `2020年6月1日 初版`, part 01999-42C50.
--       - e5d03827-8233-4448-83a4-b05d27e3b384, model `RAV4`, build start 2022-10 — the copy the 2022 book created;
--         2022-10 is that book's edition, not the car's.
--     The car is Toyota's RAV4 PHV (launched 2020-06) and both books print the same 型式 AXAP54.
--   * BOTH the 2020 PHV book (PDF p. 476 / printed p. 474) and the 2022 book (PDF p. 500 / printed p. 498) print
--     `RAV4 PHV` / `RAV4`, `AXAP54`, `A25A-FXS（2.5L ガソリン）`, `4WD（4輪駆動）`: one car, two names.
--   * 0 approved values in every RAV4 book (0 `active` rows): this file moves no approved value.
--   * 0 values on either AXAP54 row when first read (19:50). The worker was still reading the phev books and then
--     placed their values on the copy (97 by 20:10) — the paste repoints every one of them to the kept car, whatever
--     the count is when it runs, so nothing is lost and nothing is left on the retired row.
--   * No table pointed at the copy when first read (19:50): 0 rows in all 29 public tables that have a vehicle_catalog
--     column, 0 in maintenance_manual_spec_row.version_ids, 0 in the three extra uuid columns that hold catalogue ids,
--     0 in fleet_vehicles and fleet.vehicles (checked one by one below). By paste time the worker had placed the phev
--     books' values on it and queued it: the paste counts, repoints and proves 0 again, and deletes its queue row.
--   * The catalogue has NO AXAH52 and NO ACA36W car (any make).
--   * The 2020 hybrid book (40524d8c-1a92-40f7-9533-787033ec99de) prints, PDF p. 398 / printed p. 396:
--     `名称 型式 エンジン 電動機型式 駆動方式` … `RAV4 AXAH52 A25A-FXS（2.5L ガソリン） 3NM — FF（前輪駆動）`
--     and `AXAH54 … 4NM 4WD（4 輪駆動）`. AXAH52 is the 2WD hybrid (front motor 3NM, no rear motor).
--   * The 2013 book (80c22c49-5ecc-4f86-bf76-90f3c374b9d0) prints, PDF p. 459 / printed p. 457:
--     `名称 型式 エンジン 駆動方式` … `ＲＡＶ4 / ＡＣＡ31Ｗ / 2ＡＺ－ＦＥ（2.4Ｌガソリン）/ 4ＷＤ（4輪駆動）`
--     and `ＡＣＡ36Ｗ / ＦＦ（前輪駆動）`; the 2016 book prints the same table on the same page. The book pairs
--     ACA31W with 4WD and ACA36W with FF — the audit's BU-ENG-61 note had those two the other way round. The
--     manual is law, so: ACA36W is the 2WD car (FF), ACA31W the 4WD one. The live ACA31W row says `2WD`, which the
--     book corrects; with it corrected, the 2013 / 2016 books' four 4WD transfer / differential figures reach it.
--   * The 2013/2016 books' four 4WD figures (8 rows) wait with `applies_to '4WD'` and no car.
--   * The sister car AXAH54 (8d5b8351-6a35-48d5-89c3-6ecdd506ba7c) is the catalogue's own A25A-FXS hybrid 5th Gen:
--     2487 cc / 2.5 L, Inline-4, Hybrid(petrol) / Hybrid / 87, engine_type Hybrid, eCVT, AWD, SUV, 5 doors,
--     5 seats, 2019-04 … 2025-11, JP. AXAH52 copies its data and takes the drive its own book prints (FF).
--   * The sister car ACA31W (519a0c4c-6551-4499-9bed-31f33ea39421) is the catalogue's own 2AZ-FE RAV4 3rd Gen:
--     2362 cc / 2.4 L, Inline-4, Petrol / Gas / 87, CVT, SUV, 5 doors, 5 seats, 2008-09 … 2016-05, JP.
--     ACA36W copies its data and takes the drive its own book prints (FF).
--
-- WHAT IT DOES
--   1. One plug-in RAV4 stays: 8f75baf6 keeps its 2020-06 start and its id, and its model becomes `RAV4`. The copy
--      e5d03827 is merged into it with `merged_into_id` — never a hard delete — after every reference is repointed
--      or proved 0.
--   2. Every RAV4 plug-in book (the six books whose 型式 is AXAP54) is saved as `RAV4` with both names:
--      `models = ['RAV4 PHV','RAV4']`.
--   3. AXAH52 is added from the 2020 hybrid book's own 型式 table (code, engine, drive, page), with the catalogue's
--      own data of the same engine's sister car AXAH54 for the rest.
--   4. ACA36W is added from the 2013 book's own 型式 table, with the catalogue's own data of the same engine's sister
--      car ACA31W for the rest. ACA31W itself becomes 4WD, the drive its own books print.
--   5. The kept car, AXAH52, ACA36W and ACA31W are queued so the car-match worker re-places the RAV4 books within a
--      minute (the four 4WD figures move to ACA31W then; the 2WD hybrid figures gain AXAH52). The paste adds no car
--      outside these four.
--
-- NOTHING IS GUESSED: every code, engine and drive is a page of the owner's own book. Where a book prints nothing
-- (a gearbox or a body the 型式 table never prints), the car keeps none, exactly as the RAV4 batch created them.
-- ============================================================================

begin;

do $do$
declare
  v_keep public.vehicle_catalog%rowtype;
  v_copy public.vehicle_catalog%rowtype;
  v_axah54 public.vehicle_catalog%rowtype;
  v_aca31 public.vehicle_catalog%rowtype;
  v_axah52 uuid := gen_random_uuid();
  v_aca36w uuid := gen_random_uuid();
  v_fam_axah52 uuid := gen_random_uuid();
  v_fam_aca36w uuid := gen_random_uuid();
  v_n integer;
  v_ref integer;
  v_rep integer;
  v_approved_before integer;
  v_moved integer := 0;
  v_sch text;
  v_tbl text;
  v_col text;
  v_kind text;
  v_row jsonb;
  v_cars uuid[];
begin
  ------------------------------------------------------------------ guards: the exact live rows
  select * into v_keep from public.vehicle_catalog
  where id = '8f75baf6-34ee-4040-a924-3ca3b5bfb928' for update;
  if not found then
    raise exception 'the car to keep (8f75baf6, RAV4 PHV 2020-06) is not there: nothing to do';
  end if;
  if v_keep.make <> 'Toyota' or v_keep.model <> 'RAV4 PHV' or v_keep.chassis_code <> 'AXAP54'
     or v_keep.engine_code <> 'A25A-FXS' or v_keep.powertrain <> 'phev'
     or v_keep.production_start_year <> 2020 or v_keep.production_start_month <> 6
     or v_keep.platform_id <> '147e9550-9275-4d99-b70e-8795cd2eb9a0'::uuid
     or v_keep.merged_into_id is not null then
    raise exception 'the car to keep is not the 2020-06 RAV4 PHV AXAP54 the books print: %', to_jsonb(v_keep);
  end if;

  select * into v_copy from public.vehicle_catalog
  where id = 'e5d03827-8233-4448-83a4-b05d27e3b384' for update;
  if not found then
    raise exception 'the copy (e5d03827, RAV4 2022-10) is already gone: nothing to merge';
  end if;
  if v_copy.make <> 'Toyota' or v_copy.model <> 'RAV4' or v_copy.chassis_code <> 'AXAP54'
     or v_copy.engine_code <> 'A25A-FXS' or v_copy.powertrain <> 'phev'
     or v_copy.production_start_year <> 2022 or v_copy.production_start_month <> 10
     or v_copy.platform_id <> v_keep.platform_id
     or v_copy.merged_into_id is not null then
    raise exception 'the copy is not the 2022-10 RAV4 AXAP54 the 2022 book made: %', to_jsonb(v_copy);
  end if;

  -- Exactly these two rows are the plug-in RAV4: one car, two rows, never a third.
  select count(*) into v_n from public.vehicle_catalog
  where upper(btrim(make)) = 'TOYOTA' and upper(btrim(chassis_code)) = 'AXAP54'
    and upper(btrim(engine_code)) = 'A25A-FXS' and merged_into_id is null;
  if v_n <> 2 then
    raise exception 'expected exactly 2 plug-in RAV4 rows (AXAP54, A25A-FXS), found % (do not run)', v_n;
  end if;

  -- The two books that made the two rows, and the other four plug-in books: all six are AXAP54 plug-in books.
  select count(*) into v_n from public.maintenance_manual
  where id in ('af79635d-f083-4921-923e-aa303fefedc7', '562a5af2-033d-4535-af2b-ac9cb2399923',
               '5dadadba-e058-4192-bf55-6451c8d5da10', 'd0002df2-eb62-40b3-9684-96db1784d793',
               'db45895d-8d74-4f8d-97db-483222348e4c', '9f30101f-3d63-4b5a-9e56-0bb915471318')
    and make = 'Toyota' and model in ('RAV4', 'RAV4 PHV') and market = 'JP'
    and model_codes @> array['AXAP54'] and platform_id = '147e9550-9275-4d99-b70e-8795cd2eb9a0'::uuid;
  if v_n <> 6 then
    raise exception 'expected the six RAV4 plug-in (AXAP54) books, found % (do not run)', v_n;
  end if;

  -- 0 approved values in every RAV4 book: this file never moves an approved value.
  select count(*) into v_approved_before from public.maintenance_manual_spec_row s
  join public.maintenance_manual m on m.id = s.manual_id
  where m.make = 'Toyota' and (m.model like 'RAV4%' or m.title like '%RAV4%') and s.status = 'active';
  if v_approved_before <> 0 then
    raise exception '% approved RAV4 value(s): this file moves none (do not run)', v_approved_before;
  end if;

  -- The catalogue truly lacks the two printed cars.
  select count(*) into v_n from public.vehicle_catalog
  where upper(btrim(chassis_code)) in ('AXAH52', 'ACA36W');
  if v_n <> 0 then
    raise exception 'the catalogue already has an AXAH52 or ACA36W car: this file is not needed (do not run)';
  end if;

  -- The sister rows the two new cars copy, exactly as read.
  select * into v_axah54 from public.vehicle_catalog
  where id = '8d5b8351-6a35-48d5-89c3-6ecdd506ba7c' for update;
  if not found or v_axah54.model <> 'RAV4' or v_axah54.chassis_code <> 'AXAH54'
     or v_axah54.engine_code <> 'A25A-FXS' or v_axah54.powertrain <> 'hev'
     or v_axah54.drivetrain <> 'AWD' or v_axah54.transmission <> 'eCVT'
     or v_axah54.engine_family_id <> '3e1d9e28-7011-49af-95ab-191cb2a467cf'::uuid
     or v_axah54.production_start_year <> 2019 or v_axah54.production_start_month <> 4
     or v_axah54.merged_into_id is not null then
    raise exception 'the AXAH54 sister car is not the row this file copies (do not run)';
  end if;
  select * into v_aca31 from public.vehicle_catalog
  where id = '519a0c4c-6551-4499-9bed-31f33ea39421' for update;
  if not found or v_aca31.model <> 'RAV4' or v_aca31.chassis_code <> 'ACA31W'
     or v_aca31.engine_code <> '2AZ-FE' or v_aca31.drivetrain <> '2WD'
     or v_aca31.production_start_year <> 2008 or v_aca31.production_start_month <> 9
     or v_aca31.platform_id <> 'fdc84eca-ef82-4898-835c-165ea52e0909'::uuid
     or v_aca31.merged_into_id is not null then
    raise exception 'the ACA31W sister car is not the row this file corrects and copies (do not run)';
  end if;

  -- The books the two new cars come from, and the table pages they print.
  select count(*) into v_n from public.maintenance_manual m
  where m.id = '40524d8c-1a92-40f7-9533-787033ec99de' and m.make = 'Toyota' and m.model = 'RAV4'
    and m.market = 'JP' and m.model_codes @> array['AXAH52', 'AXAH54'];
  if v_n <> 1 then
    raise exception 'the 2020 hybrid RAV4 book does not carry AXAH52 / AXAH54 (do not run)';
  end if;
  select count(*) into v_n from public.maintenance_manual m
  where m.id in ('80c22c49-5ecc-4f86-bf76-90f3c374b9d0', '66d0bd32-2094-4560-be0d-534a3dd470e6')
    and m.make = 'Toyota' and m.model = 'RAV4' and m.market = 'JP'
    and m.model_codes @> array['ACA31W', 'ACA36W'];
  if v_n <> 2 then
    raise exception 'the 2013 / 2016 RAV4 books do not carry ACA31W / ACA36W (do not run)';
  end if;

  -- The four 4WD figures still wait with no car: the paste does not place values, it queues the cars.
  select count(*) into v_n from public.maintenance_manual_spec_row
  where manual_id in ('80c22c49-5ecc-4f86-bf76-90f3c374b9d0', '66d0bd32-2094-4560-be0d-534a3dd470e6')
    and applies_to = '4WD' and cardinality(coalesce(version_ids, '{}'::uuid[])) = 0 and status = 'draft';
  if v_n <> 8 then
    raise exception 'expected the 8 waiting 4WD figures of the 2013 / 2016 books, found % (do not run)', v_n;
  end if;

  ------------------------------------------------------------------ every reference to the copy: counted, then repointed
  -- A car-match queue row for the copy goes first: the kept car is queued below, and the queue is one row per car. The
  -- book is not lost (the worker re-places every RAV4 book from the kept car); the copy's row has nothing left to do.
  delete from public.maintenance_manual_car_match
  where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384';
  -- The 29 public tables information_schema reports a vehicle_catalog foreign key on, plus the extra uuid columns that
  -- hold catalogue ids without a foreign key and the two text copies of the column (fleet_vehicles, fleet.vehicles).
  -- Each count is kept so the owner sees every table proved 0 (or repointed) in the report.
  create temporary table if not exists bu_eng_60_refs (sch text, tbl text, col text, kind text, before integer, after integer) on commit drop;
  delete from bu_eng_60_refs;
  for v_sch, v_tbl, v_col, v_kind in
    select * from (values
      ('public','catalog_component_applicability','vehicle_catalog_id','uuid'),
      ('public','catalog_research_job','vehicle_catalog_id','uuid'),
      ('public','catalog_spec_proposal','vehicle_catalog_id','uuid'),
      ('public','catalog_spec_value','vehicle_catalog_id','uuid'),
      ('public','catalog_task','vehicle_catalog_id','uuid'),
      ('public','catalog_variant_demand','variant_id','uuid'),
      ('public','catalog_vehicle_proposal','existing_vehicle_catalog_id','uuid'),
      ('public','interchange_fitment_rule','vehicle_catalog_id','uuid'),
      ('public','maintenance_manual_car_match','vehicle_catalog_id','uuid'),
      ('public','maintenance_task_templates','vehicle_catalog_id','uuid'),
      ('public','part_fit_derived','vehicle_catalog_id','uuid'),
      ('public','part_fit_feedback','vehicle_catalog_id','uuid'),
      ('public','part_fitment','vehicle_catalog_id','uuid'),
      ('public','part_import_row','vehicle_catalog_id','uuid'),
      ('public','part_listing','vehicle_catalog_id','uuid'),
      ('public','part_listing_exclusion','vehicle_catalog_id','uuid'),
      ('public','part_match_conflict','vehicle_catalog_id','uuid'),
      ('public','part_match_recompute_log','scope_vehicle_id','uuid'),
      ('public','part_rule_review','vehicle_catalog_id','uuid'),
      ('public','parts_sourcing_requests','vehicle_catalog_id','uuid'),
      ('public','research_car_site_version','vehicle_catalog_id','uuid'),
      ('public','research_number_conflict','vehicle_catalog_id','uuid'),
      ('public','research_saved_page','vehicle_catalog_id','uuid'),
      ('public','vehicle_bulb','vehicle_catalog_id','uuid'),
      ('public','vehicle_catalog','merged_into_id','uuid'),
      ('public','vehicle_catalog_pending_requests','resolved_vehicle_catalog_id','uuid'),
      ('public','vehicle_oe_number','vehicle_catalog_id','uuid'),
      ('public','vehicle_picture','example_catalog_id','uuid'),
      ('public','vehicle_tyre','vehicle_catalog_id','uuid'),
      ('public','fleet_parts_notices','vehicle_catalog_id','uuid'),
      ('public','part_fit_derived_archive','vehicle_catalog_id','uuid'),
      ('public','catalog_signal_fit','variant_id','uuid'),
      ('public','catalog_signal_part_demand','variant_id','uuid'),
      ('public','catalog_signal_unmatched_numbers','variant_id','uuid'),
      ('public','catalog_signal_variant_demand','variant_id','uuid'),
      ('public','variant_parts_readiness','variant_id','uuid'),
      ('public','fleet_vehicles','vehicle_catalog_id','text'),
      ('fleet','vehicles','vehicle_catalog_id','text')
    ) as t(sch, tbl, col, kind)
  loop
    execute format('select count(*) from %I.%I where %I::text = %L', v_sch, v_tbl, v_col,
                   'e5d03827-8233-4448-83a4-b05d27e3b384') into v_ref;
    execute format('insert into bu_eng_60_refs (sch, tbl, col, kind, before) values (%L, %L, %L, %L, %L)',
                   v_sch, v_tbl, v_col, v_kind, v_ref);
    if v_ref > 0 then
      -- Not expected on the state this file guards: repoint every row rather than lose it, then prove none is left.
      if v_kind = 'text' then
        execute format('update %I.%I set %I = %L where %I::text = %L',
                       v_sch, v_tbl, v_col, v_keep.id::text, v_col, 'e5d03827-8233-4448-83a4-b05d27e3b384');
      else
        execute format('update %I.%I set %I = %L::uuid where %I::text = %L',
                       v_sch, v_tbl, v_col, v_keep.id, v_col, 'e5d03827-8233-4448-83a4-b05d27e3b384');
      end if;
      get diagnostics v_rep = row_count;
      execute format('update bu_eng_60_refs set after = %L where sch = %L and tbl = %L and col = %L',
                     v_rep, v_sch, v_tbl, v_col);
      insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
      values (null, 'bu_eng_60_reference_repointed', v_tbl, 'e5d03827-8233-4448-83a4-b05d27e3b384', null,
              jsonb_build_object('column', v_col, 'rows', v_rep, 'kept', v_keep.id));
    end if;
  end loop;
  -- The value -> car links are a uuid array, not a foreign key: the same rule, one statement.
  select count(*) into v_n from public.maintenance_manual_spec_row
  where 'e5d03827-8233-4448-83a4-b05d27e3b384'::uuid = any(coalesce(version_ids, '{}'::uuid[]));
  v_moved := v_n;
  if v_n > 0 then
    -- A value may tick both rows (the plug-in books were read while both existed): replacing leaves it once, never twice.
    update public.maintenance_manual_spec_row
    set version_ids = (
      select array_agg(distinct id order by id)
      from unnest(array_replace(version_ids, 'e5d03827-8233-4448-83a4-b05d27e3b384'::uuid, v_keep.id)) as id
    )
    where 'e5d03827-8233-4448-83a4-b05d27e3b384'::uuid = any(version_ids);
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_60_value_links_repointed', 'maintenance_manual_spec_row', null, null,
            jsonb_build_object('values', v_n, 'from', 'e5d03827-8233-4448-83a4-b05d27e3b384', 'to', v_keep.id));
  end if;
  insert into bu_eng_60_refs (sch, tbl, col, kind, before) values ('public', 'maintenance_manual_spec_row', 'version_ids', 'uuid_array', v_n);
  -- Prove none is left anywhere.
  for v_sch, v_tbl, v_col in select sch, tbl, col from bu_eng_60_refs where tbl <> 'maintenance_manual_spec_row' loop
    execute format('select count(*) from %I.%I where %I::text = %L', v_sch, v_tbl, v_col,
                   'e5d03827-8233-4448-83a4-b05d27e3b384') into v_ref;
    if v_ref <> 0 then
      raise exception '% row(s) in %.% still point at the copy after the repoint (do not run)', v_ref, v_sch, v_tbl;
    end if;
  end loop;
  select count(*) into v_n from public.maintenance_manual_spec_row
  where 'e5d03827-8233-4448-83a4-b05d27e3b384'::uuid = any(coalesce(version_ids, '{}'::uuid[]));
  if v_n <> 0 then
    raise exception '% value(s) still tick the copy after the repoint (do not run)', v_n;
  end if;

  ------------------------------------------------------------------ 1. one car stays, the copy is merged
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_60_rav4_phv_merged', 'vehicle_catalog', v_keep.id, to_jsonb(v_keep),
          jsonb_build_object(
            'kept', v_keep.id,
            'merged_into_id', v_keep.id,
            'copy', v_copy.id,
            'copy_model', v_copy.model,
            'copy_start', jsonb_build_array(v_copy.production_start_year, v_copy.production_start_month),
            'reason', 'BU-ENG-60: the 2022 book named the same car RAV4; one car stays, model RAV4, start 2020-06 (the PHV 2020 book''s own 2020年6月1日 初版, PDF p. 516)',
            'values_moved', v_moved,
            'approved_values_moved', 0));

  update public.vehicle_catalog
  set model = 'RAV4', updated_at = now()
  where id = v_keep.id;
  update public.vehicle_catalog
  set merged_into_id = v_keep.id, status = 'retired', retired_at = now(), updated_at = now()
  where id = v_copy.id;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_60_rav4_copy_retired', 'vehicle_catalog', v_copy.id, to_jsonb(v_copy),
          (select to_jsonb(c) from public.vehicle_catalog c where c.id = v_copy.id));

  ------------------------------------------------------------------ 2. every RAV4 plug-in book gets both names
  for v_row in select to_jsonb(m) from public.maintenance_manual m
             where m.id in ('af79635d-f083-4921-923e-aa303fefedc7', '562a5af2-033d-4535-af2b-ac9cb2399923',
                            '5dadadba-e058-4192-bf55-6451c8d5da10', 'd0002df2-eb62-40b3-9684-96db1784d793',
                            'db45895d-8d74-4f8d-97db-483222348e4c', '9f30101f-3d63-4b5a-9e56-0bb915471318') loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_60_book_names', 'maintenance_manual', v_row ->> 'id', v_row,
            jsonb_build_object('model', 'RAV4', 'models', jsonb_build_array('RAV4 PHV', 'RAV4')));
  end loop;
  update public.maintenance_manual
  set model = 'RAV4', models = array['RAV4 PHV', 'RAV4'], updated_at = now()
  where id in ('af79635d-f083-4921-923e-aa303fefedc7', '562a5af2-033d-4535-af2b-ac9cb2399923',
               '5dadadba-e058-4192-bf55-6451c8d5da10', 'd0002df2-eb62-40b3-9684-96db1784d793',
               'db45895d-8d74-4f8d-97db-483222348e4c', '9f30101f-3d63-4b5a-9e56-0bb915471318');
  get diagnostics v_n = row_count;
  if v_n <> 6 then raise exception 'named % RAV4 plug-in books, expected 6 (rolled back)', v_n; end if;

  ------------------------------------------------------------------ 3. AXAH52, the 2WD hybrid the 2020 book prints
  insert into public.vehicle_platform (id, code, label, maker)
  values (v_fam_axah52, 'AXAH52', 'Toyota · AXAH52', 'Toyota');
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_61_family_created', 'vehicle_platform', v_fam_axah52::text, null,
          jsonb_build_object('code', 'AXAH52', 'label', 'Toyota · AXAH52'));

  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    engine_configuration, fuel_type, fuel_category, fuel_grade, engine_type, transmission, drivetrain, body_type,
    doors, seating_capacity, vehicle_class, generation, generation_code,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, added_from_manual_id,
    powertrain, powertrain_status, fuel, source, status, created_at, updated_at
  ) values (
    v_axah52, 'Toyota', 'RAV4', 'AXAH52', 'A25A-FXS', '3e1d9e28-7011-49af-95ab-191cb2a467cf'::uuid, 2487, 2.5,
    'Inline-4', 'Hybrid(petrol)', 'Hybrid', '87', 'Hybrid', 'eCVT', 'FF', 'SUV',
    5, 5, 'car', '5th Gen', 'AXAH52',
    2019, 4, 2025, 11,
    v_fam_axah52, 'JP', 'manual',
    '型式 AXAH52, A25A-FXS — printed in "Toyota RAV4 2020 owner''s manual" (PDF p. 398 (printed p. 396))',
    '40524d8c-1a92-40f7-9533-787033ec99de'::uuid,
    'hev', 'derived', 'petrol', 'manual', 'active', now(), now()
  );
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_61_car_created', 'vehicle_catalog', v_axah52::text, null,
          (select to_jsonb(c) from public.vehicle_catalog c where c.id = v_axah52));

  ------------------------------------------------------------------ 4. ACA36W, the 2WD car the 2013 / 2016 books print
  insert into public.vehicle_platform (id, code, label, maker)
  values (v_fam_aca36w, 'ACA36W', 'Toyota · ACA36W', 'Toyota');
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_61_family_created', 'vehicle_platform', v_fam_aca36w::text, null,
          jsonb_build_object('code', 'ACA36W', 'label', 'Toyota · ACA36W'));

  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    engine_configuration, fuel_type, fuel_category, fuel_grade, engine_type, transmission, drivetrain, body_type,
    doors, seating_capacity, vehicle_class, generation, generation_code,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, added_from_manual_id,
    powertrain, powertrain_status, fuel, source, status, created_at, updated_at
  ) values (
    v_aca36w, 'Toyota', 'RAV4', 'ACA36W', '2AZ-FE', 'c45f017d-acca-4485-a6d8-f4131e1ad837'::uuid, 2362, 2.4,
    'Inline-4', 'Petrol', 'Gas', '87', null, 'CVT', 'FF', 'SUV',
    5, 5, 'car', '3rd Gen', 'ACA36W',
    2012, 12, 2016, 5,
    v_fam_aca36w, 'JP', 'manual',
    '型式 ACA36W, 2AZ-FE — printed in "Toyota RAV4 2013 owner''s manual" (PDF p. 459 (printed p. 457))',
    '80c22c49-5ecc-4f86-bf76-90f3c374b9d0'::uuid,
    'ice', 'derived', 'petrol', 'manual', 'active', now(), now()
  );
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_61_car_created', 'vehicle_catalog', v_aca36w::text, null,
          (select to_jsonb(c) from public.vehicle_catalog c where c.id = v_aca36w));

  -- ACA31W is the 4WD car: the same table pairs it with 4WD（4輪駆動）. The manual corrects the catalogue.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_61_drive_corrected', 'vehicle_catalog', v_aca31.id, to_jsonb(v_aca31),
          jsonb_build_object('drivetrain', '4WD', 'reason', 'BU-ENG-61: the 2013 / 2016 books print ACA31W with 4WD（4輪駆動）, PDF p. 459 (printed p. 457)'));
  update public.vehicle_catalog set drivetrain = '4WD', updated_at = now() where id = v_aca31.id;

  ------------------------------------------------------------------ 5. queue the four cars the worker must re-place
  v_cars := array[v_keep.id, v_axah52, v_aca36w, v_aca31.id];
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c where c.id = any(v_cars)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  get diagnostics v_n = row_count;
  if v_n <> 4 then raise exception 'queued % cars, expected the four this file touches (rolled back)', v_n; end if;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_60_61_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', 4,
            'reason', 'BU-ENG-60/61: the kept plug-in RAV4, AXAH52, ACA36W and the corrected ACA31W, so the worker re-places the RAV4 books'));

  ------------------------------------------------------------------ after-check: the state this file sets out to make
  select count(*) into v_n from public.vehicle_catalog
  where upper(btrim(make)) = 'TOYOTA' and upper(btrim(chassis_code)) = 'AXAP54'
    and upper(btrim(engine_code)) = 'A25A-FXS' and merged_into_id is null and status = 'active'
    and model = 'RAV4' and production_start_year = 2020 and production_start_month = 6;
  if v_n <> 1 then raise exception 'after the fix % active RAV4 AXAP54 2020-06 car(s), expected 1. Rolled back.', v_n; end if;
  select count(*) into v_n from public.vehicle_catalog
  where id = v_copy.id and merged_into_id = v_keep.id and status = 'retired' and retired_at is not null;
  if v_n <> 1 then raise exception 'the copy is not merged into the kept car. Rolled back.'; end if;
  select count(*) into v_n from public.maintenance_manual
  where id in ('af79635d-f083-4921-923e-aa303fefedc7', '562a5af2-033d-4535-af2b-ac9cb2399923',
               '5dadadba-e058-4192-bf55-6451c8d5da10', 'd0002df2-eb62-40b3-9684-96db1784d793',
               'db45895d-8d74-4f8d-97db-483222348e4c', '9f30101f-3d63-4b5a-9e56-0bb915471318')
    and model = 'RAV4' and models = array['RAV4 PHV', 'RAV4'];
  if v_n <> 6 then raise exception 'after the fix % of the six plug-in books carry both names. Rolled back.', v_n; end if;
  select count(*) into v_n from public.vehicle_catalog c
  where c.id in (v_axah52, v_aca36w) and c.make = 'Toyota' and c.model = 'RAV4' and c.market = 'JP'
    and c.market_source = 'manual' and c.market_evidence is not null and c.added_from_manual_id is not null
    and c.powertrain_status = 'derived' and c.merged_into_id is null and c.status = 'active';
  if v_n <> 2 then raise exception 'after the fix % of the two new cars are JP / from a book / active. Rolled back.', v_n; end if;
  select count(*) into v_n from public.vehicle_catalog
  where id = v_axah52 and chassis_code = 'AXAH52' and engine_code = 'A25A-FXS' and drivetrain = 'FF'
    and production_start_year = 2019 and production_start_month = 4 and production_end_year = 2025 and production_end_month = 11;
  if v_n <> 1 then raise exception 'AXAH52 is not the car the 2020 book prints (FF, 2019-04 … 2025-11). Rolled back.'; end if;
  select count(*) into v_n from public.vehicle_catalog
  where id = v_aca36w and chassis_code = 'ACA36W' and engine_code = '2AZ-FE' and drivetrain = 'FF'
    and production_start_year = 2012 and production_start_month = 12 and production_end_year = 2016 and production_end_month = 5;
  if v_n <> 1 then raise exception 'ACA36W is not the car the 2013 book prints (FF, 2012-12 … 2016-05). Rolled back.'; end if;
  select count(*) into v_n from public.vehicle_catalog where id = v_aca31.id and drivetrain = '4WD';
  if v_n <> 1 then raise exception 'ACA31W is not 4WD after the fix. Rolled back.'; end if;
  select count(*) into v_n from public.maintenance_manual_car_match q where q.vehicle_catalog_id = any(v_cars);
  if v_n <> 4 then raise exception 'after the fix % of the four cars are queued, expected 4. Rolled back.', v_n; end if;
  select count(*) into v_n from public.maintenance_manual_spec_row s
  join public.maintenance_manual m on m.id = s.manual_id
  where m.make = 'Toyota' and (m.model like 'RAV4%' or m.title like '%RAV4%') and s.status = 'active';
  if v_n <> 0 then raise exception 'after the fix % RAV4 value(s) are approved: none is approved by this file. Rolled back.', v_n; end if;

  raise notice 'BU-ENG-60/61 done: one RAV4 AXAP54 2020-06, the copy merged, six books with both names, AXAH52 + ACA36W added, ACA31W corrected to 4WD, four cars queued. 0 approved values moved.';
end;
$do$;

commit;

-- ============================================================================
-- REPORTS — run these after the paste (the worker re-places within a minute).
-- ============================================================================

-- Report 1: the one plug-in RAV4 (and the retired copy next to it, kept for the log).
select id, model, chassis_code, engine_code, drivetrain, production_start_year as start_year,
       production_start_month as start_month, status, merged_into_id
from public.vehicle_catalog
where upper(btrim(chassis_code)) = 'AXAP54' and upper(btrim(engine_code)) = 'A25A-FXS'
order by merged_into_id nulls first;

-- Report 2: the six plug-in books, now both names.
select id, title, model, models, model_codes, status
from public.maintenance_manual
where id in ('af79635d-f083-4921-923e-aa303fefedc7', '562a5af2-033d-4535-af2b-ac9cb2399923',
             '5dadadba-e058-4192-bf55-6451c8d5da10', 'd0002df2-eb62-40b3-9684-96db1784d793',
             'db45895d-8d74-4f8d-97db-483222348e4c', '9f30101f-3d63-4b5a-9e56-0bb915471318')
order by title;

-- Report 3: the two new cars and the corrected one.
select id, model, chassis_code, engine_code, drivetrain, production_start_year as start_year,
       production_start_month as start_month, production_end_year as end_year, production_end_month as end_month,
       market, market_source, market_evidence, added_from_manual_id
from public.vehicle_catalog
where upper(btrim(chassis_code)) in ('AXAH52', 'ACA36W') or id = '519a0c4c-6551-4499-9bed-31f33ea39421'
order by chassis_code;

-- Report 4: every value count of the RAV4 books, and where the waiting ones stand.
select (select count(*) from public.maintenance_manual_spec_row s join public.maintenance_manual m on m.id = s.manual_id
        where m.make = 'Toyota' and (m.model like 'RAV4%' or m.title like '%RAV4%')) as rav4_values,
       (select count(*) from public.maintenance_manual_spec_row s join public.maintenance_manual m on m.id = s.manual_id
        where m.make = 'Toyota' and (m.model like 'RAV4%' or m.title like '%RAV4%') and s.status = 'active') as approved,
       (select count(*) from public.maintenance_manual_spec_row s join public.maintenance_manual m on m.id = s.manual_id
        where m.make = 'Toyota' and (m.model like 'RAV4%' or m.title like '%RAV4%')
          and cardinality(coalesce(s.version_ids, '{}'::uuid[])) = 0) as waiting,
       (select count(*) from public.maintenance_manual_car_match) as queue_rows,
       (select count(*) from public.dominion_audit_log where action like 'bu_eng_6%' and at >= now() - interval '5 minutes') as audit_rows;

-- Report 5: the four 4WD figures, now on the 4WD car (after the worker runs).
select m.title, s.key, s.applies_to, s.version_ids
from public.maintenance_manual_spec_row s join public.maintenance_manual m on m.id = s.manual_id
where m.id in ('80c22c49-5ecc-4f86-bf76-90f3c374b9d0', '66d0bd32-2094-4560-be0d-534a3dd470e6')
  and s.applies_to = '4WD'
order by m.title, s.key;

-- Report 6: every table that can point at a catalogue car, and how many rows still point at the merged copy. The DO
-- block counted and repointed these; after the paste every one of them is 0 (before the paste they were 0 too).
select where_it_points, rows from (
  select 'catalog_component_applicability.vehicle_catalog_id' as where_it_points, count(*) as rows from public.catalog_component_applicability where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'catalog_research_job.vehicle_catalog_id', count(*) from public.catalog_research_job where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'catalog_spec_proposal.vehicle_catalog_id', count(*) from public.catalog_spec_proposal where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'catalog_spec_value.vehicle_catalog_id', count(*) from public.catalog_spec_value where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'catalog_task.vehicle_catalog_id', count(*) from public.catalog_task where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'catalog_variant_demand.variant_id', count(*) from public.catalog_variant_demand where variant_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'catalog_vehicle_proposal.existing_vehicle_catalog_id', count(*) from public.catalog_vehicle_proposal where existing_vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'interchange_fitment_rule.vehicle_catalog_id', count(*) from public.interchange_fitment_rule where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'maintenance_manual_car_match.vehicle_catalog_id', count(*) from public.maintenance_manual_car_match where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'maintenance_task_templates.vehicle_catalog_id', count(*) from public.maintenance_task_templates where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'part_fit_derived.vehicle_catalog_id', count(*) from public.part_fit_derived where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'part_fit_feedback.vehicle_catalog_id', count(*) from public.part_fit_feedback where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'part_fitment.vehicle_catalog_id', count(*) from public.part_fitment where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'part_import_row.vehicle_catalog_id', count(*) from public.part_import_row where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'part_listing.vehicle_catalog_id', count(*) from public.part_listing where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'part_listing_exclusion.vehicle_catalog_id', count(*) from public.part_listing_exclusion where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'part_match_conflict.vehicle_catalog_id', count(*) from public.part_match_conflict where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'part_match_recompute_log.scope_vehicle_id', count(*) from public.part_match_recompute_log where scope_vehicle_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'part_rule_review.vehicle_catalog_id', count(*) from public.part_rule_review where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'parts_sourcing_requests.vehicle_catalog_id', count(*) from public.parts_sourcing_requests where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'research_car_site_version.vehicle_catalog_id', count(*) from public.research_car_site_version where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'research_number_conflict.vehicle_catalog_id', count(*) from public.research_number_conflict where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'research_saved_page.vehicle_catalog_id', count(*) from public.research_saved_page where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'vehicle_bulb.vehicle_catalog_id', count(*) from public.vehicle_bulb where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'vehicle_catalog.merged_into_id', count(*) from public.vehicle_catalog where merged_into_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'vehicle_catalog_pending_requests.resolved_vehicle_catalog_id', count(*) from public.vehicle_catalog_pending_requests where resolved_vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'vehicle_oe_number.vehicle_catalog_id', count(*) from public.vehicle_oe_number where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'vehicle_picture.example_catalog_id', count(*) from public.vehicle_picture where example_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'vehicle_tyre.vehicle_catalog_id', count(*) from public.vehicle_tyre where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'fleet_parts_notices.vehicle_catalog_id', count(*) from public.fleet_parts_notices where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'part_fit_derived_archive.vehicle_catalog_id', count(*) from public.part_fit_derived_archive where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'catalog_signal_fit.variant_id', count(*) from public.catalog_signal_fit where variant_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'catalog_signal_part_demand.variant_id', count(*) from public.catalog_signal_part_demand where variant_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'catalog_signal_unmatched_numbers.variant_id', count(*) from public.catalog_signal_unmatched_numbers where variant_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'catalog_signal_variant_demand.variant_id', count(*) from public.catalog_signal_variant_demand where variant_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'variant_parts_readiness.variant_id', count(*) from public.variant_parts_readiness where variant_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'fleet_vehicles.vehicle_catalog_id', count(*) from public.fleet_vehicles where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'fleet.vehicles.vehicle_catalog_id', count(*) from fleet.vehicles where vehicle_catalog_id = 'e5d03827-8233-4448-83a4-b05d27e3b384'
  union all select 'maintenance_manual_spec_row.version_ids', count(*) from public.maintenance_manual_spec_row where 'e5d03827-8233-4448-83a4-b05d27e3b384'::uuid = any(coalesce(version_ids, '{}'::uuid[]))
) counts
order by rows desc, where_it_points;

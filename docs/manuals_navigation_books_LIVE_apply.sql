-- ============================================================================
-- BU-ENG-23 — a navigation manual is not an owner's manual
-- Live project csfllzzastacofsvcdsc. The owner pastes this whole file into the Supabase SQL editor, once.
--
-- WHAT IT DOES (two things, one transaction)
--
-- 1. Types the three Hilux books that hold a Hilux NAVIGATION (multimedia) book as `navigation`, not as an
--    owner's manual. They are the same mistake the Voxy batch showed: the book's chapters are navigation, audio,
--    voice operation, phone and ETC; it prints no 車両仕様 / 型式 table, no chassis code and no engine code, so it
--    holds no maintenance values at all. Read from the owner's own files (pdf.js + apps/admin/public/pdfjs-cmaps):
--      37ffe2a8  300 pages = hilux_navi_202110.pdf            (2021 edition)
--      2a1ba150  292 pages = HILUX_NAVI_JP_M0K786_1_2208.pdf   (August 2022 edition)
--      c78061ff  288 pages = HILUX_NAVI_JP_M0K832_1_2308.pdf   (August 2023 edition)
--    Nothing approved moves: each book holds 0 values (0 approved, 0 waiting), 0 rules and 0 cars added from it.
--    Their status is left exactly as it is.
--
-- 2. Removes the empty catalogue car the owner made by mistake from a "Not in catalogue" row:
--       vehicle_catalog 022e7e70-acca-45e5-aa35-acf4ac5ffeed  Toyota "Noah/Voxy", 2010 →,
--       no chassis code, no engine, no market, no platform, no family — and nothing in the database points at it.
--    Checked read-only before this file was written: 0 references in every one of the 30 tables that point at
--    vehicle_catalog, and 0 fleet.vehicles rows name it. The whole row is written to dominion_audit_log first.
--
-- WHY THE CHECK IS WIDENED HERE
--    maintenance_manual.doc_type has a CHECK allowing only 'schedule' and 'owners_manual'
--    (migration 20261127191501), so setting a book's type to 'navigation' is refused until it is widened. That is
--    the one schema change in this file, it only ADDS an allowed word, and it is a condition of the data fix; it is
--    done inside this transaction so it rolls back with everything else. It is also migration file
--    supabase/migrations/20261129235655_mm_doc_type_navigation.sql (Claude, review), so CI replay has it; this
--    paste ends with that version's logbook line.
--
-- GUARDS: the file refuses to run twice, refuses if a book already holds an approved value or rule, refuses if the
-- empty car has any reference or its fingerprint changed, and refuses if an approved or waiting value moves.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 0. The type 'navigation' must be allowed on maintenance_manual.doc_type
-- ---------------------------------------------------------------------------
do $$
declare
  v_def text;
begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c
  where c.conrelid = 'public.maintenance_manual'::regclass
    and c.conname = 'maintenance_manual_doc_type_check';

  if v_def is null then
    raise exception 'maintenance_manual.doc_type has no CHECK constraint any more; check the schema before pasting. Nothing changed.';
  end if;
  if position('navigation' in v_def) > 0 then
    raise notice 'doc_type already allows navigation; leaving the constraint alone.';
    return;
  end if;

  alter table public.maintenance_manual drop constraint maintenance_manual_doc_type_check;
  alter table public.maintenance_manual
    add constraint maintenance_manual_doc_type_check
    check (doc_type in ('schedule', 'owners_manual', 'navigation'));
  raise notice 'doc_type now allows schedule, owners_manual and navigation.';
end $$;

-- ---------------------------------------------------------------------------
-- 1. The three Hilux navigation books
-- ---------------------------------------------------------------------------
create temp table bu_eng_23_book (
  id uuid primary key,
  book text not null,
  page_count integer not null
) on commit drop;

insert into bu_eng_23_book (id, book, page_count) values
  ('37ffe2a8-506f-4a42-b653-17b83cb7996b'::uuid, 'hilux_navi_202110.pdf', 300),
  ('2a1ba150-d15e-4f65-bfd5-850fb7b12cfc'::uuid, 'HILUX_NAVI_JP_M0K786_1_2208.pdf', 292),
  ('c78061ff-033c-4947-949e-4166c2c51952'::uuid, 'HILUX_NAVI_JP_M0K832_1_2308.pdf', 288);

do $$
declare
  v_n integer;
  v_updated integer;
  v_active_before bigint;
  v_drafts_before bigint;
  v_active_after bigint;
  v_drafts_after bigint;
  v_car public.vehicle_catalog%ROWTYPE;
  v_refs bigint;
  v_removed integer;
begin
  -- First run: exactly the 3 books, each still an owner's manual, still waiting, with the page count this file knows.
  select count(*) into v_n from bu_eng_23_book;
  if v_n <> 3 then
    raise exception 'Expected 3 books, found %. Nothing changed.', v_n;
  end if;
  select count(*) into v_n
  from bu_eng_23_book t
  join public.maintenance_manual m on m.id = t.id
  where m.doc_type = 'owners_manual'
    and m.status = 'waiting_check'
    and m.page_count = t.page_count
    and m.make = 'Toyota'
    and m.model = 'Hilux'
    and m.engine_codes is null;
  if v_n <> 3 then
    raise exception 'Only % of the 3 Hilux navigation books still look like this paste expects (an owner''s manual, waiting, no engine). It may already be applied. Nothing changed.', v_n;
  end if;

  -- Nothing approved may move: no approved value, no approved rule, and no waiting value either, on any of them.
  select count(*) into v_active_before
  from public.maintenance_manual_spec_row s
  where s.manual_id in (select id from bu_eng_23_book) and s.status = 'active';
  if v_active_before <> 0 then
    raise exception '% approved value(s) sit on these books. This paste only re-types books that hold nothing; check them first. Nothing changed.', v_active_before;
  end if;
  select count(*) into v_n
  from public.maintenance_manual_spec_row s
  where s.manual_id in (select id from bu_eng_23_book);
  if v_n <> 0 then
    raise exception 'The books hold % value(s) (waiting or set aside); this paste expects none. Nothing changed.', v_n;
  end if;
  select count(*) into v_n
  from public.maintenance_task_templates t
  where t.manual_id in (select id from bu_eng_23_book);
  if v_n <> 0 then
    raise exception 'The books hold % interval rule(s); this paste expects none. Nothing changed.', v_n;
  end if;
  select count(*) into v_n
  from public.vehicle_catalog vc
  where vc.added_from_manual_id in (select id from bu_eng_23_book);
  if v_n <> 0 then
    raise exception '% catalogue car(s) were created from these books. Nothing changed.', v_n;
  end if;
  -- A tyre or a bulb on a car that names one of these books as its evidence would move with a re-type too.
  select count(*) into v_n
  from public.vehicle_tyre t
  where t.manual_id in (select id from bu_eng_23_book);
  if v_n <> 0 then
    raise exception '% tyre row(s) cite these books. Nothing changed.', v_n;
  end if;
  select count(*) into v_n
  from public.vehicle_bulb b
  where b.manual_id in (select id from bu_eng_23_book);
  if v_n <> 0 then
    raise exception '% bulb row(s) cite these books. Nothing changed.', v_n;
  end if;
  select count(*) into v_active_before from public.maintenance_manual_spec_row where status = 'active';
  select count(*) into v_drafts_before from public.maintenance_manual_spec_row where status = 'draft';

  -- The log: the whole old row, and the new type.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
         'bu_eng_23_navigation_type',
         'maintenance_manual',
         m.id::text,
         to_jsonb(m),
         to_jsonb(m) || jsonb_build_object(
           'doc_type', 'navigation',
           'reason', 'BU-ENG-23: a navigation (multimedia) book, not an owner''s manual — ' || t.book || '; no 型式 / 車両仕様 table, no chassis code, no engine code, so it holds no maintenance values')
  from public.maintenance_manual m
  join bu_eng_23_book t on t.id = m.id;

  update public.maintenance_manual m
  set doc_type = 'navigation',
      updated_at = now()
  from bu_eng_23_book t
  where m.id = t.id
    and m.doc_type = 'owners_manual';
  get diagnostics v_updated = row_count;
  if v_updated <> 3 then
    raise exception 'Expected to re-type 3 books, updated %. Rolling back.', v_updated;
  end if;

  -- -------------------------------------------------------------------------
  -- 2. The empty catalogue car the owner made by mistake
  -- -------------------------------------------------------------------------
  select * into v_car from public.vehicle_catalog where id = '022e7e70-acca-45e5-aa35-acf4ac5ffeed'::uuid;
  if not found then
    raise exception 'The empty car 022e7e70-acca-45e5-aa35-acf4ac5ffeed is not there any more. Nothing changed — a second paste is not needed.';
  end if;
  if not (
    v_car.make = 'Toyota'
    and v_car.model = 'Noah/Voxy'
    and v_car.production_start_year = 2010
    and v_car.production_start_month is null
    and v_car.production_end_year is null
    and v_car.chassis_code is null
    and v_car.engine_code is null
    and v_car.engine_family_id is null
    and v_car.platform_id is null
    and v_car.market is null
    and v_car.status = 'active'
    and v_car.source = 'manual'
  ) then
    raise exception 'The car 022e7e70 no longer matches the empty car this fix was written for (it may have been edited). Nothing changed.';
  end if;

  -- Nothing may point at it: every table that references vehicle_catalog, plus a fleet vehicle's catalogue id.
  select
      (select count(*) from public.catalog_component_applicability where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.catalog_research_job where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.catalog_spec_proposal where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.catalog_spec_value where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.catalog_task where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.catalog_variant_demand where variant_id = v_car.id)
    + (select count(*) from public.catalog_vehicle_proposal where existing_vehicle_catalog_id = v_car.id)
    + (select count(*) from public.interchange_fitment_rule where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.maintenance_manual_car_match where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.maintenance_task_templates where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.part_fit_derived where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.part_fit_feedback where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.part_fitment where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.part_import_row where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.part_listing where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.part_listing_exclusion where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.part_match_conflict where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.part_match_recompute_log where scope_vehicle_id = v_car.id)
    + (select count(*) from public.part_rule_review where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.parts_sourcing_requests where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.research_car_site_version where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.research_number_conflict where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.research_saved_page where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.vehicle_bulb where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.vehicle_catalog where merged_into_id = v_car.id)
    + (select count(*) from public.vehicle_catalog_pending_requests where resolved_vehicle_catalog_id = v_car.id)
    + (select count(*) from public.vehicle_oe_number where vehicle_catalog_id = v_car.id)
    + (select count(*) from public.vehicle_picture where example_catalog_id = v_car.id)
    + (select count(*) from public.vehicle_tyre where vehicle_catalog_id = v_car.id)
    + (select count(*) from fleet.vehicles where vehicle_catalog_id = v_car.id::text)
  into v_refs;
  if v_refs <> 0 then
    raise exception 'The car 022e7e70 is referenced % time(s); it is not empty any more. Nothing changed.', v_refs;
  end if;

  -- The whole row goes into the log before it goes away.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values ('8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
          'bu_eng_23_empty_car_removed',
          'vehicle_catalog',
          v_car.id::text,
          to_jsonb(v_car),
          jsonb_build_object(
            'removed', true,
            'reason', 'BU-ENG-23: an empty car created by mistake from a "Not in catalogue" row — no chassis code, engine, market or family, and nothing referenced it',
            'references', 0,
            'car_id', v_car.id::text));

  delete from public.vehicle_catalog where id = v_car.id;
  get diagnostics v_removed = row_count;
  if v_removed <> 1 then
    raise exception 'Expected to remove 1 empty car, removed %. Rolling back.', v_removed;
  end if;

  -- Nothing approved or waiting moved: same counts as before the paste.
  select count(*) into v_active_after from public.maintenance_manual_spec_row where status = 'active';
  select count(*) into v_drafts_after from public.maintenance_manual_spec_row where status = 'draft';
  if v_active_after <> v_active_before then
    raise exception 'An approved value moved during the paste (% -> %). Rolling back.', v_active_before, v_active_after;
  end if;
  if v_drafts_after <> v_drafts_before then
    raise exception 'A waiting value changed during the paste (% -> %). Rolling back.', v_drafts_before, v_drafts_after;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Report 1: the books, before and after (the new type is what the library will show)
-- ---------------------------------------------------------------------------
select m.title,
       'owner''s manual' as type_before,
       'Navigation manual' as type_after,
       m.status,
       m.page_count,
       m.year_from,
       (select count(*) from public.maintenance_manual_spec_row s where s.manual_id = m.id) as values_in_the_book,
       (select count(*) from public.vehicle_catalog vc where vc.added_from_manual_id = m.id) as cars_from_the_book,
       t.book as the_owner_s_file
from public.maintenance_manual m
join bu_eng_23_book t on t.id = m.id
order by m.year_from;

-- ---------------------------------------------------------------------------
-- Report 2: the empty car, and proof nothing pointed at it
-- ---------------------------------------------------------------------------
select '022e7e70-acca-45e5-aa35-acf4ac5ffeed' as removed_car_id,
       'Toyota Noah/Voxy 2010' as what_it_was,
       count(*) as rows_still_there
from public.vehicle_catalog where id = '022e7e70-acca-45e5-aa35-acf4ac5ffeed'::uuid;

-- ---------------------------------------------------------------------------
-- Report 3: the arithmetic the owner reads
-- ---------------------------------------------------------------------------
select
  (select count(*) from public.maintenance_manual where doc_type = 'navigation') as navigation_books_in_the_library,
  (select count(*) from public.maintenance_manual where doc_type = 'owners_manual') as owners_manuals,
  (select count(*) from public.maintenance_manual where doc_type = 'schedule') as maintenance_notes,
  (select count(*) from public.maintenance_manual_spec_row where status = 'active') as approved_values_unchanged,
  (select count(*) from public.maintenance_manual_spec_row where status = 'draft') as waiting_values_unchanged,
  (select count(*) from public.dominion_audit_log
    where action in ('bu_eng_23_navigation_type', 'bu_eng_23_empty_car_removed')
      and at >= now() - interval '5 minutes') as audit_rows_written,
  (select pg_get_constraintdef(c.oid) like '%navigation%' from pg_constraint c
    where c.conrelid = 'public.maintenance_manual'::regclass
      and c.conname = 'maintenance_manual_doc_type_check') as doc_type_allows_navigation;

-- The CHECK change above is migration 20261129235655_mm_doc_type_navigation (same statement, committed in the repo).
-- Logbook line, so production's version list matches the repo:
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261129235655', 'mm_doc_type_navigation') ON CONFLICT (version) DO NOTHING;

commit;

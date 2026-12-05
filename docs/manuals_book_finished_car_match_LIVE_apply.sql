-- ============================================================================
-- BU-ENG-38 §4 — a book that finishes reading puts its cars back through the car-match worker (30 Nov 2026)
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- This file IS the migration supabase/migrations/20261130145829_mm_book_finished_car_match.sql; it only adds the
-- logbook line at the end (the committed file must not carry it).
--
-- The gap read live (30 Nov, ~14:45 UTC): the Pixis Van BEV car 5afcdd0f-05e6-4bc4-af3c-5bec769b8640 had its market
-- set by the BU-ENG-36 paste at the moment its book was still `reading`. private.mm_queue_car_match queues a car only
-- while one of its books is checked / waiting_check, so the car was never queued and its 13 values were never placed
-- again (they still said "no proven market yet"). The same gap hits any car changed while its book is being read.
--
-- The fix, one place: public.maintenance_manual_refresh_progress is the function every finished page already calls. At
-- the moment the book leaves 'reading' (v_pending = 0 and its old status was 'reading'), it now queues every car the
-- book covers. The worker runs every minute and public.mm_books_for_car returns a waiting_check book, so the queued
-- car is picked up and the book's waiting values are placed again. The car trigger, mm_books_for_car and the worker
-- are untouched.
--
-- What was read live for the after-check:
--   public.mm_books_for_car('5afcdd0f-05e6-4bc4-af3c-5bec769b8640') returns ONE book, bc037ad9-42cd-4400-9169-5aadcf716e71
--     (Pixis Van (BEV), status waiting_check, market JP, engine_codes ["1CG"]), and
--     public.mm_manual_covers_car(that book, that car) is NULL — so once the car is queued the worker takes the book.
--   The function's live body has no `maintenance_manual_car_match` reference yet (checked with pg_get_functiondef).
--
-- The gearbox paste (docs/manuals_pixis_van_gearbox_LIVE_apply.sql) re-queues every Pixis Van car, which covers the
-- stale BEV values now. This migration is what stops the gap coming back.
-- ============================================================================

begin;

do $do$
declare
  v_def text;
  v_n integer;
  v_bev_car constant uuid := '5afcdd0f-05e6-4bc4-af3c-5bec769b8640';
  v_bev_book constant uuid := 'bc037ad9-42cd-4400-9169-5aadcf716e71';
begin
  ---------------------------------------------------------------- guards: the state this file was written against
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261130145829') then
    raise exception 'migration 20261130145829 is already recorded: this paste was already applied. Nothing changed.';
  end if;

  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'maintenance_manual_refresh_progress';
  if v_def is null then
    raise exception 'public.maintenance_manual_refresh_progress is missing: this paste is for the live schema read on 30 Nov. Nothing changed.';
  end if;
  if position('maintenance_manual_car_match' in v_def) > 0 then
    raise exception 'the function already queues cars: this paste looks already applied. Nothing changed.';
  end if;
  if position($q$WHEN v_pending = 0 AND status = 'reading' THEN 'waiting_check'$q$ in v_def) = 0
     or position('mm_engine_from_book' in v_def) = 0 then
    raise exception 'the function body is not the one read on 30 Nov: this paste would overwrite a different fix. Nothing changed.';
  end if;

  if to_regclass('public.maintenance_manual_car_match') is null
     or to_regprocedure('public.mm_books_for_car(uuid)') is null
     or to_regprocedure('private.mm_same_book_model(text,text[],text)') is null
     or to_regprocedure('public.mm_manual_covers_car(uuid,uuid)') is null then
    raise exception 'a table or function the new queue step needs is missing (maintenance_manual_car_match, mm_books_for_car, mm_same_book_model, mm_manual_covers_car). Nothing changed.';
  end if;

  select count(*) into v_n from public.mm_books_for_car(v_bev_car);
  if v_n <> 1 then
    raise exception 'expected the BEV book to cover car % once it is waiting_check, found % books: the state this after-check reads is not the one read on 30 Nov. Nothing changed.', v_bev_car, v_n;
  end if;
  if public.mm_manual_covers_car(v_bev_book, v_bev_car) is not null then
    raise exception 'the BEV book no longer covers its own car: %. Nothing changed.', public.mm_manual_covers_car(v_bev_book, v_bev_car);
  end if;

  -- Approve no Pixis Van value until the whole fix is applied (the gearbox paste re-places them all).
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.model ilike 'Pixis Van%' and r.status in ('active', 'approved');
  if v_n <> 0 then
    raise exception '% Pixis Van value(s) are already approved: approve no value from this batch, and run the gearbox paste before approving any. Nothing changed.', v_n;
  end if;

  ---------------------------------------------------------------- the one change
  CREATE OR REPLACE FUNCTION public.maintenance_manual_refresh_progress(p_manual_id uuid)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  DECLARE
    v_finished integer := 0;
    v_pending integer := 0;
    v_pages integer[];
    v_status text;
    v_left integer := 0;
    v_approved integer := 0;
  BEGIN
    SELECT
      count(*) FILTER (WHERE j.status IN ('done', 'failed', 'skipped')),
      count(*) FILTER (WHERE j.status IN ('queued', 'reading')),
      m.pages,
      m.status
    INTO v_finished, v_pending, v_pages, v_status
    FROM public.maintenance_manual m
    LEFT JOIN public.maintenance_manual_page_job j ON j.manual_id = m.id
    WHERE m.id = p_manual_id
    GROUP BY m.pages, m.status;

    IF v_pages IS NULL THEN
      RETURN;
    END IF;

    -- The whole book is read: its engine comes from its own values when it was not given at upload.
    IF v_pending = 0 THEN
      PERFORM public.mm_engine_from_book(p_manual_id);
    END IF;

    -- What is left for the owner, and what is already in use, from this document.
    SELECT
      (SELECT count(*) FROM public.maintenance_task_templates t
        WHERE t.manual_id = p_manual_id AND t.archived_at IS NULL AND t.status IN ('draft', 'needs_checking'))
      + (SELECT count(*) FROM public.maintenance_manual_spec_row s
        WHERE s.manual_id = p_manual_id AND s.status = 'draft'),
      (SELECT count(*) FROM public.maintenance_task_templates t
        WHERE t.manual_id = p_manual_id AND t.archived_at IS NULL AND t.status = 'active')
      + (SELECT count(*) FROM public.maintenance_manual_spec_row s
        WHERE s.manual_id = p_manual_id AND s.status = 'active')
    INTO v_left, v_approved;

    UPDATE public.maintenance_manual
    SET progress_page = v_pages[LEAST(cardinality(v_pages), GREATEST(1, v_finished))],
        status = CASE
          WHEN v_pending = 0 AND status = 'reading' AND v_left = 0 AND v_approved > 0 THEN 'checked'
          WHEN v_pending = 0 AND status = 'reading' THEN 'waiting_check'
          ELSE status
        END,
        updated_at = now()
    WHERE id = p_manual_id;

    -- BU-ENG-38: the book has just left 'reading'. A car changed while it was reading was never queued (the car
    -- trigger only counts a book that is checked / waiting_check), so queue every car this book now covers: the
    -- worker then places the book's waiting values again against the car as it is now. A reading book queues nothing.
    IF v_pending = 0 AND v_status = 'reading' THEN
      INSERT INTO public.maintenance_manual_car_match (vehicle_catalog_id)
      SELECT vc.id
      FROM public.vehicle_catalog vc
      JOIN public.maintenance_manual m ON m.id = p_manual_id
      WHERE lower(btrim(vc.make)) = lower(btrim(m.make))
        AND private.mm_same_book_model(m.model, m.models, vc.model)
        AND public.mm_manual_covers_car(p_manual_id, vc.id) IS NULL
      ON CONFLICT (vehicle_catalog_id) DO UPDATE SET queued_at = now(), attempts = 0, last_error = NULL;
    END IF;
  END;
  $function$;

  ---------------------------------------------------------------- after: the function is the one intended
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'maintenance_manual_refresh_progress';
  if position('maintenance_manual_car_match' in v_def) = 0
     or position($q$v_status = 'reading'$q$ in v_def) = 0 then
    raise exception 'after the fix the function has no queue step. Rolled back.';
  end if;
  -- The queue step can only queue a car the book covers, and only with a map where it does not cover it: the same
  -- join mm_books_for_car uses. Reading the definition is the check that the two still agree.
  if position('mm_manual_covers_car(p_manual_id, vc.id) IS NULL' in v_def) = 0
     or position('private.mm_same_book_model(m.model, m.models, vc.model)' in v_def) = 0 then
    raise exception 'the queue step does not use the covers-car gate or the book-model matcher. Rolled back.';
  end if;
  -- The worker's own gate still returns the book for the car that exposed the gap.
  select count(*) into v_n from public.mm_books_for_car(v_bev_car);
  if v_n <> 1 then
    raise exception 'after the fix mm_books_for_car returns % books for the BEV car, not 1. Rolled back.', v_n;
  end if;

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_38_book_finished_car_match_function', 'pg_proc', 'public.maintenance_manual_refresh_progress',
          jsonb_build_object('queues_cars_when_a_book_finishes_reading', false, 'body_had_queue_step', false),
          jsonb_build_object('queues_cars_when_a_book_finishes_reading', true, 'body_had_queue_step', true,
                             'reason', 'BU-ENG-38 §4: a car changed while its book was still reading is queued when the book leaves reading, and mm_books_for_car then returns the book to the worker'));
end $do$;

-- The report the owner reads after pasting.
select 'function' as check, position('maintenance_manual_car_match' in pg_get_functiondef(p.oid)) > 0 as queues_cars
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'maintenance_manual_refresh_progress'
union all
select 'BEV car books (worker gate)', count(*) = 1
from public.mm_books_for_car('5afcdd0f-05e6-4bc4-af3c-5bec769b8640')
union all
select 'Pixis Van values approved (must be 0)', count(*) = 0
from public.maintenance_manual_spec_row r
join public.maintenance_manual m on m.id = r.manual_id
where m.model ilike 'Pixis Van%' and r.status in ('active', 'approved')
union all
select 'audit rows', count(*) >= 1
from public.dominion_audit_log where action = 'bu_eng_38_book_finished_car_match_function';

commit;

-- The logbook line: the owner's paste is never recorded by the SQL editor, so it is written here.
insert into supabase_migrations.schema_migrations (version, name)
values ('20261130145829', 'mm_book_finished_car_match')
on conflict (version) do nothing;

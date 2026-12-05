-- Manuals: a book that finishes reading puts its cars back through the car-match worker (BU-ENG-38).
--
-- private.mm_queue_car_match queues a car only while one of its books is checked / waiting_check. A car changed while
-- its book was still READING was therefore never queued: the Pixis Van BEV car got its market while its book was
-- reading, and its values were never placed again (the 13 stale BEV values of BU-ENG-38 §4). The same gap hit any car
-- changed during a book's read.
--
-- The fix, one place: the function every page read already calls at the end of the read,
-- public.maintenance_manual_refresh_progress, queues the cars the book covers at the moment the book leaves 'reading'.
-- By the time the queue is drained (private.invoke_maintenance_manual_worker, every minute) the book is
-- waiting_check, so public.mm_books_for_car returns it and the worker re-places its waiting values. Nothing else
-- changes: the car trigger, mm_books_for_car and the worker are untouched.
--
-- The body below is the live definition (read 30 Nov 2026, project csfllzzastacofsvcdsc) with that one step added.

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

  -- BU-ENG-38: the book has just left 'reading'. A car changed while it was reading was never queued (the car trigger
  -- only counts a book that is checked / waiting_check), so queue every car this book now covers: the worker then
  -- places the book's waiting values again against the car as it is now. A book still reading queues nothing.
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

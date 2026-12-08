-- Plan G2 (8 Dec 2026): the final cars pass takes a model's earliest edition first, so a version it adds starts when
-- the first book that prints it starts (Corolla manual gearbox: Sept 2019, not the 2021 edition's April). Later
-- editions then find that car already in their dates and add nothing.
CREATE OR REPLACE FUNCTION public.mm_final_car_books_next(p_limit integer DEFAULT 1, p_mode text DEFAULT 'on'::text)
RETURNS TABLE(manual_id uuid, title text, no_car integer)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT m.id, m.title, count(*)::integer
  FROM public.maintenance_manual m
  JOIN public.maintenance_manual_spec_row s ON s.manual_id = m.id
  WHERE s.status = 'rejected'
    AND s.set_aside_kind = 'no_car'
    AND m.status IN ('waiting_check', 'checked')
    AND upper(COALESCE(m.market, '')) = 'JP'
    AND (m.final_cars_checked_at IS NULL OR s.updated_at > m.final_cars_checked_at)
    AND NOT EXISTS (
      SELECT 1 FROM public.maintenance_manual_page_job j
      WHERE j.manual_id = m.id AND j.status IN ('queued', 'reading')
    )
    AND (
      COALESCE(p_mode, 'on') <> 'dry'
      OR NOT EXISTS (SELECT 1 FROM public.mm_final_log l WHERE l.manual_id = m.id AND l.mode = 'dry' AND l.rule = 'car_check')
    )
  GROUP BY m.id, m.title, m.year_from, m.month_from
  ORDER BY m.year_from NULLS LAST, m.month_from NULLS LAST, m.id
  LIMIT greatest(1, least(COALESCE(p_limit, 1), 10));
$function$;

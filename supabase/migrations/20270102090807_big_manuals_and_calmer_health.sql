-- Big manuals no longer stop the reader, and the library's two slow questions are answered by the database once.
-- Found from the server error reports of 1-2 January 2027.

-- 1. A page whose run was killed by the server (it can't report itself) is tried three times, each later than the last,
--    then failed with a reason. Before, it went straight back to the front of the queue for ever: two pages were tried
--    125 times and no other book was read. The worker counts the try before it starts the page.
CREATE OR REPLACE FUNCTION public.maintenance_manual_sweep_stuck()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  r record;
  v_count integer := 0;
BEGIN
  FOR r IN
    SELECT j.id, j.attempts
    FROM public.maintenance_manual_page_job j
    WHERE j.status = 'reading' AND j.lease_until IS NOT NULL AND j.lease_until < now()
    ORDER BY j.id
    FOR UPDATE SKIP LOCKED
  LOOP
    IF r.attempts >= 3 THEN
      PERFORM public.maintenance_manual_finish_page(r.id, 'failed', NULL::integer, 'The reader stopped on this page and gave up after three tries.');
    ELSE
      -- A page only claimed, never started, has no try counted and is ready at once.
      UPDATE public.maintenance_manual_page_job
      SET status = 'queued', lease_until = NULL, updated_at = now(),
          next_attempt_at = now() + make_interval(mins => 10 * r.attempts)
      WHERE id = r.id;
    END IF;
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;

-- 2. How many page jobs each of these books has, as one answer: {"<manual id>": 12, ...}. A book with none is left out.
CREATE FUNCTION public.maintenance_manual_page_counts(p_manual_ids uuid[])
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_object_agg(c.manual_id, c.jobs), '{}'::jsonb)
  FROM (
    SELECT j.manual_id, count(*) AS jobs
    FROM public.maintenance_manual_page_job j
    WHERE j.manual_id = ANY (p_manual_ids)
    GROUP BY j.manual_id
  ) c;
$$;
REVOKE ALL ON FUNCTION public.maintenance_manual_page_counts(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_page_counts(uuid[]) TO service_role;

-- The Manuals tab's lists: the families with a book on file or the ones without (null = both), and a search by the
-- family's own names or by the platforms of the catalogue cars that matched.
CREATE FUNCTION public.maintenance_manual_families(p_has_manual boolean, p_search text, p_car_platforms uuid[])
RETURNS SETOF public.vehicle_platform
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.*
  FROM public.vehicle_platform p
  WHERE (p_has_manual IS NULL OR p_has_manual = (p.id IN (
      SELECT m.platform_id FROM public.maintenance_manual m WHERE m.platform_id IS NOT NULL
      UNION
      SELECT e.id FROM public.maintenance_manual m CROSS JOIN LATERAL unnest(m.extra_platform_ids) AS e(id) WHERE e.id IS NOT NULL
    )))
    AND (p_search IS NULL
      OR p.code ILIKE '%' || p_search || '%'
      OR p.maker ILIKE '%' || p_search || '%'
      OR p.label ILIKE '%' || p_search || '%'
      OR p.id IN (SELECT coalesce(c.parent_id, c.id) FROM public.vehicle_platform c WHERE c.id = ANY (p_car_platforms)));
$$;
REVOKE ALL ON FUNCTION public.maintenance_manual_families(boolean, text, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_families(boolean, text, uuid[]) TO service_role;

-- 3. The reader's calls carry its name, so a failed one is reported as the reader's and never as some other job's.
DO $$
DECLARE
  v_src text := replace(pg_get_functiondef('private.invoke_maintenance_manual_worker()'::regprocedure), E'\r', '');
  v_at text := E'  ) INTO req_id;\n';
BEGIN
  IF array_length(string_to_array(v_src, v_at), 1) IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'private.invoke_maintenance_manual_worker is not the version this file knows';
  END IF;
  EXECUTE replace(v_src, v_at, v_at || $w$
  INSERT INTO private.job_calls (request_id, job) VALUES (req_id, 'maintenance-manual-worker')
  ON CONFLICT (request_id) DO UPDATE SET job = excluded.job, called_at = excluded.called_at;
$w$);
END;
$$;

-- 4. "Values on the wrong car" was worked out every time the library opened: 4 to 6 of the health answer's 6 to 9
--    seconds of database time. It is now counted once an hour, and the health answer reads the saved number.
CREATE TABLE private.mm_wrong_car_count (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  n integer NOT NULL,
  counted_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE private.mm_wrong_car_count FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  v_src text := replace(pg_get_functiondef('public.mm_health()'::regprocedure), E'\r', '');
  v_cte text := (regexp_match(v_src, '(  wrong_cars AS MATERIALIZED \(.*\n  \))\n  SELECT jsonb_build_object'))[1];
  v_body text;
BEGIN
  v_body := (regexp_match(v_cte, 'AS MATERIALIZED \((.*)\n  \)$'))[1];
  IF v_body IS NULL OR array_length(string_to_array(v_src, v_cte), 1) <> 2 THEN
    RAISE EXCEPTION 'public.mm_health is not the version this file knows';
  END IF;
  EXECUTE format($f$
CREATE FUNCTION private.mm_wrong_car_recount()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_n integer;
BEGIN
  SELECT w.n INTO v_n FROM (%s
  ) w;
  INSERT INTO private.mm_wrong_car_count (id, n, counted_at) VALUES (1, v_n, now())
  ON CONFLICT (id) DO UPDATE SET n = excluded.n, counted_at = excluded.counted_at;
  RETURN v_n;
END;
$fn$;
$f$, v_body);
  EXECUTE replace(v_src, v_cte, E'  wrong_cars AS (\n    SELECT c.n FROM private.mm_wrong_car_count c WHERE c.id = 1\n  )');
END;
$$;
REVOKE ALL ON FUNCTION private.mm_wrong_car_recount() FROM PUBLIC, anon, authenticated;

SELECT private.mm_wrong_car_recount();
-- Away from the quarter hours, when about twenty other jobs start.
SELECT cron.schedule('mm-wrong-car-recount', '38 * * * *', 'SELECT private.mm_wrong_car_recount();');

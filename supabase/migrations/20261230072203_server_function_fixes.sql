-- Four server fixes and six duplicate indexes.
--
-- 1. The list of recently added parts failed: part_listing has no part_id. A listing belongs to a part's group.
-- 2. A research job that kept crashing was put back in the queue forever. It fails after four tries now. When a person
--    asks for it again ("Research next", or Retry in the app) it gets its four tries back.
-- 3. The server could not read two settings tables, so phone permissions and ride matching ran on built-in defaults.
--    It may read them now; nobody else gains anything.
-- 4. Six indexes that are exact copies of another index on the same table are dropped, each only if its twin is there.

CREATE OR REPLACE FUNCTION public.self_serve_batch_recent_summary(p_batch_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_part_count int;
  v_fit_count int;
  v_type_name text;
  v_type_count int;
  v_models text;
  v_line text;
BEGIN
  SELECT count(*)::int INTO v_part_count
  FROM public.part_import_change pic
  WHERE pic.batch_id = p_batch_id AND pic.table_name = 'part_master';
  SELECT coalesce(fits_created, 0) INTO v_fit_count FROM public.part_import_batch WHERE id = p_batch_id;
  -- How many kinds of part are in the batch: the count of groups, not of one group.
  SELECT coalesce(c.plain_name, c.name), (count(*) OVER ())::int
  INTO v_type_name, v_type_count
  FROM public.part_import_change pic
  JOIN public.part_master pm ON pm.id = pic.row_id
  JOIN public.maintenance_service_categories c ON c.id = pm.maintenance_component_id
  WHERE pic.batch_id = p_batch_id AND pic.table_name = 'part_master'
  GROUP BY c.id, c.plain_name, c.name
  ORDER BY count(*) DESC
  LIMIT 1;
  SELECT string_agg(m, ' + ' ORDER BY m) INTO v_models
  FROM (
    SELECT DISTINCT vc.model AS m
    FROM public.part_import_change pic
    JOIN public.part_master pm ON pm.id = pic.row_id
    JOIN public.part_listing pl ON pl.interchange_group_id = pm.interchange_group_id
    JOIN public.vehicle_catalog vc ON vc.id = pl.vehicle_catalog_id
    WHERE pic.batch_id = p_batch_id AND pic.table_name = 'part_master'
    LIMIT 4
  ) sub;
  IF v_part_count > 1 AND v_type_name IS NOT NULL AND v_type_count = 1 THEN
    v_line := format('%s %s%s · %s',
      v_part_count,
      lower(v_type_name),
      CASE WHEN v_part_count = 1 THEN '' ELSE CASE WHEN right(lower(v_type_name), 1) = 's' THEN '' ELSE 's' END END,
      coalesce(v_models, '?'));
  ELSIF v_part_count = 1 AND v_type_name IS NOT NULL THEN
    v_line := format('1 %s · %s', lower(v_type_name), coalesce(v_models, '?'));
  ELSE
    v_line := format('%s parts · %s fits', v_part_count, v_fit_count);
  END IF;
  RETURN jsonb_strip_nulls(jsonb_build_object(
    'partCount', v_part_count,
    'fitCount', v_fit_count,
    'summaryLine', v_line
  ));
END;
$function$;

CREATE OR REPLACE FUNCTION public.catalog_research_unstick()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_stuck integer := 0;
  v_old_queued integer;
  v_failed integer := 0;
  v_id uuid;
BEGIN
  -- A job that has died in its fourth try is not going to work: give up on it. Putting it back made a fresh message,
  -- which started the try count of the queue again, so it could go round forever.
  FOR v_id IN
    UPDATE public.catalog_research_job SET state = 'failed', last_error = 'max_attempts', updated_at = now()
    WHERE state IN ('researching', 'checking') AND updated_at < now() - interval '30 minutes' AND attempts >= 4
    RETURNING id
  LOOP
    PERFORM public.catalog_research_log_event(v_id, 'unstick', 'failed_max_attempts', '{}'::jsonb);
    v_failed := v_failed + 1;
  END LOOP;

  -- A run that died while researching or reading pages (review #8): back in the queue with a fresh message, because
  -- the old one may already have been archived.
  FOR v_id IN
    UPDATE public.catalog_research_job SET state = 'queued', updated_at = now()
    WHERE state IN ('researching', 'checking') AND updated_at < now() - interval '30 minutes'
    RETURNING id
  LOOP
    PERFORM public.catalog_research_enqueue_job(v_id);
    PERFORM public.catalog_research_log_event(v_id, 'unstick', 'requeued', '{}'::jsonb);
    v_stuck := v_stuck + 1;
  END LOOP;

  UPDATE public.catalog_research_job SET updated_at = now()
  WHERE state = 'queued' AND created_at < now() - interval '24 hours';
  GET DIAGNOSTICS v_old_queued = ROW_COUNT;

  RETURN jsonb_build_object('stuckResearchingReset', v_stuck, 'stuckResearchingFailed', v_failed, 'queuedOlderThan24h', v_old_queued);
END;
$function$;

CREATE OR REPLACE FUNCTION public.catalog_research_priority_enqueue(p_job_id uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pgmq', 'public'
AS $function$
DECLARE
  v_job record;
  v_msg_id bigint;
BEGIN
  SELECT * INTO v_job FROM public.catalog_research_job WHERE id = p_job_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'job_not_found';
  END IF;
  IF v_job.pgmq_msg_id IS NOT NULL AND v_job.pgmq_queue IS NOT NULL THEN
    PERFORM pgmq.archive(v_job.pgmq_queue, v_job.pgmq_msg_id);
  ELSIF v_job.pgmq_msg_id IS NOT NULL THEN
    PERFORM pgmq.archive('catalog_research', v_job.pgmq_msg_id);
  END IF;
  SELECT pgmq.send('catalog_research_priority', jsonb_build_object('jobId', p_job_id)) INTO v_msg_id;
  UPDATE public.catalog_research_job SET state = 'queued', attempts = 0, pgmq_msg_id = v_msg_id, pgmq_queue = 'catalog_research_priority', updated_at = now() WHERE id = p_job_id;
  RETURN v_msg_id;
END;
$function$;

GRANT USAGE ON SCHEMA rides TO service_role;
GRANT SELECT ON rides.app_permission_policy, rides.dispatch_settings TO service_role;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT x.indexrelid::regclass AS name
    FROM (VALUES
      ('delivery', 'courier_availability_driver_id_idx'),
      ('delivery', 'idx_order_events_order'),
      ('delivery', 'idx_orders_merchant'),
      ('delivery', 'idx_orders_courier'),
      ('delivery', 'idx_orders_customer'),
      ('payments', 'idx_merchant_adjustments_merchant')
    ) d(schema_name, index_name)
    JOIN pg_namespace n ON n.nspname = d.schema_name
    JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = d.index_name
    JOIN pg_index x ON x.indexrelid = c.oid
    WHERE NOT x.indisunique
      AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = x.indexrelid)
      AND EXISTS (
        SELECT 1 FROM pg_index twin
        WHERE twin.indrelid = x.indrelid AND twin.indexrelid <> x.indexrelid AND twin.indisvalid AND twin.indisready
          AND regexp_replace(pg_get_indexdef(twin.indexrelid), '^CREATE (UNIQUE )?INDEX \S+ ', '')
            = regexp_replace(pg_get_indexdef(x.indexrelid), '^CREATE (UNIQUE )?INDEX \S+ ', ''))
  LOOP
    EXECUTE format('DROP INDEX %s', r.name);
  END LOOP;
END;
$$;

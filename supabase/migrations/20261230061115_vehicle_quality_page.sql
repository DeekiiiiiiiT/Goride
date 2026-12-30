-- Dominion > Vehicles > Data quality (docs/plans/data-quality-redesign.md).
-- Fast counts, the parts that wait for a check, parts that are gone, and Confirm / Remove / Undo with a log line for each.
-- Changes no car, part or schedule by itself. The only rows it touches: 8 leftovers of test uploads, marked as closed.

-- ------------------------------------------------------------------ 1. the health read no longer visits every car
-- Without a car it worked out the parts of all 3,136 cars (28 seconds) for a number no screen needs.
CREATE OR REPLACE FUNCTION public.part_match_health(p_vehicle_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'engineVersion', public.part_match_engine_version(),
    'normVersion', public.part_norm_position_version(),
    'normMode', public.part_norm_position_mode(),
    'enabled', public.parts_auto_match_enabled(),
    'derived', jsonb_build_object(
      'live', (SELECT count(*) FROM public.part_fit_derived d WHERE d.status = 'live' AND (p_vehicle_id IS NULL OR d.vehicle_catalog_id = p_vehicle_id)),
      'needsChecking', (SELECT count(*) FROM public.part_fit_derived d WHERE d.status = 'needs_checking' AND (p_vehicle_id IS NULL OR d.vehicle_catalog_id = p_vehicle_id)),
      'suppressed', (SELECT count(*) FROM public.part_fit_derived d WHERE d.status = 'suppressed' AND (p_vehicle_id IS NULL OR d.vehicle_catalog_id = p_vehicle_id))
    ),
    'tierBreakdown', (
      SELECT coalesce(jsonb_object_agg(t.tier::text, t.cnt), '{}'::jsonb)
      FROM (
        SELECT pf.tier, count(*) AS cnt
        FROM public.vehicle_catalog vc
        CROSS JOIN LATERAL public.parts_for_vehicle(vc.id, NULL, vc.production_start_year) pf
        WHERE vc.id = p_vehicle_id
        GROUP BY pf.tier
      ) t
    ),
    'openConflicts', (
      SELECT coalesce(jsonb_object_agg(conflict_type, cnt), '{}'::jsonb)
      FROM (
        SELECT c.conflict_type, count(*) AS cnt
        FROM public.part_match_conflict c
        WHERE c.status = 'open'
          AND (p_vehicle_id IS NULL OR c.vehicle_catalog_id = p_vehicle_id)
        GROUP BY c.conflict_type
      ) x
    ),
    'lastRun', (
      SELECT to_jsonb(l) FROM (
        SELECT run_id, kind, started_at, finished_at, error, duration_ms, rows_scanned
        FROM public.part_match_recompute_log
        ORDER BY started_at DESC
        LIMIT 1
      ) l
    ),
    'errorCount24h', (
      SELECT count(*) FROM public.part_match_recompute_log l
      WHERE l.error IS NOT NULL AND l.started_at > now() - interval '24 hours'
    ),
    'lastError24h', (
      SELECT to_jsonb(e) FROM (
        SELECT run_id, kind, started_at, finished_at, error
        FROM public.part_match_recompute_log l
        WHERE l.error IS NOT NULL AND l.started_at > now() - interval '24 hours'
        ORDER BY l.started_at DESC
        LIMIT 1
      ) e
    ),
    'unresolvedPositionReports', (
      SELECT count(*) FROM public.part_norm_position_backfill_report r WHERE r.resolved_at IS NULL
    )
  );
$$;

-- ------------------------------------------------------------------ 2. everything the home page shows, in one read
CREATE OR REPLACE FUNCTION public.vehicle_quality_overview()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH c AS MATERIALIZED (
    SELECT public.vehicle_section_counts() AS j
  ), waiting AS MATERIALIZED (
    SELECT l.interchange_group_id, l.vehicle_catalog_id
    FROM public.part_listing l
    JOIN public.vehicle_catalog_live v ON v.id = l.vehicle_catalog_id
    WHERE l.trust = 'needs_checking'
      AND EXISTS (SELECT 1 FROM public.part_master m WHERE m.interchange_group_id = l.interchange_group_id AND m.catalog_decision IS DISTINCT FROM 'rejected')
  ), gone AS MATERIALIZED (
    SELECT l.interchange_group_id
    FROM public.part_listing l
    WHERE NOT EXISTS (SELECT 1 FROM public.part_master m WHERE m.interchange_group_id = l.interchange_group_id)
  ), last_full AS (
    SELECT r.started_at, r.error
    FROM public.part_match_recompute_log r
    WHERE r.kind <> 'scoped'
    ORDER BY r.started_at DESC
    LIMIT 1
  )
  SELECT jsonb_build_object(
    'fix', jsonb_build_object(
      'parts', (SELECT count(DISTINCT interchange_group_id) FROM waiting),
      'partCars', (SELECT count(DISTINCT vehicle_catalog_id) FROM waiting),
      'gone', (SELECT count(DISTINCT interchange_group_id) FROM gone),
      'goneFits', (SELECT count(*) FROM gone),
      'twice', c.j -> 'doubles',
      'inUse', c.j -> 'forAPerson',
      'makers', c.j -> 'updateFailed',
      'matches', (SELECT count(*) FROM public.part_match_conflict WHERE status = 'open'),
      'schedules', (SELECT count(*) FROM public.maintenance_rule_conflict WHERE status = 'open')
        + (SELECT count(*) FROM public.catalog_governance_proposal WHERE entity_table = 'maintenance_task_templates' AND status = 'pending')
        + (SELECT count(*) FROM public.maintenance_task_templates t WHERE t.status = 'needs_checking' AND t.archived_at IS NULL AND t.component_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM public.maintenance_rule_conflict k WHERE k.status = 'open' AND t.id IN (k.rule_id_a, k.rule_id_b))) -- the same three as mm_schedule_overview's review
    ),
    'matching', jsonb_build_object(
      'state', CASE
        WHEN NOT public.parts_auto_match_enabled() THEN 'off'
        WHEN (SELECT error IS NOT NULL OR started_at < now() - interval '36 hours' FROM last_full) IS NOT FALSE THEN 'late'
        ELSE 'ok' END,
      'lastAt', (SELECT started_at FROM last_full)
    ),
    'gaps', jsonb_build_object(
      'manual', jsonb_build_object('have', c.j -> 'verified', 'of', c.j -> 'cars', 'missing', c.j -> 'noManual'),
      'years', jsonb_build_object('have', c.j -> 'verified', 'of', (c.j ->> 'verified')::int + (c.j ->> 'otherYears')::int, 'missing', c.j -> 'otherYears'),
      'frame', jsonb_build_object('have', (c.j ->> 'cars')::int - (c.j ->> 'noFrameCode')::int, 'of', c.j -> 'cars', 'missing', c.j -> 'noFrameCode'),
      'parts', jsonb_build_object('have', c.j -> 'carsWithParts', 'of', c.j -> 'cars', 'missing', (c.j ->> 'cars')::int - (c.j ->> 'carsWithParts')::int),
      'numbers', (SELECT jsonb_build_object('have', n.have, 'of', c.j -> 'cars', 'missing', (c.j ->> 'cars')::int - n.have)
        FROM (SELECT count(DISTINCT o.vehicle_catalog_id)::int AS have FROM public.vehicle_oe_number o JOIN public.vehicle_catalog_live v ON v.id = o.vehicle_catalog_id) n)
    ),
    'hidden', c.j -> 'hidden'
  )
  FROM c;
$function$;

-- ------------------------------------------------------------------ 3. one gap: its makers, or one maker's models
CREATE OR REPLACE FUNCTION public.vehicle_quality_gap(p_gap text, p_make text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v jsonb;
BEGIN
  IF p_gap IS NULL OR p_gap NOT IN ('manual', 'years', 'frame', 'parts', 'numbers') THEN
    RAISE EXCEPTION 'Unknown list';
  END IF;
  WITH missing AS MATERIALIZED (
    SELECT btrim(v.make) AS make, btrim(v.model) AS model, v.production_start_year AS y0, v.production_end_year AS y1
    FROM public.vehicle_catalog_live v
    LEFT JOIN public.vehicle_manual_status ms ON p_gap IN ('manual', 'years') AND ms.vehicle_catalog_id = v.id
    WHERE CASE p_gap
      WHEN 'manual' THEN ms.manual_status = 'none'
      WHEN 'years' THEN ms.manual_status = 'other_years'
      WHEN 'frame' THEN nullif(btrim(v.chassis_code), '') IS NULL
      WHEN 'parts' THEN NOT EXISTS (SELECT 1 FROM public.part_listing l WHERE l.vehicle_catalog_id = v.id)
      ELSE NOT EXISTS (SELECT 1 FROM public.vehicle_oe_number o WHERE o.vehicle_catalog_id = v.id) END
      AND (p_make IS NULL OR lower(btrim(v.make)) = lower(btrim(p_make)))
  )
  SELECT CASE WHEN p_make IS NULL THEN
    (SELECT coalesce(jsonb_agg(jsonb_build_object('make', g.make, 'cars', g.cars, 'models', g.models) ORDER BY g.cars DESC, g.make), '[]'::jsonb)
     FROM (SELECT min(m.make) AS make, count(*) AS cars, count(DISTINCT lower(m.model)) AS models FROM missing m GROUP BY lower(m.make)) g)
  ELSE
    (SELECT coalesce(jsonb_agg(jsonb_build_object('make', g.make, 'model', g.model, 'cars', g.cars, 'from', g.y0, 'to', g.y1) ORDER BY g.cars DESC, g.model), '[]'::jsonb)
     FROM (SELECT min(m.make) AS make, min(m.model) AS model, count(*) AS cars, min(m.y0) AS y0,
             CASE WHEN bool_or(m.y1 IS NULL) THEN NULL ELSE max(m.y1) END AS y1
           FROM missing m GROUP BY lower(m.model)) g)
  END INTO v;
  RETURN v;
END;
$function$;

-- ------------------------------------------------------------------ 4. parts that wait for a check
CREATE OR REPLACE FUNCTION public.vehicle_quality_fits()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH fits AS MATERIALIZED (
    SELECT l.interchange_group_id AS gid, l.id, l.position, l.side, l.trust_reason, l.trust_set_by, l.evidence_url,
           v.id AS car_id, v.make, v.model, v.chassis_code, v.catalog_trim, v.engine_code,
           coalesce(l.year_from, v.production_start_year) AS y0,
           CASE WHEN l.year_from IS NULL AND l.year_to IS NULL THEN v.production_end_year ELSE l.year_to END AS y1
    FROM public.part_listing l
    JOIN public.vehicle_catalog_live v ON v.id = l.vehicle_catalog_id
    WHERE l.trust = 'needs_checking'
  ), parts AS (
    SELECT m.interchange_group_id AS gid,
           (array_agg(m.name ORDER BY m.catalog_decision = 'confirmed' DESC, m.created_at, m.id))[1] AS name,
           (array_agg(m.maintenance_component_id ORDER BY m.catalog_decision = 'confirmed' DESC, m.created_at, m.id) FILTER (WHERE m.maintenance_component_id IS NOT NULL))[1] AS component_id,
           array_agg(DISTINCT m.oem_part_number) FILTER (WHERE nullif(btrim(m.oem_part_number), '') IS NOT NULL) AS numbers
    FROM public.part_master m
    WHERE m.catalog_decision IS DISTINCT FROM 'rejected' AND m.interchange_group_id IN (SELECT gid FROM fits)
    GROUP BY 1
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'groupId', p.gid, 'name', p.name, 'componentId', p.component_id, 'numbers', coalesce(to_jsonb(p.numbers), '[]'::jsonb),
    'fits', f.list) ORDER BY f.n DESC, p.name, p.gid), '[]'::jsonb)
  FROM parts p
  JOIN LATERAL (
    SELECT count(*) AS n, jsonb_agg(jsonb_build_object(
      'id', x.id, 'carId', x.car_id, 'make', x.make, 'model', x.model, 'code', x.chassis_code, 'trim', x.catalog_trim, 'engine', x.engine_code,
      'from', x.y0, 'to', x.y1, 'position', x.position, 'side', x.side,
      'reason', x.trust_reason, 'own', x.trust_set_by = 'owner', 'url', x.evidence_url
    ) ORDER BY x.make, x.model, x.chassis_code, x.position, x.side, x.id) AS list
    FROM fits x WHERE x.gid = p.gid
  ) f ON true;
$function$;

-- ------------------------------------------------------------------ 5. fits whose part is gone
CREATE OR REPLACE FUNCTION public.vehicle_quality_gone()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object('groupId', x.id, 'name', x.label, 'at', x.created_at, 'fits', x.fits, 'cars', x.cars) ORDER BY x.fits DESC, x.label, x.id), '[]'::jsonb)
  FROM (
    SELECT g.id, g.label, g.created_at, count(*) AS fits,
           jsonb_agg(DISTINCT jsonb_build_object('make', v.make, 'model', v.model)) AS cars
    FROM public.part_interchange_group g
    JOIN public.part_listing l ON l.interchange_group_id = g.id
    JOIN public.vehicle_catalog v ON v.id = l.vehicle_catalog_id
    WHERE NOT EXISTS (SELECT 1 FROM public.part_master m WHERE m.interchange_group_id = g.id)
    GROUP BY g.id
  ) x;
$function$;

-- ------------------------------------------------------------------ 6. confirm, remove, undo
-- p_note: NULL keeps each fit's own note, '' clears it, anything else replaces it. Why Roam itself doubted a fit is
-- never kept: once the owner has checked it, it is no longer true.
CREATE OR REPLACE FUNCTION public.admin_check_fits(p_ids uuid[], p_note text, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_done uuid[];
BEGIN
  IF coalesce(cardinality(p_ids), 0) = 0 THEN RAISE EXCEPTION 'Pick at least one car.'; END IF;
  IF cardinality(p_ids) > 500 THEN RAISE EXCEPTION 'That is too many at once.'; END IF;
  IF length(p_note) > 300 THEN RAISE EXCEPTION 'Keep the note under 300 letters.'; END IF;
  WITH before AS MATERIALIZED (
    SELECT l.id, l.trust, l.trust_reason, l.trust_set_by, l.trust_set_at
    FROM public.part_listing l
    WHERE l.id = ANY (p_ids) AND l.trust = 'needs_checking'
      AND EXISTS (SELECT 1 FROM public.part_master m WHERE m.interchange_group_id = l.interchange_group_id AND m.catalog_decision IS DISTINCT FROM 'rejected')
    ORDER BY l.id
    FOR UPDATE
  ), changed AS (
    UPDATE public.part_listing l
    SET trust = 'confirmed', trust_set_by = 'owner', trust_set_at = clock_timestamp(),
        trust_reason = CASE WHEN p_note IS NOT NULL THEN nullif(btrim(p_note), '') WHEN b.trust_set_by = 'owner' THEN b.trust_reason END
    FROM before b
    WHERE l.id = b.id
    RETURNING l.id, to_jsonb(b) - 'id' AS was, jsonb_build_object('trust', l.trust, 'trust_reason', l.trust_reason, 'trust_set_by', l.trust_set_by, 'trust_set_at', l.trust_set_at) AS now_is
  ), logged AS (
    INSERT INTO fleet.master_change_log (dataset, record_id, action, before_json, after_json, actor, reason, created_at)
    SELECT 'part_listing', c.id::text, 'fit_confirmed', c.was, c.now_is, p_actor::text, 'Checked in Data quality', clock_timestamp() FROM changed c
    RETURNING record_id
  )
  SELECT array_agg(record_id::uuid) INTO v_done FROM logged;
  IF v_done IS NOT NULL THEN PERFORM public.refresh_variant_parts_readiness(); END IF; -- only marks it; a job rebuilds it
  RETURN jsonb_build_object('done', coalesce(cardinality(v_done), 0), 'ids', coalesce(to_jsonb(v_done), '[]'::jsonb));
END;
$function$;

-- Takes the fits away, never the part's own record; a part that exists again is left alone.
CREATE OR REPLACE FUNCTION public.admin_remove_gone_parts(p_groups uuid[], p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_done uuid[];
BEGIN
  IF coalesce(cardinality(p_groups), 0) = 0 THEN RAISE EXCEPTION 'Pick at least one part.'; END IF;
  WITH removed AS (
    DELETE FROM public.part_listing l
    WHERE l.interchange_group_id = ANY (p_groups)
      AND NOT EXISTS (SELECT 1 FROM public.part_master m WHERE m.interchange_group_id = l.interchange_group_id)
    RETURNING l.*
  ), logged AS (
    INSERT INTO fleet.master_change_log (dataset, record_id, action, before_json, after_json, actor, reason, created_at)
    SELECT 'part_listing', r.id::text, 'fit_removed', to_jsonb(r), NULL, p_actor::text, 'Its part no longer exists', clock_timestamp() FROM removed r
    RETURNING record_id
  )
  SELECT array_agg(record_id::uuid) INTO v_done FROM logged;
  RETURN jsonb_build_object('done', coalesce(cardinality(v_done), 0), 'ids', coalesce(to_jsonb(v_done), '[]'::jsonb));
END;
$function$;

-- Puts back what the last Confirm or Remove changed. A fit changed again since then keeps its newer answer.
-- A doubt that was Roam's own is worked out again by the trust trigger: if its website is trusted by now, it stays confirmed.
CREATE OR REPLACE FUNCTION public.admin_undo_fit_check(p_ids uuid[], p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_back uuid[] := '{}';
  v_some uuid[];
BEGIN
  IF coalesce(cardinality(p_ids), 0) = 0 THEN RAISE EXCEPTION 'Nothing to undo.'; END IF;
  WITH last AS MATERIALIZED (
    SELECT DISTINCT ON (g.record_id) g.record_id::uuid AS id, g.action, g.before_json AS was, g.after_json AS now_is
    FROM fleet.master_change_log g
    WHERE g.dataset = 'part_listing' AND g.record_id = ANY (p_ids::text[]) AND g.created_at > now() - interval '1 day'
    ORDER BY g.record_id, g.created_at DESC
  ), back AS (
    UPDATE public.part_listing l
    SET trust = s.was ->> 'trust', trust_reason = s.was ->> 'trust_reason', trust_set_by = s.was ->> 'trust_set_by', trust_set_at = (s.was ->> 'trust_set_at')::timestamptz
    FROM last s
    WHERE s.action = 'fit_confirmed' AND l.id = s.id AND l.trust_set_at = (s.now_is ->> 'trust_set_at')::timestamptz
    RETURNING l.id
  )
  SELECT array_agg(id) INTO v_some FROM back;
  v_back := v_back || coalesce(v_some, '{}');

  WITH last AS MATERIALIZED (
    SELECT DISTINCT ON (g.record_id) g.action, g.before_json AS was
    FROM fleet.master_change_log g
    WHERE g.dataset = 'part_listing' AND g.record_id = ANY (p_ids::text[]) AND g.created_at > now() - interval '1 day'
    ORDER BY g.record_id, g.created_at DESC
  ), back AS (
    INSERT INTO public.part_listing
    SELECT r.* FROM last s
    CROSS JOIN LATERAL jsonb_populate_record(NULL::public.part_listing,
      s.was || jsonb_build_object('derived_fit_id', (SELECT d.id FROM public.part_fit_derived d WHERE d.id = (s.was ->> 'derived_fit_id')::uuid))) r
    WHERE s.action = 'fit_removed'
      AND EXISTS (SELECT 1 FROM public.part_interchange_group g WHERE g.id = r.interchange_group_id)
      AND EXISTS (SELECT 1 FROM public.vehicle_catalog v WHERE v.id = r.vehicle_catalog_id)
    ON CONFLICT DO NOTHING
    RETURNING id
  )
  SELECT array_agg(id) INTO v_some FROM back;
  v_back := v_back || coalesce(v_some, '{}');

  INSERT INTO fleet.master_change_log (dataset, record_id, action, actor, reason, created_at)
  SELECT 'part_listing', x::text, 'fit_undone', p_actor::text, 'Undone in Data quality', clock_timestamp() FROM unnest(v_back) x;
  IF cardinality(v_back) > 0 THEN PERFORM public.refresh_variant_parts_readiness(); END IF;
  RETURN jsonb_build_object('done', cardinality(v_back));
END;
$function$;

-- ------------------------------------------------------------------ 7. try a maker again now
CREATE OR REPLACE FUNCTION public.admin_retry_catalog_sync(p_make text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.catalog_sync_job WHERE make_key = lower(btrim(p_make)) AND waiting) THEN
    RAISE EXCEPTION 'That maker is up to date.';
  END IF;
  PERFORM private.catalog_sync_queue(p_make, 'Tried again from Data quality');
END;
$function$;

REVOKE ALL ON FUNCTION public.part_match_health(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.part_match_health(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.vehicle_quality_overview() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vehicle_quality_overview() TO service_role;
REVOKE ALL ON FUNCTION public.vehicle_quality_gap(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vehicle_quality_gap(text, text) TO service_role;
REVOKE ALL ON FUNCTION public.vehicle_quality_fits() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vehicle_quality_fits() TO service_role;
REVOKE ALL ON FUNCTION public.vehicle_quality_gone() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vehicle_quality_gone() TO service_role;
REVOKE ALL ON FUNCTION public.admin_check_fits(uuid[], text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_check_fits(uuid[], text, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.admin_remove_gone_parts(uuid[], uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_remove_gone_parts(uuid[], uuid) TO service_role;
REVOKE ALL ON FUNCTION public.admin_undo_fit_check(uuid[], uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_undo_fit_check(uuid[], uuid) TO service_role;
REVOKE ALL ON FUNCTION public.admin_retry_catalog_sync(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_retry_catalog_sync(text) TO service_role;

-- ------------------------------------------------------------------ 8. the old position list
-- Lines of test uploads that were never saved as parts. Nothing adds to this list any more and its screen is gone.
UPDATE public.part_norm_position_backfill_report
SET resolved_at = now(), resolution_source = 'manual'
WHERE resolved_at IS NULL AND table_name = 'part_import_row';

NOTIFY pgrst, 'reload schema';

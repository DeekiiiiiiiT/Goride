-- Service schedules (Dominion): one answer for "what does this car need, and when".
-- Read-only helpers for the staff screens, plus one guard in the rule picker. No schedule number changes.

-- 1. A put-away schedule never reaches a car. The picker filtered on status only, so a put-away row still marked
--    "needs checking" could have been picked. (No car uses one today.)
DO $do$
DECLARE
  v_def text;
  v_new text;
BEGIN
  SELECT pg_get_functiondef('public.mm_pick_part_rule(uuid,uuid,uuid,uuid,uuid,text,integer,text[])'::regprocedure) INTO v_def;
  IF position('t.archived_at IS NULL' IN v_def) > 0 THEN
    RETURN;
  END IF;
  v_new := replace(v_def, 'AND t.status = ANY (p_statuses)', 'AND t.status = ANY (p_statuses)
    AND t.archived_at IS NULL');
  IF v_new = v_def THEN
    RAISE EXCEPTION 'mm_pick_part_rule: the status line was not found, nothing changed';
  END IF;
  EXECUTE v_new;
END;
$do$;

-- 2. One catalogue car: every part it has a schedule for, picked exactly as schedule_rule_for_part picks it for a
--    customer's car, with both the normal and the hard use numbers.
CREATE OR REPLACE FUNCTION public.mm_car_schedule(p_catalog_id uuid)
RETURNS TABLE (
  component_id uuid,
  component_name text,
  component_code text,
  area_id uuid,
  area_name text,
  area_code text,
  rule_id uuid,
  template_scope text,
  status text,
  interval_km integer,
  interval_months integer,
  hard_km integer,
  hard_months integer,
  hard_use text,
  source_type text,
  confidence text,
  evidence_url text,
  manual_id uuid,
  manual_title text,
  evidence_page integer,
  printed_page integer,
  only_for text,
  everyone_km integer,
  everyone_months integer,
  not_on_car_reason text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH car AS (
    SELECT vc.id, vc.platform_id, p.parent_id AS family_id, vc.engine_family_id,
           lower(btrim(COALESCE(vc.vehicle_class, 'car'))) AS vehicle_class,
           vc.production_start_year AS vehicle_year
    FROM public.vehicle_catalog vc
    LEFT JOIN public.vehicle_platform p ON p.id = vc.platform_id
    WHERE vc.id = p_catalog_id
  ),
  parts AS (
    SELECT c.id, c.name, c.code, a.id AS area_id, a.name AS area_name, a.code AS area_code,
           c.sort_order, a.sort_order AS area_order
    FROM public.maintenance_service_categories c
    LEFT JOIN public.maintenance_service_categories a ON a.id = c.parent_id
    WHERE c.kind = 'component' AND c.status = 'active'
  ),
  off_car AS (
    SELECT DISTINCT ON (x.component_id) x.component_id,
           COALESCE(NULLIF(btrim(x.reason), ''), 'Not on this car') AS reason
    FROM public.catalog_component_applicability x
    CROSS JOIN car
    WHERE x.applicable IS FALSE
      AND ((x.scope = 'variant' AND x.vehicle_catalog_id = car.id)
        OR (x.scope = 'platform' AND x.platform_id IN (car.platform_id, car.family_id))
        OR (x.scope = 'engine_family' AND x.engine_family_id = car.engine_family_id))
    ORDER BY x.component_id, x.scope
  ),
  scheduled AS (
    SELECT DISTINCT t.component_id
    FROM public.maintenance_task_templates t
    WHERE t.component_id IS NOT NULL
      AND t.archived_at IS NULL
      AND t.status IN ('active', 'needs_checking')
      AND COALESCE(t.frequency_kind, 'recurring') <> 'manual_only'
  ),
  candidates AS MATERIALIZED ( -- worked out once per part, not once per column
    SELECT parts.id AS part_id,
      public.mm_pick_part_rule(parts.id, car.id, car.platform_id, car.family_id, car.engine_family_id,
        car.vehicle_class, car.vehicle_year, ARRAY['active']::text[]) AS live,
      public.mm_pick_part_rule(parts.id, car.id, car.platform_id, car.family_id, car.engine_family_id,
        car.vehicle_class, car.vehicle_year, ARRAY['needs_checking']::text[]) AS chk
    FROM parts
    JOIN scheduled ON scheduled.component_id = parts.id
    CROSS JOIN car
  ),
  chosen AS MATERIALIZED (
    -- Same order as schedule_rule_for_part: a live one wins, unless it is only everyone's and a more
    -- specific one is waiting to be checked.
    SELECT cd.part_id,
      CASE
        WHEN (cd.live).id IS NULL
          OR ((cd.chk).id IS NOT NULL AND (cd.live).template_scope = 'global' AND (cd.chk).template_scope <> 'global')
        THEN cd.chk ELSE cd.live
      END AS r
    FROM candidates cd
  )
  SELECT
    parts.id, parts.name, parts.code, parts.area_id, parts.area_name, parts.area_code,
    (ch.r).id, (ch.r).template_scope, (ch.r).status,
    (ch.r).interval_km, (ch.r).interval_months,
    CASE WHEN h.sooner THEN COALESCE((ch.r).severe_interval_km, (ch.r).interval_km) ELSE (ch.r).interval_km END,
    CASE WHEN h.sooner THEN COALESCE((ch.r).severe_interval_months, (ch.r).interval_months) ELSE (ch.r).interval_months END,
    CASE WHEN (ch.r).id IS NULL THEN NULL
         WHEN h.sooner AND (ch.r).interval_km IS NULL AND (ch.r).interval_months IS NULL THEN 'only'
         WHEN h.sooner THEN 'sooner' ELSE 'same' END,
    (ch.r).source_type, (ch.r).confidence, (ch.r).evidence_url,
    (ch.r).manual_id, m.title, (ch.r).evidence_page,
    (ch.r).evidence_page - COALESCE(m.page_offset, 0),
    COALESCE(NULLIF(btrim((ch.r).applies_to), ''), substring((ch.r).task_name FROM '\(([^)]*)\)\s*$')),
    g.interval_km, g.interval_months,
    off_car.reason
  FROM parts
  LEFT JOIN off_car ON off_car.component_id = parts.id
  LEFT JOIN chosen ch ON ch.part_id = parts.id AND off_car.component_id IS NULL
  LEFT JOIN public.maintenance_manual m ON m.id = (ch.r).manual_id
  LEFT JOIN LATERAL (
    SELECT NOT COALESCE((ch.r).severe_same_as_normal, false)
       AND ((ch.r).severe_interval_km IS NOT NULL OR (ch.r).severe_interval_months IS NOT NULL) AS sooner
  ) h ON true
  LEFT JOIN LATERAL (
    SELECT t.interval_km, t.interval_months
    FROM public.maintenance_task_templates t
    WHERE t.component_id = parts.id AND t.template_scope = 'global' AND t.status = 'active'
      AND t.archived_at IS NULL AND COALESCE(t.frequency_kind, 'recurring') <> 'manual_only'
      AND (ch.r).template_scope <> 'global'
    ORDER BY t.updated_at DESC, t.id
    LIMIT 1
  ) g ON true
  WHERE (ch.r).id IS NOT NULL OR off_car.component_id IS NOT NULL
  ORDER BY parts.area_order NULLS LAST, parts.sort_order NULLS LAST, parts.name;
$function$;

-- 3. The whole section at a glance: every active part once, in one of three groups, and the models with their own
--    numbers. Every number on a card is counted from these same rows.
CREATE OR REPLACE FUNCTION public.mm_schedule_overview()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH rules AS (
    SELECT t.*, COALESCE(p.parent_id, p.id) AS family_id
    FROM public.maintenance_task_templates t
    LEFT JOIN public.vehicle_catalog vc ON vc.id = t.vehicle_catalog_id
    LEFT JOIN public.vehicle_platform p ON p.id = COALESCE(t.platform_id, vc.platform_id)
    WHERE t.component_id IS NOT NULL AND t.archived_at IS NULL AND t.status <> 'retired'
  ),
  live AS (
    SELECT * FROM rules
    WHERE status = 'active' AND COALESCE(frequency_kind, 'recurring') <> 'manual_only'
  ),
  parts AS (
    SELECT c.id, c.name, c.code, a.id AS area_id, a.name AS area_name, a.code AS area_code,
      c.sort_order, a.sort_order AS area_order,
      (SELECT count(*) FROM live l WHERE l.component_id = c.id AND l.template_scope <> 'global') AS own_rules,
      (SELECT count(DISTINCT l.family_id) FROM live l WHERE l.component_id = c.id AND l.template_scope IN ('platform', 'variant')) AS own_models,
      (SELECT count(*) FROM rules r WHERE r.component_id = c.id AND r.status IN ('draft', 'needs_checking')) AS not_live,
      (SELECT COALESCE(jsonb_agg(DISTINCT l.source_type), '[]'::jsonb) FROM live l WHERE l.component_id = c.id) AS sources,
      (SELECT COALESCE(jsonb_agg(DISTINCT l.confidence), '[]'::jsonb) FROM live l WHERE l.component_id = c.id) AS confidences,
      g.id AS everyone_id, g.interval_km, g.interval_months, g.severe_interval_km, g.severe_interval_months,
      g.source_type, g.confidence,
      CASE
        WHEN EXISTS (SELECT 1 FROM live l WHERE l.component_id = c.id) THEN 'scheduled'
        WHEN EXISTS (SELECT 1 FROM rules r WHERE r.component_id = c.id AND r.status = 'active' AND r.frequency_kind = 'manual_only') THEN 'as_needed'
        ELSE 'none'
      END AS grp
    FROM public.maintenance_service_categories c
    LEFT JOIN public.maintenance_service_categories a ON a.id = c.parent_id
    LEFT JOIN LATERAL (
      SELECT l.* FROM live l
      WHERE l.component_id = c.id AND l.template_scope = 'global'
      ORDER BY l.updated_at DESC, l.id LIMIT 1
    ) g ON true
    WHERE c.kind = 'component' AND c.status = 'active'
  )
  SELECT jsonb_build_object(
    'parts', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', id, 'name', name, 'code', code,
        'area_id', area_id, 'area_name', area_name, 'area_code', area_code,
        'group', grp, 'own_rules', own_rules, 'own_models', own_models, 'not_live', not_live,
        'sources', sources, 'confidences', confidences,
        'everyone', CASE WHEN everyone_id IS NULL THEN NULL ELSE jsonb_build_object(
          'rule_id', everyone_id, 'interval_km', interval_km, 'interval_months', interval_months,
          'severe_interval_km', severe_interval_km, 'severe_interval_months', severe_interval_months,
          'source_type', source_type, 'confidence', confidence) END
      ) ORDER BY area_order NULLS LAST, sort_order NULLS LAST, name), '[]'::jsonb) FROM parts),
    'models', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'platform_id', f.family_id, 'parts', f.parts, 'schedules', f.schedules, 'last_changed_at', f.changed
      )), '[]'::jsonb)
      FROM (
        SELECT l.family_id, count(DISTINCT l.component_id) AS parts, count(*) AS schedules, max(l.updated_at) AS changed
        FROM live l
        JOIN parts p ON p.id = l.component_id
        WHERE l.template_scope IN ('platform', 'variant') AND l.family_id IS NOT NULL
        GROUP BY l.family_id
      ) f),
    'review', jsonb_build_object(
      'pairs', (SELECT count(*) FROM public.maintenance_rule_conflict WHERE status = 'open'),
      'requests', (SELECT count(*) FROM public.catalog_governance_proposal
                   WHERE entity_table = 'maintenance_task_templates' AND status = 'pending'),
      'checking', (SELECT count(*) FROM rules r WHERE r.status = 'needs_checking'
                   AND NOT EXISTS (SELECT 1 FROM public.maintenance_rule_conflict k
                                   WHERE k.status = 'open' AND r.id IN (k.rule_id_a, k.rule_id_b))))
  );
$function$;

REVOKE ALL ON FUNCTION public.mm_car_schedule(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_car_schedule(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.mm_schedule_overview() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_schedule_overview() TO service_role;

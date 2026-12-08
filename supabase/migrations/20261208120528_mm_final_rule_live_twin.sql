-- Plan G1 (8 Dec 2026): the live rule a waiting rule would clash with. Editions of one book (HiAce 2018…2024, Hilux,
-- Pixis Van, Regius Ace) print the same schedule; once one edition's rule is live, trg_mtt_overlap_guard_before turns
-- every other edition's copy back to needs_checking, so the final checker's approval never "went live" and the rule
-- was closed as unclear. Same test as that guard. `same` = every interval figure is equal (a true copy).
CREATE OR REPLACE FUNCTION public.mm_final_rule_live_twin(p_rule_id uuid)
RETURNS TABLE(twin_id uuid, twin_manual_id uuid, twin_title text, same boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  SELECT o.id, o.manual_id, mo.title,
    (o.interval_km IS NOT DISTINCT FROM n.interval_km
      AND o.interval_months IS NOT DISTINCT FROM n.interval_months
      AND o.severe_interval_km IS NOT DISTINCT FROM n.severe_interval_km
      AND o.severe_interval_months IS NOT DISTINCT FROM n.severe_interval_months
      AND o.first_interval_km IS NOT DISTINCT FROM n.first_interval_km
      AND o.first_interval_months IS NOT DISTINCT FROM n.first_interval_months)
  FROM public.maintenance_task_templates n
  JOIN LATERAL (
    SELECT t.*
    FROM public.maintenance_task_templates t
    WHERE t.id <> n.id
      AND t.component_id = n.component_id
      AND t.template_scope = n.template_scope
      AND t.status = 'active'
      AND t.archived_at IS NULL
      AND public.mm_rule_target_key(t.template_scope, t.vehicle_catalog_id, t.platform_id, t.engine_family_id)
        = public.mm_rule_target_key(n.template_scope, n.vehicle_catalog_id, n.platform_id, n.engine_family_id)
      AND NOT (t.market IS NOT NULL AND n.market IS NOT NULL AND t.market <> n.market)
      AND int4range(COALESCE(t.year_from, 0), COALESCE(t.year_to, 9999), '[]')
        && int4range(COALESCE(n.year_from, 0), COALESCE(n.year_to, 9999), '[]')
      AND public.mm_classes_overlap(t.applicable_vehicle_classes, n.applicable_vehicle_classes)
      AND public.maintenance_rules_share_a_car(t.task_name, t.manual_id, n.task_name, n.manual_id, COALESCE(n.platform_id, t.platform_id))
    ORDER BY t.verified_at NULLS LAST
    LIMIT 1
  ) o ON true
  LEFT JOIN public.maintenance_manual mo ON mo.id = o.manual_id
  WHERE n.id = p_rule_id AND n.component_id IS NOT NULL;
$fn$;

REVOKE ALL ON FUNCTION public.mm_final_rule_live_twin(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_final_rule_live_twin(uuid) TO service_role;

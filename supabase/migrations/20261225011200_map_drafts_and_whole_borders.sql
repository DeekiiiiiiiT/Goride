-- Jamaica map: which areas have a border draft, and every piece of a border (not only the first) for the editor.
CREATE OR REPLACE FUNCTION geo.map_summary()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'geo', 'public'
AS $function$
  SELECT jsonb_build_object(
    'parishes', (SELECT count(*) FROM geo.boundaries WHERE status = 'active' AND admin_level = 1),
    'towns', (SELECT count(*) FROM geo.boundaries WHERE status = 'active' AND admin_level = 2),
    'communities', (SELECT count(*) FROM geo.boundaries WHERE status = 'active' AND admin_level = 3),
    'drafts', (SELECT count(*) FROM geo.boundary_versions WHERE status = 'draft'),
    'published_versions', (SELECT count(*) FROM geo.boundary_versions WHERE status = 'published'),
    'quality_issues', (SELECT count(*) FROM geo.quality_issues_mv WHERE severity <> 'info'),
    'pins', (SELECT count(*) FROM geo.places),
    'last_publish_at', (SELECT max(created_at) FROM geo.publish_log WHERE status = 'published'),
    'parishes_list', (
      SELECT COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.name), '[]'::jsonb)
      FROM (
        SELECT
          b.pcode,
          b.name,
          (SELECT count(*) FROM geo.boundaries t WHERE t.status = 'active' AND t.admin_level = 2 AND t.parent_pcode = b.pcode) AS towns,
          (SELECT count(*) FROM geo.boundaries c WHERE c.status = 'active' AND c.admin_level = 3 AND c.pcode LIKE b.pcode || '%') AS communities
        FROM geo.boundaries b
        WHERE b.status = 'active' AND b.admin_level = 1
      ) p
    ),
    'draft_list', (
      SELECT COALESCE(jsonb_agg(to_jsonb(d) ORDER BY d.created_at DESC), '[]'::jsonb)
      FROM (
        SELECT DISTINCT ON (b.pcode) b.pcode, b.name, b.admin_level, w.version, w.created_at
        FROM geo.boundary_versions w
        JOIN geo.boundaries b ON b.pcode = w.pcode
        WHERE w.status = 'draft' AND b.status = 'active'
        ORDER BY b.pcode, w.created_at DESC
      ) d
    ),
    'recent', (
      SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC), '[]'::jsonb)
      FROM (
        SELECT
          l.pcode,
          b.name,
          b.admin_level,
          v.version,
          v.source,
          l.created_at,
          l.actor_id
        FROM geo.publish_log l
        JOIN geo.boundaries b ON b.pcode = l.pcode
        LEFT JOIN geo.boundary_versions v ON v.id = l.version_id
        WHERE l.status = 'published'
        ORDER BY l.created_at DESC
        LIMIT 5
      ) r
    )
  );
$function$;

CREATE OR REPLACE FUNCTION geo.version_shape(p_pcode text, p_version_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'geo', 'delivery', 'public'
AS $function$
  SELECT jsonb_build_object(
    'pcode', v.pcode,
    'version_id', v.id,
    'version', v.version,
    'status', v.status,
    'vertex_count', ST_NPoints(v.geom),
    'rings', delivery.display_rings_json(COALESCE(v.geom_display, delivery.simplify_boundary_display(v.geom))),
    'edit_ring', COALESCE(delivery.geom_to_coverage_parts(v.geom)->0->'outer', '[]'::jsonb),
    'parts', delivery.geom_to_coverage_parts(v.geom)
  )
  FROM geo.boundary_versions v
  WHERE v.id = p_version_id
    AND v.pcode = p_pcode;
$function$;

-- The drafts a map file made that are still waiting, so a past file can be published later.
CREATE OR REPLACE FUNCTION geo.import_drafts(p_run_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'geo', 'public'
AS $function$
  SELECT COALESCE(jsonb_agg(to_jsonb(d) ORDER BY d.level, d.name), '[]'::jsonb)
  FROM (
    SELECT DISTINCT ON (b.pcode) b.pcode, b.name, b.admin_level AS level, v.id AS version_id
    FROM geo.boundary_versions v
    JOIN geo.boundaries b ON b.pcode = v.pcode
    WHERE v.status = 'draft'
      AND v.notes = 'Draft from import ' || p_run_id::text
    ORDER BY b.pcode, v.version DESC
  ) d;
$function$;

REVOKE ALL ON FUNCTION geo.import_drafts(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION geo.import_drafts(uuid) TO service_role;

NOTIFY pgrst, 'reload schema';

-- "Are this car's parts ready?" is worked out again only for the cars a change touches.
--
-- Until now one saved part marked everything, and every car was worked out again: up to 3 min 40 s, every 10 minutes.
-- Now a change writes down what it touched (a car, a family, an engine, a part group). The 10-minute job turns that into
-- cars and does only those. The nightly job still does every car. A change that can reach any car still marks all.
-- The result is the same as a full rebuild (supabase/tests/parts_readiness_by_car_checks.sql).
--
-- If you change parts_for_vehicle or the readiness rules in a later migration, end it with
--   SELECT private.mark_all_readiness();
--
-- The same job stores how many parts each car has per tier, so Dominion's health page no longer works out every car
-- while someone waits (it took 29 s of a 30 s limit).

CREATE TABLE private.variant_parts_readiness_marks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('all', 'car', 'near', 'group', 'platform', 'engine', 'model')),
  key text NOT NULL DEFAULT '',
  marked_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE private.variant_parts_readiness_marks IS
  'What changed since readiness was last worked out. near = every car that can borrow a part from this car.';
CREATE TABLE private.variant_part_tiers (
  variant_id uuid PRIMARY KEY,
  tiers jsonb NOT NULL
);
COMMENT ON TABLE private.variant_part_tiers IS 'Parts per tier for each car, as of the last time the car was worked out.';
ALTER TABLE private.variant_parts_readiness_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.variant_part_tiers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.variant_parts_readiness_marks, private.variant_part_tiers FROM PUBLIC, anon, authenticated, service_role;

-- The ten part types readiness looks at.
CREATE FUNCTION private.readiness_part_types() RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $$ SELECT ARRAY['ENG-OIL', 'ENG-SPARK', 'ENG-THERM', 'FILT-AIR', 'HVAC-CABIN', 'BRK-PADS', 'BELT-SERP', 'LGT-WIPER', 'BRK-ROTOR', 'SUS-SHOCK'] $$;

CREATE FUNCTION private.mark_all_readiness() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $$ INSERT INTO private.variant_parts_readiness_marks (kind) VALUES ('all') $$;

-- Argument 1: the columns that matter. Argument 2: the marks one changed row r leaves. An update leaves the marks of
-- both the old and the new row, and none when no column that matters changed.
CREATE FUNCTION private.mark_readiness() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_rows text;
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    PERFORM private.mark_all_readiness();
    RETURN NULL;
  END IF;
  v_rows := CASE TG_OP
    WHEN 'INSERT' THEN format('SELECT %s FROM new_rows', TG_ARGV[0])
    WHEN 'DELETE' THEN format('SELECT %s FROM old_rows', TG_ARGV[0])
    ELSE format('(SELECT %1$s FROM old_rows EXCEPT SELECT %1$s FROM new_rows) UNION ALL (SELECT %1$s FROM new_rows EXCEPT SELECT %1$s FROM old_rows)', TG_ARGV[0])
  END;
  EXECUTE format(
    'INSERT INTO private.variant_parts_readiness_marks (kind, key)
     SELECT DISTINCT m.kind, m.key FROM (%s) r CROSS JOIN LATERAL (VALUES %s) m(kind, key)
     WHERE m.kind IS NOT NULL AND m.key IS NOT NULL', v_rows, TG_ARGV[1]);
  RETURN NULL;
END;
$$;

CREATE TRIGGER readiness_marks_insert AFTER INSERT ON public.part_listing
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, interchange_group_id, vehicle_catalog_id, position, side, year_from, year_to, trust, origin, catalogue_number', '(''near'', r.vehicle_catalog_id::text)');
CREATE TRIGGER readiness_marks_update AFTER UPDATE ON public.part_listing
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, interchange_group_id, vehicle_catalog_id, position, side, year_from, year_to, trust, origin, catalogue_number', '(''near'', r.vehicle_catalog_id::text)');
CREATE TRIGGER readiness_marks_delete AFTER DELETE ON public.part_listing
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, interchange_group_id, vehicle_catalog_id, position, side, year_from, year_to, trust, origin, catalogue_number', '(''near'', r.vehicle_catalog_id::text)');
CREATE TRIGGER readiness_marks_truncate AFTER TRUNCATE ON public.part_listing FOR EACH STATEMENT EXECUTE FUNCTION private.mark_readiness();

CREATE TRIGGER readiness_marks_insert AFTER INSERT ON public.part_fit_derived
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, interchange_group_id, vehicle_catalog_id, position, side, year_from, year_to, status', '(''near'', r.vehicle_catalog_id::text)');
CREATE TRIGGER readiness_marks_update AFTER UPDATE ON public.part_fit_derived
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, interchange_group_id, vehicle_catalog_id, position, side, year_from, year_to, status', '(''near'', r.vehicle_catalog_id::text)');
CREATE TRIGGER readiness_marks_delete AFTER DELETE ON public.part_fit_derived
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, interchange_group_id, vehicle_catalog_id, position, side, year_from, year_to, status', '(''near'', r.vehicle_catalog_id::text)');
CREATE TRIGGER readiness_marks_truncate AFTER TRUNCATE ON public.part_fit_derived FOR EACH STATEMENT EXECUTE FUNCTION private.mark_readiness();

CREATE TRIGGER readiness_marks_insert AFTER INSERT ON public.part_listing_exclusion
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, interchange_group_id, vehicle_catalog_id, position, side, year_from, year_to', '(''car'', r.vehicle_catalog_id::text)');
CREATE TRIGGER readiness_marks_update AFTER UPDATE ON public.part_listing_exclusion
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, interchange_group_id, vehicle_catalog_id, position, side, year_from, year_to', '(''car'', r.vehicle_catalog_id::text)');
CREATE TRIGGER readiness_marks_delete AFTER DELETE ON public.part_listing_exclusion
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, interchange_group_id, vehicle_catalog_id, position, side, year_from, year_to', '(''car'', r.vehicle_catalog_id::text)');
CREATE TRIGGER readiness_marks_truncate AFTER TRUNCATE ON public.part_listing_exclusion FOR EACH STATEMENT EXECUTE FUNCTION private.mark_readiness();

CREATE TRIGGER readiness_marks_insert AFTER INSERT ON public.part_master
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, interchange_group_id, maintenance_component_id, catalog_decision, part_kind', '(''group'', r.interchange_group_id::text)');
CREATE TRIGGER readiness_marks_update AFTER UPDATE ON public.part_master
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, interchange_group_id, maintenance_component_id, catalog_decision, part_kind', '(''group'', r.interchange_group_id::text)');
CREATE TRIGGER readiness_marks_delete AFTER DELETE ON public.part_master
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, interchange_group_id, maintenance_component_id, catalog_decision, part_kind', '(''group'', r.interchange_group_id::text)');
CREATE TRIGGER readiness_marks_truncate AFTER TRUNCATE ON public.part_master FOR EACH STATEMENT EXECUTE FUNCTION private.mark_readiness();

CREATE TRIGGER readiness_marks_insert AFTER INSERT ON public.part_interchange_group
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, fit_scope', '(''group'', r.id::text)');
CREATE TRIGGER readiness_marks_update AFTER UPDATE ON public.part_interchange_group
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, fit_scope', '(''group'', r.id::text)');
CREATE TRIGGER readiness_marks_delete AFTER DELETE ON public.part_interchange_group
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, fit_scope', '(''group'', r.id::text)');
CREATE TRIGGER readiness_marks_truncate AFTER TRUNCATE ON public.part_interchange_group FOR EACH STATEMENT EXECUTE FUNCTION private.mark_readiness();

CREATE TRIGGER readiness_marks_insert AFTER INSERT ON public.catalog_component_applicability
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, scope, vehicle_catalog_id, platform_id, engine_family_id, component_id, applicable', '(''car'', r.vehicle_catalog_id::text), (''platform'', r.platform_id::text), (''engine'', r.engine_family_id::text)');
CREATE TRIGGER readiness_marks_update AFTER UPDATE ON public.catalog_component_applicability
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, scope, vehicle_catalog_id, platform_id, engine_family_id, component_id, applicable', '(''car'', r.vehicle_catalog_id::text), (''platform'', r.platform_id::text), (''engine'', r.engine_family_id::text)');
CREATE TRIGGER readiness_marks_delete AFTER DELETE ON public.catalog_component_applicability
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, scope, vehicle_catalog_id, platform_id, engine_family_id, component_id, applicable', '(''car'', r.vehicle_catalog_id::text), (''platform'', r.platform_id::text), (''engine'', r.engine_family_id::text)');
CREATE TRIGGER readiness_marks_truncate AFTER TRUNCATE ON public.catalog_component_applicability FOR EACH STATEMENT EXECUTE FUNCTION private.mark_readiness();

CREATE TRIGGER readiness_marks_insert AFTER INSERT ON public.catalog_spec_value
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, spec_key, scope, vehicle_catalog_id, platform_id, engine_family_id, trust, value', '(''car'', r.vehicle_catalog_id::text), (''platform'', r.platform_id::text), (''engine'', r.engine_family_id::text)');
CREATE TRIGGER readiness_marks_update AFTER UPDATE ON public.catalog_spec_value
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, spec_key, scope, vehicle_catalog_id, platform_id, engine_family_id, trust, value', '(''car'', r.vehicle_catalog_id::text), (''platform'', r.platform_id::text), (''engine'', r.engine_family_id::text)');
CREATE TRIGGER readiness_marks_delete AFTER DELETE ON public.catalog_spec_value
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, spec_key, scope, vehicle_catalog_id, platform_id, engine_family_id, trust, value', '(''car'', r.vehicle_catalog_id::text), (''platform'', r.platform_id::text), (''engine'', r.engine_family_id::text)');
CREATE TRIGGER readiness_marks_truncate AFTER TRUNCATE ON public.catalog_spec_value FOR EACH STATEMENT EXECUTE FUNCTION private.mark_readiness();

CREATE TRIGGER readiness_marks_insert AFTER INSERT ON public.vehicle_catalog
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, make, model, platform_id, engine_family_id, chassis_code, production_start_year', '(''car'', r.id::text), (''platform'', r.platform_id::text), (''engine'', r.engine_family_id::text), (''model'', lower(r.make) || ''|'' || lower(r.model))');
CREATE TRIGGER readiness_marks_update AFTER UPDATE ON public.vehicle_catalog
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, make, model, platform_id, engine_family_id, chassis_code, production_start_year', '(''car'', r.id::text), (''platform'', r.platform_id::text), (''engine'', r.engine_family_id::text), (''model'', lower(r.make) || ''|'' || lower(r.model))');
CREATE TRIGGER readiness_marks_delete AFTER DELETE ON public.vehicle_catalog
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, make, model, platform_id, engine_family_id, chassis_code, production_start_year', '(''car'', r.id::text), (''platform'', r.platform_id::text), (''engine'', r.engine_family_id::text), (''model'', lower(r.make) || ''|'' || lower(r.model))');
CREATE TRIGGER readiness_marks_truncate AFTER TRUNCATE ON public.vehicle_catalog FOR EACH STATEMENT EXECUTE FUNCTION private.mark_readiness();

CREATE TRIGGER readiness_marks_insert AFTER INSERT ON public.vehicle_platform
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, parent_id', '(''platform'', r.id::text), (''platform'', r.parent_id::text)');
CREATE TRIGGER readiness_marks_update AFTER UPDATE ON public.vehicle_platform
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, parent_id', '(''platform'', r.id::text), (''platform'', r.parent_id::text)');
CREATE TRIGGER readiness_marks_delete AFTER DELETE ON public.vehicle_platform
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, parent_id', '(''platform'', r.id::text), (''platform'', r.parent_id::text)');
CREATE TRIGGER readiness_marks_truncate AFTER TRUNCATE ON public.vehicle_platform FOR EACH STATEMENT EXECUTE FUNCTION private.mark_readiness();

CREATE TRIGGER readiness_marks_insert AFTER INSERT ON public.platform_component_link
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, platform_a_id, platform_b_id, scope, maintenance_component_id, position, side, platform_a_year_from, platform_a_year_to, platform_b_year_from, platform_b_year_to', '(''platform'', r.platform_a_id::text), (''platform'', r.platform_b_id::text)');
CREATE TRIGGER readiness_marks_update AFTER UPDATE ON public.platform_component_link
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, platform_a_id, platform_b_id, scope, maintenance_component_id, position, side, platform_a_year_from, platform_a_year_to, platform_b_year_from, platform_b_year_to', '(''platform'', r.platform_a_id::text), (''platform'', r.platform_b_id::text)');
CREATE TRIGGER readiness_marks_delete AFTER DELETE ON public.platform_component_link
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, platform_a_id, platform_b_id, scope, maintenance_component_id, position, side, platform_a_year_from, platform_a_year_to, platform_b_year_from, platform_b_year_to', '(''platform'', r.platform_a_id::text), (''platform'', r.platform_b_id::text)');
CREATE TRIGGER readiness_marks_truncate AFTER TRUNCATE ON public.platform_component_link FOR EACH STATEMENT EXECUTE FUNCTION private.mark_readiness();

CREATE TRIGGER readiness_marks_insert AFTER INSERT ON public.platform_feature_flags
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('name, enabled', '(CASE WHEN r.name = ''parts_auto_match_enabled'' THEN ''all'' END, '''')');
CREATE TRIGGER readiness_marks_update AFTER UPDATE ON public.platform_feature_flags
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('name, enabled', '(CASE WHEN r.name = ''parts_auto_match_enabled'' THEN ''all'' END, '''')');
CREATE TRIGGER readiness_marks_delete AFTER DELETE ON public.platform_feature_flags
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('name, enabled', '(CASE WHEN r.name = ''parts_auto_match_enabled'' THEN ''all'' END, '''')');
CREATE TRIGGER readiness_marks_truncate AFTER TRUNCATE ON public.platform_feature_flags FOR EACH STATEMENT EXECUTE FUNCTION private.mark_readiness();

CREATE TRIGGER readiness_marks_insert AFTER INSERT ON public.spec_key
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('key, component_id', '(''all'', '''')');
CREATE TRIGGER readiness_marks_update AFTER UPDATE ON public.spec_key
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('key, component_id', '(''all'', '''')');
CREATE TRIGGER readiness_marks_delete AFTER DELETE ON public.spec_key
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('key, component_id', '(''all'', '''')');
CREATE TRIGGER readiness_marks_truncate AFTER TRUNCATE ON public.spec_key FOR EACH STATEMENT EXECUTE FUNCTION private.mark_readiness();

CREATE TRIGGER readiness_marks_insert AFTER INSERT ON public.maintenance_service_categories
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, op_code', '(CASE WHEN r.op_code = ANY (private.readiness_part_types()) THEN ''all'' END, '''')');
CREATE TRIGGER readiness_marks_update AFTER UPDATE ON public.maintenance_service_categories
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, op_code', '(CASE WHEN r.op_code = ANY (private.readiness_part_types()) THEN ''all'' END, '''')');
CREATE TRIGGER readiness_marks_delete AFTER DELETE ON public.maintenance_service_categories
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT
  EXECUTE FUNCTION private.mark_readiness('id, op_code', '(CASE WHEN r.op_code = ANY (private.readiness_part_types()) THEN ''all'' END, '''')');
CREATE TRIGGER readiness_marks_truncate AFTER TRUNCATE ON public.maintenance_service_categories FOR EACH STATEMENT EXECUTE FUNCTION private.mark_readiness();

-- The cars a set of marks reaches. NULL = every car.
CREATE FUNCTION private.readiness_cars(p_marks bigint[]) RETURNS uuid[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_cars uuid[];
BEGIN
  IF EXISTS (SELECT 1 FROM private.variant_parts_readiness_marks m WHERE m.id = ANY (p_marks) AND m.kind = 'all') THEN
    RETURN NULL;
  END IF;
  WITH marks AS (
    SELECT DISTINCT m.kind, m.key FROM private.variant_parts_readiness_marks m WHERE m.id = ANY (p_marks)
  ), source AS (
    -- Cars whose own parts changed: any car that can borrow from them is touched too.
    SELECT m.key::uuid AS id FROM marks m WHERE m.kind = 'near'
    UNION
    SELECT pl.vehicle_catalog_id FROM marks m JOIN public.part_listing pl ON pl.interchange_group_id = m.key::uuid WHERE m.kind = 'group'
    UNION
    SELECT d.vehicle_catalog_id FROM marks m JOIN public.part_fit_derived d ON d.interchange_group_id = m.key::uuid WHERE m.kind = 'group'
  ), source_car AS (
    SELECT vc.id, vc.make, vc.model, vc.platform_id, vc.engine_family_id FROM public.vehicle_catalog vc JOIN source s ON s.id = vc.id
  ), platforms AS (
    SELECT m.key::uuid AS id FROM marks m WHERE m.kind = 'platform'
    UNION SELECT s.platform_id FROM source_car s WHERE s.platform_id IS NOT NULL
  ), around AS (
    -- A platform, its parent, its children, its siblings, and the ones it shares parts with.
    SELECT p.id FROM platforms p
    UNION SELECT o.id FROM platforms p JOIN public.vehicle_platform mine ON mine.id = p.id
      JOIN public.vehicle_platform o ON o.id = mine.parent_id OR o.parent_id = mine.id OR o.parent_id = mine.parent_id
    UNION SELECT CASE WHEN l.platform_a_id = p.id THEN l.platform_b_id ELSE l.platform_a_id END
      FROM platforms p JOIN public.platform_component_link l ON p.id IN (l.platform_a_id, l.platform_b_id)
  ), engines AS (
    SELECT m.key::uuid AS id FROM marks m WHERE m.kind = 'engine'
    UNION SELECT s.engine_family_id FROM source_car s WHERE s.engine_family_id IS NOT NULL
  ), models AS (
    SELECT m.key FROM marks m WHERE m.kind = 'model'
    UNION SELECT lower(s.make) || '|' || lower(s.model) FROM source_car s
  )
  SELECT coalesce(array_agg(x.id), '{}') INTO v_cars FROM (
    SELECT m.key::uuid AS id FROM marks m WHERE m.kind = 'car'
    UNION SELECT s.id FROM source s
    UNION SELECT vc.id FROM public.vehicle_catalog vc JOIN around a ON a.id = vc.platform_id
    UNION SELECT vc.id FROM public.vehicle_catalog vc JOIN engines e ON e.id = vc.engine_family_id
    UNION SELECT vc.id FROM public.vehicle_catalog vc JOIN models o ON o.key = lower(vc.make) || '|' || lower(vc.model)
  ) x WHERE x.id IS NOT NULL;
  -- One by one is no quicker than all at once when it is most of them.
  IF cardinality(v_cars) > (SELECT count(*) FROM public.vehicle_catalog) / 2 THEN
    RETURN NULL;
  END IF;
  RETURN v_cars;
END;
$$;

-- The rules themselves are unchanged; they can now be asked for some cars only.
CREATE OR REPLACE FUNCTION private.variant_parts_readiness_rows_for(p_cars uuid[])
 RETURNS TABLE(variant_id uuid, components_ready integer, ready boolean, cells jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH core AS (
    SELECT v.op_code
    FROM (VALUES ('ENG-OIL'::text), ('ENG-SPARK'::text), ('ENG-THERM'::text), ('FILT-AIR'::text), ('HVAC-CABIN'::text),
                 ('BRK-PADS'::text), ('BELT-SERP'::text), ('LGT-WIPER'::text), ('BRK-ROTOR'::text), ('SUS-SHOCK'::text)) v(op_code)
  ), comp AS (
    SELECT c.id, c.op_code
    FROM maintenance_service_categories c
    JOIN core ON core.op_code = c.op_code
  ), na AS (
    SELECT DISTINCT ON (vc.id, comp.op_code) vc.id AS variant_id, comp.op_code, a.applicable
    FROM vehicle_catalog vc
    CROSS JOIN comp
    JOIN catalog_component_applicability a ON a.component_id = comp.id
    LEFT JOIN vehicle_platform mine ON mine.id = vc.platform_id
    WHERE (p_cars IS NULL OR vc.id = ANY (p_cars))
      AND ((a.scope = 'variant'::text AND a.vehicle_catalog_id = vc.id)
       OR (a.scope = 'platform'::text AND (a.platform_id = vc.platform_id OR a.platform_id = mine.parent_id))
       OR (a.scope = 'engine_family'::text AND a.engine_family_id = vc.engine_family_id))
    ORDER BY vc.id, comp.op_code, CASE a.scope WHEN 'variant'::text THEN 1 WHEN 'platform'::text THEN 2 ELSE 3 END
  ), spec_hit AS (
    SELECT DISTINCT vc.id AS variant_id, c.op_code
    FROM vehicle_catalog vc
    JOIN catalog_spec_value sv ON true
    JOIN spec_key sk ON sk.key = sv.spec_key
    JOIN maintenance_service_categories c ON c.id = sk.component_id
    JOIN core ON core.op_code = c.op_code
    LEFT JOIN vehicle_platform mine ON mine.id = vc.platform_id
    WHERE (p_cars IS NULL OR vc.id = ANY (p_cars))
      AND sv.trust = 'confirmed'::text
      AND COALESCE(btrim(sv.value), ''::text) <> ''::text
      AND ((sv.scope = 'variant'::text AND sv.vehicle_catalog_id = vc.id)
        OR (sv.scope = 'platform'::text AND (sv.platform_id = vc.platform_id OR sv.platform_id = mine.parent_id))
        OR (sv.scope = 'engine_family'::text AND sv.engine_family_id = vc.engine_family_id))
  ), hits AS (
    SELECT vc.id AS variant_id,
           comp.op_code,
           (bool_or(p.tier >= 1 AND p.tier <= 3 AND (pm.catalog_decision = 'confirmed'::text OR EXISTS (
              SELECT 1 FROM part_listing pl
              WHERE pl.vehicle_catalog_id = vc.id AND pl.interchange_group_id = pm.interchange_group_id AND pl.trust = 'confirmed'::text)))
            OR bool_or(sh.op_code IS NOT NULL)) AS verified,
           bool_or(p.part_id IS NOT NULL AND pm.catalog_decision IS DISTINCT FROM 'rejected'::text AND p.tier >= 1 AND p.tier <= 3) AS any_part,
           bool_or(na.applicable = false) AS not_applicable
    FROM vehicle_catalog vc
    CROSS JOIN comp
    LEFT JOIN LATERAL parts_for_vehicle(vc.id, comp.id, NULL::integer) p(tier, part_id, part_name, oem_part_number, manufacturer,
      part_kind, fit_scope, rule_source, "position", interchange_group_id, maintenance_component_id, category_id, sister_names,
      source_make, reference_oem, reference_manufacturer, also_known_as, confirmed_installs, description, evidence_url,
      match_reason_code, match_reason_params, match_status, fit_source, via, part_badge_code, part_badge_params, derived_id,
      side, wva, checking_note, catalogue_number) ON true
    LEFT JOIN part_master pm ON pm.id = p.part_id
    LEFT JOIN na ON na.variant_id = vc.id AND na.op_code = comp.op_code
    LEFT JOIN spec_hit sh ON sh.variant_id = vc.id AND sh.op_code = comp.op_code
    WHERE p_cars IS NULL OR vc.id = ANY (p_cars)
    GROUP BY vc.id, comp.op_code
  ), rolled AS (
    SELECT hits.variant_id,
           (count(*) FILTER (WHERE hits.verified OR hits.not_applicable))::integer AS components_ready,
           jsonb_object_agg(hits.op_code, CASE
             WHEN hits.verified THEN 'verified'::text
             WHEN hits.not_applicable THEN 'not_applicable'::text
             WHEN hits.any_part THEN 'unverified'::text
             ELSE 'missing'::text
           END) AS cells
    FROM hits
    GROUP BY hits.variant_id
  )
  SELECT variant_id, components_ready, components_ready = (SELECT count(*) FROM core) AS ready, cells
  FROM rolled;
$function$;

CREATE OR REPLACE FUNCTION private.variant_parts_readiness_rows()
RETURNS TABLE(variant_id uuid, components_ready integer, ready boolean, cells jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$ SELECT * FROM private.variant_parts_readiness_rows_for(NULL) $$;

-- NULL = every car.
CREATE FUNCTION private.refresh_readiness_for(p_cars uuid[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  IF cardinality(p_cars) = 0 THEN
    RETURN;
  END IF;
  -- Worked out first, so the tables are only locked for the write.
  CREATE TEMP TABLE IF NOT EXISTS _vpr_rows (variant_id uuid PRIMARY KEY, components_ready integer, ready boolean, cells jsonb)
    ON COMMIT DROP;
  CREATE TEMP TABLE IF NOT EXISTS _vpr_tiers (variant_id uuid PRIMARY KEY, tiers jsonb) ON COMMIT DROP;
  TRUNCATE pg_temp._vpr_rows, pg_temp._vpr_tiers;
  INSERT INTO pg_temp._vpr_rows SELECT r.variant_id, r.components_ready, r.ready, r.cells
  FROM private.variant_parts_readiness_rows_for(p_cars) r;
  INSERT INTO pg_temp._vpr_tiers
  SELECT vc.id, coalesce((SELECT jsonb_object_agg(t.tier::text, t.cnt)
    FROM (SELECT pf.tier, count(*) AS cnt FROM public.parts_for_vehicle(vc.id, NULL, vc.production_start_year) pf GROUP BY pf.tier) t), '{}'::jsonb)
  FROM public.vehicle_catalog vc WHERE p_cars IS NULL OR vc.id = ANY (p_cars);

  DELETE FROM public.variant_parts_readiness t
  WHERE (p_cars IS NULL OR t.variant_id = ANY (p_cars)) AND NOT EXISTS (SELECT 1 FROM pg_temp._vpr_rows n WHERE n.variant_id = t.variant_id);
  DELETE FROM private.variant_part_tiers t
  WHERE (p_cars IS NULL OR t.variant_id = ANY (p_cars)) AND NOT EXISTS (SELECT 1 FROM pg_temp._vpr_tiers n WHERE n.variant_id = t.variant_id);

  INSERT INTO public.variant_parts_readiness AS t (variant_id, components_ready, ready, cells)
  SELECT n.variant_id, n.components_ready, n.ready, n.cells FROM pg_temp._vpr_rows n
  ON CONFLICT (variant_id) DO UPDATE
    SET components_ready = excluded.components_ready, ready = excluded.ready, cells = excluded.cells
    WHERE (t.components_ready, t.ready, t.cells) IS DISTINCT FROM (excluded.components_ready, excluded.ready, excluded.cells);
  INSERT INTO private.variant_part_tiers AS t (variant_id, tiers) SELECT n.variant_id, n.tiers FROM pg_temp._vpr_tiers n
  ON CONFLICT (variant_id) DO UPDATE SET tiers = excluded.tiers WHERE t.tiers IS DISTINCT FROM excluded.tiers;
END;
$$;

CREATE OR REPLACE FUNCTION public.refresh_variant_parts_readiness_now() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $$ SELECT private.refresh_readiness_for(NULL) $$;

-- Every save calls this. The tables themselves write down what changed now, so there is nothing left to do here.
CREATE OR REPLACE FUNCTION public.refresh_variant_parts_readiness() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $$ SELECT $$;

-- Every 10 minutes. Returns whether there was anything to do.
CREATE OR REPLACE FUNCTION public.refresh_variant_parts_readiness_if_dirty() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_marks bigint[];
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtext('parts-readiness')) THEN
    RETURN false; -- The nightly run is busy with every car. The marks wait.
  END IF;
  SELECT array_agg(m.id) INTO v_marks FROM private.variant_parts_readiness_marks m;
  IF v_marks IS NULL THEN
    RETURN false;
  END IF;
  PERFORM private.refresh_readiness_for(private.readiness_cars(v_marks));
  -- Only what was read: a change saved meanwhile keeps its mark.
  DELETE FROM private.variant_parts_readiness_marks m WHERE m.id = ANY (v_marks);
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.refresh_catalog_demand_and_readiness() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_marks bigint[];
BEGIN
  PERFORM public.refresh_catalog_variant_demand();
  PERFORM pg_advisory_xact_lock(hashtext('parts-readiness'));
  SELECT array_agg(m.id) INTO v_marks FROM private.variant_parts_readiness_marks m;
  PERFORM private.refresh_readiness_for(NULL);
  DELETE FROM private.variant_parts_readiness_marks m WHERE m.id = ANY (v_marks);
END;
$$;

CREATE OR REPLACE FUNCTION public.part_match_health(p_vehicle_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      SELECT coalesce(jsonb_object_agg(t.tier, t.cnt), '{}'::jsonb)
      FROM (
        -- One car is worked out now. For all cars the stored counts are added up; only the newest few cars that have
        -- none yet are worked out here.
        SELECT x.tier, sum(x.cnt) AS cnt
        FROM (
          SELECT pf.tier::text AS tier, count(*) AS cnt
          FROM (
            SELECT vc.id, vc.production_start_year
            FROM public.vehicle_catalog_live vc
            WHERE vc.id = p_vehicle_id
               OR (p_vehicle_id IS NULL AND NOT EXISTS (SELECT 1 FROM private.variant_part_tiers s WHERE s.variant_id = vc.id))
            ORDER BY vc.created_at DESC
            LIMIT 20
          ) car
          CROSS JOIN LATERAL public.parts_for_vehicle(car.id, NULL, car.production_start_year) pf
          GROUP BY pf.tier
          UNION ALL
          SELECT e.key, e.value::bigint
          FROM private.variant_part_tiers s
          JOIN public.vehicle_catalog_live vc ON vc.id = s.variant_id
          CROSS JOIN LATERAL jsonb_each_text(s.tiers) e
          WHERE p_vehicle_id IS NULL
        ) x
        GROUP BY x.tier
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
$function$;

REVOKE ALL ON FUNCTION private.readiness_part_types(), private.mark_all_readiness(), private.mark_readiness(),
  private.readiness_cars(bigint[]), private.variant_parts_readiness_rows_for(uuid[]), private.variant_parts_readiness_rows(),
  private.refresh_readiness_for(uuid[]) FROM PUBLIC, anon, authenticated, service_role;

DROP TABLE private.variant_parts_readiness_dirty;
-- The next 10-minute run does every car once, which also fills in the stored part counts.
SELECT private.mark_all_readiness();

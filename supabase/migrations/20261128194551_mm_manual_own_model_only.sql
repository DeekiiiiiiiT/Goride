-- A manual fills only its own vehicle (owner, 28 Nov 2026).
--
-- "The only vehicle that should get filled out by the manual or note is the vehicle for the manual or note."
-- A catalogue family can hold badge twins (the Toyota Roomy family also holds the Toyota Tank, Daihatsu Thor and
-- Subaru Justy), and each twin has its own manual. Before, a value approved from the Roomy book was written to every
-- car of the family, twins included, and a schedule rule from a Roomy note applied to the twins too.
--
-- Now a manual keeps the make and model it is for. A value can only be approved onto a car of that make and model,
-- a schedule rule from a manual only applies to cars of that make and model, and a shared rule only goes to a
-- family that has cars of that model.

ALTER TABLE public.maintenance_manual
  ADD COLUMN IF NOT EXISTS make text,
  ADD COLUMN IF NOT EXISTS model text;

COMMENT ON COLUMN public.maintenance_manual.make IS 'The make the book is for, in the catalogue''s words (Toyota). Only cars of this make and model are filled.';
COMMENT ON COLUMN public.maintenance_manual.model IS 'The model the book is for, in the catalogue''s words (Roomy). Badge twins in the same family are never filled.';

-- Books saved before this: the main car of their main family (most catalogue cars, then by name).
WITH counts AS (
  SELECT m.id AS manual_id, vc.make, vc.model, count(*) AS n
  FROM public.maintenance_manual m
  JOIN public.vehicle_platform p ON COALESCE(p.parent_id, p.id) = m.platform_id
  JOIN public.vehicle_catalog vc ON vc.platform_id = p.id
  WHERE m.make IS NULL AND vc.make IS NOT NULL AND vc.model IS NOT NULL
  GROUP BY m.id, vc.make, vc.model
), best AS (
  SELECT DISTINCT ON (manual_id) manual_id, make, model
  FROM counts
  ORDER BY manual_id, n DESC, make, model
)
UPDATE public.maintenance_manual m
SET make = b.make, model = b.model
FROM best b
WHERE b.manual_id = m.id;

-- Whether a car is the vehicle a manual is for. A manual with no make kept (none should be left) fits any car.
CREATE OR REPLACE FUNCTION public.maintenance_manual_fits_car(p_manual_id uuid, p_catalog_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
-- Definer: the schedule resolvers run as the signed-in user, who cannot read manuals; this answers yes/no only.
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((
    SELECT m.make IS NULL
        OR (lower(btrim(vc.make)) = lower(btrim(m.make)) AND lower(btrim(vc.model)) = lower(btrim(m.model)))
    FROM public.maintenance_manual m
    JOIN public.vehicle_catalog vc ON vc.id = p_catalog_id
    WHERE m.id = p_manual_id
  ), true);
$$;

REVOKE ALL ON FUNCTION public.maintenance_manual_fits_car(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_fits_car(uuid, uuid) TO authenticated, service_role;

DO $do$
DECLARE
  v_def text;
  v_old text;
  v_new text;
BEGIN
  -- 1. A value is approved only onto cars of the manual's own make and model.
  v_def := pg_get_functiondef('public.maintenance_manual_spec_approve(uuid, uuid[], uuid)'::regprocedure);
  v_old := 'OR vc.platform_id = ANY (m.extra_platform_ids) OR p.parent_id = ANY (m.extra_platform_ids))';
  v_new := v_old || E'\n        AND (m.make IS NULL OR (lower(btrim(vc.make)) = lower(btrim(m.make)) AND lower(btrim(vc.model)) = lower(btrim(m.model))))';
  IF position('lower(btrim(vc.make)) = lower(btrim(m.make))' IN v_def) = 0 THEN
    IF position(v_old IN v_def) = 0 THEN
      RAISE EXCEPTION 'maintenance_manual_spec_approve: family check not found';
    END IF;
    EXECUTE replace(v_def, v_old, v_new);
  END IF;

  -- 2. A part rule made from a manual only applies to cars of that manual's make and model.
  v_def := pg_get_functiondef('public.mm_pick_part_rule(uuid, uuid, uuid, uuid, uuid, text, integer, text[])'::regprocedure);
  v_old := 'AND public.mm_part_rule_rank(';
  v_new := 'AND (t.manual_id IS NULL OR p_catalog_id IS NULL OR public.maintenance_manual_fits_car(t.manual_id, p_catalog_id))'
        || E'\n    ' || v_old;
  IF position('maintenance_manual_fits_car' IN v_def) = 0 THEN
    IF position(v_old IN v_def) = 0 THEN
      RAISE EXCEPTION 'mm_pick_part_rule: rank check not found';
    END IF;
    EXECUTE replace(v_def, v_old, v_new);
  END IF;

  -- 3. The same for a rule with no part (the plain schedule list of a car).
  v_def := pg_get_functiondef('public.schedule_for_variant(uuid, integer)'::regprocedure);
  v_old := 'AND t.component_id IS NULL';
  v_new := v_old || E'\n      AND (t.manual_id IS NULL OR public.maintenance_manual_fits_car(t.manual_id, cat.id))';
  IF position('maintenance_manual_fits_car' IN v_def) = 0 THEN
    IF position(v_old IN v_def) = 0 THEN
      RAISE EXCEPTION 'schedule_for_variant: part check not found';
    END IF;
    EXECUTE replace(v_def, v_old, v_new);
  END IF;

  -- 4. A shared rule only goes to a family that has cars of the manual's model.
  v_def := pg_get_functiondef('public.maintenance_manual_share_rules(uuid)'::regprocedure);
  v_old := 'CONTINUE WHEN NOT public.maintenance_rule_fits_family(v_rule.task_name, v_family);';
  v_new := v_old || E'\n      CONTINUE WHEN v_manual.make IS NOT NULL AND NOT EXISTS (\n'
        || E'        SELECT 1 FROM public.vehicle_catalog vc JOIN public.vehicle_platform vp ON vp.id = vc.platform_id\n'
        || E'        WHERE COALESCE(vp.parent_id, vp.id) = v_family\n'
        || E'          AND lower(btrim(vc.make)) = lower(btrim(v_manual.make)) AND lower(btrim(vc.model)) = lower(btrim(v_manual.model)));';
  IF position('lower(btrim(v_manual.make))' IN v_def) = 0 THEN
    IF position(v_old IN v_def) = 0 THEN
      RAISE EXCEPTION 'maintenance_manual_share_rules: family check not found';
    END IF;
    EXECUTE replace(v_def, v_old, v_new);
  END IF;
END;
$do$;

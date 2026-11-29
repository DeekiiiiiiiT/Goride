-- Paste into the Supabase SQL editor, all at once, with nothing highlighted. Part 1 = migration 20261128194551_mm_manual_own_model_only; part 2 = one-off: put back the values the Roomy books wrote onto the Tank, Thor and Justy; last line = logbook.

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

-- One-off: put back every value a manual wrote onto a car that is not the manual's own make and model (the Roomy
-- books wrote onto the Toyota Tank, Daihatsu Thor and Subaru Justy). Each car gets the value it had before the first
-- such write (History keeps it); a value that did not exist before is removed. The manual's own cars keep theirs.
DO $undo$
DECLARE
  w record;
  v_restored integer := 0;
  v_removed integer := 0;
  v_rows integer;
BEGIN
  -- Every wrong write: an approval History row whose car is not the vehicle of the manual it came from.
  CREATE TEMP TABLE mm_wrong ON COMMIT DROP AS
  SELECT l.id, l.at, l.table_name, l.row_id::uuid AS car_id, l.before, l.after,
         (l.after ->> 'manual_id')::uuid AS manual_id,
         COALESCE(l.after ->> 'column', l.after ->> 'spec_key', l.after ->> 'position') AS k,
         l.after ->> 'size' AS size
  FROM public.dominion_audit_log l
  WHERE l.action = 'spec_approve'
    AND l.after ? 'manual_id'
    AND NOT public.maintenance_manual_fits_car((l.after ->> 'manual_id')::uuid, l.row_id::uuid);

  -- The value before the FIRST write, per car and field.
  FOR w IN
    SELECT DISTINCT ON (table_name, car_id, k, COALESCE(size, '')) *
    FROM mm_wrong
    ORDER BY table_name, car_id, k, COALESCE(size, ''), at, id
  LOOP
    IF w.table_name = 'vehicle_catalog' THEN
      EXECUTE format('UPDATE public.vehicle_catalog SET %I = $1::numeric WHERE id = $2', w.k)
        USING NULLIF(w.before ->> 'value', ''), w.car_id;
      v_restored := v_restored + 1;

    ELSIF w.table_name = 'catalog_spec_value' THEN
      IF COALESCE(w.before ->> 'value', '') = '' THEN
        DELETE FROM public.catalog_spec_value
        WHERE scope = 'variant' AND spec_key = w.k AND vehicle_catalog_id = w.car_id;
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        v_removed := v_removed + v_rows;
      ELSE
        UPDATE public.catalog_spec_value
        SET value = w.before ->> 'value',
            trust = 'needs_checking',
            trust_route = NULL,
            evidence_url = NULL,
            source_note = 'Put back on 28 Nov 2026: a manual for another model had overwritten it. Not checked.'
        WHERE scope = 'variant' AND spec_key = w.k AND vehicle_catalog_id = w.car_id;
        v_restored := v_restored + 1;
      END IF;

    ELSIF w.table_name = 'vehicle_tyre' THEN
      IF COALESCE(w.before ->> 'value', '') <> '' AND split_part(w.before ->> 'value', ' ', 1) = w.size THEN
        -- The tyre was in the catalogue before: keep it, without the wrong manual as its source.
        UPDATE public.vehicle_tyre
        SET manual_id = NULL, evidence_page = NULL, evidence_url = NULL,
            source_note = 'Put back on 28 Nov 2026: a manual for another model had been named as its source.',
            updated_at = now()
        WHERE vehicle_catalog_id = w.car_id AND position = w.k AND size = w.size;
        v_restored := v_restored + 1;
      ELSE
        DELETE FROM public.vehicle_tyre
        WHERE vehicle_catalog_id = w.car_id AND position = w.k AND size = w.size AND manual_id = w.manual_id;
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        v_removed := v_removed + v_rows;
      END IF;

    ELSIF w.table_name = 'vehicle_bulb' THEN
      DELETE FROM public.vehicle_bulb
      WHERE vehicle_catalog_id = w.car_id AND position = w.k AND manual_id = w.manual_id;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      v_removed := v_removed + v_rows;
    END IF;

    INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    VALUES (NULL, 'spec_restore', w.table_name, w.car_id::text,
            jsonb_build_object('field', w.k, 'wrongly_from_manual', w.manual_id),
            jsonb_build_object('field', w.k, 'value', w.before ->> 'value', 'note', 'the car is not the manual''s own model'));
  END LOOP;

  -- No manual value stays ticked on a car that is not its own vehicle.
  UPDATE public.maintenance_manual_spec_row s
  SET version_ids = ARRAY(
        SELECT v FROM unnest(s.version_ids) AS v WHERE public.maintenance_manual_fits_car(s.manual_id, v)
      ),
      updated_at = now()
  WHERE EXISTS (
    SELECT 1 FROM unnest(s.version_ids) AS v WHERE NOT public.maintenance_manual_fits_car(s.manual_id, v)
  );
  GET DIAGNOSTICS v_rows = ROW_COUNT;

  RAISE NOTICE 'Put back % values, removed % that did not exist before, unticked other models on % manual values.',
    v_restored, v_removed, v_rows;
END;
$undo$;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261128194551', 'mm_manual_own_model_only') ON CONFLICT (version) DO NOTHING;

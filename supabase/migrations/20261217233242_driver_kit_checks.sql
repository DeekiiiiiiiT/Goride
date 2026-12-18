-- Driver offline P1.2 (plan 8.3): a kit check is a real record, saved once per phone item.
-- The phone sends the check with its own item key; a retry returns the first answer.
-- One transaction: the check row, the car kit's "last checked" time and one kit report per
-- missing/broken item. Server-only (service_role); drivers read their checks through the app server.

CREATE TABLE IF NOT EXISTS fleet.driver_kit_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id text NOT NULL,
  vehicle_id text NOT NULL REFERENCES fleet.vehicles(id) ON DELETE RESTRICT,
  driver_id text NOT NULL,
  user_id uuid NOT NULL,
  client_key uuid NOT NULL,
  handover_id text NULL,
  checked_at timestamptz NOT NULL,
  all_present boolean NOT NULL,
  missing_item_ids text[] NOT NULL DEFAULT '{}',
  note text NULL CHECK (note IS NULL OR char_length(note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT driver_kit_checks_user_key UNIQUE (user_id, client_key),
  CONSTRAINT driver_kit_checks_org_key UNIQUE (organization_id, client_key),
  CONSTRAINT driver_kit_checks_no_needs_item CHECK (all_present OR cardinality(missing_item_ids) > 0)
);

CREATE INDEX IF NOT EXISTS driver_kit_checks_vehicle_idx
  ON fleet.driver_kit_checks (organization_id, vehicle_id, checked_at DESC);
CREATE INDEX IF NOT EXISTS driver_kit_checks_driver_idx
  ON fleet.driver_kit_checks (organization_id, driver_id, checked_at DESC);

ALTER TABLE fleet.driver_kit_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fleet.driver_kit_checks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON fleet.driver_kit_checks TO service_role;

-- Explicit columns (no select *), server-only like the table.
CREATE OR REPLACE VIEW public.fleet_driver_kit_checks
WITH (security_invoker = true) AS
SELECT id, organization_id, vehicle_id, driver_id, user_id, client_key, handover_id,
       checked_at, all_present, missing_item_ids, note, created_at
FROM fleet.driver_kit_checks;

REVOKE ALL ON public.fleet_driver_kit_checks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fleet_driver_kit_checks TO service_role;

-- Save one kit check. Missing items must be lines of the car's own kit. Returns
-- {ok, replay, check_id, report_ids} or {ok:false, code: NO_KIT | NOT_ON_KIT | NEEDS_ITEM}.
CREATE OR REPLACE FUNCTION public.driver_kit_check_put(
  p_organization_id text,
  p_vehicle_id text,
  p_driver_id text,
  p_user_id uuid,
  p_client_key uuid,
  p_handover_id text,
  p_checked_at timestamptz,
  p_all_present boolean,
  p_missing_item_ids text[],
  p_note text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_existing fleet.driver_kit_checks%ROWTYPE;
  v_kit fleet.vehicle_kit%ROWTYPE;
  v_missing text[] := coalesce(p_missing_item_ids, '{}');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_check_id uuid;
  v_line record;
  v_next int;
  v_report_ids uuid[] := '{}';
  v_report_id uuid;
BEGIN
  SELECT * INTO v_existing FROM fleet.driver_kit_checks
   WHERE user_id = p_user_id AND client_key = p_client_key;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', true, 'replay', true, 'check_id', v_existing.id,
      'report_ids', coalesce((
        SELECT jsonb_agg(r.id) FROM fleet.inv_driver_report r
         WHERE r.organization_id = v_existing.organization_id
           AND r.client_key LIKE 'kitcheck:' || p_client_key::text || ':%'), '[]'::jsonb));
  END IF;

  IF NOT p_all_present AND cardinality(v_missing) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NEEDS_ITEM');
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 500 THEN
    v_note := left(v_note, 500);
  END IF;

  SELECT * INTO v_kit FROM fleet.vehicle_kit
   WHERE organization_id = p_organization_id AND vehicle_id = p_vehicle_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NO_KIT');
  END IF;

  IF p_all_present THEN
    v_missing := '{}';
  ELSIF EXISTS (
    SELECT 1 FROM unnest(v_missing) m(id)
     WHERE NOT EXISTS (
       SELECT 1 FROM fleet.kit_template_line l
        WHERE l.organization_id = p_organization_id
          AND l.version_id = v_kit.version_id
          AND l.id::text = m.id)
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_ON_KIT');
  END IF;

  INSERT INTO fleet.driver_kit_checks (
    organization_id, vehicle_id, driver_id, user_id, client_key, handover_id,
    checked_at, all_present, missing_item_ids, note)
  VALUES (
    p_organization_id, p_vehicle_id, p_driver_id, p_user_id, p_client_key, p_handover_id,
    p_checked_at, p_all_present, v_missing, v_note)
  ON CONFLICT (user_id, client_key) DO NOTHING
  RETURNING id INTO v_check_id;

  IF v_check_id IS NULL THEN
    -- Two sends raced; the first one won.
    SELECT id INTO v_check_id FROM fleet.driver_kit_checks
     WHERE user_id = p_user_id AND client_key = p_client_key;
    RETURN jsonb_build_object('ok', true, 'replay', true, 'check_id', v_check_id, 'report_ids', '[]'::jsonb);
  END IF;

  UPDATE fleet.vehicle_kit
     SET last_inspected_at = greatest(coalesce(last_inspected_at, p_checked_at), p_checked_at),
         last_inspected_by = p_user_id,
         updated_at = now()
   WHERE id = v_kit.id;

  IF cardinality(v_missing) > 0 THEN
    -- Report numbers follow the app's RP-<n> rule; one company at a time.
    PERFORM pg_advisory_xact_lock(hashtext('inv_driver_report_no:' || p_organization_id));
    SELECT coalesce(max((substring(report_no from '(\d+)\s*$'))::int), 8841) + 1 INTO v_next
      FROM fleet.inv_driver_report WHERE organization_id = p_organization_id;
    FOR v_line IN
      SELECT l.id, l.item_id FROM fleet.kit_template_line l
       WHERE l.organization_id = p_organization_id
         AND l.version_id = v_kit.version_id
         AND l.id::text = ANY (v_missing)
       ORDER BY l.sort_order
    LOOP
      INSERT INTO fleet.inv_driver_report (
        organization_id, report_no, vehicle_id, kit_line_id, item_id, issue, note, client_key, status)
      VALUES (
        p_organization_id, 'RP-' || v_next, p_vehicle_id, v_line.id, v_line.item_id, 'missing',
        coalesce(v_note, 'Found missing or broken in a kit check'),
        'kitcheck:' || p_client_key::text || ':' || v_line.id::text, 'sent')
      RETURNING id INTO v_report_id;
      v_report_ids := v_report_ids || v_report_id;
      v_next := v_next + 1;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('ok', true, 'replay', false, 'check_id', v_check_id,
    'report_ids', to_jsonb(v_report_ids));
END;
$$;

REVOKE ALL ON FUNCTION public.driver_kit_check_put(text, text, text, uuid, uuid, text, timestamptz, boolean, text[], text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.driver_kit_check_put(text, text, text, uuid, uuid, text, timestamptz, boolean, text[], text)
  TO service_role;

NOTIFY pgrst, 'reload schema';

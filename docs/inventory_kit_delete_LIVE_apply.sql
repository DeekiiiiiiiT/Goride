-- Fleet Inventory: owner can delete and rename kits.
-- Deleting a kit takes every car off it first (vehicle_kit rows), then removes the kit,
-- its versions and lines (cascade). Stock, items and movements are not touched.
-- If the deleted kit was the main kit (is_default), the oldest remaining kit becomes main.

CREATE OR REPLACE FUNCTION fleet.inv_delete_kit_template(
  p_org_id text,
  p_template_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'fleet', 'public'
AS $function$
DECLARE
  v_tpl fleet.kit_template%ROWTYPE;
  v_cars integer;
  v_new_default uuid;
BEGIN
  SELECT * INTO v_tpl FROM fleet.kit_template
   WHERE id = p_template_id AND organization_id = p_org_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kit not found' USING ERRCODE = 'P0002';
  END IF;

  DELETE FROM fleet.vehicle_kit
   WHERE organization_id = p_org_id AND template_id = p_template_id;
  GET DIAGNOSTICS v_cars = ROW_COUNT;

  DELETE FROM fleet.kit_template WHERE id = p_template_id;

  IF v_tpl.is_default THEN
    SELECT id INTO v_new_default FROM fleet.kit_template
     WHERE organization_id = p_org_id
     ORDER BY created_at ASC
     LIMIT 1;
    IF v_new_default IS NOT NULL THEN
      UPDATE fleet.kit_template SET is_default = true, updated_at = now() WHERE id = v_new_default;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'deleted', true,
    'template_id', p_template_id,
    'name', v_tpl.name,
    'cars_removed', v_cars,
    'new_default_id', v_new_default
  );
END;
$function$;

REVOKE ALL ON FUNCTION fleet.inv_delete_kit_template(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fleet.inv_delete_kit_template(text, uuid) TO service_role;

-- Bridge the server calls (invRpcName: inv_delete_kit_template -> fleet_inv_delete_kit_template).
CREATE OR REPLACE FUNCTION public.fleet_inv_delete_kit_template(
  p_org_id text,
  p_template_id uuid
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'fleet', 'public'
AS $function$ SELECT fleet.inv_delete_kit_template(p_org_id, p_template_id); $function$;

REVOKE ALL ON FUNCTION public.fleet_inv_delete_kit_template(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_inv_delete_kit_template(text, uuid) TO service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261203200804', 'inv_kit_delete_rename') ON CONFLICT (version) DO NOTHING;

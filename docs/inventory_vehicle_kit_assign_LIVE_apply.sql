-- PASTE into the Supabase SQL editor (project csfllzzastacofsvcdsc), then Run.
-- Inventory: put a car on a kit + new cars join the main kit. Safe to run twice.

-- Inventory: put a car on a kit from the screen, and new cars join the main kit.
-- Before this, fleet.vehicle_kit rows were only ever written by the 1 Nov data move
-- (r5_data_migration_c), so a car added later could never get a kit.

-- 1. Put one car on a kit (or take it off with p_template_id = NULL).
CREATE OR REPLACE FUNCTION fleet.inv_set_vehicle_kit(
  p_org_id text,
  p_vehicle_id text,
  p_template_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'fleet', 'public'
AS $function$
DECLARE
  v_version_id uuid;
  v_location_id uuid;
  v_row fleet.vehicle_kit;
BEGIN
  IF p_org_id IS NULL OR p_vehicle_id IS NULL THEN
    RAISE EXCEPTION 'organization_id and vehicle_id required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM fleet.vehicles v WHERE v.id = p_vehicle_id AND v.organization_id = p_org_id
  ) THEN
    RAISE EXCEPTION 'vehicle not found';
  END IF;

  IF p_template_id IS NULL THEN
    DELETE FROM fleet.vehicle_kit
    WHERE organization_id = p_org_id AND vehicle_id = p_vehicle_id;
    RETURN jsonb_build_object('vehicle_id', p_vehicle_id, 'template_id', NULL);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM fleet.kit_template t WHERE t.id = p_template_id AND t.organization_id = p_org_id
  ) THEN
    RAISE EXCEPTION 'kit template not found';
  END IF;

  SELECT tv.id INTO v_version_id
  FROM fleet.kit_template_version tv
  WHERE tv.template_id = p_template_id
    AND tv.organization_id = p_org_id
    AND tv.status = 'production'
  ORDER BY tv.version DESC
  LIMIT 1;

  IF v_version_id IS NULL THEN
    RAISE EXCEPTION 'kit template has no saved version yet — add items to the kit and save it first';
  END IF;

  PERFORM fleet.ensure_vehicle_inv_location(p_org_id, p_vehicle_id);
  SELECT l.id INTO v_location_id
  FROM fleet.inv_location l
  WHERE l.organization_id = p_org_id AND l.vehicle_id = p_vehicle_id
  LIMIT 1;

  INSERT INTO fleet.vehicle_kit (organization_id, vehicle_id, template_id, version_id, home_location_id)
  VALUES (p_org_id, p_vehicle_id, p_template_id, v_version_id, v_location_id)
  ON CONFLICT (organization_id, vehicle_id) DO UPDATE
    SET template_id = EXCLUDED.template_id,
        version_id = EXCLUDED.version_id,
        home_location_id = COALESCE(EXCLUDED.home_location_id, fleet.vehicle_kit.home_location_id),
        updated_at = now()
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$function$;

REVOKE ALL ON FUNCTION fleet.inv_set_vehicle_kit(text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fleet.inv_set_vehicle_kit(text, text, uuid) TO service_role;

-- Bridge the server calls (invRpcName: inv_set_vehicle_kit -> fleet_inv_set_vehicle_kit).
CREATE OR REPLACE FUNCTION public.fleet_inv_set_vehicle_kit(
  p_org_id text,
  p_vehicle_id text,
  p_template_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'fleet', 'public'
AS $function$ SELECT fleet.inv_set_vehicle_kit(p_org_id, p_vehicle_id, p_template_id); $function$;

REVOKE ALL ON FUNCTION public.fleet_inv_set_vehicle_kit(text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_inv_set_vehicle_kit(text, text, uuid) TO service_role;

-- 2. A new car joins the company's main kit (is_default) automatically.
--    Never blocks adding the car: any problem is skipped and the car can be put on a kit by hand.
CREATE OR REPLACE FUNCTION fleet.trg_vehicles_join_default_kit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'fleet', 'public'
AS $function$
DECLARE
  v_template_id uuid;
BEGIN
  SELECT t.id INTO v_template_id
  FROM fleet.kit_template t
  WHERE t.organization_id = NEW.organization_id AND t.is_default
    AND EXISTS (
      SELECT 1 FROM fleet.kit_template_version tv
      WHERE tv.template_id = t.id AND tv.status = 'production'
    )
  ORDER BY t.created_at
  LIMIT 1;

  IF v_template_id IS NOT NULL THEN
    BEGIN
      PERFORM fleet.inv_set_vehicle_kit(NEW.organization_id, NEW.id, v_template_id);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'vehicle % could not join default kit: %', NEW.id, SQLERRM;
    END;
  END IF;
  RETURN NEW;
END;
$function$;

-- Name sorts after vehicles_ensure_inv_location, so the car's place already exists.
DROP TRIGGER IF EXISTS vehicles_join_default_kit ON fleet.vehicles;
CREATE TRIGGER vehicles_join_default_kit
  AFTER INSERT ON fleet.vehicles
  FOR EACH ROW EXECUTE FUNCTION fleet.trg_vehicles_join_default_kit();

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261203194019', 'inv_vehicle_kit_assign') ON CONFLICT (version) DO NOTHING;

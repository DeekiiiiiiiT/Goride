-- Supplies redesign (docs/supplies-section-full-review.md §1b, S1, S7, S8, S13, S14).
-- 1. Every supply belongs to one of 7 families.
-- 2. Supply icons: each supply takes its family's icon (the old job icons drew spray cans as "wind").
-- 3. "Throttle body cleaner" → "Throttle Body Cleaner".
-- 4. How often mechanics logged each supply, counted in the database.
-- 5. Supply and May-need link changes are recorded for the History tab.

ALTER TABLE public.maintenance_supply
  ADD COLUMN IF NOT EXISTS family text;

UPDATE public.maintenance_supply SET family = CASE
  WHEN name IN (
    'A/C Disinfectant Fogger', 'A/C Evaporator Cleaner Foam', 'Battery Terminal Cleaner', 'Brake Cleaner',
    'Cabin Filter Housing Cleaner', 'Carburetor Cleaner', 'Degreaser', 'DPF Cleaning Fluid', 'EGR & Carbon Cleaner',
    'Electrical Contact Cleaner', 'Glass Cleaner', 'Induction / Fuel Injector Cleaner', 'MAF Sensor Cleaner',
    'Radiator Flush', 'Throttle body cleaner', 'Throttle Body Cleaner', 'Walnut Blasting Media', 'Wax & Grease Remover'
  ) THEN 'cleaner'
  WHEN name IN (
    'Anti-Seize Compound', 'Assembly Lube', 'Battery Terminal Protector', 'Brake Anti-Squeal Compound', 'Dielectric Grease',
    'High-Temp Bearing Grease', 'Honing Oil', 'Penetrating & Light Lubricating Spray', 'Penetrating Oil',
    'Silicone Brake Grease', 'Silicone Rubber Grease', 'Tire Mounting Lube', 'White Lithium Grease'
  ) THEN 'grease_lube'
  WHEN name IN (
    'AdBlue (Diesel Exhaust Fluid)', 'Brake Fluid', 'Coolant / Antifreeze', 'Distilled Water', 'DPF Regeneration Additive',
    'Engine Oil', 'EV Battery Coolant', 'EV Reduction Gear Oil', 'Hybrid Inverter Coolant (Low-Conductivity)',
    'Power Steering Fluid', 'Transmission Fluid', 'Washer Fluid'
  ) THEN 'fluid_oil'
  WHEN name IN (
    'Exhaust Gasket Sealant / Muffler Cement', 'RTV Gasket Sealant', 'Rubber Cement', 'Thread Sealant', 'Thread-Locking Fluid'
  ) THEN 'sealant'
  WHEN name IN (
    'A/C Refrigerant R-1234yf', 'A/C Refrigerant R-134a', 'POE Compressor Oil (Non-Conductive)', 'UV Leak Detection Dye'
  ) THEN 'ac'
  WHEN name IN ('Tire Patch / Plug Kit', 'Tire Valve Core', 'Wheel Weights', 'Tire Valve Stem') THEN 'tire_wheel'
  ELSE 'workshop'
END
WHERE family IS NULL;

ALTER TABLE public.maintenance_supply
  ALTER COLUMN family SET DEFAULT 'workshop',
  ALTER COLUMN family SET NOT NULL;

ALTER TABLE public.maintenance_supply
  DROP CONSTRAINT IF EXISTS maintenance_supply_family_check;
ALTER TABLE public.maintenance_supply
  ADD CONSTRAINT maintenance_supply_family_check
  CHECK (family IN ('cleaner', 'grease_lube', 'fluid_oil', 'sealant', 'ac', 'tire_wheel', 'workshop'));

-- Supply icons: the family's icon (supply icon keys, see SUPPLY_ICON_KEYS in the admin app and the server).
UPDATE public.maintenance_supply SET icon_key = CASE family
  WHEN 'cleaner' THEN 'spray_can'
  WHEN 'grease_lube' THEN 'jug'
  WHEN 'fluid_oil' THEN 'drop'
  WHEN 'sealant' THEN 'tube'
  WHEN 'ac' THEN 'snowflake'
  WHEN 'tire_wheel' THEN 'tire'
  ELSE 'toolbox'
END;

UPDATE public.maintenance_supply
SET name = 'Throttle Body Cleaner'
WHERE name = 'Throttle body cleaner'
  AND NOT EXISTS (
    SELECT 1 FROM public.maintenance_supply s2
    WHERE lower(s2.name) = 'throttle body cleaner' AND s2.name <> 'Throttle body cleaner' AND s2.status = 'active'
  );

-- How often mechanics ticked each supply while logging (one grouped count; the app never adds up rows).
CREATE OR REPLACE FUNCTION public.maintenance_supply_log_counts()
RETURNS TABLE (supply_id uuid, logged_count bigint, last_logged_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT li.supply_id, count(*)::bigint, max(li.created_at)
  FROM public.maintenance_work_order_line_item li
  WHERE li.item_kind = 'supply' AND li.supply_id IS NOT NULL
  GROUP BY li.supply_id;
$$;

REVOKE ALL ON FUNCTION public.maintenance_supply_log_counts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_supply_log_counts() TO service_role;

-- History: record supply and May-need link changes like jobs.
DROP TRIGGER IF EXISTS mm_master_revision_supply ON public.maintenance_supply;
CREATE TRIGGER mm_master_revision_supply
  AFTER INSERT OR UPDATE OR DELETE ON public.maintenance_supply
  FOR EACH ROW EXECUTE FUNCTION public.trg_master_revision();

DROP TRIGGER IF EXISTS mm_master_revision_job_item ON public.maintenance_job_item;
CREATE TRIGGER mm_master_revision_job_item
  AFTER INSERT OR UPDATE OR DELETE ON public.maintenance_job_item
  FOR EACH ROW EXECUTE FUNCTION public.trg_master_revision();

-- S15: a mechanic's "Other item" can be a Dominion supply picked from the full list (source 'catalog'):
-- supplies only, never a May-need link (job_item_check already ties job_item_id to 'suggested').
ALTER TABLE public.maintenance_work_order_line_item
  DROP CONSTRAINT IF EXISTS maintenance_work_order_line_item_source_check;
ALTER TABLE public.maintenance_work_order_line_item
  ADD CONSTRAINT maintenance_work_order_line_item_source_check
  CHECK (source IN ('suggested', 'other', 'catalog'));
ALTER TABLE public.maintenance_work_order_line_item
  DROP CONSTRAINT IF EXISTS maintenance_work_order_line_item_catalog_supply_check;
ALTER TABLE public.maintenance_work_order_line_item
  ADD CONSTRAINT maintenance_work_order_line_item_catalog_supply_check
  CHECK (source <> 'catalog' OR item_kind = 'supply');

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261208212821', 'supply_family') ON CONFLICT (version) DO NOTHING;

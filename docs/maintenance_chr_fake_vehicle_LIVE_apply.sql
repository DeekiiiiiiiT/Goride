-- Paste into the Supabase SQL editor, all at once, with nothing highlighted. One-off (no migration).
-- 28 Nov: the C-HR book prints "EU area: EN228" for its fuel. EN228 is the European petrol standard, but the reader
-- took it for an engine code, said the catalogue was missing a C-HR with that "engine", and the vehicle added from
-- that banner (id ffbf11c1…, engine "EU AREA: EN228; EXCEPT EU AREA: UNLEADED GASOLINE ONLY") is not a real car.
-- Nothing else points at it: only 37 unchecked values had it ticked.
-- 1. Untick it from those values. 2. The fuel line goes on the 4 real C-HR versions (it is for every car; the
--    remark is a market, not a version). 3. Remove the made-up car.
UPDATE public.maintenance_manual_spec_row
SET version_ids = array_remove(version_ids, 'ffbf11c1-04ad-40d9-9c09-898048e25174'::uuid), updated_at = now()
WHERE 'ffbf11c1-04ad-40d9-9c09-898048e25174' = ANY (version_ids);

UPDATE public.maintenance_manual_spec_row s
SET version_ids = (
      SELECT array_agg(vc.id ORDER BY vc.id) FROM public.vehicle_catalog vc
      WHERE vc.platform_id IN ('8f6366ab-31e5-4ab7-a0dd-6732e2b11f88', '6c93acdf-f921-4951-828f-f990224be259', 'b4918cef-1e72-40c3-b4a8-49070e5c57cd')
        AND vc.id <> 'ffbf11c1-04ad-40d9-9c09-898048e25174'),
    updated_at = now()
WHERE s.manual_id = '82eb6ba9-4ad4-4700-8707-ae4a6af3c248' AND s.key = 'fuel_grade' AND s.status = 'draft'
  AND s.applies_to ILIKE '%EN228%';

DELETE FROM public.vehicle_catalog
WHERE id = 'ffbf11c1-04ad-40d9-9c09-898048e25174' AND added_from_manual_id = '82eb6ba9-4ad4-4700-8707-ae4a6af3c248';

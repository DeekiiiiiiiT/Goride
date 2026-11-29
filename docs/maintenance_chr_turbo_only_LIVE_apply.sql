-- Paste into the Supabase SQL editor, all at once, with nothing highlighted. One-off (no migration), 28 Nov.
-- The C-HR owner's manual is the 1.2 turbo's book: page 830 prints Engine model 8NR-FTS, "gasoline (with
-- turbocharger)", and every figure in it is for that engine (manual gearbox, Multidrive CVT, AWD). The M20A-FXS
-- 2.0 hybrid family was linked to it only because the same PDF had been uploaded to that family too. Nothing on the
-- hybrid was approved, so no car value changes.
-- 1. The book covers the two 8NR-FTS families only (2WD + 4WD). 2. The hybrid is unticked from its 38 values.
UPDATE public.maintenance_manual
SET extra_platform_ids = array_remove(extra_platform_ids, '6c93acdf-f921-4951-828f-f990224be259'::uuid), updated_at = now()
WHERE id = '82eb6ba9-4ad4-4700-8707-ae4a6af3c248';

UPDATE public.maintenance_manual_spec_row
SET version_ids = array_remove(version_ids, '118a2911-58a8-4133-99ee-52af74e3469c'::uuid), updated_at = now()
WHERE manual_id = '82eb6ba9-4ad4-4700-8707-ae4a6af3c248' AND status = 'draft'
  AND '118a2911-58a8-4133-99ee-52af74e3469c' = ANY (version_ids);

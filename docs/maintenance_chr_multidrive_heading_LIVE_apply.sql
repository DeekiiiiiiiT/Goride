-- Paste into the Supabase SQL editor, all at once, with nothing highlighted. One-off (no migration), 28 Nov.
-- Page 835 prints the CVT fluid table under the heading "Multidrive", but the reader dropped the heading, so
-- "Toyota Genuine CVT Fluid FE" and "7.5 L (2WD)" went onto the manual-gearbox C-HR added from this book.
-- 1. The 3 Multidrive values (fluid, 7.5 L 2WD, 7.4 L AWD) carry the heading and come off the manual-gearbox car.
-- 2. The 3 manual-gearbox values now have their car: sure, ready for one approve.
-- The manual-gearbox car's catalogue still says CVT Fluid FE / 7.5 L until those values are approved: approving
-- them writes the book's manual-gearbox oil and 2.4 L over it (the old values stay in History).
UPDATE public.maintenance_manual_spec_row
SET version_ids = array_remove(version_ids, 'c39e6810-5357-4a9f-8a61-763d8aaa57e6'::uuid),
    applies_to = CASE WHEN key = 'transmission_fluid' OR applies_to IS NULL THEN 'Multidrive' ELSE 'Multidrive, ' || applies_to END,
    updated_at = now()
WHERE manual_id = '82eb6ba9-4ad4-4700-8707-ae4a6af3c248' AND evidence_page = 835
  AND key IN ('transmission_fluid', 'transmission_fluid_capacity_l')
  AND applies_to IS DISTINCT FROM 'Multidrive' AND COALESCE(applies_to, '') NOT LIKE 'Multidrive,%';

UPDATE public.maintenance_manual_spec_row
SET confidence = 'likely', draft_note = NULL, updated_at = now()
WHERE manual_id = '82eb6ba9-4ad4-4700-8707-ae4a6af3c248' AND status = 'draft'
  AND version_ids = ARRAY['c39e6810-5357-4a9f-8a61-763d8aaa57e6']::uuid[]
  AND id IN ('52a242d3-770d-48af-bb71-cdc9f333f710', '8572fa82-8078-40cd-b06d-77f15f4b9486', '36403ce2-aa04-46b2-8539-3265b19b538c');

-- Paste into the Supabase SQL editor, all at once, with nothing highlighted. One-off (no migration).
-- Service packages are removed (28 Nov): the maker's maintenance note and the part schedules decide every job,
-- and the car's km is tracked anyway.
-- 1. The 5 packages (Oil & safety check, Basic, Intermediate, Major, Long-Term) are retired, not deleted, because
--    12 past service logs point at them. Retired packages are offered nowhere.
-- 2. The 1 package reminder on a car (a "next package due" row, not a record of work done) is removed.
UPDATE public.maintenance_task_templates
SET status = 'retired', archived_at = now(), updated_at = now()
WHERE component_id IS NULL AND template_scope = 'global' AND due_kind = 'service_package' AND archived_at IS NULL;

DELETE FROM public.vehicle_maintenance_schedule s
USING public.maintenance_task_templates t
WHERE t.id = s.template_id AND t.component_id IS NULL AND t.due_kind = 'service_package';

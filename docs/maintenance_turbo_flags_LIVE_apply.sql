-- Paste into the Supabase SQL editor, all at once, with nothing highlighted. One-off (no migration):
-- the Roomy June 2021 list's turbo lines were flagged "needs checking" only because the page prints the same part
-- for turbo and non-turbo cars. Since 28 Nov each line applies only to the cars it names, so that is not a choice.
--   Engine oil (Turbo), Oil cleaner (Turbo): cleared, they join "Approve all".
--   Automatic transmission oil (CVT, turbo): stays for a person, with its real reason (no normal interval printed).
UPDATE public.maintenance_task_templates t
SET confidence = 'likely', draft_note = NULL, updated_at = now()
FROM public.maintenance_manual m
WHERE m.id = t.manual_id
  AND m.title ILIKE '%roomy%maintenance list%june 2021%'
  AND t.status = 'draft' AND t.archived_at IS NULL
  AND t.task_name IN ('Engine oil (Turbo)', 'Oil cleaner (Turbo)')
  AND (t.interval_km IS NOT NULL OR t.interval_months IS NOT NULL)
  AND t.draft_note LIKE '%keep the one for this car%';

UPDATE public.maintenance_task_templates t
SET draft_note = 'The page prints no normal interval for "Automatic transmission oil" (CVT, turbo) - check it.', updated_at = now()
FROM public.maintenance_manual m
WHERE m.id = t.manual_id
  AND m.title ILIKE '%roomy%maintenance list%june 2021%'
  AND t.status = 'draft' AND t.archived_at IS NULL
  AND t.task_name = 'Automatic transmission oil (CVT, turbo)'
  AND t.draft_note LIKE '%keep the one for this car%';

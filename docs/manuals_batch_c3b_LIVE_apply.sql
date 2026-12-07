-- Batch C3b (6 Dec 2026): "without ..." / "except ..." words are the book's own labelled option, never a wait.
-- Paste AFTER the worker and fleet-ops are deployed from Goride-vfix. Data only: no function changes, no migration.
-- The books with values still waiting on "Choose the cars." are placed again with the new rule.
SET statement_timeout = '60s';

INSERT INTO public.mm_replace_book_todo (manual_id, wanted_at, reason)
SELECT DISTINCT ON (s.manual_id) s.manual_id, clock_timestamp(), 'Batch C3b: without / except words are the book''s option'
FROM public.maintenance_manual_spec_row s
WHERE s.status = 'draft'
  AND COALESCE(cardinality(s.version_ids), 0) = 0
  AND s.set_aside_kind IS NULL
  AND s.draft_note LIKE '%Choose the cars.%'
ON CONFLICT (manual_id) DO UPDATE SET wanted_at = EXCLUDED.wanted_at, reason = EXCLUDED.reason, tries = 0;

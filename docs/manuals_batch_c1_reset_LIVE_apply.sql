-- Batch C1, part 2 (paste ONLY after Claude says the new worker is live).
-- Books stamped "no model-code table" were stamped because a page had no saved copy. The copies are saved now, so
-- these books are read again by the worker (one book a minute, at most 12 pages each, about $0.02 a book).
UPDATE public.maintenance_manual m
SET version_rows_checked_at = NULL,
    version_rows_tries = 0,
    updated_at = now()
WHERE m.version_rows_checked_at IS NOT NULL
  AND COALESCE(m.version_rows_found, 0) = 0
  AND m.doc_type IN ('owners_manual', 'schedule')
  AND m.status IN ('waiting_check', 'checked');
-- Expect about 473 rows.

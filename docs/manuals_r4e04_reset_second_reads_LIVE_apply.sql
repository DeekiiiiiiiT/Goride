-- R4e-04 (4 Dec 2026): clear the second reads that were marked "disagrees" by the old comparison, so they are read again.
--
-- The old comparison could not match bulbs (it looked for the printed lamp name, the database keys a bulb by its
-- position code, and it compared the bulb number without its watts) and counted "91H" as part of a tyre size. So
-- 418 waiting values on 123 books were wrongly marked "the second read disagrees" or "not found".
--
-- Paste this ONLY AFTER the fixed fleet-ops is deployed. Then press "Do the second reads" in Dominion.
-- Data only: no table or function changes, so no logbook line. Nothing is approved here; it only puts these values
-- back in the second-read queue.

BEGIN;

WITH cleared AS (
  UPDATE public.maintenance_manual_spec_row s
  SET second_read = NULL,
      updated_at = now()
  WHERE s.status = 'draft'
    AND s.second_read IS NOT NULL
    AND COALESCE((s.second_read ->> 'agrees')::boolean, false) = false
  RETURNING s.manual_id
),
per_book AS (
  SELECT manual_id, count(*)::int AS n FROM cleared GROUP BY manual_id
)
INSERT INTO public.mm_second_read_book (manual_id, needed, decided_at, updated_at)
SELECT manual_id, n, now(), now() FROM per_book
ON CONFLICT (manual_id) DO UPDATE
SET needed = public.mm_second_read_book.needed + EXCLUDED.needed,
    updated_at = now();

COMMIT;

-- Expect: still_marked_disagree = 0, books_queued about 123 or more.
SELECT
  (SELECT count(*) FROM public.maintenance_manual_spec_row
    WHERE status = 'draft' AND second_read IS NOT NULL
      AND COALESCE((second_read ->> 'agrees')::boolean, false) = false) AS still_marked_disagree,
  (SELECT count(*) FROM public.mm_second_read_book WHERE needed > 0) AS books_queued;

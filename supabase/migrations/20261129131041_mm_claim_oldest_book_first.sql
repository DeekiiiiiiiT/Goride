-- Manuals bulk upload (Part A): the page queue reads the book sent first, first.
--
-- The owner can now send up to 20 books at once. The queue used to take the next due page in a random book order
-- (`ORDER BY j.manual_id`, a uuid), so with 20 books nobody could tell which book would become ready first. It now
-- takes the oldest book first (`m.created_at`, then `j.page_no`), so the first book sent is the first book ready and
-- the owner can start checking while the rest read.
--
-- Nothing else changes: every WHERE condition, the lease and `FOR UPDATE ... SKIP LOCKED` are the ones already live,
-- and the signature, defaults, security and grants stay the same (CREATE OR REPLACE keeps the ACL).

CREATE OR REPLACE FUNCTION public.maintenance_manual_claim_pages(
  p_limit integer DEFAULT 3,
  p_lease_seconds integer DEFAULT 180
)
RETURNS SETOF public.maintenance_manual_page_job
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit integer := GREATEST(0, LEAST(COALESCE(p_limit, 3), 20));
  v_lease integer := GREATEST(30, LEAST(COALESCE(p_lease_seconds, 180), 1800));
BEGIN
  IF v_limit = 0 THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH due AS (
    SELECT j.id
    FROM public.maintenance_manual_page_job j
    JOIN public.maintenance_manual m ON m.id = j.manual_id
    WHERE j.status = 'queued'
      AND m.status = 'reading'
      AND (j.next_attempt_at IS NULL OR j.next_attempt_at <= now())
      AND (j.lease_until IS NULL OR j.lease_until < now())
    ORDER BY m.created_at, j.page_no, j.manual_id
    LIMIT v_limit
    FOR UPDATE OF j SKIP LOCKED
  )
  UPDATE public.maintenance_manual_page_job j
  SET status = 'reading',
      lease_until = now() + make_interval(secs => v_lease),
      started_at = COALESCE(j.started_at, now()),
      updated_at = now()
  FROM due
  WHERE j.id = due.id
  RETURNING j.*;
END;
$$;

REVOKE ALL ON FUNCTION public.maintenance_manual_claim_pages(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_claim_pages(integer, integer) TO service_role;

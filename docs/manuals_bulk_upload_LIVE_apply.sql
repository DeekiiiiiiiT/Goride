-- Manuals bulk upload (Part A) — the one live step. Owner runs this by hand in the Supabase SQL editor.
--
-- What it does
--   1. maintenance_manual_claim_pages: the page queue now reads the oldest book first (`m.created_at`, then
--      `j.page_no`), so the first book sent in a batch is the first book ready. Every WHERE condition, the lease and
--      `SKIP LOCKED` are unchanged; the signature, defaults, security and grants stay the same.
--   2. api_budget:deepseek: the hard stop the DeepSeek reader had none of. Same JSON shape as api_budget:gemini —
--      hard stop, $5 a day, $30 a month. The shared guard every provider call runs (checkProviderGuards) then stops
--      the reader instead of letting a run of batches go uncapped. DeepSeek spend is already logged.
--   3. The schema_migrations logbook line, so the repo's "migration version list matches production" check stays
--      green (CLAUDE.md: the SQL the owner pastes ends with it; the committed migration file never has it).
--
-- Not here: no schema change, no table, no column, no backfill. Nothing is deployed by writing this file.
--
-- Run it in one go, top to bottom, in the SQL editor. It is safe to run twice: CREATE OR REPLACE, an upsert on the
-- budget key, and ON CONFLICT DO NOTHING on the logbook.

-- ---------------------------------------------------------------------------
-- 1. The page queue: oldest book first
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- 2. The DeepSeek hard stop (one data row, no schema)
-- ---------------------------------------------------------------------------

INSERT INTO public.kv_store_37f42386 (key, value)
VALUES (
  'api_budget:deepseek',
  '{
    "hardStop": true,
    "provider": "deepseek",
    "updatedAt": "2026-11-29 13:10:41.000000+00",
    "updatedBy": "dsh (manuals bulk upload Part A)",
    "dailyBudgetUSD": 5,
    "monthlyBudgetUSD": 30
  }'::jsonb
)
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

-- ---------------------------------------------------------------------------
-- 3. The logbook line (production only — never in the committed migration file)
-- ---------------------------------------------------------------------------

INSERT INTO supabase_migrations.schema_migrations (version, name)
VALUES ('20261129131041', 'mm_claim_oldest_book_first')
ON CONFLICT (version) DO NOTHING;

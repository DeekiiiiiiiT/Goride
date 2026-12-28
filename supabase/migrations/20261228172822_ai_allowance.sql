-- AI allowance per person and company (docs/plans/ai-allowance.md). Server only.
-- A "read" is one photo or file sent to AI. Days and months follow Jamaica time.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- One row per person or company, per day ('2026-12-28') and per month ('2026-12').
CREATE TABLE private.ai_allowance_use (
  kind text NOT NULL CHECK (kind IN ('person', 'plug', 'company')),
  subject_id text NOT NULL CHECK (length(btrim(subject_id)) > 0),
  period text NOT NULL CHECK (period ~ '^\d{4}-\d{2}(-\d{2})?$'),
  reads int NOT NULL DEFAULT 0 CHECK (reads >= 0),
  cost_usd numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, subject_id, period)
);
CREATE INDEX ai_allowance_use_period_idx ON private.ai_allowance_use (period, reads DESC);

-- person = a driver or fleet user, plug = a Roam Plug user, company = a fleet.
-- A company gets per_driver for each active driver, never less than per_month.
CREATE TABLE private.ai_allowance_limit (
  kind text PRIMARY KEY CHECK (kind IN ('person', 'plug', 'company')),
  per_day int CHECK (per_day IS NULL OR per_day > 0),
  per_month int NOT NULL CHECK (per_month > 0),
  per_driver int CHECK (per_driver IS NULL OR per_driver > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);
INSERT INTO private.ai_allowance_limit (kind, per_day, per_month, per_driver) VALUES
  ('person', 40, 400, NULL),
  ('plug', 20, 100, NULL),
  ('company', NULL, 500, 200);

-- "Give more": 2, 3 or 5 times the normal share. until_month null = always.
CREATE TABLE private.ai_allowance_extra (
  kind text NOT NULL CHECK (kind IN ('person', 'plug', 'company')),
  subject_id text NOT NULL CHECK (length(btrim(subject_id)) > 0),
  times int NOT NULL CHECK (times IN (2, 3, 5)),
  until_month text CHECK (until_month IS NULL OR until_month ~ '^\d{4}-\d{2}$'),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 200),
  given_by text NOT NULL,
  given_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, subject_id)
);

-- Active drivers per company, counted once a day at most.
CREATE TABLE private.ai_company_drivers (
  org_id text PRIMARY KEY,
  drivers int NOT NULL CHECK (drivers >= 0),
  counted_on date NOT NULL
);

-- The 80% and 100% notices an owner has already seen this month.
CREATE TABLE private.ai_allowance_notice_seen (
  user_id text NOT NULL,
  org_id text NOT NULL,
  period text NOT NULL,
  level int NOT NULL CHECK (level IN (80, 100)),
  seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, org_id, period, level)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ai_allowance_use', 'ai_allowance_limit', 'ai_allowance_extra', 'ai_company_drivers', 'ai_allowance_notice_seen'] LOOP
    EXECUTE format('ALTER TABLE private.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE private.%I FROM PUBLIC, anon, authenticated', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Limits
-- ---------------------------------------------------------------------------

CREATE FUNCTION private.ai_allowance_times(p_kind text, p_subject text, p_month text)
RETURNS int LANGUAGE sql STABLE SET search_path TO '' AS $$
  SELECT COALESCE((
    SELECT e.times FROM private.ai_allowance_extra e
    WHERE e.kind = p_kind AND e.subject_id = p_subject AND (e.until_month IS NULL OR e.until_month >= p_month)
  ), 1);
$$;

-- An active driver logged a fill or a trip in the last 30 days.
CREATE FUNCTION private.ai_company_active_drivers(p_org text)
RETURNS int LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'America/Jamaica')::date;
  v_count int;
BEGIN
  SELECT d.drivers INTO v_count FROM private.ai_company_drivers d WHERE d.org_id = p_org AND d.counted_on = v_today;
  IF FOUND THEN RETURN v_count; END IF;
  SELECT count(*) INTO v_count FROM (
    SELECT t.driver_id FROM fleet.trips t
    WHERE t.organization_id = p_org AND t.date > v_today - 30 AND t.driver_id IS NOT NULL
    UNION
    SELECT f.driver_id FROM fleet.fuel_entries f
    WHERE f.organization_id = p_org AND f.date > v_today - 30 AND f.driver_id IS NOT NULL
  ) active;
  INSERT INTO private.ai_company_drivers (org_id, drivers, counted_on) VALUES (p_org, v_count, v_today)
  ON CONFLICT (org_id) DO UPDATE SET drivers = EXCLUDED.drivers, counted_on = EXCLUDED.counted_on;
  RETURN v_count;
END $$;

CREATE FUNCTION private.ai_month_limit(p_kind text, p_subject text, p_month text)
RETURNS int LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE
  l private.ai_allowance_limit%ROWTYPE;
  v_base int;
BEGIN
  SELECT * INTO l FROM private.ai_allowance_limit x WHERE x.kind = p_kind;
  v_base := l.per_month;
  IF p_kind = 'company' AND l.per_driver IS NOT NULL THEN
    v_base := GREATEST(v_base, l.per_driver * private.ai_company_active_drivers(p_subject));
  END IF;
  RETURN v_base * private.ai_allowance_times(p_kind, p_subject, p_month);
END $$;

-- ---------------------------------------------------------------------------
-- Take a read / give it back
-- ---------------------------------------------------------------------------

-- Checks the limits and counts the read in one step. The rows are locked first (company, then person,
-- always in that order), so ten taps at once can't slip past. p_for: 'fleet' or 'plug'.
CREATE FUNCTION public.take_ai_read(p_for text, p_user text, p_org text)
RETURNS TABLE (allowed boolean, reason text, retry_at timestamptz, day text, month text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_local timestamp := now() AT TIME ZONE 'America/Jamaica';
  v_day text := to_char(v_local, 'YYYY-MM-DD');
  v_month text := to_char(v_local, 'YYYY-MM');
  v_kind text := CASE p_for WHEN 'fleet' THEN 'person' WHEN 'plug' THEN 'plug' END;
  v_user text := NULLIF(btrim(p_user), '');
  v_org text := CASE WHEN p_for = 'fleet' THEN NULLIF(btrim(p_org), '') END;
  v_used int;
  v_limit private.ai_allowance_limit%ROWTYPE;
  v_times int;
BEGIN
  IF v_kind IS NULL THEN RAISE EXCEPTION 'take_ai_read: unknown p_for %', p_for; END IF;

  IF v_org IS NOT NULL THEN
    INSERT INTO private.ai_allowance_use AS u (kind, subject_id, period) VALUES ('company', v_org, v_month)
    ON CONFLICT (kind, subject_id, period) DO UPDATE SET updated_at = now() RETURNING u.reads INTO v_used;
    SELECT * INTO v_limit FROM private.ai_allowance_limit x WHERE x.kind = 'company';
    v_times := private.ai_allowance_times('company', v_org, v_month);
    -- Below the minimum every company is fine: only a busy one needs its drivers counted.
    IF v_used >= v_limit.per_month * v_times AND v_used >= private.ai_month_limit('company', v_org, v_month) THEN
      RETURN QUERY SELECT false, 'company_month', (date_trunc('month', v_local) + interval '1 month') AT TIME ZONE 'America/Jamaica', v_day, v_month;
      RETURN;
    END IF;
  END IF;

  IF v_user IS NOT NULL THEN
    SELECT * INTO v_limit FROM private.ai_allowance_limit x WHERE x.kind = v_kind;
    v_times := private.ai_allowance_times(v_kind, v_user, v_month);
    INSERT INTO private.ai_allowance_use AS u (kind, subject_id, period) VALUES (v_kind, v_user, v_month)
    ON CONFLICT (kind, subject_id, period) DO UPDATE SET updated_at = now() RETURNING u.reads INTO v_used;
    IF v_used >= v_limit.per_month * v_times THEN
      RETURN QUERY SELECT false, 'person_month', (date_trunc('month', v_local) + interval '1 month') AT TIME ZONE 'America/Jamaica', v_day, v_month;
      RETURN;
    END IF;
    IF v_limit.per_day IS NOT NULL THEN
      INSERT INTO private.ai_allowance_use AS u (kind, subject_id, period) VALUES (v_kind, v_user, v_day)
      ON CONFLICT (kind, subject_id, period) DO UPDATE SET updated_at = now() RETURNING u.reads INTO v_used;
      IF v_used >= v_limit.per_day * v_times THEN
        RETURN QUERY SELECT false, 'person_day', (date_trunc('day', v_local) + interval '1 day') AT TIME ZONE 'America/Jamaica', v_day, v_month;
        RETURN;
      END IF;
    END IF;
  END IF;

  UPDATE private.ai_allowance_use u SET reads = u.reads + 1, updated_at = now()
  WHERE (u.kind = 'company' AND u.subject_id = v_org AND u.period = v_month)
     OR (u.kind = v_kind AND u.subject_id = v_user AND u.period IN (v_day, v_month));
  RETURN QUERY SELECT true, NULL::text, NULL::timestamptz, v_day, v_month;
END $$;

-- The AI service failed: the read didn't happen. p_day and p_month are what take_ai_read answered.
-- Three steps in take_ai_read's order (company, month, day), so the two never wait for each other.
CREATE FUNCTION public.give_back_ai_read(p_for text, p_user text, p_org text, p_day text, p_month text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
  UPDATE private.ai_allowance_use u SET reads = GREATEST(u.reads - 1, 0), updated_at = now()
  WHERE p_for = 'fleet' AND u.kind = 'company' AND u.subject_id = btrim(p_org) AND u.period = p_month;
  UPDATE private.ai_allowance_use u SET reads = GREATEST(u.reads - 1, 0), updated_at = now()
  WHERE u.kind = CASE p_for WHEN 'plug' THEN 'plug' ELSE 'person' END AND u.subject_id = btrim(p_user) AND u.period = p_month;
  UPDATE private.ai_allowance_use u SET reads = GREATEST(u.reads - 1, 0), updated_at = now()
  WHERE u.kind = CASE p_for WHEN 'plug' THEN 'plug' ELSE 'person' END AND u.subject_id = btrim(p_user) AND u.period = p_day;
$$;

-- Fills and papers put off until tomorrow by a used-up day are read on the next run instead. p_user null = everyone's.
-- One being read right now is due again within 15 minutes, and is left alone.
CREATE FUNCTION private.ai_waiting_due_now(p_user text)
RETURNS void LANGUAGE sql SET search_path TO '' AS $$
  UPDATE fleet.fuel_photo_read_queue q SET next_attempt_at = now()
  WHERE q.done_at IS NULL AND q.last_error LIKE 'AI allowance_day%' AND q.next_attempt_at > now() + interval '15 minutes'
    AND (p_user IS NULL OR q.user_id = p_user);
  UPDATE fleet.service_paper_read_queue q SET next_attempt_at = now()
  FROM fleet.service_papers p
  WHERE p.id = q.paper_id AND q.done_at IS NULL AND q.last_error LIKE 'AI allowance_day%' AND q.next_attempt_at > now() + interval '15 minutes'
    AND (p_user IS NULL OR p.sent_by_user_id::text = p_user);
$$;

-- ---------------------------------------------------------------------------
-- What Dominion and Roam Fleet show
-- ---------------------------------------------------------------------------

CREATE FUNCTION public.ai_allowance_mine(p_org text, p_user text)
RETURNS TABLE (reads int, month_limit int, month text, seen int[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_month text := to_char(now() AT TIME ZONE 'America/Jamaica', 'YYYY-MM');
BEGIN
  RETURN QUERY SELECT
    COALESCE((SELECT u.reads FROM private.ai_allowance_use u WHERE u.kind = 'company' AND u.subject_id = p_org AND u.period = v_month), 0),
    private.ai_month_limit('company', p_org, v_month),
    v_month,
    ARRAY(SELECT s.level FROM private.ai_allowance_notice_seen s WHERE s.user_id = p_user AND s.org_id = p_org AND s.period = v_month);
END $$;

-- Seeing the 100% notice also settles the 80% one.
CREATE FUNCTION public.ai_allowance_notice_seen(p_org text, p_user text, p_level int)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
  INSERT INTO private.ai_allowance_notice_seen (user_id, org_id, period, level)
  SELECT p_user, p_org, to_char(now() AT TIME ZONE 'America/Jamaica', 'YYYY-MM'), l
  FROM unnest(ARRAY[80, 100]) l WHERE l <= p_level
  ON CONFLICT DO NOTHING;
$$;

CREATE FUNCTION public.ai_allowance_limits()
RETURNS TABLE (kind text, per_day int, per_month int, per_driver int, updated_at timestamptz, updated_by text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT l.kind, l.per_day, l.per_month, l.per_driver, l.updated_at, l.updated_by FROM private.ai_allowance_limit l;
$$;

-- All three limits are saved together, or none.
CREATE FUNCTION public.ai_allowance_save_limits(
  p_person_day int, p_person_month int, p_plug_day int, p_plug_month int, p_company_month int, p_company_driver int, p_by text
) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
  UPDATE private.ai_allowance_limit l
  SET per_day = v.d, per_month = v.m, per_driver = v.pd, updated_at = now(), updated_by = p_by
  FROM (VALUES ('person', p_person_day, p_person_month, NULL::int), ('plug', p_plug_day, p_plug_month, NULL), ('company', NULL, p_company_month, p_company_driver)) v(k, d, m, pd)
  WHERE l.kind = v.k;
  SELECT private.ai_waiting_due_now(NULL);
$$;

-- p_times null = put back to the normal share.
CREATE FUNCTION public.ai_allowance_set_extra(p_kind text, p_subject text, p_times int, p_this_month boolean, p_reason text, p_by text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF p_times IS NULL THEN
    DELETE FROM private.ai_allowance_extra e WHERE e.kind = p_kind AND e.subject_id = p_subject;
    RETURN;
  END IF;
  INSERT INTO private.ai_allowance_extra AS e (kind, subject_id, times, until_month, reason, given_by)
  VALUES (p_kind, p_subject, p_times, CASE WHEN p_this_month THEN to_char(now() AT TIME ZONE 'America/Jamaica', 'YYYY-MM') END, btrim(p_reason), p_by)
  ON CONFLICT (kind, subject_id) DO UPDATE SET
    times = EXCLUDED.times, until_month = EXCLUDED.until_month, reason = EXCLUDED.reason, given_by = EXCLUDED.given_by, given_at = now();
  -- Only a person has a daily limit, so only a person's fills wait for tomorrow.
  IF p_kind = 'person' THEN PERFORM private.ai_waiting_due_now(p_subject); END IF;
END $$;

-- This month's biggest users, and anyone with extra. p_filter: 'all', 'close' (80% to under 100%), 'over'.
CREATE FUNCTION public.ai_allowance_top(p_q text, p_filter text, p_limit int)
RETURNS TABLE (kind text, subject_id text, name text, reads int, month_limit int, cost_usd numeric, times int, until_month text, reason text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_month text := to_char(now() AT TIME ZONE 'America/Jamaica', 'YYYY-MM');
  v_q text := NULLIF(btrim(p_q), '');
BEGIN
  RETURN QUERY
  WITH everyone AS (
    SELECT u.kind, u.subject_id FROM private.ai_allowance_use u WHERE u.period = v_month
    UNION
    SELECT e.kind, e.subject_id FROM private.ai_allowance_extra e WHERE e.until_month IS NULL OR e.until_month >= v_month
  ), named AS (
    SELECT w.kind, w.subject_id,
      CASE WHEN w.kind = 'company'
        THEN COALESCE((SELECT o.name FROM public.organizations o WHERE o.id::text = w.subject_id), 'Company no longer here')
        ELSE COALESCE(
          (SELECT NULLIF(btrim(p.display_name), '') FROM explorer.profile p WHERE w.kind = 'plug' AND p.user_id::text = w.subject_id),
          (SELECT NULLIF(btrim(concat_ws(' ', d.first_name, d.last_name)), '') FROM public.driver_profiles d WHERE d.user_id::text = w.subject_id LIMIT 1),
          (SELECT COALESCE(NULLIF(btrim(a.raw_user_meta_data ->> 'name'), ''), NULLIF(btrim(a.raw_user_meta_data ->> 'full_name'), ''), a.email::text) FROM auth.users a WHERE a.id::text = w.subject_id),
          'Account no longer here')
      END AS name
    FROM everyone w
  ), rows AS (
    SELECT n.kind, n.subject_id, n.name, COALESCE(u.reads, 0) AS reads,
      private.ai_month_limit(n.kind, n.subject_id, v_month) AS month_limit,
      COALESCE(u.cost_usd, 0) AS cost_usd, x.times, x.until_month, x.reason
    FROM named n
    LEFT JOIN private.ai_allowance_use u ON u.kind = n.kind AND u.subject_id = n.subject_id AND u.period = v_month
    LEFT JOIN private.ai_allowance_extra x ON x.kind = n.kind AND x.subject_id = n.subject_id AND (x.until_month IS NULL OR x.until_month >= v_month)
    WHERE v_q IS NULL OR strpos(lower(n.name), lower(v_q)) > 0
  )
  SELECT r.kind, r.subject_id, r.name, r.reads, r.month_limit, r.cost_usd, r.times, r.until_month, r.reason
  FROM rows r
  WHERE COALESCE(p_filter, 'all') = 'all'
     OR (p_filter = 'over' AND r.reads >= r.month_limit)
     OR (p_filter = 'close' AND r.reads < r.month_limit AND r.reads >= r.month_limit * 0.8)
  ORDER BY r.reads::numeric / r.month_limit DESC, r.reads DESC, r.name
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
END $$;

-- ---------------------------------------------------------------------------
-- The meter: two pots (customers' photos, our own work) and each person's cost
-- ---------------------------------------------------------------------------

-- p_for: 'fleet', 'plug' or 'roam'. The pot's day total sits beside the provider's own, as '2026-12-28:customer'.
DROP FUNCTION public.log_api_usage(text, text, text, text, text, int, int, int, int, int, int, numeric, text, text, text, text, timestamptz);
CREATE FUNCTION public.log_api_usage(
  p_provider text, p_service text, p_route text, p_model text, p_status text, p_http_status int, p_latency_ms int,
  p_input_tokens int, p_output_tokens int, p_images int, p_requests int, p_cost_usd numeric,
  p_error_code text, p_error_message text, p_user_id text, p_org_id text, p_occurred_at timestamptz, p_for text DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_at timestamptz := COALESCE(p_occurred_at, now());
  v_day text := to_char(v_at AT TIME ZONE 'UTC', 'YYYY-MM-DD');
  v_month text := to_char(v_at AT TIME ZONE 'UTC', 'YYYY-MM');
  v_local_month text := to_char(v_at AT TIME ZONE 'America/Jamaica', 'YYYY-MM');
  v_err int := CASE WHEN p_status = 'error' THEN 1 ELSE 0 END;
  v_cost numeric := COALESCE(p_cost_usd, 0);
  v_period text;
BEGIN
  INSERT INTO private.api_usage_events (
    occurred_at, provider, service, route, model, status, http_status, latency_ms,
    input_tokens, output_tokens, images, requests, cost_usd, error_code, error_message, user_id, org_id
  ) VALUES (
    v_at, p_provider, p_service, p_route, p_model, COALESCE(p_status, 'success'), p_http_status, p_latency_ms,
    p_input_tokens, p_output_tokens, p_images, p_requests, v_cost, p_error_code, left(p_error_message, 500),
    p_user_id, p_org_id
  );
  FOREACH v_period IN ARRAY ARRAY[v_day, v_month] || CASE
    WHEN p_for IN ('fleet', 'plug') THEN ARRAY[v_day || ':customer']
    WHEN p_for = 'roam' THEN ARRAY[v_day || ':roam']
    ELSE ARRAY[]::text[] END
  LOOP
    INSERT INTO private.api_usage_totals AS t (provider, period, calls, errors, cost_usd, input_tokens, output_tokens, images, requests, updated_at)
    VALUES (p_provider, v_period, 1, v_err, v_cost, COALESCE(p_input_tokens, 0), COALESCE(p_output_tokens, 0), COALESCE(p_images, 0), COALESCE(p_requests, 0), now())
    ON CONFLICT (provider, period) DO UPDATE SET
      calls = t.calls + 1, errors = t.errors + EXCLUDED.errors, cost_usd = t.cost_usd + EXCLUDED.cost_usd,
      input_tokens = t.input_tokens + EXCLUDED.input_tokens, output_tokens = t.output_tokens + EXCLUDED.output_tokens,
      images = t.images + EXCLUDED.images, requests = t.requests + EXCLUDED.requests, updated_at = now();
  END LOOP;
  IF v_cost > 0 AND p_for IN ('fleet', 'plug') THEN
    -- Company first, then person: the same order take_ai_read locks them in.
    IF p_for = 'fleet' AND NULLIF(btrim(p_org_id), '') IS NOT NULL THEN
      INSERT INTO private.ai_allowance_use AS u (kind, subject_id, period, cost_usd) VALUES ('company', btrim(p_org_id), v_local_month, v_cost)
      ON CONFLICT (kind, subject_id, period) DO UPDATE SET cost_usd = u.cost_usd + EXCLUDED.cost_usd;
    END IF;
    IF NULLIF(btrim(p_user_id), '') IS NOT NULL THEN
      INSERT INTO private.ai_allowance_use AS u (kind, subject_id, period, cost_usd)
      VALUES (CASE p_for WHEN 'plug' THEN 'plug' ELSE 'person' END, btrim(p_user_id), v_local_month, v_cost)
      ON CONFLICT (kind, subject_id, period) DO UPDATE SET cost_usd = u.cost_usd + EXCLUDED.cost_usd;
    END IF;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Waiting fills and papers: who sent them, and waiting without using up a try
-- ---------------------------------------------------------------------------

ALTER TABLE fleet.fuel_photo_read_queue ADD COLUMN user_id text;
COMMENT ON COLUMN fleet.fuel_photo_read_queue.user_id IS 'Who sent the fill (sign-in id): its photo reads count toward their share.';

DROP FUNCTION public.fuel_photo_read_enqueue(text, text);
CREATE FUNCTION public.fuel_photo_read_enqueue(p_transaction_id text, p_organization_id text, p_user_id text DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path TO '' AS $$
  INSERT INTO fleet.fuel_photo_read_queue AS q (transaction_id, organization_id, user_id)
  VALUES (btrim(p_transaction_id), NULLIF(btrim(p_organization_id), ''), NULLIF(btrim(p_user_id), ''))
  ON CONFLICT (transaction_id) DO UPDATE SET
    organization_id = COALESCE(EXCLUDED.organization_id, q.organization_id),
    user_id = COALESCE(q.user_id, EXCLUDED.user_id),
    queued_at = now(), attempts = 0, next_attempt_at = now(), last_error = NULL, done_at = NULL, outcome = NULL;
$$;

-- Fills that waited for the same midnight are read oldest first.
DROP FUNCTION public.fuel_photo_read_claim(int);
CREATE FUNCTION public.fuel_photo_read_claim(p_limit int)
RETURNS TABLE (transaction_id text, organization_id text, attempts int, user_id text)
LANGUAGE sql SECURITY INVOKER SET search_path TO '' AS $$
  WITH due AS (
    SELECT q.transaction_id FROM fleet.fuel_photo_read_queue q
    WHERE q.done_at IS NULL AND q.next_attempt_at <= now()
    ORDER BY q.next_attempt_at, q.queued_at
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 5), 20))
    FOR UPDATE SKIP LOCKED
  ), taken AS (
    UPDATE fleet.fuel_photo_read_queue q
    SET attempts = q.attempts + 1, next_attempt_at = now() + interval '15 minutes'
    FROM due WHERE q.transaction_id = due.transaction_id
    RETURNING q.transaction_id, q.organization_id, q.attempts, q.user_id, q.queued_at
  )
  SELECT t.transaction_id, t.organization_id, t.attempts, t.user_id FROM taken t ORDER BY t.queued_at;
$$;

CREATE FUNCTION public.fuel_photo_read_postpone(p_transaction_id text, p_retry_at timestamptz, p_why text)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path TO '' AS $$
  UPDATE fleet.fuel_photo_read_queue
  SET attempts = GREATEST(attempts - 1, 0), next_attempt_at = p_retry_at, last_error = left(p_why, 500)
  WHERE transaction_id = btrim(p_transaction_id) AND done_at IS NULL;
$$;

CREATE FUNCTION public.service_paper_read_postpone(p_paper_id uuid, p_retry_at timestamptz, p_why text)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path TO '' AS $$
  UPDATE fleet.service_paper_read_queue
  SET attempts = GREATEST(attempts - 1, 0), next_attempt_at = p_retry_at, last_error = left(p_why, 500)
  WHERE paper_id = p_paper_id AND done_at IS NULL;
$$;

-- ---------------------------------------------------------------------------
-- Who may run them: the server only
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION private.ai_allowance_times(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.ai_company_active_drivers(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.ai_month_limit(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.ai_waiting_due_now(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.take_ai_read(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.give_back_ai_read(text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_allowance_mine(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_allowance_notice_seen(text, text, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_allowance_limits() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_allowance_save_limits(int, int, int, int, int, int, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_allowance_set_extra(text, text, int, boolean, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_allowance_top(text, text, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.log_api_usage(text, text, text, text, text, int, int, int, int, int, int, numeric, text, text, text, text, timestamptz, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fuel_photo_read_enqueue(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fuel_photo_read_claim(int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fuel_photo_read_postpone(text, timestamptz, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_paper_read_postpone(uuid, timestamptz, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.take_ai_read(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.give_back_ai_read(text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.ai_allowance_mine(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.ai_allowance_notice_seen(text, text, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.ai_allowance_limits() TO service_role;
GRANT EXECUTE ON FUNCTION public.ai_allowance_save_limits(int, int, int, int, int, int, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.ai_allowance_set_extra(text, text, int, boolean, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.ai_allowance_top(text, text, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.log_api_usage(text, text, text, text, text, int, int, int, int, int, int, numeric, text, text, text, text, timestamptz, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.fuel_photo_read_enqueue(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.fuel_photo_read_claim(int) TO service_role;
GRANT EXECUTE ON FUNCTION public.fuel_photo_read_postpone(text, timestamptz, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_paper_read_postpone(uuid, timestamptz, text) TO service_role;

-- ---------------------------------------------------------------------------
-- Shared limits: OpenAI had none; Google gets one pot for customers and one for our own work
-- ---------------------------------------------------------------------------

INSERT INTO public.kv_store_37f42386 (key, value) VALUES ('api_budget:openai', jsonb_build_object(
  'provider', 'openai', 'dailyBudgetUSD', 5, 'monthlyBudgetUSD', 30, 'hardStop', true,
  'updatedAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'updatedBy', 'AI allowance'))
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.kv_store_37f42386 AS k (key, value) VALUES ('api_budget:gemini', jsonb_build_object(
  'provider', 'gemini', 'dailyBudgetUSD', 15, 'monthlyBudgetUSD', 80, 'hardStop', true,
  'customerDailyUSD', 10, 'roamDailyUSD', 5,
  'updatedAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'updatedBy', 'AI allowance'))
ON CONFLICT (key) DO UPDATE SET value = jsonb_build_object('customerDailyUSD', 10, 'roamDailyUSD', 5) || k.value;

-- Daily counts are only needed for a day; months are kept.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    RAISE NOTICE 'pg_cron missing; ai-allowance-tidy not scheduled';
    RETURN;
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'ai-allowance-tidy';
  PERFORM cron.schedule('ai-allowance-tidy', '25 8 * * *',
    $cron$DELETE FROM private.ai_allowance_use WHERE length(period) = 10 AND period < to_char(now() - interval '60 days', 'YYYY-MM-DD')$cron$);
END $$;

NOTIFY pgrst, 'reload schema';

-- Scheduled jobs: wait long enough for the answer, and tell someone when they fail.
--
-- 1. Five jobs used pg_net's default wait of 5 seconds, so their calls were cut off and logged as timeouts
--    while the work was still running. They now wait, and note which call was theirs.
-- 2. Once an hour public.job_alerts_scan() looks for failed jobs, failed calls and red money checks. One alert
--    per problem until it recovers. evidence-cleanup/job-alerts sends them to Sentry, which emails the owner.
--    An alert that could not be sent stays in private.job_alerts and is tried again the next hour.
-- 3. rush-trip-recon-daily calls an empty address every night (its settings never existed). Switched off.
--
-- Not touched: pgss-daily-reset and ledger-io-snapshots-hourly.

-- ---------------------------------------------------------------------------
-- 1. Calls
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS private.job_calls (
  request_id bigint PRIMARY KEY,
  job text NOT NULL,
  called_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE private.job_calls IS 'Which job made which pg_net call. Kept for two days.';

-- One way for a job to call one of our edge functions: the cron secret, a real time limit, and a note of the call.
CREATE OR REPLACE FUNCTION private.call_edge_job(p_job text, p_path text, p_timeout_ms integer, p_body jsonb DEFAULT '{}'::jsonb)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_secret text;
  v_id bigint;
BEGIN
  SELECT s.value INTO v_secret FROM private.fleet_ops_secrets s WHERE s.name = 'fleet_cron_secret';
  IF v_secret IS NULL OR length(v_secret) < 8 THEN
    RAISE EXCEPTION 'fleet_cron_secret missing';
  END IF;
  v_id := net.http_post(
    url := 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/' || p_path,
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Fleet-Cron-Secret', v_secret),
    body := p_body,
    timeout_milliseconds := p_timeout_ms
  );
  INSERT INTO private.job_calls (request_id, job) VALUES (v_id, p_job)
  ON CONFLICT (request_id) DO UPDATE SET job = excluded.job, called_at = excluded.called_at;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION private.invoke_finance_recon() RETURNS bigint
LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $$ SELECT private.call_edge_job('finance-recon', 'finance-recon', 150000) $$;

CREATE OR REPLACE FUNCTION private.invoke_finance_doctor() RETURNS bigint
LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $$ SELECT private.call_edge_job('finance-doctor', 'finance-doctor', 150000) $$;

CREATE OR REPLACE FUNCTION private.invoke_evidence_cleanup() RETURNS bigint
LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $$ SELECT private.call_edge_job('evidence-cleanup', 'evidence-cleanup', 150000) $$;

CREATE OR REPLACE FUNCTION private.invoke_fuel_period_job_sweep() RETURNS bigint
LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $$ SELECT private.call_edge_job('fuel-period-job-sweep', 'fleet-fuel-cron', 120000) $$;

CREATE OR REPLACE FUNCTION private.invoke_spatial_index_canary() RETURNS bigint
LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $$ SELECT private.call_edge_job('spatial-index-canary', 'spatial-index-canary', 60000) $$;

-- ---------------------------------------------------------------------------
-- 2. Alerts
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS private.job_alerts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  problem_key text NOT NULL,
  title text NOT NULL,
  detail text NOT NULL DEFAULT '',
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  times_seen integer NOT NULL DEFAULT 1,
  recovered_at timestamptz,
  sent_at timestamptz,
  tried_at timestamptz,
  tries integer NOT NULL DEFAULT 0,
  last_error text
);
CREATE UNIQUE INDEX IF NOT EXISTS job_alerts_one_open ON private.job_alerts (problem_key) WHERE recovered_at IS NULL;
CREATE INDEX IF NOT EXISTS job_alerts_to_send ON private.job_alerts (id) WHERE sent_at IS NULL;
COMMENT ON TABLE private.job_alerts IS 'Problems with scheduled jobs and nightly money checks. One open row per problem; sent_at is empty until Sentry took it.';

CREATE TABLE IF NOT EXISTS private.job_watch_state (
  only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
  read_to_run bigint NOT NULL,
  read_to_response timestamptz NOT NULL,
  checked_at timestamptz
);
COMMENT ON TABLE private.job_watch_state IS 'How far job_alerts_scan has read. Starts today, so old failures are not reported.';
INSERT INTO private.job_watch_state (read_to_run, read_to_response)
SELECT coalesce((SELECT max(d.runid) FROM cron.job_run_details d), 0), now()
ON CONFLICT DO NOTHING;

ALTER TABLE private.job_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.job_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.job_watch_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.job_calls, private.job_alerts, private.job_watch_state FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.job_alert_set(p_key text, p_failing boolean, p_title text DEFAULT '', p_detail text DEFAULT '')
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  IF p_failing THEN
    INSERT INTO private.job_alerts AS a (problem_key, title, detail)
    VALUES (p_key, p_title, left(coalesce(p_detail, ''), 1000))
    ON CONFLICT (problem_key) WHERE recovered_at IS NULL
    DO UPDATE SET last_seen_at = now(), times_seen = a.times_seen + 1, detail = excluded.detail;
  ELSE
    UPDATE private.job_alerts SET recovered_at = now() WHERE problem_key = p_key AND recovered_at IS NULL;
  END IF;
END;
$$;

-- A nightly money check that started but saved no result, or saved that it crashed.
CREATE OR REPLACE FUNCTION private.job_alert_nightly_run(p_name text, p_command text, p_last_result timestamptz, p_error text, p_run_from bigint)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_started timestamptz;
BEGIN
  -- Fifteen minutes is far longer than the check may take.
  SELECT max(d.start_time) INTO v_started FROM cron.job_run_details d
  WHERE d.runid > p_run_from AND d.command LIKE '%' || p_command || '%'
    AND d.start_time BETWEEN now() - interval '26 hours' AND now() - interval '15 minutes';
  IF v_started IS NOT NULL AND (p_last_result IS NULL OR p_last_result < v_started) THEN
    PERFORM private.job_alert_set(p_name || ':run', true, format('Nightly check %s did not finish', p_name), 'It started but saved no result.');
  ELSIF p_last_result IS NOT NULL THEN
    PERFORM private.job_alert_set(p_name || ':run', p_error IS NOT NULL, format('Nightly check %s crashed', p_name), p_error);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.job_alerts_scan()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_state private.job_watch_state%ROWTYPE;
  v_run_to bigint;
  v_response_to timestamptz := now() - interval '5 seconds';
  v_day_ago_run bigint;
  r record;
  v_doctor record;
  v_recon record;
  v_now jsonb;
  v_out jsonb;
BEGIN
  SELECT * INTO v_state FROM private.job_watch_state FOR UPDATE;

  -- Stop before a run that is still going, so its end isn't missed. One stuck for over two hours is passed.
  SELECT coalesce(min(d.runid) FILTER (WHERE d.end_time IS NULL AND coalesce(d.start_time, now()) > now() - interval '2 hours') - 1,
    max(d.runid), v_state.read_to_run)
  INTO v_run_to FROM cron.job_run_details d WHERE d.runid > v_state.read_to_run;
  v_run_to := greatest(v_run_to, v_state.read_to_run);
  v_day_ago_run := v_run_to - 100000;

  -- ── Database jobs ──
  FOR r IN
    SELECT coalesce(j.jobname, 'job ' || j.jobid) AS job,
      count(*) AS runs, count(*) FILTER (WHERE d.status = 'failed') AS failed,
      (array_agg(d.status ORDER BY d.runid DESC))[1] = 'failed' AS last_failed,
      (array_agg(d.return_message ORDER BY d.runid DESC) FILTER (WHERE d.status = 'failed'))[1] AS message
    FROM cron.job_run_details d JOIN cron.job j ON j.jobid = d.jobid
    WHERE d.runid > v_state.read_to_run AND d.runid <= v_run_to AND d.status IN ('succeeded', 'failed')
    GROUP BY 1
  LOOP
    IF r.failed >= 3 OR (r.last_failed AND (r.failed >= 2 OR r.runs <= 2)) THEN
      PERFORM private.job_alert_set('job:' || r.job, true, format('Scheduled job %s failed', r.job),
        format('%s of %s runs failed. %s', r.failed, r.runs, coalesce(r.message, '')));
    ELSIF NOT r.last_failed THEN
      PERFORM private.job_alert_set('job:' || r.job, false);
    END IF; -- One blip of a job that runs every minute is neither a problem nor a recovery.
  END LOOP;
  UPDATE private.job_alerts a SET recovered_at = now()
  WHERE a.recovered_at IS NULL AND a.problem_key LIKE 'job:%'
    AND NOT EXISTS (SELECT 1 FROM cron.job j WHERE j.active AND 'job:' || coalesce(j.jobname, 'job ' || j.jobid) = a.problem_key);

  -- ── Calls to our edge functions. The two money checks are judged by their saved result below. ──
  FOR r IN
    WITH answers AS (
      SELECT h.id, h.created, h.status_code, h.timed_out, h.error_msg, h.content,
        (h.status_code IS NULL OR h.status_code NOT BETWEEN 200 AND 299 OR h.timed_out OR h.error_msg IS NOT NULL) AS bad,
        coalesce(c.job, (SELECT kv.value FROM jsonb_each_text(h.headers) kv WHERE lower(kv.key) = 'x-roam-function' LIMIT 1)) AS name
      FROM net._http_response h LEFT JOIN private.job_calls c ON c.request_id = h.id
      WHERE h.created > v_state.read_to_response AND h.created <= v_response_to
    ), maybe AS (
      -- An answer without a name: which jobs that run at most twice an hour could have made the call?
      SELECT a.id, string_agg(DISTINCT m.job, ', ' ORDER BY m.job) AS jobs
      FROM answers a CROSS JOIN LATERAL (
        SELECT coalesce(j.jobname, 'job ' || j.jobid) AS job
        FROM cron.job_run_details d JOIN cron.job j ON j.jobid = d.jobid
        WHERE d.runid > v_state.read_to_run - 5000 AND d.command LIKE '%invoke\_%'
          AND d.start_time BETWEEN a.created - interval '65 minutes' AND a.created
        GROUP BY 1
        HAVING count(*) <= 2 AND max(d.start_time) >= a.created - interval '185 seconds'
      ) m
      WHERE a.bad AND a.name IS NULL
      GROUP BY a.id
    ), named AS (
      SELECT a.*, CASE WHEN a.name IS NOT NULL THEN 'call:' || a.name WHEN m.jobs IS NOT NULL THEN 'maybe:' || m.jobs
        WHEN a.bad THEN 'call:unknown' END AS key
      FROM answers a LEFT JOIN maybe m ON m.id = a.id
    )
    SELECT n.key, count(*) AS calls, count(*) FILTER (WHERE n.bad) AS failed,
      (array_agg(n.bad ORDER BY n.created DESC))[1] AS last_failed,
      (array_agg(CASE WHEN n.timed_out OR n.error_msg ILIKE '%timeout%' THEN 'It did not answer in time.'
          WHEN n.status_code IS NOT NULL THEN format('It answered %s. %s', n.status_code, left(n.content, 300))
          ELSE coalesce(n.error_msg, 'No answer.') END ORDER BY n.created DESC) FILTER (WHERE n.bad))[1] AS message
    FROM named n WHERE n.key IS NOT NULL AND n.key NOT IN ('call:finance-recon', 'call:finance-doctor')
    GROUP BY n.key
  LOOP
    IF r.key LIKE 'maybe:%' OR r.failed >= 3 OR (r.key <> 'call:unknown' AND r.last_failed AND (r.failed >= 2 OR r.calls <= 2)) THEN
      PERFORM private.job_alert_set(r.key, true,
        CASE WHEN r.key = 'call:unknown' THEN 'Calls made by scheduled jobs are failing'
          WHEN r.key LIKE 'maybe:%' THEN 'A call made by one of these jobs failed: ' || substr(r.key, 7)
          ELSE format('Call to %s failed', substr(r.key, 6)) END,
        format('%s of %s calls failed. %s', r.failed, r.calls, r.message));
    ELSIF NOT r.last_failed THEN
      PERFORM private.job_alert_set(r.key, false);
    END IF;
  END LOOP;
  -- Calls we can't name never report a success, so quiet is what tells they recovered.
  UPDATE private.job_alerts SET recovered_at = now()
  WHERE recovered_at IS NULL
    AND ((problem_key = 'call:unknown' AND last_seen_at < now() - interval '3 hours')
      OR (problem_key LIKE 'maybe:%' AND last_seen_at < now() - interval '8 days'));

  -- ── finance-doctor ──
  SELECT d.ran_at, d.blocking, d.report INTO v_doctor FROM ledger.finance_doctor_runs d ORDER BY d.ran_at DESC LIMIT 1;
  PERFORM private.job_alert_nightly_run('finance-doctor', 'invoke_finance_doctor', v_doctor.ran_at, v_doctor.report->>'error', v_day_ago_run);
  IF v_doctor.ran_at IS NOT NULL AND v_doctor.report->>'error' IS NULL THEN
    SELECT coalesce(jsonb_object_agg(q.key, q.detail), '{}'::jsonb) INTO v_now FROM (
    SELECT 'finance-doctor:money:' || split_part(p.line, ' ', 1) AS key, string_agg(p.line, '. ') AS detail
    FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(v_doctor.report->'problems') = 'array' THEN v_doctor.report->'problems'
      WHEN v_doctor.blocking THEN '["The nightly ledger check is red"]'::jsonb ELSE '[]'::jsonb END) p(line)
    GROUP BY 1) q;
    PERFORM private.job_alert_set(n.key, true, 'Ledger check found a problem', n.value) FROM jsonb_each_text(v_now) n;
    UPDATE private.job_alerts a SET recovered_at = now()
    WHERE a.recovered_at IS NULL AND a.problem_key LIKE 'finance-doctor:money:%'
      AND NOT v_now ? a.problem_key;
  END IF;

  -- ── finance-recon: each serious kind of difference is its own problem, the small ones share one ──
  SELECT f.ran_at, f.drift_count, f.details,
    (SELECT x->>'message' FROM jsonb_array_elements(CASE WHEN jsonb_typeof(f.details) = 'array' THEN f.details ELSE '[]'::jsonb END) x
      WHERE x->>'kind' = 'RUN_FAILED' LIMIT 1) AS error
  INTO v_recon FROM ledger.finance_recon_runs f ORDER BY f.ran_at DESC LIMIT 1;
  PERFORM private.job_alert_nightly_run('finance-recon', 'invoke_finance_recon', v_recon.ran_at, v_recon.error, v_day_ago_run);
  IF v_recon.ran_at IS NOT NULL AND v_recon.error IS NULL THEN
    SELECT coalesce(jsonb_object_agg(q.key, q.detail), '{}'::jsonb) INTO v_now FROM (
    SELECT 'finance-recon:drift:' || CASE WHEN x->>'severity' = 'critical' THEN x->>'kind' ELSE 'small' END AS key,
      format('%s differences in all. Kinds: %s', v_recon.drift_count, string_agg(DISTINCT x->>'kind', ', ')) AS detail
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_recon.details) = 'array' THEN v_recon.details ELSE '[]'::jsonb END) x
    WHERE x->>'kind' IS NOT NULL
    GROUP BY 1) q;
    PERFORM private.job_alert_set(n.key, true, CASE WHEN n.key = 'finance-recon:drift:small' THEN 'Week money has small differences'
      ELSE 'Week money does not match: ' || split_part(n.key, ':', 3) END, n.value) FROM jsonb_each_text(v_now) n;
    UPDATE private.job_alerts a SET recovered_at = now()
    WHERE a.recovered_at IS NULL AND a.problem_key LIKE 'finance-recon:drift:%'
      AND NOT v_now ? a.problem_key;
  END IF;

  UPDATE private.job_watch_state SET read_to_run = v_run_to, read_to_response = greatest(v_response_to, v_state.read_to_response), checked_at = now();
  DELETE FROM private.job_calls WHERE called_at < now() - interval '2 days';
  DELETE FROM private.job_alerts WHERE recovered_at < now() - interval '180 days' AND sent_at IS NOT NULL;

  -- Everything Sentry has not taken yet, oldest first. A try in the last half hour is still being sent.
  WITH picked AS (
    UPDATE private.job_alerts SET tried_at = now(), tries = tries + 1
    WHERE id IN (SELECT a.id FROM private.job_alerts a
      WHERE a.sent_at IS NULL AND (a.tried_at IS NULL OR a.tried_at < now() - interval '30 minutes')
      ORDER BY a.id LIMIT 25)
    RETURNING *
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'key', p.problem_key, 'title', p.title, 'detail', p.detail,
    'firstSeenAt', p.first_seen_at, 'recovered', p.recovered_at IS NOT NULL) ORDER BY p.id), '[]'::jsonb) INTO v_out FROM picked p;
  RETURN v_out;
END;
$$;
COMMENT ON FUNCTION public.job_alerts_scan() IS 'Hourly: find failed jobs, failed calls and red money checks since the last look, and return the alerts still to be sent.';

-- p_error empty = Sentry took it. Otherwise it stays to be sent again.
CREATE OR REPLACE FUNCTION public.job_alerts_mark(p_id bigint, p_error text DEFAULT NULL)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $$
  UPDATE private.job_alerts SET sent_at = CASE WHEN p_error IS NULL THEN now() END, last_error = left(p_error, 300)
  WHERE id = p_id AND sent_at IS NULL;
$$;
COMMENT ON FUNCTION public.job_alerts_mark(bigint, text) IS 'Record that an alert was sent, or why it was not.';

CREATE OR REPLACE FUNCTION private.invoke_job_alerts() RETURNS bigint
LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $$ SELECT private.call_edge_job('job-alerts', 'evidence-cleanup/job-alerts', 120000) $$;

REVOKE ALL ON FUNCTION private.call_edge_job(text, text, integer, jsonb), private.job_alert_set(text, boolean, text, text),
  private.job_alert_nightly_run(text, text, timestamptz, text, bigint), private.invoke_job_alerts(),
  private.invoke_finance_recon(), private.invoke_finance_doctor(), private.invoke_evidence_cleanup(),
  private.invoke_fuel_period_job_sweep(), private.invoke_spatial_index_canary()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.job_alerts_scan() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.job_alerts_mark(bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_alerts_scan(), public.job_alerts_mark(bigint, text) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Schedules
-- ---------------------------------------------------------------------------
SELECT cron.unschedule(j.jobid) FROM cron.job j WHERE j.jobname = 'rush-trip-recon-daily';
SELECT cron.schedule('job-alerts-hourly', '41 * * * *', 'SELECT private.invoke_job_alerts();');

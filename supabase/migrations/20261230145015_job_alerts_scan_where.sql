-- The API on live refuses an UPDATE with no WHERE (safeupdate), so the hourly alert look failed. The table has one row.
-- Otherwise the same function as in 20261230071743_job_alerts.sql.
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

  UPDATE private.job_watch_state SET read_to_run = v_run_to, read_to_response = greatest(v_response_to, v_state.read_to_response), checked_at = now() WHERE true;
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
REVOKE ALL ON FUNCTION public.job_alerts_scan() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_alerts_scan() TO service_role;

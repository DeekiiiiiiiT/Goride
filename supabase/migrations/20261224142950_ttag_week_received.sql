-- A week fully pulled from T-Tag counts as received in Week Reconciliation, the same as an uploaded statement.
--
-- Before: Upload inputs only looked for uploaded files (fleet.import_batches), and a pull never left one, so a
-- fully pulled week stayed "Missing" and held every later step.
-- Now: when a pull run ends (finished, stopped, paused or expired), each week whose seven days are read for every
-- active tag gets a receipt for the usage statement; the top-ups get theirs once every tag's top-ups were read
-- after the week ended. An uploaded file always wins: it is never replaced here, and a later upload supersedes
-- the pull receipt through the shared semantic key. Closed weeks are left alone.
--
-- Undo: drop trigger ttag_pull_runs_week_received on fleet.ttag_pull_runs, drop the two functions, and set
-- status = 'superseded' on fleet.import_batches rows with type = 'ttag_pull'.

CREATE OR REPLACE FUNCTION toll_system.ttag_mark_weeks_received(p_org text)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_week date;
  v_sunday date;
  v_week_end timestamptz;
  v_source text;
  v_rows int;
  v_minor bigint;
  v_live fleet.import_batches%ROWTYPE;
  v_id text;
  v_done int;
  v_changed boolean;
  v_weeks int := 0;
  v_line text;
  v_tags text[];
  v_problems int;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('ttag_week_received:' || p_org, 0));

  FOR v_week IN
    SELECT DISTINCT date_trunc('week', d.day)::date
    FROM fleet.ttag_pull_days d
    WHERE d.organization_id = p_org
    ORDER BY 1
  LOOP
    v_sunday := v_week + 6;
    v_week_end := (v_week + 7)::timestamp AT TIME ZONE 'America/Jamaica';
    v_changed := false;

    CONTINUE WHEN EXISTS (
      SELECT 1 FROM recon.week_runs w
      WHERE w.organization_id = p_org AND w.week_key = v_week AND w.state = 'closed'
    );

    -- Every tag that was in a car that week needs all seven days, even if it was retired since. A spare tag in
    -- no car can't be pulled and holds nothing up. A tag from another company can't be pulled either, so it
    -- keeps the week waiting for its file. Tags with no car history fall back to the car they are in now.
    SELECT coalesce(array_agg(t.id), '{}') INTO v_tags
    FROM fleet.toll_tags t
    WHERE t.organization_id = p_org
      AND (
        EXISTS (
          SELECT 1 FROM fleet.toll_tag_assignments a
          WHERE a.organization_id = p_org AND a.tag_id = t.id AND a.assigned_at < v_week_end
            AND (a.unassigned_at IS NULL OR a.unassigned_at > v_week::timestamp AT TIME ZONE 'America/Jamaica')
        )
        OR (
          lower(btrim(coalesce(t.payload_json ->> 'status', 'active'))) = 'active'
          AND nullif(btrim(coalesce(t.vehicle_id, t.payload_json ->> 'assignedVehicleId', '')), '') IS NOT NULL
          AND (t.created_at AT TIME ZONE 'America/Jamaica')::date <= v_sunday
          AND NOT EXISTS (SELECT 1 FROM fleet.toll_tag_assignments a WHERE a.organization_id = p_org AND a.tag_id = t.id)
        )
      );
    CONTINUE WHEN EXISTS (
      SELECT 1 FROM fleet.toll_tags t
      WHERE t.organization_id = p_org AND t.id = ANY (v_tags)
        AND (SELECT count(*) FROM fleet.ttag_pull_days d
             WHERE d.organization_id = p_org AND d.toll_tag_id = t.id
               AND d.day BETWEEN v_week AND v_sunday) < 7
    );
    -- At least one tag really was read for the whole week.
    CONTINUE WHEN NOT EXISTS (
      SELECT 1 FROM fleet.ttag_pull_days d
      WHERE d.organization_id = p_org AND d.day BETWEEN v_week AND v_sunday
      GROUP BY d.toll_tag_id HAVING count(*) = 7
    );

    FOREACH v_source IN ARRAY ARRAY['toll_usage', 'toll_topup'] LOOP
      v_problems := 0;
      IF v_source = 'toll_usage' THEN
        SELECT count(*), coalesce(sum(c.amount_minor), 0) INTO v_rows, v_minor
        FROM toll.charges c
        WHERE c.organization_id = p_org::uuid AND c.week_key = v_week AND c.paid_by = 'tag'
          AND NOT c.is_legacy AND NOT c.after_seal
          AND c.duplicate_of IS NULL AND c.evidence_status <> 'rejected';
        -- Rows the latest read of each day could not save (e.g. a plaza Roam doesn't know).
        SELECT count(*) INTO v_problems
        FROM fleet.ttag_pull_days d
        JOIN fleet.toll_tags t ON t.id = d.toll_tag_id
        JOIN fleet.ttag_pull_runs r ON r.id = d.run_id
        CROSS JOIN LATERAL jsonb_array_elements(r.problems) p
        WHERE d.organization_id = p_org AND d.day BETWEEN v_week AND v_sunday
          AND p ->> 'day' = d.day::text
          AND p ->> 'tagNumber' = btrim(coalesce(nullif(t.tag_number, ''), t.payload_json ->> 'tagNumber', ''));
      ELSE
        -- Top-ups are read once per tag at the end of its pull, so that read must be after the week ended.
        CONTINUE WHEN EXISTS (
          SELECT 1 FROM fleet.toll_tags t
          WHERE t.organization_id = p_org AND t.id = ANY (v_tags)
            AND NOT EXISTS (
              SELECT 1 FROM fleet.ttag_pull_runs r
              WHERE r.organization_id = p_org AND r.started_at >= v_week_end
                AND (r.tag_stats -> t.id ->> 'block')::boolean
            )
        );
        SELECT count(*), coalesce(sum(u.amount_minor), 0) INTO v_rows, v_minor
        FROM toll.tag_topups u
        WHERE u.organization_id = p_org::uuid AND u.week_key = v_week;
      END IF;

      SELECT * INTO v_live FROM fleet.import_batches b
      WHERE b.organization_id = p_org AND b.source_id = v_source
        AND b.status IN ('completed', 'committed') AND b.week_keys[1] = v_week
      ORDER BY (b.type = 'ttag_pull') LIMIT 1;

      IF NOT FOUND THEN
        v_id := gen_random_uuid()::text;
        INSERT INTO fleet.import_batches (
          id, organization_id, legacy_kv_id, file_name, upload_date, status, record_count, type,
          period_start, period_end, source_id, coverage_start, coverage_end, data_start, data_end,
          week_keys, semantic_key, rows_committed, payload_json
        ) VALUES (
          v_id, p_org, 'batch:' || v_id, 'T-Tag pull', now(), 'completed', v_rows, 'ttag_pull',
          v_week, v_sunday, v_source, v_week, v_sunday, v_week, v_sunday,
          ARRAY[v_week], format('toll:%s:%s:%s:%s', v_source, p_org, v_week, v_sunday), v_rows,
          jsonb_build_object('sourceId', v_source, 'ttagPull', true, 'amountMinor', v_minor, 'problemCount', v_problems)
        )
        ON CONFLICT DO NOTHING;
        GET DIAGNOSTICS v_done = ROW_COUNT;
        v_changed := v_changed OR v_done > 0;
      ELSIF v_live.type = 'ttag_pull'
        AND (v_live.rows_committed IS DISTINCT FROM v_rows
             OR (v_live.payload_json ->> 'amountMinor')::bigint IS DISTINCT FROM v_minor
             OR (v_live.payload_json ->> 'problemCount')::int IS DISTINCT FROM v_problems) THEN
        -- A later pull found more for this week.
        UPDATE fleet.import_batches SET
          upload_date = now(), record_count = v_rows, rows_committed = v_rows,
          payload_json = payload_json || jsonb_build_object('amountMinor', v_minor, 'problemCount', v_problems)
        WHERE id = v_live.id;
        v_changed := true;
      END IF;
    END LOOP;

    IF v_changed THEN
      v_weeks := v_weeks + 1;
      FOR v_line IN
        SELECT w.service_line FROM recon.week_runs w
        WHERE w.organization_id = p_org AND w.week_key = v_week
      LOOP
        PERFORM public.recon_enqueue_week_desk(p_org, v_line, v_week, 0);
      END LOOP;
    END IF;
  END LOOP;

  RETURN v_weeks;
END;
$$;
REVOKE ALL ON FUNCTION toll_system.ttag_mark_weeks_received(text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fleet.ttag_pull_runs_week_received()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM toll_system.ttag_mark_weeks_received(NEW.organization_id);
  RETURN NEW;
EXCEPTION WHEN others THEN
  -- The tolls are already saved: a receipt problem must never undo the pull. The next pull tries again.
  RAISE WARNING 'ttag week received failed for %: %', NEW.organization_id, SQLERRM;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION fleet.ttag_pull_runs_week_received() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS ttag_pull_runs_week_received ON fleet.ttag_pull_runs;
CREATE TRIGGER ttag_pull_runs_week_received
  AFTER UPDATE OF status ON fleet.ttag_pull_runs
  FOR EACH ROW
  WHEN (OLD.finished_at IS NULL AND NEW.finished_at IS NOT NULL)
  EXECUTE FUNCTION fleet.ttag_pull_runs_week_received();

-- Weeks already fully pulled.
DO $$
DECLARE v_org text;
BEGIN
  FOR v_org IN SELECT DISTINCT d.organization_id FROM fleet.ttag_pull_days d LOOP
    PERFORM toll_system.ttag_mark_weeks_received(v_org);
  END LOOP;
END $$;

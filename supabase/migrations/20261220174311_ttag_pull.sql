-- Pull from T-Tag: the shared toll source, pull runs/days, limits and server RPCs.
-- Plan: docs/plans/ttag-pull.md sections 6-8.
-- No logbook INSERT here: Supabase records migration versions itself.

-- 1. The existing toll import core accepts the new portal source. --------------------------------
ALTER TABLE toll.charges DROP CONSTRAINT IF EXISTS charges_source_check;
ALTER TABLE toll.charges
  ADD CONSTRAINT charges_source_check
  CHECK (source IN ('tag_statement', 'ttag_portal', 'driver_cash', 'roam_ride', 'manual', 'legacy'));

-- One physical tag crossing has one key across both tag sources (CSV and T-Tag).
CREATE UNIQUE INDEX IF NOT EXISTS charges_org_tag_ref_uidx
  ON toll.charges (organization_id, source_ref)
  WHERE source IN ('tag_statement', 'ttag_portal');

CREATE OR REPLACE FUNCTION toll_system.source_rank(p_source text)
RETURNS int LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE p_source
    WHEN 'roam_ride' THEN 3
    WHEN 'tag_statement' THEN 2
    WHEN 'ttag_portal' THEN 2
    WHEN 'driver_cash' THEN 1
    ELSE 0
  END;
$$;

-- A tag-source duplicate is looked up across CSV and T-Tag, while other sources keep their own keys.
CREATE OR REPLACE FUNCTION toll_system.import_charge_row(p_company uuid, p_source text, p_paid_by text, p_row jsonb,
                                                        p_decision uuid, p_cmd text, p_line int)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ref      text := nullif(btrim(p_row ->> 'source_ref'), '');
  v_at       timestamptz := (p_row ->> 'occurred_at')::timestamptz;
  v_amount   bigint := (p_row ->> 'amount_minor')::bigint;
  v_vehicle  text := nullif(p_row ->> 'vehicle_id', '');
  v_plaza    text := nullif(p_row ->> 'plaza_id', '');
  v_evidence text := CASE WHEN p_paid_by = 'cash' THEN coalesce(nullif(p_row ->> 'evidence_status', ''), 'unverified') ELSE 'verified' END;
  v_week     date;
  v_ex       toll.charges%ROWTYPE;
  v_new      uuid;
  v_cand     record;
  v_window   int;
  v_line     int := p_line;
  v_has_alloc boolean;
BEGIN
  IF v_ref IS NULL OR v_at IS NULL OR v_amount IS NULL OR v_amount <= 0 THEN
    RETURN jsonb_build_object('status', 'rejected', 'reason', 'source_ref, occurred_at and amount_minor > 0 are required', 'line', v_line);
  END IF;
  IF v_evidence NOT IN ('unverified', 'verified') THEN v_evidence := 'unverified'; END IF;
  v_week := ledger.jamaica_week_start(v_at);

  -- Already imported? Tag crossings share their source_ref across CSV and T-Tag.
  IF p_source IN ('tag_statement', 'ttag_portal') THEN
    SELECT * INTO v_ex FROM toll.charges c
    WHERE c.organization_id = p_company AND c.source_ref = v_ref
      AND c.source IN ('tag_statement', 'ttag_portal');
  ELSE
    SELECT * INTO v_ex FROM toll.charges c
    WHERE c.organization_id = p_company AND c.source = p_source AND c.source_ref = v_ref;
  END IF;
  IF FOUND THEN
    IF v_ex.amount_minor = v_amount THEN
      RETURN jsonb_build_object('status', 'unchanged', 'id', v_ex.id, 'line', v_line);
    END IF;
    SELECT EXISTS (SELECT 1 FROM toll.allocations a WHERE a.organization_id = p_company AND a.charge_id = v_ex.id
                     AND a.reversed_by IS NULL) INTO v_has_alloc;
    IF v_has_alloc OR v_ex.after_seal OR toll_system.week_is_sealed(p_company, v_ex.week_key) OR v_ex.duplicate_of IS NOT NULL THEN
      INSERT INTO toll.charge_changes (organization_id, charge_id, field, old_value, new_value, pending, decision_id)
      VALUES (p_company, v_ex.id, 'amount_minor', v_ex.amount_minor::text, v_amount::text, true, p_decision);
      RETURN jsonb_build_object('status', 'correction_pending', 'id', v_ex.id, 'line', v_line);
    END IF;
    -- Open week, nothing depends on it: apply now (P16 when it was posted).
    IF v_ex.evidence_status = 'verified' THEN
      v_line := v_line + 1;
      PERFORM toll_system.post(p_company,
        'P16_' || CASE WHEN v_amount > v_ex.amount_minor THEN 'up_' ELSE 'down_' END || v_ex.paid_by,
        abs(v_amount - v_ex.amount_minor), v_ex.occurred_at, p_cmd, v_line,
        jsonb_build_object('charge_id', v_ex.id, 'driver_id', v_ex.driver_id));
    END IF;
    INSERT INTO toll.charge_changes (organization_id, charge_id, field, old_value, new_value, pending, decision_id)
    VALUES (p_company, v_ex.id, 'amount_minor', v_ex.amount_minor::text, v_amount::text, false, p_decision);
    UPDATE toll.charges SET amount_minor = v_amount, version = version + 1, updated_at = now()
    WHERE organization_id = p_company AND id = v_ex.id;
    RETURN jsonb_build_object('status', 'corrected', 'id', v_ex.id, 'line', v_line);
  END IF;

  -- New row in a sealed week: kept, listed, never posted.
  IF toll_system.week_is_sealed(p_company, v_week) THEN
    INSERT INTO toll.charges (organization_id, vehicle_id, driver_id, plaza_id, occurred_at, week_key, time_precision,
                              amount_minor, paid_by, source, source_ref, evidence_status, after_seal, evidence)
    VALUES (p_company, v_vehicle, nullif(p_row ->> 'driver_id', ''), v_plaza, v_at, v_week,
            coalesce(nullif(p_row ->> 'time_precision', ''), 'minute'), v_amount, p_paid_by, p_source, v_ref, v_evidence, true,
            coalesce(p_row -> 'evidence', '{}'::jsonb))
    RETURNING id INTO v_new;
    RETURN jsonb_build_object('status', 'after_seal', 'id', v_new, 'line', v_line);
  END IF;

  INSERT INTO toll.charges (organization_id, vehicle_id, driver_id, plaza_id, occurred_at, week_key, time_precision,
                            amount_minor, paid_by, source, source_ref, evidence_status, evidence)
  VALUES (p_company, v_vehicle, nullif(p_row ->> 'driver_id', ''), v_plaza, v_at, v_week,
          coalesce(nullif(p_row ->> 'time_precision', ''), 'minute'), v_amount, p_paid_by, p_source, v_ref, v_evidence,
          coalesce(p_row -> 'evidence', '{}'::jsonb))
  RETURNING id INTO v_new;

  -- Cross-source duplicate within the plaza's window (auto rule, B2).
  IF v_vehicle IS NOT NULL AND v_plaza IS NOT NULL THEN
    SELECT coalesce((SELECT pr.auto_duplicate_window_minutes FROM toll.plaza_rules pr WHERE pr.plaza_id = v_plaza), 10)
      INTO v_window;
    SELECT c.* INTO v_cand FROM toll.charges c
    WHERE c.organization_id = p_company AND c.id <> v_new AND c.vehicle_id = v_vehicle AND c.plaza_id = v_plaza
      AND c.source <> p_source AND NOT c.is_legacy AND NOT c.after_seal AND c.duplicate_of IS NULL
      AND c.evidence_status <> 'rejected'
      AND abs(extract(epoch FROM (c.occurred_at - v_at))) <= v_window * 60
    ORDER BY abs(extract(epoch FROM (c.occurred_at - v_at))), c.id LIMIT 1;

    IF FOUND THEN
      IF toll_system.source_rank(v_cand.source) >= toll_system.source_rank(p_source) THEN
        -- The existing record wins: the new one is the duplicate (never posted).
        UPDATE toll.charges SET duplicate_of = v_cand.id WHERE organization_id = p_company AND id = v_new;
        RETURN jsonb_build_object('status', 'duplicate', 'id', v_new, 'duplicate_of', v_cand.id, 'line', v_line);
      END IF;
      -- The new one wins. Auto only when nothing depends on the loser and its week is open; else a review pair.
      SELECT EXISTS (SELECT 1 FROM toll.allocations a WHERE a.organization_id = p_company AND a.charge_id = v_cand.id
                       AND a.reversed_by IS NULL) INTO v_has_alloc;
      IF v_has_alloc OR toll_system.week_is_sealed(p_company, v_cand.week_key) THEN
        INSERT INTO toll.duplicate_reviews (organization_id, charge_a, charge_b, decision_id)
        VALUES (p_company, least(v_new, v_cand.id), greatest(v_new, v_cand.id), p_decision)
        ON CONFLICT (organization_id, charge_a, charge_b) DO NOTHING;
      ELSE
        IF v_cand.evidence_status = 'verified' THEN
          v_line := v_line + 1;
          PERFORM toll_system.post(p_company, CASE WHEN v_cand.paid_by = 'tag' THEN 'P2_tag_crossing' ELSE 'P3_cash_verified' END,
                                   v_cand.amount_minor, v_cand.occurred_at, p_cmd, v_line,
                                   jsonb_build_object('charge_id', v_cand.id, 'driver_id', v_cand.driver_id), true);
        END IF;
        UPDATE toll.charges SET duplicate_of = v_new, version = version + 1, updated_at = now()
        WHERE organization_id = p_company AND id = v_cand.id;
      END IF;
    ELSE
      -- Review list: a cross-source record for the same vehicle and plaza on the same day (outside the window).
      SELECT c.* INTO v_cand FROM toll.charges c
      WHERE c.organization_id = p_company AND c.id <> v_new AND c.vehicle_id = v_vehicle AND c.plaza_id = v_plaza
        AND c.source <> p_source AND NOT c.is_legacy AND c.duplicate_of IS NULL AND c.evidence_status <> 'rejected'
        AND (c.occurred_at AT TIME ZONE 'America/Jamaica')::date = (v_at AT TIME ZONE 'America/Jamaica')::date
      LIMIT 1;
      IF FOUND THEN
        INSERT INTO toll.duplicate_reviews (organization_id, charge_a, charge_b, decision_id)
        VALUES (p_company, least(v_new, v_cand.id), greatest(v_new, v_cand.id), p_decision)
        ON CONFLICT (organization_id, charge_a, charge_b) DO NOTHING;
      END IF;
    END IF;
  END IF;

  IF v_evidence = 'verified' THEN
    v_line := v_line + 1;
    PERFORM toll_system.post(p_company, CASE WHEN p_paid_by = 'tag' THEN 'P2_tag_crossing' ELSE 'P3_cash_verified' END,
                             v_amount, v_at, p_cmd, v_line,
                             jsonb_build_object('charge_id', v_new, 'driver_id', nullif(p_row ->> 'driver_id', '')));
  END IF;
  RETURN jsonb_build_object('status', CASE WHEN EXISTS (SELECT 1 FROM toll.duplicate_reviews d WHERE d.organization_id = p_company
                                                   AND (d.charge_a = v_new OR d.charge_b = v_new) AND d.status = 'open')
                                           THEN 'review_pair' ELSE 'new' END,
                            'id', v_new, 'line', v_line);
END;
$$;

-- Latest import_batch (from 20261113162537), with ttag_portal accepted and routed to tag charges.
CREATE OR REPLACE FUNCTION toll_system.import_batch(p_company uuid, p_kind text, p_rows jsonb, p_decision uuid, p_cmd text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  r        jsonb;
  v_i      int := 0;
  v_line   int := 0;
  v_res    jsonb;
  v_report jsonb := '[]'::jsonb;
  v_at     timestamptz;
  v_amt    bigint;
  v_acct   uuid;
  v_week   date;
  v_new    uuid;
  v_platform text;
  v_trip   text;
BEGIN
  IF p_kind NOT IN ('tag_statement', 'ttag_portal', 'topups', 'driver_cash', 'uber', 'indrive') THEN
    RAISE EXCEPTION 'BAD_REQUEST: kind must be tag_statement, ttag_portal, topups, driver_cash, uber or indrive';
  END IF;

  FOR r IN SELECT value FROM jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) LOOP
    v_i := v_i + 1;
    v_res := NULL;

    IF p_kind IN ('tag_statement', 'ttag_portal', 'driver_cash') THEN
      v_res := toll_system.import_charge_row(
        p_company,
        p_kind,
        CASE WHEN p_kind IN ('tag_statement', 'ttag_portal') THEN 'tag' ELSE 'cash' END,
        r, p_decision, p_cmd, v_line
      );

    ELSIF p_kind = 'topups' THEN
      v_amt := (r ->> 'amount_minor')::bigint;
      IF nullif(r ->> 'source_ref', '') IS NULL OR v_amt IS NULL OR v_amt <= 0 OR (r ->> 'topped_up_on') IS NULL THEN
        v_res := jsonb_build_object('status', 'rejected', 'reason', 'source_ref, topped_up_on and amount_minor > 0 are required');
      ELSIF EXISTS (SELECT 1 FROM toll.tag_topups t WHERE t.organization_id = p_company AND t.source_ref = r ->> 'source_ref') THEN
        v_res := jsonb_build_object('status', CASE WHEN (SELECT t.amount_minor FROM toll.tag_topups t WHERE t.organization_id = p_company
                                                          AND t.source_ref = r ->> 'source_ref') = v_amt
                                                   THEN 'unchanged' ELSE 'topup_changed_needs_person' END);
      ELSE
        v_week := date_trunc('week', (r ->> 'topped_up_on')::date)::date;
        IF toll_system.week_is_sealed(p_company, v_week) THEN
          v_res := jsonb_build_object('status', 'refused_sealed_week', 'week_key', v_week);
        ELSE
          INSERT INTO toll.tag_accounts (organization_id, provider, account_ref, vehicle_id)
          VALUES (p_company, coalesce(nullif(r ->> 'provider', ''), 'tag'), coalesce(nullif(r ->> 'account_ref', ''), 'default'),
                  nullif(r ->> 'vehicle_id', ''))
          ON CONFLICT (organization_id, provider, account_ref) DO UPDATE SET vehicle_id = coalesce(excluded.vehicle_id, toll.tag_accounts.vehicle_id)
          RETURNING id INTO v_acct;
          INSERT INTO toll.tag_topups (organization_id, tag_account_id, amount_minor, topped_up_on, week_key, source_ref)
          VALUES (p_company, v_acct, v_amt, (r ->> 'topped_up_on')::date, v_week, r ->> 'source_ref')
          RETURNING id INTO v_new;
          v_line := v_line + 1;
          PERFORM toll_system.post(p_company, 'P1_tag_topup', v_amt,
                                   ((r ->> 'topped_up_on')::date + time '12:00') AT TIME ZONE 'America/Jamaica', p_cmd, v_line,
                                   jsonb_build_object('tag_topup_id', v_new));
          v_res := jsonb_build_object('status', 'new', 'id', v_new);
        END IF;
      END IF;

    ELSE  -- uber / indrive
      v_platform := p_kind;
      IF r ->> 'row_type' = 'trip' THEN
        v_trip := nullif(r ->> 'platform_trip_id', '');
        IF v_trip IS NULL THEN
          v_res := jsonb_build_object('status', 'rejected', 'reason', 'platform_trip_id is required');
        ELSE
          INSERT INTO toll.platform_trips (organization_id, platform, platform_trip_id, driver_id, vehicle_id, request_at,
                                           pickup_at, dropoff_at, time_precision, payment_method)
          VALUES (p_company, v_platform, v_trip, nullif(r ->> 'driver_id', ''), nullif(r ->> 'vehicle_id', ''),
                  (r ->> 'request_at')::timestamptz, (r ->> 'pickup_at')::timestamptz, (r ->> 'dropoff_at')::timestamptz,
                  coalesce(nullif(r ->> 'time_precision', ''), 'minute'), coalesce(nullif(r ->> 'payment_method', ''), 'unknown'))
          ON CONFLICT (organization_id, platform, platform_trip_id) DO UPDATE
            SET driver_id      = coalesce(excluded.driver_id, toll.platform_trips.driver_id),
                vehicle_id     = coalesce(excluded.vehicle_id, toll.platform_trips.vehicle_id),
                request_at     = coalesce(excluded.request_at, toll.platform_trips.request_at),
                pickup_at      = coalesce(excluded.pickup_at, toll.platform_trips.pickup_at),
                dropoff_at     = coalesce(excluded.dropoff_at, toll.platform_trips.dropoff_at),
                time_precision = excluded.time_precision,
                payment_method = CASE WHEN excluded.payment_method = 'unknown' THEN toll.platform_trips.payment_method
                                      ELSE excluded.payment_method END;
          v_amt := coalesce((r ->> 'toll_payback_minor')::bigint, 0);
          IF v_amt > 0 THEN
            v_at := coalesce((r ->> 'dropoff_at')::timestamptz, (r ->> 'request_at')::timestamptz);
            v_res := toll_system.import_payback_row(p_company, v_platform, 'trip_line', 'trip:' || v_trip, v_trip,
                       nullif(r ->> 'driver_id', ''), (v_at AT TIME ZONE 'America/Jamaica')::date, ledger.jamaica_week_start(v_at),
                       v_amt, CASE WHEN r ->> 'payment_method' = 'cash' THEN 'driver' ELSE 'fleet' END, v_at, p_cmd, v_line);
          ELSE
            v_res := jsonb_build_object('status', 'trip_only');
          END IF;
        END IF;
      ELSIF r ->> 'row_type' = 'adjustment' THEN
        v_amt := (r ->> 'amount_minor')::bigint;
        IF nullif(r ->> 'reference', '') IS NULL OR v_amt IS NULL OR v_amt = 0 OR (r ->> 'paid_on') IS NULL THEN
          v_res := jsonb_build_object('status', 'rejected', 'reason', 'reference, paid_on and a non-zero amount_minor are required');
        ELSIF v_amt < 0 THEN
          INSERT INTO toll.reported_take_backs (organization_id, platform, reference, driver_id, paid_on, amount_minor,
                                                import_decision_id)
          VALUES (p_company, v_platform, r ->> 'reference', nullif(r ->> 'driver_id', ''), (r ->> 'paid_on')::date, -v_amt, p_decision)
          ON CONFLICT (organization_id, platform, reference) DO NOTHING;
          v_res := jsonb_build_object('status', 'take_back_needs_person', 'amount_minor', v_amt, 'reference', r ->> 'reference',
                                      'driver_id', nullif(r ->> 'driver_id', ''), 'paid_on', r ->> 'paid_on');
        ELSE
          v_week := ledger.jamaica_week_start(((r ->> 'paid_on')::date + time '12:00') AT TIME ZONE 'America/Jamaica');
          v_res := toll_system.import_payback_row(p_company, v_platform, 'adjustment', r ->> 'reference', NULL,
                     nullif(r ->> 'driver_id', ''), (r ->> 'paid_on')::date, v_week, v_amt, 'fleet',
                     ((r ->> 'paid_on')::date + time '12:00') AT TIME ZONE 'America/Jamaica', p_cmd, v_line);
        END IF;
      ELSE
        v_res := jsonb_build_object('status', 'rejected', 'reason', 'row_type must be trip or adjustment');
      END IF;
    END IF;

    IF v_res ? 'line' THEN v_line := (v_res ->> 'line')::int; END IF;
    v_report := v_report || jsonb_build_array((v_res - 'line') || jsonb_build_object('row', v_i,
                  'ref', coalesce(r ->> 'source_ref', r ->> 'reference', r ->> 'platform_trip_id'))
                  || CASE WHEN v_res ? 'amount_minor' THEN '{}'::jsonb
                          ELSE jsonb_strip_nulls(jsonb_build_object('amount_minor',
                                 coalesce(nullif(r ->> 'toll_payback_minor', '')::bigint, nullif(r ->> 'amount_minor', '')::bigint)))
                     END);
  END LOOP;

  RETURN jsonb_build_object(
    'kind', p_kind, 'rows', v_i,
    'counts', (SELECT coalesce(jsonb_object_agg(s, n), '{}'::jsonb) FROM (
                 SELECT x ->> 'status' AS s, count(*) AS n FROM jsonb_array_elements(v_report) x GROUP BY 1) c),
    'report', v_report);
END;
$$;

REVOKE ALL ON FUNCTION toll_system.source_rank(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION toll_system.import_charge_row(uuid, text, text, jsonb, uuid, text, int) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION toll_system.import_batch(uuid, text, jsonb, uuid, text) FROM PUBLIC, anon, authenticated, service_role;

-- 2. Global Fleet Admin settings for T-Tag pulls. ------------------------------------------------
-- Kept under toll (the toll platform settings area), one row, service-role RPCs only.
CREATE TABLE IF NOT EXISTS toll.ttag_pull_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT true,
  weekly_open_day smallint NOT NULL DEFAULT 1 CHECK (weekly_open_day BETWEEN 1 AND 7),
  weekly_open_time time NOT NULL DEFAULT '06:00',
  min_gap_minutes int NOT NULL DEFAULT 60 CHECK (min_gap_minutes > 0),
  max_per_day int NOT NULL DEFAULT 3 CHECK (max_per_day > 0),
  max_per_week int NOT NULL DEFAULT 10 CHECK (max_per_week > 0),
  max_per_month int NOT NULL DEFAULT 25 CHECK (max_per_month > 0),
  max_pages_per_pull int NOT NULL DEFAULT 120 CHECK (max_pages_per_pull > 0),
  max_starts_per_hour int NOT NULL DEFAULT 10 CHECK (max_starts_per_hour > 0),
  max_running int NOT NULL DEFAULT 3 CHECK (max_running > 0),
  min_extension_version text NOT NULL DEFAULT '1.0.0'
    CHECK (min_extension_version ~ '^[0-9]+(\.[0-9]+){0,3}$'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT ttag_pull_settings_quota_order CHECK (max_per_day <= max_per_week AND max_per_week <= max_per_month)
);

INSERT INTO toll.ttag_pull_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

REVOKE ALL ON TABLE toll.ttag_pull_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE toll.ttag_pull_settings TO service_role;
ALTER TABLE toll.ttag_pull_settings ENABLE ROW LEVEL SECURITY;

-- 3. Pull runs and finished days. ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fleet.ttag_pull_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id text NOT NULL,
  started_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'waiting_sign_in'
    CHECK (status IN ('waiting_sign_in', 'reading', 'done', 'stopped', 'failed')),
  stop_reason text
    CHECK (stop_reason IS NULL OR stop_reason IN
      ('cancelled', 'sign_in_timeout', 'site_changed', 'signed_out', 'site_down', 'page_cap', 'paused',
       'idle_timeout', 'ticket_expired')),
  pages_read int NOT NULL DEFAULT 0 CHECK (pages_read >= 0),
  page_keys text[] NOT NULL DEFAULT '{}'::text[],
  tolls_new int NOT NULL DEFAULT 0 CHECK (tolls_new >= 0),
  topups_new int NOT NULL DEFAULT 0 CHECK (topups_new >= 0),
  duplicates int NOT NULL DEFAULT 0 CHECK (duplicates >= 0),
  late_tolls int NOT NULL DEFAULT 0 CHECK (late_tolls >= 0),
  late_weeks jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(late_weeks) = 'array'),
  problems jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(problems) = 'array'),
  quota_refunded boolean NOT NULL DEFAULT false,
  extension_version text NOT NULL CHECK (char_length(extension_version) BETWEEN 1 AND 40),
  ticket_hash text NOT NULL UNIQUE,
  ticket_expires_at timestamptz NOT NULL,
  ticket_targets jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(ticket_targets) = 'array'),
  account_tags jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(account_tags) = 'array'),
  account_tags_seen boolean NOT NULL DEFAULT false,
  tag_stats jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(tag_stats) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ttag_pull_runs_finish_state CHECK
    ((status IN ('waiting_sign_in', 'reading')) = (finished_at IS NULL))
);

CREATE INDEX IF NOT EXISTS ttag_pull_runs_org_started_idx
  ON fleet.ttag_pull_runs (organization_id, started_at DESC);
CREATE INDEX IF NOT EXISTS ttag_pull_runs_active_activity_idx
  ON fleet.ttag_pull_runs (status, last_activity_at);
CREATE UNIQUE INDEX IF NOT EXISTS ttag_pull_runs_one_active_per_org_uidx
  ON fleet.ttag_pull_runs (organization_id)
  WHERE status IN ('waiting_sign_in', 'reading');

CREATE TABLE IF NOT EXISTS fleet.ttag_pull_days (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id text NOT NULL,
  toll_tag_id text NOT NULL REFERENCES fleet.toll_tags(id) ON DELETE CASCADE,
  day date NOT NULL,
  finished_at timestamptz NOT NULL DEFAULT now(),
  run_id uuid NOT NULL REFERENCES fleet.ttag_pull_runs(id) ON DELETE RESTRICT,
  rows_seen int NOT NULL DEFAULT 0 CHECK (rows_seen >= 0),
  CONSTRAINT ttag_pull_days_tag_day_key UNIQUE (toll_tag_id, day)
);

CREATE INDEX IF NOT EXISTS ttag_pull_days_org_day_idx
  ON fleet.ttag_pull_days (organization_id, day DESC);
CREATE INDEX IF NOT EXISTS ttag_pull_days_run_idx
  ON fleet.ttag_pull_days (run_id);

CREATE OR REPLACE FUNCTION fleet.ttag_pull_days_check_org()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_org text;
BEGIN
  SELECT t.organization_id INTO v_org FROM fleet.toll_tags t WHERE t.id = NEW.toll_tag_id;
  IF v_org IS DISTINCT FROM NEW.organization_id THEN
    RAISE EXCEPTION USING MESSAGE = 'TTAG_TAG_NOT_IN_FLEET', ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION fleet.ttag_pull_days_check_org() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS ttag_pull_days_check_org ON fleet.ttag_pull_days;
CREATE TRIGGER ttag_pull_days_check_org
  BEFORE INSERT OR UPDATE ON fleet.ttag_pull_days
  FOR EACH ROW EXECUTE FUNCTION fleet.ttag_pull_days_check_org();

DROP TRIGGER IF EXISTS set_updated_at ON fleet.ttag_pull_runs;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON fleet.ttag_pull_runs
  FOR EACH ROW EXECUTE FUNCTION fleet.set_updated_at();
DROP TRIGGER IF EXISTS set_updated_at ON toll.ttag_pull_settings;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON toll.ttag_pull_settings
  FOR EACH ROW EXECUTE FUNCTION fleet.set_updated_at();

-- The same owner/manager rule as toll.manage, from the same tables, and never fleet_admin.
CREATE OR REPLACE FUNCTION toll_system.user_can_read_ttag_pull(p_user uuid, p_company uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_user IS NOT NULL AND p_company IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.organizations o
      WHERE o.id = p_company AND o.owner_id = p_user AND coalesce(o.product_line, 'fleet') = 'fleet'
    )
    OR EXISTS (
      SELECT 1 FROM platform.user_roles ur
      JOIN platform.roles r ON r.id = ur.role_id
      WHERE ur.user_id = p_user
        AND ur.scope_type = 'organization'
        AND ur.scope_id = p_company
        AND ur.status = 'active'
        AND (ur.expires_at IS NULL OR ur.expires_at > now())
        AND r.name IN ('fleet_owner', 'fleet_manager', 'fleet_accountant', 'fleet_viewer')
    )
  );
$$;
REVOKE ALL ON FUNCTION toll_system.user_can_read_ttag_pull(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fleet.ttag_pull_can_read(p_org text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_org IS NOT NULL
    AND p_org ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND toll_system.user_can_read_ttag_pull(auth.uid(), p_org::uuid);
$$;
REVOKE ALL ON FUNCTION fleet.ttag_pull_can_read(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION fleet.ttag_pull_can_read(text) TO authenticated;

ALTER TABLE fleet.ttag_pull_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE fleet.ttag_pull_days ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ttag_pull_runs_select ON fleet.ttag_pull_runs;
CREATE POLICY ttag_pull_runs_select ON fleet.ttag_pull_runs
  FOR SELECT TO authenticated USING (fleet.ttag_pull_can_read(organization_id));
DROP POLICY IF EXISTS ttag_pull_runs_no_direct_write ON fleet.ttag_pull_runs;
CREATE POLICY ttag_pull_runs_no_direct_write ON fleet.ttag_pull_runs
  FOR ALL TO authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS ttag_pull_days_select ON fleet.ttag_pull_days;
CREATE POLICY ttag_pull_days_select ON fleet.ttag_pull_days
  FOR SELECT TO authenticated USING (fleet.ttag_pull_can_read(organization_id));
DROP POLICY IF EXISTS ttag_pull_days_no_direct_write ON fleet.ttag_pull_days;
CREATE POLICY ttag_pull_days_no_direct_write ON fleet.ttag_pull_days
  FOR ALL TO authenticated USING (false) WITH CHECK (false);

REVOKE ALL ON TABLE fleet.ttag_pull_runs, fleet.ttag_pull_days FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE fleet.ttag_pull_runs, fleet.ttag_pull_days TO authenticated;
GRANT ALL ON TABLE fleet.ttag_pull_runs, fleet.ttag_pull_days TO service_role;

-- 4. Small shared helpers. -----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION toll_system.ttag_version_at_least(p_current text, p_min text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  c text[];
  m text[];
  i int;
  ci int;
  mi int;
BEGIN
  IF p_current IS NULL OR p_current !~ '^[0-9]+(\.[0-9]+){0,3}$' THEN RETURN false; END IF;
  IF p_min IS NULL OR p_min !~ '^[0-9]+(\.[0-9]+){0,3}$' THEN p_min := '0'; END IF;
  c := string_to_array(p_current, '.');
  m := string_to_array(p_min, '.');
  FOR i IN 1..4 LOOP
    ci := coalesce(nullif(c[i], '')::int, 0);
    mi := coalesce(nullif(m[i], '')::int, 0);
    IF ci > mi THEN RETURN true; END IF;
    IF ci < mi THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
EXCEPTION WHEN numeric_value_out_of_range OR invalid_text_representation THEN
  RETURN false;
END;
$$;
REVOKE ALL ON FUNCTION toll_system.ttag_version_at_least(text, text) FROM PUBLIC, anon, authenticated, service_role;

-- Close a stale run. A waiting run times out after 10 minutes; a reading run after 15 idle minutes.
-- The sign-in clean-failure refund happens at most once per fleet per Jamaica day.
CREATE OR REPLACE FUNCTION toll_system.ttag_expire_runs(p_company uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  r record;
  v_refund boolean;
BEGIN
  FOR r IN
    SELECT * FROM fleet.ttag_pull_runs x
    WHERE x.status IN ('waiting_sign_in', 'reading')
      AND (p_company IS NULL OR x.organization_id = p_company::text)
    FOR UPDATE SKIP LOCKED
  LOOP
    IF r.status = 'waiting_sign_in' AND now() >= r.started_at + interval '10 minutes' THEN
      v_refund := r.tolls_new = 0
        AND r.topups_new = 0
        AND NOT EXISTS (SELECT 1 FROM fleet.ttag_pull_days d WHERE d.run_id = r.id)
        AND NOT EXISTS (
          SELECT 1 FROM fleet.ttag_pull_runs x
          WHERE x.organization_id = r.organization_id
            AND x.quota_refunded
            AND (x.started_at AT TIME ZONE 'America/Jamaica')::date =
                (r.started_at AT TIME ZONE 'America/Jamaica')::date
        );
      UPDATE fleet.ttag_pull_runs
      SET status = 'failed', stop_reason = 'sign_in_timeout', finished_at = now(),
          quota_refunded = v_refund, last_activity_at = now(), updated_at = now()
      WHERE id = r.id;
    ELSIF r.last_activity_at < now() - interval '15 minutes' THEN
      UPDATE fleet.ttag_pull_runs
      SET status = 'stopped', stop_reason = 'idle_timeout', finished_at = now(), updated_at = now()
      WHERE id = r.id;
    END IF;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION toll_system.ttag_expire_runs(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Earliest timestamptz at which the time-based fleet/global limits let this fleet start.
-- NULL means no time-based limit is blocking. The caller also checks one running pull per fleet
-- and the global running cap.
CREATE OR REPLACE FUNCTION toll_system.ttag_next_allowed_at(p_company uuid, p_at timestamptz DEFAULT now())
RETURNS timestamptz
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  s toll.ttag_pull_settings%ROWTYPE;
  v_local timestamp;
  v_day_start timestamptz;
  v_week_start timestamptz;
  v_month_start timestamptz;
  v_next timestamptz;
  v_candidate timestamptz := NULL;
  v_day int;
  v_week int;
  v_month int;
  v_last timestamptz;
  v_global_hour int;
  v_oldest timestamptz;
BEGIN
  SELECT * INTO s FROM toll.ttag_pull_settings WHERE id = 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_local := p_at AT TIME ZONE 'America/Jamaica';
  v_day_start := date_trunc('day', v_local) AT TIME ZONE 'America/Jamaica';
  v_week_start := date_trunc('week', v_local) AT TIME ZONE 'America/Jamaica';
  v_month_start := date_trunc('month', v_local) AT TIME ZONE 'America/Jamaica';

  SELECT coalesce(max(started_at), '-infinity'::timestamptz) INTO v_last
  FROM fleet.ttag_pull_runs WHERE organization_id = p_company::text;
  IF v_last <> '-infinity'::timestamptz THEN
    v_candidate := GREATEST(v_candidate, v_last + make_interval(mins => s.min_gap_minutes));
  END IF;

  SELECT
    count(*) FILTER (WHERE started_at >= v_day_start),
    count(*) FILTER (WHERE started_at >= v_week_start),
    count(*) FILTER (WHERE started_at >= v_month_start)
  INTO v_day, v_week, v_month
  FROM fleet.ttag_pull_runs
  WHERE organization_id = p_company::text AND NOT quota_refunded;

  IF v_day >= s.max_per_day THEN
    v_next := (date_trunc('day', v_local) + interval '1 day') AT TIME ZONE 'America/Jamaica';
    v_candidate := GREATEST(v_candidate, v_next);
  END IF;
  IF v_week >= s.max_per_week THEN
    v_next := (date_trunc('week', v_local) + interval '1 week') AT TIME ZONE 'America/Jamaica';
    v_candidate := GREATEST(v_candidate, v_next);
  END IF;
  IF v_month >= s.max_per_month THEN
    v_next := (date_trunc('month', v_local) + interval '1 month') AT TIME ZONE 'America/Jamaica';
    v_candidate := GREATEST(v_candidate, v_next);
  END IF;

  SELECT count(*), min(started_at)
  INTO v_global_hour, v_oldest
  FROM fleet.ttag_pull_runs
  WHERE started_at > p_at - interval '1 hour';
  IF v_global_hour >= s.max_starts_per_hour AND v_oldest IS NOT NULL THEN
    v_candidate := GREATEST(v_candidate, v_oldest + interval '1 hour');
  END IF;

  IF v_candidate IS NULL OR v_candidate <= p_at THEN RETURN NULL; END IF;
  RETURN v_candidate;
END;
$$;
REVOKE ALL ON FUNCTION toll_system.ttag_next_allowed_at(uuid, timestamptz) FROM PUBLIC, anon, authenticated, service_role;

-- The last finished day in the contiguous block that starts at the earliest finished day.
CREATE OR REPLACE FUNCTION toll_system.ttag_tag_pulled_up_to(p_company uuid, p_tag_id text)
RETURNS date
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH span AS (
    SELECT min(d.day) AS first_day, max(d.day) AS last_day
    FROM fleet.ttag_pull_days d
    WHERE d.organization_id = p_company::text AND d.toll_tag_id = p_tag_id
  ), gap AS (
    SELECT min(g::date) AS first_gap
    FROM span s
    CROSS JOIN LATERAL generate_series(s.first_day, s.last_day, interval '1 day') g
    WHERE s.first_day IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM fleet.ttag_pull_days d
        WHERE d.organization_id = p_company::text AND d.toll_tag_id = p_tag_id AND d.day = g::date
      )
  )
  SELECT CASE WHEN s.first_day IS NULL THEN NULL
              WHEN g.first_gap IS NULL THEN s.last_day
              ELSE g.first_gap - 1 END
  FROM span s CROSS JOIN gap g;
$$;
REVOKE ALL ON FUNCTION toll_system.ttag_tag_pulled_up_to(uuid, text) FROM PUBLIC, anon, authenticated, service_role;

-- Active T-Tag tags in one fleet's Roam inventory.
CREATE OR REPLACE FUNCTION toll_system.ttag_active_tags(p_company uuid)
RETURNS TABLE(tag_id text, tag_number text, vehicle_id text, tag_name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    t.id,
    btrim(coalesce(nullif(t.tag_number, ''), t.payload_json ->> 'tagNumber', '')) AS tag_number,
    nullif(btrim(coalesce(t.vehicle_id, t.payload_json ->> 'assignedVehicleId', '')), '') AS vehicle_id,
    btrim(coalesce(t.payload_json ->> 'name', t.payload_json ->> 'tagName', '')) AS tag_name
  FROM fleet.toll_tags t
  WHERE t.organization_id = p_company::text
    AND lower(btrim(coalesce(t.payload_json ->> 'provider', ''))) = 't-tag'
    AND lower(btrim(coalesce(t.payload_json ->> 'status', 'active'))) = 'active'
    AND btrim(coalesce(nullif(t.tag_number, ''), t.payload_json ->> 'tagNumber', '')) <> ''
  ORDER BY lower(btrim(coalesce(nullif(t.tag_number, ''), t.payload_json ->> 'tagNumber', '')));
$$;
REVOKE ALL ON FUNCTION toll_system.ttag_active_tags(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- The person's profile name (full_name, then name/display_name), else their e-mail.
CREATE OR REPLACE FUNCTION toll_system.ttag_user_display_name(p_user uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(
    nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(u.raw_user_meta_data ->> 'name'), ''),
    nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
    nullif(btrim(u.email), ''),
    u.id::text
  )
  FROM auth.users u
  WHERE u.id = p_user;
$$;
REVOKE ALL ON FUNCTION toll_system.ttag_user_display_name(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- 5. Start a pull (authenticated route checks the caller; the database checks the same role and
-- every limit, under one advisory lock, and returns the short-lived ticket). ------------------------
CREATE OR REPLACE FUNCTION public.ttag_pull_start(
  p_company uuid,
  p_user uuid,
  p_extension_version text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  s toll.ttag_pull_settings%ROWTYPE;
  v_now timestamptz := now();
  v_local timestamp;
  v_today date;
  v_yesterday date;
  v_company text := p_company::text;
  v_running fleet.ttag_pull_runs%ROWTYPE;
  v_by_name text;
  v_tag record;
  v_targets jsonb := '[]'::jsonb;
  v_days jsonb;
  v_newest date;
  v_anchor date;
  v_first date;
  v_last date;
  v_first_missing date;
  v_read_from date;
  v_min_finished date;
  v_last_start timestamptz;
  v_day int;
  v_week int;
  v_month int;
  v_global_hour int;
  v_global_running int;
  v_next timestamptz;
  v_reason text := NULL;
  v_ticket text;
  v_run_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('roam_ttag_pull_start', 0));
  PERFORM toll_system.ttag_expire_runs(NULL);

  IF p_company IS NULL OR p_user IS NULL
     OR NOT toll_system.user_can_manage_tolls(p_user, p_company) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN');
  END IF;

  SELECT * INTO s FROM toll.ttag_pull_settings WHERE id = 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PAUSED');
  END IF;
  IF NOT s.enabled THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PAUSED');
  END IF;
  IF NOT toll_system.ttag_version_at_least(
       nullif(btrim(p_extension_version), ''), s.min_extension_version
     ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'EXTENSION_TOO_OLD',
      'minExtensionVersion', s.min_extension_version);
  END IF;

  SELECT * INTO v_running FROM fleet.ttag_pull_runs r
  WHERE r.organization_id = v_company AND r.status IN ('waiting_sign_in', 'reading')
  ORDER BY r.started_at DESC LIMIT 1;
  IF FOUND THEN
    v_by_name := toll_system.ttag_user_display_name(v_running.started_by);
    RETURN jsonb_build_object('ok', false, 'code', 'PULL_RUNNING',
      'running', jsonb_build_object(
        'runId', v_running.id,
        'startedAt', v_running.started_at,
        'startedBy', coalesce(v_by_name, v_running.started_by::text)
      ));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM toll_system.ttag_active_tags(p_company)) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NO_TAGS');
  END IF;

  v_local := v_now AT TIME ZONE 'America/Jamaica';
  v_today := v_local::date;
  v_yesterday := v_today - 1;

  SELECT coalesce(max(r.started_at), '-infinity'::timestamptz) INTO v_last_start
  FROM fleet.ttag_pull_runs r WHERE r.organization_id = v_company;
  SELECT
    count(*) FILTER (WHERE r.started_at >= date_trunc('day', v_local) AT TIME ZONE 'America/Jamaica'),
    count(*) FILTER (WHERE r.started_at >= date_trunc('week', v_local) AT TIME ZONE 'America/Jamaica'),
    count(*) FILTER (WHERE r.started_at >= date_trunc('month', v_local) AT TIME ZONE 'America/Jamaica')
  INTO v_day, v_week, v_month
  FROM fleet.ttag_pull_runs r
  WHERE r.organization_id = v_company AND NOT r.quota_refunded;
  SELECT count(*) INTO v_global_hour
  FROM fleet.ttag_pull_runs r WHERE r.started_at > v_now - interval '1 hour';
  SELECT count(*) INTO v_global_running
  FROM fleet.ttag_pull_runs r WHERE r.status IN ('waiting_sign_in', 'reading');

  v_next := toll_system.ttag_next_allowed_at(p_company, v_now);
  IF v_last_start <> '-infinity'::timestamptz
     AND v_last_start + make_interval(mins => s.min_gap_minutes) > v_now THEN
    v_reason := 'gap';
  ELSIF v_day >= s.max_per_day THEN
    v_reason := 'day';
  ELSIF v_week >= s.max_per_week THEN
    v_reason := 'week';
  ELSIF v_month >= s.max_per_month THEN
    v_reason := 'month';
  ELSIF v_global_hour >= s.max_starts_per_hour THEN
    v_reason := 'global_hour';
  END IF;
  IF v_global_running >= s.max_running THEN
    v_reason := 'global_running';
  END IF;
  IF v_reason IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'LIMIT',
      'reason', v_reason,
      'nextAllowedAt', CASE WHEN v_reason = 'global_running' THEN v_next ELSE v_next END);
  END IF;

  -- Days to read per tag: first pull starts after the newest toll (or 30 days back); later pulls
  -- read every unfinished day plus the two-day overlap. Today is never marked finished.
  FOR v_tag IN SELECT * FROM toll_system.ttag_active_tags(p_company) LOOP
    v_days := '[]'::jsonb;
    SELECT min(d.day), max(d.day) INTO v_first, v_last
    FROM fleet.ttag_pull_days d
    WHERE d.organization_id = v_company AND d.toll_tag_id = v_tag.tag_id;
    v_min_finished := v_first;

    IF v_min_finished IS NULL THEN
      SELECT max((c.occurred_at AT TIME ZONE 'America/Jamaica')::date) INTO v_newest
      FROM toll.charges c
      WHERE c.organization_id = p_company
        AND c.vehicle_id IN (
          SELECT a.vehicle_id FROM fleet.toll_tag_assignments a
          WHERE a.organization_id = v_company AND a.tag_id = v_tag.tag_id
          UNION
          SELECT v_tag.vehicle_id WHERE v_tag.vehicle_id IS NOT NULL
        )
        AND c.duplicate_of IS NULL
        AND c.evidence_status <> 'rejected';
      IF v_newest IS NOT NULL THEN
        v_anchor := v_newest + 1;
      ELSE
        v_anchor := v_today - 30;
      END IF;
      IF v_anchor <= v_yesterday THEN
        SELECT coalesce(jsonb_agg(to_char(g::date, 'YYYY-MM-DD') ORDER BY g), '[]'::jsonb)
        INTO v_days
        FROM generate_series(v_anchor, v_yesterday, interval '1 day') g;
      END IF;
    ELSE
      v_anchor := v_min_finished;
      SELECT min(g::date) FILTER (WHERE NOT EXISTS (
        SELECT 1 FROM fleet.ttag_pull_days d
        WHERE d.organization_id = v_company AND d.toll_tag_id = v_tag.tag_id AND d.day = g::date
      ))
      INTO v_first_missing
      FROM generate_series(v_anchor, v_yesterday, interval '1 day') g;

      IF v_first_missing IS NOT NULL THEN
        v_read_from := GREATEST(v_anchor, v_first_missing - 2);
      ELSE
        v_read_from := GREATEST(v_anchor, v_yesterday - 1);
      END IF;
      IF v_read_from <= v_yesterday THEN
        SELECT coalesce(jsonb_agg(to_char(g::date, 'YYYY-MM-DD') ORDER BY g), '[]'::jsonb)
        INTO v_days
        FROM generate_series(v_read_from, v_yesterday, interval '1 day') g;
      END IF;
    END IF;

    v_targets := v_targets || jsonb_build_array(jsonb_build_object(
      'tagId', v_tag.tag_id,
      'tagNumber', v_tag.tag_number,
      'vehicleId', v_tag.vehicle_id,
      'days', coalesce(v_days, '[]'::jsonb)
    ));
  END LOOP;

  v_ticket := rtrim(replace(replace(encode(extensions.gen_random_bytes(32), 'base64'), '+', '-'), '/', '_'), '=');
  INSERT INTO fleet.ttag_pull_runs (
    organization_id, started_by, started_at, last_activity_at, status,
    extension_version, ticket_hash, ticket_expires_at, ticket_targets
  ) VALUES (
    v_company, p_user, v_now, v_now, 'waiting_sign_in',
    btrim(p_extension_version), encode(extensions.digest(v_ticket, 'sha256'), 'hex'),
    v_now + interval '30 minutes', v_targets
  ) RETURNING id INTO v_run_id;

  RETURN jsonb_build_object(
    'ok', true,
    'runId', v_run_id,
    'ticket', v_ticket,
    'expiresAt', v_now + interval '30 minutes',
    'startedAt', v_now,
    'pageCap', s.max_pages_per_pull,
    'pagesRead', 0,
    'tags', v_targets
  );
END;
$$;
REVOKE ALL ON FUNCTION public.ttag_pull_start(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ttag_pull_start(uuid, uuid, text) TO service_role;

-- Ticket-only lookup used by the server before it builds the shared keys for one target tag.
CREATE OR REPLACE FUNCTION public.ttag_pull_ticket_context(p_ticket text, p_tag_number text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_run fleet.ttag_pull_runs%ROWTYPE;
  v_target jsonb;
BEGIN
  PERFORM toll_system.ttag_expire_runs(NULL);
  IF p_ticket IS NULL OR btrim(p_ticket) = '' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TICKET_INVALID');
  END IF;
  SELECT * INTO v_run FROM fleet.ttag_pull_runs r
  WHERE r.ticket_hash = encode(extensions.digest(p_ticket, 'sha256'), 'hex')
  FOR UPDATE;
  IF NOT FOUND OR v_run.status NOT IN ('waiting_sign_in', 'reading')
     OR v_run.ticket_expires_at <= now() THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TICKET_INVALID');
  END IF;

  SELECT t.value INTO v_target
  FROM jsonb_array_elements(v_run.ticket_targets) t
  WHERE lower(btrim(coalesce(t.value ->> 'tagNumber', ''))) = lower(btrim(coalesce(p_tag_number, '')))
  LIMIT 1;
  IF v_target IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TAG_NOT_IN_TICKET');
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'runId', v_run.id,
    'organizationId', v_run.organization_id,
    'tagId', v_target ->> 'tagId',
    'tagNumber', v_target ->> 'tagNumber',
    'vehicleId', v_target ->> 'vehicleId',
    'status', v_run.status,
    'accountTagsSeen', v_run.account_tags_seen
  );
END;
$$;
REVOKE ALL ON FUNCTION public.ttag_pull_ticket_context(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ttag_pull_ticket_context(text, text) TO service_role;

-- Extension check between pages: has the run stopped, expired, or has Roam paused pulls?
CREATE OR REPLACE FUNCTION public.ttag_pull_ticket_state(p_ticket text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_run fleet.ttag_pull_runs%ROWTYPE;
  s toll.ttag_pull_settings%ROWTYPE;
BEGIN
  PERFORM toll_system.ttag_expire_runs(NULL);
  IF p_ticket IS NULL OR p_ticket = '' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TICKET_INVALID');
  END IF;
  SELECT * INTO v_run FROM fleet.ttag_pull_runs r
  WHERE r.ticket_hash = encode(extensions.digest(p_ticket, 'sha256'), 'hex')
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TICKET_INVALID');
  END IF;

  SELECT * INTO s FROM toll.ttag_pull_settings WHERE id = 1;
  IF v_run.status IN ('waiting_sign_in', 'reading') AND v_run.ticket_expires_at <= now() THEN
    UPDATE fleet.ttag_pull_runs
    SET status = 'stopped', stop_reason = 'ticket_expired', finished_at = now(), updated_at = now()
    WHERE id = v_run.id;
    v_run.status := 'stopped';
    v_run.finished_at := now();
    v_run.stop_reason := 'ticket_expired';
  ELSIF v_run.status IN ('waiting_sign_in', 'reading') AND NOT coalesce(s.enabled, false) THEN
    UPDATE fleet.ttag_pull_runs
    SET status = 'stopped', stop_reason = 'paused', finished_at = now(), updated_at = now()
    WHERE id = v_run.id;
    v_run.status := 'stopped';
    v_run.finished_at := now();
    v_run.stop_reason := 'paused';
  END IF;

  IF v_run.status IN ('waiting_sign_in', 'reading') THEN
    UPDATE fleet.ttag_pull_runs
    SET last_activity_at = now(), updated_at = now()
    WHERE id = v_run.id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'runId', v_run.id,
    'active', v_run.status IN ('waiting_sign_in', 'reading'),
    'status', v_run.status,
    'stopReason', v_run.stop_reason,
    'pagesRead', v_run.pages_read,
    'pageCap', coalesce(s.max_pages_per_pull, 120),
    'ticketExpiresAt', v_run.ticket_expires_at
  );
END;
$$;
REVOKE ALL ON FUNCTION public.ttag_pull_ticket_state(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ttag_pull_ticket_state(text) TO service_role;

-- 5b. Page progress, recorded immediately after one T-Tag page is read. The page key makes a
-- retried call idempotent, so an interrupted run still counts every page already seen. -----------
CREATE OR REPLACE FUNCTION public.ttag_pull_note_page(
  p_ticket text,
  p_page_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_run fleet.ttag_pull_runs%ROWTYPE;
  s toll.ttag_pull_settings%ROWTYPE;
  v_pages int;
BEGIN
  PERFORM toll_system.ttag_expire_runs(NULL);
  IF p_ticket IS NULL OR btrim(p_ticket) = '' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TICKET_INVALID');
  END IF;
  SELECT * INTO v_run FROM fleet.ttag_pull_runs r
  WHERE r.ticket_hash = encode(extensions.digest(p_ticket, 'sha256'), 'hex')
  FOR UPDATE;
  IF NOT FOUND OR v_run.status NOT IN ('waiting_sign_in', 'reading') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TICKET_INVALID');
  END IF;
  IF v_run.ticket_expires_at <= now() THEN
    UPDATE fleet.ttag_pull_runs
    SET status = 'stopped', stop_reason = 'ticket_expired', finished_at = now(), updated_at = now()
    WHERE id = v_run.id;
    RETURN jsonb_build_object('ok', false, 'code', 'TICKET_EXPIRED');
  END IF;
  IF p_page_key IS NULL OR p_page_key !~ '^[A-Za-z0-9_.:-]{1,200}$' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BAD_REQUEST');
  END IF;

  SELECT * INTO s FROM toll.ttag_pull_settings WHERE id = 1;
  IF p_page_key = ANY(v_run.page_keys) THEN
    UPDATE fleet.ttag_pull_runs
    SET last_activity_at = now(), updated_at = now()
    WHERE id = v_run.id;
    RETURN jsonb_build_object(
      'ok', true, 'duplicate', true, 'pagesRead', v_run.pages_read,
      'pageCap', s.max_pages_per_pull
    );
  END IF;
  IF v_run.pages_read >= s.max_pages_per_pull THEN
    UPDATE fleet.ttag_pull_runs
    SET status = 'stopped', stop_reason = 'page_cap', finished_at = now(), updated_at = now()
    WHERE id = v_run.id;
    RETURN jsonb_build_object('ok', false, 'code', 'PAGE_CAP',
      'summary', toll_system.ttag_run_summary(v_run.id));
  END IF;

  v_pages := v_run.pages_read + 1;
  UPDATE fleet.ttag_pull_runs SET
    status = 'reading',
    pages_read = v_pages,
    page_keys = array_append(page_keys, p_page_key),
    last_activity_at = now(),
    updated_at = now()
  WHERE id = v_run.id;

  IF NOT s.enabled THEN
    UPDATE fleet.ttag_pull_runs
    SET status = 'stopped', stop_reason = 'paused', finished_at = now(), updated_at = now()
    WHERE id = v_run.id;
    RETURN jsonb_build_object(
      'ok', true, 'duplicate', false, 'pagesRead', v_pages,
      'pageCap', s.max_pages_per_pull, 'stop', true, 'stopReason', 'paused'
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true, 'duplicate', false, 'pagesRead', v_pages,
    'pageCap', s.max_pages_per_pull, 'stop', false
  );
END;
$$;
REVOKE ALL ON FUNCTION public.ttag_pull_note_page(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ttag_pull_note_page(text, text) TO service_role;

-- 6. Save one finished day of one tag. Ticket only, at most 200 rows, one command per run/tag/day,
-- so a repeated call changes nothing. The day is marked finished only after the import commits. ----
CREATE OR REPLACE FUNCTION public.ttag_pull_save_day(
  p_ticket text,
  p_tag_number text,
  p_day date,
  p_rows jsonb,
  p_rows_seen int,
  p_problems jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_run fleet.ttag_pull_runs%ROWTYPE;
  s toll.ttag_pull_settings%ROWTYPE;
  v_target jsonb;
  v_tag_id text;
  v_tag_number text;
  v_company uuid;
  v_existing fleet.ttag_pull_days%ROWTYPE;
  v_row jsonb;
  v_at timestamptz;
  v_amt bigint;
  v_outcome jsonb;
  v_counts jsonb;
  v_tolls_new int := 0;
  v_dups int := 0;
  v_late int := 0;
  v_late_weeks jsonb;
  v_cur jsonb;
  v_stats jsonb;
  v_tag_stats jsonb;
  v_problems jsonb;
  v_stop boolean := false;
BEGIN
  PERFORM toll_system.ttag_expire_runs(NULL);
  IF p_ticket IS NULL OR btrim(p_ticket) = '' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TICKET_INVALID');
  END IF;
  SELECT * INTO v_run FROM fleet.ttag_pull_runs r
  WHERE r.ticket_hash = encode(extensions.digest(p_ticket, 'sha256'), 'hex')
  FOR UPDATE;
  IF NOT FOUND OR v_run.status NOT IN ('waiting_sign_in', 'reading') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TICKET_INVALID');
  END IF;
  IF v_run.ticket_expires_at <= now() THEN
    UPDATE fleet.ttag_pull_runs
    SET status = 'stopped', stop_reason = 'ticket_expired', finished_at = now(), updated_at = now()
    WHERE id = v_run.id;
    RETURN jsonb_build_object('ok', false, 'code', 'TICKET_EXPIRED');
  END IF;

  IF p_rows_seen IS NULL OR p_rows_seen < 0 OR p_rows_seen > 200
     OR jsonb_typeof(coalesce(p_rows, '[]'::jsonb)) <> 'array'
     OR jsonb_typeof(coalesce(p_problems, '[]'::jsonb)) <> 'array'
     OR jsonb_array_length(coalesce(p_rows, '[]'::jsonb)) > 200
     OR jsonb_array_length(coalesce(p_problems, '[]'::jsonb)) > 200 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BAD_REQUEST');
  END IF;

  SELECT t.value INTO v_target
  FROM jsonb_array_elements(v_run.ticket_targets) t
  WHERE lower(btrim(coalesce(t.value ->> 'tagNumber', ''))) = lower(btrim(coalesce(p_tag_number, '')))
  LIMIT 1;
  IF v_target IS NULL OR NOT coalesce((v_target -> 'days') ? p_day::text, false) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TAG_OR_DAY_NOT_IN_TICKET');
  END IF;
  v_tag_id := v_target ->> 'tagId';
  v_tag_number := v_target ->> 'tagNumber';
  v_company := v_run.organization_id::uuid;

  IF NOT EXISTS (
    SELECT 1 FROM fleet.toll_tags t
    WHERE t.id = v_tag_id AND t.organization_id = v_run.organization_id
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TAG_NOT_IN_FLEET');
  END IF;

  SELECT * INTO v_existing FROM fleet.ttag_pull_days d
  WHERE d.toll_tag_id = v_tag_id AND d.day = p_day;
  IF FOUND AND v_existing.run_id = v_run.id THEN
    RETURN jsonb_build_object('ok', true, 'replay', true, 'day', p_day, 'tagNumber', v_tag_number);
  END IF;

  FOR v_row IN SELECT value FROM jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) LOOP
    IF jsonb_typeof(v_row) <> 'object'
       OR nullif(btrim(v_row ->> 'source_ref'), '') IS NULL
       OR nullif(btrim(v_row ->> 'occurred_at'), '') IS NULL
       OR nullif(btrim(v_row ->> 'amount_minor'), '') IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'code', 'BAD_REQUEST');
    END IF;
    BEGIN
      v_at := (v_row ->> 'occurred_at')::timestamptz;
      v_amt := (v_row ->> 'amount_minor')::bigint;
    EXCEPTION WHEN others THEN
      RETURN jsonb_build_object('ok', false, 'code', 'BAD_REQUEST');
    END;
    IF (v_at AT TIME ZONE 'America/Jamaica')::date <> p_day THEN
      RETURN jsonb_build_object('ok', false, 'code', 'TIME_OUTSIDE_DAY');
    END IF;
    IF v_amt < 100 OR v_amt > 1000000 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'AMOUNT_OUT_OF_RANGE');
    END IF;
  END LOOP;

  IF jsonb_array_length(coalesce(p_rows, '[]'::jsonb)) > 0 THEN
    v_outcome := toll_system.system_import(
      v_company,
      'ttag_portal',
      p_rows,
      'ttag:' || v_run.id::text || ':' || v_tag_id || ':' || to_char(p_day, 'YYYY-MM-DD'),
      'ttag_portal_pull'
    );
    v_counts := coalesce(v_outcome -> 'counts', '{}'::jsonb);
    v_tolls_new := coalesce((v_counts ->> 'new')::int, 0)
      + coalesce((v_counts ->> 'after_seal')::int, 0)
      + coalesce((v_counts ->> 'review_pair')::int, 0);
    v_dups := coalesce((v_counts ->> 'unchanged')::int, 0)
      + coalesce((v_counts ->> 'duplicate')::int, 0);
    v_late := coalesce((v_counts ->> 'after_seal')::int, 0);
  END IF;

  IF v_late > 0 THEN
    SELECT coalesce(jsonb_agg(DISTINCT w), '[]'::jsonb) INTO v_late_weeks
    FROM (
      SELECT jsonb_array_elements_text(v_run.late_weeks) AS w
      UNION
      SELECT c.week_key::text AS w
      FROM toll.charges c
      WHERE c.organization_id = v_company
        AND c.id IN (
          SELECT (x ->> 'id')::uuid
          FROM jsonb_array_elements(coalesce(v_outcome -> 'report', '[]'::jsonb)) x
          WHERE x ->> 'status' = 'after_seal' AND nullif(x ->> 'id', '') IS NOT NULL
        )
    ) z;
  ELSE
    v_late_weeks := v_run.late_weeks;
  END IF;

  v_cur := coalesce(v_run.tag_stats -> v_tag_id, '{}'::jsonb);
  v_stats := jsonb_build_object(
    'tollsNew', coalesce((v_cur ->> 'tollsNew')::int, 0) + v_tolls_new,
    'topupsNew', coalesce((v_cur ->> 'topupsNew')::int, 0),
    'duplicates', coalesce((v_cur ->> 'duplicates')::int, 0) + v_dups,
    'block', coalesce((v_cur ->> 'block')::boolean, false)
  );
  v_tag_stats := jsonb_set(coalesce(v_run.tag_stats, '{}'::jsonb), ARRAY[v_tag_id], v_stats, true);
  v_problems := coalesce(v_run.problems, '[]'::jsonb) || coalesce(p_problems, '[]'::jsonb);

  INSERT INTO fleet.ttag_pull_days (
    organization_id, toll_tag_id, day, finished_at, run_id, rows_seen
  ) VALUES (
    v_run.organization_id, v_tag_id, p_day, now(), v_run.id, p_rows_seen
  )
  ON CONFLICT (toll_tag_id, day) DO UPDATE SET
    organization_id = EXCLUDED.organization_id,
    run_id = EXCLUDED.run_id,
    finished_at = now(),
    rows_seen = EXCLUDED.rows_seen
  WHERE fleet.ttag_pull_days.run_id IS DISTINCT FROM EXCLUDED.run_id
     OR fleet.ttag_pull_days.rows_seen IS DISTINCT FROM EXCLUDED.rows_seen;

  UPDATE fleet.ttag_pull_runs SET
    status = 'reading',
    tolls_new = tolls_new + v_tolls_new,
    duplicates = duplicates + v_dups,
    late_tolls = late_tolls + v_late,
    late_weeks = v_late_weeks,
    problems = v_problems,
    tag_stats = v_tag_stats,
    last_activity_at = now(),
    updated_at = now()
  WHERE id = v_run.id;

  SELECT * INTO s FROM toll.ttag_pull_settings WHERE id = 1;
  IF NOT s.enabled THEN
    UPDATE fleet.ttag_pull_runs
    SET status = 'stopped', stop_reason = 'paused', finished_at = now(), updated_at = now()
    WHERE id = v_run.id;
    v_stop := true;
  END IF;

  RETURN jsonb_build_object(
    'ok', true, 'replay', false, 'day', p_day, 'tagNumber', v_tag_number,
    'tollsNew', v_tolls_new, 'duplicates', v_dups,
    'lateTolls', v_late, 'stop', v_stop
  ) || CASE WHEN v_stop THEN jsonb_build_object('stopReason', 'paused',
      'summary', toll_system.ttag_run_summary(v_run.id)) ELSE '{}'::jsonb END;
END;
$$;
REVOKE ALL ON FUNCTION public.ttag_pull_save_day(text, text, date, jsonb, int, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ttag_pull_save_day(text, text, date, jsonb, int, jsonb) TO service_role;

-- 7. Save a tag's balance snapshot plus its Success top-ups. Balance is never a money movement. -----
CREATE OR REPLACE FUNCTION public.ttag_pull_save_block(
  p_ticket text,
  p_tag_number text,
  p_balance_minor bigint,
  p_balance_at timestamptz,
  p_topups jsonb,
  p_problems jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_run fleet.ttag_pull_runs%ROWTYPE;
  s toll.ttag_pull_settings%ROWTYPE;
  v_target jsonb;
  v_tag_id text;
  v_tag_number text;
  v_company uuid;
  v_row jsonb;
  v_topup_on date;
  v_amt bigint;
  v_outcome jsonb;
  v_counts jsonb;
  v_new int := 0;
  v_dups int := 0;
  v_cur jsonb;
  v_stats jsonb;
  v_tag_stats jsonb;
  v_stop boolean := false;
BEGIN
  PERFORM toll_system.ttag_expire_runs(NULL);
  IF p_ticket IS NULL OR btrim(p_ticket) = '' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TICKET_INVALID');
  END IF;
  SELECT * INTO v_run FROM fleet.ttag_pull_runs r
  WHERE r.ticket_hash = encode(extensions.digest(p_ticket, 'sha256'), 'hex')
  FOR UPDATE;
  IF NOT FOUND OR v_run.status NOT IN ('waiting_sign_in', 'reading') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TICKET_INVALID');
  END IF;
  IF v_run.ticket_expires_at <= now() THEN
    UPDATE fleet.ttag_pull_runs
    SET status = 'stopped', stop_reason = 'ticket_expired', finished_at = now(), updated_at = now()
    WHERE id = v_run.id;
    RETURN jsonb_build_object('ok', false, 'code', 'TICKET_EXPIRED');
  END IF;

  IF p_balance_minor IS NULL OR abs(p_balance_minor) > 100000000000
     OR p_balance_at IS NULL OR p_balance_at < '2000-01-01'::timestamptz
     OR p_balance_at > now() + interval '5 minutes'
     OR jsonb_typeof(coalesce(p_topups, '[]'::jsonb)) <> 'array'
     OR jsonb_typeof(coalesce(p_problems, '[]'::jsonb)) <> 'array'
     OR jsonb_array_length(coalesce(p_topups, '[]'::jsonb)) > 200
     OR jsonb_array_length(coalesce(p_problems, '[]'::jsonb)) > 200 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BAD_REQUEST');
  END IF;

  SELECT t.value INTO v_target
  FROM jsonb_array_elements(v_run.ticket_targets) t
  WHERE lower(btrim(coalesce(t.value ->> 'tagNumber', ''))) = lower(btrim(coalesce(p_tag_number, '')))
  LIMIT 1;
  IF v_target IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TAG_NOT_IN_TICKET');
  END IF;
  v_tag_id := v_target ->> 'tagId';
  v_tag_number := v_target ->> 'tagNumber';
  v_company := v_run.organization_id::uuid;

  IF NOT EXISTS (
    SELECT 1 FROM fleet.toll_tags t
    WHERE t.id = v_tag_id AND t.organization_id = v_run.organization_id
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TAG_NOT_IN_FLEET');
  END IF;

  IF coalesce((v_run.tag_stats -> v_tag_id ->> 'block')::boolean, false) THEN
    RETURN jsonb_build_object('ok', true, 'replay', true, 'tagNumber', v_tag_number);
  END IF;

  FOR v_row IN SELECT value FROM jsonb_array_elements(coalesce(p_topups, '[]'::jsonb)) LOOP
    IF jsonb_typeof(v_row) <> 'object'
       OR nullif(btrim(v_row ->> 'source_ref'), '') IS NULL
       OR nullif(btrim(v_row ->> 'topped_up_on'), '') IS NULL
       OR nullif(btrim(v_row ->> 'amount_minor'), '') IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'code', 'BAD_REQUEST');
    END IF;
    BEGIN
      v_topup_on := (v_row ->> 'topped_up_on')::date;
      v_amt := (v_row ->> 'amount_minor')::bigint;
    EXCEPTION WHEN others THEN
      RETURN jsonb_build_object('ok', false, 'code', 'BAD_REQUEST');
    END;
    IF v_topup_on > (now() AT TIME ZONE 'America/Jamaica')::date THEN
      RETURN jsonb_build_object('ok', false, 'code', 'TIME_IN_FUTURE');
    END IF;
    IF v_amt < 100 OR v_amt > 1000000 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'AMOUNT_OUT_OF_RANGE');
    END IF;
  END LOOP;

  IF jsonb_array_length(coalesce(p_topups, '[]'::jsonb)) > 0 THEN
    v_outcome := toll_system.system_import(
      v_company,
      'topups',
      p_topups,
      'ttag:' || v_run.id::text || ':' || v_tag_id || ':topups',
      'ttag_portal_pull'
    );
    v_counts := coalesce(v_outcome -> 'counts', '{}'::jsonb);
    v_new := coalesce((v_counts ->> 'new')::int, 0);
    v_dups := coalesce((v_counts ->> 'unchanged')::int, 0);
  END IF;

  UPDATE fleet.toll_tags t
  SET payload_json = coalesce(t.payload_json, '{}'::jsonb) || jsonb_build_object(
    'providerBalance', (p_balance_minor::numeric / 100),
    'providerBalanceDate', p_balance_at
  )
  WHERE t.id = v_tag_id AND t.organization_id = v_run.organization_id;

  v_cur := coalesce(v_run.tag_stats -> v_tag_id, '{}'::jsonb);
  v_stats := jsonb_build_object(
    'tollsNew', coalesce((v_cur ->> 'tollsNew')::int, 0),
    'topupsNew', coalesce((v_cur ->> 'topupsNew')::int, 0) + v_new,
    'duplicates', coalesce((v_cur ->> 'duplicates')::int, 0) + v_dups,
    'block', true
  );
  v_tag_stats := jsonb_set(coalesce(v_run.tag_stats, '{}'::jsonb), ARRAY[v_tag_id], v_stats, true);

  UPDATE fleet.ttag_pull_runs SET
    status = 'reading',
    topups_new = topups_new + v_new,
    duplicates = duplicates + v_dups,
    problems = coalesce(problems, '[]'::jsonb) || coalesce(p_problems, '[]'::jsonb),
    tag_stats = v_tag_stats,
    last_activity_at = now(),
    updated_at = now()
  WHERE id = v_run.id;

  SELECT * INTO s FROM toll.ttag_pull_settings WHERE id = 1;
  IF NOT s.enabled THEN
    UPDATE fleet.ttag_pull_runs
    SET status = 'stopped', stop_reason = 'paused', finished_at = now(), updated_at = now()
    WHERE id = v_run.id;
    v_stop := true;
  END IF;

  RETURN jsonb_build_object(
    'ok', true, 'replay', false, 'tagNumber', v_tag_number,
    'topupsNew', v_new, 'duplicates', v_dups,
    'stop', v_stop
  ) || CASE WHEN v_stop THEN jsonb_build_object('stopReason', 'paused',
      'summary', toll_system.ttag_run_summary(v_run.id)) ELSE '{}'::jsonb END;
END;
$$;
REVOKE ALL ON FUNCTION public.ttag_pull_save_block(text, text, bigint, timestamptz, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ttag_pull_save_block(text, text, bigint, timestamptz, jsonb, jsonb) TO service_role;

-- 8. The Screen 5 summary, calculated from saved rows only. -----------------------------------------
CREATE OR REPLACE FUNCTION toll_system.ttag_run_summary(p_run_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_run fleet.ttag_pull_runs%ROWTYPE;
  v_target jsonb;
  v_tag fleet.toll_tags%ROWTYPE;
  v_tag_id text;
  v_tag_number text;
  v_name text;
  v_stats jsonb;
  v_days jsonb;
  v_tags jsonb := '[]'::jsonb;
  v_unfinished jsonb := '[]'::jsonb;
  v_account_only jsonb := '[]'::jsonb;
  v_in_roam_missing jsonb := '[]'::jsonb;
  v_present boolean;
BEGIN
  SELECT * INTO v_run FROM fleet.ttag_pull_runs r WHERE r.id = p_run_id;
  IF NOT FOUND THEN RETURN NULL; END IF;

  FOR v_target IN SELECT value FROM jsonb_array_elements(v_run.ticket_targets) LOOP
    v_tag_id := v_target ->> 'tagId';
    v_tag_number := btrim(coalesce(v_target ->> 'tagNumber', ''));
    SELECT * INTO v_tag FROM fleet.toll_tags t
    WHERE t.id = v_tag_id AND t.organization_id = v_run.organization_id;
    v_name := btrim(coalesce(v_tag.payload_json ->> 'name', v_tag.payload_json ->> 'tagName', ''));

    SELECT true INTO v_present FROM jsonb_array_elements(v_run.account_tags) a
    WHERE lower(btrim(coalesce(a ->> 'tagNumber', ''))) = lower(v_tag_number) LIMIT 1;
    IF v_present IS TRUE THEN
      SELECT coalesce(nullif(btrim(a ->> 'name'), ''), v_name) INTO v_name
      FROM jsonb_array_elements(v_run.account_tags) a
      WHERE lower(btrim(coalesce(a ->> 'tagNumber', ''))) = lower(v_tag_number) LIMIT 1;
    END IF;

    v_stats := coalesce(v_run.tag_stats -> v_tag_id, '{}'::jsonb);
    v_tags := v_tags || jsonb_build_array(jsonb_build_object(
      'tagId', v_tag_id,
      'tagNumber', v_tag_number,
      'tagLast4', right(v_tag_number, 4),
      'tagName', coalesce(v_name, ''),
      'providerBalance', CASE WHEN v_tag.payload_json ? 'providerBalance'
                              THEN v_tag.payload_json -> 'providerBalance' ELSE 'null'::jsonb END,
      'providerBalanceDate', CASE WHEN v_tag.payload_json ? 'providerBalanceDate'
                                  THEN v_tag.payload_json -> 'providerBalanceDate' ELSE 'null'::jsonb END,
      'tollsNew', coalesce((v_stats ->> 'tollsNew')::int, 0),
      'topupsNew', coalesce((v_stats ->> 'topupsNew')::int, 0),
      'duplicates', coalesce((v_stats ->> 'duplicates')::int, 0),
      'onAccount', CASE WHEN v_run.account_tags_seen THEN coalesce(v_present, false) ELSE true END
    ));

    -- A Roam tag absent from the signed-in T-Tag account is not read; its days are not "unfinished".
    IF NOT v_run.account_tags_seen OR coalesce(v_present, false) THEN
      SELECT coalesce(jsonb_agg(d.value::date ORDER BY d.value::date), '[]'::jsonb) INTO v_days
      FROM jsonb_array_elements_text(coalesce(v_target -> 'days', '[]'::jsonb)) d
      WHERE NOT EXISTS (
        SELECT 1 FROM fleet.ttag_pull_days dd
        WHERE dd.organization_id = v_run.organization_id
          AND dd.toll_tag_id = v_tag_id
          AND dd.day = d.value::date
      );
      IF jsonb_array_length(v_days) > 0 THEN
        v_unfinished := v_unfinished || jsonb_build_array(jsonb_build_object(
          'tagNumber', v_tag_number, 'days', v_days
        ));
      END IF;
    END IF;
  END LOOP;

  IF v_run.account_tags_seen THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'tagNumber', btrim(a ->> 'tagNumber'),
      'tagLast4', right(btrim(a ->> 'tagNumber'), 4),
      'tagName', btrim(coalesce(a ->> 'name', ''))
    ) ORDER BY lower(btrim(a ->> 'tagNumber'))), '[]'::jsonb) INTO v_account_only
    FROM jsonb_array_elements(v_run.account_tags) a
    WHERE btrim(coalesce(a ->> 'tagNumber', '')) <> ''
      AND NOT EXISTS (
        SELECT 1 FROM fleet.toll_tags t
        WHERE t.organization_id = v_run.organization_id
          AND lower(btrim(coalesce(t.payload_json ->> 'provider', ''))) = 't-tag'
          AND lower(btrim(coalesce(nullif(t.tag_number, ''), t.payload_json ->> 'tagNumber', ''))) =
              lower(btrim(a ->> 'tagNumber'))
      );

    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'tagNumber', btrim(tgt.value ->> 'tagNumber'),
      'tagLast4', right(btrim(tgt.value ->> 'tagNumber'), 4),
      'tagName', ''
    ) ORDER BY lower(btrim(tgt.value ->> 'tagNumber'))), '[]'::jsonb) INTO v_in_roam_missing
    FROM jsonb_array_elements(v_run.ticket_targets) tgt
    WHERE NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_run.account_tags) a
      WHERE lower(btrim(coalesce(a ->> 'tagNumber', ''))) =
            lower(btrim(coalesce(tgt.value ->> 'tagNumber', '')))
    );
  END IF;

  RETURN jsonb_build_object(
    'runId', v_run.id,
    'organizationId', v_run.organization_id,
    'startedAt', v_run.started_at,
    'finishedAt', v_run.finished_at,
    'status', v_run.status,
    'stopReason', v_run.stop_reason,
    'pagesRead', v_run.pages_read,
    'tollsNew', v_run.tolls_new,
    'topupsNew', v_run.topups_new,
    'duplicates', v_run.duplicates,
    'lateTolls', v_run.late_tolls,
    'lateWeeks', v_run.late_weeks,
    'quotaRefunded', v_run.quota_refunded,
    'extensionVersion', v_run.extension_version,
    'tags', v_tags,
    'unfinishedDays', v_unfinished,
    'accountOnly', v_account_only,
    'inRoamMissing', v_in_roam_missing,
    'problems', v_run.problems
  );
END;
$$;
REVOKE ALL ON FUNCTION toll_system.ttag_run_summary(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- 9. Finish / stop. The ticket path is used by the extension; the app's Cancel uses the user path. ---
CREATE OR REPLACE FUNCTION public.ttag_pull_finish(
  p_ticket text,
  p_status text,
  p_reason text,
  p_account_tags jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_run fleet.ttag_pull_runs%ROWTYPE;
  v_target jsonb;
  v_a jsonb;
  v_tag_id text;
  v_present boolean;
  v_refund boolean := false;
  v_account_seen boolean;
  v_accounts jsonb;
BEGIN
  PERFORM toll_system.ttag_expire_runs(NULL);
  IF p_ticket IS NULL OR btrim(p_ticket) = '' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TICKET_INVALID');
  END IF;
  SELECT * INTO v_run FROM fleet.ttag_pull_runs r
  WHERE r.ticket_hash = encode(extensions.digest(p_ticket, 'sha256'), 'hex')
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TICKET_INVALID');
  END IF;
  IF v_run.status NOT IN ('waiting_sign_in', 'reading') THEN
    RETURN jsonb_build_object('ok', true, 'replay', true,
      'summary', toll_system.ttag_run_summary(v_run.id));
  END IF;
  IF v_run.ticket_expires_at <= now() THEN
    UPDATE fleet.ttag_pull_runs
    SET status = 'stopped', stop_reason = 'ticket_expired', finished_at = now(), updated_at = now()
    WHERE id = v_run.id;
    RETURN jsonb_build_object('ok', false, 'code', 'TICKET_EXPIRED');
  END IF;

  IF p_status NOT IN ('done', 'stopped', 'failed') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BAD_REQUEST');
  END IF;
  IF p_status = 'done' AND p_reason IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BAD_REQUEST');
  END IF;
  IF p_status = 'stopped' AND (p_reason IS NULL OR p_reason NOT IN
      ('cancelled', 'page_cap', 'paused', 'ticket_expired', 'idle_timeout')) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BAD_REQUEST');
  END IF;
  IF p_status = 'failed' AND (p_reason IS NULL OR
      p_reason NOT IN ('sign_in_timeout', 'site_changed', 'signed_out', 'site_down')) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BAD_REQUEST');
  END IF;

  v_account_seen := v_run.account_tags_seen;
  v_accounts := v_run.account_tags;
  IF p_account_tags IS NOT NULL THEN
    IF jsonb_typeof(p_account_tags) <> 'array' OR jsonb_array_length(p_account_tags) > 200 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'BAD_REQUEST');
    END IF;
    FOR v_a IN SELECT value FROM jsonb_array_elements(p_account_tags) LOOP
      IF jsonb_typeof(v_a) <> 'object'
         OR jsonb_typeof(v_a -> 'tagNumber') IS DISTINCT FROM 'string'
         OR char_length(btrim(coalesce(v_a ->> 'tagNumber', ''))) NOT BETWEEN 1 AND 64
         OR (v_a ? 'name' AND v_a -> 'name' <> 'null'::jsonb
             AND (jsonb_typeof(v_a -> 'name') <> 'string'
                  OR char_length(coalesce(v_a ->> 'name', '')) > 120)) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'BAD_REQUEST');
      END IF;
    END LOOP;
    v_account_seen := true;
    v_accounts := p_account_tags;
  END IF;

  IF p_status = 'done' THEN
    FOR v_target IN SELECT value FROM jsonb_array_elements(v_run.ticket_targets) LOOP
      v_tag_id := v_target ->> 'tagId';
      v_present := false;
      IF v_account_seen THEN
        SELECT true INTO v_present FROM jsonb_array_elements(v_accounts) a
        WHERE lower(btrim(coalesce(a ->> 'tagNumber', ''))) =
              lower(btrim(coalesce(v_target ->> 'tagNumber', ''))) LIMIT 1;
      END IF;
      IF v_account_seen AND NOT coalesce(v_present, false) THEN CONTINUE; END IF;

      IF EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(coalesce(v_target -> 'days', '[]'::jsonb)) d
        WHERE NOT EXISTS (
          SELECT 1 FROM fleet.ttag_pull_days dd
          WHERE dd.organization_id = v_run.organization_id
            AND dd.toll_tag_id = v_tag_id
            AND dd.day = d.value::date
        )
      ) OR NOT coalesce((v_run.tag_stats -> v_tag_id ->> 'block')::boolean, false) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FINISHED');
      END IF;
    END LOOP;
  END IF;

  IF p_status = 'failed'
     AND p_reason IN ('sign_in_timeout', 'site_changed', 'signed_out', 'site_down')
     AND v_run.tolls_new = 0 AND v_run.topups_new = 0
     AND NOT EXISTS (SELECT 1 FROM fleet.ttag_pull_days d WHERE d.run_id = v_run.id)
     AND NOT EXISTS (
       SELECT 1 FROM fleet.ttag_pull_runs x
       WHERE x.organization_id = v_run.organization_id
         AND x.quota_refunded
         AND (x.started_at AT TIME ZONE 'America/Jamaica')::date =
             (v_run.started_at AT TIME ZONE 'America/Jamaica')::date
     ) THEN
    v_refund := true;
  END IF;

  UPDATE fleet.ttag_pull_runs SET
    status = p_status,
    stop_reason = p_reason,
    finished_at = now(),
    last_activity_at = now(),
    quota_refunded = CASE WHEN v_refund THEN true ELSE quota_refunded END,
    account_tags = v_accounts,
    account_tags_seen = v_account_seen,
    updated_at = now()
  WHERE id = v_run.id;

  RETURN jsonb_build_object('ok', true, 'replay', false,
    'summary', toll_system.ttag_run_summary(v_run.id));
END;
$$;
REVOKE ALL ON FUNCTION public.ttag_pull_finish(text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ttag_pull_finish(text, text, text, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.ttag_pull_stop(p_run_id uuid, p_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_run fleet.ttag_pull_runs%ROWTYPE;
BEGIN
  SELECT * INTO v_run FROM fleet.ttag_pull_runs r WHERE r.id = p_run_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  IF p_user IS NULL OR NOT toll_system.user_can_manage_tolls(p_user, v_run.organization_id::uuid) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN');
  END IF;
  IF v_run.status NOT IN ('waiting_sign_in', 'reading') THEN
    RETURN jsonb_build_object('ok', true, 'replay', true,
      'summary', toll_system.ttag_run_summary(v_run.id));
  END IF;

  UPDATE fleet.ttag_pull_runs SET
    status = 'stopped', stop_reason = 'cancelled', finished_at = now(),
    last_activity_at = now(), updated_at = now()
  WHERE id = v_run.id;
  RETURN jsonb_build_object('ok', true, 'replay', false,
    'summary', toll_system.ttag_run_summary(v_run.id));
END;
$$;
REVOKE ALL ON FUNCTION public.ttag_pull_stop(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ttag_pull_stop(uuid, uuid) TO service_role;

-- 10. Customer status for Screens 1, 7 and 8. Read-only roles see the same balances and past run. -----
CREATE OR REPLACE FUNCTION public.ttag_pull_status(p_company uuid, p_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  s toll.ttag_pull_settings%ROWTYPE;
  v_now timestamptz := now();
  v_local timestamp;
  v_tag record;
  v_tags jsonb := '[]'::jsonb;
  v_has_tags boolean := false;
  v_all_up boolean := true;
  v_min_up date;
  v_fleet_up date;
  v_open_this timestamp;
  v_last_open timestamp;
  v_target_start date;
  v_target_end date;
  v_week_all_done boolean := false;
  v_last_week_ready boolean := false;
  v_running fleet.ttag_pull_runs%ROWTYPE;
  v_has_running boolean := false;
  v_running_by text;
  v_last_run fleet.ttag_pull_runs%ROWTYPE;
  v_has_last boolean := false;
  v_next timestamptz;
  v_manage boolean;
  v_disabled text := NULL;
  v_hide boolean := false;
  v_can boolean := false;
BEGIN
  PERFORM toll_system.ttag_expire_runs(p_company);
  IF p_company IS NULL OR p_user IS NULL
     OR NOT toll_system.user_can_read_ttag_pull(p_user, p_company) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN');
  END IF;

  SELECT * INTO s FROM toll.ttag_pull_settings WHERE id = 1;
  IF NOT FOUND THEN
    s.enabled := false;
    s.weekly_open_day := 1;
    s.weekly_open_time := '06:00';
    s.max_pages_per_pull := 120;
  END IF;

  FOR v_tag IN
    SELECT a.tag_id, a.tag_number, a.tag_name, t.payload_json,
           toll_system.ttag_tag_pulled_up_to(p_company, a.tag_id) AS up_to
    FROM toll_system.ttag_active_tags(p_company) a
    JOIN fleet.toll_tags t ON t.id = a.tag_id AND t.organization_id = p_company::text
  LOOP
    v_has_tags := true;
    IF v_tag.up_to IS NULL THEN
      v_all_up := false;
    ELSIF v_min_up IS NULL OR v_tag.up_to < v_min_up THEN
      v_min_up := v_tag.up_to;
    END IF;
    v_tags := v_tags || jsonb_build_array(jsonb_build_object(
      'id', v_tag.tag_id,
      'tagNumber', v_tag.tag_number,
      'tagName', coalesce(v_tag.tag_name, ''),
      'providerBalance', CASE WHEN v_tag.payload_json ? 'providerBalance'
                              THEN v_tag.payload_json -> 'providerBalance' ELSE 'null'::jsonb END,
      'providerBalanceDate', CASE WHEN v_tag.payload_json ? 'providerBalanceDate'
                                  THEN v_tag.payload_json -> 'providerBalanceDate' ELSE 'null'::jsonb END,
      'pulledUpTo', v_tag.up_to
    ));
  END LOOP;
  IF v_has_tags AND v_all_up THEN v_fleet_up := v_min_up; END IF;

  v_local := v_now AT TIME ZONE 'America/Jamaica';
  v_open_this := date_trunc('week', v_local)
    + make_interval(
        days => s.weekly_open_day::int - 1,
        hours => extract(hour FROM s.weekly_open_time)::int,
        mins => extract(minute FROM s.weekly_open_time)::int
      );
  v_last_open := CASE WHEN v_open_this > v_local
                      THEN v_open_this - interval '7 days' ELSE v_open_this END;
  v_target_end := (date_trunc('week', v_last_open) - interval '1 day')::date;
  v_target_start := v_target_end - 6;

  IF v_has_tags THEN
    v_week_all_done := NOT EXISTS (
      SELECT 1
      FROM toll_system.ttag_active_tags(p_company) a
      CROSS JOIN generate_series(v_target_start, v_target_end, interval '1 day') g
      WHERE NOT EXISTS (
        SELECT 1 FROM fleet.ttag_pull_days d
        WHERE d.organization_id = p_company::text
          AND d.toll_tag_id = a.tag_id
          AND d.day = g::date
      )
    );
  END IF;
  v_last_week_ready := v_has_tags AND NOT v_week_all_done;

  SELECT * INTO v_running FROM fleet.ttag_pull_runs r
  WHERE r.organization_id = p_company::text AND r.status IN ('waiting_sign_in', 'reading')
  ORDER BY r.started_at DESC LIMIT 1;
  v_has_running := FOUND;
  IF v_has_running THEN
    v_running_by := toll_system.ttag_user_display_name(v_running.started_by);
  END IF;

  SELECT * INTO v_last_run FROM fleet.ttag_pull_runs r
  WHERE r.organization_id = p_company::text
  ORDER BY r.started_at DESC, r.id DESC LIMIT 1;
  v_has_last := FOUND;

  v_next := toll_system.ttag_next_allowed_at(p_company, v_now);
  v_manage := toll_system.user_can_manage_tolls(p_user, p_company);
  IF NOT v_manage THEN
    v_hide := true;
    v_disabled := 'not_allowed';
  ELSIF NOT s.enabled THEN
    v_disabled := 'paused';
  ELSIF NOT v_has_tags THEN
    v_disabled := 'no_tags';
  ELSIF v_has_running THEN
    v_disabled := 'running';
  ELSIF v_next IS NOT NULL THEN
    v_disabled := 'limit';
  END IF;
  v_can := v_disabled IS NULL;

  RETURN jsonb_build_object(
    'ok', true,
    'enabled', s.enabled,
    'hasTags', v_has_tags,
    'tags', v_tags,
    'fleetPulledUpTo', v_fleet_up,
    'lastWeekReady', v_last_week_ready,
    'lastWeekStart', v_target_start,
    'lastWeekEnd', v_target_end,
    'weeklyOpenDay', s.weekly_open_day,
    'weeklyOpenTime', to_char(s.weekly_open_time, 'HH24:MI'),
    'nextAllowedAt', v_next,
    'running', CASE WHEN v_has_running THEN jsonb_build_object(
      'runId', v_running.id,
      'startedAt', v_running.started_at,
      'startedBy', coalesce(v_running_by, v_running.started_by::text)
    ) ELSE NULL::jsonb END,
    'lastRun', CASE WHEN v_has_last THEN toll_system.ttag_run_summary(v_last_run.id) ELSE NULL::jsonb END,
    'buttonState', jsonb_build_object(
      'canPull', v_can,
      'hidden', v_hide,
      'disabledReason', v_disabled,
      'nextAllowedAt', v_next,
      'running', CASE WHEN v_has_running THEN jsonb_build_object(
        'runId', v_running.id,
        'startedAt', v_running.started_at,
        'startedBy', coalesce(v_running_by, v_running.started_by::text)
      ) ELSE NULL::jsonb END
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.ttag_pull_status(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ttag_pull_status(uuid, uuid) TO service_role;

-- 11. Fleet Admin settings and paged pull log (staff route, service-role RPCs). -----------------------
CREATE OR REPLACE FUNCTION toll_system.ttag_settings_json()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'enabled', s.enabled,
    'weeklyOpenDay', s.weekly_open_day,
    'weeklyOpenTime', to_char(s.weekly_open_time, 'HH24:MI'),
    'minGapMinutes', s.min_gap_minutes,
    'maxPerDay', s.max_per_day,
    'maxPerWeek', s.max_per_week,
    'maxPerMonth', s.max_per_month,
    'maxPagesPerPull', s.max_pages_per_pull,
    'maxStartsPerHour', s.max_starts_per_hour,
    'maxRunning', s.max_running,
    'minExtensionVersion', s.min_extension_version,
    'updatedAt', s.updated_at,
    'updatedBy', s.updated_by
  )
  FROM toll.ttag_pull_settings s WHERE s.id = 1;
$$;
REVOKE ALL ON FUNCTION toll_system.ttag_settings_json() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ttag_sys_pull_settings()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$ SELECT toll_system.ttag_settings_json(); $$;
REVOKE ALL ON FUNCTION public.ttag_sys_pull_settings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ttag_sys_pull_settings() TO service_role;

CREATE OR REPLACE FUNCTION public.ttag_sys_pull_settings_save(p_settings jsonb, p_by uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  k text;
  v_day int;
  v_week int;
  v_month int;
BEGIN
  IF p_settings IS NULL OR jsonb_typeof(p_settings) <> 'object' THEN
    RAISE EXCEPTION USING MESSAGE = 'BAD_REQUEST', DETAIL = 'settings must be an object', ERRCODE = 'P0001';
  END IF;
  FOR k IN SELECT jsonb_object_keys(p_settings) LOOP
    IF k NOT IN ('enabled', 'weeklyOpenDay', 'weeklyOpenTime', 'minGapMinutes', 'maxPerDay',
                 'maxPerWeek', 'maxPerMonth', 'maxPagesPerPull', 'maxStartsPerHour', 'maxRunning',
                 'minExtensionVersion') THEN
      RAISE EXCEPTION USING MESSAGE = 'BAD_REQUEST', DETAIL = 'unknown setting ' || k, ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF jsonb_typeof(p_settings -> 'enabled') IS DISTINCT FROM 'boolean'
     OR jsonb_typeof(p_settings -> 'weeklyOpenDay') IS DISTINCT FROM 'number'
     OR (p_settings ->> 'weeklyOpenDay') !~ '^[0-9]+$'
     OR jsonb_typeof(p_settings -> 'weeklyOpenTime') IS DISTINCT FROM 'string'
     OR (p_settings ->> 'weeklyOpenTime') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     OR jsonb_typeof(p_settings -> 'minGapMinutes') IS DISTINCT FROM 'number'
     OR (p_settings ->> 'minGapMinutes') !~ '^[0-9]+$'
     OR jsonb_typeof(p_settings -> 'maxPerDay') IS DISTINCT FROM 'number'
     OR (p_settings ->> 'maxPerDay') !~ '^[0-9]+$'
     OR jsonb_typeof(p_settings -> 'maxPerWeek') IS DISTINCT FROM 'number'
     OR (p_settings ->> 'maxPerWeek') !~ '^[0-9]+$'
     OR jsonb_typeof(p_settings -> 'maxPerMonth') IS DISTINCT FROM 'number'
     OR (p_settings ->> 'maxPerMonth') !~ '^[0-9]+$'
     OR jsonb_typeof(p_settings -> 'maxPagesPerPull') IS DISTINCT FROM 'number'
     OR (p_settings ->> 'maxPagesPerPull') !~ '^[0-9]+$'
     OR jsonb_typeof(p_settings -> 'maxStartsPerHour') IS DISTINCT FROM 'number'
     OR (p_settings ->> 'maxStartsPerHour') !~ '^[0-9]+$'
     OR jsonb_typeof(p_settings -> 'maxRunning') IS DISTINCT FROM 'number'
     OR (p_settings ->> 'maxRunning') !~ '^[0-9]+$'
     OR jsonb_typeof(p_settings -> 'minExtensionVersion') IS DISTINCT FROM 'string'
     OR (p_settings ->> 'minExtensionVersion') !~ '^[0-9]+(\.[0-9]+){0,3}$' THEN
    RAISE EXCEPTION USING MESSAGE = 'BAD_REQUEST', DETAIL = 'settings are missing or the wrong type', ERRCODE = 'P0001';
  END IF;

  v_day := (p_settings ->> 'maxPerDay')::int;
  v_week := (p_settings ->> 'maxPerWeek')::int;
  v_month := (p_settings ->> 'maxPerMonth')::int;
  IF (p_settings ->> 'weeklyOpenDay')::int NOT BETWEEN 1 AND 7
     OR (p_settings ->> 'minGapMinutes')::int NOT BETWEEN 1 AND 10080
     OR v_day NOT BETWEEN 1 AND 1000
     OR v_week NOT BETWEEN 1 AND 1000
     OR v_month NOT BETWEEN 1 AND 1000
     OR (p_settings ->> 'maxPagesPerPull')::int NOT BETWEEN 1 AND 10000
     OR (p_settings ->> 'maxStartsPerHour')::int NOT BETWEEN 1 AND 10000
     OR (p_settings ->> 'maxRunning')::int NOT BETWEEN 1 AND 10000
     OR v_day > v_week OR v_week > v_month THEN
    RAISE EXCEPTION USING MESSAGE = 'BAD_REQUEST',
      DETAIL = 'limits must be whole numbers above 0, per-day <= per-week <= per-month', ERRCODE = 'P0001';
  END IF;

  UPDATE toll.ttag_pull_settings SET
    enabled = (p_settings ->> 'enabled')::boolean,
    weekly_open_day = (p_settings ->> 'weeklyOpenDay')::smallint,
    weekly_open_time = (p_settings ->> 'weeklyOpenTime')::time,
    min_gap_minutes = (p_settings ->> 'minGapMinutes')::int,
    max_per_day = v_day,
    max_per_week = v_week,
    max_per_month = v_month,
    max_pages_per_pull = (p_settings ->> 'maxPagesPerPull')::int,
    max_starts_per_hour = (p_settings ->> 'maxStartsPerHour')::int,
    max_running = (p_settings ->> 'maxRunning')::int,
    min_extension_version = p_settings ->> 'minExtensionVersion',
    updated_at = now(),
    updated_by = p_by
  WHERE id = 1;
  RETURN toll_system.ttag_settings_json();
END;
$$;
REVOKE ALL ON FUNCTION public.ttag_sys_pull_settings_save(jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ttag_sys_pull_settings_save(jsonb, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.ttag_sys_pull_log(
  p_before_at timestamptz,
  p_before_id uuid,
  p_limit int
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit int;
  v_count int;
  v_total int;
  v_rows jsonb := '[]'::jsonb;
  v_last jsonb;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100
     OR (p_before_at IS NULL) <> (p_before_id IS NULL) THEN
    RAISE EXCEPTION USING MESSAGE = 'BAD_REQUEST', DETAIL = 'limit 1-100 and both cursor parts together', ERRCODE = 'P0001';
  END IF;
  v_limit := p_limit;

  SELECT count(*) INTO v_total FROM (
    SELECT 1 FROM fleet.ttag_pull_runs r
    ORDER BY r.started_at DESC, r.id DESC
    LIMIT 100
  ) recent;

  SELECT count(*) INTO v_count FROM (
    SELECT 1 FROM fleet.ttag_pull_runs r
    WHERE r.id IN (
        SELECT x.id FROM fleet.ttag_pull_runs x
        ORDER BY x.started_at DESC, x.id DESC LIMIT 100
      )
      AND (p_before_at IS NULL OR (r.started_at, r.id) < (p_before_at, p_before_id))
    ORDER BY r.started_at DESC, r.id DESC
    LIMIT v_limit + 1
  ) q;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'fleetId', p.organization_id,
    'fleetName', coalesce(o.name, p.organization_id),
    'startedBy', toll_system.ttag_user_display_name(p.started_by),
    'startedAt', p.started_at,
    'finishedAt', p.finished_at,
    'status', p.status,
    'stopReason', p.stop_reason,
    'result', CASE p.status
      WHEN 'done' THEN 'done'
      WHEN 'failed' THEN coalesce(p.stop_reason, 'failed')
      WHEN 'stopped' THEN coalesce(p.stop_reason, 'stopped')
      ELSE p.status END,
    'pagesRead', p.pages_read,
    'tollsNew', p.tolls_new,
    'topupsNew', p.topups_new,
    'duplicates', p.duplicates,
    'quotaRefunded', p.quota_refunded,
    'extensionVersion', p.extension_version
  ) ORDER BY p.started_at DESC, p.id DESC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT r.* FROM fleet.ttag_pull_runs r
    WHERE r.id IN (
        SELECT x.id FROM fleet.ttag_pull_runs x
        ORDER BY x.started_at DESC, x.id DESC LIMIT 100
      )
      AND (p_before_at IS NULL OR (r.started_at, r.id) < (p_before_at, p_before_id))
    ORDER BY r.started_at DESC, r.id DESC
    LIMIT v_limit
  ) p
  LEFT JOIN public.organizations o ON o.id::text = p.organization_id;

  v_last := CASE WHEN jsonb_array_length(v_rows) > 0
                 THEN v_rows -> (jsonb_array_length(v_rows) - 1) ELSE NULL END;
  RETURN jsonb_build_object(
    'items', v_rows,
    'total', v_total,
    'nextCursor', CASE WHEN v_count > v_limit AND v_last IS NOT NULL THEN
      jsonb_build_object('beforeAt', v_last ->> 'startedAt', 'beforeId', v_last ->> 'id')
      ELSE NULL::jsonb END
  );
END;
$$;
REVOKE ALL ON FUNCTION public.ttag_sys_pull_log(timestamptz, uuid, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ttag_sys_pull_log(timestamptz, uuid, int) TO service_role;

NOTIFY pgrst, 'reload schema';

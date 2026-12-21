-- Pull from Advance Fleet Card (JAA). Plan: docs/plans/jaa-pull.md (Rev 2), contract docs/plans/jaa-pull-build-contract.md.
--
-- Roam staff run a pull from Fleet Admin. The staff extension reads the JAA "Company Transactions - Raw" CSV
-- in the staff member's own signed-in browser and hands the raw text to Roam with a run ticket. The ticket
-- can only stage text for its own run (fleet.jaa_pull_parts). The import itself is run afterwards by the
-- signed-in staff member through the same server engine the statement upload uses.
--
-- One key per JAA line (fleet.jaa_txn_keys): JAA company code + the RECEIPT_NUMBER column, which holds the
-- JAA transaction number (ZZ...) or a fee line's own number. A line is saved only by whoever claims its key.

-- 1. Settings (one row). -----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fleet.jaa_pull_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT true,
  min_gap_minutes int NOT NULL DEFAULT 60 CHECK (min_gap_minutes BETWEEN 1 AND 10080),
  max_per_day int NOT NULL DEFAULT 4 CHECK (max_per_day BETWEEN 1 AND 50),
  max_days_per_pull int NOT NULL DEFAULT 92 CHECK (max_days_per_pull BETWEEN 1 AND 92),
  min_extension_version text NOT NULL DEFAULT '1.0.0'
    CHECK (min_extension_version ~ '^[0-9]+(\.[0-9]+){0,3}$'),
  first_pull_from date NOT NULL DEFAULT DATE '2026-12-07',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO fleet.jaa_pull_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- 2. Runs (the pull log) and the raw text each run staged. -------------------------------------
CREATE TABLE IF NOT EXISTS fleet.jaa_pull_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'waiting_sign_in'
    CHECK (status IN ('waiting_sign_in', 'reading', 'read', 'importing', 'done', 'stopped', 'failed')),
  stop_reason text CHECK (stop_reason IS NULL OR stop_reason IN (
    'signin_timeout', 'cancelled', 'signed_out', 'site_changed', 'site_down', 'export_unreadable',
    'export_incomplete', 'wrong_account', 'paused', 'idle_timeout', 'import_failed')),
  from_date date NOT NULL,
  to_date date NOT NULL,
  company_codes text[] NOT NULL CHECK (cardinality(company_codes) BETWEEN 1 AND 20),
  extension_version text NOT NULL CHECK (char_length(extension_version) BETWEEN 1 AND 40),
  ticket_hash text NOT NULL UNIQUE,
  ticket_expires_at timestamptz NOT NULL,
  parts_received int NOT NULL DEFAULT 0 CHECK (parts_received >= 0),
  rows_received int NOT NULL DEFAULT 0 CHECK (rows_received >= 0),
  import_id uuid,
  -- Set when staff remove the import this run saved: its days count as not pulled again.
  import_removed_at timestamptz,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(summary) = 'object'),
  quota_refunded boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT jaa_pull_runs_dates CHECK (from_date <= to_date),
  CONSTRAINT jaa_pull_runs_finish_state CHECK
    ((status IN ('waiting_sign_in', 'reading', 'read', 'importing')) = (finished_at IS NULL))
);
CREATE INDEX IF NOT EXISTS jaa_pull_runs_started_idx ON fleet.jaa_pull_runs (started_at DESC);
-- One pull at a time for the whole of Roam (one JAA login).
CREATE UNIQUE INDEX IF NOT EXISTS jaa_pull_runs_one_active_uidx
  ON fleet.jaa_pull_runs ((true)) WHERE status IN ('waiting_sign_in', 'reading', 'read', 'importing');

CREATE TABLE IF NOT EXISTS fleet.jaa_pull_parts (
  run_id uuid NOT NULL REFERENCES fleet.jaa_pull_runs(id) ON DELETE CASCADE,
  -- Reader part n is kept as pieces 4n..4n+3 of up to 50 lines, so one import call stays well inside the time limit.
  part int NOT NULL CHECK (part BETWEEN 0 AND 3999),
  csv text NOT NULL CHECK (octet_length(csv) <= 1048576),
  row_count int NOT NULL CHECK (row_count BETWEEN 0 AND 200),
  imported boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, part)
);
-- One import call owns a part while it saves it (two open pages never save the same part);
-- each part keeps its own result, and the run's total is added up from every part.
ALTER TABLE fleet.jaa_pull_parts ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
ALTER TABLE fleet.jaa_pull_parts ADD COLUMN IF NOT EXISTS result jsonb;

-- 3. One key per JAA line. ----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fleet.jaa_txn_keys (
  company_code text NOT NULL CHECK (company_code ~ '^[0-9]{1,12}$'),
  txn_key text NOT NULL CHECK (char_length(txn_key) BETWEEN 1 AND 80),
  kind text NOT NULL CHECK (kind IN ('fuel', 'declined', 'fee', 'unmatched', 'legacy')),
  import_id text,
  target_id text,
  organization_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_code, txn_key)
);
CREATE INDEX IF NOT EXISTS jaa_txn_keys_import_idx ON fleet.jaa_txn_keys (import_id) WHERE import_id IS NOT NULL;

DROP TRIGGER IF EXISTS set_updated_at ON fleet.jaa_pull_runs;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON fleet.jaa_pull_runs
  FOR EACH ROW EXECUTE FUNCTION fleet.set_updated_at();
DROP TRIGGER IF EXISTS set_updated_at ON fleet.jaa_pull_settings;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON fleet.jaa_pull_settings
  FOR EACH ROW EXECUTE FUNCTION fleet.set_updated_at();

REVOKE ALL ON TABLE fleet.jaa_pull_settings, fleet.jaa_pull_runs, fleet.jaa_pull_parts, fleet.jaa_txn_keys
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE fleet.jaa_pull_settings, fleet.jaa_pull_runs, fleet.jaa_pull_parts, fleet.jaa_txn_keys
  TO service_role;
ALTER TABLE fleet.jaa_pull_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE fleet.jaa_pull_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE fleet.jaa_pull_parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE fleet.jaa_txn_keys ENABLE ROW LEVEL SECURITY;

-- 4. Keys for lines already in Roam (all earlier statement imports keyed ZZ... in jaaReceiptNumber). -
INSERT INTO fleet.jaa_txn_keys (company_code, txn_key, kind, import_id, target_id, organization_id)
SELECT DISTINCT ON (cc, k)
  cc, k, 'legacy', nullif(e.payload_json->'metadata'->>'jaaImportId', ''), e.id::text, e.organization_id::text
FROM (
  SELECT f.*,
    regexp_replace(coalesce(f.payload_json->'metadata'->>'jaaCompanyCode', ''), '\D', '', 'g') AS cc,
    upper(btrim(coalesce(f.payload_json->'metadata'->>'jaaReceiptNumber', ''))) AS k
  FROM fleet.fuel_entries f
  WHERE f.payload_json->'metadata'->>'importSource' = 'jaa_raw'
) e
WHERE e.cc ~ '^[0-9]{1,12}$' AND e.k <> '' AND char_length(e.k) <= 80
ON CONFLICT (company_code, txn_key) DO NOTHING;

INSERT INTO fleet.jaa_txn_keys (company_code, txn_key, kind, target_id)
SELECT DISTINCT ON (cc, k) cc, k, 'legacy', s.key
FROM (
  SELECT key,
    regexp_replace(coalesce(value->>'companyCode', ''), '\D', '', 'g') AS cc,
    upper(btrim(coalesce(value->>'receipt', ''))) AS k
  FROM public.kv_store_37f42386
  WHERE key LIKE 'jaa\_card\_fee:%'
) s
WHERE s.cc ~ '^[0-9]{1,12}$' AND s.k <> '' AND char_length(s.k) <= 80
ON CONFLICT (company_code, txn_key) DO NOTHING;

INSERT INTO fleet.jaa_txn_keys (company_code, txn_key, kind, import_id, target_id)
SELECT DISTINCT ON (cc, k) cc, k, 'legacy', nullif(s.import_id, ''), s.key
FROM (
  SELECT key, value->>'importId' AS import_id,
    regexp_replace(coalesce(value->>'companyCode', ''), '\D', '', 'g') AS cc,
    upper(btrim(coalesce(value->>'receiptNumber', ''))) AS k
  FROM public.kv_store_37f42386
  WHERE key LIKE 'jaa\_unmatched:%' AND coalesce(value->>'status', 'open') = 'open'
) s
WHERE s.cc ~ '^[0-9]{1,12}$' AND s.k <> '' AND char_length(s.k) <= 80
ON CONFLICT (company_code, txn_key) DO NOTHING;

-- 5. Helpers. ------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fleet.jaa_version_at_least(p_current text, p_min text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE c text[]; m text[]; i int; ci int; mi int;
BEGIN
  IF p_current IS NULL OR p_current !~ '^[0-9]+(\.[0-9]+){0,3}$' THEN RETURN false; END IF;
  IF p_min IS NULL OR p_min !~ '^[0-9]+(\.[0-9]+){0,3}$' THEN p_min := '0'; END IF;
  c := string_to_array(p_current, '.'); m := string_to_array(p_min, '.');
  FOR i IN 1..4 LOOP
    ci := coalesce(nullif(c[i], '')::int, 0); mi := coalesce(nullif(m[i], '')::int, 0);
    IF ci > mi THEN RETURN true; END IF;
    IF ci < mi THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
EXCEPTION WHEN numeric_value_out_of_range OR invalid_text_representation THEN RETURN false;
END; $$;

-- Today in Jamaica.
CREATE OR REPLACE FUNCTION fleet.jaa_today() RETURNS date LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT (now() AT TIME ZONE 'America/Jamaica')::date;
$$;

-- Last day covered by a complete pull (NULL = never).
CREATE OR REPLACE FUNCTION fleet.jaa_pulled_up_to() RETURNS date LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT max(to_date) FROM fleet.jaa_pull_runs WHERE status = 'done' AND import_removed_at IS NULL;
$$;

-- Close stale runs: 10 minutes waiting for sign-in, 15 idle minutes while reading, 60 minutes read but not imported.
CREATE OR REPLACE FUNCTION fleet.jaa_expire_runs() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM fleet.jaa_pull_runs x
           WHERE x.status IN ('waiting_sign_in', 'reading', 'read', 'importing') FOR UPDATE SKIP LOCKED
  LOOP
    IF r.status = 'waiting_sign_in' AND now() >= r.started_at + interval '10 minutes' THEN
      UPDATE fleet.jaa_pull_runs SET status = 'failed', stop_reason = 'signin_timeout', finished_at = now(),
        quota_refunded = (r.parts_received = 0) WHERE id = r.id;
      -- Staff never signed in: the run ends by itself, so the activity log is written here.
      INSERT INTO platform.admin_audit_log (actor_id, actor_name, action, kind, target_id, details)
      VALUES (r.started_by, '', 'gas_card_pull_timeout', 'other', 'jaa_pull',
        'Run ' || r.id || ' ended: not signed in to Advance Fleet Card within 10 minutes');
    ELSIF r.status IN ('reading', 'importing') AND r.last_activity_at < now() - interval '15 minutes' THEN
      UPDATE fleet.jaa_pull_runs SET status = 'stopped', stop_reason = 'idle_timeout', finished_at = now()
      WHERE id = r.id;
    ELSIF r.status = 'read' AND r.last_activity_at < now() - interval '60 minutes' THEN
      UPDATE fleet.jaa_pull_runs SET status = 'stopped', stop_reason = 'idle_timeout', finished_at = now()
      WHERE id = r.id;
    END IF;
  END LOOP;
END; $$;

-- Earliest time the next pull may start (NULL = now).
CREATE OR REPLACE FUNCTION fleet.jaa_next_allowed_at() RETURNS timestamptz LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = '' AS $$
DECLARE s fleet.jaa_pull_settings%ROWTYPE; v_last timestamptz; v_day int; v_cand timestamptz; v_local timestamp;
BEGIN
  SELECT * INTO s FROM fleet.jaa_pull_settings WHERE id = 1;
  v_local := now() AT TIME ZONE 'America/Jamaica';
  SELECT max(started_at) INTO v_last FROM fleet.jaa_pull_runs WHERE NOT quota_refunded;
  IF v_last IS NOT NULL THEN v_cand := v_last + make_interval(mins => s.min_gap_minutes); END IF;
  SELECT count(*) INTO v_day FROM fleet.jaa_pull_runs
  WHERE NOT quota_refunded AND started_at >= (date_trunc('day', v_local) AT TIME ZONE 'America/Jamaica');
  IF v_day >= s.max_per_day THEN
    v_cand := GREATEST(v_cand, (date_trunc('day', v_local) + interval '1 day') AT TIME ZONE 'America/Jamaica');
  END IF;
  IF v_cand IS NULL OR v_cand <= now() THEN RETURN NULL; END IF;
  RETURN v_cand;
END; $$;

-- 6. Start (staff, checked in the edge function). Returns the ticket once; only its hash is kept. ---
CREATE OR REPLACE FUNCTION public.jaa_pull_start(p_user uuid, p_extension_version text, p_from date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  s fleet.jaa_pull_settings%ROWTYPE; v_next timestamptz; v_ticket text; v_from date; v_to date;
  v_up date; v_codes text[]; v_run uuid; v_running fleet.jaa_pull_runs%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('jaa_pull_start'));
  PERFORM fleet.jaa_expire_runs();
  SELECT * INTO s FROM fleet.jaa_pull_settings WHERE id = 1;
  IF NOT s.enabled THEN RETURN jsonb_build_object('error', 'JAA_PULL_PAUSED', 'status', 423); END IF;
  IF NOT fleet.jaa_version_at_least(p_extension_version, s.min_extension_version) THEN
    RETURN jsonb_build_object('error', 'JAA_EXTENSION_TOO_OLD', 'status', 426, 'minVersion', s.min_extension_version);
  END IF;
  SELECT * INTO v_running FROM fleet.jaa_pull_runs
  WHERE status IN ('waiting_sign_in', 'reading', 'read', 'importing') LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('error', 'JAA_PULL_RUNNING', 'status', 409, 'runId', v_running.id,
      'startedAt', v_running.started_at, 'startedBy', v_running.started_by);
  END IF;
  v_next := fleet.jaa_next_allowed_at();
  IF v_next IS NOT NULL THEN
    RETURN jsonb_build_object('error', 'JAA_PULL_LIMIT', 'status', 429, 'nextAllowedAt', v_next);
  END IF;

  -- Roam's JAA company codes: active Roam-managed programs only.
  SELECT coalesce(array_agg(DISTINCT cc ORDER BY cc), '{}') INTO v_codes FROM (
    SELECT regexp_replace(coalesce(value->>'companyCode', ''), '\D', '', 'g') AS cc
    FROM public.kv_store_37f42386
    WHERE key LIKE 'jaa\_program:%' AND coalesce(value->>'mode', '') = 'roam_managed'
      AND coalesce((value->>'active')::boolean, true)
  ) p WHERE cc ~ '^[0-9]{1,12}$';
  IF cardinality(v_codes) = 0 THEN RETURN jsonb_build_object('error', 'JAA_NO_PROGRAM', 'status', 409); END IF;

  v_to := fleet.jaa_today() - 1;
  v_up := fleet.jaa_pulled_up_to();
  IF p_from IS NOT NULL THEN
    v_from := p_from;
  ELSIF v_up IS NULL THEN
    v_from := s.first_pull_from;
  ELSE
    v_from := v_up - 3;
  END IF;
  IF v_from > v_to THEN RETURN jsonb_build_object('error', 'JAA_NOTHING_TO_PULL', 'status', 409); END IF;
  IF v_to - v_from + 1 > s.max_days_per_pull THEN
    IF p_from IS NOT NULL THEN
      RETURN jsonb_build_object('error', 'JAA_RANGE_TOO_LONG', 'status', 400, 'maxDays', s.max_days_per_pull);
    END IF;
    v_from := v_to - s.max_days_per_pull + 1;
  END IF;

  v_ticket := encode(extensions.gen_random_bytes(32), 'hex');
  INSERT INTO fleet.jaa_pull_runs (started_by, from_date, to_date, company_codes, extension_version, ticket_hash,
                                   ticket_expires_at)
  VALUES (p_user, v_from, v_to, v_codes, p_extension_version,
          encode(extensions.digest(v_ticket, 'sha256'), 'hex'), now() + interval '45 minutes')
  RETURNING id INTO v_run;
  RETURN jsonb_build_object('runId', v_run, 'ticket', v_ticket, 'companyCodes', to_jsonb(v_codes),
                            'fromDate', v_from, 'toDate', v_to, 'rowCap', 200);
END; $$;

-- The live run behind a ticket (NULL when the ticket is unknown, expired or the run has ended).
CREATE OR REPLACE FUNCTION fleet.jaa_ticket_run(p_ticket text) RETURNS fleet.jaa_pull_runs LANGUAGE plpgsql
SECURITY DEFINER SET search_path = '' AS $$
DECLARE r fleet.jaa_pull_runs%ROWTYPE;
BEGIN
  IF p_ticket IS NULL OR p_ticket !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
  PERFORM fleet.jaa_expire_runs();
  SELECT * INTO r FROM fleet.jaa_pull_runs
  WHERE ticket_hash = encode(extensions.digest(p_ticket, 'sha256'), 'hex') FOR UPDATE;
  IF NOT FOUND OR r.ticket_expires_at <= now() OR r.status NOT IN ('waiting_sign_in', 'reading') THEN RETURN NULL; END IF;
  RETURN r;
END; $$;

-- Ticket: stage one part of raw CSV. The edge function has already checked header, size, row count,
-- company codes and dates. Re-sending the same part is a no-op. Pausing stops the run here.
CREATE OR REPLACE FUNCTION public.jaa_pull_add_part(p_ticket text, p_run uuid, p_part int, p_csvs text[], p_rows int[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r fleet.jaa_pull_runs%ROWTYPE; v_enabled boolean; v_new boolean := false; v_n int; v_total int := 0;
BEGIN
  r := fleet.jaa_ticket_run(p_ticket);
  IF r.id IS NULL OR r.id <> p_run THEN RETURN jsonb_build_object('error', 'JAA_TICKET_INVALID', 'status', 401); END IF;
  SELECT enabled INTO v_enabled FROM fleet.jaa_pull_settings WHERE id = 1;
  IF NOT v_enabled THEN
    UPDATE fleet.jaa_pull_runs SET status = 'stopped', stop_reason = 'paused', finished_at = now() WHERE id = r.id;
    RETURN jsonb_build_object('error', 'JAA_PULL_PAUSED', 'status', 423);
  END IF;
  IF p_part < 0 OR p_part > 999 OR coalesce(array_length(p_csvs, 1), 0) NOT BETWEEN 1 AND 4
     OR array_length(p_csvs, 1) <> array_length(p_rows, 1) THEN
    RETURN jsonb_build_object('error', 'JAA_PART_TOO_BIG', 'status', 413);
  END IF;
  FOR i IN 1 .. array_length(p_csvs, 1) LOOP
    IF p_rows[i] > 200 THEN RETURN jsonb_build_object('error', 'JAA_PART_TOO_BIG', 'status', 413); END IF;
    INSERT INTO fleet.jaa_pull_parts (run_id, part, csv, row_count) VALUES (r.id, p_part * 4 + i - 1, p_csvs[i], p_rows[i])
    ON CONFLICT (run_id, part) DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n > 0 THEN v_new := true; v_total := v_total + p_rows[i]; END IF;
  END LOOP;
  UPDATE fleet.jaa_pull_runs SET status = 'reading', last_activity_at = now(),
    parts_received = parts_received + CASE WHEN v_new THEN 1 ELSE 0 END,
    rows_received = rows_received + v_total
  WHERE id = r.id;
  RETURN jsonb_build_object('ok', true, 'new', v_new);
END; $$;

-- Ticket: reading finished (status 'read', waiting for the staff import) or stopped with a reason.
CREATE OR REPLACE FUNCTION public.jaa_pull_finish(p_ticket text, p_run uuid, p_status text, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r fleet.jaa_pull_runs%ROWTYPE;
BEGIN
  r := fleet.jaa_ticket_run(p_ticket);
  IF r.id IS NULL THEN
    -- A repeated finish after the run moved on answers with the run as it is.
    SELECT * INTO r FROM fleet.jaa_pull_runs
    WHERE id = p_run AND ticket_hash = encode(extensions.digest(coalesce(p_ticket, ''), 'sha256'), 'hex');
    IF NOT FOUND THEN RETURN jsonb_build_object('error', 'JAA_TICKET_INVALID', 'status', 401); END IF;
    RETURN jsonb_build_object('ok', true, 'status', r.status, 'stopReason', r.stop_reason);
  END IF;
  IF r.id <> p_run THEN RETURN jsonb_build_object('error', 'JAA_TICKET_INVALID', 'status', 401); END IF;
  IF p_status = 'done' THEN
    UPDATE fleet.jaa_pull_runs SET status = 'read', last_activity_at = now() WHERE id = r.id;
  ELSE
    UPDATE fleet.jaa_pull_runs SET status = CASE WHEN p_status = 'cancelled' THEN 'stopped' ELSE 'failed' END,
      stop_reason = CASE
        WHEN p_reason IN ('signin_timeout', 'cancelled', 'signed_out', 'site_changed', 'site_down',
                          'export_unreadable', 'export_incomplete', 'wrong_account') THEN p_reason
        WHEN p_status = 'cancelled' THEN 'cancelled' ELSE 'export_unreadable' END,
      finished_at = now(),
      quota_refunded = (r.parts_received = 0 AND p_reason IN ('signin_timeout', 'site_down'))
    WHERE id = r.id;
  END IF;
  SELECT * INTO r FROM fleet.jaa_pull_runs WHERE id = r.id;
  RETURN jsonb_build_object('ok', true, 'status', r.status, 'stopReason', r.stop_reason);
END; $$;

-- Staff stop (any live run).
CREATE OR REPLACE FUNCTION public.jaa_pull_stop(p_run uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = '' AS $$
BEGIN
  UPDATE fleet.jaa_pull_runs SET status = 'stopped', stop_reason = 'cancelled', finished_at = now()
  WHERE id = p_run AND status IN ('waiting_sign_in', 'reading', 'read');
  RETURN jsonb_build_object('ok', true);
END; $$;

-- Staff import: take the next part to import (locks the run in 'importing').
CREATE OR REPLACE FUNCTION public.jaa_pull_next_part(p_run uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = '' AS $$
DECLARE r fleet.jaa_pull_runs%ROWTYPE; p fleet.jaa_pull_parts%ROWTYPE; v_left int;
BEGIN
  PERFORM fleet.jaa_expire_runs();
  SELECT * INTO r FROM fleet.jaa_pull_runs WHERE id = p_run FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'JAA_RUN_NOT_FOUND', 'status', 404); END IF;
  IF r.status NOT IN ('read', 'importing') THEN
    RETURN jsonb_build_object('error', 'JAA_RUN_NOT_READY', 'status', 409, 'runStatus', r.status);
  END IF;
  IF r.import_id IS NULL THEN
    UPDATE fleet.jaa_pull_runs SET import_id = gen_random_uuid() WHERE id = r.id RETURNING * INTO r;
  END IF;
  UPDATE fleet.jaa_pull_runs SET status = 'importing', last_activity_at = now() WHERE id = r.id;
  SELECT count(*) INTO v_left FROM fleet.jaa_pull_parts WHERE run_id = r.id AND NOT imported;
  -- Claim the next part nobody is saving (a claim older than 5 minutes belongs to a call that died).
  SELECT * INTO p FROM fleet.jaa_pull_parts
  WHERE run_id = r.id AND NOT imported AND (claimed_at IS NULL OR claimed_at < now() - interval '5 minutes')
  ORDER BY part LIMIT 1 FOR UPDATE;
  IF p.run_id IS NULL AND v_left > 0 THEN
    RETURN jsonb_build_object('error', 'JAA_IMPORT_BUSY', 'status', 409, 'partsLeft', v_left);
  END IF;
  IF p.run_id IS NOT NULL THEN
    UPDATE fleet.jaa_pull_parts SET claimed_at = now() WHERE run_id = p.run_id AND part = p.part;
  END IF;
  RETURN jsonb_build_object('runId', r.id, 'importId', r.import_id, 'fromDate', r.from_date, 'toDate', r.to_date,
    'companyCodes', to_jsonb(r.company_codes), 'partsLeft', v_left,
    'partResults', (SELECT coalesce(jsonb_agg(x.result ORDER BY x.part), '[]'::jsonb) FROM fleet.jaa_pull_parts x
                    WHERE x.run_id = r.id AND x.imported AND x.result IS NOT NULL),
    'part', CASE WHEN p.run_id IS NULL THEN NULL ELSE jsonb_build_object('part', p.part, 'csv', p.csv) END);
END; $$;

-- A part is saved: keep its own result; the run's summary is the total so far.
CREATE OR REPLACE FUNCTION public.jaa_pull_part_imported(p_run uuid, p_part int, p_summary jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE fleet.jaa_pull_parts SET imported = true, result = p_summary->'part'
  WHERE run_id = p_run AND part = p_part;
  UPDATE fleet.jaa_pull_runs SET summary = jsonb_build_object('result', p_summary->'result'), last_activity_at = now()
  WHERE id = p_run;
$$;

-- Staff import finished: the run is done ("pulled up to" moves) or failed (it doesn't).
CREATE OR REPLACE FUNCTION public.jaa_pull_complete(p_run uuid, p_ok boolean, p_summary jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE fleet.jaa_pull_runs
  SET status = CASE WHEN p_ok THEN 'done' ELSE 'failed' END,
      stop_reason = CASE WHEN p_ok THEN NULL ELSE 'import_failed' END,
      summary = coalesce(p_summary, summary), finished_at = now()
  WHERE id = p_run AND status = 'importing';
  DELETE FROM fleet.jaa_pull_parts WHERE run_id = p_run AND p_ok;
$$;

-- Claim keys: returns the keys this call now owns (the rest were already in Roam).
CREATE OR REPLACE FUNCTION public.jaa_claim_keys(p_import text, p_rows jsonb) RETURNS jsonb LANGUAGE plpgsql
SECURITY DEFINER SET search_path = '' AS $$
DECLARE v jsonb;
BEGIN
  WITH ins AS (
    INSERT INTO fleet.jaa_txn_keys (company_code, txn_key, kind, import_id, organization_id)
    SELECT x->>'companyCode', upper(x->>'key'), x->>'kind', p_import, nullif(x->>'organizationId', '')
    FROM jsonb_array_elements(p_rows) x
    ON CONFLICT (company_code, txn_key) DO NOTHING
    RETURNING company_code, txn_key
  ) SELECT coalesce(jsonb_agg(company_code || '|' || txn_key), '[]'::jsonb) INTO v FROM ins;
  RETURN v;
END; $$;

-- Give keys back after a failed save, or when an import is removed.
CREATE OR REPLACE FUNCTION public.jaa_release_keys(p_import text, p_keys jsonb) RETURNS int LANGUAGE plpgsql
SECURITY DEFINER SET search_path = '' AS $$
DECLARE n int;
BEGIN
  IF p_keys IS NULL THEN
    DELETE FROM fleet.jaa_txn_keys WHERE import_id = p_import;
  ELSE
    DELETE FROM fleet.jaa_txn_keys k USING jsonb_array_elements_text(p_keys) x
    WHERE k.import_id = p_import AND k.company_code || '|' || k.txn_key = x;
  END IF;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END; $$;

-- Re-point a key (unmatched line later saved to a fleet by Add card / Retry).
CREATE OR REPLACE FUNCTION public.jaa_rekey(p_company text, p_key text, p_kind text, p_import text, p_org text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE fleet.jaa_txn_keys SET kind = p_kind, import_id = coalesce(p_import, import_id), organization_id = p_org
  WHERE company_code = p_company AND txn_key = upper(p_key) AND kind = 'unmatched';
  RETURN FOUND;
END; $$;

-- A short name for the staff member who started a run (shown as "by Deeki").
CREATE OR REPLACE FUNCTION fleet.jaa_staff_name(p_user uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = '' AS $$
  SELECT coalesce(nullif(u.raw_user_meta_data->>'full_name', ''), nullif(u.raw_user_meta_data->>'name', ''),
                  split_part(u.email, '@', 1))
  FROM auth.users u WHERE u.id = p_user;
$$;
REVOKE ALL ON FUNCTION fleet.jaa_staff_name(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.jaa_pull_status() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = '' AS $$
DECLARE s fleet.jaa_pull_settings%ROWTYPE; r fleet.jaa_pull_runs%ROWTYPE; l fleet.jaa_pull_runs%ROWTYPE;
        v_upload text;
BEGIN
  PERFORM fleet.jaa_expire_runs();
  SELECT * INTO s FROM fleet.jaa_pull_settings WHERE id = 1;
  SELECT * INTO r FROM fleet.jaa_pull_runs WHERE status IN ('waiting_sign_in', 'reading', 'read', 'importing') LIMIT 1;
  SELECT * INTO l FROM fleet.jaa_pull_runs WHERE finished_at IS NOT NULL ORDER BY started_at DESC LIMIT 1;
  SELECT max(coalesce(value->>'uploadedAt', value->>'createdAt')) INTO v_upload
  FROM public.kv_store_37f42386 WHERE key LIKE 'jaa\_csv\_import:%' AND coalesce(value->>'source', 'upload') = 'upload';
  RETURN jsonb_build_object(
    'settings', jsonb_build_object('enabled', s.enabled, 'minGapMinutes', s.min_gap_minutes,
      'maxPerDay', s.max_per_day, 'maxDaysPerPull', s.max_days_per_pull,
      'minExtensionVersion', s.min_extension_version, 'firstPullFrom', s.first_pull_from),
    'pulledUpTo', fleet.jaa_pulled_up_to(),
    'nextAllowedAt', fleet.jaa_next_allowed_at(),
    'pullsToday', (SELECT count(*) FROM fleet.jaa_pull_runs WHERE NOT quota_refunded
      AND started_at >= (date_trunc('day', now() AT TIME ZONE 'America/Jamaica') AT TIME ZONE 'America/Jamaica')),
    'lastUploadAt', v_upload,
    'running', CASE WHEN r.id IS NULL THEN NULL ELSE jsonb_build_object('runId', r.id, 'status', r.status,
      'startedAt', r.started_at, 'startedBy', r.started_by, 'startedByName', fleet.jaa_staff_name(r.started_by), 'fromDate', r.from_date, 'toDate', r.to_date,
      'partsReceived', r.parts_received) END,
    'lastRun', CASE WHEN l.id IS NULL THEN NULL ELSE jsonb_build_object('runId', l.id, 'status', l.status,
      'stopReason', l.stop_reason, 'startedAt', l.started_at, 'finishedAt', l.finished_at,
      'startedBy', l.started_by, 'startedByName', fleet.jaa_staff_name(l.started_by), 'fromDate', l.from_date, 'toDate', l.to_date, 'summary', l.summary) END);
END; $$;

CREATE OR REPLACE FUNCTION public.jaa_pull_log(p_before timestamptz DEFAULT NULL, p_limit int DEFAULT 20)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('rows', coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."startedAt" DESC), '[]'::jsonb),
    'nextCursor', CASE WHEN count(*) = least(greatest(p_limit, 1), 50) THEN min(x."startedAt") END)
  FROM (
    SELECT id AS "runId", status, stop_reason AS "stopReason", started_at AS "startedAt", finished_at AS "finishedAt",
      started_by AS "startedBy", fleet.jaa_staff_name(started_by) AS "startedByName", from_date AS "fromDate",
      to_date AS "toDate", rows_received AS "rowsRead", summary
    FROM fleet.jaa_pull_runs
    WHERE p_before IS NULL OR started_at < p_before
    ORDER BY started_at DESC
    LIMIT least(greatest(p_limit, 1), 50)
  ) x;
$$;

CREATE OR REPLACE FUNCTION public.jaa_pull_settings_save(p_user uuid, p_patch jsonb) RETURNS jsonb LANGUAGE plpgsql
SECURITY DEFINER SET search_path = '' AS $$
DECLARE s fleet.jaa_pull_settings%ROWTYPE;
BEGIN
  UPDATE fleet.jaa_pull_settings SET
    enabled = coalesce((p_patch->>'enabled')::boolean, enabled),
    min_gap_minutes = coalesce((p_patch->>'minGapMinutes')::int, min_gap_minutes),
    max_per_day = coalesce((p_patch->>'maxPerDay')::int, max_per_day),
    max_days_per_pull = coalesce((p_patch->>'maxDaysPerPull')::int, max_days_per_pull),
    min_extension_version = coalesce(p_patch->>'minExtensionVersion', min_extension_version),
    updated_by = p_user
  WHERE id = 1 RETURNING * INTO s;
  RETURN jsonb_build_object('enabled', s.enabled, 'minGapMinutes', s.min_gap_minutes, 'maxPerDay', s.max_per_day,
    'maxDaysPerPull', s.max_days_per_pull, 'minExtensionVersion', s.min_extension_version);
END; $$;

-- 7. Only the edge function (service role) calls these. -----------------------------------------
REVOKE ALL ON FUNCTION fleet.jaa_version_at_least(text, text), fleet.jaa_today(), fleet.jaa_pulled_up_to(),
  fleet.jaa_expire_runs(), fleet.jaa_next_allowed_at(), fleet.jaa_ticket_run(text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.jaa_pull_start(uuid, text, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.jaa_pull_add_part(text, uuid, int, text[], int[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.jaa_pull_finish(text, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.jaa_pull_stop(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.jaa_pull_next_part(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.jaa_pull_part_imported(uuid, int, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.jaa_pull_complete(uuid, boolean, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.jaa_claim_keys(text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.jaa_release_keys(text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.jaa_rekey(text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.jaa_pull_status() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.jaa_pull_log(timestamptz, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.jaa_pull_settings_save(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.jaa_pull_start(uuid, text, date) TO service_role;
GRANT EXECUTE ON FUNCTION public.jaa_pull_add_part(text, uuid, int, text[], int[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.jaa_pull_finish(text, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.jaa_pull_stop(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.jaa_pull_next_part(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.jaa_pull_part_imported(uuid, int, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.jaa_pull_complete(uuid, boolean, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.jaa_claim_keys(text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.jaa_release_keys(text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.jaa_rekey(text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.jaa_pull_status() TO service_role;
GRANT EXECUTE ON FUNCTION public.jaa_pull_log(timestamptz, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.jaa_pull_settings_save(uuid, jsonb) TO service_role;

-- Which of these keys are already in Roam (for the upload preview; saves nothing).
CREATE OR REPLACE FUNCTION public.jaa_existing_keys(p_rows jsonb) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(k.company_code || '|' || k.txn_key), '[]'::jsonb)
  FROM fleet.jaa_txn_keys k
  JOIN jsonb_array_elements(p_rows) x
    ON k.company_code = x->>'companyCode' AND k.txn_key = upper(x->>'key');
$$;
REVOKE ALL ON FUNCTION public.jaa_existing_keys(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.jaa_existing_keys(jsonb) TO service_role;

-- Roam's JAA company codes: active Roam-managed programs.
CREATE OR REPLACE FUNCTION public.jaa_roam_company_codes() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(DISTINCT cc ORDER BY cc), '[]'::jsonb) FROM (
    SELECT regexp_replace(coalesce(value->>'companyCode', ''), '\D', '', 'g') AS cc
    FROM public.kv_store_37f42386
    WHERE key LIKE 'jaa\_program:%' AND coalesce(value->>'mode', '') = 'roam_managed'
      AND coalesce((value->>'active')::boolean, true)
  ) p WHERE cc ~ '^[0-9]{1,12}$';
$$;

-- Ticket: what a part may contain (company codes, dates). Errors when the ticket isn't live.
CREATE OR REPLACE FUNCTION public.jaa_pull_ticket_state(p_ticket text, p_run uuid) RETURNS jsonb LANGUAGE plpgsql
SECURITY DEFINER SET search_path = '' AS $$
DECLARE r fleet.jaa_pull_runs%ROWTYPE;
BEGIN
  r := fleet.jaa_ticket_run(p_ticket);
  IF r.id IS NULL OR r.id <> p_run THEN RETURN jsonb_build_object('error', 'JAA_TICKET_INVALID', 'status', 401); END IF;
  RETURN jsonb_build_object('companyCodes', to_jsonb(r.company_codes), 'fromDate', r.from_date, 'toDate', r.to_date);
END; $$;

-- An import was removed: if a pull saved it, that pull no longer counts for "pulled up to".
CREATE OR REPLACE FUNCTION public.jaa_import_removed(p_import text) RETURNS void LANGUAGE sql
SECURITY DEFINER SET search_path = '' AS $$
  UPDATE fleet.jaa_pull_runs SET import_removed_at = now() WHERE import_id::text = p_import AND import_removed_at IS NULL;
$$;
REVOKE ALL ON FUNCTION public.jaa_import_removed(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.jaa_import_removed(text) TO service_role;

-- Card fees already kept under another number: the Raw CSV and the Statement details name the same fee
-- differently, so a fee for the same card, month and amount counts as already in Roam.
CREATE OR REPLACE FUNCTION public.jaa_fee_twins(p_rows jsonb) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(DISTINCT (r->>'companyCode') || '|' || upper(r->>'key')), '[]'::jsonb)
  FROM jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
  WHERE EXISTS (
    SELECT 1 FROM public.kv_store_37f42386 k
    WHERE k.key LIKE 'jaa\_card\_fee:%' AND k.key <> 'jaa_card_fee:' || upper(r->>'key')
      AND upper(coalesce(k.value->>'cardCode', '')) = upper(coalesce(r->>'cardCode', ''))
      AND left(coalesce(k.value->>'date', ''), 7) = left(coalesce(r->>'date', ''), 7)
      AND (k.value->>'amount') ~ '^[0-9]+(\.[0-9]+)?$'
      AND round((k.value->>'amount')::numeric, 2) = round((r->>'amount')::numeric, 2));
$$;
REVOKE ALL ON FUNCTION public.jaa_fee_twins(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.jaa_fee_twins(jsonb) TO service_role;

-- Undo jaa_rekey when the save after it failed.
CREATE OR REPLACE FUNCTION public.jaa_rekey_back(p_company text, p_key text) RETURNS void LANGUAGE sql
SECURITY DEFINER SET search_path = '' AS $$
  UPDATE fleet.jaa_txn_keys SET kind = 'unmatched', organization_id = NULL
  WHERE company_code = p_company AND txn_key = upper(p_key);
$$;

REVOKE ALL ON FUNCTION public.jaa_roam_company_codes() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.jaa_pull_ticket_state(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.jaa_rekey_back(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.jaa_roam_company_codes() TO service_role;
GRANT EXECUTE ON FUNCTION public.jaa_pull_ticket_state(text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.jaa_rekey_back(text, text) TO service_role;

NOTIFY pgrst, 'reload schema';

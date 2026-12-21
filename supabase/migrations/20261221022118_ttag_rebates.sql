-- T-Tag rebates belong to the fleet tag account, never to drivers, settlements or payouts.
-- No logbook INSERT here: Supabase records migration versions itself.

-- 1. Rebate rows. One fact per T-Tag rebate, de-duplicated by the shared tagrebate key. ----------------
CREATE TABLE IF NOT EXISTS toll.tag_rebates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  tag_account_id uuid NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  rebated_at timestamptz NOT NULL,
  week_key date NOT NULL,
  plaza_name text NOT NULL CHECK (char_length(btrim(plaza_name)) BETWEEN 1 AND 120),
  source text NOT NULL DEFAULT 'ttag_portal' CHECK (source IN ('ttag_portal', 'tag_statement')),
  source_ref text NOT NULL CHECK (char_length(btrim(source_ref)) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tag_rebates_organization_id_source_ref_key UNIQUE (organization_id, source_ref),
  CONSTRAINT tag_rebates_tag_account_id_fkey
    FOREIGN KEY (organization_id, tag_account_id)
    REFERENCES toll.tag_accounts (organization_id, id)
);

CREATE INDEX IF NOT EXISTS tag_rebates_org_week_idx
  ON toll.tag_rebates (organization_id, week_key);
CREATE INDEX IF NOT EXISTS tag_rebates_org_account_time_idx
  ON toll.tag_rebates (organization_id, tag_account_id, rebated_at);

REVOKE ALL ON TABLE toll.tag_rebates FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE toll.tag_rebates TO authenticated;
GRANT ALL ON TABLE toll.tag_rebates TO service_role;
ALTER TABLE toll.tag_rebates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tag_rebates_company_read ON toll.tag_rebates;
CREATE POLICY tag_rebates_company_read ON toll.tag_rebates
  FOR SELECT TO authenticated USING (organization_id = toll_read.current_company());

-- 2. Run summary counters. Top-ups stay real cash only; rebates have their own counters. -----------------
ALTER TABLE fleet.ttag_pull_runs
  ADD COLUMN IF NOT EXISTS rebates_new int NOT NULL DEFAULT 0 CHECK (rebates_new >= 0),
  ADD COLUMN IF NOT EXISTS rebates_duplicates int NOT NULL DEFAULT 0 CHECK (rebates_duplicates >= 0),
  ADD COLUMN IF NOT EXISTS rebates_minor bigint NOT NULL DEFAULT 0 CHECK (rebates_minor >= 0);

-- 3. Week tag-account roll inputs include fleet rebates. -------------------------------------------------
CREATE OR REPLACE FUNCTION public.toll_sys_tag_account_weeks(p_company uuid, p_from date, p_to date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  w date;
  v_tag jsonb;
  v_rebates bigint;
  v_out jsonb := '[]'::jsonb;
BEGIN
  IF extract(isodow FROM p_from) <> 1 OR extract(isodow FROM p_to) <> 1 THEN
    RAISE EXCEPTION 'week keys must be Mondays';
  END IF;
  IF p_to < p_from OR p_to - p_from > 7 * 60 THEN
    RAISE EXCEPTION 'week range must run forward and cover at most 60 weeks';
  END IF;
  w := p_from;
  WHILE w <= p_to LOOP
    v_tag := coalesce(toll_system.week_result(p_company, w) -> 'tagAccount',
                      toll_system.week_result_live(p_company, w) -> 'tagAccount');
    SELECT coalesce(sum(r.amount_minor), 0)::bigint INTO v_rebates
    FROM toll.tag_rebates r
    WHERE r.organization_id = p_company AND r.week_key = w;
    v_out := v_out || jsonb_build_object(
      'weekKey', w,
      'topUpsMinor', coalesce((v_tag ->> 'topUpsMinor')::bigint, 0),
      'rebatesMinor', v_rebates,
      'usageMinor', coalesce((v_tag ->> 'usageMinor')::bigint, 0));
    w := w + 7;
  END LOOP;
  RETURN v_out;
END;
$$;

REVOKE ALL ON FUNCTION public.toll_sys_tag_account_weeks(uuid, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.toll_sys_tag_account_weeks(uuid, date, date) TO service_role;

-- 4. Save a tag block with balance, Success top-ups and fleet rebates. -------------------------------------------------
CREATE OR REPLACE FUNCTION public.ttag_pull_save_block(
  p_ticket text,
  p_tag_number text,
  p_balance_minor bigint,
  p_balance_at timestamptz,
  p_topups jsonb,
  p_problems jsonb,
  p_rebates jsonb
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
  v_rebate_at timestamptz;
  v_rebate_amt bigint;
  v_rebate_new int := 0;
  v_rebate_dups int := 0;
  v_rebate_minor bigint := 0;
  v_inserted int := 0;
  v_account_id uuid;
  v_account_ref text;
  v_plaza text;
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
     OR jsonb_typeof(coalesce(p_rebates, '[]'::jsonb)) <> 'array'
     OR jsonb_typeof(coalesce(p_problems, '[]'::jsonb)) <> 'array'
     OR jsonb_array_length(coalesce(p_topups, '[]'::jsonb)) > 2000
     OR jsonb_array_length(coalesce(p_rebates, '[]'::jsonb)) > 2000
     OR jsonb_array_length(coalesce(p_problems, '[]'::jsonb)) > 4000 THEN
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

  FOR v_row IN SELECT value FROM jsonb_array_elements(coalesce(p_rebates, '[]'::jsonb)) LOOP
    IF jsonb_typeof(v_row) <> 'object'
       OR nullif(btrim(v_row ->> 'source_ref'), '') IS NULL
       OR nullif(btrim(v_row ->> 'rebated_at'), '') IS NULL
       OR nullif(btrim(v_row ->> 'amount_minor'), '') IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'code', 'BAD_REQUEST');
    END IF;
    BEGIN
      v_rebate_at := (v_row ->> 'rebated_at')::timestamptz;
      v_rebate_amt := (v_row ->> 'amount_minor')::bigint;
    EXCEPTION WHEN others THEN
      RETURN jsonb_build_object('ok', false, 'code', 'BAD_REQUEST');
    END;
    v_plaza := btrim(coalesce(v_row ->> 'plaza_name', ''));
    IF char_length(v_plaza) NOT BETWEEN 1 AND 120 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'BAD_REQUEST');
    END IF;
    IF v_rebate_at > now() THEN
      RETURN jsonb_build_object('ok', false, 'code', 'TIME_IN_FUTURE');
    END IF;
    IF v_rebate_amt < 1 OR v_rebate_amt > 100000 THEN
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

  IF jsonb_array_length(coalesce(p_rebates, '[]'::jsonb)) > 0 THEN
    v_account_ref := coalesce(nullif(regexp_replace(btrim(v_tag_number), '^0+', ''), ''), '0');
    INSERT INTO toll.tag_accounts (organization_id, provider, account_ref, vehicle_id)
    VALUES (v_company, 'transjam', v_account_ref, nullif(v_target ->> 'vehicleId', ''))
    ON CONFLICT (organization_id, provider, account_ref) DO UPDATE
      SET vehicle_id = coalesce(EXCLUDED.vehicle_id, toll.tag_accounts.vehicle_id)
    RETURNING id INTO v_account_id;

    FOR v_row IN SELECT value FROM jsonb_array_elements(coalesce(p_rebates, '[]'::jsonb)) LOOP
      v_rebate_at := (v_row ->> 'rebated_at')::timestamptz;
      v_rebate_amt := (v_row ->> 'amount_minor')::bigint;
      INSERT INTO toll.tag_rebates (
        organization_id, tag_account_id, amount_minor, rebated_at, week_key,
        plaza_name, source, source_ref
      ) VALUES (
        v_company, v_account_id, v_rebate_amt, v_rebate_at,
        ledger.jamaica_week_start(v_rebate_at), btrim(v_row ->> 'plaza_name'),
        'ttag_portal', btrim(v_row ->> 'source_ref')
      )
      ON CONFLICT (organization_id, source_ref) DO NOTHING;
      GET DIAGNOSTICS v_inserted = ROW_COUNT;
      IF v_inserted = 1 THEN
        v_rebate_new := v_rebate_new + 1;
        v_rebate_minor := v_rebate_minor + v_rebate_amt;
      ELSE
        v_rebate_dups := v_rebate_dups + 1;
      END IF;
    END LOOP;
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
    'rebatesNew', coalesce((v_cur ->> 'rebatesNew')::int, 0) + v_rebate_new,
    'rebatesDuplicate', coalesce((v_cur ->> 'rebatesDuplicate')::int, 0) + v_rebate_dups,
    'rebatesMinor', coalesce((v_cur ->> 'rebatesMinor')::bigint, 0) + v_rebate_minor,
    'duplicates', coalesce((v_cur ->> 'duplicates')::int, 0) + v_dups + v_rebate_dups,
    'block', true
  );
  v_tag_stats := jsonb_set(coalesce(v_run.tag_stats, '{}'::jsonb), ARRAY[v_tag_id], v_stats, true);

  UPDATE fleet.ttag_pull_runs SET
    status = 'reading',
    topups_new = topups_new + v_new,
    rebates_new = rebates_new + v_rebate_new,
    rebates_duplicates = rebates_duplicates + v_rebate_dups,
    rebates_minor = rebates_minor + v_rebate_minor,
    duplicates = duplicates + v_dups + v_rebate_dups,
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
    'topupsNew', v_new, 'rebatesNew', v_rebate_new, 'rebatesDuplicate', v_rebate_dups,
    'rebatesMinor', v_rebate_minor,
    'duplicates', v_dups + v_rebate_dups,
    'stop', v_stop
  ) || CASE WHEN v_stop THEN jsonb_build_object('stopReason', 'paused',
      'summary', toll_system.ttag_run_summary(v_run.id)) ELSE '{}'::jsonb END;
END;
$$;

-- Keep the old six-argument caller working while the extension moves to the new block shape.
CREATE OR REPLACE FUNCTION public.ttag_pull_save_block(
  p_ticket text,
  p_tag_number text,
  p_balance_minor bigint,
  p_balance_at timestamptz,
  p_topups jsonb,
  p_problems jsonb
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.ttag_pull_save_block(
    p_ticket, p_tag_number, p_balance_minor, p_balance_at, p_topups, p_problems, '[]'::jsonb
  );
$$;

REVOKE ALL ON FUNCTION public.ttag_pull_save_block(text, text, bigint, timestamptz, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ttag_pull_save_block(text, text, bigint, timestamptz, jsonb, jsonb, jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.ttag_pull_save_block(text, text, bigint, timestamptz, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ttag_pull_save_block(text, text, bigint, timestamptz, jsonb, jsonb) TO service_role;

-- 5. The Screen 5 summary, calculated from saved rows only. ---------------------------------------------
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
      'rebatesNew', coalesce((v_stats ->> 'rebatesNew')::int, 0),
      'rebatesDuplicate', coalesce((v_stats ->> 'rebatesDuplicate')::int, 0),
      'rebatesMinor', coalesce((v_stats ->> 'rebatesMinor')::bigint, 0),
      'duplicates', coalesce((v_stats ->> 'duplicates')::int, 0),
      'onAccount', CASE WHEN v_run.account_tags_seen THEN coalesce(v_present, false) ELSE true END
    ));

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
    'rebatesNew', v_run.rebates_new,
    'rebatesDuplicate', v_run.rebates_duplicates,
    'rebatesMinor', v_run.rebates_minor,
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

-- 6. Fleet toll cost: add rebate navigation to the week desk and reports. --------------------------------
CREATE OR REPLACE FUNCTION toll_system.week_desk_with_rebates(p_company uuid, p_week date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_desk jsonb;
  v_rebates bigint;
  v_fleet bigint;
  v_net_fleet bigint;
BEGIN
  v_desk := toll_system.week_desk(p_company, p_week);
  SELECT coalesce(sum(r.amount_minor), 0)::bigint INTO v_rebates
  FROM toll.tag_rebates r
  WHERE r.organization_id = p_company AND r.week_key = p_week;
  v_fleet := coalesce((v_desk -> 'result' -> 'bearers' ->> 'fleetMinor')::bigint, 0);
  v_net_fleet := greatest(0, v_fleet - v_rebates);
  v_desk := jsonb_set(coalesce(v_desk, '{}'::jsonb), '{rebatesMinor}', to_jsonb(v_rebates), true);
  v_desk := jsonb_set(v_desk, '{sumLine,rebatesMinor}', to_jsonb(v_rebates), true);
  v_desk := jsonb_set(v_desk, '{sumLine,fleetAfterRebatesMinor}', to_jsonb(v_net_fleet), true);
  v_desk := jsonb_set(v_desk, '{result,rebatesMinor}', to_jsonb(v_rebates), true);
  v_desk := jsonb_set(v_desk, '{result,bearers,rebatesMinor}', to_jsonb(v_rebates), true);
  v_desk := jsonb_set(v_desk, '{result,bearers,fleetAfterRebatesMinor}', to_jsonb(v_net_fleet), true);
  RETURN v_desk;
END;
$$;
REVOKE ALL ON FUNCTION toll_system.week_desk_with_rebates(uuid, date) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION toll_read.week_desk(p_week date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company uuid := toll_read.check_view();
BEGIN
  PERFORM toll_read.check_week(p_week);
  RETURN toll_system.week_desk_with_rebates(v_company, p_week);
END;
$$;
REVOKE ALL ON FUNCTION toll_read.week_desk(date) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION toll_read.week_desk(date) TO authenticated;

CREATE OR REPLACE FUNCTION public.toll_v2_week_desk(p_week date)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$ SELECT toll_read.week_desk(p_week); $$;
REVOKE ALL ON FUNCTION public.toll_v2_week_desk(date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.toll_v2_week_desk(date) TO authenticated;

-- Daily fleet rebates for Business Finance / Reports (database adds up; service role only).
CREATE OR REPLACE FUNCTION ledger.toll_fleet_rebates_by_day(p_org uuid, p_from date, p_to date)
RETURNS TABLE(day date, rebates_minor bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (r.rebated_at AT TIME ZONE 'America/Jamaica')::date AS day,
         coalesce(sum(r.amount_minor), 0)::bigint AS rebates_minor
  FROM toll.tag_rebates r
  WHERE r.organization_id = p_org
    AND (r.rebated_at AT TIME ZONE 'America/Jamaica')::date BETWEEN p_from AND p_to
  GROUP BY 1
  ORDER BY 1;
$$;
REVOKE ALL ON FUNCTION ledger.toll_fleet_rebates_by_day(uuid, date, date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION ledger.toll_fleet_rebates_by_day(uuid, date, date) TO service_role;

CREATE OR REPLACE FUNCTION public.ledger_toll_fleet_rebates_by_day(p_org uuid, p_from date, p_to date)
RETURNS TABLE(day date, rebates_minor bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$ SELECT * FROM ledger.toll_fleet_rebates_by_day(p_org, p_from, p_to); $$;
REVOKE ALL ON FUNCTION public.ledger_toll_fleet_rebates_by_day(uuid, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ledger_toll_fleet_rebates_by_day(uuid, date, date) TO service_role;

-- 7. Pull log shows the new rebate counters next to the existing ones. ----------------------------------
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
    SELECT 1 FROM fleet.ttag_pull_runs r ORDER BY r.started_at DESC, r.id DESC LIMIT 100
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
    'rebatesNew', p.rebates_new,
    'rebatesDuplicate', p.rebates_duplicates,
    'rebatesMinor', p.rebates_minor,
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

-- A pull that saved any fleet rebate used its quota just like saved tolls/top-ups.
CREATE OR REPLACE FUNCTION toll_system.ttag_rebates_keep_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(NEW.quota_refunded, false) AND NOT coalesce(OLD.quota_refunded, false)
     AND (coalesce(OLD.rebates_new, 0) > 0 OR coalesce(NEW.rebates_new, 0) > 0) THEN
    NEW.quota_refunded := false;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION toll_system.ttag_rebates_keep_quota() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS ttag_pull_runs_rebates_keep_quota ON fleet.ttag_pull_runs;
CREATE TRIGGER ttag_pull_runs_rebates_keep_quota
  BEFORE UPDATE OF quota_refunded ON fleet.ttag_pull_runs
  FOR EACH ROW EXECUTE FUNCTION toll_system.ttag_rebates_keep_quota();

NOTIFY pgrst, 'reload schema';

-- Pull from T-Tag: rolled-back API/database checks.
-- Run against the local Supabase test database only.

BEGIN;

INSERT INTO auth.users (id, email)
SELECT u.id, u.email
FROM (VALUES
  ('a1111111-1111-4111-8111-111111111111'::uuid, 'ttag-owner-a@example.test'),
  ('a2222222-2222-4222-8222-222222222222'::uuid, 'ttag-manager-a@example.test'),
  ('a3333333-3333-4333-8333-333333333333'::uuid, 'ttag-accountant-a@example.test'),
  ('a4444444-4444-4444-8444-444444444444'::uuid, 'ttag-viewer-a@example.test'),
  ('a5555555-5555-4555-8555-555555555555'::uuid, 'ttag-fleet-admin@example.test'),
  ('a6666666-6666-4666-8666-666666666666'::uuid, 'ttag-owner-b@example.test')
) AS u(id, email)
WHERE NOT EXISTS (SELECT 1 FROM auth.users x WHERE x.id = u.id);

DO $$
BEGIN
  IF to_regclass('fleet.ttag_pull_runs') IS NULL
     OR to_regclass('fleet.ttag_pull_days') IS NULL
     OR to_regclass('toll.ttag_pull_settings') IS NULL THEN
    RAISE EXCEPTION 'ttag_pull migration is not applied in this local database';
  END IF;
END;
$$;

DO $$
DECLARE
  v_owner       uuid := 'a1111111-1111-4111-8111-111111111111';
  v_mgr         uuid := 'a2222222-2222-4222-8222-222222222222';
  v_acct        uuid := 'a3333333-3333-4333-8333-333333333333';
  v_viewer      uuid := 'a4444444-4444-4444-8444-444444444444';
  v_fleet_admin uuid := 'a5555555-5555-4555-8555-555555555555';
  v_owner_b     uuid := 'a6666666-6666-4666-8666-666666666666';
  v_org_a       uuid := 'b1111111-1111-4111-8111-111111111101';
  v_org_b       uuid := 'b2222222-2222-4222-8222-222222222202';
  v_yesterday   date := ((now() AT TIME ZONE 'America/Jamaica')::date - 1);
  v_old_day     date := ((now() AT TIME ZONE 'America/Jamaica')::date - 40);
  v_ticket      text;
  v_ticket_b    text;
  v_ticket2     text;
  v_ticket3     text;
  v_ticket4     text;
  v_ticket5     text;
  v_ticket6     text;
  v_ticket7     text;
  v_run         uuid;
  v_run_b       uuid;
  v_run2        uuid;
  v_run3        uuid;
  v_run4        uuid;
  v_run5        uuid;
  v_run6        uuid;
  v_run7        uuid;
  v_start       jsonb;
  v_start_b     jsonb;
  v_res         jsonb;
  v_summary     jsonb;
  v_status      jsonb;
  v_role_mgr    uuid;
  v_role_acct   uuid;
  v_role_view   uuid;
  v_role_admin  uuid;
  v_rows        jsonb;
  v_topups      jsonb;
  v_rebates     jsonb;
  v_at          timestamptz;
  v_n           int;
  v_cnt_a       int;
  v_cnt_b       int;
  v_rebate_n    int;
  v_settings    jsonb;
BEGIN
  UPDATE auth.users
  SET raw_user_meta_data = jsonb_build_object('full_name', 'T-Tag Test Owner Profile')
  WHERE id = 'a1111111-1111-4111-8111-111111111111';

  INSERT INTO public.organizations (id, owner_id, name, slug, product_line, status)
  VALUES
    (v_org_a, v_owner, 'T-Tag Check Fleet A', 'ttag-check-a', 'fleet', 'active'),
    (v_org_b, v_owner_b, 'T-Tag Check Fleet B', 'ttag-check-b', 'fleet', 'active')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO platform.roles (name, display_name, description, level, product_key, is_system)
  VALUES
    ('fleet_manager', 'Fleet Manager', 'ttag test', 50, 'fleet', true),
    ('fleet_accountant', 'Fleet Accountant', 'ttag test', 40, 'fleet', true),
    ('fleet_viewer', 'Fleet Viewer', 'ttag test', 30, 'fleet', true),
    ('fleet_admin', 'Fleet Admin', 'ttag test staff role', 60, 'fleet', true)
  ON CONFLICT (name) DO NOTHING;
  SELECT id INTO v_role_mgr FROM platform.roles WHERE name = 'fleet_manager';
  SELECT id INTO v_role_acct FROM platform.roles WHERE name = 'fleet_accountant';
  SELECT id INTO v_role_view FROM platform.roles WHERE name = 'fleet_viewer';
  SELECT id INTO v_role_admin FROM platform.roles WHERE name = 'fleet_admin';

  INSERT INTO platform.user_roles (user_id, role_id, scope_type, scope_id, status, expires_at)
  VALUES
    (v_mgr, v_role_mgr, 'organization', v_org_a, 'active', NULL),
    (v_acct, v_role_acct, 'organization', v_org_a, 'active', NULL),
    (v_viewer, v_role_view, 'organization', v_org_a, 'active', NULL),
    (v_fleet_admin, v_role_admin, 'organization', v_org_a, 'active', NULL)
  ON CONFLICT DO NOTHING;

  PERFORM toll_system.setup_company(v_org_a);
  PERFORM toll_system.setup_company(v_org_b);

  INSERT INTO fleet.toll_tags (id, organization_id, tag_number, vehicle_id, legacy_kv_id, payload_json)
  VALUES
    ('ttag-check-tag-1', v_org_a::text, 'DEMO101', 'ttag-check-vehicle-1', 'ttag-check-legacy-1',
      '{"provider":"T-Tag","status":"Active","tagNumber":"DEMO101","name":"Demo Compact"}'),
    ('ttag-check-tag-2', v_org_a::text, 'DEMO102', 'ttag-check-vehicle-2', 'ttag-check-legacy-2',
      '{"provider":"T-Tag","status":"Active","tagNumber":"DEMO102","name":"Demo Wagon"}'),
    ('ttag-check-tag-3', v_org_a::text, 'RETIRED1', 'ttag-check-vehicle-3', 'ttag-check-legacy-3',
      '{"provider":"T-Tag","status":"Retired","tagNumber":"RETIRED1"}'),
    ('ttag-check-tag-b', v_org_b::text, 'ONLYB1', 'ttag-check-vehicle-b', 'ttag-check-legacy-b',
      '{"provider":"T-Tag","status":"Active","tagNumber":"ONLYB1"}')
  ON CONFLICT (id) DO NOTHING;

  CREATE OR REPLACE FUNCTION pg_temp._ttag_as(p_user uuid, p_org uuid) RETURNS void
  LANGUAGE plpgsql AS $as$
  BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object(
      'sub', p_user::text, 'role', 'authenticated',
      'app_metadata', json_build_object('organizationId', p_org::text)
    )::text, true);
    SET LOCAL ROLE authenticated;
  END;
  $as$;

  -- 1. Settings save: validation, per-day <= per-week <= per-month, audit-friendly read.
  v_settings := jsonb_build_object(
    'enabled', true, 'weeklyOpenDay', 1, 'weeklyOpenTime', '06:00',
    'minGapMinutes', 60, 'maxPerDay', 3, 'maxPerWeek', 10, 'maxPerMonth', 25,
    'maxPagesPerPull', 120, 'maxStartsPerHour', 10, 'maxRunning', 3,
    'minExtensionVersion', '1.0.0'
  );
  v_res := public.ttag_sys_pull_settings_save(v_settings, v_owner);
  IF (v_res ->> 'maxPerDay')::int <> 3 OR (v_res ->> 'enabled')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'settings read-back mismatch';
  END IF;
  BEGIN
    PERFORM public.ttag_sys_pull_settings_save(v_settings || '{"maxPerDay":11}'::jsonb, v_owner);
    RAISE EXCEPTION 'expected bad settings to be refused';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'BAD_REQUEST' THEN RAISE; END IF;
  END;

  -- 2. Start: only owner/manager, active T-Tag tags only, ticket bound to one run, one active per fleet.
  IF (public.ttag_pull_start(v_org_a, v_viewer, '1.0.0') ->> 'code') <> 'FORBIDDEN' THEN
    RAISE EXCEPTION 'viewer start should be forbidden';
  END IF;
  IF (public.ttag_pull_start(v_org_a, v_fleet_admin, '1.0.0') ->> 'code') <> 'FORBIDDEN' THEN
    RAISE EXCEPTION 'fleet_admin is staff, not a customer role';
  END IF;
  IF (public.ttag_pull_start(v_org_a, v_owner, '0.9.0') ->> 'code') <> 'EXTENSION_TOO_OLD' THEN
    RAISE EXCEPTION 'old extension version should be refused in the database';
  END IF;

  v_start := public.ttag_pull_start(v_org_a, v_owner, '1.0.0');
  IF NOT coalesce((v_start ->> 'ok')::boolean, false) THEN
    RAISE EXCEPTION 'owner start failed: %', v_start;
  END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(v_start -> 'tags')) <> 2 THEN
    RAISE EXCEPTION 'only two active T-Tag tags should be in the ticket';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_start -> 'tags') t
    WHERE t.value ->> 'tagNumber' IN ('RETIRED1', 'ONLYB1')
  ) THEN
    RAISE EXCEPTION 'retired or other-fleet tag leaked into ticket';
  END IF;
  IF (SELECT jsonb_array_length((t.value -> 'days'))) <> 30 FROM jsonb_array_elements(v_start -> 'tags') t LIMIT 1 THEN
    RAISE EXCEPTION 'first pull with no prior tolls should cover 30 days';
  END IF;
  v_ticket := v_start ->> 'ticket';
  v_run := (v_start ->> 'runId')::uuid;
  v_status := public.ttag_pull_status(v_org_a, v_owner);
  IF (v_status -> 'buttonState' ->> 'disabledReason') <> 'running'
     OR (v_status -> 'buttonState' ->> 'canPull')::boolean IS TRUE THEN
    RAISE EXCEPTION 'owner status should show a running pull: %', v_status -> 'buttonState';
  END IF;
  v_res := public.ttag_pull_start(v_org_a, v_mgr, '1.0.0');
  IF (v_res ->> 'code') <> 'PULL_RUNNING' THEN
    RAISE EXCEPTION 'second start should see one active pull per fleet: %', v_res;
  END IF;
  IF (v_res -> 'running' ->> 'startedBy') <> 'T-Tag Test Owner Profile'
     OR (v_status -> 'running' ->> 'startedBy') <> 'T-Tag Test Owner Profile'
     OR (v_status -> 'buttonState' -> 'running' ->> 'startedBy') <> 'T-Tag Test Owner Profile' THEN
    RAISE EXCEPTION 'running pull should show the profile display name: % / %', v_res, v_status;
  END IF;

  PERFORM public.ttag_sys_pull_settings_save(v_settings || '{"maxRunning":1}'::jsonb, v_owner);
  v_res := public.ttag_pull_start(v_org_b, v_owner_b, '1.0.0');
  IF (v_res ->> 'code') <> 'LIMIT' OR (v_res ->> 'reason') <> 'global_running' THEN
    RAISE EXCEPTION 'all-fleets running cap was not enforced: %', v_res;
  END IF;
  PERFORM public.ttag_sys_pull_settings_save(v_settings, v_owner);
  v_start_b := public.ttag_pull_start(v_org_b, v_owner_b, '1.0.0');
  IF NOT coalesce((v_start_b ->> 'ok')::boolean, false) THEN RAISE EXCEPTION 'org B start failed'; END IF;
  v_ticket_b := v_start_b ->> 'ticket';
  v_run_b := (v_start_b ->> 'runId')::uuid;

  -- 3. A tag/day outside the ticket is refused and writes nothing.
  v_res := public.ttag_pull_save_day(
    v_ticket_b, 'DEMO101', v_yesterday,
    '[]'::jsonb, 0, '[]'::jsonb
  );
  IF (v_res ->> 'code') <> 'TAG_OR_TICKET' AND (v_res ->> 'code') <> 'TAG_OR_DAY_NOT_IN_TICKET'
     AND (v_res ->> 'code') <> 'TAG_NOT_IN_TICKET' THEN
    RAISE EXCEPTION 'other-fleet ticket/tag should be refused: %', v_res;
  END IF;
  IF EXISTS (SELECT 1 FROM fleet.ttag_pull_days d WHERE d.toll_tag_id = 'ttag-check-tag-1') THEN
    RAISE EXCEPTION 'refused save wrote a finished day';
  END IF;
  v_res := public.ttag_pull_stop(v_run_b, v_owner_b);
  IF NOT coalesce((v_res ->> 'ok')::boolean, false) THEN RAISE EXCEPTION 'org B stop failed'; END IF;

  -- 4. Save one finished day through the import core. Repeat is a no-op; CSV with the same key adds nothing.
  v_at := (v_yesterday + time '08:15') AT TIME ZONE 'America/Jamaica';
  v_rows := jsonb_build_array(jsonb_build_object(
    'source_ref', 'tag:DEMO101|Sample Plaza One|1|' || to_char(v_yesterday, 'YYYY-MM-DD') || 'T08:15|39000#1',
    'occurred_at', to_char(v_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'amount_minor', 39000, 'plaza_id', 'plaza-check-one',
    'vehicle_id', 'ttag-check-vehicle-1', 'time_precision', 'minute'
  ));
  v_res := public.ttag_pull_note_page(v_ticket, 'tags');
  IF NOT coalesce((v_res ->> 'ok')::boolean, false) THEN RAISE EXCEPTION 'note tags page failed: %', v_res; END IF;
  v_res := public.ttag_pull_note_page(v_ticket, 'tags');
  IF NOT coalesce((v_res ->> 'duplicate')::boolean, false) THEN RAISE EXCEPTION 'same page key should not count twice'; END IF;
  v_res := public.ttag_pull_note_page(v_ticket, 'history-base');
  v_res := public.ttag_pull_note_page(v_ticket, 'history:DEMO101:' || to_char(v_yesterday, 'YYYY-MM-DD') || ':1');
  IF NOT coalesce((v_res ->> 'ok')::boolean, false) OR (v_res ->> 'pagesRead')::int <> 3 THEN
    RAISE EXCEPTION 'page progress should be 3 after three unique pages: %', v_res;
  END IF;
  v_res := public.ttag_pull_save_day(v_ticket, 'DEMO101', v_yesterday, v_rows, 1, '[]'::jsonb);
  IF NOT coalesce((v_res ->> 'ok')::boolean, false) THEN RAISE EXCEPTION 'save day failed: %', v_res; END IF;
  SELECT count(*) INTO v_n FROM toll.charges
  WHERE organization_id = v_org_a AND source = 'ttag_portal'
    AND source_ref = 'tag:DEMO101|Sample Plaza One|1|' || to_char(v_yesterday, 'YYYY-MM-DD') || 'T08:15|39000#1';
  IF v_n <> 1 THEN RAISE EXCEPTION 'T-Tag charge not written once'; END IF;
  SELECT count(*) INTO v_n FROM fleet.ttag_pull_days
  WHERE organization_id = v_org_a::text AND toll_tag_id = 'ttag-check-tag-1' AND day = v_yesterday AND run_id = v_run;
  IF v_n <> 1 THEN RAISE EXCEPTION 'finished day was not recorded'; END IF;
  SELECT tolls_new, pages_read INTO v_n, v_cnt_a FROM fleet.ttag_pull_runs WHERE id = v_run;
  IF v_n <> 1 OR v_cnt_a <> 3 THEN RAISE EXCEPTION 'run totals after save day wrong: %, %', v_n, v_cnt_a; END IF;

  v_res := public.ttag_pull_save_day(v_ticket, 'DEMO101', v_yesterday, v_rows, 1, '[]'::jsonb);
  IF NOT coalesce((v_res ->> 'replay')::boolean, false) THEN RAISE EXCEPTION 'same save should replay'; END IF;
  SELECT count(*) INTO v_n FROM toll.charges WHERE organization_id = v_org_a
    AND source_ref = 'tag:DEMO101|Sample Plaza One|1|' || to_char(v_yesterday, 'YYYY-MM-DD') || 'T08:15|39000#1';
  IF v_n <> 1 THEN RAISE EXCEPTION 'repeat save duplicated charge'; END IF;
  SELECT pages_read INTO v_cnt_a FROM fleet.ttag_pull_runs WHERE id = v_run;
  IF v_cnt_a <> 3 THEN RAISE EXCEPTION 'repeat save counted pages twice'; END IF;

  v_res := public.toll_sys_import(v_org_a, 'tag_statement', v_rows, 'ttag-check-csv-same-key', 'ttag_check');
  IF (v_res -> 'counts' ->> 'unchanged')::int <> 1 THEN
    RAISE EXCEPTION 'CSV upload with same source_ref should be unchanged: %', v_res;
  END IF;
  SELECT count(*) INTO v_n FROM toll.charges WHERE organization_id = v_org_a
    AND source_ref = 'tag:DEMO101|Sample Plaza One|1|' || to_char(v_yesterday, 'YYYY-MM-DD') || 'T08:15|39000#1';
  IF v_n <> 1 THEN RAISE EXCEPTION 'CSV after T-Tag added a duplicate charge'; END IF;

  -- Bad input: outside ticket, wrong day, out-of-range amount all write nothing.
  v_res := public.ttag_pull_save_day(v_ticket, 'DEMO101', v_old_day, '[]'::jsonb, 0, '[]'::jsonb);
  IF (v_res ->> 'code') <> 'TAG_OR_DAY_NOT_IN_TICKET' THEN
    RAISE EXCEPTION 'day outside ticket should be refused: %', v_res;
  END IF;
  v_res := public.ttag_pull_save_day(
    v_ticket, 'DEMO101', v_yesterday,
    jsonb_build_array((v_rows -> 0) || '{"amount_minor":50}'::jsonb), 1, '[]'::jsonb
  );
  IF (v_res ->> 'code') <> 'AMOUNT_OUT_OF_RANGE' THEN RAISE EXCEPTION 'amount range not enforced: %', v_res; END IF;
  v_res := public.ttag_pull_save_day(
    v_ticket, 'DEMO101', v_yesterday,
    jsonb_build_array((v_rows -> 0) || jsonb_build_object(
      'source_ref', 'tag:DEMO101|Sample Plaza One|1|bad|39000#1',
      'occurred_at', to_char(((v_yesterday + 1) + time '00:05') AT TIME ZONE 'America/Jamaica' AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    )), 1, '[]'::jsonb
  );
  IF (v_res ->> 'code') <> 'TIME_OUTSIDE_DAY' THEN RAISE EXCEPTION 'day boundary not enforced: %', v_res; END IF;

  -- 5. Balance snapshot + top-up. Balance is not a ledger movement; repeat is a no-op.
  v_topups := jsonb_build_array(jsonb_build_object(
    'source_ref', 'tagtopup:DEMO101|' || to_char(v_yesterday, 'YYYY-MM-DD') || 'T10:00|50000#1',
    'occurred_at', to_char(((v_yesterday + time '10:00') AT TIME ZONE 'America/Jamaica') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'topped_up_on', to_char(v_yesterday, 'YYYY-MM-DD'),
    'amount_minor', 50000, 'provider', 'transjam', 'account_ref', 'DEMO101',
    'vehicle_id', 'ttag-check-vehicle-1'
  ));
  v_rebates := jsonb_build_array(jsonb_build_object(
    'source_ref', 'tagrebate:DEMO101|' || to_char(v_yesterday, 'YYYY-MM-DD') || 'T13:45|3900#1',
    'rebated_at', to_char(((v_yesterday + time '13:45') AT TIME ZONE 'America/Jamaica') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'amount_minor', 3900,
    'plaza_name', 'Virtual plaza'
  ));
  SELECT count(*) INTO v_n FROM ledger.entries WHERE organization_id = v_org_a AND reference_type = 'toll';
  v_cnt_b := v_n;
  v_res := public.ttag_pull_note_page(v_ticket, 'topups:1');
  IF (v_res ->> 'pagesRead')::int <> 4 THEN RAISE EXCEPTION 'top-ups page should be page 4'; END IF;
  v_res := public.ttag_pull_save_block(
    v_ticket, 'DEMO101', 217900, now(), v_topups, '[]'::jsonb,
    jsonb_build_array((v_rebates -> 0) || '{"amount_minor":0}'::jsonb)
  );
  IF (v_res ->> 'code') <> 'AMOUNT_OUT_OF_RANGE' THEN RAISE EXCEPTION 'rebate amount range not enforced: %', v_res; END IF;
  v_res := public.ttag_pull_save_block(
    v_ticket, 'DEMO101', 217900, now(), v_topups, '[]'::jsonb,
    jsonb_build_array((v_rebates -> 0) || '{"rebated_at":"2999-01-01T00:00:00Z"}'::jsonb)
  );
  IF (v_res ->> 'code') <> 'TIME_IN_FUTURE' THEN RAISE EXCEPTION 'future rebate not refused: %', v_res; END IF;
  v_res := public.ttag_pull_save_block(
    v_ticket, 'DEMO101', 217900, now(), v_topups, '[]'::jsonb, v_rebates
  );
  IF NOT coalesce((v_res ->> 'ok')::boolean, false) THEN RAISE EXCEPTION 'save block failed: %', v_res; END IF;
  IF (v_res ->> 'rebatesNew')::int <> 1 OR (v_res ->> 'rebatesDuplicate')::int <> 0
     OR (v_res ->> 'rebatesMinor')::bigint <> 3900 THEN
    RAISE EXCEPTION 'save block rebate counts wrong: %', v_res;
  END IF;
  IF (SELECT (payload_json ->> 'providerBalance')::numeric FROM fleet.toll_tags WHERE id = 'ttag-check-tag-1') <> 2179 THEN
    RAISE EXCEPTION 'provider balance was not saved in the existing payload';
  END IF;
  IF (SELECT payload_json ->> 'providerBalanceDate' FROM fleet.toll_tags WHERE id = 'ttag-check-tag-1') IS NULL THEN
    RAISE EXCEPTION 'provider balance date was not saved';
  END IF;
  SELECT count(*) INTO v_n FROM toll.tag_topups WHERE organization_id = v_org_a AND source_ref LIKE 'tagtopup:DEMO101|' || to_char(v_yesterday, 'YYYY-MM-DD') || 'T10:00|50000#%';
  IF v_n <> 1 THEN RAISE EXCEPTION 'topup not written once'; END IF;
  SELECT count(*) INTO v_n FROM toll.tag_rebates r
  WHERE r.organization_id = v_org_a
    AND r.source_ref = 'tagrebate:DEMO101|' || to_char(v_yesterday, 'YYYY-MM-DD') || 'T13:45|3900#1'
    AND r.amount_minor = 3900
    AND r.week_key = ledger.jamaica_week_start(r.rebated_at)
    AND r.plaza_name = 'Virtual plaza';
  IF v_n <> 1 THEN RAISE EXCEPTION 'rebate not written once with the Jamaica week key'; END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(public.toll_sys_tag_account_weeks(
      v_org_a, ledger.jamaica_week_start(((v_yesterday + time '13:45') AT TIME ZONE 'America/Jamaica')),
      ledger.jamaica_week_start(((v_yesterday + time '13:45') AT TIME ZONE 'America/Jamaica'))
    )) w WHERE (w ->> 'rebatesMinor')::bigint = 3900
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'tag account weeks must include the fleet rebate';
  END IF;
  IF (SELECT coalesce(sum(rebates_minor), 0)
      FROM public.ledger_toll_fleet_rebates_by_day(v_org_a, v_yesterday, v_yesterday)) <> 3900 THEN
    RAISE EXCEPTION 'daily fleet rebate read must add up to 3900';
  END IF;
  -- The old six-argument signature still works and replays the already-finished block.
  v_res := public.ttag_pull_save_block(v_ticket, 'DEMO101', 217900, now(), v_topups, '[]'::jsonb);
  IF NOT coalesce((v_res ->> 'replay')::boolean, false) THEN RAISE EXCEPTION 'same block should replay'; END IF;

  -- 6. Done is refused until every on-account target's days and block are saved.
  v_summary := jsonb_build_array(
    jsonb_build_object('tagNumber', 'DEMO101', 'name', 'Demo Compact'),
    jsonb_build_object('tagNumber', 'DEMO102', 'name', 'Demo Wagon'),
    jsonb_build_object('tagNumber', 'EXTRA303', 'name', 'Demo Extra')
  );
  v_res := public.ttag_pull_finish(v_ticket, 'done', NULL, v_summary);
  IF (v_res ->> 'code') <> 'NOT_FINISHED' THEN RAISE EXCEPTION 'done should require all days and blocks: %', v_res; END IF;
  IF (SELECT status FROM fleet.ttag_pull_runs WHERE id = v_run) <> 'reading' THEN
    RAISE EXCEPTION 'failed done check changed the active run';
  END IF;

  v_res := public.ttag_pull_finish(v_ticket, 'stopped', 'cancelled', v_summary);
  IF NOT coalesce((v_res ->> 'ok')::boolean, false) THEN RAISE EXCEPTION 'stop finish failed: %', v_res; END IF;
  v_summary := v_res -> 'summary';
  IF (v_summary -> 'accountOnly') @> '[{"tagNumber":"EXTRA303"}]' IS NOT TRUE THEN
    RAISE EXCEPTION 'extra account tag missing from summary: %', v_summary;
  END IF;
  IF (v_summary -> 'inRoamMissing') <> '[]'::jsonb THEN
    RAISE EXCEPTION 'all Roam tags were on the account; missing list should be empty';
  END IF;
  IF jsonb_array_length(v_summary -> 'unfinishedDays') <> 2
     OR v_summary -> 'unfinishedDays' -> 1 ->> 'tagNumber' <> 'DEMO102'
     OR jsonb_array_length(v_summary -> 'unfinishedDays' -> 0 -> 'days') <> 29
     OR jsonb_array_length(v_summary -> 'unfinishedDays' -> 1 -> 'days') <> 30 THEN
    RAISE EXCEPTION 'unfinished day list wrong: %', v_summary -> 'unfinishedDays';
  END IF;
  IF (v_summary -> 'tags' -> 0 ->> 'tollsNew')::int <> 1
     OR (v_summary -> 'tags' -> 0 ->> 'topupsNew')::int <> 1 THEN
    RAISE EXCEPTION 'per-tag run counts wrong: %', v_summary -> 'tags';
  END IF;
  IF (v_summary ->> 'rebatesNew')::int <> 1
     OR (v_summary ->> 'rebatesDuplicate')::int <> 0
     OR (v_summary ->> 'rebatesMinor')::bigint <> 3900
     OR (v_summary -> 'tags' -> 0 ->> 'rebatesNew')::int <> 1
     OR (v_summary -> 'tags' -> 0 ->> 'rebatesMinor')::bigint <> 3900 THEN
    RAISE EXCEPTION 'run summary rebate counts wrong: %', v_summary;
  END IF;
  IF (v_summary ->> 'quotaRefunded')::boolean IS TRUE THEN
    RAISE EXCEPTION 'cancel must count as used, never refunded';
  END IF;
  v_res := public.ttag_pull_finish(v_ticket, 'done', NULL, NULL);
  IF NOT coalesce((v_res ->> 'replay')::boolean, false) THEN RAISE EXCEPTION 'finish replay should be idempotent'; END IF;

  -- 7. Status: read for all four customer roles, never fleet_admin/driver, other fleet isolated.
  v_status := public.ttag_pull_status(v_org_a, v_viewer);
  IF NOT coalesce((v_status ->> 'ok')::boolean, false) OR jsonb_array_length(v_status -> 'tags') <> 2 THEN
    RAISE EXCEPTION 'viewer status wrong: %', v_status;
  END IF;
  IF (v_status -> 'buttonState' ->> 'hidden')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'viewer must not see a Pull button';
  END IF;
  IF (public.ttag_pull_status(v_org_a, v_fleet_admin) ->> 'code') <> 'FORBIDDEN' THEN
    RAISE EXCEPTION 'fleet_admin must not have customer read access';
  END IF;
  v_status := public.ttag_pull_status(v_org_a, v_mgr);
  IF (v_status -> 'buttonState' ->> 'disabledReason') <> 'gap' AND
     (v_status -> 'buttonState' ->> 'disabledReason') <> 'limit' AND
     (v_status -> 'buttonState' ->> 'disabledReason') <> 'paused' THEN
    -- It may be allowed now if the test ran after the gap; either is valid here.
    IF (v_status -> 'buttonState' ->> 'canPull')::boolean IS NOT TRUE THEN
      RAISE EXCEPTION 'manager status has no usable button state: %', v_status -> 'buttonState';
    END IF;
  END IF;

  -- 8. A clean T-Tag failure gives back day/week/month once per fleet per Jamaica day; gap still counts.
  UPDATE fleet.ttag_pull_runs SET started_at = now() - interval '2 hours', finished_at = now() - interval '2 hours'
  WHERE id = v_run;
  v_start := public.ttag_pull_start(v_org_a, v_owner, '1.0.0');
  IF NOT coalesce((v_start ->> 'ok')::boolean, false) THEN RAISE EXCEPTION 'start after shift failed: %', v_start; END IF;
  v_ticket2 := v_start ->> 'ticket';
  v_run2 := (v_start ->> 'runId')::uuid;
  v_res := public.ttag_pull_finish(v_ticket2, 'failed', 'site_changed', NULL);
  IF NOT coalesce((v_res -> 'summary' ->> 'quotaRefunded')::boolean, false) THEN
    RAISE EXCEPTION 'first clean failure should refund quota: %', v_res;
  END IF;
  v_res := public.ttag_pull_start(v_org_a, v_owner, '1.0.0');
  IF (v_res ->> 'code') <> 'LIMIT' OR (v_res ->> 'reason') <> 'gap' THEN
    RAISE EXCEPTION 'gap must still count after refund: %', v_res;
  END IF;
  UPDATE fleet.ttag_pull_runs SET started_at = now() - interval '2 hours', finished_at = now() - interval '2 hours'
  WHERE id = v_run2;
  v_start := public.ttag_pull_start(v_org_a, v_owner, '1.0.0');
  IF NOT coalesce((v_start ->> 'ok')::boolean, false) THEN RAISE EXCEPTION 'third start failed: %', v_start; END IF;
  v_ticket3 := v_start ->> 'ticket';
  v_run3 := (v_start ->> 'runId')::uuid;
  v_res := public.ttag_pull_finish(v_ticket3, 'failed', 'site_down', NULL);
  IF (v_res -> 'summary' ->> 'quotaRefunded')::boolean IS TRUE THEN
    RAISE EXCEPTION 'second clean failure the same day must not refund again: %', v_res;
  END IF;

  -- 9. Waiting 10 minutes ends as sign_in_timeout and can refund on a fresh Jamaica day.
  UPDATE fleet.ttag_pull_runs SET started_at = now() - interval '2 hours', finished_at = now() - interval '2 hours'
  WHERE id = v_run3;
  v_start := public.ttag_pull_start(v_org_a, v_owner, '1.0.0');
  IF NOT coalesce((v_start ->> 'ok')::boolean, false) THEN RAISE EXCEPTION 'timeout start failed: %', v_start; END IF;
  v_ticket4 := v_start ->> 'ticket';
  v_run4 := (v_start ->> 'runId')::uuid;
  UPDATE fleet.ttag_pull_runs
  SET started_at = now() - interval '2 days', last_activity_at = now() - interval '2 days'
  WHERE id = v_run4;
  v_res := public.ttag_pull_ticket_state(v_ticket4);
  IF (v_res ->> 'status') <> 'failed' OR (v_res ->> 'stopReason') <> 'sign_in_timeout' THEN
    RAISE EXCEPTION 'waiting sign-in did not time out cleanly: %', v_res;
  END IF;
  IF (SELECT quota_refunded FROM fleet.ttag_pull_runs WHERE id = v_run4) IS NOT TRUE THEN
    RAISE EXCEPTION 'sign-in timeout on a fresh day should refund quota';
  END IF;

  -- 10. Expired ticket is refused and closes the run; other fleet ticket cannot read this fleet's context.
  UPDATE fleet.ttag_pull_runs SET started_at = now() - interval '2 hours', finished_at = now() - interval '2 hours'
  WHERE id = v_run4;
  UPDATE fleet.ttag_pull_runs SET started_at = now() - interval '2 hours', finished_at = now() - interval '2 hours'
  WHERE id = v_run_b;
  v_start := public.ttag_pull_start(v_org_b, v_owner_b, '1.0.0');
  IF NOT coalesce((v_start ->> 'ok')::boolean, false) THEN RAISE EXCEPTION 'org B new start failed: %', v_start; END IF;
  v_ticket5 := v_start ->> 'ticket';
  v_run5 := (v_start ->> 'runId')::uuid;
  UPDATE fleet.ttag_pull_runs SET ticket_expires_at = now() - interval '1 minute' WHERE id = v_run5;
  v_res := public.ttag_pull_save_day(v_ticket5, 'ONLYB1', v_yesterday, '[]'::jsonb, 0, '[]'::jsonb);
  IF (v_res ->> 'code') <> 'TICKET_EXPIRED' THEN RAISE EXCEPTION 'expired ticket was not refused: %', v_res; END IF;
  IF (SELECT status FROM fleet.ttag_pull_runs WHERE id = v_run5) <> 'stopped'
     OR (SELECT stop_reason FROM fleet.ttag_pull_runs WHERE id = v_run5) <> 'ticket_expired' THEN
    RAISE EXCEPTION 'expired ticket did not close the run with ticket_expired';
  END IF;
  IF (public.ttag_pull_ticket_context(v_ticket_b, 'DEMO101') ->> 'ok')::boolean IS TRUE THEN
    RAISE EXCEPTION 'old/other-fleet ticket context should not resolve';
  END IF;

  -- 10b. Page progress is per page and idempotent; the next page over the cap stops as page_cap.
  UPDATE fleet.ttag_pull_runs SET started_at = now() - interval '2 hours', finished_at = now() - interval '2 hours'
  WHERE id = v_run5;
  PERFORM public.ttag_sys_pull_settings_save(v_settings || '{"maxPagesPerPull":1}'::jsonb, v_owner);
  v_start := public.ttag_pull_start(v_org_b, v_owner_b, '1.0.0');
  IF NOT coalesce((v_start ->> 'ok')::boolean, false) THEN RAISE EXCEPTION 'page-cap start failed: %', v_start; END IF;
  v_ticket6 := v_start ->> 'ticket';
  v_run6 := (v_start ->> 'runId')::uuid;
  v_res := public.ttag_pull_note_page(v_ticket6, 'tags');
  IF NOT coalesce((v_res ->> 'ok')::boolean, false) OR (v_res ->> 'pagesRead')::int <> 1 THEN
    RAISE EXCEPTION 'first page progress wrong: %', v_res;
  END IF;
  v_res := public.ttag_pull_note_page(v_ticket6, 'history-base');
  IF (v_res ->> 'code') <> 'PAGE_CAP' THEN RAISE EXCEPTION 'page 2 should hit cap: %', v_res; END IF;
  IF (SELECT status FROM fleet.ttag_pull_runs WHERE id = v_run6) <> 'stopped'
     OR (SELECT stop_reason FROM fleet.ttag_pull_runs WHERE id = v_run6) <> 'page_cap'
     OR (SELECT pages_read FROM fleet.ttag_pull_runs WHERE id = v_run6) <> 1 THEN
    RAISE EXCEPTION 'page cap did not close the run and keep the recorded page';
  END IF;
  PERFORM public.ttag_sys_pull_settings_save(v_settings, v_owner);

  -- 10c. A reading run idle for 15 minutes closes with idle_timeout.
  UPDATE fleet.ttag_pull_runs SET started_at = now() - interval '2 hours', finished_at = now() - interval '2 hours'
  WHERE id = v_run6;
  PERFORM public.ttag_sys_pull_settings_save(
    v_settings || '{"maxPerDay":9,"maxPerWeek":10,"maxPerMonth":25}'::jsonb, v_owner
  );
  v_start := public.ttag_pull_start(v_org_b, v_owner_b, '1.0.0');
  IF NOT coalesce((v_start ->> 'ok')::boolean, false) THEN RAISE EXCEPTION 'idle start failed: %', v_start; END IF;
  PERFORM public.ttag_sys_pull_settings_save(v_settings, v_owner);
  v_ticket7 := v_start ->> 'ticket';
  v_run7 := (v_start ->> 'runId')::uuid;
  v_res := public.ttag_pull_note_page(v_ticket7, 'tags');
  IF NOT coalesce((v_res ->> 'ok')::boolean, false) THEN RAISE EXCEPTION 'idle note failed: %', v_res; END IF;
  UPDATE fleet.ttag_pull_runs SET last_activity_at = now() - interval '16 minutes' WHERE id = v_run7;
  v_res := public.ttag_pull_ticket_state(v_ticket7);
  IF (v_res ->> 'active')::boolean IS NOT FALSE OR (v_res ->> 'stopReason') <> 'idle_timeout' THEN
    RAISE EXCEPTION 'idle run did not close with idle_timeout: %', v_res;
  END IF;
  IF (SELECT pages_read FROM fleet.ttag_pull_runs WHERE id = v_run7) <> 1 THEN
    RAISE EXCEPTION 'idle run lost its recorded page';
  END IF;

  -- 11. Paged pull log (both cursor parts required, bounded limit, fleet + who + result).
  v_res := public.ttag_sys_pull_log(NULL, NULL, 2);
  IF jsonb_array_length(v_res -> 'items') <> 2 OR v_res -> 'nextCursor' IS NULL THEN
    RAISE EXCEPTION 'pull log first page wrong: %', v_res;
  END IF;
  IF v_res ->> 'total' IS NULL
     OR (v_res ->> 'total')::int <> (
       SELECT count(*) FROM (
         SELECT 1 FROM fleet.ttag_pull_runs r ORDER BY r.started_at DESC, r.id DESC LIMIT 100
       ) recent
     ) THEN
    RAISE EXCEPTION 'pull log total should be the number of runs among the last 100: %', v_res;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(public.ttag_sys_pull_log(NULL, NULL, 100) -> 'items') x
    WHERE x ->> 'fleetId' = v_org_a::text
      AND x ->> 'startedBy' = 'T-Tag Test Owner Profile'
  ) THEN
    RAISE EXCEPTION 'pull log should show the profile display name';
  END IF;
  IF (v_res -> 'items' -> 0 ->> 'fleetId') IS NULL OR (v_res -> 'items' -> 0 ->> 'startedBy') IS NULL
     OR (v_res -> 'items' -> 0 ->> 'result') IS NULL THEN
    RAISE EXCEPTION 'pull log missing fleet/who/result columns: %', v_res;
  END IF;
  BEGIN
    PERFORM public.ttag_sys_pull_log(NULL, NULL, 101);
    RAISE EXCEPTION 'expected limit 101 to be refused';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'BAD_REQUEST' THEN RAISE; END IF;
  END;

  -- 12. Access walls: authenticated can read its own rows via RLS but cannot write or call the RPCs.
  IF has_table_privilege('authenticated', 'fleet.ttag_pull_runs', 'INSERT')
      OR has_table_privilege('authenticated', 'fleet.ttag_pull_runs', 'UPDATE')
      OR has_table_privilege('authenticated', 'fleet.ttag_pull_days', 'INSERT')
      OR has_table_privilege('authenticated', 'toll.tag_rebates', 'INSERT')
      OR has_table_privilege('authenticated', 'toll.ttag_pull_settings', 'SELECT') THEN
    RAISE EXCEPTION 'authenticated must not have direct write/settings privileges';
  END IF;
  IF has_function_privilege('authenticated', 'public.ttag_pull_start(uuid,uuid,text)', 'EXECUTE')
      OR has_function_privilege('authenticated', 'public.ttag_pull_save_day(text,text,date,jsonb,int,jsonb)', 'EXECUTE')
      OR has_function_privilege('authenticated', 'public.ttag_pull_save_block(text,text,bigint,timestamptz,jsonb,jsonb,jsonb)', 'EXECUTE')
      OR has_function_privilege('authenticated', 'public.ttag_pull_note_page(text,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.ttag_sys_pull_settings_save(jsonb,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not call the service-only T-Tag RPCs';
  END IF;

  PERFORM pg_temp._ttag_as(v_owner, v_org_a);
  SELECT count(*) INTO v_cnt_a FROM fleet.ttag_pull_runs;
  SELECT count(*) INTO v_n FROM fleet.ttag_pull_runs WHERE organization_id = v_org_b::text;
  SELECT count(*) INTO v_rebate_n FROM toll.tag_rebates;
  RESET ROLE;
  IF v_n <> 0 THEN RAISE EXCEPTION 'owner A can read org B runs through RLS'; END IF;
  SELECT count(*) INTO v_cnt_b FROM fleet.ttag_pull_runs WHERE organization_id = v_org_a::text;
  IF v_cnt_a <> v_cnt_b THEN RAISE EXCEPTION 'owner A should see every run in own fleet'; END IF;
  IF v_rebate_n <> 1 THEN RAISE EXCEPTION 'owner A should see own fleet rebates through RLS'; END IF;
  PERFORM pg_temp._ttag_as(v_owner_b, v_org_b);
  SELECT count(*) INTO v_cnt_a FROM toll.tag_rebates WHERE organization_id = v_org_a;
  RESET ROLE;
  IF v_cnt_a <> 0 THEN RAISE EXCEPTION 'owner B can read org A rebates through RLS'; END IF;

  PERFORM pg_temp._ttag_as(v_viewer, v_org_a);
  SELECT count(*) INTO v_cnt_a FROM fleet.ttag_pull_runs;
  RESET ROLE;
  IF v_cnt_a <> v_cnt_b THEN RAISE EXCEPTION 'viewer A should see own fleet runs'; END IF;

  PERFORM pg_temp._ttag_as(v_fleet_admin, v_org_a);
  SELECT count(*) INTO v_cnt_a FROM fleet.ttag_pull_runs;
  RESET ROLE;
  IF v_cnt_a <> 0 THEN RAISE EXCEPTION 'fleet_admin is staff and must see no customer runs through customer RLS'; END IF;

  PERFORM pg_temp._ttag_as(v_owner_b, v_org_b);
  SELECT count(*) INTO v_cnt_a FROM fleet.ttag_pull_runs WHERE organization_id = v_org_a::text;
  RESET ROLE;
  IF v_cnt_a <> 0 THEN RAISE EXCEPTION 'owner B can read org A runs through RLS'; END IF;

  RAISE NOTICE 'ttag_pull_checks passed: % runs in fleet A, % in fleet B',
    (SELECT count(*) FROM fleet.ttag_pull_runs WHERE organization_id = v_org_a::text),
    (SELECT count(*) FROM fleet.ttag_pull_runs WHERE organization_id = v_org_b::text);
END;
$$;

ROLLBACK;

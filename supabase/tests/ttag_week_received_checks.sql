-- A fully pulled T-Tag week counts as received (20261224142950_ttag_week_received.sql). Rolls back.
-- Runs on the local test copy (uses its fleet owner and company for the real pull at the end).
BEGIN;
CREATE FUNCTION pg_temp.must(p_ok boolean, p_what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'T-Tag week check failed: %', p_what; END IF; RAISE NOTICE 'ok: %', p_what; END $$;
-- Monday, three full weeks ago.
CREATE FUNCTION pg_temp.wk(p_n int DEFAULT 0) RETURNS date LANGUAGE sql AS $$
  SELECT date_trunc('week', (now() AT TIME ZONE 'America/Jamaica'))::date - 21 + 7 * p_n $$;
CREATE FUNCTION pg_temp.org(p_n int) RETURNS text LANGUAGE sql AS $$ SELECT 'dddd0000-0000-4000-8000-0000000000' || lpad(p_n::text, 2, '0') $$;
CREATE FUNCTION pg_temp.tag(p_org text, p_id text, p_provider text DEFAULT 'T-Tag', p_status text DEFAULT 'Active', p_created timestamptz DEFAULT '2026-01-01', p_car text DEFAULT 'tw-car') RETURNS void LANGUAGE sql AS $$
  INSERT INTO fleet.toll_tags (id, organization_id, tag_number, legacy_kv_id, payload_json, created_at)
  VALUES (p_id, p_org, p_id, 'toll_tag:' || p_id, jsonb_build_object('provider', p_provider, 'status', p_status, 'tagNumber', p_id, 'assignedVehicleId', p_car), p_created) $$;
CREATE FUNCTION pg_temp.in_car(p_org text, p_tag text, p_from date, p_to date) RETURNS void LANGUAGE sql AS $$
  INSERT INTO fleet.toll_tag_assignments (organization_id, tag_id, vehicle_id, assigned_at, unassigned_at)
  VALUES (p_org, p_tag, 'tw-car', p_from::timestamp AT TIME ZONE 'America/Jamaica', p_to::timestamp AT TIME ZONE 'America/Jamaica') $$;
-- One pull that reads `p_days` days from `p_from` for the tag, then ends with `p_status`.
CREATE FUNCTION pg_temp.pull(p_org text, p_tag text, p_from date, p_days int, p_block boolean DEFAULT true, p_status text DEFAULT 'done', p_started timestamptz DEFAULT now()) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v uuid := gen_random_uuid();
BEGIN
  INSERT INTO fleet.ttag_pull_runs (id, organization_id, started_by, started_at, status, extension_version, ticket_hash, ticket_expires_at, tag_stats)
  VALUES (v, p_org, 'a7e50001-0000-4000-8000-000000000001', p_started, 'reading', '1.0.0', v::text, now() + interval '1 hour', jsonb_build_object(p_tag, jsonb_build_object('block', p_block)));
  INSERT INTO fleet.ttag_pull_days (organization_id, toll_tag_id, day, run_id, rows_seen)
  SELECT p_org, p_tag, p_from + g, v, 0 FROM generate_series(0, p_days - 1) g ON CONFLICT (toll_tag_id, day) DO NOTHING;
  UPDATE fleet.ttag_pull_runs SET status = p_status, stop_reason = CASE WHEN p_status = 'stopped' THEN 'cancelled' END, finished_at = now() WHERE id = v;
END $$;
CREATE FUNCTION pg_temp.st(p_org text, p_source text, p_week date) RETURNS text LANGUAGE sql AS $$
  SELECT public.compute_source_coverage(p_org, 'rideshare', p_source, p_week) ->> 'week' $$;
CREATE FUNCTION pg_temp.queued(p_org text) RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM pgmq.q_recon_recompute WHERE message ->> 'organizationId' = p_org AND message ->> 'unitKind' = 'week_desk' $$;

-- 1. A full week.
SELECT pg_temp.tag(pg_temp.org(1), 'tw-1');
INSERT INTO recon.week_runs (organization_id, service_line, week_key, state, main_line) VALUES (pg_temp.org(1), 'rideshare', pg_temp.wk(), 'collecting', 'rideshare');
SELECT pg_temp.must(pg_temp.st(pg_temp.org(1), 'toll_usage', pg_temp.wk()) = 'missing', '1a before any pull both are missing');
SELECT pg_temp.pull(pg_temp.org(1), 'tw-1', pg_temp.wk(), 7);
SELECT pg_temp.must(pg_temp.st(pg_temp.org(1), 'toll_usage', pg_temp.wk()) = 'covered' AND pg_temp.st(pg_temp.org(1), 'toll_topup', pg_temp.wk()) = 'covered', '1b seven days pulled: both received');
SELECT pg_temp.must(pg_temp.st(pg_temp.org(1), 'toll_usage', pg_temp.wk(1)) = 'missing', '1c the next week is not');
SELECT pg_temp.must(pg_temp.queued(pg_temp.org(1)) = 1, '1d the week is asked to work itself out once');
SELECT pg_temp.pull(pg_temp.org(1), 'tw-1', pg_temp.wk(), 7);
SELECT pg_temp.must((SELECT count(*) FROM fleet.import_batches WHERE organization_id = pg_temp.org(1)) = 2 AND pg_temp.queued(pg_temp.org(1)) = 1, '1e pulling again with nothing new changes nothing');

-- 2. Six days, then the seventh in a later pull.
SELECT pg_temp.tag(pg_temp.org(2), 'tw-2');
SELECT pg_temp.pull(pg_temp.org(2), 'tw-2', pg_temp.wk(), 6);
SELECT pg_temp.must(pg_temp.st(pg_temp.org(2), 'toll_usage', pg_temp.wk()) = 'missing' AND pg_temp.st(pg_temp.org(2), 'toll_topup', pg_temp.wk()) = 'missing', '2a six of seven days: still missing');
SELECT pg_temp.pull(pg_temp.org(2), 'tw-2', pg_temp.wk() + 6, 1);
SELECT pg_temp.must(pg_temp.st(pg_temp.org(2), 'toll_usage', pg_temp.wk()) = 'covered', '2b the last day arrives in a second pull: received');

-- 3. Two tags, one not fully pulled.
SELECT pg_temp.tag(pg_temp.org(3), 'tw-3a'), pg_temp.tag(pg_temp.org(3), 'tw-3b');
SELECT pg_temp.pull(pg_temp.org(3), 'tw-3a', pg_temp.wk(), 7);
SELECT pg_temp.must(pg_temp.st(pg_temp.org(3), 'toll_usage', pg_temp.wk()) = 'missing', '3a a second active tag not pulled: missing');
SELECT pg_temp.pull(pg_temp.org(3), 'tw-3b', pg_temp.wk(), 7);
SELECT pg_temp.must(pg_temp.st(pg_temp.org(3), 'toll_usage', pg_temp.wk()) = 'covered' AND pg_temp.st(pg_temp.org(3), 'toll_topup', pg_temp.wk()) = 'covered', '3b both tags pulled: received');

-- 4. Which tags count.
SELECT pg_temp.tag(pg_temp.org(4), 'tw-4a'), pg_temp.tag(pg_temp.org(4), 'tw-4b', 'T-Tag', 'Inactive'), pg_temp.tag(pg_temp.org(4), 'tw-4c', 'T-Tag', 'Active', now());
SELECT pg_temp.pull(pg_temp.org(4), 'tw-4a', pg_temp.wk(), 7);
SELECT pg_temp.must(pg_temp.st(pg_temp.org(4), 'toll_usage', pg_temp.wk()) = 'covered', '4a an inactive tag and one added after the week do not hold it up');
SELECT pg_temp.tag(pg_temp.org(5), 'tw-5a'), pg_temp.tag(pg_temp.org(5), 'tw-5b', 'Other Company');
SELECT pg_temp.pull(pg_temp.org(5), 'tw-5a', pg_temp.wk(), 7);
SELECT pg_temp.must(pg_temp.st(pg_temp.org(5), 'toll_usage', pg_temp.wk()) = 'missing', '4b an active tag from another company still needs its file');

-- 5. Top-ups need their own read, after the week ended.
SELECT pg_temp.tag(pg_temp.org(6), 'tw-6');
SELECT pg_temp.pull(pg_temp.org(6), 'tw-6', pg_temp.wk(), 7, false, 'stopped');
SELECT pg_temp.must(pg_temp.st(pg_temp.org(6), 'toll_usage', pg_temp.wk()) = 'covered' AND pg_temp.st(pg_temp.org(6), 'toll_topup', pg_temp.wk()) = 'missing', '5a stopped before the top-ups were read: tolls received, top-ups missing');
SELECT pg_temp.pull(pg_temp.org(6), 'tw-6', pg_temp.wk(), 7, true, 'done', (pg_temp.wk() + 6)::timestamp AT TIME ZONE 'America/Jamaica');
SELECT pg_temp.must(pg_temp.st(pg_temp.org(6), 'toll_topup', pg_temp.wk()) = 'missing', '5b top-ups read on the Sunday itself: still missing');
SELECT pg_temp.pull(pg_temp.org(6), 'tw-6', pg_temp.wk(), 7);
SELECT pg_temp.must(pg_temp.st(pg_temp.org(6), 'toll_topup', pg_temp.wk()) = 'covered', '5c read after the week: received');

-- 6. An uploaded file wins, before or after.
SELECT pg_temp.tag(pg_temp.org(7), 'tw-7');
INSERT INTO fleet.import_batches (id, organization_id, legacy_kv_id, file_name, status, type, source_id, coverage_start, coverage_end, week_keys, semantic_key)
VALUES ('tw-file', pg_temp.org(7), 'batch:tw-file', 'mine.csv', 'completed', 'toll_usage', 'toll_usage', pg_temp.wk(), pg_temp.wk() + 6, ARRAY[pg_temp.wk()], format('toll:toll_usage:%s:%s:%s', pg_temp.org(7), pg_temp.wk(), pg_temp.wk() + 6));
SELECT pg_temp.pull(pg_temp.org(7), 'tw-7', pg_temp.wk(), 7);
SELECT pg_temp.must((SELECT array_agg(file_name ORDER BY file_name COLLATE "C") FROM fleet.import_batches WHERE organization_id = pg_temp.org(7) AND status = 'completed') = ARRAY['T-Tag pull', 'mine.csv'], '6a the uploaded usage file stays; only the top-ups get a pull receipt');
SELECT pg_temp.must((SELECT count(*) FROM fleet.import_batches b WHERE organization_id = pg_temp.org(1) AND type = 'ttag_pull'
  AND semantic_key = format('toll:%s:%s:%s:%s', source_id, organization_id, coverage_start, coverage_end)) = 2, '6b pull receipts carry the key a later upload replaces');

-- 7. "No activity" marked by hand, then the pull arrives.
SELECT pg_temp.tag(pg_temp.org(8), 'tw-8');
INSERT INTO recon.source_attestations (organization_id, service_line, week_key, source_id, day, kind, reason, actor)
SELECT pg_temp.org(8), 'rideshare', pg_temp.wk(), 'toll_usage', pg_temp.wk() + g, 'attest_none', 'none', 'a7e50001-0000-4000-8000-000000000001' FROM generate_series(0, 6) g;
SELECT pg_temp.pull(pg_temp.org(8), 'tw-8', pg_temp.wk(), 7);
SELECT pg_temp.must(pg_temp.st(pg_temp.org(8), 'toll_usage', pg_temp.wk()) = 'covered_over_attest', '7 pulled data beats a "no activity" mark');

-- 8. A closed week is left alone.
SELECT pg_temp.tag(pg_temp.org(9), 'tw-9');
INSERT INTO recon.week_runs (organization_id, service_line, week_key, state, main_line) VALUES (pg_temp.org(9), 'rideshare', pg_temp.wk(), 'closed', 'rideshare');
SELECT pg_temp.pull(pg_temp.org(9), 'tw-9', pg_temp.wk(), 7);
SELECT pg_temp.must(NOT EXISTS (SELECT 1 FROM fleet.import_batches WHERE organization_id = pg_temp.org(9)) AND pg_temp.queued(pg_temp.org(9)) = 0, '8 closed week untouched');

-- 9. A receipt problem never undoes the pull (this company id is not a uuid, so the receipt fails).
SELECT pg_temp.tag('tw-not-a-uuid', 'tw-10');
SELECT pg_temp.pull('tw-not-a-uuid', 'tw-10', pg_temp.wk(), 7);
SELECT pg_temp.must((SELECT status = 'done' FROM fleet.ttag_pull_runs WHERE organization_id = 'tw-not-a-uuid'), '9 the pull still finishes');

-- 10. Nobody but the database can call it.
SELECT pg_temp.must(NOT has_function_privilege('authenticated', 'toll_system.ttag_mark_weeks_received(text)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'toll_system.ttag_mark_weeks_received(text)', 'EXECUTE'), '10 not callable by people');

-- 11. The real pull functions, start to finish, with a toll and a top-up.
DO $$
DECLARE o uuid := 'a7e50000-0000-4000-8000-000000000001'; w date := pg_temp.wk(2); r jsonb; t text; d text; x record; b fleet.import_batches%ROWTYPE;
BEGIN
  UPDATE toll.ttag_pull_settings SET enabled = true, max_starts_per_hour = 100, max_per_day = 100, max_per_week = 100, max_per_month = 100;
  UPDATE fleet.toll_tags SET payload_json = payload_json || '{"status":"Inactive"}' WHERE organization_id = o::text;
  DELETE FROM fleet.import_batches WHERE organization_id = o::text AND source_id IN ('toll_usage', 'toll_topup') AND week_keys[1] = w;
  PERFORM pg_temp.must(NOT EXISTS (SELECT 1 FROM recon.week_runs WHERE organization_id = o::text AND week_key = w AND state = 'closed'), '11 setup: last week is open');
  -- Pulls the screen checks made today must not use up this one's daily limit.
  UPDATE fleet.ttag_pull_runs SET started_at = started_at - interval '3 days' WHERE organization_id = o::text;
  PERFORM pg_temp.tag(o::text, 'tw-real');
  r := public.ttag_pull_start(o, 'a7e50001-0000-4000-8000-000000000001', '9.9.9');
  PERFORM pg_temp.must((r ->> 'ok')::boolean, '11a pull starts ' || coalesce(r ->> 'code', ''));
  t := r ->> 'ticket';
  FOR d IN SELECT jsonb_array_elements_text(r #> '{tags,0,days}') LOOP
    r := public.ttag_pull_save_day(t, 'tw-real', d::date, '[]', 0, '[]');
    PERFORM pg_temp.must((r ->> 'ok')::boolean, '11b day ' || d);
  END LOOP;
  r := public.ttag_pull_save_block(t, 'tw-real', 100000, now(), jsonb_build_array(jsonb_build_object('source_ref', 'tw-top', 'topped_up_on', w + 2, 'amount_minor', 500000, 'account_ref', 'tw-real', 'provider', 'transjam')), '[]', '[]');
  PERFORM pg_temp.must((r ->> 'ok')::boolean, '11c top-ups saved ' || r::text);
  PERFORM pg_temp.must(pg_temp.st(o::text, 'toll_usage', w) = 'missing', '11d not received until the pull ends');
  r := public.ttag_pull_finish(t, 'done', NULL, NULL);
  PERFORM pg_temp.must((r ->> 'ok')::boolean, '11e pull finishes');
  PERFORM pg_temp.must(pg_temp.st(o::text, 'toll_usage', w) = 'covered' AND pg_temp.st(o::text, 'toll_topup', w) = 'covered', '11f last week received');
  SELECT * INTO b FROM fleet.import_batches WHERE organization_id = o::text AND source_id = 'toll_topup' AND week_keys[1] = w AND type = 'ttag_pull';
  SELECT count(*) n, sum(amount_minor) a INTO x FROM toll.tag_topups WHERE organization_id = o AND week_key = w;
  PERFORM pg_temp.must(b.rows_committed = x.n AND (b.payload_json ->> 'amountMinor')::bigint = x.a AND x.n > 0, '11g the receipt has the week''s top-up count and total');
  -- More arrives later: the receipt follows, and the week is worked out again.
  INSERT INTO toll.tag_topups (organization_id, tag_account_id, amount_minor, topped_up_on, week_key, source_ref)
  SELECT o, tag_account_id, 100000, w + 3, w, 'tw-top-2' FROM toll.tag_topups WHERE source_ref = 'tw-top';
  PERFORM pg_temp.must(toll_system.ttag_mark_weeks_received(o::text) = 1, '11h a later top-up counts as a change');
  PERFORM pg_temp.must((SELECT rows_committed FROM fleet.import_batches WHERE id = b.id) = x.n + 1, '11i and updates the same receipt');
  PERFORM pg_temp.must(toll_system.ttag_mark_weeks_received(o::text) = 0, '11j and then it is quiet');
END $$;

-- 12. Tags and cars.
SELECT pg_temp.tag(pg_temp.org(12), 'tw-12a'), pg_temp.tag(pg_temp.org(12), 'tw-12b', p_car => NULL);
SELECT pg_temp.pull(pg_temp.org(12), 'tw-12a', pg_temp.wk(), 7);
SELECT pg_temp.must(pg_temp.st(pg_temp.org(12), 'toll_usage', pg_temp.wk()) = 'covered' AND pg_temp.st(pg_temp.org(12), 'toll_topup', pg_temp.wk()) = 'covered', '12a a spare tag in no car holds nothing up');
SELECT pg_temp.tag(pg_temp.org(13), 'tw-13a'), pg_temp.tag(pg_temp.org(13), 'tw-13b', 'T-Tag', 'Retired', p_car => NULL);
SELECT pg_temp.in_car(pg_temp.org(13), 'tw-13b', pg_temp.wk() - 30, pg_temp.wk() + 3);
SELECT pg_temp.pull(pg_temp.org(13), 'tw-13a', pg_temp.wk(), 14);
SELECT pg_temp.must(pg_temp.st(pg_temp.org(13), 'toll_usage', pg_temp.wk()) = 'missing' AND pg_temp.st(pg_temp.org(13), 'toll_topup', pg_temp.wk()) = 'missing', '12b a tag used that week and retired since keeps the week missing');
SELECT pg_temp.must(pg_temp.st(pg_temp.org(13), 'toll_usage', pg_temp.wk(1)) = 'covered', '12c but not the week after');
SELECT pg_temp.tag(pg_temp.org(14), 'tw-14a'), pg_temp.tag(pg_temp.org(14), 'tw-14b');
SELECT pg_temp.in_car(pg_temp.org(14), 'tw-14b', pg_temp.wk(1), NULL);
SELECT pg_temp.pull(pg_temp.org(14), 'tw-14a', pg_temp.wk(), 14);
SELECT pg_temp.must(pg_temp.st(pg_temp.org(14), 'toll_usage', pg_temp.wk()) = 'covered' AND pg_temp.st(pg_temp.org(14), 'toll_usage', pg_temp.wk(1)) = 'missing', '12d a tag put in a car on Monday counts from that week only');

-- 13. Tolls the pull saw but could not save.
SELECT pg_temp.tag(pg_temp.org(15), 'tw-15');
SELECT pg_temp.pull(pg_temp.org(15), 'tw-15', pg_temp.wk(), 7);
CREATE FUNCTION pg_temp.bad() RETURNS int LANGUAGE sql AS $$ SELECT (payload_json ->> 'problemCount')::int FROM fleet.import_batches WHERE organization_id = pg_temp.org(15) AND source_id = 'toll_usage' $$;
SELECT pg_temp.must(pg_temp.bad() = 0, '13a a clean pull has no problems');
UPDATE fleet.ttag_pull_runs SET problems = jsonb_build_array(
  jsonb_build_object('tagNumber', 'tw-15', 'day', pg_temp.wk() + 2, 'row', 1, 'reason', 'Plaza not known: X'),
  jsonb_build_object('tagNumber', 'tw-15', 'day', pg_temp.wk() + 9, 'row', 1, 'reason', 'Plaza not known: X')) WHERE organization_id = pg_temp.org(15);
SELECT toll_system.ttag_mark_weeks_received(pg_temp.org(15));
SELECT pg_temp.must(pg_temp.bad() = 1, '13b one toll that could not be saved is on the receipt; another week''s is not');
WITH n AS (INSERT INTO fleet.ttag_pull_runs (id, organization_id, started_by, status, extension_version, ticket_hash, ticket_expires_at, finished_at)
  VALUES (gen_random_uuid(), pg_temp.org(15), 'a7e50001-0000-4000-8000-000000000001', 'done', '1.0.0', 'tw-15-again', now(), now()) RETURNING id)
UPDATE fleet.ttag_pull_days d SET run_id = n.id FROM n WHERE d.toll_tag_id = 'tw-15' AND d.day = pg_temp.wk() + 2;
SELECT toll_system.ttag_mark_weeks_received(pg_temp.org(15));
SELECT pg_temp.must(pg_temp.bad() = 0, '13c read again cleanly: the problem clears');
ROLLBACK;

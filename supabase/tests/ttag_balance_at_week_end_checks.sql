-- T-Tag balance at the end of a week (20261229072900_ttag_balance_at_week_end.sql). Rolls back. Local test copy only.
BEGIN;
CREATE FUNCTION pg_temp.must(p_ok boolean, p_what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'T-Tag Sunday balance check failed: %', p_what; END IF; RAISE NOTICE 'ok: %', p_what; END $$;
CREATE FUNCTION pg_temp.wk() RETURNS date LANGUAGE sql AS $$ SELECT date_trunc('week', now() AT TIME ZONE 'America/Jamaica')::date - 21 $$;
CREATE FUNCTION pg_temp.jm(p_day int, p_time time) RETURNS timestamptz LANGUAGE sql AS $$ SELECT (pg_temp.wk() + p_day + p_time) AT TIME ZONE 'America/Jamaica' $$;
CREATE FUNCTION pg_temp.org() RETURNS uuid LANGUAGE sql AS $$ SELECT 'dddd0000-0000-4000-8000-0000000000b1'::uuid $$;
CREATE FUNCTION pg_temp.tag(p_id text, p_status text DEFAULT 'Active') RETURNS void LANGUAGE sql AS $$
  INSERT INTO fleet.toll_tags (id, organization_id, tag_number, legacy_kv_id, payload_json)
  VALUES (p_id, pg_temp.org()::text, p_id, 'toll_tag:' || p_id, jsonb_build_object('provider', 'T-Tag', 'status', p_status, 'tagNumber', p_id, 'assignedVehicleId', p_id || '-car')) $$;
-- A pull that read a balance the way ttag_pull_save_block does, plus the days it finished.
CREATE FUNCTION pg_temp.pull(p_tags text[], p_balance bigint, p_at timestamptz, p_from int, p_to int) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v uuid := gen_random_uuid(); t text;
BEGIN
  INSERT INTO fleet.ttag_pull_runs (id, organization_id, started_by, started_at, status, extension_version, ticket_hash, ticket_expires_at)
  VALUES (v, pg_temp.org()::text, 'a7e50001-0000-4000-8000-000000000001', p_at, 'reading', '1.0.0', v::text, now() + interval '1 hour');
  FOREACH t IN ARRAY p_tags LOOP
    INSERT INTO fleet.ttag_pull_days (organization_id, toll_tag_id, day, run_id)
    SELECT pg_temp.org()::text, t, pg_temp.wk() + g, v FROM generate_series(p_from, p_to) g ON CONFLICT DO NOTHING;
    UPDATE fleet.toll_tags SET payload_json = payload_json || jsonb_build_object('providerBalance', p_balance::numeric / 100, 'providerBalanceDate', p_at) WHERE id = t;
    UPDATE fleet.ttag_pull_runs SET tag_stats = tag_stats || jsonb_build_object(t, '{"block":true}'::jsonb) WHERE id = v;
  END LOOP;
  UPDATE fleet.ttag_pull_runs SET status = 'done', finished_at = p_at WHERE id = v;
  RETURN v;
END $$;
CREATE FUNCTION pg_temp.toll(p_at timestamptz, p_amt bigint, p_ev text DEFAULT 'verified') RETURNS void LANGUAGE sql AS $$
  INSERT INTO toll.charges (organization_id, source, source_ref, paid_by, amount_minor, occurred_at, week_key, vehicle_id, evidence_status, time_precision)
  VALUES (pg_temp.org(), 'ttag_portal', gen_random_uuid()::text, 'tag', p_amt, p_at, ledger.jamaica_week_start(p_at), 'sb-1-car', p_ev, 'minute') $$;
CREATE FUNCTION pg_temp.r() RETURNS jsonb LANGUAGE sql AS $$ SELECT toll_system.ttag_balance_at_week_end(pg_temp.org(), pg_temp.wk()) $$;

SELECT pg_temp.tag('sb-1'), pg_temp.tag('sb-off', 'Inactive');
SELECT pg_temp.must(pg_temp.r() IS NULL, '1 never pulled: nothing to say');
SELECT pg_temp.pull(ARRAY['sb-1'], 900000, pg_temp.jm(6, '20:00'), 0, 5);
SELECT pg_temp.must(pg_temp.r() IS NULL, '2 a balance read on the Sunday itself is not a week-end balance');

-- The owner's case: read Monday 10:52 PM, tolls in up to Sunday.
SELECT pg_temp.toll(pg_temp.jm(5, '10:47'), 28000);
SELECT pg_temp.pull(ARRAY['sb-1'], 243900, pg_temp.jm(7, '22:52'), 6, 6);
SELECT pg_temp.must((pg_temp.r() ->> 'complete')::boolean = false AND (pg_temp.r() ->> 'missingFrom')::date = pg_temp.wk() + 7
  AND (pg_temp.r() ->> 'balanceMinor')::bigint = 243900 AND (pg_temp.r() ->> 'weekEndMinor')::bigint = 243900, '3 Monday not pulled yet: not complete, Monday named');

-- Tuesday's pull brings Monday's five tolls; one more after the reading must not count.
SELECT pg_temp.toll(pg_temp.jm(7, '08:00'), 39000), pg_temp.toll(pg_temp.jm(7, '10:00'), 39000), pg_temp.toll(pg_temp.jm(7, '12:00'), 39000),
       pg_temp.toll(pg_temp.jm(7, '14:00'), 28000), pg_temp.toll(pg_temp.jm(7, '16:00'), 28000), pg_temp.toll(pg_temp.jm(7, '23:30'), 84000);
SELECT pg_temp.pull(ARRAY['sb-1'], 159900, pg_temp.jm(8, '09:00'), 7, 7);
SELECT pg_temp.must((pg_temp.r() ->> 'complete')::boolean AND (pg_temp.r() ->> 'weekEndMinor')::bigint = 416900
  AND (pg_temp.r() ->> 'balanceMinor')::bigint = 243900, '4 Monday in: J$2,439 on Monday night was J$4,169 on Sunday night');

-- A toll nobody has proved is not T-Tag's.
SELECT pg_temp.toll(pg_temp.jm(7, '09:30'), 39000, 'unverified');
SELECT pg_temp.must((pg_temp.r() ->> 'weekEndMinor')::bigint = 416900, '4b an unproved toll is not added back');

-- Money in since Sunday comes off again.
INSERT INTO toll.tag_accounts (organization_id, provider, account_ref) VALUES (pg_temp.org(), 'transjam', 'sb-1');
INSERT INTO toll.tag_topups (organization_id, tag_account_id, amount_minor, topped_up_on, week_key, source_ref, created_at)
SELECT pg_temp.org(), id, a, pg_temp.wk() + d, date_trunc('week', pg_temp.wk() + d)::date, 'sb-top-' || n, c FROM toll.tag_accounts,
  (VALUES (100000, 6, 1, now() - interval '1 minute'), (200000, 7, 2, now() - interval '1 minute'), (400000, 7, 3, now() + interval '1 minute')) v(a, d, n, c)
WHERE organization_id = pg_temp.org();
SELECT pg_temp.must((pg_temp.r() ->> 'weekEndMinor')::bigint = 216900, '5 a Monday top-up the pull had saved comes off; Sunday''s and a later one do not');
INSERT INTO toll.tag_rebates (organization_id, tag_account_id, amount_minor, rebated_at, week_key, plaza_name, source, source_ref)
SELECT pg_temp.org(), id, 1000, pg_temp.jm(7, '09:00'), pg_temp.wk() + 7, 'P', 'ttag_portal', 'sb-reb' FROM toll.tag_accounts WHERE organization_id = pg_temp.org();
SELECT pg_temp.must((pg_temp.r() ->> 'weekEndMinor')::bigint = 215900, '6 and so does a rebate');

-- A second active tag that no pull has read.
SELECT pg_temp.tag('sb-2');
SELECT pg_temp.must(pg_temp.r() IS NULL, '7 one active tag never read: nothing to say');
SELECT pg_temp.pull(ARRAY['sb-1', 'sb-2'], 100000, pg_temp.jm(9, '09:00'), 0, 9);
SELECT pg_temp.must((pg_temp.r() ->> 'balanceMinor')::bigint = 200000, '8 both read in one pull: their balances add up');

-- A spare tag in no car still has money on it.
UPDATE fleet.toll_tags SET payload_json = payload_json - 'assignedVehicleId' WHERE id = 'sb-2';
SELECT pg_temp.must((pg_temp.r() ->> 'balanceMinor')::bigint = 200000, '8b a spare tag''s balance still counts');

SELECT pg_temp.must(has_function_privilege('authenticated', 'public.toll_v2_ttag_balance_at_week_end(date)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.toll_v2_ttag_balance_at_week_end(date)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'toll_system.ttag_balance_at_week_end(uuid, date)', 'EXECUTE')
  AND NOT has_table_privilege('authenticated', 'fleet.ttag_balance_readings', 'SELECT')
  AND NOT has_table_privilege('service_role', 'fleet.ttag_balance_readings', 'SELECT'), '9 only signed-in people, only through the screen read');
DO $$ BEGIN
  PERFORM set_config('request.jwt.claims', '{}', true);
  PERFORM public.toll_v2_ttag_balance_at_week_end(pg_temp.wk());
  RAISE EXCEPTION 'T-Tag Sunday balance check failed: 10 no company';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'NO_COMPANY' THEN RAISE; END IF;
END $$;
SELECT pg_temp.must(true, '10 no sign-in: refused');
ROLLBACK;

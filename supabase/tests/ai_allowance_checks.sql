-- AI allowance (docs/plans/ai-allowance.md). Local test copy only. Made-up ids. Each row: check_name, ok.
BEGIN;
CREATE TEMP TABLE _a_checks (check_name text PRIMARY KEY, ok boolean NOT NULL);

INSERT INTO _a_checks SELECT 'server_only_' || p.oid::regprocedure::text, NOT (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('public', 'private') AND (p.proname LIKE 'ai\_%' OR p.proname IN ('take_ai_read', 'give_back_ai_read', 'log_api_usage', 'fuel_photo_read_postpone', 'service_paper_read_postpone'));
-- Giving back follows take_ai_read's order, or two reads could each wait for the other.
INSERT INTO _a_checks SELECT 'gives_back_company_first', (length(d.src) - length(replace(d.src, 'UPDATE private.ai_allowance_use', ''))) / length('UPDATE private.ai_allowance_use') = 3
  AND strpos(d.src, '''company''') < strpos(d.src, 'p_month;') AND strpos(d.src, 'u.period = p_day') > strpos(d.src, 'u.subject_id = btrim(p_user) AND u.period = p_month')
FROM (SELECT p.prosrc AS src FROM pg_proc p WHERE p.oid = 'public.give_back_ai_read(text, text, text, text, text)'::regprocedure) d;
INSERT INTO _a_checks SELECT 'table_closed_' || c.relname, c.relrowsecurity AND NOT has_table_privilege('anon', c.oid, 'SELECT') AND NOT has_table_privilege('authenticated', c.oid, 'SELECT')
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'private' AND c.relkind = 'r' AND c.relname LIKE 'ai\_%';

DO $$
DECLARE
  r record; n int; i int;
  v_month text := to_char(now() AT TIME ZONE 'America/Jamaica', 'YYYY-MM');
  v_utc_day text := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD');
  v_before numeric; v_after numeric;
BEGIN
  PERFORM public.ai_allowance_save_limits(3, 5, 2, 3, 6, 4, 'zz-staff');
  -- a day's share, then the refusal says tomorrow, Jamaica time
  FOR i IN 1..3 LOOP SELECT * INTO r FROM public.take_ai_read('fleet', 'zz-u1', 'zz-org-a'); END LOOP;
  INSERT INTO _a_checks VALUES ('third_read_allowed', r.allowed);
  SELECT * INTO r FROM public.take_ai_read('fleet', 'zz-u1', 'zz-org-a');
  INSERT INTO _a_checks VALUES ('fourth_refused_for_the_day', NOT r.allowed AND r.reason = 'person_day'
    AND (r.retry_at AT TIME ZONE 'America/Jamaica')::time = '00:00' AND r.retry_at > now() AND r.retry_at <= now() + interval '1 day');
  -- a refused read counts for nobody
  SELECT u.reads INTO n FROM private.ai_allowance_use u WHERE u.kind = 'company' AND u.subject_id = 'zz-org-a' AND u.period = v_month;
  INSERT INTO _a_checks VALUES ('refused_not_counted', n = 3);
  -- given back: one more fits
  PERFORM public.give_back_ai_read('fleet', 'zz-u1', 'zz-org-a', r.day, r.month);
  SELECT * INTO r FROM public.take_ai_read('fleet', 'zz-u1', 'zz-org-a');
  INSERT INTO _a_checks VALUES ('given_back_read_can_be_used', r.allowed);
  -- yesterday's reads don't count today, but the month's do
  DELETE FROM private.ai_allowance_use u WHERE u.subject_id = 'zz-u1' AND length(u.period) = 10;
  FOR i IN 1..2 LOOP SELECT * INTO r FROM public.take_ai_read('fleet', 'zz-u1', 'zz-org-a'); END LOOP;
  INSERT INTO _a_checks VALUES ('new_day_starts_again', r.allowed);
  SELECT * INTO r FROM public.take_ai_read('fleet', 'zz-u1', 'zz-org-a');
  INSERT INTO _a_checks VALUES ('month_refused_until_next_month', NOT r.allowed AND r.reason = 'person_month'
    AND to_char(r.retry_at AT TIME ZONE 'America/Jamaica', 'DD HH24:MI') = '01 00:00');
  -- the company's share stops everyone in it, and nobody else
  SELECT * INTO r FROM public.take_ai_read('fleet', 'zz-u2', 'zz-org-a');
  SELECT * INTO r FROM public.take_ai_read('fleet', 'zz-u3', 'zz-org-a');
  INSERT INTO _a_checks VALUES ('company_month_refused', NOT r.allowed AND r.reason = 'company_month');
  SELECT * INTO r FROM public.take_ai_read('fleet', 'zz-u3', 'zz-org-b');
  INSERT INTO _a_checks VALUES ('other_company_unaffected', r.allowed);
  -- more drivers, more share
  INSERT INTO private.ai_company_drivers VALUES ('zz-org-a', 3, (now() AT TIME ZONE 'America/Jamaica')::date)
  ON CONFLICT (org_id) DO UPDATE SET drivers = 3, counted_on = EXCLUDED.counted_on;
  SELECT * INTO r FROM public.take_ai_read('fleet', 'zz-u3', 'zz-org-a');
  INSERT INTO _a_checks VALUES ('active_drivers_raise_the_share', r.allowed AND private.ai_month_limit('company', 'zz-org-a', v_month) = 12);
  -- give more works at once; put back and last month's extra stop at once
  PERFORM public.ai_allowance_set_extra('person', 'zz-u1', 2, true, 'Big month', 'zz-staff');
  SELECT * INTO r FROM public.take_ai_read('fleet', 'zz-u1', 'zz-org-a');
  INSERT INTO _a_checks VALUES ('give_more_at_once', r.allowed);
  UPDATE private.ai_allowance_extra SET until_month = '2020-01' WHERE subject_id = 'zz-u1';
  SELECT * INTO r FROM public.take_ai_read('fleet', 'zz-u1', 'zz-org-a');
  INSERT INTO _a_checks VALUES ('extra_ends_with_its_month', NOT r.allowed);
  PERFORM public.ai_allowance_set_extra('person', 'zz-u1', 5, false, 'Always', 'zz-staff');
  PERFORM public.ai_allowance_set_extra('person', 'zz-u1', NULL, false, NULL, 'zz-staff');
  SELECT * INTO r FROM public.take_ai_read('fleet', 'zz-u1', 'zz-org-a');
  INSERT INTO _a_checks VALUES ('put_back_at_once', NOT r.allowed);
  -- Roam Plug: its own share, no company
  FOR i IN 1..3 LOOP SELECT * INTO r FROM public.take_ai_read('plug', 'zz-u1', 'zz-org-a'); END LOOP;
  INSERT INTO _a_checks VALUES ('plug_has_its_own_share', NOT r.allowed AND r.reason = 'person_day');
  -- what Fleet and Dominion show
  SELECT * INTO r FROM public.ai_allowance_mine('zz-org-a', 'zz-owner');
  INSERT INTO _a_checks VALUES ('fleet_sees_its_own_numbers', r.month_limit = 12 AND r.reads BETWEEN 7 AND 9 AND r.seen = '{}');
  PERFORM public.ai_allowance_notice_seen('zz-org-a', 'zz-owner', 100);
  SELECT * INTO r FROM public.ai_allowance_mine('zz-org-a', 'zz-owner');
  INSERT INTO _a_checks VALUES ('notice_seen_settles_both', r.seen @> ARRAY[80, 100]);
  SELECT count(*) INTO n FROM public.ai_allowance_top('', 'over', 100) t WHERE t.subject_id = 'zz-u1' AND t.kind = 'person';
  INSERT INTO _a_checks VALUES ('over_filter_finds_them', n = 1);
  SELECT count(*) INTO n FROM public.ai_allowance_top('', 'close', 100) t WHERE t.reads >= t.month_limit OR t.reads < t.month_limit * 0.8;
  INSERT INTO _a_checks VALUES ('close_filter_only_close', n = 0);
  SELECT count(*) INTO n FROM public.ai_allowance_top('%', 'all', 100);
  INSERT INTO _a_checks VALUES ('search_is_plain_text', n = 0);
  -- the meter's two pots; an old caller without p_for still works
  SELECT COALESCE(sum(t.cost_usd), 0) INTO v_before FROM private.api_usage_totals t WHERE t.provider = 'gemini' AND t.period = v_utc_day || ':customer';
  PERFORM public.log_api_usage('gemini', 's', 'r', 'm', 'success', 200, 1, 1, 1, 0, 1, 0.25, NULL, NULL, 'zz-u1', 'zz-org-a', now(), 'fleet');
  PERFORM public.log_api_usage('gemini', 's', 'r', 'm', 'success', 200, 1, 1, 1, 0, 1, 0.50, NULL, NULL, 'zz-u1', NULL, now(), 'roam');
  PERFORM public.log_api_usage('gemini', 's', 'r', 'm', 'success', 200, 1, 1, 1, 0, 1, 1.00, NULL, NULL, NULL, NULL, now());
  SELECT sum(t.cost_usd) INTO v_after FROM private.api_usage_totals t WHERE t.provider = 'gemini' AND t.period = v_utc_day || ':customer';
  INSERT INTO _a_checks VALUES ('customer_pot_only_customers', v_after - v_before = 0.25);
  INSERT INTO _a_checks VALUES ('person_cost_only_their_photos', (SELECT u.cost_usd FROM private.ai_allowance_use u WHERE u.kind = 'person' AND u.subject_id = 'zz-u1' AND u.period = v_month) = 0.25);
  -- a waiting fill is put off without using a try, and keeps its sender
  PERFORM public.fuel_photo_read_enqueue('zz-tx-a1', 'zz-org-a', 'zz-u1');
  UPDATE fleet.fuel_photo_read_queue SET next_attempt_at = now() - interval '10 years' WHERE transaction_id = 'zz-tx-a1';
  SELECT * INTO r FROM public.fuel_photo_read_claim(1);
  INSERT INTO _a_checks VALUES ('claim_says_who_sent_it', r.transaction_id = 'zz-tx-a1' AND r.user_id = 'zz-u1' AND r.attempts = 1);
  PERFORM public.fuel_photo_read_postpone('zz-tx-a1', now() + interval '5 hours', 'day used');
  SELECT q.* INTO r FROM fleet.fuel_photo_read_queue q WHERE q.transaction_id = 'zz-tx-a1';
  INSERT INTO _a_checks VALUES ('postponed_without_a_try', r.attempts = 0 AND r.done_at IS NULL AND r.next_attempt_at > now() + interval '4 hours');
  -- Give more: their waiting fills and papers are due now; nobody else's, and not one being read or waiting for another reason
  PERFORM public.fuel_photo_read_enqueue('zz-tx-' || t.id, 'zz-org-a', t.who) FROM (VALUES ('a2', 'zz-u2'), ('a3', 'zz-u1'), ('a4', 'zz-u1')) t(id, who);
  UPDATE fleet.fuel_photo_read_queue SET next_attempt_at = now() + interval '5 hours', last_error = CASE WHEN transaction_id = 'zz-tx-a3' THEN 'Kill switch' ELSE 'AI allowance_day used up' END
  WHERE transaction_id IN ('zz-tx-a1', 'zz-tx-a2', 'zz-tx-a3');
  UPDATE fleet.fuel_photo_read_queue SET next_attempt_at = now() + interval '15 minutes', last_error = 'AI allowance_day used up' WHERE transaction_id = 'zz-tx-a4';
  INSERT INTO fleet.service_papers (id, organization_id, source, capture_id, sent_by_user_id) VALUES ('00000000-0000-4000-8000-0000000000a1', 'zz-org-a', 'driver', gen_random_uuid(), '00000000-0000-4000-8000-0000000000b1');
  INSERT INTO fleet.service_paper_read_queue (paper_id, next_attempt_at, last_error) VALUES ('00000000-0000-4000-8000-0000000000a1', now() + interval '5 hours', 'AI allowance_day used up')
  ON CONFLICT (paper_id) DO UPDATE SET next_attempt_at = EXCLUDED.next_attempt_at, last_error = EXCLUDED.last_error;
  PERFORM public.ai_allowance_set_extra('person', 'zz-u1', 2, true, 'Give more', 'zz-staff');
  INSERT INTO _a_checks VALUES ('give_more_reads_their_waiting_fills', (SELECT array_agg(q.transaction_id ORDER BY q.transaction_id) FROM fleet.fuel_photo_read_queue q WHERE q.transaction_id LIKE 'zz-tx-a%' AND q.next_attempt_at <= now()) = ARRAY['zz-tx-a1']);
  PERFORM public.ai_allowance_set_extra('person', '00000000-0000-4000-8000-0000000000b1', 2, true, 'Give more', 'zz-staff');
  INSERT INTO _a_checks VALUES ('give_more_reads_their_waiting_papers', (SELECT q.next_attempt_at <= now() FROM fleet.service_paper_read_queue q WHERE q.paper_id = '00000000-0000-4000-8000-0000000000a1'));
  PERFORM public.ai_allowance_save_limits(4, 6, 2, 3, 6, 4, 'zz-staff');
  INSERT INTO _a_checks VALUES ('higher_limits_read_everyones', (SELECT q.next_attempt_at <= now() FROM fleet.fuel_photo_read_queue q WHERE q.transaction_id = 'zz-tx-a2'));
END $$;

INSERT INTO _a_checks VALUES ('shared_limits_set', (SELECT (value ->> 'dailyBudgetUSD')::numeric > 0 AND (value ->> 'hardStop')::boolean FROM public.kv_store_37f42386 WHERE key = 'api_budget:openai'));

SELECT check_name, ok FROM _a_checks ORDER BY ok, check_name;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM _a_checks WHERE NOT ok) THEN
    RAISE EXCEPTION 'ai_allowance_checks failed: %', (SELECT string_agg(check_name, ', ' ORDER BY check_name) FROM _a_checks WHERE NOT ok);
  END IF;
END $$;
ROLLBACK;

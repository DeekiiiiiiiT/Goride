-- Driver bank payments, slices 1 to 4 (docs/plans/driver-bank-payments.md). Made-up company, drivers and money.
-- Everything is rolled back. Fails loudly on the first wrong answer.
BEGIN;

CREATE FUNCTION pg_temp.must(p_ok boolean, p_what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'CHECK FAILED: %', p_what; END IF;
  RAISE NOTICE 'ok: %', p_what;
END $$;
-- Runs a statement that must be refused with this code (HINT) or message, and leaves nothing behind.
CREATE FUNCTION pg_temp.refused(p_sql text, p_code text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE v_hint text; v_msg text;
BEGIN
  BEGIN
    EXECUTE p_sql;
    SET CONSTRAINTS ALL IMMEDIATE;
    SET CONSTRAINTS ALL DEFERRED;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT, v_msg = MESSAGE_TEXT;
    IF v_hint = p_code OR v_msg LIKE '%' || p_code || '%' THEN RETURN true; END IF;
    RAISE NOTICE 'refused with % / %, wanted %', v_hint, v_msg, p_code;
    RETURN false;
  END;
  RETURN false;
END $$;
CREATE FUNCTION pg_temp.line(p_n int, p_amount numeric, p_day date DEFAULT '2026-12-22', p_acct uuid DEFAULT 'dbbb0000-0000-4000-8000-0000000000a1') RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO fleet.statement_lines (id, organization_id, account_id, upload_id, posted_on, description, display_text, amount, fingerprint, kind, status)
  VALUES (('dbbb0000-0000-4000-8000-' || lpad((1000 + p_n)::text, 12, '0'))::uuid, 'dbbb0000-0000-4000-8000-000000000001', p_acct,
    'dbbb0000-0000-4000-8000-0000000000b1', p_day, 'TRANSFER ' || p_n, 'Transfer ' || p_n, p_amount, 'dbp-' || p_n,
    CASE WHEN p_amount > 0 THEN 'other_in' ELSE 'spending' END, 'to_review') RETURNING id;
$$;
CREATE FUNCTION pg_temp.lid(p_n int) RETURNS text LANGUAGE sql AS $$ SELECT 'dbbb0000-0000-4000-8000-' || lpad((1000 + p_n)::text, 12, '0') $$;
CREATE FUNCTION pg_temp.week(p_driver text, p_week date, p_amt numeric, p_closed boolean DEFAULT false) RETURNS void LANGUAGE sql AS $$
  INSERT INTO ledger.driver_financial_periods (driver_id, organization_id, period_anchor, period_end, settlement_amount, status, closed_at)
  VALUES (p_driver, 'dbbb0000-0000-4000-8000-000000000001', p_week, p_week + 6, p_amt,
    CASE WHEN p_closed THEN 'closed' ELSE 'open' END, CASE WHEN p_closed THEN now() END);
$$;
-- The server finishes the wallet record and the week after a save; here only its last step.
CREATE FUNCTION pg_temp.settle(p_driver text) RETURNS void LANGUAGE sql AS $$
  SELECT public.svc_finish_wallet_records('dbbb0000-0000-4000-8000-000000000001',
    (SELECT array_agg(id) FROM ledger.settlement_movements WHERE driver_id = p_driver AND metadata ->> 'walletPending' = 'true'));
$$;
CREATE FUNCTION pg_temp.owes(p_driver text, p_week date, p_amt numeric) RETURNS void LANGUAGE sql AS $$
  UPDATE ledger.driver_financial_periods SET settlement_amount = -p_amt WHERE driver_id = p_driver AND period_anchor = p_week;
$$;
CREATE FUNCTION pg_temp.go(p_action text, p jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.svc_driver_money(p_action, p || '{"org":"dbbb0000-0000-4000-8000-000000000001","actor":"dbbb0000-0000-4000-8000-0000000000c1"}');
$$;

INSERT INTO auth.users (id, email) VALUES ('dbbb0000-0000-4000-8000-0000000000c1', 'dbp-owner@example.test');
INSERT INTO public.organizations (id, name, owner_id) VALUES
  ('dbbb0000-0000-4000-8000-000000000001', 'Payments Check Fleet', 'dbbb0000-0000-4000-8000-0000000000c1');
INSERT INTO fleet.drivers (id, organization_id, name, legacy_kv_id) VALUES
  ('dbp-ana', 'dbbb0000-0000-4000-8000-000000000001', 'Ana Test', 'driver:dbp-ana'),
  ('dbp-ana2', 'dbbb0000-0000-4000-8000-000000000001', 'Ana Test', 'driver:dbp-ana2'),
  ('dbp-ben', 'dbbb0000-0000-4000-8000-000000000001', 'Ben Test', 'driver:dbp-ben');
INSERT INTO fleet.money_accounts (id, organization_id, kind, bank_name, nickname) VALUES
  ('dbbb0000-0000-4000-8000-0000000000a1', 'dbbb0000-0000-4000-8000-000000000001', 'bank', 'Test Bank', 'Main'),
  ('dbbb0000-0000-4000-8000-0000000000a2', 'dbbb0000-0000-4000-8000-000000000001', 'card', 'Test Bank', 'Card');
INSERT INTO fleet.statement_uploads (id, organization_id, account_id, file_name, file_sha256, format)
VALUES ('dbbb0000-0000-4000-8000-0000000000b1', 'dbbb0000-0000-4000-8000-000000000001', 'dbbb0000-0000-4000-8000-0000000000a1', 'check.csv', 'dbp-check', 'csv');
SELECT pg_temp.line(n, amt) FROM (VALUES (1, 3000.00), (2, 5000.00), (3, 700.00), (4, 1000.00), (6, -800.00), (7, -200.00), (8, -500.00), (9, -550.00), (10, 400.00), (11, 3000.00), (12, 100.00), (13, -50.00), (14, -60.00), (15, 150.00)) v(n, amt);
SELECT pg_temp.line(5, 700.00, '2026-12-22', 'dbbb0000-0000-4000-8000-0000000000a2');
SELECT pg_temp.week('dbp-ana', '2026-12-07', -2000.00), pg_temp.week('dbp-ana', '2026-12-14', -2450.75),
  pg_temp.week('dbp-ana', '2026-11-30', -900.00, true), pg_temp.week('dbp-ben', '2026-12-07', 800.00), pg_temp.week('dbp-ben', '2026-11-30', 500.00, true);

-- 1. Only the server can touch any of it.
SELECT pg_temp.must(NOT EXISTS (
  SELECT 1 FROM information_schema.role_table_grants WHERE grantee IN ('anon', 'authenticated', 'PUBLIC')
    AND (table_name IN ('money_account_details', 'driver_payment_notices', 'driver_account_seen', 'fleet_money_account_details', 'fleet_driver_payment_notices', 'driver_bank_accounts', 'driver_payments', 'driver_payment_parts', 'driver_reference_codes', 'fleet_driver_bank_accounts',
      'fleet_driver_payments', 'fleet_driver_payment_parts', 'fleet_driver_reference_codes')
      OR (table_schema = 'public' AND table_name IN ('settlement_movements', 'settlement_runs', 'settlement_run_rows', 'driver_financial_periods')))
), 'no app user has rights on driver money or bank accounts');
SELECT pg_temp.must(NOT EXISTS (
  SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.proname IN ('svc_driver_pay_info', 'driver_pay_info', 'driver_open_owed', 'week_ready_to_pay', 'save_pay_account', 'save_driver_notice', 'decline_driver_notice', 'driver_pay_seen', 'lock_waiting_notice', 'svc_driver_money', 'svc_bank_payments_not_seen', 'bank_payments_not_seen', 'svc_bank_driver_match_pool', 'svc_ensure_driver_codes', 'svc_finish_wallet_records', 'post_driver_transfer',
    'link_driver_transfer', 'unlink_driver_line', 'reverse_driver_transfer', 'use_kept_driver_money', 'give_back_kept_driver_money', 'clear_driver_payout', 'bank_driver_match_pool')
    AND (has_function_privilege('anon', p.oid, 'execute') OR has_function_privilege('authenticated', p.oid, 'execute'))
), 'no app user can run the money functions');
SELECT pg_temp.must(NOT EXISTS (
  SELECT 1 FROM pg_policies WHERE schemaname = 'ledger' AND tablename IN ('settlement_movements', 'driver_financial_periods', 'settlement_runs', 'settlement_run_rows') AND qual LIKE '%jwt_org_id%'
), 'a company id in a sign-in opens no money rows');
SELECT pg_temp.must(NOT EXISTS (
  SELECT column_name FROM information_schema.columns WHERE table_schema = 'fleet' AND table_name = t.x
  EXCEPT SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'fleet_' || t.x
), 'the view has every column of ' || t.x) FROM (VALUES ('money_account_details'), ('driver_payment_notices'), ('driver_bank_accounts'), ('driver_payments'), ('driver_payment_parts'), ('driver_reference_codes')) t(x);

-- 2. Codes: one each, never the same.
SELECT pg_temp.must(public.svc_ensure_driver_codes('dbbb0000-0000-4000-8000-000000000001') = 3, 'a code for every driver');
SELECT pg_temp.must(public.svc_ensure_driver_codes('dbbb0000-0000-4000-8000-000000000001') = 0, 'codes are made once');
SELECT pg_temp.must((SELECT count(DISTINCT code) = 3 AND bool_and(code ~ '^(ANA|BEN)[0-9]{2,3}$') FROM fleet.driver_reference_codes WHERE organization_id = 'dbbb0000-0000-4000-8000-000000000001'), 'two Anas have different codes');

-- 3. One transfer over two weeks.
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('post_transfer', '{"driverId":"dbp-ana","amountMinor":300000,"paidOn":"2026-12-22","source":"line","sourceId":"%1$s","lineId":"%1$s","weeks":[{"week":"2026-12-07","amountMinor":200000,"owedMinor":200000},{"week":"2026-12-14","amountMinor":90000}]}')$q$, pg_temp.lid(1)), 'DOES_NOT_ADD_UP'), 'parts must add up');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('post_transfer', '{"driverId":"dbp-ana","amountMinor":300000,"paidOn":"2026-12-22","source":"line","sourceId":"%1$s","lineId":"%1$s","weeks":[{"week":"2026-12-07","amountMinor":200000},{"week":"2026-11-30","amountMinor":100000}]}')$q$, pg_temp.lid(1)), 'PERIOD_FROZEN'), 'a closed week refuses all of it');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('post_transfer', '{"driverId":"dbp-ana","amountMinor":300000,"paidOn":"2026-12-22","source":"line","sourceId":"%1$s","lineId":"%1$s","weeks":[{"week":"2026-12-07","amountMinor":300000}]}')$q$, pg_temp.lid(1)), 'OVER_OWED'), 'a week never takes more than it owes');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('post_transfer', '{"driverId":"dbp-ana","amountMinor":300000,"paidOn":"2026-12-22","source":"line","sourceId":"%1$s","lineId":"%1$s","weeks":[{"week":"2026-12-07","amountMinor":200000,"owedMinor":190000},{"week":"2026-12-14","amountMinor":100000}]}')$q$, pg_temp.lid(1)), 'STALE_RESIDUAL'), 'a changed balance is refused');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.go('post_transfer', '{"driverId":"someone-else","amountMinor":100,"keptMinor":100,"paidOn":"2026-12-22","source":"notice","sourceId":"x"}')$q$, 'DRIVER_NOT_FOUND'), 'another company''s driver is refused');
SELECT pg_temp.must((SELECT count(*) = 0 FROM ledger.settlement_movements WHERE driver_id = 'dbp-ana') AND (SELECT count(*) = 0 FROM fleet.driver_payments WHERE driver_id = 'dbp-ana'), 'refused saves leave nothing');

CREATE TEMP TABLE t_pay AS SELECT 1 AS n, pg_temp.go('post_transfer', format('{"driverId":"dbp-ana","amountMinor":300000,"paidOn":"2026-12-22","source":"line","sourceId":"%1$s","lineId":"%1$s","weeks":[{"week":"2026-12-14","amountMinor":100000,"owedMinor":245075},{"week":"2026-12-07","amountMinor":200000,"owedMinor":200000}]}', pg_temp.lid(1))::jsonb) AS r;
SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
SELECT pg_temp.must((SELECT count(*) = 2 AND sum(amount_minor) = 300000 AND bool_and(kind = 'collect' AND status = 'posted' AND metadata ->> 'paidOn' = '2026-12-22') FROM ledger.settlement_movements WHERE driver_id = 'dbp-ana'), 'two collects on the bank day');
SELECT pg_temp.must((SELECT status = 'linked' AND link_type = 'driver_transfer' AND link_id = (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 1) FROM fleet.statement_lines WHERE id = pg_temp.lid(1)::uuid), 'the line is linked in the same save');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('post_transfer', '{"driverId":"dbp-ana","amountMinor":300000,"keptMinor":300000,"paidOn":"2026-12-22","source":"line","sourceId":"%1$s","lineId":"%1$s"}')$q$, pg_temp.lid(1)), 'ALREADY_LOGGED'), 'pressed twice is one payment');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('post_transfer', '{"driverId":"dbp-ana","amountMinor":300000,"paidOn":"2026-12-22","source":"line","sourceId":"%1$s","lineId":"%1$s","weeks":[{"week":"2026-12-14","amountMinor":100000}],"keptMinor":200000}')$q$, pg_temp.lid(11)), 'WEEK_UPDATING'), 'a week still updating takes no more money');
SELECT pg_temp.settle('dbp-ana');
SELECT pg_temp.owes('dbp-ana', '2026-12-07', 0), pg_temp.owes('dbp-ana', '2026-12-14', 1450.75);
SELECT pg_temp.must(pg_temp.refused($q$UPDATE fleet.driver_payments SET kept_minor = 5 WHERE driver_id = 'dbp-ana'$q$, 'does not add up'), 'the database keeps the sum right');
SELECT pg_temp.must(pg_temp.refused($q$UPDATE ledger.settlement_movements SET status = 'void' WHERE driver_id = 'dbp-ana' AND period_anchor = '2026-12-07'$q$, 'IN_TRANSFER'), 'one week of a transfer is never voided alone');

-- 4. Unlink keeps the payment; the same line can be linked again.
SELECT pg_temp.go('unlink_line', format('{"lineId":"%s"}', pg_temp.lid(1))::jsonb);
SELECT pg_temp.must((SELECT status = 'posted' FROM fleet.driver_payments WHERE id = (SELECT (r ->> 'paymentId')::uuid FROM t_pay WHERE n = 1)), 'unlink keeps the logged payment');
SELECT pg_temp.must(jsonb_array_length(public.svc_bank_driver_match_pool('dbbb0000-0000-4000-8000-000000000001', '2026-11-01', '2026-12-31') -> 'transfers') = 1, 'the loose transfer is offered again');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('post_transfer', '{"driverId":"dbp-ana","amountMinor":300000,"keptMinor":300000,"paidOn":"2026-12-22","source":"line","sourceId":"%1$s","lineId":"%1$s"}')$q$, pg_temp.lid(1)), 'ALREADY_LOGGED'), 'the line can''t log a second payment');
SELECT pg_temp.go('link_transfer', format('{"lineId":"%s","paymentId":"%s"}', pg_temp.lid(11), (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 1))::jsonb);
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('link_transfer', '{"lineId":"%s","paymentId":"%s"}')$q$, pg_temp.lid(1), (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 1)), 'ALREADY_LINKED'), 'one transfer, one bank line');

-- 5. Reverse takes all of it back, and only all of it.
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('reverse_transfer', '{"paymentId":"%s","reason":""}')$q$, (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 1)), 'REASON_REQUIRED'), 'a reverse needs a reason');
UPDATE ledger.driver_financial_periods SET status = 'closed', closed_at = now() WHERE driver_id = 'dbp-ana' AND period_anchor = '2026-12-14';
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('reverse_transfer', '{"paymentId":"%s","reason":"wrong driver"}')$q$, (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 1)), 'PERIOD_FROZEN'), 'a closed week stops the whole reverse');
SELECT pg_temp.must((SELECT bool_and(status = 'posted') FROM ledger.settlement_movements WHERE driver_id = 'dbp-ana'), 'nothing was reversed');
UPDATE ledger.driver_financial_periods SET status = 'open', closed_at = NULL WHERE driver_id = 'dbp-ana' AND period_anchor = '2026-12-14';
SELECT pg_temp.go('reverse_transfer', format('{"paymentId":"%s","reason":"wrong driver"}', (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 1))::jsonb);
SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
SELECT pg_temp.must((SELECT count(*) FILTER (WHERE kind = 'collect' AND status = 'void') = 2 AND count(*) FILTER (WHERE kind = 'reverse') = 2 FROM ledger.settlement_movements WHERE driver_id = 'dbp-ana'), 'both weeks are taken back');
SELECT pg_temp.must((SELECT status = 'to_review' AND link_id IS NULL AND review_note LIKE '%wrong driver%' FROM fleet.statement_lines WHERE id = pg_temp.lid(11)::uuid), 'the line is back in To review with the reason');
SELECT pg_temp.must((pg_temp.go('reverse_transfer', format('{"paymentId":"%s","reason":"again"}', (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 1))::jsonb) ->> 'already')::boolean, 'reversing twice is the same');
SELECT pg_temp.settle('dbp-ana');
SELECT pg_temp.owes('dbp-ana', '2026-12-07', 2000), pg_temp.owes('dbp-ana', '2026-12-14', 2450.75);

-- 6. Too much money: the extra is kept, used once, given back once.
INSERT INTO t_pay SELECT 2, pg_temp.go('post_transfer', format('{"driverId":"dbp-ana","amountMinor":500000,"keptMinor":54925,"paidOn":"2026-12-22","source":"line","sourceId":"%1$s","lineId":"%1$s","weeks":[{"week":"2026-12-07","amountMinor":200000},{"week":"2026-12-14","amountMinor":245075}]}', pg_temp.lid(2))::jsonb);
SELECT pg_temp.settle('dbp-ana');
SELECT pg_temp.owes('dbp-ana', '2026-12-07', 0), pg_temp.owes('dbp-ana', '2026-12-14', 300);
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('use_kept', '{"paymentId":"%s","week":"2026-12-14","amountMinor":40000,"seenKeptMinor":54925}')$q$, (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2)), 'OVER_OWED'), 'kept money never puts a week over');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('use_kept', '{"paymentId":"%s","week":"2026-11-30","amountMinor":100,"seenKeptMinor":54925}')$q$, (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2)), 'PERIOD_FROZEN'), 'kept money never goes on a closed week');
SELECT pg_temp.go('use_kept', format('{"paymentId":"%s","week":"2026-12-14","amountMinor":30000,"seenKeptMinor":54925}', (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2))::jsonb);
SELECT pg_temp.settle('dbp-ana');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('use_kept', '{"paymentId":"%s","week":"2026-12-14","amountMinor":30000,"seenKeptMinor":54925}')$q$, (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2)), 'KEPT_CHANGED'), 'kept money is used once');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('give_back', '{"paymentId":"%s","lineId":"%s","seenKeptMinor":24925}')$q$, (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2), pg_temp.lid(8)), 'OVER_KEPT'), 'never more back than is kept');
SELECT pg_temp.go('give_back', format('{"paymentId":"%s","lineId":"%s","seenKeptMinor":24925}', (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2), pg_temp.lid(7))::jsonb);
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('give_back', '{"paymentId":"%s","amountMinor":100,"seenKeptMinor":4925,"reason":""}')$q$, (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2)), 'REASON_REQUIRED'), 'cash back needs a reason');
SELECT pg_temp.go('give_back', format('{"paymentId":"%s","amountMinor":4925,"seenKeptMinor":4925,"reason":"handed over cash"}', (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2))::jsonb);
SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
SELECT pg_temp.must((SELECT kept_minor = 0 AND returned_minor = 24925 FROM fleet.driver_payments WHERE id = (SELECT (r ->> 'paymentId')::uuid FROM t_pay WHERE n = 2)), 'nothing is left to use');
SELECT pg_temp.go('unlink_line', format('{"lineId":"%s"}', pg_temp.lid(7))::jsonb);
SELECT pg_temp.must((SELECT kept_minor = 20000 AND returned_minor = 4925 FROM fleet.driver_payments WHERE id = (SELECT (r ->> 'paymentId')::uuid FROM t_pay WHERE n = 2)), 'unlinking a return puts it back in kept');

SELECT pg_temp.go('give_back', format('{"paymentId":"%s","lineId":"%s","seenKeptMinor":20000}', (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2), pg_temp.lid(13))::jsonb);
SELECT pg_temp.go('give_back', format('{"paymentId":"%s","lineId":"%s","seenKeptMinor":15000}', (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2), pg_temp.lid(14))::jsonb);
SELECT pg_temp.must((SELECT count(*) = 2 AND bool_and(status = 'linked' AND link_type = 'driver_return') FROM fleet.statement_lines WHERE id IN (pg_temp.lid(13)::uuid, pg_temp.lid(14)::uuid)), 'kept money can go back in two bank transfers');
SELECT pg_temp.go('unlink_line', format('{"lineId":"%s"}', pg_temp.lid(13))::jsonb), pg_temp.go('unlink_line', format('{"lineId":"%s"}', pg_temp.lid(14))::jsonb);
SELECT pg_temp.must((SELECT kept_minor = 20000 FROM fleet.driver_payments WHERE id = (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2)::uuid), 'taking both back keeps it all again');

-- 6b. A driver whose week is saved under a second id.
INSERT INTO fleet.drivers (id, organization_id, name, legacy_kv_id, payload_json) VALUES
  ('dbp-cy', 'dbbb0000-0000-4000-8000-000000000001', 'Cy Test', 'driver:dbp-cy', '{"driverId":"dbp-cy-old"}');
SELECT pg_temp.week('dbp-cy-old', '2026-12-07', -80.00);
INSERT INTO t_pay SELECT 3, pg_temp.go('post_transfer', format('{"driverId":"dbp-cy","amountMinor":15000,"keptMinor":15000,"paidOn":"2026-12-22","source":"line","sourceId":"%1$s","lineId":"%1$s"}', pg_temp.lid(15))::jsonb);
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('use_kept', '{"paymentId":"%s","week":"2026-12-07","weekDriverId":"dbp-ana","amountMinor":100,"seenKeptMinor":15000}')$q$, (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 3)), 'DRIVER_NOT_FOUND'), 'kept money never pays another driver''s week');
SELECT pg_temp.go('use_kept', format('{"paymentId":"%s","week":"2026-12-07","weekDriverId":"dbp-cy-old","amountMinor":8000,"seenKeptMinor":15000}', (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 3))::jsonb);
SELECT pg_temp.settle('dbp-cy-old');
SELECT pg_temp.go('reverse_transfer', format('{"paymentId":"%s","reason":"wrong driver"}', (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 3))::jsonb);
SELECT pg_temp.settle('dbp-cy-old');
SELECT pg_temp.must((SELECT count(*) = 2 AND bool_and((kind = 'collect' AND status = 'void') OR kind = 'reverse') FROM ledger.settlement_movements WHERE driver_id = 'dbp-cy-old'), 'and it can be taken back');

-- 7. Payments logged earlier: linked as a set, and never twice.
INSERT INTO ledger.settlement_movements (id, organization_id, driver_id, period_anchor, kind, amount_minor, method, idempotency_key, status, created_at) VALUES
  ('dbbb0000-0000-4000-8000-0000000000d1', 'dbbb0000-0000-4000-8000-000000000001', 'dbp-ana', '2026-11-30', 'collect', 60000, 'Bank Transfer', 'dbp-1', 'posted', '2026-12-22 01:00+00'),
  ('dbbb0000-0000-4000-8000-0000000000d2', 'dbbb0000-0000-4000-8000-000000000001', 'dbp-ana', '2026-12-07', 'collect', 40000, 'Bank Transfer', 'dbp-2', 'posted', now()),
  ('dbbb0000-0000-4000-8000-0000000000d3', 'dbbb0000-0000-4000-8000-000000000001', 'dbp-ben', '2026-12-07', 'collect', 40000, 'Bank Transfer', 'dbp-3', 'posted', now());
SELECT pg_temp.must((SELECT c ->> 'paidOn' = '2026-12-21' FROM jsonb_array_elements(public.svc_bank_driver_match_pool('dbbb0000-0000-4000-8000-000000000001', '2026-12-01', '2026-12-31') -> 'collects') c WHERE c ->> 'id' LIKE '%d1'), '8 pm in Jamaica is still that day');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('link_transfer', '{"lineId":"%s","movementIds":["dbbb0000-0000-4000-8000-0000000000d1","dbbb0000-0000-4000-8000-0000000000d3"]}')$q$, pg_temp.lid(4)), 'one driver'), 'one bank payment, one driver');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('link_transfer', '{"lineId":"%s","movementIds":["dbbb0000-0000-4000-8000-0000000000d1"]}')$q$, pg_temp.lid(4)), 'AMOUNT_MISMATCH'), 'the set must be the same amount');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('link_transfer', '{"lineId":"%s","movementIds":["dbbb0000-0000-4000-8000-0000000000d1"]}')$q$, pg_temp.lid(5)), 'NOT_A_BANK_LINE'), 'never from a card statement');
SELECT pg_temp.go('link_transfer', format('{"lineId":"%s","movementIds":["dbbb0000-0000-4000-8000-0000000000d1","dbbb0000-0000-4000-8000-0000000000d2"]}', pg_temp.lid(4))::jsonb);
SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
SELECT pg_temp.must((SELECT row_version = 1 FROM ledger.driver_financial_periods WHERE driver_id = 'dbp-ana' AND period_anchor = '2026-11-30'), 'linking changes nothing on a closed week');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('link_transfer', '{"lineId":"%s","movementIds":["dbbb0000-0000-4000-8000-0000000000d2"]}')$q$, pg_temp.lid(10)), 'ALREADY_LINKED'), 'a payment in a set can''t be linked alone');
SELECT pg_temp.must(pg_temp.refused($q$INSERT INTO fleet.driver_payment_parts (payment_id, movement_id, week_start, amount_minor) SELECT id, 'dbbb0000-0000-4000-8000-0000000000d2', '2026-12-07', 40000 FROM fleet.driver_payments WHERE driver_id = 'dbp-ana' LIMIT 1$q$, 'driver_payment_parts'), 'not even straight in the database');
SELECT pg_temp.go('unlink_line', format('{"lineId":"%s"}', pg_temp.lid(4))::jsonb);
SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
SELECT pg_temp.must((SELECT bool_and(status = 'posted') FROM ledger.settlement_movements WHERE idempotency_key IN ('dbp-1', 'dbp-2')), 'unlinking a set keeps both payments');
SELECT pg_temp.go('link_transfer', format('{"lineId":"%s","movementIds":["dbbb0000-0000-4000-8000-0000000000d2"]}', pg_temp.lid(10))::jsonb);

-- 8. Payouts.
INSERT INTO ledger.settlement_movements (id, organization_id, driver_id, period_anchor, kind, amount_minor, method, idempotency_key, status, approval_state, created_at) VALUES
  ('dbbb0000-0000-4000-8000-0000000000e1', 'dbbb0000-0000-4000-8000-000000000001', 'dbp-ben', '2026-12-07', 'pay', 80000, 'Bank Transfer', 'dbp-p1', 'pending', 'pending', '2026-12-22 15:00+00'),
  ('dbbb0000-0000-4000-8000-0000000000e2', 'dbbb0000-0000-4000-8000-000000000001', 'dbp-ben', '2026-11-30', 'pay', 50000, 'Bank Transfer', 'dbp-p2', 'posted', 'none', '2026-12-22 15:00+00');
SELECT pg_temp.must(pg_temp.refused($q$INSERT INTO ledger.settlement_movements (organization_id, driver_id, period_anchor, kind, amount_minor, method, idempotency_key, status) VALUES ('dbbb0000-0000-4000-8000-000000000001', 'dbp-ben', '2026-12-07', 'pay', 100, 'Cash', 'dbp-p3', 'pending')$q$, 'one_waiting_pay'), 'one waiting payout per week');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('clear_payout', '{"movementId":"dbbb0000-0000-4000-8000-0000000000e1","lineId":"%s"}')$q$, pg_temp.lid(6)), 'NOT_APPROVED'), 'an unapproved payout is not cleared');
SELECT pg_temp.must((SELECT jsonb_array_length(p) = 1 AND p -> 0 ->> 'id' LIKE '%e2' FROM (SELECT public.svc_bank_driver_match_pool('dbbb0000-0000-4000-8000-000000000001', '2026-12-01', '2026-12-31') -> 'payouts' AS p) x), 'an unapproved payout is not offered');
UPDATE ledger.settlement_movements SET approval_state = 'approved' WHERE id = 'dbbb0000-0000-4000-8000-0000000000e1';
UPDATE ledger.driver_financial_periods SET closed_at = now(), status = 'closed' WHERE driver_id = 'dbp-ben' AND period_anchor = '2026-12-07';
CREATE TEMP TABLE t_before AS SELECT m::text AS t FROM ledger.settlement_movements m WHERE id = 'dbbb0000-0000-4000-8000-0000000000e1';
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.go('clear_payout', '{"movementId":"dbbb0000-0000-4000-8000-0000000000e1"}')$q$, 'PERIOD_FROZEN'), 'nothing is cleared on a closed week');
SELECT pg_temp.must((SELECT m::text = (SELECT t FROM t_before) FROM ledger.settlement_movements m WHERE id = 'dbbb0000-0000-4000-8000-0000000000e1'), 'and the payout did not change');
UPDATE ledger.driver_financial_periods SET closed_at = NULL, status = 'open' WHERE driver_id = 'dbp-ben' AND period_anchor = '2026-12-07';
SELECT pg_temp.must((pg_temp.go('clear_payout', format('{"movementId":"dbbb0000-0000-4000-8000-0000000000e1","lineId":"%s"}', pg_temp.lid(6))::jsonb) ->> 'cleared')::boolean, 'link and clear in one save');
SELECT pg_temp.must((SELECT count(*) = 1 FROM ledger.settlement_movements WHERE driver_id = 'dbp-ben' AND kind = 'verify'), 'cleared is written once');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('clear_payout', '{"movementId":"dbbb0000-0000-4000-8000-0000000000e2","lineId":"%s"}')$q$, pg_temp.lid(9)), 'AMOUNT_MISMATCH'), 'amounts more than 5%% apart are refused');
UPDATE ledger.settlement_movements SET amount_minor = 53000 WHERE id = 'dbbb0000-0000-4000-8000-0000000000e2';
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('clear_payout', '{"movementId":"dbbb0000-0000-4000-8000-0000000000e2","lineId":"%s"}')$q$, pg_temp.lid(9)), 'DIFFERENCE_REASON_REQUIRED'), 'a gap needs a reason');
SELECT pg_temp.go('clear_payout', format('{"movementId":"dbbb0000-0000-4000-8000-0000000000e2","lineId":"%s","differenceLabel":"correction","differenceNote":"bank fee"}', pg_temp.lid(9))::jsonb);
SELECT pg_temp.must((SELECT difference_amount = 20 AND link_type = 'driver_payout' FROM fleet.statement_lines WHERE id = pg_temp.lid(9)::uuid), 'linked with its gap, on a closed week, payout unchanged');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('clear_payout', '{"movementId":"dbbb0000-0000-4000-8000-0000000000e2","lineId":"%s"}')$q$, pg_temp.lid(8)), 'ALREADY_LINKED') OR pg_temp.refused(format($q$SELECT pg_temp.go('clear_payout', '{"movementId":"dbbb0000-0000-4000-8000-0000000000e2","lineId":"%s","differenceLabel":"timing","differenceNote":"abc"}')$q$, pg_temp.lid(8)), 'AMOUNT_MISMATCH'), 'one payout, one bank line');

-- 9. The pool.
SELECT pg_temp.must(pg_temp.refused($q$SELECT public.svc_bank_driver_match_pool('dbbb0000-0000-4000-8000-000000000001', '2026-01-01', '2026-12-31')$q$, '200 days'), 'never more than 200 days at once');
SELECT pg_temp.must(public.svc_bank_driver_match_pool('dbbb0000-0000-4000-8000-000000000001', '2026-12-01', '2026-12-31') = public.svc_bank_driver_match_pool('dbbb0000-0000-4000-8000-000000000001', '2026-12-01', '2026-12-31'), 'same data, same list');

-- 10. Where drivers pay: one account, filled in, never without its last 4.
INSERT INTO fleet.money_accounts (id, organization_id, kind, bank_name, nickname, last4) VALUES
  ('dbbb0000-0000-4000-8000-0000000000a3', 'dbbb0000-0000-4000-8000-000000000001', 'bank', 'Second Bank', 'Second', '0001');
CREATE FUNCTION pg_temp.acct(p_id text, p_number text, p_here boolean, p_seen int, p_branch text DEFAULT 'Town') RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.go('save_pay_account', jsonb_build_object('accountId', 'dbbb0000-0000-4000-8000-0000000000' || p_id, 'accountName', 'Check Fleet', 'branch', p_branch,
    'accountNumber', p_number, 'accountType', 'savings', 'driversPayHere', p_here, 'seenVersion', p_seen));
$$;
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.acct('a2', '11112222', true, 0)$q$, 'NOT_A_BANK_ACCOUNT'), 'drivers never pay into a card');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.acct('a1', '', true, 0)$q$, 'INVALID_DETAILS') AND pg_temp.refused($q$SELECT pg_temp.acct('a1', '11112222', true, 0, ' ')$q$, 'INVALID_DETAILS')
  AND pg_temp.refused($q$SELECT pg_temp.acct('a1', '1234', false, 0)$q$, 'INVALID_DETAILS') AND pg_temp.refused($q$SELECT pg_temp.acct('a1', '12 345 678', false, 0)$q$, 'INVALID_DETAILS'), 'every detail is needed, digits only');
SELECT pg_temp.must((pg_temp.acct('a1', '11112222', true, 0) ->> 'version') = '1', 'the first account is saved');
SELECT pg_temp.must((SELECT last4 = '2222' FROM fleet.money_accounts WHERE id = 'dbbb0000-0000-4000-8000-0000000000a1') AND (SELECT details_changed_at IS NULL FROM fleet.money_account_details WHERE account_id = 'dbbb0000-0000-4000-8000-0000000000a1'), 'last 4 follows the number; a first account is not a change');
SELECT pg_temp.must((pg_temp.acct('a1', '11112222', true, 0) ->> 'changed') = 'false', 'the same again changes nothing');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.acct('a1', '11113333', true, 0)$q$, 'STALE_DETAILS'), 'an old screen can''t save');
SELECT pg_temp.must((SELECT r ->> 'replacedId' LIKE '%a1' AND r ->> 'last4Before' = '2222' AND r ->> 'last4After' = '6666' FROM pg_temp.acct('a3', '55556666', true, 0) r), 'a second account replaces the first');
SELECT pg_temp.must((SELECT count(*) FILTER (WHERE drivers_pay_here) = 1 AND bool_and(details_changed_at IS NOT NULL) FILTER (WHERE drivers_pay_here) FROM fleet.money_account_details WHERE organization_id = 'dbbb0000-0000-4000-8000-000000000001'), 'one account, marked as changed');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.acct('a1', '11112222', true, 1)$q$, 'STALE_DETAILS'), 'the replaced account''s old screen can''t switch it back');
SELECT pg_temp.must(pg_temp.refused($q$UPDATE fleet.money_account_details SET drivers_pay_here = true WHERE organization_id = 'dbbb0000-0000-4000-8000-000000000001'$q$, 'one_pay_here'), 'never two, not even straight in the database');
SELECT pg_temp.must(pg_temp.refused($q$UPDATE fleet.money_accounts SET is_active = false WHERE id = 'dbbb0000-0000-4000-8000-0000000000a3'$q$, 'PAY_HERE_ACCOUNT')
  AND pg_temp.refused($q$UPDATE fleet.money_accounts SET bank_name = 'Other' WHERE id = 'dbbb0000-0000-4000-8000-0000000000a3'$q$, 'PAY_HERE_ACCOUNT')
  AND pg_temp.refused($q$UPDATE fleet.money_accounts SET last4 = '9999' WHERE id = 'dbbb0000-0000-4000-8000-0000000000a1'$q$, 'LAST4_FROM_DETAILS'), 'the account can''t be changed behind the details');

-- 11. "I sent it".
SELECT pg_temp.week('dbp-ana2', '2026-12-07', -400.00), pg_temp.week('dbp-ana2', '2026-12-14', -250.50), pg_temp.week('dbp-ana2', '2026-11-30', -99.00, true);
CREATE FUNCTION pg_temp.told(p_weeks text, p_total bigint, p_key text, p_more jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.go('save_notice', jsonb_build_object('driverId', 'dbp-ana2', 'driverIds', '["dbp-ana2"]'::jsonb, 'weeks', p_weeks::jsonb, 'seenTotalMinor', p_total,
    'sentOn', (now() AT TIME ZONE 'America/Jamaica')::date, 'clientKey', p_key) || p_more);
$$;
-- 11a. Only a reconciled week can be paid; until then it is pending, with no figure.
CREATE FUNCTION pg_temp.recon(p_week date, p_fuel text, p_trips text, p_line text DEFAULT 'rideshare') RETURNS void LANGUAGE sql AS $$
  INSERT INTO recon.week_runs (organization_id, service_line, week_key, state, main_line, desk_snapshot)
  VALUES ('dbbb0000-0000-4000-8000-000000000001', p_line, p_week, 'collecting', 'rideshare', jsonb_build_object('evaluation', jsonb_build_object('steps', jsonb_build_array(
    jsonb_build_object('id', 'fuel', 'status', p_fuel), jsonb_build_object('id', 'trips_earnings', 'status', p_trips), jsonb_build_object('id', 'settlement_preview', 'status', 'in_progress')))))
  ON CONFLICT (organization_id, service_line, week_key) DO UPDATE SET desk_snapshot = excluded.desk_snapshot;
$$;
CREATE FUNCTION pg_temp.info() RETURNS jsonb LANGUAGE sql AS $$ SELECT public.svc_driver_pay_info('dbbb0000-0000-4000-8000-000000000001', 'dbp-ana2', ARRAY['dbp-ana2']) $$;
SELECT pg_temp.must((SELECT i -> 'weeks' = '[]' AND i -> 'pendingWeeks' = '[{"week":"2026-12-07","toPay":true},{"week":"2026-12-14","toPay":true}]' FROM pg_temp.info() i), 'nothing reconciled yet: both open weeks are pending, the closed one is neither');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.told('["2026-12-07"]', 40000, 'dbp-key-0')$q$, 'WEEK_PENDING'), 'and "I sent it" is refused');
SELECT pg_temp.recon('2026-12-07', 'complete', 'complete'), pg_temp.recon('2026-12-14', 'in_progress', 'locked');
SELECT pg_temp.must((SELECT i -> 'weeks' = '[{"week":"2026-12-07","owedMinor":40000}]' AND i -> 'pendingWeeks' = '[{"week":"2026-12-14","toPay":true}]' FROM pg_temp.info() i), 'only the reconciled week has a figure');
SELECT pg_temp.must(NOT (pg_temp.info() ->> 'pendingWeeks' LIKE '%250%'), 'a pending week never carries its amount');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.told('["2026-12-07","2026-12-14"]', 65050, 'dbp-key-0')$q$, 'WEEK_PENDING'), 'a pending week can''t ride along with a ready one');
SELECT pg_temp.recon('2026-12-07', 'stale', 'locked');
SELECT pg_temp.must((SELECT i -> 'weeks' = '[]' FROM pg_temp.info() i), 'new data after the review: pending again');
UPDATE recon.week_runs SET desk_snapshot = '{"evaluation":{"steps":"odd"}}' WHERE organization_id = 'dbbb0000-0000-4000-8000-000000000001' AND week_key = '2026-12-07';
SELECT pg_temp.must((SELECT i -> 'weeks' = '[]' FROM pg_temp.info() i), 'an unreadable desk is not ready');
SELECT pg_temp.recon('2026-12-07', 'complete', 'complete'), pg_temp.recon('2026-12-14', 'complete', 'complete');
UPDATE public.organizations SET service_lines = ARRAY['rideshare', 'rush_delivery'], enabled_modules = '{"rush_delivery": true}' WHERE id = 'dbbb0000-0000-4000-8000-000000000001';
SELECT pg_temp.must((SELECT i -> 'weeks' = '[]' FROM pg_temp.info() i), 'two lines: both must be reconciled');
SELECT pg_temp.recon('2026-12-07', 'complete', 'complete', 'rush_delivery'), pg_temp.recon('2026-12-14', 'complete', 'complete', 'rush_delivery');
SELECT pg_temp.must((SELECT jsonb_array_length(i -> 'weeks') = 2 AND i -> 'pendingWeeks' = '[]' FROM pg_temp.info() i), 'both reconciled: both can be paid');

SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.told('["2026-12-07"]', 1, 'dbp-key-1')$q$, 'AMOUNT_CHANGED'), 'the amount is the server''s, not the phone''s');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.told('["2026-11-30"]', 9900, 'dbp-key-1')$q$, 'AMOUNT_CHANGED'), 'a closed week is not owed');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.told('["2026-12-07"]', 40000, 'dbp-key-1', '{"different":true}')$q$, 'RECEIPT_REQUIRED'), 'another amount needs the receipt');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.told('["2026-12-07"]', 40000, 'dbp-key-1', jsonb_build_object('sentOn', current_date + 2))$q$, 'INVALID_DAY')
  AND pg_temp.refused($q$SELECT pg_temp.told('["2026-12-07"]', 40000, 'dbp-key-1', jsonb_build_object('sentOn', current_date - 16))$q$, 'INVALID_DAY'), 'sent in the last 14 days');
CREATE TEMP TABLE t_owed AS SELECT driver_id, period_anchor, settlement_amount, row_version FROM ledger.driver_financial_periods WHERE driver_id = 'dbp-ana2';
CREATE TEMP TABLE t_note AS SELECT pg_temp.told('["2026-12-07"]', 40000, 'dbp-key-1') ->> 'id' AS id;
SELECT pg_temp.must((SELECT r ->> 'already' = 'true' AND r ->> 'id' = (SELECT id FROM t_note) FROM pg_temp.told('["2026-12-07"]', 40000, 'dbp-key-1') r), 'pressed twice is one message');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.told('["2026-12-07","2026-12-14"]', 65050, 'dbp-key-2')$q$, 'ALREADY_TOLD'), 'the same week twice is refused');
SELECT pg_temp.must(NOT EXISTS (SELECT driver_id, period_anchor, settlement_amount, row_version FROM ledger.driver_financial_periods WHERE driver_id = 'dbp-ana2' EXCEPT SELECT * FROM t_owed), 'and no balance moved');
SELECT pg_temp.must((SELECT jsonb_array_length(i -> 'weeks') = 2 AND i -> 'account' ->> 'accountNumber' = '55556666' AND (i -> 'account' ->> 'isNew')::boolean IS FALSE AND i -> 'notices' -> 0 ->> 'status' = 'sent'
  FROM public.svc_driver_pay_info('dbbb0000-0000-4000-8000-000000000001', 'dbp-ana2', ARRAY['dbp-ana2']) i), 'the driver sees weeks, account and their message');
SELECT pg_temp.must(public.svc_driver_pay_info('dbbb0000-0000-4000-8000-0000000000ff', 'dbp-ana2', ARRAY['dbp-ana2']) IS NULL, 'another company gives nothing');

-- Received: one save with the payment.
CREATE FUNCTION pg_temp.got(p_note text, p_amount bigint, p_week text, p_owed bigint, p_kept bigint DEFAULT 0) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.go('post_transfer', jsonb_build_object('driverId', 'dbp-ana2', 'source', 'notice', 'sourceId', p_note, 'amountMinor', p_amount, 'keptMinor', p_kept,
    'paidOn', (now() AT TIME ZONE 'America/Jamaica')::date, 'weeks', CASE WHEN p_week IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object('week', p_week, 'amountMinor', p_amount - p_kept, 'owedMinor', p_owed)) END));
$$;
SELECT pg_temp.must(pg_temp.refused(format('SELECT pg_temp.got(%L, 30000, ''2026-12-07'', 40000)', (SELECT id FROM t_note)), 'AMOUNT_MISMATCH'), 'only the amount they said');
SELECT pg_temp.must(pg_temp.refused(format('SELECT pg_temp.got(%L, 40000, ''2026-12-07'', 39000)', (SELECT id FROM t_note)), 'STALE_RESIDUAL') AND (SELECT status = 'sent' FROM fleet.driver_payment_notices WHERE organization_id = 'dbbb0000-0000-4000-8000-000000000001'), 'what they owe changed: nothing is saved');
CREATE TEMP TABLE t_got AS SELECT pg_temp.got((SELECT id FROM t_note), 40000, '2026-12-07', 40000) ->> 'paymentId' AS id;
SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
SELECT pg_temp.must((SELECT status = 'received' AND payment_id::text = (SELECT id FROM t_got) FROM fleet.driver_payment_notices WHERE organization_id = 'dbbb0000-0000-4000-8000-000000000001'), 'received and logged together');
SELECT pg_temp.settle('dbp-ana2'); SELECT pg_temp.owes('dbp-ana2', '2026-12-07', 0);
SELECT pg_temp.must(pg_temp.refused(format('SELECT pg_temp.got(%L, 40000, NULL, 0, 40000)', (SELECT id FROM t_note)), 'ALREADY_ANSWERED'), 'the second person can''t log it again');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('decline_notice', '{"noticeId":"%s","reason":"not there"}')$q$, (SELECT id FROM t_note)), 'ALREADY_ANSWERED'), 'nor say it did not come');
SELECT pg_temp.go('reverse_transfer', format('{"paymentId":"%s","reason":"wrong person"}', (SELECT id FROM t_got))::jsonb);
SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
SELECT pg_temp.must((SELECT status = 'sent' AND payment_id IS NULL AND reason = 'wrong person' FROM fleet.driver_payment_notices WHERE organization_id = 'dbbb0000-0000-4000-8000-000000000001'), 'reversed: the message waits again, with the reason');
SELECT pg_temp.settle('dbp-ana2'); SELECT pg_temp.owes('dbp-ana2', '2026-12-07', 400);
UPDATE ledger.driver_financial_periods SET closed_at = now(), status = 'closed' WHERE driver_id = 'dbp-ana2' AND period_anchor = '2026-12-07';
SELECT pg_temp.must((pg_temp.got((SELECT id FROM t_note), 40000, NULL, 0, 40000) ->> 'keptMinor') = '40000', 'after its week closed the money is kept');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.go('decline_notice', jsonb_build_object('noticeId', pg_temp.told('["2026-12-14"]', 25050, 'dbp-key-3') ->> 'id', 'reason', 'no'))$q$, 'REASON_REQUIRED'), 'not received needs a reason');
SELECT pg_temp.go('decline_notice', jsonb_build_object('noticeId', pg_temp.told('["2026-12-14"]', 25050, 'dbp-key-4', '{"different":true,"receiptKey":"fleet-docs/x/driver-docs/r.jpg"}') ->> 'id', 'reason', 'Not in the bank yet'));
SELECT pg_temp.must((SELECT status = 'not_received' AND amount_minor IS NULL FROM fleet.driver_payment_notices WHERE organization_id = 'dbbb0000-0000-4000-8000-000000000001' AND client_key = 'dbp-key-4'), 'not received, with the reason');
SELECT pg_temp.go('pay_seen', jsonb_build_object('driverId', 'dbp-ana2', 'noticeIds', (SELECT jsonb_agg(id) FROM fleet.driver_payment_notices WHERE organization_id = 'dbbb0000-0000-4000-8000-000000000001'), 'accountVersion', 2));
SELECT pg_temp.must((SELECT bool_and(driver_seen_at IS NOT NULL) FROM fleet.driver_payment_notices WHERE organization_id = 'dbbb0000-0000-4000-8000-000000000001') AND (SELECT version = 2 FROM fleet.driver_account_seen WHERE organization_id = 'dbbb0000-0000-4000-8000-000000000001'), 'opened once is enough');
INSERT INTO fleet.driver_payment_notices (organization_id, driver_id, weeks, amount_minor, sent_on, client_key, status, reason, answered_at)
  SELECT 'dbbb0000-0000-4000-8000-000000000001', 'dbp-ana2', '[{"week":"2026-12-14","owedMinor":1}]', 1, current_date, 'dbp-many-' || n, 'not_received', 'abc', now() FROM generate_series(1, 8) n;
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.told('["2026-12-14"]', 25050, 'dbp-key-6')$q$, 'TOO_MANY_TODAY'), '10 a day at most');
SELECT pg_temp.must((SELECT jsonb_array_length(x -> 'notices') = 0 FROM public.svc_bank_driver_match_pool('dbbb0000-0000-4000-8000-000000000001', '2026-12-01', '2026-12-31') x), 'only waiting messages can be matched');

-- Slice 3: the driver's own account (tests 34i and 35) ------------------------------------------------
CREATE FUNCTION pg_temp.own(p_number text, p_seen timestamptz, p_driver text DEFAULT 'dbp-ben', p_over jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.go('save_bank_account', jsonb_build_object('driverId', p_driver, 'driverIds', jsonb_build_array(p_driver), 'accountName', 'Ben Test', 'bankName', 'Test Bank',
    'branch', 'Main', 'accountNumber', p_number, 'accountType', 'savings', 'seen', p_seen) || p_over);
$$;
CREATE FUNCTION pg_temp.acct(p_driver text DEFAULT 'dbp-ben') RETURNS fleet.driver_bank_accounts LANGUAGE sql AS $$
  SELECT b FROM fleet.driver_bank_accounts b WHERE organization_id = 'dbbb0000-0000-4000-8000-000000000001' AND driver_id = p_driver;
$$;
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.own('12-345', NULL)$q$, 'INVALID_DETAILS') AND pg_temp.refused($q$SELECT pg_temp.own('12345', NULL, p_over => '{"branch":" "}')$q$, 'INVALID_DETAILS'), 'only digits, and every detail');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.own('12345678', NULL, 'dbp-nobody')$q$, 'DRIVER_NOT_FOUND'), 'only this company''s driver');
SELECT pg_temp.must((SELECT r ->> 'changed' = 'true' AND r ->> 'last4Before' IS NULL AND r ->> 'last4After' = '5678' FROM pg_temp.own('12345678', NULL) r), 'the driver adds it');
SELECT pg_temp.must((SELECT details_changed_at IS NOT NULL AND checked_at IS NULL FROM pg_temp.acct()), 'a new account still has to be checked');
SELECT pg_temp.must(pg_temp.own('12345678', NULL) ->> 'changed' = 'false', 'the same details again change nothing');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.own('99999999', NULL)$q$, 'STALE_DETAILS'), 'an old screen can''t save over it');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.go('check_bank_account', '{"driverIds":["dbp-ben"],"changedAt":"2026-01-01T00:00:00Z"}')$q$, 'STALE_DETAILS'), 'only the details on the screen can be ticked');
SELECT pg_temp.must((SELECT r ->> 'changed' = 'true' FROM pg_temp.go('check_bank_account', jsonb_build_object('driverIds', '["dbp-ben"]'::jsonb, 'changedAt', (pg_temp.acct()).details_changed_at)) r) AND (SELECT checked_at IS NOT NULL AND checked_by = 'dbbb0000-0000-4000-8000-0000000000c1' FROM pg_temp.acct()), 'checked with the driver, and by whom');
SELECT pg_temp.must((SELECT r ->> 'last4Before' = '5678' AND r ->> 'last4After' = '9999' FROM pg_temp.own('99999999', (pg_temp.acct()).updated_at) r) AND (SELECT checked_at IS NULL AND checked_by IS NULL FROM pg_temp.acct()), 'changed: the tick is gone');
SELECT pg_temp.must(NOT has_table_privilege('service_role', 'fleet.driver_bank_accounts', 'INSERT, UPDATE, DELETE') AND NOT has_table_privilege('service_role', 'public.fleet_driver_bank_accounts', 'INSERT, UPDATE, DELETE'), 'it changes only through these functions');
SELECT pg_temp.must((SELECT count(*) = 1 FROM cron.job WHERE jobname = 'driver-bank-accounts-clean-up' AND active), 'the clean-up is scheduled');

-- 34i. A driver who left
INSERT INTO auth.users (id, email) VALUES ('dbbb0000-0000-4000-8000-0000000000d1', 'dbp-left@example.test');
INSERT INTO fleet.drivers (id, organization_id, user_id, name, legacy_kv_id) VALUES
  ('dbbb0000-0000-4000-8000-0000000000d1', 'dbbb0000-0000-4000-8000-000000000001', 'dbbb0000-0000-4000-8000-0000000000d1', 'Left Test', 'driver:dbp-left');
INSERT INTO fleet.workforce_memberships (organization_id, user_id, service_line, status, ended_at) VALUES
  ('dbbb0000-0000-4000-8000-000000000001', 'dbbb0000-0000-4000-8000-0000000000d1', 'rideshare', 'ended', now() - interval '89 days');
SELECT pg_temp.own('44445555', NULL, 'dbbb0000-0000-4000-8000-0000000000d1');
CREATE FUNCTION pg_temp.stays(p_what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM fleet.clean_left_driver_bank_accounts();
  PERFORM pg_temp.must((pg_temp.acct('dbbb0000-0000-4000-8000-0000000000d1')).account_number = '44445555', p_what);
END $$;
SELECT pg_temp.stays('34i left 89 days ago: stays');
UPDATE fleet.workforce_memberships SET ended_at = now() - interval '91 days' WHERE user_id = 'dbbb0000-0000-4000-8000-0000000000d1';
SELECT pg_temp.week('dbbb0000-0000-4000-8000-0000000000d1', '2026-12-14', 10);
SELECT pg_temp.stays('34i the fleet owes them: stays');
UPDATE ledger.driver_financial_periods SET settlement_amount = -10 WHERE driver_id = 'dbbb0000-0000-4000-8000-0000000000d1';
SELECT pg_temp.stays('34i they owe the fleet: stays');
UPDATE ledger.driver_financial_periods SET settlement_amount = 0 WHERE driver_id = 'dbbb0000-0000-4000-8000-0000000000d1';
INSERT INTO fleet.driver_payment_notices (organization_id, driver_id, weeks, amount_minor, sent_on, client_key) VALUES
  ('dbbb0000-0000-4000-8000-000000000001', 'dbbb0000-0000-4000-8000-0000000000d1', '[{"week":"2026-12-14","owedMinor":1}]', 1, current_date, 'dbp-left-1');
SELECT pg_temp.stays('34i a message waits: stays');
DELETE FROM fleet.driver_payment_notices WHERE driver_id = 'dbbb0000-0000-4000-8000-0000000000d1';
SELECT fleet.clean_left_driver_bank_accounts();
SELECT pg_temp.must(pg_temp.acct('dbbb0000-0000-4000-8000-0000000000d1') IS NULL, '34i left 91 days ago and all settled: gone');
SELECT pg_temp.must((pg_temp.acct()).account_number = '99999999', '34i a driver who never left keeps theirs');

-- 23. "Not seen in the bank": its own company, so nothing above changes the answer.
INSERT INTO public.organizations (id, name, owner_id) VALUES ('dbbb0000-0000-4000-8000-000000000009', 'Not Seen Check Fleet', 'dbbb0000-0000-4000-8000-0000000000c1');
INSERT INTO fleet.drivers (id, organization_id, name, legacy_kv_id, payload_json) VALUES ('dbn-ana', 'dbbb0000-0000-4000-8000-000000000009', 'Ana Test', 'driver:dbn-ana', '{"driverId":"dbn-ana-old"}');
CREATE FUNCTION pg_temp.ns() RETURNS jsonb LANGUAGE sql AS $$ SELECT public.svc_bank_payments_not_seen('dbbb0000-0000-4000-8000-000000000009') $$;
CREATE FUNCTION pg_temp.ns_acct(p_n int, p_kind text DEFAULT 'bank') RETURNS void LANGUAGE sql AS $$
  INSERT INTO fleet.money_accounts (id, organization_id, kind, bank_name, nickname) VALUES (('dbbb0000-0000-4000-8000-0000000009a' || p_n)::uuid, 'dbbb0000-0000-4000-8000-000000000009', p_kind, 'Test Bank', 'Acct ' || p_n);
$$;
CREATE FUNCTION pg_temp.ns_file(p_n int, p_from date, p_to date) RETURNS void LANGUAGE sql AS $$
  INSERT INTO fleet.statement_uploads (organization_id, account_id, file_name, file_sha256, format, period_from, period_to)
  VALUES ('dbbb0000-0000-4000-8000-000000000009', ('dbbb0000-0000-4000-8000-0000000009a' || p_n)::uuid, 'f.csv', gen_random_uuid()::text, 'csv', p_from, p_to);
$$;
CREATE FUNCTION pg_temp.ns_move(p_n int, p_kind text, p_day date, p_method text DEFAULT 'Bank Transfer', p_status text DEFAULT 'posted', p_approval text DEFAULT 'none', p_driver text DEFAULT 'dbn-ana', p_week date DEFAULT '2026-10-26') RETURNS void LANGUAGE sql AS $$
  INSERT INTO ledger.settlement_movements (id, organization_id, driver_id, period_anchor, kind, amount_minor, method, idempotency_key, status, approval_state, metadata)
  VALUES (('dbbb0000-0000-4000-8000-0000000009' || p_n)::uuid, 'dbbb0000-0000-4000-8000-000000000009', p_driver, p_week, p_kind, p_n * 100, p_method, 'ns-' || p_n, p_status, p_approval, jsonb_build_object('paidOn', p_day));
$$;
SELECT pg_temp.ns_move(10, 'collect', '2026-11-01');
SELECT pg_temp.must(pg_temp.ns() ->> 'count' = '0', '23 no bank account: nothing is missing');
SELECT pg_temp.ns_acct(1);
SELECT pg_temp.must(pg_temp.ns() ->> 'count' = '0', '23 no statement: nothing is missing');
SELECT pg_temp.ns_file(1, '2026-11-01', '2026-11-10');
SELECT pg_temp.must((SELECT string_agg(x ->> 'stage', ',') FROM jsonb_array_elements(pg_temp.ns() -> 'items') x) = 'yet', '23 day 9: not in the bank yet');
SELECT pg_temp.ns_file(1, '2026-11-12', '2026-11-30');
SELECT pg_temp.must((SELECT string_agg(x ->> 'stage', ',') FROM jsonb_array_elements(pg_temp.ns() -> 'items') x) = 'yet', '23 a one-day gap in the statements: still only not yet');
SELECT pg_temp.ns_file(1, '2026-11-11', '2026-11-11');
SELECT pg_temp.must(pg_temp.ns() ->> 'count' = '1' AND pg_temp.ns() -> 'items' -> 0 @> '{"kind":"collect","driverName":"Ana Test","amountMinor":1000,"paidOn":"2026-11-01","weeks":["2026-10-26"],"waiting":false}'
  AND (pg_temp.ns() -> 'items' -> 0 ->> 'days')::int = (now() AT TIME ZONE 'America/Jamaica')::date - '2026-11-01'::date, '23 covered with no gap, over three files: listed');
SELECT pg_temp.ns_acct(2);
SELECT pg_temp.must(pg_temp.ns() ->> 'count' = '1', '23 a second account without a statement hides nothing');
UPDATE fleet.money_accounts SET is_active = false WHERE id = 'dbbb0000-0000-4000-8000-0000000009a2';
SELECT pg_temp.must(pg_temp.ns() ->> 'count' = '1', '23 an account no longer used does not count');
UPDATE fleet.money_accounts SET is_active = true WHERE id = 'dbbb0000-0000-4000-8000-0000000009a2';
SELECT pg_temp.ns_file(2, '2026-10-01', '2026-11-11');
SELECT pg_temp.ns_acct(3, 'card');
SELECT pg_temp.must(pg_temp.ns() ->> 'count' = '1', '23 both accounts covered; a card needs no statement');
SELECT pg_temp.ns_file(2, '2026-11-12', '2026-11-30');
SELECT pg_temp.ns_move(11, 'collect', '2026-11-02', 'Cash'), pg_temp.ns_move(12, 'collect', '2026-11-02', NULL),
  pg_temp.ns_move(13, 'pay', '2026-11-03', 'Bank Transfer', 'posted', 'none', 'dbn-ana-old', '2026-11-02'), pg_temp.ns_move(14, 'pay', '2026-11-04', 'Bank Transfer', 'pending', 'pending', 'dbn-ana', '2026-11-09'),
  pg_temp.ns_move(15, 'pay', '2026-11-05', 'Bank Transfer', 'pending'), pg_temp.ns_move(16, 'pay', '2026-11-06', 'Cash'),
  pg_temp.ns_move(17, 'collect', '2026-11-07', 'Bank Transfer', 'void'), pg_temp.ns_move(18, 'collect', '2026-11-08'), pg_temp.ns_move(19, 'reverse', '2026-11-08'), pg_temp.ns_move(20, 'collect', '2026-11-28');
UPDATE ledger.settlement_movements SET reverses_movement_id = 'dbbb0000-0000-4000-8000-000000000918' WHERE id = 'dbbb0000-0000-4000-8000-000000000919';
SELECT pg_temp.must((SELECT string_agg(x ->> 'amountMinor', ',') FROM jsonb_array_elements(pg_temp.ns() -> 'items') x) = '1000,1300,1500', '23 not cash, not reversed, not waiting for approval, not too new; oldest first');
SELECT pg_temp.must(pg_temp.ns() @> '{"count":3,"fromDrivers":1,"toDrivers":2}' AND pg_temp.ns() -> 'items' -> 1 @> '{"kind":"payout","driverName":"Ana Test"}' AND pg_temp.ns() -> 'items' -> 2 @> '{"waiting":true}', '23 counts, a second driver id, a payout still waiting');
-- Found and linked: gone. Unlinked: back.
INSERT INTO fleet.statement_lines (id, organization_id, account_id, upload_id, posted_on, description, display_text, amount, fingerprint, kind, status)
SELECT v.id::uuid, 'dbbb0000-0000-4000-8000-000000000009', 'dbbb0000-0000-4000-8000-0000000009a1', (SELECT id FROM fleet.statement_uploads WHERE organization_id = 'dbbb0000-0000-4000-8000-000000000009' LIMIT 1), '2026-11-20', 'X', 'X', v.amt, v.id, 'other_in', 'to_review'
FROM (VALUES ('dbbb0000-0000-4000-8000-0000000009b1', 10), ('dbbb0000-0000-4000-8000-0000000009b2', -13)) v(id, amt);
SELECT public.svc_driver_money('link_transfer', '{"org":"dbbb0000-0000-4000-8000-000000000009","lineId":"dbbb0000-0000-4000-8000-0000000009b1","movementIds":["dbbb0000-0000-4000-8000-000000000910"]}');
SELECT public.svc_driver_money('clear_payout', '{"org":"dbbb0000-0000-4000-8000-000000000009","lineId":"dbbb0000-0000-4000-8000-0000000009b2","movementId":"dbbb0000-0000-4000-8000-000000000913"}');
SELECT pg_temp.must(pg_temp.ns() @> '{"count":1,"fromDrivers":0,"toDrivers":1}', '23 found and linked: off the list');
SELECT public.svc_driver_money('unlink_line', '{"org":"dbbb0000-0000-4000-8000-000000000009","lineId":"dbbb0000-0000-4000-8000-0000000009b1"}');
SELECT pg_temp.must(pg_temp.ns() @> '{"count":2,"fromDrivers":1}', '23 unlinked again: back on the list');
-- One transfer over two weeks is one payment.
INSERT INTO fleet.driver_payments (id, organization_id, driver_id, amount_minor, kept_minor, paid_on, source, source_id) VALUES
  ('dbbb0000-0000-4000-8000-0000000009d1', 'dbbb0000-0000-4000-8000-000000000009', 'dbn-ana', 5000, 5000, '2026-11-02', 'notice', 'ns');
SELECT pg_temp.must(pg_temp.ns() @> '{"count":3,"fromDrivers":2}' AND EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.ns() -> 'items') x WHERE x @> '{"kind":"transfer","amountMinor":5000,"weeks":[]}'), '23 a transfer the driver told about is one payment, kept money included');
SELECT pg_temp.must(public.svc_bank_payments_not_seen('dbbb0000-0000-4000-8000-000000000001') ->> 'count' = '0', '23 another company sees none of it');

SET CONSTRAINTS ALL IMMEDIATE;
SELECT 'driver bank payments checks passed' AS result;
ROLLBACK;

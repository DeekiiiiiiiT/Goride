-- Driver bank payments, slice 1 (docs/plans/driver-bank-payments.md). Made-up company, drivers and money.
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
SELECT pg_temp.week('dbp-ana', '2026-12-07', -2000.00), pg_temp.week('dbp-ana', '2026-12-14', -2351.89),
  pg_temp.week('dbp-ana', '2026-11-30', -900.00, true), pg_temp.week('dbp-ben', '2026-12-07', 800.00), pg_temp.week('dbp-ben', '2026-11-30', 500.00, true);

-- 1. Only the server can touch any of it.
SELECT pg_temp.must(NOT EXISTS (
  SELECT 1 FROM information_schema.role_table_grants WHERE grantee IN ('anon', 'authenticated', 'PUBLIC')
    AND (table_name IN ('driver_bank_accounts', 'driver_payments', 'driver_payment_parts', 'driver_reference_codes', 'fleet_driver_bank_accounts',
      'fleet_driver_payments', 'fleet_driver_payment_parts', 'fleet_driver_reference_codes')
      OR (table_schema = 'public' AND table_name IN ('settlement_movements', 'settlement_runs', 'settlement_run_rows', 'driver_financial_periods')))
), 'no app user has rights on driver money or bank accounts');
SELECT pg_temp.must(NOT EXISTS (
  SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.proname IN ('svc_driver_money', 'svc_bank_driver_match_pool', 'svc_ensure_driver_codes', 'svc_finish_wallet_records', 'post_driver_transfer',
    'link_driver_transfer', 'unlink_driver_line', 'reverse_driver_transfer', 'use_kept_driver_money', 'give_back_kept_driver_money', 'clear_driver_payout', 'bank_driver_match_pool')
    AND (has_function_privilege('anon', p.oid, 'execute') OR has_function_privilege('authenticated', p.oid, 'execute'))
), 'no app user can run the money functions');
SELECT pg_temp.must(NOT EXISTS (
  SELECT 1 FROM pg_policies WHERE schemaname = 'ledger' AND tablename IN ('settlement_movements', 'driver_financial_periods', 'settlement_runs', 'settlement_run_rows') AND qual LIKE '%jwt_org_id%'
), 'a company id in a sign-in opens no money rows');
SELECT pg_temp.must(NOT EXISTS (
  SELECT column_name FROM information_schema.columns WHERE table_schema = 'fleet' AND table_name = t.x
  EXCEPT SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'fleet_' || t.x
), 'the view has every column of ' || t.x) FROM (VALUES ('driver_bank_accounts'), ('driver_payments'), ('driver_payment_parts'), ('driver_reference_codes')) t(x);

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

CREATE TEMP TABLE t_pay AS SELECT 1 AS n, pg_temp.go('post_transfer', format('{"driverId":"dbp-ana","amountMinor":300000,"paidOn":"2026-12-22","source":"line","sourceId":"%1$s","lineId":"%1$s","weeks":[{"week":"2026-12-14","amountMinor":100000,"owedMinor":235189},{"week":"2026-12-07","amountMinor":200000,"owedMinor":200000}]}', pg_temp.lid(1))::jsonb) AS r;
SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
SELECT pg_temp.must((SELECT count(*) = 2 AND sum(amount_minor) = 300000 AND bool_and(kind = 'collect' AND status = 'posted' AND metadata ->> 'paidOn' = '2026-12-22') FROM ledger.settlement_movements WHERE driver_id = 'dbp-ana'), 'two collects on the bank day');
SELECT pg_temp.must((SELECT status = 'linked' AND link_type = 'driver_transfer' AND link_id = (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 1) FROM fleet.statement_lines WHERE id = pg_temp.lid(1)::uuid), 'the line is linked in the same save');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('post_transfer', '{"driverId":"dbp-ana","amountMinor":300000,"keptMinor":300000,"paidOn":"2026-12-22","source":"line","sourceId":"%1$s","lineId":"%1$s"}')$q$, pg_temp.lid(1)), 'ALREADY_LOGGED'), 'pressed twice is one payment');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('post_transfer', '{"driverId":"dbp-ana","amountMinor":300000,"paidOn":"2026-12-22","source":"line","sourceId":"%1$s","lineId":"%1$s","weeks":[{"week":"2026-12-14","amountMinor":100000}],"keptMinor":200000}')$q$, pg_temp.lid(11)), 'WEEK_UPDATING'), 'a week still updating takes no more money');
SELECT pg_temp.settle('dbp-ana');
SELECT pg_temp.owes('dbp-ana', '2026-12-07', 0), pg_temp.owes('dbp-ana', '2026-12-14', 1351.89);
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
SELECT pg_temp.owes('dbp-ana', '2026-12-07', 2000), pg_temp.owes('dbp-ana', '2026-12-14', 2351.89);

-- 6. Too much money: the extra is kept, used once, given back once.
INSERT INTO t_pay SELECT 2, pg_temp.go('post_transfer', format('{"driverId":"dbp-ana","amountMinor":500000,"keptMinor":64811,"paidOn":"2026-12-22","source":"line","sourceId":"%1$s","lineId":"%1$s","weeks":[{"week":"2026-12-07","amountMinor":200000},{"week":"2026-12-14","amountMinor":235189}]}', pg_temp.lid(2))::jsonb);
SELECT pg_temp.settle('dbp-ana');
SELECT pg_temp.owes('dbp-ana', '2026-12-07', 0), pg_temp.owes('dbp-ana', '2026-12-14', 300);
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('use_kept', '{"paymentId":"%s","week":"2026-12-14","amountMinor":40000,"seenKeptMinor":64811}')$q$, (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2)), 'OVER_OWED'), 'kept money never puts a week over');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('use_kept', '{"paymentId":"%s","week":"2026-11-30","amountMinor":100,"seenKeptMinor":64811}')$q$, (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2)), 'PERIOD_FROZEN'), 'kept money never goes on a closed week');
SELECT pg_temp.go('use_kept', format('{"paymentId":"%s","week":"2026-12-14","amountMinor":30000,"seenKeptMinor":64811}', (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2))::jsonb);
SELECT pg_temp.settle('dbp-ana');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('use_kept', '{"paymentId":"%s","week":"2026-12-14","amountMinor":30000,"seenKeptMinor":64811}')$q$, (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2)), 'KEPT_CHANGED'), 'kept money is used once');
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('give_back', '{"paymentId":"%s","lineId":"%s","seenKeptMinor":34811}')$q$, (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2), pg_temp.lid(8)), 'OVER_KEPT'), 'never more back than is kept');
SELECT pg_temp.go('give_back', format('{"paymentId":"%s","lineId":"%s","seenKeptMinor":34811}', (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2), pg_temp.lid(7))::jsonb);
SELECT pg_temp.must(pg_temp.refused(format($q$SELECT pg_temp.go('give_back', '{"paymentId":"%s","amountMinor":100,"seenKeptMinor":14811,"reason":""}')$q$, (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2)), 'REASON_REQUIRED'), 'cash back needs a reason');
SELECT pg_temp.go('give_back', format('{"paymentId":"%s","amountMinor":14811,"seenKeptMinor":14811,"reason":"handed over cash"}', (SELECT r ->> 'paymentId' FROM t_pay WHERE n = 2))::jsonb);
SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
SELECT pg_temp.must((SELECT kept_minor = 0 AND returned_minor = 34811 FROM fleet.driver_payments WHERE id = (SELECT (r ->> 'paymentId')::uuid FROM t_pay WHERE n = 2)), 'nothing is left to use');
SELECT pg_temp.go('unlink_line', format('{"lineId":"%s"}', pg_temp.lid(7))::jsonb);
SELECT pg_temp.must((SELECT kept_minor = 20000 AND returned_minor = 14811 FROM fleet.driver_payments WHERE id = (SELECT (r ->> 'paymentId')::uuid FROM t_pay WHERE n = 2)), 'unlinking a return puts it back in kept');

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
INSERT INTO ledger.settlement_movements (id, organization_id, driver_id, period_anchor, kind, amount_minor, method, idempotency_key, status, approval_state) VALUES
  ('dbbb0000-0000-4000-8000-0000000000e1', 'dbbb0000-0000-4000-8000-000000000001', 'dbp-ben', '2026-12-07', 'pay', 80000, 'Bank Transfer', 'dbp-p1', 'pending', 'pending'),
  ('dbbb0000-0000-4000-8000-0000000000e2', 'dbbb0000-0000-4000-8000-000000000001', 'dbp-ben', '2026-11-30', 'pay', 50000, 'Bank Transfer', 'dbp-p2', 'posted', 'none');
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
SET CONSTRAINTS ALL IMMEDIATE;
SELECT 'driver bank payments checks passed' AS result;
ROLLBACK;

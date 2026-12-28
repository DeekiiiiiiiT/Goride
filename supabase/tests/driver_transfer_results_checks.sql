-- Driver transfers: exact, short, over, or not in the bank (docs/plans/driver-transfer-results.md S1 to S17).
-- Made-up company, drivers and money. Everything is rolled back. Fails loudly on the first wrong answer.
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
CREATE FUNCTION pg_temp.line(p_n int, p_amount numeric, p_day date DEFAULT '2026-12-22', p_acct uuid DEFAULT 'dccc0000-0000-4000-8000-0000000000a1') RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO fleet.statement_lines (id, organization_id, account_id, upload_id, posted_on, description, display_text, amount, fingerprint, kind, status)
  VALUES (('dccc0000-0000-4000-8000-' || lpad((1000 + p_n)::text, 12, '0'))::uuid, 'dccc0000-0000-4000-8000-000000000001', p_acct,
    'dccc0000-0000-4000-8000-0000000000b1', p_day, 'TRANSFER ' || p_n, 'Transfer ' || p_n, p_amount, 'dtr-' || p_n,
    CASE WHEN p_amount > 0 THEN 'other_in' ELSE 'spending' END, 'to_review') RETURNING id;
$$;
CREATE FUNCTION pg_temp.lid(p_n int) RETURNS text LANGUAGE sql AS $$ SELECT 'dccc0000-0000-4000-8000-' || lpad((1000 + p_n)::text, 12, '0') $$;
CREATE FUNCTION pg_temp.week(p_driver text, p_week date, p_amt numeric, p_closed boolean DEFAULT false) RETURNS void LANGUAGE sql AS $$
  INSERT INTO ledger.driver_financial_periods (driver_id, organization_id, period_anchor, period_end, settlement_amount, status, closed_at)
  VALUES (p_driver, 'dccc0000-0000-4000-8000-000000000001', p_week, p_week + 6, p_amt,
    CASE WHEN p_closed THEN 'closed' ELSE 'open' END, CASE WHEN p_closed THEN now() END);
$$;
-- The server finishes the wallet record and the week after a save; here only its last step.
CREATE FUNCTION pg_temp.settle(p_driver text) RETURNS void LANGUAGE sql AS $$
  SELECT public.svc_finish_wallet_records('dccc0000-0000-4000-8000-000000000001',
    (SELECT array_agg(id) FROM ledger.settlement_movements WHERE driver_id = p_driver AND metadata ->> 'walletPending' = 'true'));
$$;
CREATE FUNCTION pg_temp.owes(p_driver text, p_week date, p_amt numeric) RETURNS void LANGUAGE sql AS $$
  UPDATE ledger.driver_financial_periods SET settlement_amount = -p_amt WHERE driver_id = p_driver AND period_anchor = p_week;
$$;
CREATE FUNCTION pg_temp.go(p_action text, p jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.svc_driver_money(p_action, p || '{"org":"dccc0000-0000-4000-8000-000000000001","actor":"dccc0000-0000-4000-8000-0000000000c1"}');
$$;


INSERT INTO auth.users (id, email) VALUES ('dccc0000-0000-4000-8000-0000000000c1', 'dtr-owner@example.test');
INSERT INTO public.organizations (id, name, owner_id) VALUES
  ('dccc0000-0000-4000-8000-000000000001', 'Transfer Check Fleet', 'dccc0000-0000-4000-8000-0000000000c1');
INSERT INTO fleet.drivers (id, organization_id, name, legacy_kv_id)
SELECT 'dtr-' || x, 'dccc0000-0000-4000-8000-000000000001', initcap(x) || ' Test', 'driver:dtr-' || x
FROM unnest(array['ana', 'ben', 'cat', 'dan', 'eve', 'fay', 'gus', 'hal', 'ivy', 'jon', 'kay']) x;
INSERT INTO fleet.money_accounts (id, organization_id, kind, bank_name, nickname) VALUES
  ('dccc0000-0000-4000-8000-0000000000a1', 'dccc0000-0000-4000-8000-000000000001', 'bank', 'Test Bank', 'Main');
INSERT INTO fleet.statement_uploads (id, organization_id, account_id, file_name, file_sha256, format)
VALUES ('dccc0000-0000-4000-8000-0000000000b1', 'dccc0000-0000-4000-8000-000000000001', 'dccc0000-0000-4000-8000-0000000000a1', 'check.csv', 'dtr-check', 'csv');

CREATE FUNCTION pg_temp.flush() RETURNS void LANGUAGE plpgsql AS $$ BEGIN SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED; END $$;
-- A payment with no bank line: the driver said it, the fleet confirmed it. weeks = [[week, minor], ...]
CREATE FUNCTION pg_temp.confirmed(p_driver text, p_amount bigint, p_kept bigint, p_weeks jsonb) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v_n uuid; v_p uuid;
BEGIN
  INSERT INTO fleet.driver_payment_notices (organization_id, driver_id, weeks, amount_minor, sent_on, client_key)
  VALUES ('dccc0000-0000-4000-8000-000000000001', p_driver, '[{"week":"2026-12-14","owedMinor":1}]', p_amount, '2026-12-21', gen_random_uuid()::text) RETURNING id INTO v_n;
  v_p := (pg_temp.go('post_transfer', jsonb_build_object('driverId', p_driver, 'amountMinor', p_amount, 'keptMinor', p_kept, 'paidOn', '2026-12-21', 'source', 'notice', 'sourceId', v_n,
    'weeks', (SELECT coalesce(jsonb_agg(jsonb_build_object('week', w ->> 0, 'amountMinor', (w ->> 1)::bigint)), '[]') FROM jsonb_array_elements(p_weeks) w))) ->> 'paymentId')::uuid;
  PERFORM pg_temp.settle(p_driver);
  PERFORM pg_temp.flush();
  RETURN v_p;
END $$;
CREATE FUNCTION pg_temp.fix(p_pay uuid, p_seen bigint, p_line int) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.go('settle_transfer', jsonb_build_object('paymentId', p_pay, 'seenAmountMinor', p_seen, 'lineId', pg_temp.lid(p_line))) $$;
-- What a driver was credited on a week: collects still standing.
CREATE FUNCTION pg_temp.credited(p_driver text, p_week date) RETURNS bigint LANGUAGE sql AS $$
  SELECT coalesce(sum(amount_minor), 0)::bigint FROM ledger.settlement_movements WHERE driver_id = p_driver AND period_anchor = p_week AND kind = 'collect' AND status = 'posted' $$;
CREATE FUNCTION pg_temp.close(p_driver text, p_week date) RETURNS void LANGUAGE sql AS $$
  UPDATE ledger.driver_financial_periods SET status = 'closed', closed_at = now(), settlement_amount = 0 WHERE driver_id = p_driver AND period_anchor = p_week $$;
CREATE FUNCTION pg_temp.pay(p uuid) RETURNS fleet.driver_payments LANGUAGE sql AS $$ SELECT * FROM fleet.driver_payments WHERE id = p $$;
CREATE TEMP TABLE t(k text PRIMARY KEY, id uuid, r jsonb);

-- S1. Short, week open.
SELECT pg_temp.week('dtr-ana', '2026-12-14', -10000), pg_temp.line(1, 9500);
INSERT INTO t(k, id) VALUES ('s1', pg_temp.confirmed('dtr-ana', 1000000, 0, '[["2026-12-14",1000000]]'));
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.go('link_transfer', jsonb_build_object('paymentId', (SELECT id FROM t WHERE k='s1'), 'lineId', pg_temp.lid(1)))$q$, 'AMOUNT_MISMATCH'), 'S1 a plain link never hides a gap');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.fix((SELECT id FROM t WHERE k='s1'), 900000, 1)$q$, 'STALE_RESIDUAL'), 'S8 a stale amount is refused');
UPDATE t SET r = pg_temp.fix(id, 1000000, 1) WHERE k = 's1';
SELECT pg_temp.flush();
SELECT pg_temp.must(pg_temp.credited('dtr-ana', '2026-12-14') = 950000, 'S1 the week is credited what arrived');
SELECT pg_temp.must((SELECT p.amount_minor = 950000 AND p.logged_minor = 1000000 AND p.short_minor = 0 AND p.status = 'posted' FROM t, pg_temp.pay(t.id) p WHERE k = 's1'), 'S1 the payment says what arrived');
SELECT pg_temp.must((SELECT status = 'linked' AND difference_amount = -500 AND difference_label = 'correction' AND difference_note = 'Logged as J$10,000.00' FROM fleet.statement_lines WHERE id = pg_temp.lid(1)::uuid), 'S1 the line keeps the gap');
SELECT pg_temp.must((SELECT status = 'received' AND payment_id = (SELECT id FROM t WHERE k='s1') AND driver_seen_at IS NULL FROM fleet.driver_payment_notices WHERE driver_id = 'dtr-ana'), 'S1 the message stays received');
SELECT pg_temp.must((SELECT count(*) = 1 FROM ledger.settlement_movements WHERE driver_id = 'dtr-ana' AND kind = 'reverse'), 'S1 the first record is reversed, not edited');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.fix((SELECT id FROM t WHERE k='s1'), 1000000, 1)$q$, 'WEEK_UPDATING'), 'S8 pressed again at once changes nothing');
SELECT pg_temp.settle('dtr-ana');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.fix((SELECT id FROM t WHERE k='s1'), 1000000, 1)$q$, 'STALE_RESIDUAL'), 'S8 pressed again later changes nothing');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.fix((SELECT id FROM t WHERE k='s1'), 950000, 1)$q$, 'LINE_HANDLED'), 'S8 the used line is refused');
SELECT pg_temp.must((SELECT (n ->> 'arrivedMinor')::bigint = 950000 AND (n ->> 'amountMinor')::bigint = 1000000
  FROM jsonb_array_elements(public.svc_driver_pay_info('dccc0000-0000-4000-8000-000000000001', 'dtr-ana', array['dtr-ana']) -> 'notices') n), 'D1 the driver is told what arrived');
-- S14. Unlinked, then the right line.
SELECT pg_temp.line(2, 9800), pg_temp.go('unlink_line', jsonb_build_object('lineId', pg_temp.lid(1)));
SELECT pg_temp.must((SELECT p.status = 'posted' AND p.amount_minor = 950000 FROM t, pg_temp.pay(t.id) p WHERE k = 's1') AND pg_temp.credited('dtr-ana', '2026-12-14') = 950000, 'S14 unlinking moves no money');
SELECT pg_temp.fix(id, 950000, 2) FROM t WHERE k = 's1';
SELECT pg_temp.flush();
SELECT pg_temp.must((SELECT p.amount_minor = 980000 AND p.kept_minor = 30000 AND p.logged_minor = 1000000 FROM t, pg_temp.pay(t.id) p WHERE k = 's1'), 'S14 the next line corrects it again');

-- S2. Over, week open.
SELECT pg_temp.week('dtr-ben', '2026-12-14', -10000), pg_temp.line(3, 10250.50);
INSERT INTO t(k, id) VALUES ('s2', pg_temp.confirmed('dtr-ben', 1000000, 0, '[["2026-12-14",1000000]]'));
SELECT pg_temp.fix(id, 1000000, 3) FROM t WHERE k = 's2';
SELECT pg_temp.flush();
SELECT pg_temp.must((SELECT p.kept_minor = 25050 AND p.amount_minor = 1025050 FROM t, pg_temp.pay(t.id) p WHERE k = 's2') AND pg_temp.credited('dtr-ben', '2026-12-14') = 1000000, 'S2 the extra is kept, the week does not change');

-- S3, S4, S7. The week closed since.
SELECT pg_temp.week('dtr-cat', '2026-12-14', -10000), pg_temp.line(4, 9500), pg_temp.line(5, 10100);
INSERT INTO t(k, id) VALUES ('s3', pg_temp.confirmed('dtr-cat', 1000000, 0, '[["2026-12-14",1000000]]'));
SELECT pg_temp.close('dtr-cat', '2026-12-14');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.fix((SELECT id FROM t WHERE k='s3'), 1000000, 4)$q$, 'NO_OPEN_WEEK'), 'S7 no open week: refused');
SELECT pg_temp.must((SELECT p.amount_minor = 1000000 FROM t, pg_temp.pay(t.id) p WHERE k = 's3') AND (SELECT status = 'to_review' FROM fleet.statement_lines WHERE id = pg_temp.lid(4)::uuid), 'S7 nothing changed');
SELECT pg_temp.week('dtr-cat', '2026-12-21', -300);
UPDATE ledger.driver_financial_periods SET metadata = '{"financeCore":{"correctionLines":[{"kind":"maintenance_payback","sourceWeek":"2026-12-21","amount":120,"sentence":"x"}],"postedAdjustments":120,"other":1}}' WHERE driver_id = 'dtr-cat' AND period_anchor = '2026-12-21';
CREATE TEMP TABLE t_cat AS SELECT w.* FROM ledger.driver_financial_periods w WHERE driver_id = 'dtr-cat' AND period_anchor = '2026-12-14';
UPDATE t SET r = pg_temp.fix(id, 1000000, 4) WHERE k = 's3';
SELECT pg_temp.flush();
SELECT pg_temp.must((SELECT to_jsonb(w) = to_jsonb(c) FROM ledger.driver_financial_periods w, t_cat c WHERE w.id = c.id) AND pg_temp.credited('dtr-cat', '2026-12-14') = 1000000, 'S3 the closed week is exactly as it was');
SELECT pg_temp.must((SELECT count(*) = 1 AND min(amount_minor) = -50000 AND min(period_anchor) = '2026-12-21' FROM ledger.settlement_movements WHERE driver_id = 'dtr-cat' AND kind = 'correction'), 'S3 the open week owes the gap');
SELECT pg_temp.must((SELECT (metadata -> 'financeCore' ->> 'postedAdjustments')::numeric = -380 AND jsonb_array_length(metadata -> 'financeCore' -> 'correctionLines') = 2 AND metadata -> 'financeCore' ->> 'other' = '1'
  AND metadata -> 'financeCore' -> 'correctionLines' -> 1 ->> 'sentence' = 'Bank transfer of 21 Dec: J$500.00 short' FROM ledger.driver_financial_periods WHERE driver_id = 'dtr-cat' AND period_anchor = '2026-12-21'), 'S3 the correction line is on the week, the others stay');
SELECT pg_temp.must((SELECT p.amount_minor = 950000 AND p.short_minor = 50000 FROM t, pg_temp.pay(t.id) p WHERE k = 's3') AND (SELECT r ->> 'correctionWeek' = '2026-12-21' FROM t WHERE k = 's3'), 'S3 the payment says what is short');
SELECT pg_temp.settle('dtr-cat');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.go('reverse_transfer', jsonb_build_object('paymentId', (SELECT id FROM t WHERE k='s3'), 'reason', 'check'))$q$, 'CORRECTED'), 'S3 a corrected payment is not simply reversed');
-- S12, S13 on the same one: later the bank sends all of it back.
SELECT pg_temp.line(6, -9500), pg_temp.line(7, -9000);
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.go('settle_transfer', jsonb_build_object('paymentId', (SELECT id FROM t WHERE k='s3'), 'seenAmountMinor', 950000, 'reason', 'It is not in the bank'))$q$, 'ALREADY_LINKED'), 'S12 a payment the bank shows did come');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.go('settle_transfer', jsonb_build_object('paymentId', (SELECT id FROM t WHERE k='s3'), 'seenAmountMinor', 950000, 'sentBackLineId', pg_temp.lid(7), 'reason', 'The bank sent it back'))$q$, 'AMOUNT_MISMATCH'), 'S13 another amount is not this one sent back');
SELECT pg_temp.go('settle_transfer', jsonb_build_object('paymentId', id, 'seenAmountMinor', 950000, 'sentBackLineId', pg_temp.lid(6), 'reason', 'The bank sent it back')) FROM t WHERE k = 's3';
SELECT pg_temp.flush();
SELECT pg_temp.must((SELECT sum(amount_minor) = -1000000 FROM ledger.settlement_movements WHERE driver_id = 'dtr-cat' AND kind = 'correction') AND pg_temp.credited('dtr-cat', '2026-12-14') = 1000000, 'S13 closed week: all of it is owed again, once');
SELECT pg_temp.must((SELECT p.amount_minor = 0 AND p.short_minor = 1000000 AND p.sent_back_at IS NOT NULL FROM t, pg_temp.pay(t.id) p WHERE k = 's3'), 'S13 the payment is worth nothing now');
SELECT pg_temp.must((SELECT bool_and(status = 'linked') AND count(DISTINCT link_type) = 2 FROM fleet.statement_lines WHERE link_id = (SELECT id::text FROM t WHERE k='s3')), 'S13 both lines are settled');
SELECT pg_temp.must((SELECT status = 'not_received' AND reason = 'The bank sent it back' AND payment_id IS NULL FROM fleet.driver_payment_notices WHERE driver_id = 'dtr-cat'), 'S13 the driver is told');
SELECT pg_temp.must(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.svc_bank_driver_match_pool('dccc0000-0000-4000-8000-000000000001', '2026-12-01', '2026-12-31') -> 'transfers') x WHERE x ->> 'id' = (SELECT id::text FROM t WHERE k='s3')), 'S13 it is never offered again');
SELECT pg_temp.week('dtr-dan', '2026-12-14', -10000), pg_temp.week('dtr-dan', '2026-12-21', -1);
INSERT INTO t(k, id) VALUES ('s4', pg_temp.confirmed('dtr-dan', 1000000, 0, '[["2026-12-14",1000000]]'));
SELECT pg_temp.close('dtr-dan', '2026-12-14');
SELECT pg_temp.fix(id, 1000000, 5) FROM t WHERE k = 's4';
SELECT pg_temp.flush();
SELECT pg_temp.must((SELECT p.kept_minor = 10000 FROM t, pg_temp.pay(t.id) p WHERE k = 's4') AND NOT EXISTS (SELECT 1 FROM ledger.settlement_movements WHERE driver_id = 'dtr-dan' AND kind <> 'collect'), 'S4 closed week, over: only kept');

-- S5. Kept money goes first. S6. Then open weeks, then closed ones.
SELECT pg_temp.week('dtr-eve', '2026-12-07', -3000), pg_temp.week('dtr-eve', '2026-12-14', -2000), pg_temp.line(8, 5100), pg_temp.line(9, 2500);
INSERT INTO t(k, id) VALUES ('s5', pg_temp.confirmed('dtr-eve', 540000, 40000, '[["2026-12-07",300000],["2026-12-14",200000]]'));
SELECT pg_temp.fix(id, 540000, 8) FROM t WHERE k = 's5';
SELECT pg_temp.flush();
SELECT pg_temp.must((SELECT p.kept_minor = 10000 FROM t, pg_temp.pay(t.id) p WHERE k = 's5') AND NOT EXISTS (SELECT 1 FROM ledger.settlement_movements WHERE driver_id = 'dtr-eve' AND kind = 'reverse'), 'S5 only the kept money went down');
SELECT pg_temp.go('unlink_line', jsonb_build_object('lineId', pg_temp.lid(8))), pg_temp.close('dtr-eve', '2026-12-07');
SELECT pg_temp.fix(id, 510000, 9) FROM t WHERE k = 's5';
SELECT pg_temp.flush();
SELECT pg_temp.must(pg_temp.credited('dtr-eve', '2026-12-14') = 0 AND pg_temp.credited('dtr-eve', '2026-12-07') = 300000, 'S6 the open week gave first, the closed one was not touched');
SELECT pg_temp.must((SELECT sum(amount_minor) = -50000 FROM ledger.settlement_movements WHERE driver_id = 'dtr-eve' AND kind = 'correction'), 'S6 the rest is a correction');
-- The driver's position: 2,500 arrived, 5,000 was owed.
SELECT pg_temp.must((SELECT 500000 - sum(CASE WHEN kind = 'collect' AND status = 'posted' OR kind = 'correction' THEN amount_minor ELSE 0 END) = 250000 FROM ledger.settlement_movements WHERE driver_id = 'dtr-eve'), 'S6 in all, they owe exactly what did not arrive');

-- S9. Logged by hand.
SELECT pg_temp.week('dtr-fay', '2026-12-14', -10000), pg_temp.line(10, 9000);
INSERT INTO ledger.settlement_movements (id, organization_id, driver_id, period_anchor, kind, amount_minor, method, idempotency_key, status, metadata)
VALUES ('dccc0000-0000-4000-8000-00000000f001', 'dccc0000-0000-4000-8000-000000000001', 'dtr-fay', '2026-12-14', 'collect', 1000000, 'Bank Transfer', 'dtr-fay-1', 'posted', '{"paidOn":"2026-12-21"}');
SELECT pg_temp.go('settle_transfer', jsonb_build_object('movementIds', jsonb_build_array('dccc0000-0000-4000-8000-00000000f001'), 'seenAmountMinor', 1000000, 'lineId', pg_temp.lid(10)));
SELECT pg_temp.flush();
SELECT pg_temp.must(pg_temp.credited('dtr-fay', '2026-12-14') = 900000 AND (SELECT source = 'line' AND source_id = pg_temp.lid(10) FROM fleet.driver_payments WHERE driver_id = 'dtr-fay'), 'S9 a payment logged by hand is corrected too');
SELECT pg_temp.settle('dtr-fay'), pg_temp.go('unlink_line', jsonb_build_object('lineId', pg_temp.lid(10)));
SELECT pg_temp.must((SELECT status = 'posted' FROM fleet.driver_payments WHERE driver_id = 'dtr-fay'), 'S14 unlinking keeps the corrected amount');

-- S11. The driver said another amount.
SELECT pg_temp.week('dtr-gus', '2026-12-14', -10000), pg_temp.line(11, 9500);
INSERT INTO fleet.driver_payment_notices (id, organization_id, driver_id, weeks, amount_minor, sent_on, client_key)
VALUES ('dccc0000-0000-4000-8000-00000000e001', 'dccc0000-0000-4000-8000-000000000001', 'dtr-gus', '[{"week":"2026-12-14","owedMinor":1000000}]', 1000000, '2026-12-21', 'dtr-gus-1');
CREATE TEMP TABLE t_gus AS SELECT jsonb_build_object('driverId', 'dtr-gus', 'amountMinor', 950000, 'paidOn', '2026-12-22', 'source', 'notice', 'sourceId', 'dccc0000-0000-4000-8000-00000000e001', 'lineId', pg_temp.lid(11), 'weeks', '[{"week":"2026-12-14","amountMinor":950000}]'::jsonb) p;
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.go('post_transfer', (SELECT p FROM t_gus))$q$, 'AMOUNT_MISMATCH'), 'S11 refused until the person has seen both amounts');
SELECT pg_temp.go('post_transfer', p || '{"acceptAmount":true}') FROM t_gus;
SELECT pg_temp.flush();
SELECT pg_temp.must((SELECT status = 'received' AND amount_minor = 1000000 FROM fleet.driver_payment_notices WHERE driver_id = 'dtr-gus') AND pg_temp.credited('dtr-gus', '2026-12-14') = 950000
  AND (SELECT difference_amount = -500 AND difference_note = 'The driver said J$10,000.00' FROM fleet.statement_lines WHERE id = pg_temp.lid(11)::uuid), 'S11 accepted at what the bank shows');

-- S12. It never came, week open: a plain reversal, and the driver is told.
SELECT pg_temp.week('dtr-hal', '2026-12-14', -10000);
INSERT INTO t(k, id) VALUES ('s12', pg_temp.confirmed('dtr-hal', 1000000, 0, '[["2026-12-14",1000000]]'));
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.go('settle_transfer', jsonb_build_object('paymentId', (SELECT id FROM t WHERE k='s12'), 'seenAmountMinor', 1000000))$q$, 'REASON_REQUIRED'), 'S12 a reason is needed');
SELECT pg_temp.go('settle_transfer', jsonb_build_object('paymentId', id, 'seenAmountMinor', 1000000, 'reason', 'It is not in the bank')) FROM t WHERE k = 's12';
SELECT pg_temp.flush();
SELECT pg_temp.must((SELECT p.status = 'reversed' AND p.amount_minor = 1000000 FROM t, pg_temp.pay(t.id) p WHERE k = 's12') AND pg_temp.credited('dtr-hal', '2026-12-14') = 0
  AND (SELECT status = 'not_received' FROM fleet.driver_payment_notices WHERE driver_id = 'dtr-hal'), 'S12 taken back whole, driver told');

-- S12. Some of the money was already handed back.
SELECT pg_temp.week('dtr-ivy', '2026-12-14', -100);
INSERT INTO t(k, id) VALUES ('back', pg_temp.confirmed('dtr-ivy', 30000, 20000, '[["2026-12-14",10000]]'));
SELECT pg_temp.go('give_back', jsonb_build_object('paymentId', id, 'amountMinor', 20000, 'seenKeptMinor', 20000, 'reason', 'Cash')) FROM t WHERE k = 'back';
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.go('settle_transfer', jsonb_build_object('paymentId', (SELECT id FROM t WHERE k='back'), 'seenAmountMinor', 30000, 'reason', 'It is not in the bank'))$q$, 'GIVEN_BACK'), 'money already handed back is not taken twice');

-- S15. Kept money comes off what the driver sends.
SELECT pg_temp.week('dtr-jon', '2026-12-07', -500), pg_temp.week('dtr-jon', '2026-12-14', -700), pg_temp.week('dtr-jon', '2026-11-30', -100);
INSERT INTO t(k, id) VALUES ('s15', pg_temp.confirmed('dtr-jon', 60000, 60000, '[]'));
INSERT INTO recon.week_runs (organization_id, service_line, week_key, state, main_line, desk_snapshot)
SELECT 'dccc0000-0000-4000-8000-000000000001', 'rideshare', w, 'collecting', 'rideshare', '{"evaluation":{"steps":[{"id":"trips_earnings","status":"complete"}]}}'::jsonb FROM unnest(array['2026-11-30', '2026-12-07', '2026-12-14']::date[]) w;
CREATE FUNCTION pg_temp.told(p_week text, p_total bigint, p_kept bigint, p_key text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.go('save_notice', jsonb_build_object('driverId', 'dtr-jon', 'driverIds', '["dtr-jon"]'::jsonb, 'weeks', jsonb_build_array(p_week), 'seenTotalMinor', p_total, 'seenKeptMinor', p_kept,
    'sentOn', (now() AT TIME ZONE 'America/Jamaica')::date, 'clientKey', p_key)) $$;
CREATE FUNCTION pg_temp.free() RETURNS bigint LANGUAGE sql AS $$ SELECT (public.svc_driver_pay_info('dccc0000-0000-4000-8000-000000000001', 'dtr-jon', array['dtr-jon']) ->> 'keptFreeMinor')::bigint $$;
SELECT pg_temp.must(pg_temp.free() = 60000, 'S15 all of it is free');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.told('2026-12-14', 70000, 10000, 'dtr-jon-a')$q$, 'AMOUNT_CHANGED'), 'D4 kept money changed: look again');
SELECT pg_temp.must(pg_temp.refused($q$SELECT pg_temp.told('2026-12-07', 50000, 50000, 'dtr-jon-b')$q$, 'NOTHING_TO_PAY'), 'D2 all covered: nothing to send');
SELECT pg_temp.told('2026-12-14', 70000, 60000, 'dtr-jon-c');
SELECT pg_temp.must((SELECT amount_minor = 10000 AND kept_minor = 60000 FROM fleet.driver_payment_notices WHERE client_key = 'dtr-jon-c') AND pg_temp.free() = 0, 'S15 700 owed, 600 kept: 100 to send, and none left for another');
SELECT pg_temp.told('2026-12-07', 50000, NULL, 'dtr-jon-d');
SELECT pg_temp.must((SELECT amount_minor = 50000 AND kept_minor = 0 FROM fleet.driver_payment_notices WHERE client_key = 'dtr-jon-d'), 'S15 an app from before pays the full amount');

-- S16. Not in the bank.
SELECT pg_temp.must((public.svc_bank_payments_not_seen('dccc0000-0000-4000-8000-000000000001') ->> 'count')::int = 0, 'S16 no statement days: not known, so not listed');
CREATE FUNCTION pg_temp.stage(p_driver text) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg((x ->> 'kind') || ':' || (x ->> 'stage'), ',' ORDER BY x ->> 'kind') FROM jsonb_array_elements(public.svc_bank_payments_not_seen('dccc0000-0000-4000-8000-000000000001') -> 'items') x WHERE x ->> 'driverName' = p_driver $$;
CREATE FUNCTION pg_temp.upto(p_from date, p_to date) RETURNS void LANGUAGE sql AS $$
  UPDATE fleet.statement_uploads SET period_from = p_from, period_to = p_to WHERE id = 'dccc0000-0000-4000-8000-0000000000b1' $$;
INSERT INTO fleet.driver_payment_notices (organization_id, driver_id, weeks, amount_minor, sent_on, client_key)
VALUES ('dccc0000-0000-4000-8000-000000000001', 'dtr-kay', '[{"week":"2026-12-07","owedMinor":100}]', 100, '2026-12-15', 'dtr-kay-1');
INSERT INTO ledger.settlement_movements (organization_id, driver_id, period_anchor, kind, amount_minor, method, idempotency_key, status, metadata)
VALUES ('dccc0000-0000-4000-8000-000000000001', 'dtr-kay', '2026-12-07', 'pay', 500, 'Bank Transfer', 'dtr-kay-p', 'posted', '{"paidOn":"2026-12-15"}');
SELECT pg_temp.upto('2026-12-01', '2026-12-17');
SELECT pg_temp.must(pg_temp.stage('Kay Test') IS NULL, 'S16 2 days after: too early');
SELECT pg_temp.upto('2026-12-01', '2026-12-18');
SELECT pg_temp.must(pg_temp.stage('Kay Test') = 'notice:yet', 'S16 3 days after: not yet, and a payout keeps its 10 days');
SELECT pg_temp.upto('2026-12-01', '2026-12-25');
SELECT pg_temp.must(pg_temp.stage('Kay Test') = 'notice:missing,payout:missing', 'S16 10 days after: missing');
INSERT INTO fleet.money_accounts (id, organization_id, kind, bank_name, nickname) VALUES
  ('dccc0000-0000-4000-8000-0000000000a2', 'dccc0000-0000-4000-8000-000000000001', 'bank', 'Test Bank', 'New one');
SELECT pg_temp.must(pg_temp.stage('Kay Test') = 'notice:missing,payout:missing', 'S16 a new account with no statement hides nothing');
INSERT INTO fleet.statement_uploads (organization_id, account_id, file_name, file_sha256, format, period_from, period_to)
VALUES ('dccc0000-0000-4000-8000-000000000001', 'dccc0000-0000-4000-8000-0000000000a2', 'n.csv', 'dtr-new', 'csv', '2026-12-20', '2026-12-25');
SELECT pg_temp.must(pg_temp.stage('Kay Test') = 'notice:missing,payout:missing', 'S16 an account that started later does not count for earlier days');
UPDATE fleet.statement_uploads SET period_from = '2026-12-10', period_to = '2026-12-14' WHERE file_sha256 = 'dtr-new';
SELECT pg_temp.must(pg_temp.stage('Kay Test') IS NULL, 'S16 an account in use with days missing: not known');

-- S17.
SELECT pg_temp.must(pg_temp.refused($q$SELECT public.svc_driver_money('settle_transfer', jsonb_build_object('org', gen_random_uuid(), 'actor', 'x', 'paymentId', (SELECT id FROM t WHERE k='s2'), 'seenAmountMinor', 1025050, 'reason', 'not theirs'))$q$, 'PAYMENT_NOT_FOUND'), 'S17 another company can not touch it');
SELECT pg_temp.must(NOT EXISTS (
  SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.proname IN ('settle_driver_transfer', 'group_driver_movements', 'driver_week_closed', 'driver_kept_free', 'svc_driver_money', 'post_driver_transfer', 'bank_payments_not_seen', 'save_driver_notice')
    AND (has_function_privilege('anon', p.oid, 'execute') OR has_function_privilege('authenticated', p.oid, 'execute'))
), 'S17 no app user can run them');
SELECT pg_temp.must(pg_temp.refused($q$UPDATE fleet.driver_payments SET short_minor = 1 WHERE driver_id = 'dtr-ben'$q$, 'does not add up'), 'the database keeps the sum right');
ROLLBACK;

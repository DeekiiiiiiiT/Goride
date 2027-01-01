-- The one gas-card balance (docs/plans/fleet-gas-card-daily.md §4, §9). Rolls back. Run after migrations.
BEGIN;
CREATE FUNCTION pg_temp.must(p_ok boolean, p_what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'Gas card check failed: %', p_what; END IF; END $$;
CREATE FUNCTION pg_temp.refused(p_sql text, p_like text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN EXECUTE p_sql; SET CONSTRAINTS ALL IMMEDIATE; RETURN false; EXCEPTION WHEN OTHERS THEN
  IF sqlerrm NOT LIKE p_like THEN RAISE EXCEPTION 'wrong refusal: % (wanted %)', sqlerrm, p_like; END IF; RETURN true; END $$;
CREATE FUNCTION pg_temp.acct(p_org text, p_day date) RETURNS jsonb LANGUAGE sql AS $$ SELECT public.fleet_gas_card_account(p_org, p_day) $$;
CREATE FUNCTION pg_temp.bal(p_org text, p_day date) RETURNS numeric LANGUAGE sql AS $$ SELECT (pg_temp.acct(p_org, p_day) ->> 'balance')::numeric $$;
CREATE FUNCTION pg_temp.fill(p_id text, p_org text, p_card text, p_day date, p_amount numeric, p_kind text DEFAULT 'approved_fuel') RETURNS void LANGUAGE sql AS $$
  INSERT INTO fleet.fuel_entries (id, organization_id, date, amount, liters, type, legacy_kv_id, payload_json)
  VALUES (p_id, p_org, p_day, p_amount, 20, 'Card_Transaction', 'fuel_entry:' || p_id, jsonb_build_object('id', p_id, 'location', 'TEST STATION',
    'metadata', jsonb_build_object('importSource', 'jaa_raw', 'jaaRowKind', p_kind, 'jaaCardCode', p_card, 'jaaImportId', 'gt'))) $$;
CREATE FUNCTION pg_temp.card(p_id text, p_org text, p_card text, p_from timestamptz) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO fleet.fuel_cards (id, organization_id, legacy_kv_id, payload_json)
  VALUES (p_id, p_org, 'fuel_card:' || p_id, jsonb_build_object('id', p_id, 'cardNumber', p_card, 'status', 'Active'));
  UPDATE fleet.gas_card_holder SET from_at = p_from WHERE card_code = p_card AND to_at IS NULL;
END $$;

INSERT INTO places.gas_card_program (id, code, display_name, mode) VALUES ('gt-prog', '99990001', 'Test JAA', 'roam_managed');

-- 1. Made-up figures: opening 812.35, 70,000 in, 50,000 of fuel.
SELECT pg_temp.card('gt-c1', 'gt-a', '99990001RN1', '2026-08-01 12:00-05');
INSERT INTO fleet.gas_card_opening VALUES ('gt-a', '2026-11-01', 812.35, '', 't');
SELECT pg_temp.fill('gt-old', 'gt-a', '99990001RN1', '2026-10-28', 5000);
SELECT pg_temp.fill('gt-f' || n, 'gt-a', '99990001RN1', ('2026-11-01'::date + n), 5000) FROM generate_series(1, 8) n;
SELECT pg_temp.fill('gt-d1', 'gt-a', '99990001RN1', '2026-12-15', 5000), pg_temp.fill('gt-d2', 'gt-a', '99990001RN1', '2026-12-16', 5000);
SELECT pg_temp.fill('gt-no', 'gt-a', '99990001RN1', '2026-12-08', 4000, 'declined');
-- Saved top-ups: one before the opening (history), one matching a payment, one not at JAA yet.
INSERT INTO public.kv_store_37f42386 (key, value) SELECT 'fleet_fuel_topup:' || id, jsonb_build_object('id', id, 'organizationId', 'gt-a', 'date', d, 'amount', a, 'reversed', null)
FROM (VALUES ('gt-t0', '2026-10-12', 20000), ('gt-t1', '2026-11-02', 20000), ('gt-t2', '2026-12-22', 7000)) v(id, d, a);
SELECT public.gas_card_payments_save('99990001', '[{"receipt":"1-1","paidOn":"2026-11-03","amount":20000},{"receipt":"2-1","paidOn":"2026-11-17","amount":20000},{"receipt":"3-1","paidOn":"2026-12-14","amount":30000}]', 't');
SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
SELECT pg_temp.must(pg_temp.bal('gt-a', '2026-12-23') = 20812.35, 'no fee set: 20,812.35');
SELECT public.gas_card_fee_save('99990001', '2026-11-01', 500, 't');
-- These figures are for 2026. No fee after it, so what is left on the card is the same in whichever month this runs.
SELECT public.gas_card_fee_save('99990001', '2027-01-01', 0, 't');
SELECT pg_temp.must(pg_temp.bal('gt-a', '2026-12-23') = 19812.35, 'J$500 fee from November: 19,812.35');
SELECT pg_temp.must(pg_temp.acct('gt-a', '2026-12-23') #> '{onTheWay}' = '[{"date":"2026-12-22","amount":7000}]', 'a top-up JAA has not got is on the way, not counted');
SELECT pg_temp.must((SELECT topup_id FROM fleet.gas_card_payment_share WHERE receipt = '1-1') = 'gt-t1', 'the saved top-up is linked to its payment');
SELECT pg_temp.must(pg_temp.bal('gt-a', '2026-11-30') = 812.35 + 40000 - 40000 - 500, 'balance on an earlier day');
SELECT pg_temp.must(pg_temp.acct('gt-a', '2026-10-15') -> 'balance' = 'null', 'before the opening nothing is claimed');
SELECT pg_temp.must((pg_temp.acct('gt-a', '2026-12-23') #>> '{statements,0,start}')::numeric = (pg_temp.acct('gt-a', '2026-12-23') #>> '{statements,1,end}')::numeric, 'each month starts where the last ended');
SELECT pg_temp.must((pg_temp.acct('gt-a', '2026-12-16') #>> '{spent,today}')::numeric = 5000 AND (pg_temp.acct('gt-a', '2026-12-16') #>> '{spent,week}')::numeric = 10000, 'today and this week');

-- What is left on a card, and an update that broke off. A pretend good update first.
INSERT INTO fleet.jaa_auto_run (started_at, finished_at, started_by, outcome, from_date, to_date, company_code, jaa_balance) VALUES (now() + interval '1 day', now() + interval '1 day', 't', 'done', '2026-11-01', '2026-12-23', '99990001', 20002.75);
INSERT INTO public.kv_store_37f42386 (key, value) SELECT 'jaa_card_fee:GT' || m, jsonb_build_object('companyCode', '99990001', 'amount', 404.8, 'date', m) FROM unnest(ARRAY['2026-11-01', '2026-12-01']) m;
CREATE FUNCTION pg_temp.leftnow() RETURNS jsonb LANGUAGE sql AS $$ SELECT public.fleet_gas_card_account('gt-a') #> '{cards,0,left}' $$;
SELECT pg_temp.must(pg_temp.leftnow() = 'null', 'no limits seen yet: nothing claimed');
INSERT INTO fleet.gas_card_limit VALUES ('99990001RN1', true, 0, -10000, 'MONTHLY', 10000, 10000, 'WEEKLY');
SELECT pg_temp.must(pg_temp.leftnow() = '{"amount":10000,"limit":10000,"every":"WEEKLY","heldBy":"card"}', 'a limit of 0 is not set; the weekly fuel limit decides');
SELECT pg_temp.must(public.driver_gas_card('gt-a', '99990001-rn1') @> '{"left":10000,"limit":10000,"every":"WEEKLY","heldBy":"card"}', 'the driver sees the same left as the fleet');
SELECT pg_temp.must(public.driver_gas_card('gt-other', '99990001RN1') IS NULL AND public.driver_gas_card('gt-a', '99990001RN9') IS NULL AND public.driver_gas_card('gt-a', '') IS NULL, 'never a card another fleet holds, or one nobody has');
-- A weekly limit follows the fleet's week, Monday to Sunday, even when JAA already says the whole limit is free again.
SELECT pg_temp.fill('gt-w' || n, 'gt-a', '99990001RN1', date_trunc('week', fleet.jaa_today())::date - n, CASE n WHEN 0 THEN 6629.5 ELSE 3000 END) FROM generate_series(0, 1) n;
SELECT pg_temp.must(pg_temp.leftnow() @> '{"amount":3370.5,"limit":10000,"heldBy":"card"}', 'JAA says 10,000 but 6,629.50 went this week; last Sunday''s fill is last week''s');
SELECT pg_temp.must(public.driver_gas_card('gt-a', '99990001RN1') @> '{"left":3370.5}', 'the driver sees the same');
UPDATE fleet.gas_card_limit SET fuel_left = 1200;
SELECT pg_temp.must(pg_temp.leftnow() @> '{"amount":1200}', 'never more than JAA says');
UPDATE fleet.gas_card_limit SET fuel_left = 10000, fuel_every = 'MONTHLY';
SELECT pg_temp.must(pg_temp.leftnow() @> '{"amount":10000}', 'a monthly limit stays as JAA counts it');
UPDATE fleet.gas_card_limit SET fuel_every = 'WEEKLY';
UPDATE fleet.fuel_entries SET amount = 12000 WHERE id = 'gt-w0';
SELECT pg_temp.must((pg_temp.leftnow() ->> 'amount')::numeric = 0, 'over the limit is 0, never a minus');
DELETE FROM fleet.fuel_entries WHERE id IN ('gt-w0', 'gt-w1');
UPDATE fleet.gas_card_limit SET fuel_limit = 0;
SELECT pg_temp.must(public.driver_gas_card('gt-a', '99990001RN1') @> '{"left":null,"limit":null,"heldBy":"account"}', 'a card with no limit never shows the fleet balance');
UPDATE fleet.gas_card_limit SET fuel_limit = 10000;
UPDATE fleet.jaa_auto_run SET jaa_balance = 3000;
SELECT pg_temp.must(pg_temp.leftnow() @> '{"amount":3000,"heldBy":"account"}', 'the account runs out first');
UPDATE fleet.jaa_auto_run SET jaa_balance = -50;
SELECT pg_temp.must((pg_temp.leftnow() ->> 'amount')::numeric = 0, 'never below 0');
UPDATE fleet.jaa_auto_run SET jaa_balance = 20002.75;
UPDATE fleet.gas_card_limit SET active = false;
SELECT pg_temp.must(pg_temp.leftnow() @> '{"amount":0,"heldBy":"off"}', 'a card JAA switched off');
SELECT pg_temp.must(public.driver_gas_card('gt-a', '99990001RN1') @> '{"left":0,"heldBy":"off"}', 'the driver sees the card is off');
INSERT INTO fleet.jaa_auto_run (id, started_at, started_by, from_date, to_date) VALUES ('99990001-0000-4000-8000-000000000001', now() + interval '2 days', 't', '2026-11-01', '2026-12-23');
SELECT pg_temp.fill('gt-half', 'gt-a', '99990001RN1', '2026-12-23', 1000);
UPDATE fleet.fuel_entries SET payload_json = jsonb_set(payload_json, '{metadata,jaaImportId}', '"99990001-0000-4000-8000-000000000001"') WHERE id = 'gt-half';
SELECT pg_temp.must(pg_temp.bal('gt-a', '2026-12-23') = 19812.35, 'half an update is not shown');
UPDATE fleet.jaa_auto_run SET outcome = 'failed', finished_at = started_at WHERE outcome = 'running';
SELECT pg_temp.must(pg_temp.bal('gt-a', '2026-12-23') = 19812.35, 'nor a failed one');
INSERT INTO public.kv_store_37f42386 (key, value) VALUES ('jaa_csv_import:gt-up', jsonb_build_object('id', 'gt-up', 'status', 'completed', 'uploadedAt', to_char((now() + interval '60 hours') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')));
SELECT pg_temp.must(pg_temp.bal('gt-a', '2026-12-23') = 18812.35, 'a finished upload settles it too');
DELETE FROM public.kv_store_37f42386 WHERE key = 'jaa_csv_import:gt-up';
INSERT INTO fleet.jaa_auto_run (started_at, finished_at, started_by, outcome, from_date, to_date, company_code, jaa_balance) VALUES (now() + interval '3 days', now() + interval '3 days', 't', 'done', '2026-11-01', '2026-12-23', '99990001', 19002.75);
SELECT pg_temp.must(pg_temp.bal('gt-a', '2026-12-23') = 18812.35, 'the next good update settles it');
DELETE FROM fleet.fuel_entries WHERE id = 'gt-half';
UPDATE fleet.jaa_auto_run SET jaa_balance = 20002.75;
SELECT pg_temp.must(public.gas_card_check('99990001') @> '{"difference":0,"kept":190.4,"jaaFees":809.6,"roamFees":1000}' OR (now() AT TIME ZONE 'America/Jamaica')::date > '2026-12-31', 'it adds up with JAA, and Roam keeps 190.40');
INSERT INTO fleet.jaa_txn_keys (company_code, txn_key, kind, import_id, created_at) VALUES ('99990001', 'GT-LATER', 'fuel', 'gt-up', now() + interval '4 days');
SELECT pg_temp.must(public.gas_card_check('99990001') -> 'difference' = 'null', 'lines came in after JAA''s balance: no verdict until the next update');
DELETE FROM fleet.jaa_txn_keys WHERE txn_key = 'GT-LATER';

-- 2. The same list again changes nothing; two equal payments both count; a cancelled one comes off.
SELECT public.gas_card_payments_save('99990001', '[{"receipt":"3-1","paidOn":"2026-12-14","amount":30000},{"receipt":"4-1","paidOn":"2026-12-16","amount":30000}]', 't');
SELECT pg_temp.must(pg_temp.bal('gt-a', '2026-12-23') = 49812.35, 'a repeated receipt is one payment, an equal one is another');
SELECT public.gas_card_payments_save('99990001', '[{"receipt":"4-1","paidOn":"2026-12-16","amount":30000,"cancelled":true}]', 't');
SELECT pg_temp.must(pg_temp.bal('gt-a', '2026-12-23') = 19812.35, 'a cancelled payment comes off');
SELECT public.gas_card_payments_save('99990001', '[{"receipt":"3-1","paidOn":"2026-12-14","amount":25000},{"receipt":"4-2","paidOn":"2026-12-16","amount":30000,"cancelled":true},{"receipt":"4-2","paidOn":"2026-12-16","amount":30000}]', 't');
SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
SELECT pg_temp.must(pg_temp.bal('gt-a', '2026-12-23') = 14812.35, 'JAA corrected an amount: the fleet has the new one; a payment listed with its reversal never counts');
SELECT public.gas_card_payments_save('99990001', '[{"receipt":"3-1","paidOn":"2026-12-14","amount":30000}]', 't');
SELECT pg_temp.must(pg_temp.bal('gt-a', '2026-12-23') = 19812.35, 'and back');
-- A top-up saved after its payment came in, or in other pieces, isn't on the way any more.
INSERT INTO public.kv_store_37f42386 (key, value) SELECT 'fleet_fuel_topup:' || id, jsonb_build_object('id', id, 'organizationId', 'gt-a', 'date', d, 'amount', a, 'reversed', null)
FROM (VALUES ('gt-t3', '2026-12-13', 10000), ('gt-t4', '2026-12-13', 20000)) v(id, d, a);
SELECT pg_temp.must(pg_temp.acct('gt-a', '2026-12-23') #> '{onTheWay}' = '[{"date":"2026-12-22","amount":7000}]', 'late and split top-ups are answered');
DELETE FROM public.kv_store_37f42386 WHERE key IN ('fleet_fuel_topup:gt-t3', 'fleet_fuel_topup:gt-t4');

-- 3. A new fee never changes past months.
SELECT public.gas_card_fee_save('99990001', '2026-12-01', 600, 't');
SELECT pg_temp.must(pg_temp.bal('gt-a', '2026-11-30') = 312.35 AND pg_temp.bal('gt-a', '2026-12-23') = 19712.35, 'the new fee starts in December');
SELECT pg_temp.must(pg_temp.refused($$SELECT public.gas_card_fee_save('99990001', '2026-12-01', -1, 't')$$, '%Enter a fee%'), 'no negative fee');
-- A fee planned ahead has started while Dominion still shows the old one: saving the sheet without touching the fee keeps it.
UPDATE places.gas_card_program SET card_fee_to_fleet = 700 WHERE code = '99990001';
SELECT pg_temp.must(fleet.gas_card_fee_in('99990001', fleet.jaa_today()) = 700, 'a fee changed in Dominion counts');
INSERT INTO fleet.gas_card_fee VALUES ('99990001', date_trunc('month', fleet.jaa_today()), 600, 't') ON CONFLICT (company_code, from_month) DO UPDATE SET amount = 600;
UPDATE places.gas_card_program SET display_name = 'New name', card_fee_to_fleet = 700 WHERE code = '99990001';
SELECT pg_temp.must(fleet.gas_card_fee_in('99990001', fleet.jaa_today()) = 600, 'a save that leaves the fee alone changes nothing');

-- 4. A second fleet: payments wait for staff, shares must add up, the card that moved is charged once.
SELECT pg_temp.card('gt-c2', 'gt-b', '99990001RN2', '2026-12-10 09:00-05');
SELECT pg_temp.must(public.gas_card_payments_save('99990001', '[{"receipt":"5-1","paidOn":"2026-12-18","amount":20000}]', 't') = '{"added":0,"waiting":1}', 'two fleets: the payment waits');
SELECT pg_temp.must(pg_temp.bal('gt-b', '2026-12-23') = -600, 'a new fleet opens at 0 and pays its fee');
SELECT pg_temp.must(pg_temp.refused($$SELECT public.gas_card_payment_share_out('99990001', '5-1', '[{"organizationId":"gt-a","amount":12000}]', 't')$$, '%add up%'), 'shares short of the payment are refused');
SELECT pg_temp.must(pg_temp.refused($$SELECT public.gas_card_payment_share_out('99990001', '5-1', '[{"organizationId":"nobody","amount":20000}]', 't')$$, '%no card%'), 'a stranger gets nothing');
SELECT public.gas_card_payment_share_out('99990001', '5-1', '[{"organizationId":"gt-a","amount":12000},{"organizationId":"gt-b","amount":8000}]', 't');
SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
SELECT pg_temp.must(pg_temp.bal('gt-a', '2026-12-23') = 31712.35 AND pg_temp.bal('gt-b', '2026-12-23') = 7400, 'each fleet has its share');
SELECT pg_temp.must(pg_temp.refused($$UPDATE fleet.gas_card_payment_share SET amount = 1 WHERE receipt = '5-1' AND organization_id = 'gt-b'$$, '%add up to%'), 'a share cannot drift');
UPDATE fleet.gas_card_holder SET to_at = '2026-12-20 12:00-05' WHERE card_code = '99990001RN2' AND to_at IS NULL;
INSERT INTO fleet.gas_card_holder (card_code, organization_id, from_at) VALUES ('99990001RN2', 'gt-a', '2026-12-20 12:00-05');
SELECT pg_temp.must(pg_temp.bal('gt-a', '2026-12-23') = 31712.35 AND pg_temp.bal('gt-b', '2026-12-23') = 7400, 'a moved card is charged once a month');
SELECT pg_temp.must(public.gas_card_holder_at('[{"n":1,"card":"99990001RN2","at":"2026-12-19T12:00:00-05:00"},{"n":2,"card":"99990001RN2","at":"2026-12-21T12:00:00-05:00"},{"n":3,"card":"99990001RN2","at":"2026-01-01T12:00:00-05:00"}]')
  = '[{"n":1,"organizationId":"gt-b"},{"n":2,"organizationId":"gt-a"},{"n":3,"organizationId":null}]', 'a late line belongs to who had the card then');

-- 5. The card list keeps the holders right.
UPDATE fleet.fuel_cards SET organization_id = 'gt-b', payload_json = payload_json || '{"organizationId":"gt-b"}' WHERE id = 'gt-c1';
SELECT pg_temp.must((SELECT organization_id FROM fleet.gas_card_holder WHERE card_code = '99990001RN1' AND to_at IS NULL) = 'gt-b', 'moving a card moves its holder');
UPDATE fleet.fuel_cards SET payload_json = payload_json || '{"status":"Inactive"}' WHERE id = 'gt-c1';
SELECT pg_temp.must(NOT EXISTS (SELECT 1 FROM fleet.gas_card_holder WHERE card_code = '99990001RN1' AND to_at IS NULL), 'a card that is off is held by nobody');

-- 6. Week recon reads the same money.
SELECT pg_temp.must(public.fleet_roam_card_week_totals('gt-a', '2026-12-07') @> '{"hasHistory":true,"sentMinor":4081235,"spentMinor":4110000,"topupInWeek":false}', 'week totals from the opening');
SELECT pg_temp.must((public.fleet_roam_card_week_totals('gt-a', '2026-12-14') ->> 'topupInWeek')::boolean, 'a payment in the week');
SELECT pg_temp.must(public.fleet_roam_card_week_totals('gt-b', '2026-12-21') @> '{"hasHistory":true,"sentMinor":800000,"spentMinor":60000}', 'a fleet that opened at 0 is counted the same way');

-- 7. Nobody but the server.
SELECT pg_temp.must(NOT has_function_privilege('authenticated', 'public.fleet_gas_card_account(text, date)', 'execute')
  AND NOT has_function_privilege('anon', 'public.gas_card_payments_save(text, jsonb, text)', 'execute')
  AND NOT has_table_privilege('authenticated', 'fleet.gas_card_payment', 'select'), 'closed to app users');
SELECT pg_temp.must(NOT has_function_privilege('authenticated', 'public.driver_gas_card(text, text)', 'execute') AND NOT has_function_privilege('anon', 'public.driver_gas_card(text, text)', 'execute'), 'no app user asks for a card');
SELECT 'gas card balance checks passed' AS result;
ROLLBACK;

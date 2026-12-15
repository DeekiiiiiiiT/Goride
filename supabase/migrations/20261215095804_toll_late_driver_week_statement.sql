-- A driver week made after the week's tolls were sealed gets its toll statement (15 Dec 2026).
--
-- Sealing tolls writes a toll statement for every driver who has a week at that moment. A driver whose
-- week appears later (e.g. a week with no trips, made when fuel is locked) had none, so the Tolls step
-- reopened with "No toll statement published for this driver-week" and the owner had to reopen and
-- re-seal tolls. Now the database writes that one driver's statement when the week is added.

-- 1) The money on one driver's toll statement, shared by the week seal and the late-driver writer.
CREATE OR REPLACE FUNCTION toll_system.driver_toll_statement_amounts(
  p_company uuid, p_week date, p_result jsonb, p_driver text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_line jsonb;
BEGIN
  SELECT l INTO v_line FROM jsonb_array_elements(coalesce(p_result -> 'drivers', '[]'::jsonb)) l
  WHERE l ->> 'driverId' = p_driver LIMIT 1;
  RETURN jsonb_build_object(
    'totalSpend',      coalesce((v_line ->> 'spendMinor')::bigint, 0),
    'chargedToDriver', coalesce((v_line ->> 'owesFleetMinor')::bigint, 0),
    'reimbursed',      coalesce((v_line ->> 'platformMinor')::bigint, 0),
    'netLoss',         coalesce((v_line ->> 'fleetMinor')::bigint, 0),
    'cashWashSpend',   coalesce((v_line ->> 'fleetOwesMinor')::bigint, 0),
    'tagSpend',        coalesce((v_line ->> 'tagSpendMinor')::bigint, 0),
    'disputed',        coalesce((
      SELECT sum(a.amount_minor) FROM toll.allocations a
      JOIN toll.charges c ON c.organization_id = a.organization_id AND c.id = a.charge_id
      WHERE a.organization_id = p_company AND a.reversed_by IS NULL AND a.provisional AND a.bearer = 'platform'
        AND a.dispute_id IS NOT NULL AND c.driver_id = p_driver AND NOT c.is_legacy
        AND toll_system.charge_counted_week(p_company, c.id, c.week_key) = p_week), 0),
    'carriedDisputeToDriver',        coalesce((v_line ->> 'carriedDisputeToDriver')::bigint, 0),
    'carriedTakeBackToDriver',       coalesce((v_line ->> 'carriedTakeBackToDriver')::bigint, 0),
    'carriedCorrectionCashToDriver', coalesce((v_line ->> 'carriedCorrectionCashToDriver')::bigint, 0),
    'carriedOwesMinor',              coalesce((v_line ->> 'carriedOwesMinor')::bigint, 0));
END;
$$;
REVOKE ALL ON FUNCTION toll_system.driver_toll_statement_amounts(uuid, date, jsonb, text) FROM PUBLIC, anon, authenticated, service_role;

-- 2) The week seal, unchanged in what it writes; the money now comes from the shared helper.
CREATE OR REPLACE FUNCTION toll_system.publish_driver_toll_statements(p_company uuid, p_week date, p_status text, p_actor text)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_result  jsonb := toll_system.week_result(p_company, p_week);
  d         record;
  v_amounts jsonb;
  v_prior_closed uuid;
  v_next    int;
  v_n       int := 0;
BEGIN
  IF p_status NOT IN ('closed', 'draft') THEN RAISE EXCEPTION 'BAD_REQUEST: status closed or draft'; END IF;
  FOR d IN
    SELECT DISTINCT x.driver_id FROM (
      SELECT dfp.driver_id::text AS driver_id FROM public.driver_financial_periods dfp
      WHERE dfp.organization_id = p_company AND dfp.period_anchor = p_week
      UNION
      SELECT l ->> 'driverId' FROM jsonb_array_elements(coalesce(v_result -> 'drivers', '[]'::jsonb)) l
    ) x WHERE x.driver_id IS NOT NULL AND x.driver_id <> '' AND x.driver_id <> '*'
  LOOP
    v_amounts := toll_system.driver_toll_statement_amounts(p_company, p_week, v_result, d.driver_id);
    SELECT coalesce(max(ws.version), 0) + 1 INTO v_next FROM ledger.week_statements ws
    WHERE ws.organization_id = p_company AND ws.driver_id = d.driver_id AND ws.week_key = p_week AND ws.kind = 'toll';
    SELECT ws.id INTO v_prior_closed FROM ledger.week_statements ws
    WHERE ws.organization_id = p_company AND ws.driver_id = d.driver_id AND ws.week_key = p_week
      AND ws.kind = 'toll' AND ws.status = 'closed' ORDER BY ws.version DESC LIMIT 1;
    INSERT INTO ledger.week_statements (kind, organization_id, driver_id, week_key, version, status, amounts_minor,
                                        source_row_ids, source_hash, engine_version, closed_at, closed_by, close_reason,
                                        supersedes)
    VALUES ('toll', p_company, d.driver_id, p_week, v_next, p_status, v_amounts, '[]'::jsonb,
            md5(v_amounts::text || ':' || coalesce(v_result ->> 'factsHash', '')), 'toll_v2_phase1',
            CASE WHEN p_status = 'closed' THEN now() END, CASE WHEN p_status = 'closed' THEN p_actor END,
            CASE WHEN p_status = 'closed' THEN 'toll_v2_seal' END, v_prior_closed);
    IF p_status = 'closed' AND v_prior_closed IS NOT NULL THEN
      UPDATE ledger.week_statements SET status = 'restated' WHERE id = v_prior_closed;
    END IF;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION toll_system.publish_driver_toll_statements(uuid, date, text, text) FROM PUBLIC, anon, authenticated, service_role;

-- 3) One driver's closed toll statement for a sealed week, only when they have none. Returns true when written.
CREATE OR REPLACE FUNCTION toll_system.publish_late_driver_toll_statement(
  p_company uuid, p_week date, p_driver text, p_actor text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_result  jsonb;
  v_amounts jsonb;
  v_next    int;
BEGIN
  IF p_company IS NULL OR p_week IS NULL OR coalesce(p_driver, '') IN ('', '*') THEN RETURN false; END IF;
  -- Same lock as seal/reopen, so a late week never races a seal of the same week.
  PERFORM pg_advisory_xact_lock(hashtextextended('toll_week:' || p_company || ':' || p_week, 0));
  IF NOT toll_system.week_is_sealed(p_company, p_week) THEN RETURN false; END IF;
  IF EXISTS (
    SELECT 1 FROM ledger.week_statements ws
    WHERE ws.organization_id = p_company AND ws.driver_id = p_driver AND ws.week_key = p_week
      AND ws.kind = 'toll' AND ws.status = 'closed'
  ) THEN
    RETURN false;
  END IF;
  v_result := toll_system.week_result(p_company, p_week);
  v_amounts := toll_system.driver_toll_statement_amounts(p_company, p_week, v_result, p_driver);
  SELECT coalesce(max(ws.version), 0) + 1 INTO v_next FROM ledger.week_statements ws
  WHERE ws.organization_id = p_company AND ws.driver_id = p_driver AND ws.week_key = p_week AND ws.kind = 'toll';
  INSERT INTO ledger.week_statements (kind, organization_id, driver_id, week_key, version, status, amounts_minor,
                                      source_row_ids, source_hash, engine_version, closed_at, closed_by, close_reason)
  VALUES ('toll', p_company, p_driver, p_week, v_next, 'closed', v_amounts, '[]'::jsonb,
          md5(v_amounts::text || ':' || coalesce(v_result ->> 'factsHash', '')), 'toll_v2_phase1',
          now(), p_actor, 'toll_v2_seal_late_driver_week');
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION toll_system.publish_late_driver_toll_statement(uuid, date, text, text) FROM PUBLIC, anon, authenticated, service_role;

-- 4) When a driver week is added to a week whose tolls are sealed, write that driver's toll statement.
--    A failure here never stops the driver week from being made; the Tolls step still flags it.
CREATE OR REPLACE FUNCTION toll_system.trg_late_driver_week_toll_statement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF NEW.period_anchor IS NULL OR coalesce(NEW.driver_id, '') = '' THEN RETURN NEW; END IF;
  IF NOT toll_system.week_is_sealed(NEW.organization_id, NEW.period_anchor) THEN RETURN NEW; END IF;
  BEGIN
    PERFORM toll_system.publish_late_driver_toll_statement(
      NEW.organization_id, NEW.period_anchor, NEW.driver_id, 'system:late_driver_week');
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'late driver toll statement skipped (% % %): %',
      NEW.organization_id, NEW.driver_id, NEW.period_anchor, SQLERRM;
  END;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION toll_system.trg_late_driver_week_toll_statement() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS late_driver_week_toll_statement ON ledger.driver_financial_periods;
CREATE TRIGGER late_driver_week_toll_statement
  AFTER INSERT ON ledger.driver_financial_periods
  FOR EACH ROW EXECUTE FUNCTION toll_system.trg_late_driver_week_toll_statement();

-- 5) Repair: driver weeks already made after their week's tolls were sealed.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT dfp.organization_id, dfp.period_anchor, dfp.driver_id
    FROM ledger.driver_financial_periods dfp
    WHERE dfp.period_anchor IS NOT NULL AND coalesce(dfp.driver_id, '') <> ''
      AND toll_system.week_is_sealed(dfp.organization_id, dfp.period_anchor)
      AND NOT EXISTS (
        SELECT 1 FROM ledger.week_statements ws
        WHERE ws.organization_id = dfp.organization_id AND ws.driver_id = dfp.driver_id
          AND ws.week_key = dfp.period_anchor AND ws.kind = 'toll' AND ws.status = 'closed')
  LOOP
    PERFORM toll_system.publish_late_driver_toll_statement(
      r.organization_id, r.period_anchor, r.driver_id, 'migration:20261215095804');
  END LOOP;
END;
$$;

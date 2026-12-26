-- A change saved while the week calculator is working on that week is never lost.
--
-- Before: recon.enqueue_unit did nothing when the unit was already 'pending' (its queued job was
-- expected to read the change), but a job already running had read its facts and then marked the
-- unit 'fresh'. Also, settlement_movements only told the calculator about new rows, never about a
-- payment being voided or approved (an UPDATE), and the driver's wallet rows, which the week's paid
-- and returned amounts are added up from, told it nothing at all.
--
-- Now: every change stamps the unit (touch_xid). The calculator reads the stamp before it reads any
-- facts and finishes through recon.complete_unit, which queues the unit again if the stamp moved.
-- Safe to run before the new calculator is live: the old one ignores the stamp.

ALTER TABLE recon.projection_state ADD COLUMN IF NOT EXISTS touch_xid bigint;
COMMENT ON COLUMN recon.projection_state.touch_xid IS
  'Transaction that last changed this unit''s facts. Compared by recon.complete_unit.';

CREATE OR REPLACE FUNCTION recon.enqueue_unit(
  p_org text, p_kind text, p_week date, p_driver text, p_vehicle text, p_reason text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'recon', 'pgmq', 'public'
AS $$
DECLARE
  v_status text;
  v_touch bigint;
BEGIN
  IF p_org IS NULL OR p_week IS NULL OR p_kind IS NULL THEN
    RETURN;
  END IF;

  SELECT status, touch_xid INTO v_status, v_touch
  FROM recon.projection_state
  WHERE organization_id = p_org
    AND unit_kind = p_kind
    AND week_key = p_week
    AND driver_id IS NOT DISTINCT FROM p_driver
    AND vehicle_id IS NOT DISTINCT FROM p_vehicle
  FOR UPDATE;

  IF v_status = 'pending' THEN
    -- Already queued: only leave the stamp, once per transaction (an import touches a week many times).
    -- updated_at stays, so "waiting since" is still the first change.
    IF v_touch IS DISTINCT FROM txid_current() THEN
      UPDATE recon.projection_state
      SET touch_xid = txid_current()
      WHERE organization_id = p_org
        AND unit_kind = p_kind
        AND week_key = p_week
        AND driver_id IS NOT DISTINCT FROM p_driver
        AND vehicle_id IS NOT DISTINCT FROM p_vehicle;
    END IF;
    RETURN;
  END IF;

  INSERT INTO recon.projection_state (
    organization_id, unit_kind, week_key, driver_id, vehicle_id, status, touch_xid, updated_at
  ) VALUES (
    p_org, p_kind, p_week, p_driver, p_vehicle, 'pending', txid_current(), now()
  )
  ON CONFLICT (organization_id, unit_kind, week_key, driver_id, vehicle_id)
  DO UPDATE SET status = 'pending', last_error = NULL, touch_xid = txid_current(), updated_at = now();

  PERFORM pgmq.send(
    'recon_recompute',
    jsonb_build_object(
      'organizationId', p_org,
      'unitKind', p_kind,
      'weekKey', to_char(p_week, 'YYYY-MM-DD'),
      'driverId', p_driver,
      'vehicleId', p_vehicle,
      'reason', NULLIF(p_reason, '')
    )
  );
END;
$$;

-- Finish one calculation. true = the unit is fresh. false = something changed after the calculator
-- started, so the unit stays 'pending' and one new job is queued. Only a real change moves the stamp,
-- so this never loops by itself.
CREATE OR REPLACE FUNCTION recon.complete_unit(
  p_org text, p_kind text, p_week date, p_driver text, p_vehicle text,
  p_touch_xid bigint, p_inputs_hash text, p_reason text DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'recon', 'pgmq', 'public'
AS $$
DECLARE
  c_changed constant text := 'changed_during_calculation';
  v_id uuid;
  v_touch bigint;
BEGIN
  SELECT id, touch_xid INTO v_id, v_touch
  FROM recon.projection_state
  WHERE organization_id = p_org
    AND unit_kind = p_kind
    AND week_key = p_week
    AND driver_id IS NOT DISTINCT FROM p_driver
    AND vehicle_id IS NOT DISTINCT FROM p_vehicle
  FOR UPDATE;

  IF v_id IS NULL THEN
    RETURN true;
  END IF;

  IF v_touch IS DISTINCT FROM p_touch_xid THEN
    UPDATE recon.projection_state SET status = 'pending' WHERE id = v_id;
    PERFORM pgmq.send(
      'recon_recompute',
      jsonb_build_object(
        'organizationId', p_org,
        'unitKind', p_kind,
        'weekKey', to_char(p_week, 'YYYY-MM-DD'),
        'driverId', p_driver,
        'vehicleId', p_vehicle,
        'reason', c_changed
      )
    );
    RETURN false;
  END IF;

  UPDATE recon.projection_state
  SET status = 'fresh', inputs_hash = p_inputs_hash, computed_at = now(), last_error = NULL, updated_at = now()
  WHERE id = v_id;

  -- A courier week is worked out from the driver week. A driver week that had to be done again went
  -- to the back of the queue, so its courier week may already have used the old answer.
  IF p_kind = 'driver_week' AND p_reason = c_changed AND EXISTS (
    SELECT 1 FROM recon.projection_state
    WHERE organization_id = p_org AND unit_kind = 'courier_week' AND week_key = p_week AND driver_id = p_driver
  ) THEN
    PERFORM recon.enqueue_unit(p_org, 'courier_week', p_week, p_driver, NULL);
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION recon.complete_unit(text, text, date, text, text, bigint, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION recon.complete_unit(text, text, date, text, text, bigint, text, text) TO service_role;

-- Voiding, approving or correcting a payment changes the week as much as adding one.
CREATE OR REPLACE FUNCTION recon.tg_settlement_pending() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'recon', 'pgmq', 'public'
AS $$
BEGIN
  PERFORM recon.touch_driver_week(NEW.organization_id::text, NEW.driver_id, NEW.period_anchor, true);
  IF TG_OP = 'UPDATE' AND (OLD.driver_id, OLD.period_anchor) IS DISTINCT FROM (NEW.driver_id, NEW.period_anchor) THEN
    PERFORM recon.touch_driver_week(OLD.organization_id::text, OLD.driver_id, OLD.period_anchor, true);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS settlement_movements_recon_changed ON ledger.settlement_movements;
CREATE TRIGGER settlement_movements_recon_changed
AFTER UPDATE ON ledger.settlement_movements
FOR EACH ROW
WHEN ((OLD.status, OLD.kind, OLD.amount_minor, OLD.driver_id, OLD.period_anchor)
      IS DISTINCT FROM (NEW.status, NEW.kind, NEW.amount_minor, NEW.driver_id, NEW.period_anchor))
EXECUTE FUNCTION recon.tg_settlement_pending();

-- The calculator adds up what was paid and returned from these rows, not from settlement_movements, and
-- the two are saved one after the other (approving saves the movement first). So these rows count too.
CREATE OR REPLACE FUNCTION recon.tg_driver_settlement_tx_pending() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'recon', 'pgmq', 'public'
AS $$
DECLARE
  v_driver text := CASE WHEN TG_OP = 'DELETE' THEN OLD.driver_id ELSE NEW.driver_id END;
  v_org text;
BEGIN
  -- Saved again with nothing different (a backfill): no work to do.
  IF TG_OP = 'UPDATE' AND (OLD.driver_id, OLD.period_anchor, OLD.payload)
    IS NOT DISTINCT FROM (NEW.driver_id, NEW.period_anchor, NEW.payload) THEN
    RETURN NULL;
  END IF;

  -- No driver = the driver is being deleted and these rows go with them.
  SELECT d.organization_id INTO v_org FROM fleet.drivers d WHERE d.id = v_driver;
  IF v_org IS NULL THEN
    RETURN NULL;
  END IF;

  IF TG_OP <> 'DELETE' THEN
    PERFORM recon.touch_driver_week(v_org, NEW.driver_id, NEW.period_anchor, true);
  END IF;
  IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD.period_anchor IS DISTINCT FROM NEW.period_anchor) THEN
    PERFORM recon.touch_driver_week(v_org, OLD.driver_id, OLD.period_anchor, true);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION recon.tg_driver_settlement_tx_pending() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS driver_settlement_transactions_recon_pending ON ledger.driver_settlement_transactions;
CREATE TRIGGER driver_settlement_transactions_recon_pending
AFTER INSERT OR UPDATE OR DELETE ON ledger.driver_settlement_transactions
FOR EACH ROW EXECUTE FUNCTION recon.tg_driver_settlement_tx_pending();

NOTIFY pgrst, 'reload schema';

-- Week reconciliation functions are for the server only, and saving still queues the week.
-- Made-up ids, everything rolled back. Any failed check raises an error.
BEGIN;

INSERT INTO public.organizations (id, name, is_external, created_by_org_id)
VALUES ('00000000-0000-4000-8000-0000000000e1', 'ZZ Recon Lockdown Test', true, '00000000-0000-4000-8000-0000000000e1');

DO $$
DECLARE
  c_org constant text := '00000000-0000-4000-8000-0000000000e1';
  v_role text;
  v_call text;
  v_open text;
  v_stuck text;
BEGIN
  -- 1. No recon function (or public.recon_* wrapper) is open, and the server can still run every one.
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v_open
  FROM pg_proc p
  WHERE (p.pronamespace = 'recon'::regnamespace OR (p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'recon\_%'))
    AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'));
  IF v_open IS NOT NULL THEN
    RAISE EXCEPTION 'recon functions open to signed-in or signed-out users (revoke them in their migration): %', v_open;
  END IF;

  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v_stuck
  FROM pg_proc p
  WHERE (p.pronamespace = 'recon'::regnamespace OR (p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'recon\_%'))
    AND p.prorettype <> 'trigger'::regtype
    AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE');
  IF v_stuck IS NOT NULL THEN
    RAISE EXCEPTION 'recon functions the server cannot run: %', v_stuck;
  END IF;

  -- 2. Really calling them is refused.
  FOREACH v_role IN ARRAY ARRAY['authenticated', 'anon'] LOOP
    FOREACH v_call IN ARRAY ARRAY[
      format('SELECT recon.enqueue_unit(%L, ''driver_week'', ''2020-01-06'', ''zz-refused'', NULL, NULL)', c_org),
      format('SELECT recon.touch_driver_week(%L, ''zz-refused'', ''2020-01-06'', true)', c_org),
      format('SELECT recon.touch_vehicle_week(%L, ''zz-refused'', ''2020-01-06'')', c_org),
      format('SELECT public.recon_enqueue_unit(%L, ''driver_week'', ''2020-01-06'', ''zz-refused'', NULL, NULL)', c_org)
    ] LOOP
      BEGIN
        EXECUTE format('SET LOCAL ROLE %I', v_role);
        EXECUTE v_call;
        RAISE EXCEPTION 'NOT REFUSED for %: %', v_role, v_call;
      EXCEPTION WHEN insufficient_privilege THEN
        NULL; -- refused; leaving the block also puts the role back
      END;
    END LOOP;
  END LOOP;
  IF EXISTS (SELECT 1 FROM recon.projection_state WHERE organization_id = c_org) THEN
    RAISE EXCEPTION 'a refused call still queued a week';
  END IF;
END $$;

-- 3. Saving a trip, a fill and a payment as the server queues the week (and the next one it carries into).
SET LOCAL ROLE service_role;
INSERT INTO fleet.trips (id, legacy_kv_id, organization_id, driver_id, date)
VALUES ('zz-recon-trip', 'trip:zz-recon-trip', '00000000-0000-4000-8000-0000000000e1', 'zz-trip', '2020-01-08');
INSERT INTO fleet.fuel_entries (id, legacy_kv_id, organization_id, driver_id, vehicle_id, date)
VALUES ('zz-recon-fill', 'fuel_entry:zz-recon-fill', '00000000-0000-4000-8000-0000000000e1', 'zz-fill', 'zz-car', '2020-01-08');
INSERT INTO ledger.settlement_movements (organization_id, driver_id, period_anchor, kind, amount_minor, idempotency_key)
VALUES ('00000000-0000-4000-8000-0000000000e1', 'zz-payment', '2020-01-06', 'pay', 100, 'zz-recon-payment');
SELECT public.recon_enqueue_unit('00000000-0000-4000-8000-0000000000e1', 'driver_week', '2020-01-06', 'zz-wrapper', NULL, NULL);
RESET ROLE;

-- 4. A trigger also works when the person saving is signed in: it runs as its owner.
CREATE TEMP TABLE zz_recon_signed_in (LIKE fleet.trips INCLUDING DEFAULTS);
CREATE TRIGGER zz_recon_signed_in AFTER INSERT ON zz_recon_signed_in
FOR EACH ROW EXECUTE FUNCTION recon.tg_trip_pending();
GRANT INSERT ON zz_recon_signed_in TO authenticated;
SET LOCAL ROLE authenticated;
INSERT INTO zz_recon_signed_in (id, legacy_kv_id, organization_id, driver_id, date)
VALUES ('zz-recon-signed-in', 'trip:zz-recon-signed-in', '00000000-0000-4000-8000-0000000000e1', 'zz-signed-in', '2020-01-08');
RESET ROLE;

DO $$
DECLARE
  v_missing text;
BEGIN
  SELECT string_agg(concat_ws(' ', w.kind, w.who, w.week), ', ') INTO v_missing
  FROM (VALUES
    ('driver_week', 'zz-trip', '2020-01-06'), ('driver_week', 'zz-trip', '2020-01-13'),
    ('driver_week', 'zz-fill', '2020-01-06'), ('driver_week', 'zz-fill', '2020-01-13'),
    ('vehicle_week', 'zz-car', '2020-01-06'), ('vehicle_week', 'zz-car', '2020-01-13'),
    ('driver_week', 'zz-payment', '2020-01-06'), ('driver_week', 'zz-payment', '2020-01-13'),
    ('driver_week', 'zz-wrapper', '2020-01-06'),
    ('driver_week', 'zz-signed-in', '2020-01-06'), ('driver_week', 'zz-signed-in', '2020-01-13')
  ) AS w(kind, who, week)
  WHERE NOT EXISTS (
    SELECT 1 FROM recon.projection_state s
    WHERE s.organization_id = '00000000-0000-4000-8000-0000000000e1' AND s.unit_kind = w.kind
      AND s.week_key = w.week::date AND coalesce(s.driver_id, s.vehicle_id) = w.who AND s.status = 'pending'
  ) OR NOT EXISTS (
    SELECT 1 FROM pgmq.q_recon_recompute q
    WHERE q.message->>'organizationId' = '00000000-0000-4000-8000-0000000000e1' AND q.message->>'unitKind' = w.kind
      AND q.message->>'weekKey' = w.week AND coalesce(q.message->>'driverId', q.message->>'vehicleId') = w.who
  );
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'saved, but these weeks were not queued: %', v_missing;
  END IF;
  RAISE NOTICE 'recon functions server only: all checks passed';
END $$;

ROLLBACK;

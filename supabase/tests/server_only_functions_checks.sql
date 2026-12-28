-- Server-only functions: refused for signed-out and signed-in users, still working for the server,
-- the public.* wrappers, triggers and scheduled jobs. Made-up ids, everything rolled back.
BEGIN;

DO $$
DECLARE
  c_server constant text[] := ARRAY[
    'delivery.add_merchant_fault_balance(uuid, date, numeric)',
    'delivery.admin_console_day_stats(timestamptz, timestamptz)',
    'delivery.admin_merchant_order_counts(uuid[], timestamptz)',
    'delivery.create_inactive_town_from_boundary(uuid, text, text)',
    'delivery.inactive_waitlist_at_point(double precision, double precision)',
    'delivery.legacy_jsonb_zone_drift()',
    'delivery.market_launch_facts(uuid)',
    'delivery.next_remittance_settlement_ref(integer)',
    'delivery.overview_parish_shapes()',
    'delivery.overview_town_shapes()',
    'delivery.parish_foundation_parts(uuid)',
    'delivery.point_in_parish_foundation(uuid, double precision, double precision)',
    'delivery.point_in_zone_geom(uuid, double precision, double precision)',
    'delivery.promote_boundary_to_market_zone(uuid, text, text)',
    'delivery.promote_boundary_to_parish(uuid, text)',
    'delivery.reconcile_market_pcodes(boolean)',
    'delivery.refresh_market_net_coverage(uuid)',
    'delivery.resolve_containing_zones(double precision, double precision, uuid, uuid)',
    'delivery.sum_promo_fd_subsidy_used(timestamptz)',
    'delivery.sum_rush_pass_subsidy_used(uuid, timestamptz)',
    'delivery.union_admin3_to_market_zone(uuid, text[], text)',
    'delivery.void_abandoned_unpaid_orders()',
    'delivery.zone_geom_parts(uuid)',
    'payments.complete_payment_intent(uuid, text, text, numeric, text, numeric, jsonb)',
    'fleet.log_service(jsonb)'
  ];
  c_internal constant text[] := ARRAY[
    'fleet.assess_odometer_anomaly(text, numeric, timestamptz)',
    'fleet.assign_toll_tag(text, text, text)',
    'fleet.ensure_vehicle_inv_location(text, text)',
    'fleet.ensure_vehicle_inv_locations(text)',
    'fleet.maintenance_integrity_report(text)',
    'fleet.next_maintenance_log_number()',
    'fleet.r5_fix_phone_holder_opening(text)',
    'fleet.r5_migrate_equipment_and_kits(text)',
    'fleet.recompute_maintenance_schedule(text)',
    'fleet.retire_toll_tag(text, text, text, text)',
    'fleet.run_maintenance_nightly_check(text)',
    'fleet.scan_toll_low_balances()',
    'fleet.toll_tag_balance_rows(text)',
    'fleet.toll_tag_balance_rows(text, text)',
    'fleet.unassign_toll_tag(text, text)',
    'fuel.sealed_week_raise(text, date, uuid)',
    'ledger._batch_totals_apply(uuid, text, uuid, text, bigint, bigint)',
    'ledger._bump_org_version(uuid)',
    'ledger._week_totals_apply(uuid, date, uuid, text, text, text, text, bigint, bigint, bigint, bigint, bigint, timestamptz)',
    'private.vehicle_picture_fill_cursor_clear()',
    'private.vehicle_picture_fill_cursor_fresh()',
    'rush_money.lock_lines(uuid, uuid[])',
    'rush_money.lock_week(uuid, text, date, date)',
    'rush_money.week_payable(text, date, date)'
  ];
  v_fn text;
  v_role text;
  v_call text;
  v_open text;
BEGIN
  -- 1. Any function that runs as its owner in these schemas, including ones added later.
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v_open
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('delivery', 'fleet', 'fuel', 'ledger', 'payments', 'private', 'rush_money')
    AND p.prosecdef
    AND p.prorettype NOT IN ('trigger'::regtype, 'event_trigger'::regtype)
    AND has_function_privilege('anon', p.oid, 'EXECUTE'); -- true for a PUBLIC grant too
  IF v_open IS NOT NULL THEN
    RAISE EXCEPTION 'functions open to everyone (revoke them in their migration): %', v_open;
  END IF;

  -- 2. The named functions: nobody but the server (or only the owner).
  FOREACH v_fn IN ARRAY c_server || c_internal LOOP
    FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF has_function_privilege(v_role, v_fn, 'EXECUTE') THEN
        RAISE EXCEPTION '% may run %', v_role, v_fn;
      END IF;
    END LOOP;
  END LOOP;
  FOREACH v_fn IN ARRAY c_server LOOP
    IF NOT has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'the server cannot run %', v_fn;
    END IF;
  END LOOP;

  -- 3. Whatever calls an owner-only function runs as the owner too, so it keeps working.
  SELECT string_agg(DISTINCT c.oid::regprocedure::text, ', ') INTO v_open
  FROM unnest(c_internal) i
  JOIN pg_proc t ON t.oid = i::regprocedure
  JOIN pg_namespace n ON n.oid = t.pronamespace
  JOIN pg_proc c ON c.prosrc ~ ('\m' || n.nspname || '\.' || t.proname || '\M')
  WHERE NOT c.prosecdef;
  IF v_open IS NOT NULL THEN
    RAISE EXCEPTION 'these run as the caller but use an owner-only function: %', v_open;
  END IF;

  -- 4. Really calling them is refused.
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    FOREACH v_call IN ARRAY ARRAY[
      'SELECT delivery.reconcile_market_pcodes(false)',
      'SELECT delivery.refresh_market_net_coverage(gen_random_uuid())',
      'SELECT delivery.market_launch_facts(gen_random_uuid())',
      'SELECT fleet.next_maintenance_log_number()',
      'SELECT * FROM fleet.toll_tag_balance_rows(''zz-org'')',
      'SELECT payments.complete_payment_intent(gen_random_uuid(), ''zz'', ''zz'', 1, ''JMD'', 1, NULL)'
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
END $$;

-- 5. The server still runs its own, and reaches the owner-only ones through the public.* wrappers.
SET LOCAL ROLE service_role;
DO $$
BEGIN
  PERFORM delivery.reconcile_market_pcodes(false);
  PERFORM delivery.refresh_market_net_coverage(gen_random_uuid());
  PERFORM delivery.overview_town_shapes(), delivery.overview_parish_shapes();
  PERFORM * FROM delivery.legacy_jsonb_zone_drift();
  PERFORM * FROM delivery.resolve_containing_zones(18.0, -76.8, NULL, NULL);
  PERFORM delivery.sum_promo_fd_subsidy_used(now());
  IF (payments.complete_payment_intent(gen_random_uuid(), 'zz', 'zz', 1, 'JMD', 1, NULL)->>'reason') IS DISTINCT FROM 'intent_not_found' THEN
    RAISE EXCEPTION 'the server cannot reach the payment step';
  END IF;
  PERFORM public.next_maintenance_log_number();
  PERFORM public.recompute_maintenance_schedule('zz-no-car');
  PERFORM * FROM public.maintenance_integrity_report('zz-org');
  PERFORM * FROM public.fleet_toll_tag_balance_rows('zz-org');
  PERFORM * FROM public.rush_week_payable('driver', '2020-01-06', '2020-01-12');
END $$;
RESET ROLE;

-- 6. The scheduled jobs run as postgres.
SELECT fleet.scan_toll_low_balances();
SELECT fleet.run_maintenance_nightly_check('zz-org');
SELECT private.vehicle_picture_fill_cursor_fresh();

ROLLBACK;

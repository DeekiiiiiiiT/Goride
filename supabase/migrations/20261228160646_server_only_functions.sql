-- Function permissions tidy-up: these functions are for the server and the database only.
-- No app calls them as a signed-in user. Permissions only; no function body or data changes.
-- A NEW function starts open: set its permissions in its own migration.
-- Checked by scripts/assert-public-fn-revoke-anon.mjs and supabase/tests/server_only_functions_checks.sql.

-- 1. Called by the server (service role).
REVOKE EXECUTE ON FUNCTION
  delivery.add_merchant_fault_balance(uuid, date, numeric),
  delivery.admin_console_day_stats(timestamptz, timestamptz),
  delivery.admin_merchant_order_counts(uuid[], timestamptz),
  delivery.create_inactive_town_from_boundary(uuid, text, text),
  delivery.inactive_waitlist_at_point(double precision, double precision),
  delivery.legacy_jsonb_zone_drift(),
  delivery.market_launch_facts(uuid),
  delivery.next_remittance_settlement_ref(integer),
  delivery.overview_parish_shapes(),
  delivery.overview_town_shapes(),
  delivery.parish_foundation_parts(uuid),
  delivery.point_in_parish_foundation(uuid, double precision, double precision),
  delivery.point_in_zone_geom(uuid, double precision, double precision),
  delivery.promote_boundary_to_market_zone(uuid, text, text),
  delivery.promote_boundary_to_parish(uuid, text),
  delivery.reconcile_market_pcodes(boolean),
  delivery.refresh_market_net_coverage(uuid),
  delivery.resolve_containing_zones(double precision, double precision, uuid, uuid),
  delivery.sum_promo_fd_subsidy_used(timestamptz),
  delivery.sum_rush_pass_subsidy_used(uuid, timestamptz),
  delivery.union_admin3_to_market_zone(uuid, text[], text),
  delivery.void_abandoned_unpaid_orders(),
  delivery.zone_geom_parts(uuid),
  payments.complete_payment_intent(uuid, text, text, numeric, text, numeric, jsonb),
  fleet.log_service(jsonb)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  delivery.add_merchant_fault_balance(uuid, date, numeric),
  delivery.admin_console_day_stats(timestamptz, timestamptz),
  delivery.admin_merchant_order_counts(uuid[], timestamptz),
  delivery.create_inactive_town_from_boundary(uuid, text, text),
  delivery.inactive_waitlist_at_point(double precision, double precision),
  delivery.legacy_jsonb_zone_drift(),
  delivery.market_launch_facts(uuid),
  delivery.next_remittance_settlement_ref(integer),
  delivery.overview_parish_shapes(),
  delivery.overview_town_shapes(),
  delivery.parish_foundation_parts(uuid),
  delivery.point_in_parish_foundation(uuid, double precision, double precision),
  delivery.point_in_zone_geom(uuid, double precision, double precision),
  delivery.promote_boundary_to_market_zone(uuid, text, text),
  delivery.promote_boundary_to_parish(uuid, text),
  delivery.reconcile_market_pcodes(boolean),
  delivery.refresh_market_net_coverage(uuid),
  delivery.resolve_containing_zones(double precision, double precision, uuid, uuid),
  delivery.sum_promo_fd_subsidy_used(timestamptz),
  delivery.sum_rush_pass_subsidy_used(uuid, timestamptz),
  delivery.union_admin3_to_market_zone(uuid, text[], text),
  delivery.void_abandoned_unpaid_orders(),
  delivery.zone_geom_parts(uuid),
  payments.complete_payment_intent(uuid, text, text, numeric, text, numeric, jsonb),
  fleet.log_service(jsonb)
TO service_role;

-- 2. Called only inside the database: by the public.* wrappers, triggers and scheduled jobs,
--    which all run as the owner. No other role needs them.
REVOKE EXECUTE ON FUNCTION
  fleet.assess_odometer_anomaly(text, numeric, timestamptz),
  fleet.assign_toll_tag(text, text, text),
  fleet.ensure_vehicle_inv_location(text, text),
  fleet.ensure_vehicle_inv_locations(text),
  fleet.maintenance_integrity_report(text),
  fleet.next_maintenance_log_number(),
  fleet.r5_fix_phone_holder_opening(text),
  fleet.r5_migrate_equipment_and_kits(text),
  fleet.recompute_maintenance_schedule(text),
  fleet.retire_toll_tag(text, text, text, text),
  fleet.run_maintenance_nightly_check(text),
  fleet.scan_toll_low_balances(),
  fleet.toll_tag_balance_rows(text),
  fleet.toll_tag_balance_rows(text, text),
  fleet.unassign_toll_tag(text, text),
  fuel.sealed_week_raise(text, date, uuid),
  ledger._batch_totals_apply(uuid, text, uuid, text, bigint, bigint),
  ledger._bump_org_version(uuid),
  ledger._week_totals_apply(uuid, date, uuid, text, text, text, text, bigint, bigint, bigint, bigint, bigint, timestamptz),
  private.vehicle_picture_fill_cursor_clear(),
  private.vehicle_picture_fill_cursor_fresh(),
  rush_money.lock_lines(uuid, uuid[]),
  rush_money.lock_week(uuid, text, date, date),
  rush_money.week_payable(text, date, date)
FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';

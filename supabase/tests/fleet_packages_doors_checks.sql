-- Fleet packages: nothing new gets around the server check (done tests 24, 36, 37 and 38 in docs/plans/fleet-packages.md).
-- Changes nothing (ends with rollback). Fails when a new database function or table can be reached by a signed-in person,
-- or a new scheduled job appears, until it is placed on a list here on purpose.
-- Run: psql -v ON_ERROR_STOP=1 -f supabase/tests/fleet_packages_doors_checks.sql
begin;
create function pg_temp.ok(p_what text, p_true boolean) returns void language plpgsql as $$
begin if p_true is distinct from true then raise exception 'FAILED: %', p_what; end if; raise notice 'ok: %', p_what; end $$;
create function pg_temp.none(p_what text, p_got text) returns void language plpgsql as $$
begin if p_got is not null then raise exception 'FAILED: %: %', p_what, p_got; end if; raise notice 'ok: %', p_what; end $$;
create function pg_temp.words(p text) returns text[] language sql as $$ select regexp_split_to_array(btrim(p), '\s+') $$;

-- ── What a signed-in person can reach ───────────────────────────────────────────────────────────
-- Checked one by one on 1 Jan 2027: the toll and fuel ones ask fleet.plan_door or fleet.toll_door first; the rest hold no company's records
-- for a caller, check the caller themselves, or are closed on live (the test copy gives out more rights than live).
select pg_temp.none('[38] a function nobody has placed', (select string_agg(distinct n.nspname || '.' || p.proname, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'fleet', 'recon') and has_function_privilege('authenticated', p.oid, 'execute') and p.prorettype <> 'trigger'::regtype
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
    and not (n.nspname || '.' || p.proname = any (pg_temp.words('
  fleet._map_legacy_checklist_to_category fleet.can_read_org fleet.coverage_day_amount fleet.coverage_overlaps fleet.finance_statement_drift fleet.inv_ledger_canonical
  fleet.payload_company_id fleet.plan_door fleet.post_expense_bill fleet.recognise_coverage_through_today fleet.record_expense_payment fleet.toll_door fleet.try_timestamptz
  fleet.ttag_pull_can_read fleet.void_expense_bill public.accrue_storage_days public.api_usage_events_between public.api_usage_top_routes public.api_usage_totals
  public.apply_parts_usage_for_work_order public.assert_group_fit_allowed public.backfill_work_order_part_links public.bulk_insert_toll_ledger public.catalog_blast_radius
  public.catalog_coverage_matrix public.decide_part_rule_proposal public.delivery_courier_upsert_presence public.delivery_couriers_in_h3_cells
  public.delivery_refresh_surge_now public.dfp_service_line_matches public.driver_audit_events_since public.edge_insert_vehicle_catalog_row
  public.finance_doctor_anon_execute_audit public.fleet_assign_toll_tag public.fleet_compute_vehicle_tag_balance public.fleet_delete_master
  public.fleet_driver_lifetime_totals public.fleet_retire_toll_tag public.fleet_scan_toll_low_balances public.fleet_station_counts public.fleet_station_fill_summary
  public.fleet_toll_cost_by_day public.fleet_toll_tag_balance_rows public.fleet_unassign_toll_tag public.fleet_upsert_master public.freeze_settlement_periods_batch
  public.fuel_drift_run_now public.fuel_drift_status public.fuel_entries_amount_sum public.fuel_expense_ledger_totals public.fuel_v2_metrics public.guided_category_id
  public.guided_fit_rows public.guided_part_jobs public.jwt_org_id public.kv_doc_index_keys public.ledger_backfill_kv_ledger_event_batch
  public.ledger_backfill_rides_payment_journal_batch public.ledger_batch_totals public.ledger_count_entries_by_batch public.ledger_delete_entries
  public.ledger_delete_source_receipts public.ledger_driver_page public.ledger_entry_detail public.ledger_org_version public.ledger_page public.ledger_post_entry
  public.ledger_post_financial_event public.ledger_product_balances public.ledger_range_summary public.ledger_recon_check public.ledger_reconcile_amounts
  public.ledger_reconcile_islands public.ledger_reverse_entry public.ledger_soak_status public.ledger_week_summary public.logistics_accept_job_offer
  public.matching_accept_driver_offer public.parts_catalog_coverage public.parts_fleet_coverage public.parts_term_search public.preview_guided_fit
  public.purge_old_activity_data public.purge_order_messages_retention public.rbac_is_platform_user public.rbac_user_has_permission public.rbac_user_has_product_access
  public.rbac_user_max_role_level public.rbac_user_permission_keys public.refresh_catalog_demand_and_readiness public.refresh_catalog_variant_demand
  public.refresh_repeat_part_alerts public.refresh_variant_parts_readiness public.release_week_close_lock public.replace_guided_fit
  public.reverse_parts_usage_for_work_order public.rides_apply_pending_driver_debt public.rides_cancel_ride_request public.rides_cancel_stale_matching_rides
  public.rides_create_ride_request public.rides_dispatch_due_scheduled_rides public.rides_drivers_in_h3_cells public.rides_expire_all_pending_offers
  public.rides_expire_driver_pending_offers public.rides_expire_pending_offers public.rides_insert_driver_offer public.rides_insert_location_update
  public.rides_patch_driver_offer public.rides_patch_ride_request public.rides_post_payment_journal_line public.rides_read_surge_multiplier
  public.rides_rider_has_active_ride public.rides_run_cash_settlement_timeout public.rides_run_matching_hygiene public.rides_supersede_pending_offers
  public.rides_upsert_driver_presence public.rides_upsert_surge_cell public.roam_ride_funnel public.rules_reach public.rush_lock_lines public.rush_lock_week
  public.rush_post_journal public.rush_transition_money_state public.rush_week_payable public.save_component_applicability public.statement_week_rollup
  public.sum_settlement_queue_totals public.svc_coverage_contracts public.svc_finance_coverage_lines public.svc_finance_week_locked public.svc_finance_week_sides
  public.svc_lock_finance_week public.svc_module_purchase_attach_org public.svc_module_purchase_complete public.svc_module_purchase_fail public.svc_module_purchase_get
  public.svc_module_purchase_id_by_txn public.svc_module_purchase_insert public.svc_module_purchase_latest_completed public.svc_module_purchase_set_redirect
  public.svc_module_purchase_status public.svc_post_expense_bill public.svc_record_expense_payment public.svc_rush_fleet_week_money public.svc_void_expense_bill
  public.sweep_stale_presence public.toll_disputes_enabled public.toll_logged_trips_enabled public.toll_rider_pays_driver_enabled public.toll_settlement_active_credits
  public.toll_settlement_apply public.toll_settlement_reverse public.toll_v2_command public.toll_v2_disputes public.toll_v2_enabled public.toll_v2_import_reports
  public.toll_v2_metrics public.toll_v2_tag_activity public.toll_v2_toll_settings public.toll_v2_ttag_balance_at_week_end public.toll_v2_week_desk
  public.toll_v2_week_result public.toll_v2_weeks public.trip_analytics_anomalies public.trip_analytics_cancellations public.trip_analytics_coverage
  public.trip_analytics_economics public.trip_analytics_geo public.trip_analytics_heatmap public.trip_analytics_kpis public.trip_analytics_settings_save
  public.trip_analytics_volume public.trip_analytics_watermark public.trip_anomaly_review_save public.trip_fact_page public.trip_facts_parity public.try_claim_week_close
  public.universal_parts_for_variant public.user_owns_org')))));
select pg_temp.none('[37] company records read straight from a table', (select string_agg(c.oid::regclass::text, ', ') from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'v', 'm', 'p') and (n.nspname in ('fleet', 'recon') or (n.nspname = 'public' and (c.relname like 'fleet\_%' or c.relname like 'recon\_%' or c.relname like 'fuel\_%' and c.relname not in ('fuel_petrojam_prices', 'fuel_retail_price_markup', 'fuel_product_profiles', 'fuel_route_cache') or c.relname like 'toll\_%'
      or c.relname like 'maintenance\_%' or c.relname like 'financ%' or c.relname like 'week\_%' or c.relname like 'ledger\_%' and c.relname not in ('ledger_scoped_dominion', 'ledger_scoped_passenger') or c.relname in ('evidence_files', 'kv_store_37f42386'))))
    and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
    and (has_any_column_privilege('authenticated', c.oid, 'select') or has_any_column_privilege('anon', c.oid, 'select'))));
select pg_temp.ok('[62] public fuel prices stay readable', has_table_privilege('authenticated', 'public.fuel_petrojam_prices', 'select') and has_table_privilege('authenticated', 'public.fuel_retail_price_markup', 'select')
  and has_table_privilege('authenticated', 'public.driver_profiles', 'select') and has_table_privilege('authenticated', 'public.organizations', 'select'));

-- ── Every scheduled job and its rule ────────────────────────────────────────────────────────────
create temp table job_rule (rule text, jobs text);
insert into job_rule values
  ('skips', 'jaa-pull jaa-check jaa-gas-update-1 jaa-gas-update-2 jaa-gas-update-3 jaa-gas-update-4 jaa-gas-update-retry toll-v2-matcher-sweep toll-v2-nightly fleet-toll-low-balance fuel-photo-read station-check-release fuel-new-station-checks fuel-v3-nightly fuel-period-auto-close fuel-period-job-sweep service-paper-read fleet-maintenance-nightly fleet-maintenance-events mm-hard-use-nightly fleet-inventory-nightly-integrity fleet-report-schedules rental-night'),
  ('base', 'vehicle-picture-worker vehicle-picture-fill fleet-activity-drift-check fleet-ops-periods-nightly ai-allowance-tidy fleet-plans-hourly fleet-plan-waiting-work'),
  ('money safety', 'recon-worker-wake fleet-finance-recon-nightly fleet-finance-doctor-nightly finance-statement-drift-nightly fuel-drift-check-nightly'),
  ('clean-up and privacy', 'fleet-evidence-cleanup-daily service-paper-cleanup driver-offline-receipts-purge driver-bank-accounts-clean-up fill-gps-tidy rental-files purge_fleet_activity_400d file-link-resign-monthly'),
  ('not a company''s', 'catalog-demand-readiness catalog-research-browser-checks catalog-research-notices catalog-research-unstick catalog-research-worker catalog-sync dominion-score-master-data fuel-pins-confirm geo-adopted-reconcile geo-quality-refresh job-alerts-hourly ledger-io-snapshots-hourly maintenance-manual-worker mm-book-status-sweep mm-wrong-car-recount part-import-staging-purge part-match-nightly part-match-retention-cleanup part-picture-worker partners-clean-up partners-closing-notice partners-hold-asks partners-morning-email partners-morning-list partners-morning-push partners-old-businesses partners-orders partners-photo-clean-up parts-readiness-catch-up parts-repeat-alerts parts-sourcing-outbox-drain petrojam-weekly-sync pgss-daily-reset places-migration-health places-price-engine-daily platform-role-consistency-nightly plug-bus-check plug-daily-alerts plug-fuel-gps-tidy plug-job-watch plug-messages plug-messages-clean plug-paper-reads-clean plug-ta-check plug-ta-clean plug-use-counts-clean purge-cron-run-details-7d purge-disk-io-logs-90d purge_ride_location_updates_30d refresh_driver_directory_stats_hourly research-close-covered rides_apply_pending_driver_debt_daily rush-money-recon rush-money-scores rush-pass-renew rush-void-abandoned-orders');
select pg_temp.none('[24, 38] a scheduled job with no rule', (select string_agg(j.jobname, ', ') from cron.job j where not exists (select 1 from job_rule r where j.jobname = any (pg_temp.words(r.jobs)))));
select pg_temp.none('[24] a job in the database that forgets to skip', (select string_agg(f, ', ') from unnest(array['toll_system.nightly_run', 'toll_system.match_pending', 'fleet.scan_toll_low_balances', 'fuel_system.nightly_run', 'fleet.process_maintenance_events',
  'fleet.run_maintenance_nightly_check', 'fleet.mm_sync_odometer_needed_alerts', 'fleet.inv_nightly_integrity', 'fleet.rental_night', 'places.open_new_station_checks', 'public.mm_decide_hard_use', 'public.service_paper_read_claim',
  'public.fuel_photo_read_claim', 'public.telematics_save_days', 'places.station_check_release_claim']) f
  where not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname || '.' || p.proname = f and p.prosrc like '%fleet.plan_skips(%')));

-- ── The doors themselves ────────────────────────────────────────────────────────────────────────
insert into auth.users (id, email) values ('fb000000-0000-4000-8000-0000000000f1', 'plan-doors@local.test');
insert into public.organizations (id, name, business_type, service_lines, owner_id, product_line) select ('fb000000-0000-4000-8000-00000000000' || n)::uuid, 'Plan doors ' || n, 'rideshare', '{rideshare}', 'fb000000-0000-4000-8000-0000000000f1', 'fleet' from generate_series(1, 2) n;
insert into fleet.company_plan_features (organization_id, feature_key, kind, why, made_by) select 'fb000000-0000-4000-8000-000000000001', f, 'off', 'check', 'check' from unnest(array['tolls', 'fuel']) f;
create function pg_temp.says(p_sql text) returns text language plpgsql as $$ begin execute p_sql; return 'allowed'; exception when others then return sqlerrm; end $$;
select set_config('request.jwt.claims', '{"sub": "fb000000-0000-4000-8000-0000000000f1", "app_metadata": {"organizationId": "fb000000-0000-4000-8000-000000000001"}}', true);
select pg_temp.ok('in watch mode nothing is refused', pg_temp.says('select public.toll_v2_weeks()') <> 'NOT_IN_PLAN' and fleet.plan_skips('tolls') = '{}');
update fleet.plan_settings set mode = 'on';
select pg_temp.none('[12, 36] a toll or fuel call that still answers', (select string_agg(q || ' said ' || pg_temp.says(q), '; ') from unnest(array['select public.toll_v2_command(''seal_week'', ''{}'')', 'select public.toll_v2_weeks()', 'select public.toll_v2_disputes(null)',
  'select public.toll_v2_import_reports(current_date)', 'select public.toll_v2_metrics()', 'select public.toll_v2_tag_activity(''x'', current_date, current_date)', 'select public.toll_v2_toll_settings()', 'select public.toll_v2_ttag_balance_at_week_end(current_date)',
  'select public.toll_v2_week_desk(current_date)', 'select public.toll_v2_week_result(current_date)', 'select * from public.fleet_toll_cost_by_day(current_date, current_date)', 'select public.fuel_drift_status()', 'select public.fuel_drift_run_now()', 'select public.fuel_v2_metrics()']) q
  where pg_temp.says(q) <> 'NOT_IN_PLAN'));
insert into fleet.toll_tags (id, organization_id, legacy_kv_id) values ('plan-doors-tag', 'fb000000-0000-4000-8000-000000000001', 'plan-doors-tag');
select pg_temp.ok('[36] with old tolls: looking works, changing doesn''t', pg_temp.says('select public.toll_v2_weeks()') not in ('NOT_IN_PLAN', 'VIEW_ONLY') and pg_temp.says('select public.toll_v2_command(''seal_week'', ''{}'')') = 'VIEW_ONLY');
select pg_temp.ok('[24] the jobs skip that company and serve the others', 'fb000000-0000-4000-8000-000000000001' = any (fleet.plan_skips('tolls')) and not 'fb000000-0000-4000-8000-000000000002' = any (fleet.plan_skips('tolls')));
update fleet.product_features set paused_at = now(), paused_by = 'check', paused_why = 'check' where key = 'fuel';
select pg_temp.ok('[54] a pause stops photo reading for everyone, never sealing', 'fb000000-0000-4000-8000-000000000002' = any (fleet.plan_skips('fuel', true)) and not 'fb000000-0000-4000-8000-000000000002' = any (fleet.plan_skips('fuel')));
select pg_temp.ok('every job still runs', (select count(*) from (select toll_system.nightly_run()::text union all select fuel_system.nightly_run()::text union all select fleet.process_maintenance_events(5)::text union all select fleet.run_maintenance_nightly_check()::text
  union all select fleet.inv_nightly_integrity()::text union all select places.open_new_station_checks()::text union all select public.mm_decide_hard_use()::text union all select fleet.scan_toll_low_balances()::text union all select public.telematics_save_days('[]')::text
  union all select count(*)::text from public.service_paper_read_claim(1) union all select count(*)::text from public.fuel_photo_read_claim(1) union all select count(*)::text from places.station_check_release_claim(1) union all select count(*)::text from public.toll_sys_match_pending()) q) = 13);

-- ── Driver work is kept, once ───────────────────────────────────────────────────────────────────
update fleet.product_features set paused_at = null, paused_by = null, paused_why = null where key = 'fuel';
select public.svc_plan_hold('fb000000-0000-4000-8000-000000000002', 'fb000000-0000-4000-8000-0000000000f1', 'd1', 'fb000000-0000-4000-8000-0000000000c1', 'fuel_fill', 'fuel', 'PAUSED', null, '2026-12-29 15:00Z', '{"body": {"receiptUrl": "photo"}}') from generate_series(1, 2);
select pg_temp.ok('[46] sent twice, kept once, with its photo', (select count(*) = 1 and bool_and(payload_json::text like '%photo%') from fleet.driver_work_review where organization_id = 'fb000000-0000-4000-8000-000000000002'));
select pg_temp.ok('[53] it holds its own week', (select count(*) from public.svc_plan_waiting_work('fb000000-0000-4000-8000-000000000002', '2026-12-28')) = 1 and (select count(*) from public.svc_plan_waiting_work('fb000000-0000-4000-8000-000000000002', '2026-12-21')) = 0);
select pg_temp.ok('once the pause ends it goes through', (select count(*) from public.svc_plan_released_work(100) where organization_id = 'fb000000-0000-4000-8000-000000000002') = 1);
select pg_temp.ok('[53] moved on, its week can close', public.svc_plan_move_work('fb000000-0000-4000-8000-000000000002', (select id from fleet.driver_work_review where organization_id = 'fb000000-0000-4000-8000-000000000002'), '2026-12-28'));
select pg_temp.ok('[53] and no longer holds it', (select count(*) from public.svc_plan_waiting_work('fb000000-0000-4000-8000-000000000002', '2026-12-28')) = 0);
select pg_temp.ok('[53] the week it was moved to holds it instead', (select count(*) from public.svc_plan_waiting_work('fb000000-0000-4000-8000-000000000002', '2027-01-04')) = 1);
select pg_temp.ok('[53] moving it from its old week again changes nothing', public.svc_plan_move_work('fb000000-0000-4000-8000-000000000002', (select id from fleet.driver_work_review where organization_id = 'fb000000-0000-4000-8000-000000000002'), '2026-12-28'));
select pg_temp.ok('[53] it is still in the week it was moved to', (select later_week = '2027-01-04' from fleet.driver_work_review where organization_id = 'fb000000-0000-4000-8000-000000000002'));
select pg_temp.ok('[53] it can be moved on once more from its new week', public.svc_plan_move_work('fb000000-0000-4000-8000-000000000002', (select id from fleet.driver_work_review where organization_id = 'fb000000-0000-4000-8000-000000000002'), '2027-01-04'));
select pg_temp.ok('[53] and then only that week holds it', (select count(*) from public.svc_plan_waiting_work('fb000000-0000-4000-8000-000000000002', '2027-01-04')) = 0 and (select count(*) from public.svc_plan_waiting_work('fb000000-0000-4000-8000-000000000002', '2027-01-11')) = 1);

-- ── What can't go in never holds up the rest ────────────────────────────────────────────────────
update fleet.driver_work_review set last_tried_at = now() where status = 'needs_review' and organization_id <> 'fb000000-0000-4000-8000-000000000001';
select public.svc_plan_hold('fb000000-0000-4000-8000-000000000002', 'fb000000-0000-4000-8000-0000000000f1', 'd1', 'fb000000-0000-4000-8000-0000000000c2', 'split_fill', 'split_fill', 'PAUSED', null, '2026-12-30 15:00Z', '{"body": {}}');
select pg_temp.ok('one never tried goes before an older one that was', (select feature_key = 'split_fill' from fleet.driver_work_review where id = (select id from public.svc_plan_released_work(1))));
select pg_temp.ok('and then waits behind the others', (select last_tried_at is not null from fleet.driver_work_review where client_item_id = 'fb000000-0000-4000-8000-0000000000c2'));

-- ── A pause holds its parts too, also while packages only watch ─────────────────────────────────
update fleet.plan_settings set mode = 'watch';
update fleet.product_features set paused_at = now(), paused_by = 'check', paused_why = 'check' where key = 'fuel';
select pg_temp.ok('[20] watching: work held by a paused feature stays held, its parts too', not fleet.plan_job_on('fb000000-0000-4000-8000-000000000002', 'fuel') and not fleet.plan_job_on('fb000000-0000-4000-8000-000000000002', 'split_fill') and fleet.plan_job_on('fb000000-0000-4000-8000-000000000002', 'tolls')
  and not exists (select 1 from public.svc_plan_released_work(100) where organization_id = 'fb000000-0000-4000-8000-000000000002'));
update fleet.product_features set paused_at = null, paused_by = null, paused_why = null where key = 'fuel';
select pg_temp.ok('[20] and goes in once the pause ends', (select count(*) from public.svc_plan_released_work(100) where organization_id = 'fb000000-0000-4000-8000-000000000002') = 2);
rollback;

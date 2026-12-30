-- Checks for *_server_function_fixes.sql. Test copy only; everything is rolled back.
-- docker exec -i <db container> psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/server_function_fixes_checks.sql
begin;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as $$ select ('f1c50000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- ── recently added parts ──
insert into public.vehicle_catalog (id, make, model, chassis_code, production_start_year, powertrain_status) values (pg_temp.u(1), 'Fix', 'Fixmodel', 'F1', 2015, 'needs_check');
insert into public.maintenance_service_categories (id, code, name, kind, icon_key, sort_order) values (pg_temp.u(2), 'fix-area', 'Fix area', 'system', 'wrench', 990);
insert into public.maintenance_service_categories (id, code, name, kind, op_code, parent_id, icon_key, sort_order, is_part, part_type_status, position_scheme) values
  (pg_temp.u(3), 'fix-belt', 'Fix belt', 'component', 'FIX-BELT', pg_temp.u(2), 'wrench', 991, true, 'active', 'none'),
  (pg_temp.u(4), 'fix-hose', 'Fix hose', 'component', 'FIX-HOSE', pg_temp.u(2), 'wrench', 992, true, 'active', 'none');
insert into public.part_category (id, slug, label) values (pg_temp.u(5), 'fix', 'Fix');
insert into public.part_interchange_group (id, code, fit_scope) values (pg_temp.u(6), 'FIX-G1', 'body');
insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, part_kind, interchange_group_id, maintenance_component_id, catalog_decision, evidence_url)
values (pg_temp.u(7), pg_temp.u(5), 'Fix belt', 'FIX-1', 'Toyota', 'oem', pg_temp.u(6), pg_temp.u(3), 'confirmed', 'https://example.com/a'),
  (pg_temp.u(8), pg_temp.u(5), 'Fix hose', 'FIX-2', 'Toyota', 'oem', null, pg_temp.u(4), 'confirmed', 'https://example.com/a');
insert into public.part_listing (interchange_group_id, vehicle_catalog_id, evidence_url) values (pg_temp.u(6), pg_temp.u(1), 'https://example.com/a');
insert into public.part_import_batch (id, code, import_kind, status, promoted_at, fits_created) values (pg_temp.u(9), 'FIX-BATCH', 'self_serve_add', 'imported', now() + interval '1 day', 3);
insert into public.part_import_change (batch_id, table_name, row_id, op, after) values (pg_temp.u(9), 'part_master', pg_temp.u(7), 'insert', '{}');
select pg_temp.check(public.self_serve_part_recent(5)->0->>'summaryLine' = '1 fix belt · Fixmodel', 'the list of recently added parts names the part and its car');
insert into public.part_import_change (batch_id, table_name, row_id, op, after) values (pg_temp.u(9), 'part_master', pg_temp.u(8), 'insert', '{}');
select pg_temp.check(public.self_serve_part_recent(5)->0->>'summaryLine' = '2 parts · 3 fits', 'and does not call two kinds of part by one name');

-- ── research jobs that keep crashing ──
insert into public.catalog_research_job (id, job_type, group_key, vehicle_catalog_id, maintenance_component_id, state, origin, attempts, updated_at) values
  (pg_temp.u(21), 'part', 'fix-1', pg_temp.u(1), pg_temp.u(3), 'researching', 'fleet', 4, now() - interval '1 hour'),
  (pg_temp.u(22), 'part', 'fix-2', pg_temp.u(1), pg_temp.u(3), 'checking', 'fleet', 3, now() - interval '1 hour'),
  (pg_temp.u(23), 'part', 'fix-3', pg_temp.u(1), pg_temp.u(3), 'researching', 'fleet', 9, now());
select public.catalog_research_unstick();
select pg_temp.check((select state || ' ' || last_error from public.catalog_research_job where id = pg_temp.u(21)) = 'failed max_attempts', 'a job that died in its fourth try fails');
select pg_temp.check((select state from public.catalog_research_job where id = pg_temp.u(22)) = 'queued', 'one with tries left goes back in the queue');
select pg_temp.check((select state from public.catalog_research_job where id = pg_temp.u(23)) = 'researching', 'one that is running is left alone');
select public.catalog_research_priority_enqueue(pg_temp.u(21));
select pg_temp.check((select state = 'queued' and attempts = 0 from public.catalog_research_job where id = pg_temp.u(21)), 'a person asking for it again gives it its tries back');

-- ── settings the server could not read ──
insert into rides.dispatch_settings (id) values (1) on conflict do nothing;
set local role service_role;
select pg_temp.check((select count(*) from public.rides_dispatch_settings) = 1, 'the server reads the matching settings');
select pg_temp.check((select count(*) from public.rides_app_permission_policy) >= 0, 'and the phone permission settings');
reset role;
select pg_temp.check(not bool_or(has_table_privilege(r, t, 'select')), 'visitors and signed-in people still cannot')
  from unnest(array['anon', 'authenticated']) r, unnest(array['rides.dispatch_settings', 'rides.app_permission_policy']) t;

-- ── duplicate indexes ──
select pg_temp.check(count(*) = 6, 'each dropped index still has its twin') from pg_indexes
where (schemaname, indexname) in (('delivery', 'courier_availability_driver_id_uidx'), ('delivery', 'order_events_order_id_idx'), ('delivery', 'orders_merchant_id_idx'),
  ('delivery', 'orders_courier_id_idx'), ('delivery', 'orders_customer_id_idx'), ('payments', 'merchant_adjustments_merchant_id_idx'));
select pg_temp.check(count(*) = 0, 'and the copies are gone') from pg_indexes
where indexname in ('courier_availability_driver_id_idx', 'idx_order_events_order', 'idx_orders_merchant', 'idx_orders_courier', 'idx_orders_customer', 'idx_merchant_adjustments_merchant');
rollback;

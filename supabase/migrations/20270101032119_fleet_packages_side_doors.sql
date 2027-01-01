-- Fleet packages, part 3: the ways around the server check, closed, and driver work kept when its feature is off.
-- Plan: docs/plans/fleet-packages.md (section 10). In watch mode nothing here refuses or skips anything.

-- ── Calls a signed-in person can make straight to the database ──────────────────────────────────
-- true, or refused. Looking needs On or View only; changing needs On. Service calls carry no company and pass.
create function fleet.plan_door(p_feature text, p_change boolean) returns boolean
language plpgsql stable security definer set search_path to '' as $$
declare v_org uuid := toll_read.current_company(); v_state text;
begin
  if v_org is null or (select s.mode from fleet.plan_settings s) <> 'on' then return true; end if;
  select f.state into v_state from fleet.plan_features(v_org) f where f.key = p_feature;
  if not found or v_state = 'on' or (v_state = 'view' and not p_change) then return true; end if;
  raise exception using message = case when v_state = 'view' then 'VIEW_ONLY' else 'NOT_IN_PLAN' end, detail = jsonb_build_object('feature', p_feature)::text, errcode = 'P0001';
end $$;
revoke all on function fleet.plan_door(text, boolean) from public, anon;
grant execute on function fleet.plan_door(text, boolean) to authenticated, service_role;

-- ── Jobs ────────────────────────────────────────────────────────────────────────────────────────
-- Companies a feature's job leaves out. p_automatic = also leave everyone out while the feature is paused:
-- only for photo reading, card updates, tag pulls and emails. Sealing, closing and matching never look at Pause.
create function fleet.plan_skips(p_feature text, p_automatic boolean default false) returns text[]
language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(c.organization_id::text), '{}') from fleet.company_feature_copy c
  where ((select s.mode from fleet.plan_settings s) = 'on' and c.states -> p_feature ->> 'state' is distinct from 'on')
    or (p_automatic and coalesce((c.states -> p_feature ->> 'paused')::boolean, false))
$$;
create function public.svc_plan_skips(p_feature text, p_automatic boolean) returns text[] language sql stable security definer set search_path to '' as $$
  select fleet.plan_skips(p_feature, p_automatic)
$$;
revoke all on function fleet.plan_skips(text, boolean) from public, anon, authenticated;
revoke all on function public.svc_plan_skips(text, boolean) from public, anon, authenticated;
grant execute on function fleet.plan_skips(text, boolean), public.svc_plan_skips(text, boolean) to service_role;

-- Small edits to functions that already exist. Each must be found exactly once, or the whole migration stops.
do $$
declare
  e record; v_def text; v_times integer;
begin
  for e in select * from (values
    -- direct calls
    ('public.toll_v2_command(text,jsonb)', 'SELECT toll_write.command(p_intent, p_body);', 'SELECT CASE WHEN fleet.plan_door(''tolls'', true) THEN toll_write.command(p_intent, p_body) END;'),
    ('public.toll_v2_disputes(text)', 'SELECT toll_read.disputes(p_driver);', 'SELECT CASE WHEN fleet.plan_door(''tolls'', false) THEN toll_read.disputes(p_driver) END;'),
    ('public.toll_v2_import_reports(date)', 'SELECT toll_read.import_reports(p_week);', 'SELECT CASE WHEN fleet.plan_door(''tolls'', false) THEN toll_read.import_reports(p_week) END;'),
    ('public.toll_v2_metrics()', 'SELECT toll_read.metrics();', 'SELECT CASE WHEN fleet.plan_door(''tolls'', false) THEN toll_read.metrics() END;'),
    ('public.toll_v2_tag_activity(text,date,date)', 'SELECT toll_read.tag_activity(p_tag, p_from, p_to);', 'SELECT CASE WHEN fleet.plan_door(''tolls'', false) THEN toll_read.tag_activity(p_tag, p_from, p_to) END;'),
    ('public.toll_v2_toll_settings()', 'SELECT toll_read.toll_settings();', 'SELECT CASE WHEN fleet.plan_door(''tolls'', false) THEN toll_read.toll_settings() END;'),
    ('public.toll_v2_ttag_balance_at_week_end(date)', 'SELECT toll_read.ttag_balance_at_week_end(p_week);', 'SELECT CASE WHEN fleet.plan_door(''tolls'', false) THEN toll_read.ttag_balance_at_week_end(p_week) END;'),
    ('public.toll_v2_week_desk(date)', 'SELECT toll_read.week_desk(p_week);', 'SELECT CASE WHEN fleet.plan_door(''tolls'', false) THEN toll_read.week_desk(p_week) END;'),
    ('public.toll_v2_week_result(date)', 'SELECT toll_read.week_result(p_week);', 'SELECT CASE WHEN fleet.plan_door(''tolls'', false) THEN toll_read.week_result(p_week) END;'),
    ('public.toll_v2_weeks()', 'SELECT toll_read.weeks();', 'SELECT CASE WHEN fleet.plan_door(''tolls'', false) THEN toll_read.weeks() END;'),
    ('public.fleet_toll_cost_by_day(date,date)', E'\nbegin\n', E'\nbegin\n  perform fleet.plan_door(''tolls'', false);\n'),
    ('public.fuel_drift_status()', E'\nbegin\n', E'\nbegin\n  perform fleet.plan_door(''fuel'', false);\n'),
    ('public.fuel_drift_run_now()', E'\nbegin\n', E'\nbegin\n  perform fleet.plan_door(''fuel'', true);\n'),
    ('public.fuel_v2_metrics()', E'\nBEGIN\n', E'\nBEGIN\n  PERFORM fleet.plan_door(''fuel'', false);\n'),
    -- jobs
    ('toll_system.nightly_run()', E'  LOOP\n    v_run := gen_random_uuid();', E'  LOOP\n    CONTINUE WHEN v_company::text = ANY (fleet.plan_skips(''tolls''));\n    v_run := gen_random_uuid();'),
    ('toll_system.match_pending()', E'  WHERE q.claim_id IS NULL OR q.claimed_at < now() - interval ''10 minutes''', E'  WHERE (q.claim_id IS NULL OR q.claimed_at < now() - interval ''10 minutes'')\n    AND NOT (q.organization_id::text = ANY ((SELECT fleet.plan_skips(''tolls''))::text[]))'),
    ('fleet.scan_toll_low_balances()', 'SELECT DISTINCT organization_id FROM fleet.toll_tags WHERE organization_id IS NOT NULL', E'SELECT DISTINCT organization_id FROM fleet.toll_tags WHERE organization_id IS NOT NULL\n      AND NOT (organization_id = ANY ((SELECT fleet.plan_skips(''tolls''))::text[]))'),
    ('fuel_system.nightly_run(text)', 'WHERE p_org IS NULL OR p.org_id::text = p_org', E'WHERE (p_org IS NULL OR p.org_id::text = p_org)\n      AND NOT (p.org_id::text = ANY ((SELECT fleet.plan_skips(''fuel''))::text[]))'),
    ('fleet.process_maintenance_events(integer)', 'WHERE processed_at IS NULL', E'WHERE processed_at IS NULL\n      AND NOT (organization_id = ANY ((SELECT fleet.plan_skips(''maintenance''))::text[]))'),
    ('fleet.run_maintenance_nightly_check(text)', E'  LOOP\n    FOR r IN\n      SELECT DISTINCT vehicle_id AS vehicle_id', E'  LOOP\n    CONTINUE WHEN v_org = ANY (fleet.plan_skips(''maintenance''));\n    FOR r IN\n      SELECT DISTINCT vehicle_id AS vehicle_id'),
    ('fleet.run_maintenance_nightly_check(text)', E'  LOOP\n    FOR r IN\n      SELECT * FROM fleet.maintenance_due_v', E'  LOOP\n    CONTINUE WHEN v_org = ANY (fleet.plan_skips(''maintenance''));\n    FOR r IN\n      SELECT * FROM fleet.maintenance_due_v'),
    ('fleet.mm_sync_odometer_needed_alerts(text)', E'      AND v.organization_id IS NOT NULL\n', E'      AND v.organization_id IS NOT NULL\n      AND NOT (v.organization_id = ANY ((SELECT fleet.plan_skips(''maintenance''))::text[]))\n'),
    ('fleet.inv_nightly_integrity(text)', 'WHERE p_org_id IS NULL OR b.organization_id = p_org_id', E'WHERE (p_org_id IS NULL OR b.organization_id = p_org_id)\n      AND NOT (b.organization_id = ANY ((SELECT fleet.plan_skips(''inventory''))::text[]))'),
    ('fleet.inv_nightly_integrity(text)', 'AND (p_org_id IS NULL OR c.organization_id = p_org_id)', E'AND (p_org_id IS NULL OR c.organization_id = p_org_id)\n    AND NOT (c.organization_id = ANY ((SELECT fleet.plan_skips(''inventory''))::text[]))'),
    ('fleet.rental_night()', 'for o in select s.organization_id from fleet.rental_settings s order by 1 loop', E'for o in select s.organization_id from fleet.rental_settings s where not (s.organization_id::text = any ((select fleet.plan_skips(''rental''))::text[])) order by 1 loop'),
    ('places.open_new_station_checks()', 'where g.lat is not null and g.filled_on >= current_date - 180', E'where g.lat is not null and g.filled_on >= current_date - 180\n        and not (coalesce(g.organization_id::text, '''') = any ((select fleet.plan_skips(''fuel''))::text[]))'),
    ('public.mm_decide_hard_use(text)', 'WHERE (p_org IS NULL OR v.organization_id = p_org)', E'WHERE (p_org IS NULL OR v.organization_id = p_org)\n      AND NOT (coalesce(v.organization_id, '''') = ANY ((SELECT fleet.plan_skips(''maintenance''))::text[]))'),
    ('public.service_paper_read_claim(integer)', 'WHERE q.done_at IS NULL AND q.next_attempt_at <= now()', E'WHERE q.done_at IS NULL AND q.next_attempt_at <= now()\n      AND NOT (coalesce(q.organization_id, '''') = ANY ((SELECT fleet.plan_skips(''service_papers'', true))::text[]))'),
    ('public.fuel_photo_read_claim(integer)', 'WHERE q.done_at IS NULL AND q.next_attempt_at <= now()', E'WHERE q.done_at IS NULL AND q.next_attempt_at <= now()\n      AND NOT (coalesce(q.organization_id, '''') = ANY ((SELECT fleet.plan_skips(''fuel'', true))::text[]))'),
    ('public.telematics_save_days(jsonb)', 'WHERE i.day IS NOT NULL AND v.organization_id IS NOT NULL', E'WHERE i.day IS NOT NULL AND v.organization_id IS NOT NULL\n      AND NOT (v.organization_id = ANY ((SELECT fleet.plan_skips(''tracking'', true))::text[]))'),
    ('places.station_check_release_claim(integer)', 'and (r.locked_until is null or r.locked_until < now())', E'and (r.locked_until is null or r.locked_until < now())\n      and not exists (select 1 from places.station_check_item k where k.id = r.item_id and k.organization_id::text = any ((select fleet.plan_skips(''fuel''))::text[]))')
  ) v (fn, find, put) loop
    v_def := replace(pg_get_functiondef(e.fn::regprocedure), E'\r', '');
    v_times := (length(v_def) - length(replace(v_def, e.find, ''))) / length(e.find);
    if v_times <> 1 then raise exception 'plan side doors: % was found % times in %', e.find, v_times, e.fn; end if;
    execute replace(v_def, e.find, e.put);
  end loop;
end $$;

-- ── Direct reads of company records ─────────────────────────────────────────────────────────────
-- No screen and no server function reads these with a person's own login: the server does it with its own.
-- Public fuel prices, a driver's own profile and the company's name live elsewhere and stay readable.
do $$
declare r record;
begin
  for r in select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'v', 'm', 'p') and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
      and (n.nspname in ('fleet', 'recon') or (n.nspname = 'public' and (c.relname like 'fleet\_%' or c.relname like 'recon\_%' or c.relname = any (regexp_split_to_array('evidence_files driver_financial_period_lines driver_operational_periods driver_period_revisions driver_settlement_transactions finance_doctor_runs 
        finance_period_locks finance_recon_drift finance_recon_runs financial_allocations financial_events financial_outbox fuel_brain_policies fuel_entry_corrections 
        fuel_exception_assignments fuel_flag_disposition fuel_period_audit fuel_period_job fuel_reconciliation_period fuel_week_snapshot ledger_accounts ledger_entries 
        ledger_scoped_fleet ledger_scoped_driver ledger_source_receipts maintenance_inspection_findings maintenance_inspection_items maintenance_inspection_templates 
        maintenance_job_item maintenance_parts_usage maintenance_records maintenance_service_ledger maintenance_supply maintenance_unit maintenance_work_order_lines 
        maintenance_work_orders org_part_stock_legacy part_core_return part_fit_feedback part_quote_request part_repeat_alert part_warranty_claim parts_sourcing_requests 
        toll_brain_policies toll_period_audit toll_reconciliation_period toll_settlement_allocations vehicle_maintenance_schedule vehicle_week_distance week_close_locks 
        week_close_runs week_seal_log week_statements kv_store_37f42386 kv_store_37f42386_toll_date_backup', '\s+'))))) loop
    execute format('revoke all on %I.%I from anon, authenticated', r.nspname, r.relname);
  end loop;
end $$;

-- ── Driver work kept when its feature is off or paused ──────────────────────────────────────────
alter table fleet.driver_work_review
  drop constraint driver_work_review_work_type_check,
  add constraint driver_work_review_work_type_check check (work_type in ('cash_toll', 'manual_trip', 'handover', 'kit_check', 'report_update',
    'fuel_fill', 'split_fill', 'toll_receipt', 'service_paper', 'maintenance_request', 'inspection', 'shop_visit', 'car_kit', 'question')),
  drop constraint driver_work_review_reason_code_check,
  add constraint driver_work_review_reason_code_check check (reason_code in ('CLOSED_WEEK', 'VEHICLE_NOT_YOURS_AT_CAPTURE', 'REPORT_CLOSED', 'MODULE_DISABLED', 'AMOUNT_NOT_READ', 'PAUSED')),
  add column feature_key text references fleet.product_features (key),
  add column later_week date check (later_week is null or extract(isodow from later_week) = 1),
  add column last_tried_at timestamptz;
comment on column fleet.driver_work_review.later_week is 'Moved on by staff: it waits in this week, and goes into this week''s pay.';
comment on column fleet.driver_work_review.last_tried_at is 'When the 10-minute job last took it: what was just tried goes to the back of the line.';
create index driver_work_review_feature on fleet.driver_work_review (organization_id, feature_key, captured_at) where status = 'needs_review' and feature_key is not null;

create or replace view public.fleet_driver_work_review with (security_invoker = true) as
  select id, organization_id, user_id, driver_id, client_item_id, work_type, vehicle_id, captured_at, reason_code, destination, existing_record_type, existing_record_id, payload_json,
    status, resolution_action, resolution_reason, resolved_by, resolved_at, result_record_type, result_record_id, created_at, updated_at, claim_key, claimed_by, claimed_at, feature_key, later_week
  from fleet.driver_work_review;
revoke all on public.fleet_driver_work_review from anon, authenticated;

-- What a driver sent for a feature that is off or paused. The whole request is kept, so it can go in later exactly as sent.
create function public.svc_plan_hold(p_org uuid, p_user uuid, p_driver text, p_key uuid, p_type text, p_feature text, p_reason text, p_vehicle text, p_at timestamptz, p_request jsonb) returns uuid
language plpgsql security definer set search_path to '' as $$
declare v_id uuid;
begin
  insert into fleet.driver_work_review (organization_id, user_id, driver_id, client_item_id, work_type, vehicle_id, captured_at, reason_code, destination, payload_json, feature_key)
  values (p_org::text, p_user, p_driver, p_key, p_type, nullif(p_vehicle, ''), coalesce(p_at, now()), p_reason, 'driver_work_review', p_request, p_feature)
  on conflict (user_id, client_item_id) do nothing;
  select w.id into v_id from fleet.driver_work_review w where w.user_id = p_user and w.client_item_id = p_key;
  return v_id;
end $$;

-- The week kept work belongs to: where staff moved it, or the week it happened in.
create function fleet.plan_work_week(p_at timestamptz, p_later date) returns date language sql immutable set search_path to '' as $$
  select coalesce(p_later, date_trunc('week', p_at at time zone 'America/Jamaica')::date)
$$;
-- Driver work still waiting in a week. A week doesn't close until each one is added or moved on.
-- Only while the feature is the company's: work for a feature they don't have is a note, not part of anyone's pay.
create function public.svc_plan_waiting_work(p_org uuid, p_week date) returns table (id uuid, driver_id text, user_id uuid, work_type text, feature_key text, captured_at timestamptz, vehicle_id text, payload_json jsonb)
language sql stable security definer set search_path to '' as $$
  select w.id, w.driver_id, w.user_id, w.work_type, w.feature_key, w.captured_at, w.vehicle_id, w.payload_json from fleet.driver_work_review w
  where w.organization_id = p_org::text and w.status = 'needs_review' and w.feature_key in ('fuel', 'split_fill', 'tolls')
    and fleet.plan_work_week(w.captured_at, w.later_week) = p_week
    and fleet.plan_on(p_org, w.feature_key)
$$;
create function public.svc_plan_move_work(p_org uuid, p_id uuid, p_week date) returns boolean language plpgsql security definer set search_path to '' as $$
begin
  update fleet.driver_work_review set later_week = p_week + 7, updated_at = now() where id = p_id and organization_id = p_org::text and status = 'needs_review' and feature_key is not null and fleet.plan_work_week(captured_at, later_week) = p_week;
  return found or exists (select 1 from fleet.driver_work_review where id = p_id and organization_id = p_org::text and later_week = p_week + 7);
end $$;
-- Work a pause was holding, once nothing is paused any more. Never tried first, then the one tried longest ago,
-- so a few that can't go in never keep everyone else's waiting.
create function fleet.plan_released_work(p_limit integer) returns table (id uuid, organization_id text) language sql stable set search_path to '' as $$
  select w.id, w.organization_id from fleet.driver_work_review w
  where w.status = 'needs_review' and w.reason_code = 'PAUSED' and fleet.plan_job_on(w.organization_id::uuid, w.feature_key) and (w.claimed_at is null or w.claimed_at < now() - interval '10 minutes')
  order by w.last_tried_at nulls first, w.captured_at limit least(coalesce(p_limit, 20), 100)
$$;
create function public.svc_plan_released_work(p_limit integer) returns table (id uuid, organization_id text) language sql security definer set search_path to '' as $$
  update fleet.driver_work_review w set last_tried_at = now() from fleet.plan_released_work(p_limit) r where w.id = r.id returning w.id, w.organization_id
$$;
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as f from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('svc_plan_hold', 'svc_plan_waiting_work', 'svc_plan_move_work', 'svc_plan_released_work') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.f);
    execute format('grant execute on function %s to service_role', r.f);
  end loop;
end $$;
revoke all on function fleet.plan_work_week(timestamptz, date) from public, anon, authenticated;
revoke all on function fleet.plan_released_work(integer) from public, anon, authenticated;

-- Every 10 minutes, and only when something is waiting: what a pause held goes in.
create function private.invoke_plan_waiting_work() returns void language plpgsql security definer set search_path to '' as $$
begin
  if exists (select 1 from fleet.plan_released_work(1)) then perform private.call_edge_job('fleet-plan-waiting-work', 'fleet-core/driver-work-review/run', 120000); end if;
end $$;
revoke all on function private.invoke_plan_waiting_work() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('fleet-plan-waiting-work', '*/10 * * * *', 'select private.invoke_plan_waiting_work()');
  end if;
end $$;

-- ── A car that left the fleet ───────────────────────────────────────────────────────────────────
-- It keeps every record and stops counting from the next 1st.
create function public.svc_car_left_fleet(p_org uuid, p_vehicle text, p_on date, p_why text) returns boolean language plpgsql security definer set search_path to '' as $$
begin
  update fleet.vehicles set left_fleet_on = p_on, left_fleet_why = case when p_on is null then null else p_why end where id = p_vehicle and organization_id = p_org::text;
  return found;
end $$;
revoke all on function public.svc_car_left_fleet(uuid, text, date, text) from public, anon, authenticated;
grant execute on function public.svc_car_left_fleet(uuid, text, date, text) to service_role;

notify pgrst, 'reload schema';

-- Package changes sit with the other "feature" lines in the staff history.
do $$
declare v_def text := replace(pg_get_functiondef('platform.admin_audit_kind(text)'::regprocedure), E'\r', ''); v_find text := 'WHEN p_action LIKE ''%service_lines%'' OR';
begin
  if position(v_find in v_def) = 0 then raise exception 'plan side doors: the staff history kinds have changed'; end if;
  execute replace(v_def, v_find, 'WHEN p_action LIKE ''plan\_%'' OR p_action LIKE ''%service_lines%'' OR');
end $$;

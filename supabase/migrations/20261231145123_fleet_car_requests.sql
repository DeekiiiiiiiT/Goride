-- A Fleet car we couldn't match waits for a person, one card a car (docs/plans/dominion-pending-catalog.md, step 1).
-- Before this the save wrote columns this table doesn't have, so no request was ever kept, and one that was started paid research.

-- 1. What the fleet told us about the car. Known details only, never the chassis number, plate or a name.
alter table public.vehicle_catalog_pending_requests add column proposed_facts jsonb not null default '{}'::jsonb;
alter table public.vehicle_catalog_pending_requests add constraint vehicle_catalog_pending_requests_facts_object check (jsonb_typeof(proposed_facts) = 'object');
-- A car with no year on its papers used to be given this year. Now it says it doesn't know.
alter table public.vehicle_catalog_pending_requests alter column proposed_year drop not null;
comment on column public.vehicle_catalog_pending_requests.proposed_facts is 'Known details of the car: frame, vinStart, engineCode, cc, fuel, gearbox, drive, fullModelCode, trimName, month. Never the whole chassis number.';

-- 2. The card in Dominion follows the request: open while it waits, closed with it, open again if an answer is taken back.
drop trigger vehicle_catalog_pending_research_job on public.vehicle_catalog_pending_requests;
drop function public.catalog_research_enqueue_vehicle_job();

create function private.keep_fleet_car_card(r public.vehicle_catalog_pending_requests) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_open boolean := r.status in ('pending', 'needs_info');
  -- The car, then the request. Never the company or the plate.
  v_key text := concat_ws(':', 'vehicle', translate(coalesce(r.proposed_make, ''), ':', ' '), translate(coalesce(r.proposed_model, ''), ':', ' '), coalesce(r.proposed_year::text, ''), r.id::text);
  v_job uuid;
begin
  update public.catalog_research_job j
  set group_key = v_key, updated_at = now(), browser_check_allowed = false,
    state = case when v_open then 'needs_review' when r.status = 'approved' then 'added' else 'not_found' end
  where j.pending_request_id = r.id and j.origin = 'fleet' and j.job_type = 'vehicle';
  if found or not v_open then return; end if;
  insert into public.catalog_research_job (job_type, group_key, state, market, origin, browser_check_allowed, pending_request_id)
  values ('vehicle', v_key, 'needs_review', 'JM', 'fleet', false, r.id) returning id into v_job;
  perform public.catalog_research_log_event(v_job, 'enqueue', 'fleet_car', '{}'::jsonb);
end $$;

create function private.fleet_car_card() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    update public.catalog_research_job set state = 'not_found', updated_at = now()
    where pending_request_id = old.id and origin = 'fleet' and job_type = 'vehicle' and state = 'needs_review';
    return old;
  end if;
  perform private.keep_fleet_car_card(new);
  return new;
end $$;

-- 3. Cards that were already there: one for each open request, and none left behind.
do $$
declare r public.vehicle_catalog_pending_requests;
begin
  update public.catalog_research_job j set state = 'not_found', updated_at = now()
  where j.origin = 'fleet' and j.job_type = 'vehicle' and j.state not in ('added', 'not_found')
    and not exists (select 1 from public.vehicle_catalog_pending_requests q where q.id = j.pending_request_id and q.status in ('pending', 'needs_info'));
  for r in select * from public.vehicle_catalog_pending_requests where status in ('pending', 'needs_info') loop
    perform private.keep_fleet_car_card(r);
  end loop;
end $$;

create trigger fleet_car_card_new after insert on public.vehicle_catalog_pending_requests
  for each row execute function private.fleet_car_card();
create trigger fleet_car_card_changed after update on public.vehicle_catalog_pending_requests for each row
  when ((old.proposed_make, old.proposed_model, old.proposed_year, old.status) is distinct from (new.proposed_make, new.proposed_model, new.proposed_year, new.status))
  execute function private.fleet_car_card();
create trigger fleet_car_card_gone before delete on public.vehicle_catalog_pending_requests
  for each row execute function private.fleet_car_card();

-- The database itself keeps these away from paid research, the same as Roam Plug's.
alter table public.catalog_research_job add constraint catalog_research_job_fleet_car_waits
  check (origin <> 'fleet' or job_type <> 'vehicle' or state in ('needs_review', 'added', 'not_found'));

-- 4. "New version": the car goes in the catalogue and the request is answered with it, both or neither.
create function public.add_fleet_car_version(p_request uuid, p_car jsonb, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.vehicle_catalog_pending_requests; v_id uuid;
begin
  select * into q from public.vehicle_catalog_pending_requests where id = p_request for update;
  if not found then return jsonb_build_object('refused', 'missing'); end if;
  if q.status not in ('pending', 'needs_info') then return jsonb_build_object('refused', 'answered'); end if;
  -- Two people adding the same car at once: the second one waits, then finds it.
  perform pg_advisory_xact_lock(hashtextextended('fleet_car_version:' || private.flat(p_car ->> 'make') || private.flat(p_car ->> 'model'), 0));
  if exists (
    select 1 from public.vehicle_catalog v
    where private.flat(v.make) = private.flat(p_car ->> 'make') and private.flat(v.model) = private.flat(p_car ->> 'model')
      and v.status <> 'retired' and v.retired_at is null and v.merged_into_id is null
      and private.flat(v.chassis_code) = private.flat(p_car ->> 'chassis_code')
      and (private.flat(v.engine_code) = private.flat(p_car ->> 'engine_code') or private.flat(v.engine_code) = '' or private.flat(p_car ->> 'engine_code') = '')
      and private.flat(coalesce(v.catalog_trim, v.trim_series)) = private.flat(p_car ->> 'trim')
      and (private.flat(v.drivetrain) = private.flat(p_car ->> 'drive') or private.flat(v.drivetrain) = '' or private.flat(p_car ->> 'drive') = '')
      and coalesce(v.production_start_year, 0) <= coalesce((p_car ->> 'to_year')::int, 9999)
      and coalesce(v.production_end_year, 9999) >= (p_car ->> 'from_year')::int
  ) then return jsonb_build_object('refused', 'twin'); end if;
  begin
    insert into public.vehicle_catalog (make, model, chassis_code, production_start_year, production_end_year, engine_code, engine_displacement_cc, fuel_type, transmission, drivetrain, body_type, catalog_trim, vehicle_class, powertrain_status, source, created_by, updated_by)
    values (p_car ->> 'make', p_car ->> 'model', p_car ->> 'chassis_code', (p_car ->> 'from_year')::int, (p_car ->> 'to_year')::int, nullif(p_car ->> 'engine_code', ''), (p_car ->> 'cc')::numeric, nullif(p_car ->> 'fuel', ''), nullif(p_car ->> 'gearbox', ''), nullif(p_car ->> 'drive', ''), nullif(p_car ->> 'body', ''), nullif(p_car ->> 'trim', ''), coalesce(q.proposed_vehicle_class, 'car'), 'needs_check', 'pending_approve', p_actor, p_actor)
    returning id into v_id;
  exception when unique_violation then return jsonb_build_object('refused', 'twin');
  end;
  -- A known fuel makes the database call it worked out. Nobody has checked this one yet.
  update public.vehicle_catalog set powertrain_status = 'needs_check' where id = v_id;
  update public.vehicle_catalog_pending_requests set status = 'approved', resolved_vehicle_catalog_id = v_id, resolved_by = p_actor, resolved_at = now(), updated_at = now() where id = p_request;
  return jsonb_build_object('id', v_id);
end $$;

revoke all on function private.keep_fleet_car_card(public.vehicle_catalog_pending_requests) from public, anon, authenticated;
revoke all on function private.fleet_car_card() from public, anon, authenticated;
revoke all on function public.add_fleet_car_version(uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.add_fleet_car_version(uuid, jsonb, uuid) to service_role;

notify pgrst, 'reload schema';

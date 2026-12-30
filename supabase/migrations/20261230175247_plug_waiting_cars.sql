-- Roam Plug's waiting cars reach Dominion, and the answer comes back (docs/plans/plug-vehicle-verify.md §7).
-- One job for each different car, a line for every vehicle waiting on it, and no paid research.

-- 1. A Roam Plug job only ever waits for a person, or is finished. It can't be queued for research.
alter table public.catalog_research_job drop constraint catalog_research_job_origin_check;
alter table public.catalog_research_job add constraint catalog_research_job_origin_check check (origin in ('fleet', 'owner_fill', 'sweep', 'plug'));
alter table public.catalog_research_job add constraint catalog_research_job_plug_waits check (origin <> 'plug' or (job_type = 'vehicle' and state in ('needs_review', 'added', 'not_found')));

-- The engine size decides between two cars, so the vehicle keeps it: it is checked again when Dominion answers.
alter table explorer.user_vehicle add column cc integer check (cc between 300 and 20000);

-- The car we showed them for these papers. Without it, "I pressed Not my car" and "we had none to show" look the same.
alter table explorer.paper_read add column shown uuid;

create table explorer.waiting_vehicle (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.catalog_research_job (id) on delete cascade,
  vehicle_id uuid not null references explorer.user_vehicle (id) on delete cascade,
  not_car uuid references public.vehicle_catalog (id) on delete set null,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_why text check (closed_why in ('ready', 'removed', 'changed')),
  told_at timestamptz,
  check ((closed_at is null) = (closed_why is null))
);
create unique index waiting_vehicle_one on explorer.waiting_vehicle (vehicle_id) where closed_at is null;
create index waiting_vehicle_job on explorer.waiting_vehicle (job_id);
create index waiting_vehicle_to_tell on explorer.waiting_vehicle (closed_at) where closed_why = 'ready' and told_at is null;
comment on table explorer.waiting_vehicle is 'A person''s vehicle waiting for Dominion to say which car it is. not_car = the one they told us it isn''t.';
alter table explorer.waiting_vehicle enable row level security;
revoke all on table explorer.waiting_vehicle from public, anon, authenticated;
grant select, insert, update, delete on table explorer.waiting_vehicle to service_role;

-- 2. What the chassis number starts with. The person's own digits are never kept on a job.
create function private.chassis_start(p_make text, p_chassis text) returns text
language sql immutable set search_path = '' as $$
  with c as (select regexp_replace(upper(coalesce(p_chassis, '')), '[^A-Z0-9]', '', 'g') as whole)
  select case
    when length(whole) = 17 then left(whole, 8)
    -- Only a dash with the whole serial after it. Anywhere else it would leave their own digits in.
    when upper(p_chassis) ~ '-\s*[0-9OI]{5,8}\s*$' then regexp_replace(upper(regexp_replace(p_chassis, '-[^-]*$', '')), '[^A-Z0-9]', '', 'g')
    -- CU2W0123456: a code that ends in a letter can have 7 digits. GP7123456 is GP7 and 6.
    else left(whole, greatest(length(whole) - case when upper(btrim(p_make)) in ('TOYOTA', 'LEXUS', 'DAIHATSU', 'HONDA') or whole ~ '^[A-Z]+[0-9]+[A-Z]+[0-9]{7}$' then 7 else 6 end, 0)) end
  from c
$$;

-- A car that was joined into another is that other car now.
create function private.kept_car(p_car uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  with recursive k as (select id, merged_into_id, 1 as n from public.vehicle_catalog where id = p_car
    union all select v.id, v.merged_into_id, k.n + 1 from k join public.vehicle_catalog v on v.id = k.merged_into_id where k.n < 10)
  select id from k order by n desc limit 1
$$;
-- A 17-character VIN has no maker's code at the start, so it is answered another way.
create function private.waiting_vin(p_job uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from explorer.waiting_vehicle w join explorer.user_vehicle v on v.id = w.vehicle_id where w.job_id = p_job and w.closed_at is null and length(regexp_replace(upper(v.chassis), '[^A-Z0-9]', '', 'g')) = 17)
$$;

-- 3. Put a vehicle on the list. Two people with the same car share one job.
create function explorer.wait_for_car(p_vehicle uuid, p_not_car uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v explorer.user_vehicle; v_key text; v_job uuid;
begin
  select * into v from explorer.user_vehicle where id = p_vehicle and removed_at is null and catalog_variant_id is null for update;
  if not found then return null; end if;
  v_key := concat_ws(':', 'plug', regexp_replace(upper(btrim(coalesce(v.make, ''))), '[:\s]+', ' ', 'g'), regexp_replace(upper(btrim(coalesce(v.model, ''))), '[:\s]+', ' ', 'g'), private.chassis_start(v.make, v.chassis), coalesce(v.cc::text, ''),
    case when concat_ws(' ', v.model, v.fuel) ~* '\m(hybrid|hev|hv|e-?power)\M' then 'hybrid' when v.fuel ~* 'diesel' then 'diesel' when v.fuel ~* 'petrol|gas|unlead' then 'petrol' when v.fuel ~* 'electric|^ev$' then 'electric' else '' end);
  -- One at a time for each car, so two people at the same moment never make two jobs.
  perform pg_advisory_xact_lock(hashtextextended(v_key, 0));
  select id into v_job from public.catalog_research_job where group_key = v_key and origin = 'plug' and state = 'needs_review' for update;
  if v_job is null then
    insert into public.catalog_research_job (job_type, group_key, state, origin, browser_check_allowed) values ('vehicle', v_key, 'needs_review', 'plug', false) returning id into v_job;
    perform public.catalog_research_log_event(v_job, 'enqueue', 'plug', '{}'::jsonb);
  end if;
  if exists (select 1 from explorer.waiting_vehicle w where w.vehicle_id = v.id and w.closed_at is null and w.job_id = v_job) then
    update explorer.waiting_vehicle set not_car = coalesce(p_not_car, not_car) where vehicle_id = v.id and closed_at is null;
  else
    update explorer.waiting_vehicle set closed_at = now(), closed_why = 'changed' where vehicle_id = v.id and closed_at is null;
    insert into explorer.waiting_vehicle (job_id, vehicle_id, not_car) values (v_job, v.id, p_not_car);
  end if;
  return v_job;
end $$;

-- A vehicle that is removed, or that found its car another way, stops waiting.
create function private.stop_waiting() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update explorer.waiting_vehicle set closed_at = now(), closed_why = case when new.removed_at is not null then 'removed' else 'changed' end where vehicle_id = new.id and closed_at is null;
  return null;
end $$;
create trigger user_vehicle_stop_waiting after update of removed_at, catalog_variant_id on explorer.user_vehicle
  for each row when (new.removed_at is not null or new.catalog_variant_id is not null) execute function private.stop_waiting();

-- A job nobody is waiting on is finished.
create function private.finish_waiting_job() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Wait for anyone joining it right now, then look: the next line sees them, this one might not.
  perform 1 from public.catalog_research_job where id = old.job_id for update;
  update public.catalog_research_job j set updated_at = now(), state = case when exists (select 1 from explorer.waiting_vehicle w where w.job_id = j.id and w.closed_why = 'ready') then 'added' else 'not_found' end
  where j.id = old.job_id and j.origin = 'plug' and j.state = 'needs_review' and not exists (select 1 from explorer.waiting_vehicle w where w.job_id = j.id and w.closed_at is null);
  return null;
end $$;
create trigger waiting_vehicle_finish after update of closed_at or delete on explorer.waiting_vehicle
  for each row execute function private.finish_waiting_job();

-- 4. Check waiting vehicles again with the one rule. Dominion can say which car it is, but never make one fit.
create function explorer.settle_waiting(p_job uuid default null, p_catalog uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; v_car uuid; v_count integer := 0;
begin
  for r in select w.id as waiting, w.not_car, v.* from explorer.waiting_vehicle w join explorer.user_vehicle v on v.id = w.vehicle_id
    where w.closed_at is null and v.removed_at is null and v.catalog_variant_id is null and (p_job is null or w.job_id = p_job) order by w.created_at for update of v skip locked
  loop
    select m.id into v_car from explorer.match_cars(r.chassis, r.make, r.model, r.year, r.cc, r.fuel) m;
    if v_car is null or (p_catalog is not null and v_car <> p_catalog) or (p_catalog is null and v_car = private.kept_car(r.not_car)) then continue; end if;
    update explorer.waiting_vehicle set closed_at = now(), closed_why = 'ready' where id = r.waiting;
    update explorer.user_vehicle set catalog_variant_id = v_car where id = r.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- "It's this car". Saves what the chassis number starts with as one of the car's codes, and nothing else about the car.
create function explorer.answer_waiting(p_job uuid, p_catalog uuid, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare j public.catalog_research_job; c public.vehicle_catalog; v_start text; v_vin boolean; v_ready integer;
begin
  select * into j from public.catalog_research_job where id = p_job and origin = 'plug' for update;
  if not found then return jsonb_build_object('refused', 'missing'); end if;
  if j.state <> 'needs_review' then return jsonb_build_object('refused', 'answered'); end if;
  select * into c from public.vehicle_catalog where id = p_catalog and status <> 'retired' and retired_at is null and merged_into_id is null;
  if not found then return jsonb_build_object('refused', 'no_car'); end if;
  v_start := split_part(j.group_key, ':', 4);
  v_vin := private.waiting_vin(p_job);
  begin
    insert into public.vehicle_catalog_code (vehicle_catalog_id, code_type, code, make, market, source_kind, source_note, status, serial_min, serial_max, decided_by, decided_at)
    select c.id, f.code_type, v_start, c.make, c.market, 'manual', 'Dominion answered a Roam Plug vehicle', 'confirmed', f.serial_min, f.serial_max, p_actor, now()
    from (select 'frame' as code_type, x.serial_min, x.serial_max from private.car_frame_codes(c.make, v_start) x where x.code = v_start and not v_vin
      union all select 'vin_pattern', null, null where v_vin limit 1) f
    on conflict (vehicle_catalog_id, code_type, code) do update set status = 'confirmed', decided_by = excluded.decided_by, decided_at = excluded.decided_at where vehicle_catalog_code.status <> 'confirmed';
    v_ready := explorer.settle_waiting(p_job, p_catalog);
    -- Nobody's vehicle fits it, so the code isn't kept either.
    if v_ready = 0 then raise exception using errcode = 'P0W01'; end if;
  exception when sqlstate 'P0W01' then return jsonb_build_object('refused', 'no_fit');
  end;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after) values (p_actor, 'plug_car_answered', 'vehicle_catalog', c.id::text, null, jsonb_build_object('job', p_job, 'code', v_start, 'ready', v_ready));
  perform public.catalog_research_log_event(p_job, 'approve', 'plug_answered', jsonb_build_object('vehicleCatalogId', c.id, 'ready', v_ready), p_actor);
  return jsonb_build_object('ready', v_ready, 'left', (select count(*) from explorer.waiting_vehicle where job_id = p_job and closed_at is null));
end $$;

-- "New version": the car goes in with its details marked to be checked, then it's the answer. All of it or none of it.
create function explorer.add_waiting_version(p_job uuid, p_car jsonb, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare j public.catalog_research_job; v_id uuid; v_answer jsonb;
begin
  select * into j from public.catalog_research_job where id = p_job and origin = 'plug' for update;
  if not found then return jsonb_build_object('refused', 'missing'); end if;
  if j.state <> 'needs_review' then return jsonb_build_object('refused', 'answered'); end if;
  -- The typed code becomes one we trust, so it has to be the code this car's papers start with.
  if not private.waiting_vin(p_job) and not exists (select 1 from private.car_frame_codes(p_car ->> 'make', p_car ->> 'chassis_code') f where f.code = split_part(j.group_key, ':', 4)) then
    return jsonb_build_object('refused', 'code');
  end if;
  begin
    insert into public.vehicle_catalog (make, model, chassis_code, production_start_year, production_end_year, engine_code, engine_displacement_cc, fuel_type, transmission, drivetrain, body_type, catalog_trim, full_model_code, powertrain_status, source, created_by, updated_by)
    values (p_car ->> 'make', p_car ->> 'model', nullif(p_car ->> 'chassis_code', ''), (p_car ->> 'from_year')::int, (p_car ->> 'to_year')::int, nullif(p_car ->> 'engine_code', ''), (p_car ->> 'cc')::numeric, nullif(p_car ->> 'fuel', ''), nullif(p_car ->> 'gearbox', ''), nullif(p_car ->> 'drive', ''), nullif(p_car ->> 'body', ''), nullif(p_car ->> 'trim', ''), nullif(p_car ->> 'full_model_code', ''), 'needs_check', 'pending_approve', p_actor, p_actor)
    returning id into v_id;
    -- A known fuel makes the database call it worked out. Nobody has checked this one yet.
    update public.vehicle_catalog set powertrain_status = 'needs_check' where id = v_id;
    v_answer := explorer.answer_waiting(p_job, v_id, p_actor);
    if v_answer ? 'refused' then raise exception using errcode = 'P0W01'; end if;
  exception when sqlstate 'P0W01' then return v_answer;
    when unique_violation then return jsonb_build_object('refused', 'twin');
  end;
  return v_answer || jsonb_build_object('id', v_id);
end $$;

-- A code that was a mistake: hidden, not deleted, and every vehicle it settled is checked again.
create function explorer.turn_down_code(p_code uuid, p_actor uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare k public.vehicle_catalog_code; v explorer.user_vehicle; v_car uuid; v_count integer := 0;
begin
  update public.vehicle_catalog_code set status = 'rejected', decided_by = p_actor, decided_at = now() where id = p_code and status <> 'rejected' returning * into k;
  if not found then return 0; end if;
  -- Joined into another car since: its vehicles are on that one now.
  for v in select * from explorer.user_vehicle where catalog_variant_id in (k.vehicle_catalog_id, private.kept_car(k.vehicle_catalog_id)) and removed_at is null
    and left(regexp_replace(upper(coalesce(chassis, '')), '[^A-Z0-9]', '', 'g'), length(k.code)) = k.code for update
  loop
    select m.id into v_car from explorer.match_cars(v.chassis, v.make, v.model, v.year, v.cc, v.fuel) m;
    if v_car is not distinct from v.catalog_variant_id then continue; end if;
    update explorer.user_vehicle set catalog_variant_id = v_car where id = v.id;
    if v_car is null then perform explorer.wait_for_car(v.id, v.catalog_variant_id); end if;
    v_count := v_count + 1;
  end loop;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after) values (p_actor, 'plug_code_turned_down', 'vehicle_catalog_code', p_code::text, to_jsonb(k), jsonb_build_object('checked_again', v_count));
  return v_count;
end $$;

-- 5. What Dominion sees: the car and how many are waiting. Never who, their plate, or their own digits.
create function explorer.waiting_cars(p_job uuid default null) returns table (job uuid, make text, model text, starts_with text, cc integer, fuel text, from_year integer, to_year integer, waiting integer, not_ours integer)
language sql stable security definer set search_path = '' as $$
  select j.id, split_part(j.group_key, ':', 2), split_part(j.group_key, ':', 3), split_part(j.group_key, ':', 4), nullif(split_part(j.group_key, ':', 5), '')::int, nullif(split_part(j.group_key, ':', 6), ''),
    min(v.year), max(v.year), count(*)::int, count(w.not_car)::int
  from public.catalog_research_job j join explorer.waiting_vehicle w on w.job_id = j.id and w.closed_at is null join explorer.user_vehicle v on v.id = w.vehicle_id
  where j.origin = 'plug' and j.state = 'needs_review' and (p_job is null or j.id = p_job)
  group by j.id order by count(*) desc, min(w.created_at)
$$;
-- The cars it could be: the same maker, and the same chassis start or name.
create function explorer.waiting_choices(p_job uuid) returns table (id uuid, make text, model text, chassis_code text, engine_code text, cc integer, fuel text, transmission text, drivetrain text, body text, from_year integer, to_year integer, trim_name text, same_start boolean, said_not boolean)
language sql stable security definer set search_path = '' as $$
  with w as (select * from explorer.waiting_cars(p_job)), n as (select w.*, regexp_replace(w.model, '[^A-Z0-9]|HYBRID', '', 'g') as name from w)
  select v.id, v.make, v.model, v.chassis_code, v.engine_code, v.engine_displacement_cc::int, coalesce(v.fuel_type, v.fuel), v.transmission, v.drivetrain, v.body_type, v.production_start_year::int, v.production_end_year::int, v.catalog_trim, s.same,
    exists (select 1 from explorer.waiting_vehicle x where x.job_id = p_job and x.closed_at is null and private.kept_car(x.not_car) = v.id)
  from n join public.vehicle_catalog v on regexp_replace(upper(v.make), '[^A-Z0-9]', '', 'g') = regexp_replace(n.make, '[^A-Z0-9]', '', 'g') and v.status <> 'retired' and v.retired_at is null and v.merged_into_id is null
    cross join lateral (select n.starts_with <> '' and exists (select 1 from public.vehicle_catalog_code k where k.vehicle_catalog_id = v.id and k.code_type in ('frame', 'type', 'vin_pattern') and k.status <> 'rejected' and k.code = n.starts_with) as same,
      regexp_replace(upper(v.model), '[^A-Z0-9]|HYBRID', '', 'g') as name) s
  where s.same or (n.name <> '' and s.name <> '' and (s.name like '%' || n.name || '%' or n.name like '%' || s.name || '%'))
  order by s.same desc, v.model, v.production_start_year, v.catalog_trim, v.id limit 60
$$;

-- 6. Who to tell that their car is ready. Marked after the alert is in the app.
create function explorer.cars_ready() returns table (waiting uuid, user_id uuid, vehicle_id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select w.id, v.user_id, v.id, concat_ws(' ', c.make, c.model) from explorer.waiting_vehicle w join explorer.user_vehicle v on v.id = w.vehicle_id and v.removed_at is null join public.vehicle_catalog c on c.id = v.catalog_variant_id
  where w.closed_why = 'ready' and w.told_at is null and w.closed_at > now() - interval '7 days' order by w.closed_at limit 500
$$;

-- 7. Adding a vehicle uses all of it. The old list was never read by anybody and is empty; it is not written to any more.
create or replace function explorer.add_vehicle(p_user uuid, p_key uuid, p_fitness uuid, p_registration uuid, p_car jsonb, p_catalog uuid, p_odometer numeric, p_nickname text, p_vehicle uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v explorer.user_vehicle; v_found uuid; k text; v_ends date;
begin
  perform 1 from explorer.profile where user_id = p_user for update;
  select * into v from explorer.user_vehicle where user_id = p_user and sent_key = p_key;
  if found then return jsonb_build_object('id', v.id); end if;
  if p_vehicle is null and exists (select 1 from explorer.user_vehicle where user_id = p_user and removed_at is null) then return jsonb_build_object('refused', 'one'); end if;
  if p_vehicle is not null and not exists (select 1 from explorer.user_vehicle where id = p_vehicle and user_id = p_user and removed_at is null) then return jsonb_build_object('refused', 'missing'); end if;
  if (select count(*) from explorer.paper_read where user_id = p_user and used_at is null and created_at > now() - interval '24 hours'
      and ((id = p_fitness and paper = 'fitness') or (id = p_registration and paper = 'registration'))) <> 2 then return jsonb_build_object('refused', 'papers'); end if;
  select m.id into v_found from explorer.match_cars(p_car ->> 'chassis', p_car ->> 'make', p_car ->> 'model', (p_car ->> 'year')::int, (p_car ->> 'cc')::int, p_car ->> 'fuel') m;
  if p_catalog is not null and p_catalog is distinct from v_found then return jsonb_build_object('refused', 'car'); end if;
  -- Dominion answered after they looked: they never said no to this one, so it's theirs.
  if p_catalog is null and v_found is distinct from private.kept_car((select shown from explorer.paper_read where id = p_registration)) then p_catalog := v_found; end if;
  if p_vehicle is null then
    insert into explorer.user_vehicle (user_id, catalog_variant_id, year, nickname, starting_odometer, make, model, plate, chassis, engine_number, color, fuel, cc, fitness_scanned_at, registration_scanned_at, sent_key)
    values (p_user, p_catalog, (p_car ->> 'year')::int, nullif(btrim(p_nickname), ''), p_odometer, p_car ->> 'make', p_car ->> 'model', p_car ->> 'plate', p_car ->> 'chassis', p_car ->> 'engine', p_car ->> 'color', p_car ->> 'fuel', (p_car ->> 'cc')::int, now(), now(), p_key) returning * into v;
    insert into explorer.odometer_reading (user_id, vehicle_id, reading, source) values (p_user, v.id, p_odometer, 'start');
  else
    update explorer.user_vehicle set catalog_variant_id = coalesce(p_catalog, catalog_variant_id), year = coalesce((p_car ->> 'year')::int, year), make = p_car ->> 'make', model = p_car ->> 'model',
      plate = p_car ->> 'plate', chassis = p_car ->> 'chassis', engine_number = p_car ->> 'engine', color = p_car ->> 'color', fuel = p_car ->> 'fuel', cc = (p_car ->> 'cc')::int, fitness_scanned_at = now(), registration_scanned_at = now(), sent_key = p_key where id = p_vehicle returning * into v;
  end if;
  -- No car yet: it waits for Dominion. When they said the one we found is wrong, that one is never given back by itself.
  if v.catalog_variant_id is null then perform explorer.wait_for_car(v.id, v_found); end if;
  foreach k in array array['fitness', 'registration'] loop
    v_ends := (p_car ->> (k || '_ends'))::date;
    if v_ends is not null then
      insert into explorer.reminder (user_id, vehicle_id, kind, due_on) values (p_user, v.id, k, v_ends)
      on conflict (vehicle_id, kind) where kind in ('fitness', 'registration', 'insurance') do update set due_on = excluded.due_on, told_day = null;
    end if;
  end loop;
  -- Used once, and the details are on the vehicle now.
  update explorer.paper_read set used_at = now(), fields = null, shown = null where id in (p_fitness, p_registration);
  return jsonb_build_object('id', v.id);
exception when unique_violation then return jsonb_build_object('refused', 'one');
end $$;

revoke all on function private.chassis_start(text, text) from public, anon, authenticated;
revoke all on function private.kept_car(uuid) from public, anon, authenticated;
revoke all on function private.waiting_vin(uuid) from public, anon, authenticated;
revoke all on function explorer.wait_for_car(uuid, uuid) from public, anon, authenticated;
revoke all on function private.stop_waiting() from public, anon, authenticated;
revoke all on function private.finish_waiting_job() from public, anon, authenticated;
revoke all on function explorer.settle_waiting(uuid, uuid) from public, anon, authenticated;
revoke all on function explorer.answer_waiting(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function explorer.add_waiting_version(uuid, jsonb, uuid) from public, anon, authenticated;
revoke all on function explorer.turn_down_code(uuid, uuid) from public, anon, authenticated;
revoke all on function explorer.waiting_cars(uuid) from public, anon, authenticated;
revoke all on function explorer.waiting_choices(uuid) from public, anon, authenticated;
revoke all on function explorer.cars_ready() from public, anon, authenticated;
revoke all on function explorer.add_vehicle(uuid, uuid, uuid, uuid, jsonb, uuid, numeric, text, uuid) from public, anon, authenticated;
grant execute on function explorer.wait_for_car(uuid, uuid) to service_role;
grant execute on function explorer.settle_waiting(uuid, uuid) to service_role;
grant execute on function explorer.answer_waiting(uuid, uuid, uuid) to service_role;
grant execute on function explorer.add_waiting_version(uuid, jsonb, uuid) to service_role;
grant execute on function explorer.turn_down_code(uuid, uuid) to service_role;
grant execute on function explorer.waiting_cars(uuid) to service_role;
grant execute on function explorer.waiting_choices(uuid) to service_role;
grant execute on function explorer.cars_ready() to service_role;
grant execute on function explorer.add_vehicle(uuid, uuid, uuid, uuid, jsonb, uuid, numeric, text, uuid) to service_role;

notify pgrst, 'reload schema';

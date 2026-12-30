-- Roam Plug: the maker's ID label says which version a car is, and the papers' other details are kept (docs/plans/plug-vehicle-verify.md §5, §6, §8 and §10).
-- One person's label never changes the catalogue. Dominion checks a code once, and every later label with it matches by itself.

-- 1. What a vehicle keeps.
alter table explorer.user_vehicle
  add column label_state text not null default 'not_asked' check (label_state in ('not_asked', 'later', 'not_found', 'unreadable', 'waiting', 'confirmed', 'no_code')),
  add column label_code text check (length(label_code) <= 60),
  add column label_engine text check (length(label_engine) <= 40),
  add column label_gearbox text check (length(label_gearbox) <= 40),
  add column label_colour text check (length(label_colour) <= 20),
  add column label_trim text check (length(label_trim) <= 20),
  add column label_alerts_sent smallint not null default 0 check (label_alerts_sent between 0 and 2),
  add column next_label_alert_at timestamptz,
  add column known_by text check (known_by in ('papers', 'label', 'dominion')),
  add column field_source jsonb not null default '{}'::jsonb,
  add column seats smallint check (seats between 1 and 100),
  add column body text check (length(body) <= 40),
  add column fitness_issued date,
  add column registration_issued date,
  add column certificate_number text check (length(certificate_number) <= 40),
  add column control_number text check (length(control_number) <= 40),
  add column mvid text check (length(mvid) <= 40),
  add column la_number text check (length(la_number) <= 40);
comment on column explorer.user_vehicle.label_state is 'The ID label: not_asked, later (they will do it), not_found, unreadable (a clearer photo is needed), waiting (Dominion checks its code), confirmed (it proved the version), no_code (read, but this maker prints no version on it).';
comment on column explorer.user_vehicle.field_source is 'For each detail: read from the paper, typed by the person, or proved by the label.';

-- A code somebody checked belongs to one car.
create unique index vehicle_catalog_code_one_label on public.vehicle_catalog_code (upper(btrim(make)), coalesce(market, ''), code) where code_type = 'full_model' and status = 'confirmed';

-- 2. A label is one more photo to read. Three for each new car now, so the limit for everyone goes up.
alter table explorer.paper_read drop constraint paper_read_paper_check;
alter table explorer.paper_read add constraint paper_read_paper_check check (paper in ('fitness', 'registration', 'label'));
alter table explorer.app_setting alter column paper_reads_a_day set default 1500;
update explorer.app_setting set paper_reads_a_day = 1500 where only_row and paper_reads_a_day = 500;

create or replace function explorer.start_paper_read(p_user uuid, p_paper text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_hour int; v_day int; v_all int; v_most int; v_label boolean := p_paper = 'label';
begin
  -- One at a time, so two scans in the same instant can't both take the last one.
  perform pg_advisory_xact_lock(hashtextextended('explorer.paper_read', 0));
  -- Labels have their own share, so trying a label again never stops someone scanning their papers.
  select count(*) filter (where created_at > now() - interval '1 hour'), count(*) into v_hour, v_day from explorer.paper_read where user_id = p_user and (paper = 'label') = v_label and created_at > now() - interval '24 hours';
  if v_hour >= (case when v_label then 5 else 10 end) then return jsonb_build_object('refused', 'hour'); end if;
  if v_day >= (case when v_label then 10 else 20 end) then return jsonb_build_object('refused', 'day'); end if;
  select paper_reads_a_day into v_most from explorer.app_setting;
  select count(*) into v_all from explorer.paper_read where created_at > now() - interval '24 hours';
  if v_all >= coalesce(v_most, 0) then return jsonb_build_object('refused', 'app'); end if;
  insert into explorer.paper_read (user_id, paper) values (p_user, p_paper) returning id into v_id;
  return jsonb_build_object('id', v_id);
end $$;

-- Roam Plug Admin is told at 70%, before it runs out.
do $$
declare v_def text := replace(pg_get_functiondef('explorer.health()'::regprocedure), chr(13), '');
  v_state text := 'case when s.used >= s.most then ''full'' else ''fine'' end';
begin
  if position(v_state in v_def) = 0 then raise exception 'health is not the one this was written for'; end if;
  execute replace(v_def, v_state, 'case when s.used >= s.most then ''full'' when s.used >= s.most * 0.7 then ''near'' else ''fine'' end');
end $$;

-- 3. The label's photo. Kept only while Dominion has to look at it. Its address has no person in it.
create table explorer.label_photo (
  path text primary key check (path like 'explorer/label/%'),
  vehicle_id uuid references explorer.user_vehicle (id) on delete cascade,
  read_id uuid references explorer.paper_read (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (num_nonnulls(vehicle_id, read_id) = 1)
);
create index label_photo_vehicle on explorer.label_photo (vehicle_id) where vehicle_id is not null;
create index label_photo_read on explorer.label_photo (read_id) where read_id is not null;
comment on table explorer.label_photo is 'Photos of ID labels Dominion still has to look at. Taking a row away puts its file on the list to delete.';
alter table explorer.label_photo enable row level security;
revoke all on table explorer.label_photo from public, anon, authenticated;
grant select, insert, update, delete on table explorer.label_photo to service_role;

create function private.label_photo_gone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into explorer.file_to_delete (path) values (old.path) on conflict (path) do nothing;
  return null;
end $$;
create trigger label_photo_gone after delete on explorer.label_photo for each row execute function private.label_photo_gone();

create function private.drop_label_photo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from explorer.label_photo where vehicle_id = new.id;
  return null;
end $$;
create trigger user_vehicle_drop_label_photo after update of removed_at, label_state on explorer.user_vehicle
  for each row when (new.removed_at is not null or new.label_state <> 'waiting') execute function private.drop_label_photo();

/* One photo for each vehicle or scan. False when nobody has to look at it any more. */
create function explorer.keep_label_photo(p_path text, p_vehicle uuid, p_read uuid default null) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_vehicle is not null then
    perform 1 from explorer.user_vehicle where id = p_vehicle and removed_at is null and label_state = 'waiting' for update;
    if not found then return false; end if;
    delete from explorer.label_photo where vehicle_id = p_vehicle;
  end if;
  insert into explorer.label_photo (path, vehicle_id, read_id) values (p_path, p_vehicle, p_read);
  return true;
end $$;

create or replace function explorer.clean_paper_reads() returns void
language sql security definer set search_path = '' as $$
  update explorer.paper_read set fields = null where fields is not null and created_at < now() - interval '24 hours';
  delete from explorer.paper_read where created_at < now() - interval '48 hours';
  delete from explorer.pump_read where created_at < now() - interval '60 days';
  -- 29 days, so the file itself is gone by day 30. A photo for a car they never added goes with the scan.
  delete from explorer.label_photo where created_at < now() - interval '29 days' or (vehicle_id is null and created_at < now() - interval '24 hours');
$$;

-- 4. Reading a label's words.
create function private.flat(p text) returns text language sql immutable set search_path = '' as $$ select regexp_replace(upper(coalesce(p, '')), '[^A-Z0-9]', '', 'g') $$;

/* The car this label code belongs to, or nothing. Only a code somebody checked counts. */
create function explorer.match_label(p_make text, p_code text, p_cc integer default null, p_engine text default null) returns uuid
language sql stable security definer set search_path = '' as $$
  select case when count(distinct v.id) = 1 then min(v.id::text)::uuid end
  from public.vehicle_catalog_code k join public.vehicle_catalog v on v.id = private.kept_car(k.vehicle_catalog_id) and v.merged_into_id is null and v.retired_at is null and coalesce(v.status, 'active') <> 'retired'
  where k.code_type = 'full_model' and k.status = 'confirmed' and k.code = private.flat(p_code) and private.flat(k.make) = private.flat(p_make) and private.flat(p_make) <> ''
    and not exists (select 1 from public.vehicle_catalog_code x where x.vehicle_catalog_id = v.id and x.code_type = 'full_model' and x.code = k.code and x.status = 'rejected')
    -- The label also prints its engine. When that disagrees, the code is on the wrong car.
    and (nullif(p_cc, 0) is null or v.engine_displacement_cc is null or abs(v.engine_displacement_cc - p_cc) <= 60)
    and (private.flat(p_engine) = '' or private.flat(v.engine_code) = '' or position(private.flat(p_engine) in private.flat(v.engine_code)) > 0 or position(private.flat(v.engine_code) in private.flat(p_engine)) > 0)
$$;

/* What a label is for this car: other_car, unreadable, none (no version printed) or full. */
create function private.label_kind(p_make text, p_chassis text, p_frame text, p_code text) returns text
language sql immutable set search_path = '' as $$
  with a as (select translate(private.flat(p_chassis), 'OI', '01') as chassis, translate(private.flat(p_frame), 'OI', '01') as frame, private.flat(p_code) as code,
      -- The label prints the dash, so what comes before it is certain. Papers often leave it out.
      private.chassis_start(p_make, case when p_frame like '%-%' then p_frame else p_chassis end) as start),
  b as (select a.*, (select count(*) from generate_series(1, length(a.chassis)) i where substr(a.chassis, i, 1) <> substr(a.frame, i, 1)) as off, position(a.start in a.code) as at,
      position(right(a.chassis, 6) in translate(a.code, 'OI', '01')) > 0 as own from a)
  select case
    when length(frame) < 7 or chassis = '' then 'unreadable'
    -- One character out is a photo read wrong, far more often than another car.
    when frame <> chassis then case when length(frame) = length(chassis) and off = 1 then 'unreadable' else 'other_car' end
    when length(chassis) = 17 then case when length(code) >= 8 and code ~ '[A-Z]' and code ~ '[0-9]' and not own and code !~ '^[A-HJ-NPR-Z0-9]{17}$' then 'full' else 'none' end
    -- Never by counting dashes: the code has the car's own frame code inside it, or it was read wrong.
    -- The car's own number read as its model code is no version, and nobody at Dominion may see it.
    when code = '' or start = '' or at = 0 or own or substr(code, at + length(start)) ~ '^[0-9]{5,}$' then 'unreadable'
    -- "DAA-GP5" and "DBA-ZRR80W" name the car, not its version. A version has more after that.
    when length(code) - (at + length(start) - 1) >= 2 then 'full' else 'none' end from b
$$;

/* Before the car is added: what this label would answer. Nothing is saved. */
create function explorer.look_at_label(p_make text, p_chassis text, p_cc integer, p_label jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind', k.kind, 'car', case when k.kind = 'full' then explorer.match_label(p_make, p_label ->> 'code', coalesce((p_label ->> 'cc')::int, p_cc), p_label ->> 'engine') end)
  from (select private.label_kind(p_make, p_chassis, p_label ->> 'frame', p_label ->> 'code') as kind) k
$$;

-- 5. The waiting list knows about labels. A different label code is a different question for Dominion.
alter table explorer.waiting_vehicle drop constraint waiting_vehicle_closed_why_check;
alter table explorer.waiting_vehicle add constraint waiting_vehicle_closed_why_check check (closed_why in ('ready', 'removed', 'changed', 'clearer'));
drop index explorer.waiting_vehicle_to_tell;
create index waiting_vehicle_to_tell on explorer.waiting_vehicle (closed_at) where closed_why in ('ready', 'clearer') and told_at is null;

drop trigger user_vehicle_stop_waiting on explorer.user_vehicle;
create trigger user_vehicle_stop_waiting after update of removed_at, catalog_variant_id, label_state on explorer.user_vehicle
  for each row when (new.removed_at is not null or (new.catalog_variant_id is not null and new.label_state <> 'waiting')) execute function private.stop_waiting();

create or replace function explorer.wait_for_car(p_vehicle uuid, p_not_car uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v explorer.user_vehicle; v_key text; v_job uuid; v_not uuid;
begin
  select * into v from explorer.user_vehicle where id = p_vehicle and removed_at is null and (catalog_variant_id is null or label_state = 'waiting') for update;
  if not found then return null; end if;
  v_key := concat_ws(':', 'plug', regexp_replace(upper(btrim(coalesce(v.make, ''))), '[:\s]+', ' ', 'g'), regexp_replace(upper(btrim(coalesce(v.model, ''))), '[:\s]+', ' ', 'g'), private.chassis_start(v.make, v.chassis), coalesce(v.cc::text, ''),
    case when concat_ws(' ', v.model, v.fuel) ~* '\m(hybrid|hev|hv|e-?power)\M' then 'hybrid' when v.fuel ~* 'diesel' then 'diesel' when v.fuel ~* 'petrol|gas|unlead' then 'petrol' when v.fuel ~* 'electric|^ev$' then 'electric' else '' end,
    case when v.label_state = 'waiting' then private.flat(v.label_code) end);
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
    -- Moving to another job doesn't forget the car they said it isn't.
    update explorer.waiting_vehicle set closed_at = now(), closed_why = 'changed' where vehicle_id = v.id and closed_at is null returning not_car into v_not;
    insert into explorer.waiting_vehicle (job_id, vehicle_id, not_car) values (v_job, v.id, coalesce(p_not_car, v_not));
  end if;
  return v_job;
end $$;

create or replace function explorer.settle_waiting(p_job uuid default null, p_catalog uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; v_car uuid; v_label boolean; v_count integer := 0;
begin
  for r in select w.id as waiting, w.not_car, v.* from explorer.waiting_vehicle w join explorer.user_vehicle v on v.id = w.vehicle_id
    where w.closed_at is null and v.removed_at is null and (v.catalog_variant_id is null or v.label_state = 'waiting') and (p_job is null or w.job_id = p_job) order by w.created_at for update of v skip locked
  loop
    v_car := case when r.label_state = 'waiting' then explorer.match_label(r.make, r.label_code, r.cc, r.label_engine) end;
    v_label := v_car is not null;
    -- A chassis number somebody typed is never enough by itself: Dominion has to say which car, or the label has to show it.
    if not v_label and r.catalog_variant_id is null and (p_catalog is null or r.label_state <> 'waiting') and (p_catalog is not null or r.field_source ->> 'chassis' is distinct from 'typed') then
      select m.id into v_car from explorer.match_cars(r.chassis, r.make, r.model, r.year, r.cc, r.fuel) m;
      if p_catalog is null and v_car = private.kept_car(r.not_car) then v_car := null; end if;
    end if;
    if v_car is null or (p_catalog is not null and v_car <> p_catalog) then continue; end if;
    if v_label or r.label_state <> 'waiting' then
      update explorer.waiting_vehicle set closed_at = now(), closed_why = 'ready' where id = r.waiting;
      v_count := v_count + 1;
    end if;
    update explorer.user_vehicle set catalog_variant_id = v_car, label_state = case when v_label then 'confirmed' else label_state end,
      known_by = case when v_label then 'label' when p_catalog is not null then 'dominion' else 'papers' end where id = r.id;
  end loop;
  return v_count;
end $$;

-- "It's this car". For papers it saves what the chassis number starts with; for a label, the label's code. Nothing else about the car.
drop function explorer.answer_waiting(uuid, uuid, uuid);
create function explorer.answer_waiting(p_job uuid, p_catalog uuid, p_actor uuid, p_source jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare j public.catalog_research_job; c public.vehicle_catalog; v_start text; v_code text; v_vin boolean; v_ready integer; v_status text := 'confirmed'; v_saved uuid;
begin
  select * into j from public.catalog_research_job where id = p_job and origin = 'plug' for update;
  if not found then return jsonb_build_object('refused', 'missing'); end if;
  if j.state <> 'needs_review' then return jsonb_build_object('refused', 'answered'); end if;
  select * into c from public.vehicle_catalog where id = p_catalog and status <> 'retired' and retired_at is null and merged_into_id is null;
  if not found then return jsonb_build_object('refused', 'no_car'); end if;
  v_start := split_part(j.group_key, ':', 4); v_code := split_part(j.group_key, ':', 7);
  v_vin := private.waiting_vin(p_job);
  if v_code <> '' and p_source ->> 'kind' is null then return jsonb_build_object('refused', 'source'); end if;
  -- One person's label proves nothing by itself: the code is kept to be checked and settles nobody's car. A version made from the label is that label.
  if v_code <> '' and p_source ->> 'kind' = 'owner_label' and private.flat(c.full_model_code) is distinct from v_code then v_status := 'needs_check'; end if;
  begin
    if v_code <> '' then
      perform pg_advisory_xact_lock(hashtextextended('label:' || v_code, 0));
      -- A car taken out of the catalogue gives its code up.
      update public.vehicle_catalog_code k set status = 'rejected', decided_by = p_actor, decided_at = now() from public.vehicle_catalog o
        where o.id = private.kept_car(k.vehicle_catalog_id) and (o.retired_at is not null or o.status = 'retired') and k.code_type = 'full_model' and k.status = 'confirmed' and k.code = v_code and private.flat(k.make) = private.flat(c.make);
      if exists (select 1 from public.vehicle_catalog_code k where k.code_type = 'full_model' and k.status = 'confirmed' and k.code = v_code and private.flat(k.make) = private.flat(c.make)
        and coalesce(k.market, '') = coalesce(c.market, '') and private.kept_car(k.vehicle_catalog_id) <> c.id) then return jsonb_build_object('refused', 'code_taken'); end if;
      insert into public.vehicle_catalog_code (vehicle_catalog_id, code_type, code, make, market, source_kind, source_note, status, decided_by, decided_at)
      select c.id, 'full_model', v_code, c.make, c.market, p_source ->> 'kind', coalesce(nullif(p_source ->> 'note', ''), 'Dominion checked a Roam Plug ID label'), v_status, p_actor, now()
      where not exists (select 1 from public.vehicle_catalog_code k where k.code_type = 'full_model' and k.status = 'confirmed' and k.code = v_code and private.kept_car(k.vehicle_catalog_id) = c.id)
      on conflict (vehicle_catalog_id, code_type, code) do update set status = excluded.status, source_kind = excluded.source_kind, source_note = excluded.source_note, decided_by = excluded.decided_by, decided_at = excluded.decided_at returning id into v_saved;
    else
      insert into public.vehicle_catalog_code (vehicle_catalog_id, code_type, code, make, market, source_kind, source_note, status, serial_min, serial_max, decided_by, decided_at)
      select c.id, f.code_type, v_start, c.make, c.market, 'manual', coalesce(nullif(p_source ->> 'note', ''), 'Dominion answered a Roam Plug vehicle'), 'confirmed', f.serial_min, f.serial_max, p_actor, now()
      from (select 'frame' as code_type, x.serial_min, x.serial_max from private.car_frame_codes(c.make, v_start) x where x.code = v_start and not v_vin
        union all select 'vin_pattern', null, null where v_vin limit 1) f
      on conflict (vehicle_catalog_id, code_type, code) do update set status = 'confirmed', decided_by = excluded.decided_by, decided_at = excluded.decided_at where vehicle_catalog_code.status <> 'confirmed' returning id into v_saved;
    end if;
    if v_status = 'needs_check' then
      insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after) values (p_actor, 'plug_code_to_check', 'vehicle_catalog', c.id::text, null, jsonb_build_object('job', p_job, 'code', v_code));
      return jsonb_build_object('ready', 0, 'left', (select count(*) from explorer.waiting_vehicle where job_id = p_job and closed_at is null), 'checking', true);
    end if;
    v_ready := explorer.settle_waiting(p_job, p_catalog);
    -- Nobody's vehicle fits it, so the code isn't kept either.
    if v_ready = 0 then raise exception using errcode = 'P0W01'; end if;
  exception when sqlstate 'P0W01' then return jsonb_build_object('refused', 'no_fit');
  end;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after) values (p_actor, 'plug_car_answered', 'vehicle_catalog', c.id::text, null, jsonb_build_object('job', p_job, 'code', coalesce(nullif(v_code, ''), v_start), 'ready', v_ready));
  perform public.catalog_research_log_event(p_job, 'approve', 'plug_answered', jsonb_build_object('vehicleCatalogId', c.id, 'ready', v_ready), p_actor);
  -- The code this answer saved, so a mistake can be taken back. Not one that was trusted already.
  return jsonb_build_object('ready', v_ready, 'left', (select count(*) from explorer.waiting_vehicle where job_id = p_job and closed_at is null)) || case when v_saved is null then '{}'::jsonb else jsonb_build_object('code', v_saved) end;
end $$;

drop function explorer.add_waiting_version(uuid, jsonb, uuid);
create function explorer.add_waiting_version(p_job uuid, p_car jsonb, p_actor uuid, p_source jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare j public.catalog_research_job; v_id uuid; v_answer jsonb; v_label text;
begin
  select * into j from public.catalog_research_job where id = p_job and origin = 'plug' for update;
  if not found then return jsonb_build_object('refused', 'missing'); end if;
  if j.state <> 'needs_review' then return jsonb_build_object('refused', 'answered'); end if;
  -- The typed code becomes one we trust, so it has to be the code this car's papers start with.
  if not private.waiting_vin(p_job) and not exists (select 1 from private.car_frame_codes(p_car ->> 'make', p_car ->> 'chassis_code') f where f.code = split_part(j.group_key, ':', 4)) then
    return jsonb_build_object('refused', 'code');
  end if;
  -- The version's own code is the one on the label, never one typed by hand.
  if split_part(j.group_key, ':', 7) <> '' then
    select v.label_code into v_label from explorer.waiting_vehicle w join explorer.user_vehicle v on v.id = w.vehicle_id where w.job_id = p_job and w.closed_at is null order by w.created_at limit 1;
    p_car := p_car || jsonb_build_object('full_model_code', v_label);
  end if;
  begin
    insert into public.vehicle_catalog (make, model, chassis_code, production_start_year, production_end_year, engine_code, engine_displacement_cc, fuel_type, transmission, drivetrain, body_type, catalog_trim, full_model_code, powertrain_status, source, created_by, updated_by)
    values (p_car ->> 'make', p_car ->> 'model', nullif(p_car ->> 'chassis_code', ''), (p_car ->> 'from_year')::int, (p_car ->> 'to_year')::int, nullif(p_car ->> 'engine_code', ''), (p_car ->> 'cc')::numeric, nullif(p_car ->> 'fuel', ''), nullif(p_car ->> 'gearbox', ''), nullif(p_car ->> 'drive', ''), nullif(p_car ->> 'body', ''), nullif(p_car ->> 'trim', ''), nullif(p_car ->> 'full_model_code', ''), 'needs_check', 'pending_approve', p_actor, p_actor)
    returning id into v_id;
    -- A known fuel makes the database call it worked out. Nobody has checked this one yet.
    update public.vehicle_catalog set powertrain_status = 'needs_check' where id = v_id;
    v_answer := explorer.answer_waiting(p_job, v_id, p_actor, coalesce(p_source, '{}'::jsonb) || jsonb_build_object('kind', coalesce(p_source ->> 'kind', 'owner_label')));
    if v_answer ? 'refused' then raise exception using errcode = 'P0W01'; end if;
  exception when sqlstate 'P0W01' then return v_answer;
    when unique_violation then return jsonb_build_object('refused', 'twin');
  end;
  return v_answer || jsonb_build_object('id', v_id);
end $$;

-- "Ask for a clearer photo": this one is thrown away and they are asked once. A car we don't know yet goes back to waiting on its papers.
create function explorer.ask_clearer_label(p_job uuid, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare j public.catalog_research_job; r record; v_count integer := 0;
begin
  select * into j from public.catalog_research_job where id = p_job and origin = 'plug' for update;
  if not found then return jsonb_build_object('refused', 'missing'); end if;
  if j.state <> 'needs_review' then return jsonb_build_object('refused', 'answered'); end if;
  if split_part(j.group_key, ':', 7) = '' then return jsonb_build_object('refused', 'no_label'); end if;
  for r in select w.id as waiting, w.not_car, v.id, v.catalog_variant_id from explorer.waiting_vehicle w join explorer.user_vehicle v on v.id = w.vehicle_id where w.job_id = p_job and w.closed_at is null for update of v loop
    update explorer.waiting_vehicle set closed_at = now(), closed_why = 'clearer' where id = r.waiting;
    update explorer.user_vehicle set label_state = 'unreadable', label_code = null, label_engine = null, label_gearbox = null, label_colour = null, label_trim = null where id = r.id;
    if r.catalog_variant_id is null then perform explorer.wait_for_car(r.id, r.not_car); end if;
    v_count := v_count + 1;
  end loop;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after) values (p_actor, 'plug_label_clearer', 'catalog_research_job', p_job::text, null, jsonb_build_object('asked', v_count));
  perform public.catalog_research_log_event(p_job, 'reject', 'plug_clearer', jsonb_build_object('asked', v_count), p_actor);
  return jsonb_build_object('asked', v_count);
end $$;

create or replace function explorer.turn_down_code(p_code uuid, p_actor uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare k public.vehicle_catalog_code; v explorer.user_vehicle; v_car uuid; v_label uuid; v_count integer := 0;
begin
  update public.vehicle_catalog_code set status = 'rejected', decided_by = p_actor, decided_at = now() where id = p_code and status <> 'rejected' returning * into k;
  if not found then return 0; end if;
  -- Joined into another car since: its vehicles are on that one now.
  for v in select * from explorer.user_vehicle where catalog_variant_id in (k.vehicle_catalog_id, private.kept_car(k.vehicle_catalog_id)) and removed_at is null
    and case when k.code_type = 'full_model' then label_state = 'confirmed' and private.flat(label_code) = k.code
      -- A car its label proved doesn't depend on what its chassis number starts with.
      else label_state <> 'confirmed' and left(private.flat(chassis), length(k.code)) = k.code end for update
  loop
    v_label := case when k.code_type = 'full_model' then explorer.match_label(v.make, v.label_code, v.cc, v.label_engine) end;
    select m.id into v_car from explorer.match_cars(v.chassis, v.make, v.model, v.year, v.cc, v.fuel) m;
    v_car := coalesce(v_label, v_car);
    if v_car is not distinct from v.catalog_variant_id and (k.code_type <> 'full_model' or v_label is not null) then continue; end if;
    update explorer.user_vehicle set catalog_variant_id = v_car, known_by = case when v_label is not null then 'label' when v_car is not null then 'papers' end,
      label_state = case when k.code_type = 'full_model' and v_label is null then 'waiting' else label_state end where id = v.id;
    if v_car is null or (k.code_type = 'full_model' and v_label is null) then perform explorer.wait_for_car(v.id, case when v_car is null then v.catalog_variant_id end); end if;
    v_count := v_count + 1;
  end loop;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after) values (p_actor, 'plug_code_turned_down', 'vehicle_catalog_code', p_code::text, to_jsonb(k), jsonb_build_object('checked_again', v_count));
  return v_count;
end $$;

-- 6. A label for a car already added.
create function explorer.give_label(p_user uuid, p_vehicle uuid, p_label jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v explorer.user_vehicle; v_kind text; v_car uuid; v_papers uuid; v_not uuid; v_state text;
begin
  select * into v from explorer.user_vehicle where id = p_vehicle and user_id = p_user and removed_at is null for update;
  if not found then return jsonb_build_object('answer', 'missing'); end if;
  -- Sent twice, or from two phones: the first one stands.
  if v.label_state in ('waiting', 'confirmed', 'no_code') then return jsonb_build_object('answer', case when v.label_state = 'waiting' or v.catalog_variant_id is null then 'waiting' else 'matched' end, 'keep', false); end if;
  v_kind := private.label_kind(v.make, v.chassis, p_label ->> 'frame', p_label ->> 'code');
  if v_kind in ('other_car', 'unreadable') then return jsonb_build_object('answer', v_kind, 'keep', false); end if;
  v.cc := coalesce((p_label ->> 'cc')::int, v.cc);
  if v_kind = 'full' then v_car := explorer.match_label(v.make, p_label ->> 'code', v.cc, p_label ->> 'engine'); end if;
  v_state := case when v_car is not null then 'confirmed' when v_kind = 'full' then 'waiting' else 'no_code' end;
  if v_car is null and v.catalog_variant_id is null then
    -- The label shows the chassis number is right, even when it was typed.
    select w.not_car into v_not from explorer.waiting_vehicle w where w.vehicle_id = v.id and w.closed_at is null;
    select m.id into v_papers from explorer.match_cars(v.chassis, v.make, v.model, v.year, v.cc, v.fuel) m;
    if v_papers = private.kept_car(v_not) then v_papers := null; end if;
  end if;
  update explorer.user_vehicle set label_state = v_state, label_code = nullif(p_label ->> 'code', ''), label_engine = nullif(p_label ->> 'engine', ''), label_gearbox = nullif(p_label ->> 'gearbox', ''), label_colour = nullif(p_label ->> 'colour', ''), label_trim = nullif(p_label ->> 'trim', ''),
    next_label_alert_at = null, cc = v.cc, field_source = field_source || '{"chassis": "label"}'::jsonb,
    catalog_variant_id = coalesce(v_car, catalog_variant_id, v_papers), known_by = case when v_car is not null then 'label' when catalog_variant_id is null and v_papers is not null then 'papers' else known_by end
  where id = v.id returning * into v;
  if v.catalog_variant_id is null or v_state = 'waiting' then perform explorer.wait_for_car(v.id); end if;
  return jsonb_build_object('answer', case when v_state = 'waiting' or v.catalog_variant_id is null then 'waiting' else 'matched' end, 'keep', v_state = 'waiting');
end $$;

-- "Do it later" gets two alerts at most, the next morning and a week after. "I can't find it" gets none.
create function explorer.label_later(p_user uuid, p_vehicle uuid, p_why text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update explorer.user_vehicle set label_state = p_why,
    next_label_alert_at = case when p_why = 'later' and label_alerts_sent < 2 then coalesce(next_label_alert_at, now() + case when label_alerts_sent = 0 then interval '12 hours' else interval '156 hours' end) end
  where id = p_vehicle and user_id = p_user and removed_at is null and p_why in ('later', 'not_found') and label_state in ('not_asked', 'later', 'not_found', 'unreadable');
  return found or exists (select 1 from explorer.user_vehicle where id = p_vehicle and user_id = p_user and removed_at is null);
end $$;
create function explorer.labels_to_tell(p_now timestamptz) returns table (user_id uuid, vehicle_id uuid, sent smallint)
language sql stable security definer set search_path = '' as $$
  select v.user_id, v.id, v.label_alerts_sent from explorer.user_vehicle v join explorer.profile p on p.user_id = v.user_id
  where v.removed_at is null and v.label_state = 'later' and v.label_alerts_sent < 2 and v.next_label_alert_at <= p_now and p.suspended_at is null order by v.next_label_alert_at limit 500
$$;
create function explorer.mark_label_told(p_vehicle uuid, p_sent smallint) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update explorer.user_vehicle set label_alerts_sent = label_alerts_sent + 1, next_label_alert_at = case when label_alerts_sent = 0 then now() + interval '156 hours' end
  where id = p_vehicle and removed_at is null and label_state = 'later' and label_alerts_sent = p_sent and p_sent < 2;
  return found;
end $$;

-- 7. What Dominion sees, now with the label's own words. Still never who.
drop function explorer.waiting_choices(uuid);
drop function explorer.waiting_cars(uuid);
create function explorer.waiting_cars(p_job uuid default null) returns table (job uuid, make text, model text, starts_with text, cc integer, fuel text, from_year integer, to_year integer, waiting integer, not_ours integer,
  label_code text, label_engine text, label_gearbox text, label_colour text, label_trim text, has_photo boolean, vin boolean)
language sql stable security definer set search_path = '' as $$
  select j.id, split_part(j.group_key, ':', 2), split_part(j.group_key, ':', 3), split_part(j.group_key, ':', 4), nullif(split_part(j.group_key, ':', 5), '')::int, nullif(split_part(j.group_key, ':', 6), ''),
    min(v.year), max(v.year), count(*)::int, count(w.not_car)::int,
    case when split_part(j.group_key, ':', 7) <> '' then min(v.label_code) end, min(v.label_engine), min(v.label_gearbox), min(v.label_colour), min(v.label_trim), bool_or(exists (select 1 from explorer.label_photo p where p.vehicle_id = v.id)), private.waiting_vin(j.id)
  from public.catalog_research_job j join explorer.waiting_vehicle w on w.job_id = j.id and w.closed_at is null join explorer.user_vehicle v on v.id = w.vehicle_id
  where j.origin = 'plug' and j.state = 'needs_review' and (p_job is null or j.id = p_job)
  group by j.id order by count(*) desc, min(w.created_at)
$$;
-- With words to find: any car of that make in the catalogue.
create function explorer.waiting_choices(p_job uuid, p_find text default null) returns table (id uuid, make text, model text, chassis_code text, engine_code text, cc integer, fuel text, transmission text, drivetrain text, body text, from_year integer, to_year integer, trim_name text, same_start boolean, said_not boolean, code_status text)
language sql stable security definer set search_path = '' as $$
  with w as (select * from explorer.waiting_cars(p_job)), n as (select w.*, regexp_replace(w.model, '[^A-Z0-9]|HYBRID', '', 'g') as name from w)
  select v.id, v.make, v.model, v.chassis_code, v.engine_code, v.engine_displacement_cc::int, coalesce(v.fuel_type, v.fuel), v.transmission, v.drivetrain, v.body_type, v.production_start_year::int, v.production_end_year::int, v.catalog_trim, s.same,
    exists (select 1 from explorer.waiting_vehicle x where x.job_id = p_job and x.closed_at is null and private.kept_car(x.not_car) = v.id), s.coded
  from n join public.vehicle_catalog v on private.flat(v.make) = private.flat(n.make) and v.status <> 'retired' and v.retired_at is null and v.merged_into_id is null
    cross join lateral (select n.starts_with <> '' and exists (select 1 from public.vehicle_catalog_code k where k.vehicle_catalog_id = v.id and k.code_type in ('frame', 'type', 'vin_pattern') and k.status <> 'rejected' and k.code = n.starts_with) as same,
      (select k.status from public.vehicle_catalog_code k where k.vehicle_catalog_id = v.id and k.code_type = 'full_model' and k.status <> 'rejected' and k.code = private.flat(n.label_code)) as coded,
      regexp_replace(upper(v.model), '[^A-Z0-9]|HYBRID', '', 'g') as name) s
  where case when private.flat(p_find) <> '' then (select bool_and(position(upper(w.word) in upper(concat_ws(' ', v.make, v.model, v.catalog_trim, v.chassis_code, v.engine_code, v.production_start_year))) > 0) from regexp_split_to_table(btrim(p_find), '\s+') w(word))
    else s.same or s.coded is not null or (n.name <> '' and s.name <> '' and (s.name like '%' || n.name || '%' or n.name like '%' || s.name || '%')) end
  order by s.coded is not null desc, s.same desc, v.model, v.production_start_year, v.catalog_trim, v.id limit 60
$$;
/* The newest photo for this question. Only the server turns it into a link that ends by itself. */
create function explorer.waiting_photo(p_job uuid) returns text
language sql stable security definer set search_path = '' as $$
  select p.path from explorer.label_photo p join explorer.waiting_vehicle w on w.vehicle_id = p.vehicle_id and w.closed_at is null and w.job_id = p_job order by p.created_at desc limit 1
$$;

drop function explorer.cars_ready();
create function explorer.cars_ready() returns table (waiting uuid, user_id uuid, vehicle_id uuid, name text, why text)
language sql stable security definer set search_path = '' as $$
  select w.id, v.user_id, v.id, coalesce(concat_ws(' ', c.make, c.model), concat_ws(' ', v.make, v.model)), w.closed_why from explorer.waiting_vehicle w join explorer.user_vehicle v on v.id = w.vehicle_id and v.removed_at is null left join public.vehicle_catalog c on c.id = v.catalog_variant_id
  where w.told_at is null and w.closed_at > now() - interval '7 days' and ((w.closed_why = 'ready' and c.id is not null) or (w.closed_why = 'clearer' and v.label_state = 'unreadable')) order by w.closed_at limit 500
$$;

-- 8. Adding a vehicle keeps the rest of the papers, how each detail was given, and the label.
drop function explorer.add_vehicle(uuid, uuid, uuid, uuid, jsonb, uuid, numeric, text, uuid);
create function explorer.add_vehicle(p_user uuid, p_key uuid, p_fitness uuid, p_registration uuid, p_car jsonb, p_catalog uuid, p_odometer numeric, p_nickname text, p_vehicle uuid default null, p_label jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v explorer.user_vehicle; v_found uuid; k text; v_ends date; v_read explorer.paper_read; v_more jsonb := coalesce(p_car -> 'more', '{}'::jsonb); v_source jsonb := coalesce(p_car -> 'source', '{}'::jsonb);
begin
  perform 1 from explorer.profile where user_id = p_user for update;
  select * into v from explorer.user_vehicle where user_id = p_user and sent_key = p_key;
  if found then return jsonb_build_object('id', v.id); end if;
  if p_vehicle is null and exists (select 1 from explorer.user_vehicle where user_id = p_user and removed_at is null) then return jsonb_build_object('refused', 'one'); end if;
  if p_vehicle is not null then
    select * into v from explorer.user_vehicle where id = p_vehicle and user_id = p_user and removed_at is null for update;
    if not found then return jsonb_build_object('refused', 'missing'); end if;
    -- A new paper for the same car. Another chassis number is another car: they remove this one and add that one.
    if v.fitness_scanned_at is not null and v.chassis is not null and translate(private.flat(v.chassis), 'OI', '01') <> translate(private.flat(p_car ->> 'chassis'), 'OI', '01') then return jsonb_build_object('refused', 'other'); end if;
    if v.field_source ->> 'chassis' = 'label' then v_source := v_source || '{"chassis": "label"}'::jsonb; end if;
  end if;
  if (select count(*) from explorer.paper_read where user_id = p_user and used_at is null and created_at > now() - interval '24 hours'
      and ((id = p_fitness and paper = 'fitness') or (id = p_registration and paper = 'registration'))) <> 2 then return jsonb_build_object('refused', 'papers'); end if;
  -- A typed chassis number never picks a car by itself.
  if v_source ->> 'chassis' is distinct from 'typed' then
    select m.id into v_found from explorer.match_cars(p_car ->> 'chassis', p_car ->> 'make', p_car ->> 'model', (p_car ->> 'year')::int, (p_car ->> 'cc')::int, p_car ->> 'fuel') m;
  end if;
  if p_catalog is not null and p_catalog is distinct from v_found then return jsonb_build_object('refused', 'car'); end if;
  -- Dominion answered after they looked: they never said no to this one, so it's theirs.
  if p_catalog is null and v_found is distinct from private.kept_car((select shown from explorer.paper_read where id = p_registration)) then p_catalog := v_found; end if;
  if p_vehicle is null then
    insert into explorer.user_vehicle (user_id, catalog_variant_id, year, nickname, starting_odometer, make, model, plate, chassis, engine_number, color, fuel, cc, fitness_scanned_at, registration_scanned_at, sent_key, known_by)
    values (p_user, p_catalog, (p_car ->> 'year')::int, nullif(btrim(p_nickname), ''), p_odometer, p_car ->> 'make', p_car ->> 'model', p_car ->> 'plate', p_car ->> 'chassis', p_car ->> 'engine', p_car ->> 'color', p_car ->> 'fuel', (p_car ->> 'cc')::int, now(), now(), p_key, case when p_catalog is not null then 'papers' end) returning * into v;
    insert into explorer.odometer_reading (user_id, vehicle_id, reading, source) values (p_user, v.id, p_odometer, 'start');
  else
    -- What the label or Dominion settled is never put back by the papers.
    update explorer.user_vehicle set catalog_variant_id = case when known_by in ('label', 'dominion') then catalog_variant_id else coalesce(p_catalog, catalog_variant_id) end, known_by = case when known_by in ('label', 'dominion') or p_catalog is null then known_by else 'papers' end,
      year = coalesce((p_car ->> 'year')::int, year), make = p_car ->> 'make', model = p_car ->> 'model',
      plate = p_car ->> 'plate', chassis = p_car ->> 'chassis', engine_number = p_car ->> 'engine', color = p_car ->> 'color', fuel = p_car ->> 'fuel', cc = coalesce((p_car ->> 'cc')::int, cc), fitness_scanned_at = now(), registration_scanned_at = now(), sent_key = p_key where id = p_vehicle returning * into v;
  end if;
  update explorer.user_vehicle set field_source = v_source, seats = coalesce((v_more ->> 'seats')::smallint, seats), body = coalesce(v_more ->> 'body', body), fitness_issued = coalesce((v_more ->> 'fitness_issued')::date, fitness_issued), registration_issued = coalesce((v_more ->> 'registration_issued')::date, registration_issued),
    certificate_number = coalesce(v_more ->> 'certificate', certificate_number), control_number = coalesce(v_more ->> 'control', control_number), mvid = coalesce(v_more ->> 'mvid', user_vehicle.mvid), la_number = coalesce(v_more ->> 'la', la_number) where id = v.id returning * into v;
  -- No car yet: it waits for Dominion. When they said the one we found is wrong, that one is never given back by itself.
  if v.catalog_variant_id is null then perform explorer.wait_for_car(v.id, v_found); end if;
  if p_label ->> 'why' in ('later', 'not_found') then perform explorer.label_later(p_user, v.id, p_label ->> 'why');
  elsif p_label ? 'read' then
    select * into v_read from explorer.paper_read where id = (p_label ->> 'read')::uuid and user_id = p_user and paper = 'label' and used_at is null and fields is not null and created_at > now() - interval '24 hours' for update;
    if found and explorer.give_label(p_user, v.id, v_read.fields) ->> 'answer' in ('matched', 'waiting') then
      update explorer.label_photo set vehicle_id = v.id, read_id = null where read_id = v_read.id and (select u.label_state from explorer.user_vehicle u where u.id = v.id) = 'waiting';
      delete from explorer.label_photo where read_id = v_read.id;
      update explorer.paper_read set used_at = now(), fields = null where id = v_read.id;
    else
      -- Too old, or the chassis number was changed after it. The car still goes in, and they can take it again.
      perform explorer.label_later(p_user, v.id, 'later');
    end if;
  end if;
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

create or replace function explorer.remove_vehicle(p_user uuid, p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update explorer.user_vehicle set removed_at = now(), plate = null, chassis = null, engine_number = null, sent_key = null,
    label_state = 'not_asked', label_code = null, label_engine = null, label_gearbox = null, label_colour = null, label_trim = null, label_alerts_sent = 0, next_label_alert_at = null, known_by = null, field_source = '{}'::jsonb,
    seats = null, body = null, fitness_issued = null, registration_issued = null, certificate_number = null, control_number = null, mvid = null, la_number = null
  where id = p_id and user_id = p_user and removed_at is null;
  if not found then return false; end if;
  delete from explorer.reminder where vehicle_id = p_id and user_id = p_user;
  return true;
end $$;

revoke all on function private.label_photo_gone() from public, anon, authenticated;
revoke all on function private.drop_label_photo() from public, anon, authenticated;
revoke all on function private.flat(text) from public, anon, authenticated;
revoke all on function private.label_kind(text, text, text, text) from public, anon, authenticated;
revoke all on function explorer.keep_label_photo(text, uuid, uuid) from public, anon, authenticated;
revoke all on function explorer.match_label(text, text, integer, text) from public, anon, authenticated;
revoke all on function explorer.look_at_label(text, text, integer, jsonb) from public, anon, authenticated;
revoke all on function explorer.answer_waiting(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function explorer.add_waiting_version(uuid, jsonb, uuid, jsonb) from public, anon, authenticated;
revoke all on function explorer.ask_clearer_label(uuid, uuid) from public, anon, authenticated;
revoke all on function explorer.give_label(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function explorer.label_later(uuid, uuid, text) from public, anon, authenticated;
revoke all on function explorer.labels_to_tell(timestamptz) from public, anon, authenticated;
revoke all on function explorer.mark_label_told(uuid, smallint) from public, anon, authenticated;
revoke all on function explorer.waiting_cars(uuid) from public, anon, authenticated;
revoke all on function explorer.waiting_choices(uuid, text) from public, anon, authenticated;
revoke all on function explorer.waiting_photo(uuid) from public, anon, authenticated;
revoke all on function explorer.cars_ready() from public, anon, authenticated;
revoke all on function explorer.add_vehicle(uuid, uuid, uuid, uuid, jsonb, uuid, numeric, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function explorer.keep_label_photo(text, uuid, uuid) to service_role;
grant execute on function explorer.match_label(text, text, integer, text) to service_role;
grant execute on function explorer.look_at_label(text, text, integer, jsonb) to service_role;
grant execute on function explorer.answer_waiting(uuid, uuid, uuid, jsonb) to service_role;
grant execute on function explorer.add_waiting_version(uuid, jsonb, uuid, jsonb) to service_role;
grant execute on function explorer.ask_clearer_label(uuid, uuid) to service_role;
grant execute on function explorer.give_label(uuid, uuid, jsonb) to service_role;
grant execute on function explorer.label_later(uuid, uuid, text) to service_role;
grant execute on function explorer.labels_to_tell(timestamptz) to service_role;
grant execute on function explorer.mark_label_told(uuid, smallint) to service_role;
grant execute on function explorer.waiting_cars(uuid) to service_role;
grant execute on function explorer.waiting_choices(uuid, text) to service_role;
grant execute on function explorer.waiting_photo(uuid) to service_role;
grant execute on function explorer.cars_ready() to service_role;
grant execute on function explorer.add_vehicle(uuid, uuid, uuid, uuid, jsonb, uuid, numeric, text, uuid, jsonb) to service_role;

notify pgrst, 'reload schema';

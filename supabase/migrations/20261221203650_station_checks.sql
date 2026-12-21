-- Dominion Fuel revamp S1: Station checks (docs/plans/dominion-fuel-revamp.md §6, §7).
-- One inbox of places Roam must check. A fill at an unchecked station is held, joins one check
-- per spot, and is released (re-checked) when Roam closes the check. Only places.verify_station
-- may set a station to verified from these paths.

-- 1. A station can be marked "not a fuel station".
alter table places.place drop constraint if exists place_status_check;
alter table places.place add constraint place_status_check
  check (status in ('pending','learnt','verified','rejected','duplicate','closed','anomaly','not_a_station'));

-- 2. Tables.
create table if not exists places.station_check (
  id uuid primary key default gen_random_uuid(),
  why text not null check (why in ('pending_station','outside_fence','no_station','gps_unclear','plug_pin')),
  place_id text references places.place(id) on delete restrict,
  lat double precision,
  lng double precision,
  spread_m int not null default 0,
  accuracy_m numeric,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  status text not null default 'open' check (status in ('open','closed')),
  resolution text check (resolution in ('linked','verified','added','not_a_station','withdrawn')),
  resolved_place_id text references places.place(id) on delete restrict,
  resolved_by text,
  resolved_at timestamptz,
  reason text,
  created_at timestamptz not null default now(),
  constraint station_check_closed_has_result check (
    status = 'open' or (resolution is not null and resolved_at is not null and nullif(btrim(reason), '') is not null)
  ),
  constraint station_check_spot check ((lat is null) = (lng is null))
);

create unique index if not exists station_check_one_open_per_place
  on places.station_check (place_id) where status = 'open' and place_id is not null;
create index if not exists station_check_status_seen on places.station_check (status, last_seen desc);
create index if not exists station_check_open_spot
  on places.station_check using gist ((public.st_setsrid(public.st_makepoint(lng, lat), 4326)::public.geography))
  where status = 'open' and lat is not null;

create table if not exists places.station_check_item (
  id uuid primary key default gen_random_uuid(),
  check_id uuid not null references places.station_check(id) on delete cascade,
  source text not null check (source in ('fleet_fill','price_report','plug_pin','learnt_location','spatial_review')),
  ref_id text not null,
  organization_id text,
  photo_key text,
  lat double precision,
  lng double precision,
  hand_review boolean not null default false,
  created_at timestamptz not null default now(),
  released_at timestamptz,
  withdrawn_at timestamptz,
  unique (source, ref_id)
);
create index if not exists station_check_item_check on places.station_check_item (check_id);
create index if not exists station_check_item_released on places.station_check_item (released_at);

create table if not exists places.station_check_release (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null unique references places.station_check_item(id) on delete cascade,
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  locked_until timestamptz,
  last_error text,
  done_at timestamptz,
  dead_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists station_check_release_due
  on places.station_check_release (next_attempt_at) where done_at is null and dead_at is null;

-- 3. Open a check for a spot, or join the one already open there. Idempotent per (source, ref_id).
create or replace function places.open_or_join_station_check(
  p_source text,
  p_ref_id text,
  p_organization_id text,
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m numeric,
  p_place_id text,
  p_why text,
  p_photo_key text default null,
  p_hand_review boolean default false
)
returns uuid
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
declare
  v_check uuid;
  v_dist double precision;
  v_spot public.geography;
  v_item uuid;
begin
  if nullif(btrim(p_ref_id), '') is null then
    raise exception 'ref_id is required';
  end if;

  -- Already in an open check: stay there. In a closed one (held again later, e.g. its station stopped
  -- being verified): the item moves to an open check below and gets a fresh release.
  select i.id, i.check_id into v_item, v_check
  from places.station_check_item i
  join places.station_check c on c.id = i.check_id
  where i.source = p_source and i.ref_id = p_ref_id;
  if v_item is not null then
    if exists (select 1 from places.station_check where id = v_check and status = 'open') then
      return v_check;
    end if;
    v_check := null;
  end if;

  -- One writer at a time, so two fills at the same spot make one check (R2.10).
  perform pg_advisory_xact_lock(hashtext('places.station_check'));

  if p_place_id is not null then
    select id into v_check from places.station_check where status = 'open' and place_id = p_place_id;
  elsif p_lat is not null and p_lng is not null then
    v_spot := public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography;
    select c.id, public.st_distance(public.st_setsrid(public.st_makepoint(c.lng, c.lat), 4326)::public.geography, v_spot)
      into v_check, v_dist
    from places.station_check c
    where c.status = 'open' and c.place_id is null and c.lat is not null
      and public.st_dwithin(public.st_setsrid(public.st_makepoint(c.lng, c.lat), 4326)::public.geography, v_spot, 150)
      and public.st_distance(public.st_setsrid(public.st_makepoint(c.lng, c.lat), 4326)::public.geography, v_spot) < 150
    order by 2
    limit 1;
  end if;

  if v_check is null then
    insert into places.station_check (why, place_id, lat, lng, accuracy_m)
    values (
      coalesce(p_why, case when p_lat is null then 'gps_unclear' else 'no_station' end),
      p_place_id, p_lat, p_lng, p_accuracy_m
    )
    returning id into v_check;
  else
    update places.station_check set
      last_seen = now(),
      spread_m = greatest(spread_m, coalesce(round(v_dist)::int, 0))
    where id = v_check;
  end if;

  if v_item is not null then
    delete from places.station_check_release where item_id = v_item;
    update places.station_check_item set
      check_id = v_check, organization_id = p_organization_id, photo_key = p_photo_key,
      lat = p_lat, lng = p_lng, hand_review = coalesce(p_hand_review, false),
      released_at = null, withdrawn_at = null
    where id = v_item;
  else
    insert into places.station_check_item (check_id, source, ref_id, organization_id, photo_key, lat, lng, hand_review)
    values (v_check, p_source, p_ref_id, p_organization_id, p_photo_key, p_lat, p_lng, coalesce(p_hand_review, false));
  end if;

  return v_check;
end;
$$;

-- 4. A company rejected its fill (or it was removed): take it out of its check. The last one out
--    closes the check as "withdrawn" (R2.9). Returns the check id, or null when it had none.
create or replace function places.withdraw_station_check_item(p_source text, p_ref_id text, p_reason text default null)
returns uuid
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
declare
  v_item places.station_check_item;
  v_status text;
begin
  select * into v_item from places.station_check_item where source = p_source and ref_id = p_ref_id for update;
  if v_item.id is null then
    return null;
  end if;
  select status into v_status from places.station_check where id = v_item.check_id for update;
  if v_item.released_at is null and v_item.withdrawn_at is null then
    update places.station_check_item set withdrawn_at = now() where id = v_item.id;
  end if;
  if v_status = 'open' and not exists (
    select 1 from places.station_check_item
    where check_id = v_item.check_id and released_at is null and withdrawn_at is null
  ) then
    update places.station_check set
      status = 'closed', resolution = 'withdrawn', resolved_at = now(),
      reason = coalesce(nullif(btrim(p_reason), ''), 'Every fill was rejected by its company')
    where id = v_item.check_id;
  end if;
  return v_item.check_id;
end;
$$;

-- 5. The only way these paths set a station to verified (Rule 4). Returns {ok, missing[]}; when
--    p_apply is true and nothing is missing, the station is verified.
create or replace function places.station_verify_missing(p_place_id text)
returns text[]
language plpgsql
stable
security definer
set search_path to 'places', 'geo', 'public'
as $$
declare
  p places.place;
  missing text[] := array[]::text[];
begin
  select * into p from places.place where id = p_place_id;
  if p.id is null then
    return array['Station not found'];
  end if;
  if nullif(btrim(p.name), '') is null then missing := array_append(missing, 'Name'::text); end if;
  if p.brand_id is null then missing := array_append(missing, 'Brand'::text); end if;
  -- The parish map decides; a database without the map (test copy) falls back to Jamaica's box.
  if places.parish_name_at(p.lat, p.lng) is null and (
    exists (select 1 from geo.boundaries where admin_level = 1)
    or not (p.lat between 17.6 and 18.6 and p.lng between -78.45 and -76.15)
  ) then
    missing := array_append(missing, 'Pin inside Jamaica'::text);
  end if;
  if p.pin_state <> 'confirmed' then missing := array_append(missing, 'Pin checked'::text); end if;
  if exists (
    select 1 from places.place o
    where o.id <> p.id
      and o.place_type = p.place_type
      and o.status in ('pending','learnt','verified')
      and o.duplicate_of is null
      and public.st_dwithin(o.geog, p.geog, 50)
  ) then
    missing := array_append(missing, 'No duplicate nearby'::text);
  end if;
  return missing;
end;
$$;

create or replace function places.verify_station(p_place_id text, p_actor text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
declare
  missing text[];
  v_status text;
begin
  if nullif(btrim(p_reason), '') is null then
    raise exception 'Say why this station is right';
  end if;
  select status into v_status from places.place where id = p_place_id for update;
  missing := places.station_verify_missing(p_place_id);
  if array_length(missing, 1) is not null then
    return jsonb_build_object('ok', false, 'missing', to_jsonb(missing));
  end if;
  if v_status = 'verified' then
    return jsonb_build_object('ok', true, 'missing', '[]'::jsonb, 'already', true);
  end if;
  perform set_config('app.actor', coalesce(p_actor, ''), true);
  perform set_config('app.reason', p_reason, true);
  update places.place set
    status = 'verified',
    verified_at = now(),
    verified_by = case when p_actor ~* '^[0-9a-f-]{36}$' then p_actor::uuid else null end,
    updated_at = now()
  where id = p_place_id;
  perform places.refresh_public_place(p_place_id);
  return jsonb_build_object('ok', true, 'missing', '[]'::jsonb);
end;
$$;

-- 6. Close a check and queue everything waiting on it, in one transaction (R2.2).
--    p_options: {add_alias, widen_fence, move_pin} for linked; {name, brand_id, place_type} for added.
create or replace function places.resolve_station_check(
  p_check_id uuid,
  p_resolution text,
  p_place_id text,
  p_reason text,
  p_actor text,
  p_options jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
declare
  c places.station_check;
  v_place text := nullif(btrim(p_place_id), '');
  v_status text;
  v_result jsonb;
  v_dist double precision;
  v_opts jsonb := coalesce(p_options, '{}'::jsonb);
  v_fills int;
  v_reports int;
begin
  if nullif(btrim(p_reason), '') is null then
    raise exception 'Say why';
  end if;
  if p_resolution not in ('linked','verified','added','not_a_station') then
    raise exception 'Unknown action %', p_resolution;
  end if;

  select * into c from places.station_check where id = p_check_id for update;
  if c.id is null then
    raise exception 'Station check not found';
  end if;
  if c.status <> 'open' then
    raise exception 'This station check is already closed';
  end if;

  perform set_config('app.actor', coalesce(p_actor, ''), true);
  perform set_config('app.reason', p_reason, true);

  if p_resolution = 'linked' then
    if v_place is null then raise exception 'Pick a station'; end if;
    if not exists (select 1 from places.place where id = v_place) then raise exception 'Station not found'; end if;
    if c.lat is not null then
      select public.st_distance(geog, public.st_setsrid(public.st_makepoint(c.lng, c.lat), 4326)::public.geography)
        into v_dist from places.place where id = v_place;
      if coalesce((v_opts->>'move_pin')::boolean, false) then
        update places.place set lat = c.lat, lng = c.lng, pin_state = 'confirmed', updated_at = now() where id = v_place;
      elsif coalesce((v_opts->>'widen_fence')::boolean, false) then
        update places.place set
          geofence_m = least(2000, greatest(coalesce(geofence_m, 150), ceil(v_dist)::int + 10)),
          updated_at = now()
        where id = v_place;
      end if;
      if coalesce((v_opts->>'add_alias')::boolean, false) then
        insert into places.place_alias (place_id, kind, raw_value, normalized_value, lat, lng, source)
        values (v_place, 'gps', c.lat || ',' || c.lng, c.lat || ',' || c.lng, c.lat, c.lng, 'admin_link');
      end if;
    end if;
    select status into v_status from places.place where id = v_place;
    if v_status <> 'verified' then
      v_result := places.verify_station(v_place, p_actor, p_reason);
      if not (v_result->>'ok')::boolean then
        raise exception 'Verify this station first. Missing: %', (select string_agg(x, ', ') from jsonb_array_elements_text(v_result->'missing') x);
      end if;
    end if;

  elsif p_resolution = 'verified' then
    v_place := coalesce(v_place, c.place_id);
    if v_place is null then raise exception 'This check has no station to verify'; end if;
    v_result := places.verify_station(v_place, p_actor, p_reason);
    if not (v_result->>'ok')::boolean then
      raise exception 'Not ready to verify. Missing: %', (select string_agg(x, ', ') from jsonb_array_elements_text(v_result->'missing') x);
    end if;

  elsif p_resolution = 'added' then
    if nullif(btrim(v_opts->>'name'), '') is null then raise exception 'Name the station'; end if;
    if c.lat is null and (v_opts->>'lat') is null then raise exception 'Put the station on the map'; end if;
    insert into places.place (place_type, name, brand_id, lat, lng, status, pin_state, origin_app)
    values (
      coalesce(nullif(v_opts->>'place_type', ''), 'gas_station'),
      btrim(v_opts->>'name'),
      nullif(v_opts->>'brand_id', '')::uuid,
      coalesce((v_opts->>'lat')::double precision, c.lat),
      coalesce((v_opts->>'lng')::double precision, c.lng),
      'pending',
      'confirmed',
      'manual'
    )
    returning id into v_place;
    insert into places.place_facility (place_id, facility_type, source) values (v_place, 'fuel_pump', 'admin');
    v_result := places.verify_station(v_place, p_actor, p_reason);
    if not (v_result->>'ok')::boolean then
      raise exception 'Not ready to verify. Missing: %', (select string_agg(x, ', ') from jsonb_array_elements_text(v_result->'missing') x);
    end if;

  else -- not_a_station
    if c.place_id is not null then
      update places.place set status = 'not_a_station', updated_at = now()
      where id = c.place_id and status in ('pending','learnt');
    end if;
    v_place := null;
  end if;

  update places.station_check set
    status = 'closed',
    resolution = p_resolution,
    resolved_place_id = v_place,
    resolved_by = p_actor,
    resolved_at = now(),
    reason = btrim(p_reason)
  where id = c.id;

  insert into places.station_check_release (item_id)
  select i.id from places.station_check_item i
  where i.check_id = c.id and i.released_at is null and i.withdrawn_at is null
  on conflict (item_id) do nothing;

  select count(*) filter (where source = 'fleet_fill'), count(*) filter (where source = 'price_report')
    into v_fills, v_reports
  from places.station_check_item where check_id = c.id and released_at is null and withdrawn_at is null;
  -- Price reports at a pending station are re-checked by places.price_engine_on_verified.
  if c.place_id is not null and p_resolution in ('verified','linked') then
    v_reports := v_reports + (
      select count(*) from places.price_report r
      join places.price_report_check k on k.source = r.source and k.report_id = r.id
      where r.place_id = coalesce(v_place, c.place_id) and k.status = 'waiting_place'
    );
  end if;

  return jsonb_build_object('check_id', c.id, 'resolution', p_resolution, 'place_id', v_place,
    'fills', v_fills, 'reports', v_reports);
end;
$$;

-- 7. Release queue: claim due rows (FOR UPDATE SKIP LOCKED) and record each outcome (R2.3).
create or replace function places.station_check_release_claim(p_limit int default 20)
returns table (
  release_id uuid, item_id uuid, attempts int, source text, ref_id text, organization_id text,
  check_id uuid, resolution text, resolved_place_id text, hand_review boolean
)
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
begin
  return query
  with due as (
    select r.id from places.station_check_release r
    where r.done_at is null and r.dead_at is null and r.next_attempt_at <= now()
      and (r.locked_until is null or r.locked_until < now())
    order by r.next_attempt_at
    limit greatest(1, least(coalesce(p_limit, 20), 100))
    for update skip locked
  ), claimed as (
    update places.station_check_release r set
      attempts = r.attempts + 1,
      locked_until = now() + interval '5 minutes'
    from due where r.id = due.id
    returning r.id, r.item_id, r.attempts
  )
  select cl.id, cl.item_id, cl.attempts, i.source, i.ref_id, i.organization_id,
         c.id, c.resolution, c.resolved_place_id, i.hand_review
  from claimed cl
  join places.station_check_item i on i.id = cl.item_id
  join places.station_check c on c.id = i.check_id;
end;
$$;

create or replace function places.station_check_release_finish(p_release_id uuid, p_ok boolean, p_error text default null)
returns void
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
declare
  r places.station_check_release;
begin
  select * into r from places.station_check_release where id = p_release_id for update;
  if r.id is null or r.done_at is not null then
    return;
  end if;
  if p_ok then
    update places.station_check_release set done_at = now(), locked_until = null, last_error = null where id = r.id;
    update places.station_check_item set released_at = now() where id = r.item_id and released_at is null;
  elsif r.attempts >= 8 then
    update places.station_check_release set dead_at = now(), locked_until = null, last_error = left(p_error, 500) where id = r.id;
  else
    update places.station_check_release set
      locked_until = null,
      last_error = left(p_error, 500),
      next_attempt_at = now() + make_interval(mins => least(60, (2 ^ r.attempts)::int))
    where id = r.id;
  end if;
end;
$$;

-- 7b. Dominion "Try again" for releases that failed 8 times: due now, tries counted from zero.
create or replace function places.station_check_release_retry()
returns int
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
declare
  n int;
begin
  update places.station_check_release set
    dead_at = null, attempts = 0, next_attempt_at = now(), locked_until = null
  where dead_at is not null and done_at is null;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- 8. Dominion list: open checks with counts only (no driver, company, car or amount).
create or replace function places.station_check_list(
  p_why text default null,
  p_sort text default 'most_waiting',
  p_limit int default 50,
  p_offset int default 0
)
returns jsonb
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  with open_checks as (
    select c.*,
      (select count(*) from places.station_check_item i
        where i.check_id = c.id and i.source = 'fleet_fill' and i.released_at is null and i.withdrawn_at is null) as fills,
      (select count(*) from places.station_check_item i
        where i.check_id = c.id and i.source = 'plug_pin' and i.released_at is null and i.withdrawn_at is null) as pins,
      (select count(*) from places.station_check_item i
        where i.check_id = c.id and i.source = 'price_report' and i.released_at is null and i.withdrawn_at is null)
      + case when c.place_id is null then 0 else (
          select count(*) from places.price_report r
          join places.price_report_check k on k.source = r.source and k.report_id = r.id
          where r.place_id = c.place_id and k.status = 'waiting_place') end as reports,
      (select count(*) from places.station_check_item i
        where i.check_id = c.id and i.hand_review and i.released_at is null and i.withdrawn_at is null) as hand_review
    from places.station_check c
    where c.status = 'open'
  ), near as (
    select o.id as check_id, n.id as place_id, n.name, n.status, n.distance_m, n.address, n.parish
    from open_checks o
    cross join lateral (
      select p.id, p.name, p.status, p.address, p.parish,
        public.st_distance(p.geog, public.st_setsrid(public.st_makepoint(o.lng, o.lat), 4326)::public.geography) as distance_m
      from places.place p
      where o.lat is not null
        and p.status in ('verified','pending','learnt')
        and public.st_dwithin(p.geog, public.st_setsrid(public.st_makepoint(o.lng, o.lat), 4326)::public.geography, 1000)
      order by distance_m
      limit 1
    ) n
  ), chk_rows as (
    select o.*, pl.name as place_name, pl.status as place_status, pl.address as place_address, pl.parish as place_parish,
      nr.place_id as nearest_id, nr.name as nearest_name, nr.status as nearest_status, round(nr.distance_m)::int as nearest_m,
      nr.address as nearest_address, nr.parish as nearest_parish
    from open_checks o
    left join places.place pl on pl.id = o.place_id
    left join near nr on nr.check_id = o.id
    where p_why is null or o.why = p_why
  )
  select jsonb_build_object(
    'counts', (select jsonb_build_object(
        'open', count(*),
        'oldest', min(first_seen),
        'fills', coalesce(sum(fills), 0),
        'reports', coalesce(sum(reports), 0),
        'stuck', (select count(*) from places.station_check_release r where r.dead_at is not null and r.done_at is null),
        'by_why', coalesce((select jsonb_object_agg(why, n) from (select why, count(*) n from open_checks group by why) w), '{}'::jsonb)
      ) from open_checks),
    'total', (select count(*) from chk_rows),
    'rows', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.ord) from (
        select r.id, r.why, r.place_id, r.place_name, r.place_status, r.place_address, r.place_parish,
          r.lat, r.lng, r.spread_m, r.accuracy_m, r.first_seen, r.last_seen,
          r.fills, r.reports, r.pins, r.hand_review,
          r.nearest_id, r.nearest_name, r.nearest_status, r.nearest_m, r.nearest_address, r.nearest_parish,
          row_number() over (order by
            case when p_sort = 'oldest' then extract(epoch from r.first_seen) else -(r.fills + r.reports + r.pins) end,
            r.first_seen) as ord
        from chk_rows r
        order by ord
        limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0))
      ) x
    ), '[]'::jsonb)
  );
$$;

-- 9. Every minute: run the release job, only when something is due.
create or replace function private.invoke_station_check_release()
returns bigint
language plpgsql
security definer
set search_path to 'public', 'extensions', 'net', 'private'
as $$
declare
  secret text;
  req_id bigint;
begin
  if not exists (
    select 1 from places.station_check_release
    where done_at is null and dead_at is null and next_attempt_at <= now()
  ) then
    return null;
  end if;
  select value into secret from private.fleet_ops_secrets where name = 'fleet_cron_secret';
  if secret is null or length(secret) < 8 then
    raise exception 'fleet_cron_secret missing';
  end if;
  select net.http_post(
    url := 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/fleet-fuel-cron',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Fleet-Cron-Secret', secret),
    body := '{"job":"station-check-release"}'::jsonb,
    timeout_milliseconds := 120000
  ) into req_id;
  return req_id;
end;
$$;

alter function private.invoke_station_check_release() owner to postgres;
revoke all on function private.invoke_station_check_release() from public, anon, authenticated, service_role;
grant execute on function private.invoke_station_check_release() to postgres;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron missing; station-check-release not scheduled';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'station-check-release';
  perform cron.schedule('station-check-release', '* * * * *', $cron$select private.invoke_station_check_release()$cron$);
end;
$$;

-- 10. Grants: tables and functions are for the service role only (R4.2).
do $$
declare
  tbl text;
begin
  foreach tbl in array array['station_check','station_check_item','station_check_release']
  loop
    execute format('alter table places.%I enable row level security', tbl);
    execute format('revoke all on table places.%I from public, anon, authenticated', tbl);
    execute format('grant all on table places.%I to service_role', tbl);
  end loop;
end $$;

revoke all on function places.open_or_join_station_check(text, text, text, double precision, double precision, numeric, text, text, text, boolean) from public, anon, authenticated;
grant execute on function places.open_or_join_station_check(text, text, text, double precision, double precision, numeric, text, text, text, boolean) to service_role;
revoke all on function places.withdraw_station_check_item(text, text, text) from public, anon, authenticated;
grant execute on function places.withdraw_station_check_item(text, text, text) to service_role;
revoke all on function places.station_verify_missing(text) from public, anon, authenticated;
grant execute on function places.station_verify_missing(text) to service_role;
revoke all on function places.verify_station(text, text, text) from public, anon, authenticated;
grant execute on function places.verify_station(text, text, text) to service_role;
revoke all on function places.resolve_station_check(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function places.resolve_station_check(uuid, text, text, text, text, jsonb) to service_role;
revoke all on function places.station_check_release_claim(int) from public, anon, authenticated;
grant execute on function places.station_check_release_claim(int) to service_role;
revoke all on function places.station_check_release_finish(uuid, boolean, text) from public, anon, authenticated;
grant execute on function places.station_check_release_finish(uuid, boolean, text) to service_role;
revoke all on function places.station_check_release_retry() from public, anon, authenticated;
grant execute on function places.station_check_release_retry() to service_role;
revoke all on function places.station_check_list(text, text, int, int) from public, anon, authenticated;
grant execute on function places.station_check_list(text, text, int, int) to service_role;

notify pgrst, 'reload schema';

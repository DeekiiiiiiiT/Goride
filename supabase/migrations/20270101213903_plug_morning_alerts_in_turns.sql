-- Roam Plug's morning alerts in short turns, so they always finish however many cars there are.
-- The server was cut off after a few hundred cars, and everything after that was skipped for the day.
-- Now each call takes a few alerts and some cars, says what it finished, and the timer calls again until nothing is left.

-- 1. Who has what this morning. A turn that stops half way loses its hold after 5 minutes, and the next one carries on.
create table explorer.morning_work (
  day date not null,
  -- 'paper:…', 'fuel:…', 'ready:…', 'label:…', 'car:<id>', and 'all' for the whole morning.
  what text not null check (length(what) <= 200),
  run uuid not null,
  held_until timestamptz not null,
  -- Tried today. One that failed is tried again tomorrow, so it never holds up the rest.
  done boolean not null default false,
  -- Only on 'all': a turn ended with something left, so the morning isn't over even if another turn found nothing.
  again boolean not null default false,
  primary key (day, what)
);
comment on table explorer.morning_work is 'What the morning alerts have done today, so a second run never does it again and a stopped one is carried on. Kept for 3 days.';
alter table explorer.morning_work enable row level security;
revoke all on explorer.morning_work from public, anon, authenticated, service_role;

-- Gives this run what nobody else has, in the order asked for.
create function private.hold_morning(p_day date, p_run uuid, p_what text[], p_most integer) returns setof text
language sql volatile security definer set search_path = '' as $$
  insert into explorer.morning_work as w (day, what, run, held_until)
  select p_day, u.what, p_run, now() + interval '5 minutes' from unnest(p_what) with ordinality u (what, n)
    where not exists (select 1 from explorer.morning_work m where m.day = p_day and m.what = u.what and (m.done or m.held_until > now()))
    order by u.n limit p_most
  on conflict (day, what) do update set run = excluded.run, held_until = excluded.held_until where not w.done and w.held_until <= now()
  returning what
$$;

-- 2. A turn starts.
create function explorer.morning_start(p_day date, p_run uuid) returns void
language sql security definer set search_path = '' as $$
  delete from explorer.morning_work where day < p_day - 3;
  insert into explorer.morning_work (day, what, run, held_until) values (p_day, 'all', p_run, now() + interval '5 minutes')
  on conflict (day, what) do update set run = excluded.run, held_until = excluded.held_until, done = false, again = false;
$$;

-- 3. The next few people to tell, of one kind.
create function explorer.morning_people(p_kind text, p_now timestamptz, p_run uuid, p_most integer) returns setof jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_day date := (p_now at time zone 'utc')::date; v_due jsonb[]; v_mine text[];
begin
  -- One at a time, so two runs at the same moment never pick the same ones.
  perform pg_advisory_xact_lock(hashtextextended('explorer.morning_work', 0));
  v_due := case p_kind
    when 'papers' then array(select to_jsonb(t) || jsonb_build_object('what', concat_ws(':', 'paper', t.id, t.due_on, t.day)) from explorer.papers_due(v_day) t)
    when 'fuel' then array(select to_jsonb(t) || jsonb_build_object('what', concat_ws(':', 'fuel', t.vehicle_id, t.filled_on)) from explorer.fuel_to_tell(p_now) t)
    when 'ready' then array(select to_jsonb(t) || jsonb_build_object('what', concat_ws(':', 'ready', t.waiting)) from explorer.cars_ready() t)
    when 'labels' then array(select to_jsonb(t) || jsonb_build_object('what', concat_ws(':', 'label', t.vehicle_id, t.sent)) from explorer.labels_to_tell(p_now) t)
  end;
  if v_due is null then raise exception 'no such alert: %', p_kind; end if;
  v_mine := array(select private.hold_morning(v_day, p_run, array(select d.r ->> 'what' from unnest(v_due) with ordinality d (r, n) order by d.n), p_most));
  return query select d.r from unnest(v_due) with ordinality d (r, n) where d.r ->> 'what' = any (v_mine) order by d.n;
end $$;

-- 4. The next cars to look at, with all a service plan needs, in one answer. Cars of one model come together, so their list is read once.
create function explorer.morning_cars(p_now timestamptz, p_run uuid, p_most integer)
returns table (what text, id uuid, catalog_variant_id uuid, fuel text, starting_odometer numeric, created_at timestamptz, service_told jsonb, km numeric, done jsonb)
language plpgsql volatile security definer set search_path = '' as $$
declare v_day date := (p_now at time zone 'utc')::date; v_mine text[];
begin
  perform pg_advisory_xact_lock(hashtextextended('explorer.morning_work', 0));
  v_mine := array(select private.hold_morning(v_day, p_run, array(
    select 'car:' || v.id from explorer.user_vehicle v
    where v.removed_at is null and v.catalog_variant_id is not null
      and not exists (select 1 from explorer.morning_work m where m.day = v_day and m.what = 'car:' || v.id and (m.done or m.held_until > now()))
    order by v.catalog_variant_id, v.id limit p_most), p_most));
  return query
  select 'car:' || v.id, v.id, v.catalog_variant_id, v.fuel, v.starting_odometer::numeric, v.created_at, v.service_told,
    coalesce((select r.reading from explorer.odometer_reading r where r.vehicle_id = v.id order by r.recorded_at desc limit 1), v.starting_odometer)::numeric,
    coalesce((select jsonb_agg(jsonb_build_object('jobs', s.jobs, 'on', s.done_on, 'km', s.odometer,
        -- Logged with no odometer: the last reading by that day.
        'about', case when s.odometer is null then coalesce((select r.reading from explorer.odometer_reading r where r.vehicle_id = v.id and r.recorded_at < (s.done_on + 1)::timestamp at time zone 'utc' order by r.recorded_at desc limit 1), v.starting_odometer) end)
      order by s.done_on desc, s.created_at desc)
      from (select l.jobs, l.done_on, l.odometer, l.created_at from explorer.service_log l where l.vehicle_id = v.id order by l.done_on desc, l.created_at desc limit 500) s), '[]'::jsonb)
  from unnest(v_mine) m (what) join explorer.user_vehicle v on v.id = substr(m.what, 5)::uuid
  order by v.catalog_variant_id, v.id;
end $$;

-- 5. What a turn got through. What it held and never reached is let go for the next turn.
create function explorer.morning_did(p_day date, p_run uuid, p_what text[]) returns void
language sql security definer set search_path = '' as $$
  update explorer.morning_work set done = true where day = p_day and run = p_run and what = any (p_what) and what <> 'all';
$$;
-- The morning is over when this turn found nothing more and nobody else is still busy.
create function explorer.morning_end(p_day date, p_run uuid, p_more boolean) returns void
language sql security definer set search_path = '' as $$
  delete from explorer.morning_work where day = p_day and run = p_run and not done and what <> 'all';
  update explorer.morning_work set again = true, done = false where day = p_day and what = 'all' and p_more;
  update explorer.morning_work w set held_until = now(),
    done = not w.again and not exists (select 1 from explorer.morning_work m where m.day = p_day and m.what <> 'all' and not m.done and m.held_until > now())
  where w.day = p_day and w.what = 'all' and w.run = p_run;
$$;

-- 6. The timer: from 8:10 in the morning in Jamaica, each minute until it's all done. Nothing is called once it is.
create or replace function private.invoke_plug_daily_alerts() returns bigint
language plpgsql security definer set search_path = 'public', 'extensions', 'net', 'private' as $$
declare secret text; req_id bigint;
begin
  if exists (select 1 from explorer.morning_work where day = (now() at time zone 'utc')::date and what = 'all' and (done or held_until > now())) then return null; end if;
  if not exists (select 1 from explorer.user_vehicle where removed_at is null) and not exists (select 1 from explorer.reminder where due_on is not null) then return null; end if;
  select value into secret from private.fleet_ops_secrets where name = 'fleet_cron_secret';
  if secret is null or length(secret) < 8 then raise exception 'fleet_cron_secret missing'; end if;
  select net.http_post(
    url := 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/explorer/jobs/daily-alerts',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Fleet-Cron-Secret', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) into req_id;
  return req_id;
end $$;
-- The last minute: still not done is a failed run, which the watch on our jobs shows in Dominion.
create function private.check_plug_morning() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from explorer.morning_work where day = (now() at time zone 'utc')::date and what = 'all' and done) then return; end if;
  if not exists (select 1 from explorer.user_vehicle where removed_at is null) and not exists (select 1 from explorer.reminder where due_on is not null) then return; end if;
  raise exception 'Roam Plug''s morning alerts did not finish today';
end $$;
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then raise notice 'pg_cron missing; no Roam Plug timers'; return; end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'plug-daily-alerts';
  perform cron.schedule('plug-daily-alerts', '* 13-16 * * *', $job$select private.invoke_plug_daily_alerts() where (now() at time zone 'utc')::time >= '13:10'; select private.check_plug_morning() where (now() at time zone 'utc')::time >= '16:59'$job$);
end $$;

-- 7. Closed to everyone but the server.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'explorer' and p.proname in ('morning_start', 'morning_people', 'morning_cars', 'morning_did', 'morning_end') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  revoke all on function private.hold_morning(date, uuid, text[], integer) from public, anon, authenticated, service_role;
  revoke all on function private.invoke_plug_daily_alerts() from public, anon, authenticated, service_role;
  revoke all on function private.check_plug_morning() from public, anon, authenticated, service_role;
end $$;
notify pgrst, 'reload schema';

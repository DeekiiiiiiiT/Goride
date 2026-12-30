-- Roam Plug: the pump photo and the fuel reminder (docs/plans/plug-home-and-signup.md §6, rules 16 to 19).

-- 1. What a litre costs there, so the reader puts the decimal point in the right place and the app asks about an odd price.
alter table geo.country
  add column fuel_low numeric(12, 2),
  add column fuel_high numeric(12, 2),
  add constraint country_fuel_range check ((fuel_low is null and fuel_high is null) or (fuel_low is not null and fuel_high is not null and fuel_low > 0 and fuel_high > fuel_low));
comment on column geo.country.fuel_low is 'The least a litre of fuel costs there, in its own money. Empty: not checked.';
comment on column geo.country.fuel_high is 'The most a litre of fuel costs there, in its own money.';
update geo.country set fuel_low = 150, fuel_high = 300 where code = 'JM';

-- 2. One pump photo sent to be read. Never the picture, never what it said.
create table explorer.pump_read (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references explorer.profile (user_id) on delete cascade,
  created_at timestamptz not null default now()
);
create index pump_read_user on explorer.pump_read (user_id, created_at desc);
create index pump_read_day on explorer.pump_read (created_at);
comment on table explorer.pump_read is 'Who had a pump photo read and when, so one person can''t use up the photo reading. Kept 60 days.';

create function explorer.start_pump_read(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_day int; v_month int;
begin
  -- One at a time for each person, so two photos in the same instant can't both be the last one.
  perform pg_advisory_xact_lock(hashtextextended('explorer.pump_read.' || p_user, 0));
  select count(*) filter (where created_at > now() - interval '24 hours'), count(*) into v_day, v_month from explorer.pump_read where user_id = p_user and created_at > now() - interval '30 days';
  if v_day >= 10 then return jsonb_build_object('refused', 'day'); end if;
  if v_month >= 40 then return jsonb_build_object('refused', 'month'); end if;
  insert into explorer.pump_read (user_id) values (p_user) returning id into v_id;
  return jsonb_build_object('id', v_id);
end $$;

-- The hourly tidy-up that is already there does these too.
create or replace function explorer.clean_paper_reads() returns void
language sql security definer set search_path = '' as $$
  update explorer.paper_read set fields = null where fields is not null and created_at < now() - interval '24 hours';
  delete from explorer.paper_read where created_at < now() - interval '48 hours';
  delete from explorer.pump_read where created_at < now() - interval '60 days';
$$;

-- 3. The fuel reminder.
alter table explorer.profile add column alert_fuel boolean not null default true;
alter table explorer.user_vehicle add column fuel_told_on date;
comment on column explorer.user_vehicle.fuel_told_on is 'The day of the fill the last fuel reminder was about. One reminder for each fill.';
alter table explorer.notification drop constraint notification_kind_check, add constraint notification_kind_check check (kind in ('service', 'papers', 'reports', 'news', 'holds', 'fuel'));

-- After three fills: the usual gap (the middle one of the last five, never under a day) and a quarter more has passed.
create function explorer.fuel_to_tell(p_now timestamptz) returns table (user_id uuid, vehicle_id uuid, filled_on date)
language sql stable security definer set search_path = '' as $$
  with cars as (
    select v.id, v.user_id, v.fuel_told_on from explorer.user_vehicle v join explorer.profile p on p.user_id = v.user_id
    where v.removed_at is null and p.alert_fuel and p.suspended_at is null
  ), gaps as (
    select c.id, f.created_at, f.created_at - lag(f.created_at) over (partition by c.id order by f.created_at) as gap, row_number() over (partition by c.id order by f.created_at desc) as back
    from cars c join explorer.fuel_log f on f.vehicle_id = c.id
  ), usual as (
    select g.id, max(g.created_at) as last_at, count(*) as fills, percentile_cont(0.5) within group (order by extract(epoch from g.gap)) filter (where g.back <= 5 and g.gap is not null) as seconds from gaps g group by g.id
  )
  select c.user_id, c.id, u.last_at::date from usual u join cars c on c.id = u.id
  where u.fills >= 3 and c.fuel_told_on is distinct from u.last_at::date and u.last_at + make_interval(secs => greatest(u.seconds, 86400) * 1.25) <= p_now
$$;
-- Marked before it's sent. False: another run got there first.
create function explorer.mark_fuel_told(p_vehicle uuid, p_day date) returns boolean
language sql security definer set search_path = '' as $$
  with done as (update explorer.user_vehicle v set fuel_told_on = p_day where v.id = p_vehicle and v.fuel_told_on is distinct from p_day returning 1) select exists (select 1 from done)
$$;

-- 4. Closed to everyone but the server.
do $$
declare f regprocedure;
begin
  alter table explorer.pump_read enable row level security;
  revoke all on explorer.pump_read from public, anon, authenticated;
  grant select, insert, update, delete on explorer.pump_read to service_role;
  foreach f in array array['explorer.start_pump_read(uuid)', 'explorer.fuel_to_tell(timestamptz)', 'explorer.mark_fuel_told(uuid, date)', 'explorer.clean_paper_reads()']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';

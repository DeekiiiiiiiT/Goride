-- Roam Plug: Me and Vehicle (docs/plans/roam-plug-revamp.md §7, §9 rules 16 and 17, §10 to §12).
-- One vehicle for each person, added from its two papers. Papers with reminders. Fuel and service that can be put right.
-- Alerts with a kind and a page to open. What someone sent, and why it wasn't used.

-- 1. A vehicle keeps what its papers say, never a picture of them, and never the owner's name, address or TRN.
alter table explorer.user_vehicle
  add column make text check (length(make) <= 60), add column model text check (length(model) <= 60),
  add column plate text check (length(plate) <= 20), add column chassis text check (length(chassis) <= 40),
  add column engine_number text check (length(engine_number) <= 40), add column color text check (length(color) <= 30),
  add column fuel text check (length(fuel) <= 30),
  add column fitness_scanned_at timestamptz, add column registration_scanned_at timestamptz,
  add column sent_key uuid,
  add column service_told jsonb not null default '{}'::jsonb;
comment on column explorer.user_vehicle.service_told is 'Which service alert was already sent: {"oil": "km:15000"}. It is sent again only for a new due point.';

-- One account is one person with one vehicle. Nobody on the live copy has more than one (checked 25 Dec 2026). If somebody does
-- when this runs, it stops here and nothing is changed: that person has to say which one to keep first.
do $$
begin
  if exists (select 1 from explorer.user_vehicle where removed_at is null group by user_id having count(*) > 1) then
    raise exception 'Someone has more than one vehicle. Ask them which one to keep before running this.';
  end if;
end $$;
create unique index user_vehicle_one on explorer.user_vehicle (user_id) where removed_at is null;
create unique index user_vehicle_sent_key on explorer.user_vehicle (user_id, sent_key) where sent_key is not null;

-- 2. One scan of one paper. The row is made before the paid read, so a scan that fails still counts. The details go after 24 hours.
create table explorer.paper_read (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references explorer.profile (user_id) on delete cascade,
  paper text not null check (paper in ('fitness', 'registration')),
  fields jsonb,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index paper_read_user on explorer.paper_read (user_id, created_at desc);
create index paper_read_day on explorer.paper_read (created_at desc);
comment on table explorer.paper_read is 'What one scan of a fitness or registration said, until the vehicle is added. Never the picture.';

create table explorer.app_setting (
  only_row boolean primary key default true check (only_row),
  paper_reads_a_day integer not null default 500 check (paper_reads_a_day between 0 and 100000)
);
insert into explorer.app_setting default values;
comment on column explorer.app_setting.paper_reads_a_day is 'Paper scans for the whole app in 24 hours, because each one costs money. 0 turns scanning off.';

create function explorer.start_paper_read(p_user uuid, p_paper text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_hour int; v_day int; v_all int; v_most int;
begin
  -- One at a time, so two scans in the same instant can't both take the last one.
  perform pg_advisory_xact_lock(hashtextextended('explorer.paper_read', 0));
  select count(*) filter (where created_at > now() - interval '1 hour'), count(*) into v_hour, v_day from explorer.paper_read where user_id = p_user and created_at > now() - interval '24 hours';
  if v_hour >= 10 then return jsonb_build_object('refused', 'hour'); end if;
  if v_day >= 20 then return jsonb_build_object('refused', 'day'); end if;
  select paper_reads_a_day into v_most from explorer.app_setting;
  select count(*) into v_all from explorer.paper_read where created_at > now() - interval '24 hours';
  if v_all >= coalesce(v_most, 0) then return jsonb_build_object('refused', 'app'); end if;
  insert into explorer.paper_read (user_id, paper) values (p_user, p_paper) returning id into v_id;
  return jsonb_build_object('id', v_id);
end $$;

-- 3. The cars in Roam's list that a chassis number can be. "M900A-0412207" is an M900A.
create function explorer.match_cars(p_chassis text, p_make text, p_model text, p_year integer) returns table (id uuid, make text, model text, from_year integer, to_year integer, cc integer, fuel text, body text, chassis_code text, trim_name text)
language sql stable security definer set search_path = '' as $$
  with said as (
    select regexp_replace(upper(coalesce(p_chassis, '')), '[^A-Z0-9]', '', 'g') as whole,
      case when p_chassis like '%-%' then regexp_replace(upper(regexp_replace(p_chassis, '-[^-]*$', '')), '[^A-Z0-9]', '', 'g') end as head,
      regexp_replace(upper(coalesce(p_make, '')), '[^A-Z0-9]', '', 'g') as make, regexp_replace(upper(coalesce(p_model, '')), '[^A-Z0-9]', '', 'g') as model
  ), cars as (
    select v.*, regexp_replace(upper(coalesce(v.chassis_code, '')), '[^A-Z0-9]', '', 'g') as code, regexp_replace(upper(v.make), '[^A-Z0-9]', '', 'g') as maker, regexp_replace(upper(v.model), '[^A-Z0-9]', '', 'g') as named
    from public.vehicle_catalog v where v.retired_at is null and v.merged_into_id is null
  ), ranked as (
    select c.*, case
        when c.code <> '' and c.code = s.head then 1
        when length(c.code) >= 4 and s.head is null and s.whole like c.code || '%' then 2
        -- No code in Roam's list: the same make, model and year is the best there is.
        when c.code = '' and s.make <> '' and s.model <> '' and p_year is not null and c.maker = s.make and c.named = s.model then 3
      end as rank,
      (s.make <> '' and c.maker = s.make) as same_make,
      (p_year is null or p_year between coalesce(c.production_start_year, p_year) - 1 and coalesce(c.production_end_year, 9999) + 1) as same_time
    from cars c cross join said s
  ), best as (
    select r.*, min(r.rank) over () as top, bool_or(r.same_make) over (partition by r.rank) as made, max(length(r.code)) over (partition by r.rank) as longest from ranked r where r.rank is not null
  )
  select b.id, b.make, b.model, b.production_start_year::int, b.production_end_year::int, b.engine_displacement_cc::int, coalesce(b.fuel_type, b.fuel), b.body_type, b.chassis_code, coalesce(b.catalog_trim, b.trim_series)
  from best b where b.rank = b.top and b.same_time and (b.same_make or not b.made) and (b.rank <> 2 or length(b.code) = b.longest)
  order by b.model, b.production_start_year, b.engine_displacement_cc, b.id limit 12
$$;

-- 4. Adding it: both scans must be this person's, not used, and from the last 24 hours. The same press sent twice adds it once.
create function explorer.add_vehicle(p_user uuid, p_key uuid, p_fitness uuid, p_registration uuid, p_car jsonb, p_catalog uuid, p_odometer numeric, p_nickname text, p_vehicle uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v explorer.user_vehicle; v_pending uuid; k text; v_ends date;
begin
  perform 1 from explorer.profile where user_id = p_user for update;
  select * into v from explorer.user_vehicle where user_id = p_user and sent_key = p_key;
  if found then return jsonb_build_object('id', v.id); end if;
  if p_vehicle is null and exists (select 1 from explorer.user_vehicle where user_id = p_user and removed_at is null) then return jsonb_build_object('refused', 'one'); end if;
  if p_vehicle is not null and not exists (select 1 from explorer.user_vehicle where id = p_vehicle and user_id = p_user and removed_at is null) then return jsonb_build_object('refused', 'missing'); end if;
  if (select count(*) from explorer.paper_read where user_id = p_user and used_at is null and created_at > now() - interval '24 hours'
      and ((id = p_fitness and paper = 'fitness') or (id = p_registration and paper = 'registration'))) <> 2 then return jsonb_build_object('refused', 'papers'); end if;
  if p_catalog is not null and not exists (select 1 from explorer.match_cars(p_car ->> 'chassis', p_car ->> 'make', p_car ->> 'model', (p_car ->> 'year')::int) m where m.id = p_catalog) then return jsonb_build_object('refused', 'car'); end if;
  if p_catalog is null then
    insert into explorer.pending_catalog_request (user_id, make, model, year, note) values (p_user, coalesce(nullif(p_car ->> 'make', ''), 'Unknown'), p_car ->> 'model', (p_car ->> 'year')::int, nullif(regexp_replace(coalesce(p_car ->> 'chassis', ''), '-[^-]*$', ''), '')) returning id into v_pending;
  end if;
  if p_vehicle is null then
    insert into explorer.user_vehicle (user_id, catalog_variant_id, pending_request_id, year, nickname, starting_odometer, make, model, plate, chassis, engine_number, color, fuel, fitness_scanned_at, registration_scanned_at, sent_key)
    values (p_user, p_catalog, v_pending, (p_car ->> 'year')::int, nullif(btrim(p_nickname), ''), p_odometer, p_car ->> 'make', p_car ->> 'model', p_car ->> 'plate', p_car ->> 'chassis', p_car ->> 'engine', p_car ->> 'color', p_car ->> 'fuel', now(), now(), p_key) returning * into v;
    insert into explorer.odometer_reading (user_id, vehicle_id, reading, source) values (p_user, v.id, p_odometer, 'start');
  else
    update explorer.user_vehicle set catalog_variant_id = coalesce(p_catalog, catalog_variant_id), pending_request_id = case when p_catalog is null and catalog_variant_id is null then v_pending else pending_request_id end, year = coalesce((p_car ->> 'year')::int, year), make = p_car ->> 'make', model = p_car ->> 'model',
      plate = p_car ->> 'plate', chassis = p_car ->> 'chassis', engine_number = p_car ->> 'engine', color = p_car ->> 'color', fuel = p_car ->> 'fuel', fitness_scanned_at = now(), registration_scanned_at = now(), sent_key = p_key where id = p_vehicle returning * into v;
  end if;
  foreach k in array array['fitness', 'registration'] loop
    v_ends := (p_car ->> (k || '_ends'))::date;
    if v_ends is not null then
      insert into explorer.reminder (user_id, vehicle_id, kind, due_on) values (p_user, v.id, k, v_ends)
      on conflict (vehicle_id, kind) where kind in ('fitness', 'registration', 'insurance') do update set due_on = excluded.due_on, told_day = null;
    end if;
  end loop;
  -- Used once, and the details are on the vehicle now.
  update explorer.paper_read set used_at = now(), fields = null where id in (p_fitness, p_registration);
  return jsonb_build_object('id', v.id);
exception when unique_violation then return jsonb_build_object('refused', 'one');
end $$;

-- 5. Papers: which days to remind, a name for other papers, and one row for each paper.
alter table explorer.reminder drop constraint reminder_kind_check;
alter table explorer.reminder add constraint reminder_kind_check check (kind in ('service', 'licence', 'registration', 'fitness', 'insurance', 'other'));
alter table explorer.reminder
  add column label text check (length(btrim(label)) between 1 and 40),
  add column remind_days integer[] not null default '{30,7,0}' check (cardinality(remind_days) <= 6 and 0 <= all (remind_days) and 90 >= all (remind_days)),
  add column told_day integer;
comment on column explorer.reminder.told_day is 'The last "days before" someone was told about. Empty again when the date changes.';
-- A licence is the person's, not the car's. The newest row of each paper stays.
delete from explorer.reminder r using explorer.reminder n where r.user_id = n.user_id and r.kind = n.kind and r.kind in ('fitness', 'registration', 'insurance', 'licence')
  and (r.kind = 'licence' or r.vehicle_id is not distinct from n.vehicle_id) and (r.created_at, r.id) < (n.created_at, n.id);
update explorer.reminder set vehicle_id = null where kind = 'licence' and vehicle_id is not null;
create unique index reminder_one_paper on explorer.reminder (vehicle_id, kind) where kind in ('fitness', 'registration', 'insurance');
create unique index reminder_one_licence on explorer.reminder (user_id) where kind = 'licence';
create index reminder_due on explorer.reminder (due_on) where due_on is not null and kind <> 'service';

-- Who to tell today. Each day before is told once; days that were missed are told together, once.
create function explorer.papers_to_tell(p_today date) returns table (user_id uuid, kind text, label text, due_on date, days integer)
language sql security definer set search_path = '' as $$
  with now_at as (
    select r.id, (select min(d) from unnest(r.remind_days) d where r.due_on - d <= p_today) as day from explorer.reminder r
    where r.kind <> 'service' and r.due_on between p_today - 7 and p_today + 90
  )
  update explorer.reminder r set told_day = n.day, notified_at = now() from now_at n
  where n.id = r.id and n.day is not null and (r.told_day is null or n.day < r.told_day)
  returning r.user_id, r.kind, r.label, r.due_on, r.due_on - p_today
$$;

-- 6. A service keeps what was done, what it cost, who did it and the receipt.
alter table explorer.service_log
  add column jobs text[] not null default '{}' check (cardinality(jobs) <= 12),
  add column name text check (length(name) <= 60),
  add column cost numeric(12, 2) check (cost >= 0),
  add column done_by text check (done_by in ('shop', 'me')),
  add column shop text check (length(shop) <= 80),
  add column receipt_path text,
  add column sent_key uuid;
update explorer.service_log set jobs = array[op_code] where op_code is not null;
create unique index service_log_sent_key on explorer.service_log (user_id, sent_key) where sent_key is not null;
create index service_log_vehicle on explorer.service_log (vehicle_id, done_on desc);
create index fuel_log_vehicle on explorer.fuel_log (vehicle_id, created_at desc);
create index odometer_reading_vehicle on explorer.odometer_reading (vehicle_id, recorded_at desc);
create index odometer_reading_from on explorer.odometer_reading (reference_id) where reference_id is not null;

-- Putting a fill right: the reading, the price per litre and the price people see all follow.
create function explorer.change_fuel(p_user uuid, p_id uuid, p_litres numeric, p_amount numeric, p_odometer numeric) returns text
language plpgsql security definer set search_path = '' as $$
begin
  update explorer.fuel_log f set litres = p_litres, amount = p_amount, price_per_litre = p_amount / p_litres, odometer = p_odometer
  where f.id = p_id and f.user_id = p_user and exists (select 1 from explorer.user_vehicle v where v.id = f.vehicle_id and v.removed_at is null);
  if not found then return 'missing'; end if;
  update explorer.odometer_reading set reading = p_odometer where reference_id = p_id and user_id = p_user and source = 'fuel';
  update places.plug_price_report set litres = p_litres, amount = p_amount where fuel_log_id = p_id;
  return 'ok';
end $$;
create function explorer.drop_fuel(p_user uuid, p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  delete from explorer.fuel_log f where f.id = p_id and f.user_id = p_user and exists (select 1 from explorer.user_vehicle v where v.id = f.vehicle_id and v.removed_at is null);
  if not found then return 'missing'; end if;
  delete from explorer.odometer_reading where reference_id = p_id and user_id = p_user and source = 'fuel';
  delete from places.plug_price_report where fuel_log_id = p_id;
  return 'ok';
end $$;

-- 7. An alert has a kind and opens the thing itself. News from Roam Plug is off until someone turns it on.
alter table explorer.notification add column kind text not null default 'news' check (kind in ('service', 'papers', 'reports', 'news')), add column link text check (length(link) <= 200);
create index notification_user on explorer.notification (user_id, created_at desc);
alter table explorer.profile
  add column alert_service boolean not null default true, add column alert_papers boolean not null default true,
  add column alert_reports boolean not null default true, add column alert_news boolean not null default false;

-- 8. Why something someone sent wasn't used. Staff write it in Dominion.
alter table explorer.place_report add column reason text check (length(reason) <= 200);
alter table explorer.fare_report add column reason text check (length(reason) <= 200);
alter table explorer.route_suggestion add column reason text check (length(reason) <= 200);
alter table places.place_change_proposal add column reason text check (length(reason) <= 200);

-- Everything someone sent, newest first. "waiting", "live" or "not_used".
create function explorer.my_reports(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with sent as (
    select 'place' as kind, p.id, p.name as title, null::text as what, p.place_type as type, r.created_at,
      case when p.status in ('verified', 'learnt') then 'live' when p.status = 'pending' then 'waiting' else 'not_used' end as state,
      (select x.reason from places.place_change_proposal x where x.place_id = p.id and x.status = 'rejected' order by x.decided_at desc nulls last limit 1) as reason,
      case when p.status = 'verified' then '/places/' || p.id end as link
    from explorer.pin_receipt r join places.place p on p.id = r.place_id where r.user_id = p_user
    union all
    select 'report', r.id::text, p.name, r.what, p.place_type, r.created_at, case r.status when 'pending' then 'waiting' when 'used' then 'live' else 'not_used' end, r.reason, '/places/' || p.id
    from explorer.place_report r join places.place p on p.id = r.place_id where r.user_id = p_user
    union all
    select 'fare', f.id::text, coalesce(case f.way when 'ab' then a.name || ' – ' || b.name else b.name || ' – ' || a.name end, 'Taxi route'), 'fare', 'taxi_stand', f.created_at, case f.status when 'pending' then 'waiting' when 'used' then 'live' else 'not_used' end, f.reason, null
    from explorer.fare_report f join places.route r on r.id = f.route_id left join geo.boundaries a on a.pcode = r.town_a left join geo.boundaries b on b.pcode = r.town_b where f.user_id = p_user
    union all
    select 'route', s.id::text, s.from_name || ' – ' || s.to_name, 'route', 'taxi_stand', s.created_at, case s.status when 'pending' then 'waiting' when 'used' then 'live' else 'not_used' end, s.reason, null
    from explorer.route_suggestion s where s.user_id = p_user
  )
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb) from (select * from sent order by created_at desc limit 200) t
$$;

-- 9. Removing a vehicle wipes what its papers said and stops its reminders. Its fuel and service history stays.
create function explorer.remove_vehicle(p_user uuid, p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update explorer.user_vehicle set removed_at = now(), plate = null, chassis = null, engine_number = null, sent_key = null where id = p_id and user_id = p_user and removed_at is null;
  if not found then return false; end if;
  delete from explorer.reminder where vehicle_id = p_id and user_id = p_user;
  return true;
end $$;

-- 10. The timers: scans are wiped after a day, and people are told about papers and service each morning.
create function explorer.clean_paper_reads() returns void
language sql security definer set search_path = '' as $$
  update explorer.paper_read set fields = null where fields is not null and created_at < now() - interval '24 hours';
  delete from explorer.paper_read where created_at < now() - interval '48 hours';
$$;
create function private.invoke_plug_daily_alerts() returns bigint
language plpgsql security definer set search_path = 'public', 'extensions', 'net', 'private' as $$
declare secret text; req_id bigint;
begin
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
alter function private.invoke_plug_daily_alerts() owner to postgres;
revoke all on function private.invoke_plug_daily_alerts() from public, anon, authenticated, service_role;
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then raise notice 'pg_cron missing; no Roam Plug timers'; return; end if;
  perform cron.unschedule(jobid) from cron.job where jobname in ('plug-paper-reads-clean', 'plug-daily-alerts');
  perform cron.schedule('plug-paper-reads-clean', '25 * * * *', 'select explorer.clean_paper_reads()');
  perform cron.schedule('plug-daily-alerts', '10 13 * * *', 'select private.invoke_plug_daily_alerts()'); -- 8:10 am in Jamaica
end $$;

-- 11. Closed to everyone but the server.
do $$
declare t text; f regprocedure;
begin
  foreach t in array array['explorer.paper_read', 'explorer.app_setting'] loop
    execute format('alter table %s enable row level security', t);
    execute format('revoke all on %s from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on %s to service_role', t);
  end loop;
  foreach f in array array['explorer.start_paper_read(uuid, text)', 'explorer.match_cars(text, text, text, integer)', 'explorer.add_vehicle(uuid, uuid, uuid, uuid, jsonb, uuid, numeric, text, uuid)', 'explorer.papers_to_tell(date)',
    'explorer.change_fuel(uuid, uuid, numeric, numeric, numeric)', 'explorer.drop_fuel(uuid, uuid)', 'explorer.my_reports(uuid)', 'explorer.remove_vehicle(uuid, uuid)', 'explorer.clean_paper_reads()']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';

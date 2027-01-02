-- Fleet packages, part 3: 30 free days, picking a package, and look only.
-- Plan: docs/plans/fleet-packages-by-line.md (rules 15 to 34, 44 to 48; sections 8 and 9).
-- Nothing starts by itself: "selling" is off, so new companies still get the staff package, and while packages are only watched nobody is ever look only.
-- Undo: turn "selling" off and the mode back to watch. The tables and columns can stay.
set local lock_timeout = '10s';
set constraints all immediate; -- nothing left waiting when the tables change

create temp table plan_before on commit drop as
select o.id, fleet.plan_have(o.id) as have, private.ai_month_limit('company', o.id::text, to_char(fleet.plan_today(), 'YYYY-MM')) as reads
from public.organizations o where o.product_line = 'fleet' and not o.is_external;

-- ── Tables ──────────────────────────────────────────────────────────────────────────────────────
alter table fleet.plan_settings add column selling boolean not null default false,
  add column trial_days integer not null default 30 check (trial_days between 1 and 90);

-- The plan they have now holds these. A move carries them over.
-- "starts_on" on a plan that waits is the day its price starts; its features follow the Monday rule.
alter table fleet.company_plans add column paid_by text not null default 'month' check (paid_by in ('month', 'year')),
  add column year_from date check (extract(day from year_from) = 1),
  add column year_to date,
  add column year_paid_minor bigint check (year_paid_minor >= 0),
  add column year_again boolean not null default false, -- they asked for another year after this one
  add column stops_on date, -- the last day, once the owner stops the plan
  add constraint company_plans_year_check check ((paid_by = 'year') = (year_from is not null) and (year_from is null) = (year_to is null) and (paid_by = 'year' or not year_again));

-- One for each company and one for each login, for ever. A company whose owner had one before has no days and no login here.
create table fleet.company_trials (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid unique references public.organizations (id) on delete set null,
  owner_login uuid unique,
  started_on date not null,
  ends_on date not null, -- the last free day
  picked_level text check (picked_level in ('starter', 'standard', 'complete')),
  picked_paid_by text check (picked_paid_by in ('month', 'year')),
  picked_terms jsonb, -- what was agreed for each service on the day it was picked
  picked_why text,
  picked_by text,
  picked_at timestamptz,
  ended_on date, -- the day they started to pay, or went to the staff or a custom package
  created_at timestamptz not null default now(),
  constraint company_trials_days_check check (ends_on >= started_on - 1),
  constraint company_trials_pick_check check (num_nulls(picked_level, picked_paid_by, picked_terms, picked_at) in (0, 4))
);

-- One row each time a company's standing changed.
create table fleet.company_standings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  standing text not null check (standing in ('trial', 'ok', 'choose_soon', 'look_only', 'staff')),
  why text check (why in ('pick', 'stopped')),
  from_on date not null,
  until date, -- the last day of it, when that is known
  to_on date,
  created_at timestamptz not null default now(),
  constraint company_standings_has_why_check check ((standing in ('choose_soon', 'look_only')) = (why is not null))
);
create unique index company_standings_one_open_key on fleet.company_standings (organization_id) where to_on is null;
create index company_standings_org_idx on fleet.company_standings (organization_id, created_at desc);

create table fleet.more_time (
  id uuid primary key default gen_random_uuid(),
  trial_id uuid not null references fleet.company_trials (id) on delete cascade,
  until date not null,
  why text not null check (btrim(why) <> ''),
  made_by_id uuid,
  made_by text not null,
  created_at timestamptz not null default now()
);
create index more_time_trial_idx on fleet.more_time (trial_id);

-- A reminder shows in the title bar from its day, until they pick.
create table fleet.bill_notices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  trial_id uuid not null references fleet.company_trials (id) on delete cascade,
  kind text not null check (kind in ('week_before', 'last_day', 'week_after')),
  made_on date not null,
  created_at timestamptz not null default now(),
  constraint bill_notices_once_key unique (trial_id, kind)
);
create index bill_notices_org_idx on fleet.bill_notices (organization_id);

alter table fleet.company_feature_copy add column standing jsonb;

create function fleet.plan_kept_for_good() returns trigger language plpgsql set search_path to '' as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if; -- goes with what it belongs to
  raise exception 'PLAN:locked' using detail = 'This is kept as it was. Add a new one instead.';
end $$;
create trigger more_time_kept before update or delete on fleet.more_time for each row execute function fleet.plan_kept_for_good();

do $$
declare t text;
begin
  foreach t in array array['company_trials', 'company_standings', 'more_time', 'bill_notices'] loop
    execute format('alter table fleet.%I enable row level security', t);
    execute format('revoke all on fleet.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on fleet.%I to service_role', t);
  end loop;
end $$;

-- ── Days ────────────────────────────────────────────────────────────────────────────────────────
create function fleet.plan_next_first(p_day date) returns date language sql immutable set search_path to '' as $$ select (date_trunc('month', p_day) + interval '1 month')::date $$;
create function fleet.plan_first_from(p_day date) returns date language sql immutable set search_path to '' as $$ select case when extract(day from p_day) = 1 then p_day else fleet.plan_next_first(p_day) end $$;
create function fleet.plan_year_end(p_from date) returns date language sql immutable set search_path to '' as $$ select (p_from + interval '1 year')::date - 1 $$;
-- A month's amount for the days left in it, that day included. Rounded down to a whole cent.
create function fleet.plan_part(p_minor bigint, p_from date) returns bigint language sql immutable set search_path to '' as $$
  select (p_minor * (fleet.plan_next_first(p_from) - p_from)) / (fleet.plan_next_first(p_from) - date_trunc('month', p_from)::date)
$$;

-- ── What was agreed, as one record for each service ─────────────────────────────────────────────
create function fleet.plan_agreed(p_plan uuid) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_object_agg(coalesce(l.service_line, 'all'), jsonb_build_object('version', l.version_id, 'package', k.id, 'name', k.name, 'charged', l.charged, 'price', l.price_minor, 'least', l.min_charge_minor, 'why', l.price_why, 'bands', l.bands, 'months', l.months_paid, 'reads', l.reads_per_driver, 'readsMin', l.reads_min))
  from fleet.company_plan_lines l join fleet.package_versions v on v.id = l.version_id join fleet.packages k on k.id = v.package_id where l.plan_id = p_plan
$$;
-- The live package of a level for each service, as it is sold today. Null when one isn't for sale.
create function fleet.plan_terms_of(p_lines text[], p_level text, p_unpriced boolean default false) returns jsonb language sql stable set search_path to '' as $$
  select case when count(*) = cardinality(p_lines) and count(*) > 0 and (p_unpriced or bool_and(v.price_minor is not null)) then
    jsonb_object_agg(k.service_line, jsonb_build_object('version', v.id, 'package', k.id, 'name', k.name, 'charged', v.charged, 'price', v.price_minor, 'least', v.min_charge_minor, 'why', null, 'bands', v.bands, 'months', v.months_paid, 'reads', v.reads_per_driver, 'readsMin', v.reads_min)) end
  from fleet.packages k join fleet.package_versions v on v.id = k.current_version_id where k.state = 'live' and k.level = p_level and k.service_line = any (p_lines)
$$;
create function fleet.plan_add_agreed(p_plan uuid, p_terms jsonb) returns void language sql set search_path to '' as $$
  insert into fleet.company_plan_lines (plan_id, service_line, version_id, charged, price_minor, min_charge_minor, price_why, bands, months_paid, reads_per_driver, reads_min)
  select p_plan, nullif(t.key, 'all'), (t.value ->> 'version')::uuid, t.value ->> 'charged', (t.value ->> 'price')::bigint, (t.value ->> 'least')::bigint, t.value ->> 'why', t.value -> 'bands', (t.value ->> 'months')::integer, (t.value ->> 'reads')::integer, (t.value ->> 'readsMin')::integer
  from jsonb_each(p_terms) t
$$;
create function fleet.plan_terms_as_if(p_terms jsonb) returns jsonb language sql immutable set search_path to '' as $$
  select jsonb_build_object('versions', jsonb_agg(t.value -> 'version')) || case when p_terms ? 'all' then '{}'::jsonb else jsonb_build_object('lines', jsonb_agg(t.key)) end from jsonb_each(p_terms) t
$$;

-- ── The sum, for a plan they have or one they may pick ──────────────────────────────────────────
create function fleet.plan_sum_of(p_org uuid, p_terms jsonb, p_count uuid) returns jsonb language sql stable set search_path to '' as $$
  with line as (
    select t.key as id, nullif(t.key, 'all') as service_line, t.value ->> 'charged' as charged, (t.value ->> 'price')::bigint as price_minor, (t.value ->> 'least')::bigint as min_charge_minor, t.value -> 'bands' as bands, t.value ->> 'package' as package_id, t.value ->> 'name' as name from jsonb_each(p_terms) t
  ), plan as (select coalesce(array_agg(l.service_line order by l.service_line = 'rideshare' desc) filter (where l.service_line is not null), '{}') as lines from line l),
  there as (
    select c.vehicle_id, c.service_lines from fleet.company_count_vehicles c where c.count_id = p_count
    union all select f.vehicle_id, f.service_lines from fleet.plan_in_fleet(p_org, fleet.plan_today()) f where p_count is null
  ), pays as (
    select t.vehicle_id, x.id, x.service_line, x.charged, x.price_minor, x.bands from plan, there t cross join lateral (
      select line.* from line where line.service_line is null or line.service_line = any (fleet.plan_vehicle_lines(t.service_lines, plan.lines))
      order by line.price_minor desc nulls first, line.service_line = 'rideshare' desc limit 1) x
  ), placed as (select p.*, row_number() over (order by p.price_minor desc nulls first, p.vehicle_id) as n from pays p where p.charged = 'vehicle'),
  priced as (select p.id, p.service_line, p.price_minor, fleet.plan_less(p.price_minor, p.bands, p.n) as minor from placed p),
  steps as (select p.id, p.service_line, p.minor as each_minor, count(*) as vehicles, sum(p.minor) as minor from priced p group by p.id, p.service_line, p.minor),
  total as (select (select coalesce(sum(s.minor), 0) from steps s) + (select coalesce(sum(l.price_minor), 0) from line l where l.charged = 'flat') as minor, (select coalesce(max(l.min_charge_minor), 0) from line l) as least, (select bool_or(l.price_minor is null) from line l) as unpriced)
  select jsonb_build_object('vehicles', (select count(*) from there), 'vehiclesMinor', case when t.unpriced then null else t.minor end, 'minMinor', t.least, 'packageMinor', case when t.unpriced then null else greatest(t.minor, t.least) end,
    'lines', (select jsonb_agg(jsonb_build_object('serviceLine', l.service_line, 'packageId', l.package_id, 'name', l.name, 'charged', l.charged, 'priceMinor', l.price_minor, 'vehicles', (select count(*) from pays p where p.id = l.id)) order by l.service_line = 'rideshare' desc) from line l),
    'steps', (select coalesce(jsonb_agg(jsonb_build_object('serviceLine', s.service_line, 'vehicles', s.vehicles, 'eachMinor', s.each_minor, 'minor', s.minor) order by s.each_minor desc, s.service_line), '[]') from steps s where s.each_minor is not null))
  from total t
$$;
create or replace function fleet.plan_package_sum(p_plan uuid, p_count uuid) returns jsonb language sql stable set search_path to '' as $$
  select fleet.plan_sum_of(p.organization_id, fleet.plan_agreed(p.id), p_count) from fleet.company_plans p where p.id = p_plan
$$;

-- This month's newest count: the 1st, or the day they started. Someone who isn't paying yet sees what it comes to for the vehicles there now.
create function fleet.plan_count_of(p_org uuid) returns uuid language sql stable set search_path to '' as $$
  select c.id from fleet.company_counts c where c.organization_id = p_org and c.counted_for between date_trunc('month', fleet.plan_today())::date and fleet.plan_today()
    and not exists (select 1 from fleet.company_standings s where s.organization_id = p_org and s.to_on is null and s.standing in ('trial', 'choose_soon', 'look_only'))
  order by c.counted_for desc limit 1
$$;
create function fleet.plan_count_again(p_org uuid, p_day date) returns void language plpgsql set search_path to '' as $$
begin
  delete from fleet.company_counts where organization_id = p_org and counted_for = p_day;
  perform fleet.plan_count(p_org, p_day);
end $$;

create function fleet.plan_total_of(p_org uuid, p_terms jsonb) returns jsonb language plpgsql stable set search_path to '' as $$
declare c fleet.company_plans; n fleet.company_counts; v_sum jsonb; v_cars integer; v_tracked integer; v_cards integer; v_lines jsonb; v_later jsonb; v_extras bigint; v_unpriced integer; v_base bigint;
begin
  -- More photo reads go with the company, whatever plan is added up.
  select * into c from fleet.company_plans where organization_id = p_org and state = 'current';
  select * into n from fleet.company_counts where id = fleet.plan_count_of(p_org);
  v_sum := fleet.plan_sum_of(p_org, p_terms, n.id);
  v_cars := (v_sum ->> 'vehicles')::integer; v_base := (v_sum ->> 'packageMinor')::bigint;
  if n.id is null then
    v_tracked := (select count(*) from fleet.plan_in_fleet(p_org, fleet.plan_today()) f where f.tracked); v_cards := fleet.plan_cards_now(p_org);
  else v_tracked := n.tracked_cars; v_cards := n.cards; end if;
  select coalesce(jsonb_agg(jsonb_build_object('key', r.feature_key, 'name', f.name, 'priceMinor', r.price_minor, 'chargedBy', f.charged_by, 'count', q.n, 'totalMinor', r.price_minor * q.n) order by f.sort) filter (where not h.already), '[]'),
    coalesce(jsonb_agg(jsonb_build_object('key', r.feature_key, 'name', f.name, 'priceMinor', r.price_minor, 'chargedBy', f.charged_by, 'count', q.n, 'totalMinor', r.price_minor * q.n) order by f.sort) filter (where h.already), '[]'),
    coalesce(sum(r.price_minor * q.n) filter (where not h.already), 0), count(*) filter (where r.price_minor is null and not h.already)
  into v_lines, v_later, v_extras, v_unpriced
  from fleet.company_plan_features r join fleet.product_features f on f.key = r.feature_key
  cross join lateral (select case f.charged_by when 'car' then v_cars when 'tracked_car' then v_tracked when 'card' then v_cards else 1 end as n) q
  cross join lateral (select exists (select 1 from jsonb_each(p_terms) t join fleet.package_version_features x on x.version_id = (t.value ->> 'version')::uuid where x.feature_key = r.feature_key) as already) h
  where r.organization_id = p_org and r.ended_at is null and r.kind = 'extra';
  return v_sum || jsonb_build_object('cars', v_cars, 'trackedCars', v_tracked, 'cards', v_cards, 'countedOn', n.counted_for, 'extras', v_lines, 'later', v_later, 'unpriced', v_unpriced,
    'readsMinor', case when c.extra_reads > 0 then c.extra_reads_price_minor end,
    'totalMinor', case when v_base is null then null else v_base + v_extras + case when c.extra_reads > 0 then coalesce(c.extra_reads_price_minor, 0) else 0 end end);
end $$;
create or replace function fleet.plan_total(p_org uuid, p_plan uuid default null) returns jsonb language sql stable set search_path to '' as $$
  select fleet.plan_total_of(p_org, fleet.plan_agreed(p.id)) from fleet.company_plans p where p.organization_id = p_org and case when p_plan is null then p.state = 'current' else p.id = p_plan end
$$;
-- The plan whose price counts on a day. A smaller package costs less from its own day, even while its features still wait for a week to close.
create function fleet.plan_paying(p_org uuid, p_day date) returns uuid language sql stable set search_path to '' as $$
  select coalesce((select w.id from fleet.company_plans w where w.organization_id = p_org and w.state = 'waiting' and w.starts_on <= p_day and w.level <> 'custom'),
    (select c.id from fleet.company_plans c where c.organization_id = p_org and c.state = 'current'))
$$;

-- ── Standing ────────────────────────────────────────────────────────────────────────────────────
create function fleet.plan_level_rank(p_level text) returns integer language sql immutable set search_path to '' as $$ select array_position(array['starter', 'standard', 'complete'], p_level) $$;
create function fleet.plan_trial(p_org uuid) returns fleet.company_trials language sql stable set search_path to '' as $$ select t.* from fleet.company_trials t where t.organization_id = p_org and t.ended_on is null $$;
-- 14 days after the trial nothing is locked. Roam can give longer; the later day wins.
create function fleet.plan_trial_until(t fleet.company_trials) returns date language sql stable set search_path to '' as $$
  select greatest(t.ends_on + 14, (select max(m.until) from fleet.more_time m where m.trial_id = t.id))
$$;
create function fleet.plan_stand_now(p_org uuid, p_today date) returns jsonb language plpgsql stable set search_path to '' as $$
declare c fleet.company_plans; t fleet.company_trials; v_until date; v_mode text := (select s.mode from fleet.plan_settings s);
begin
  select * into c from fleet.company_plans where organization_id = p_org and state = 'current';
  if c.id is null then return null; end if;
  if c.level = 'staff' then return '{"is": "staff"}'; end if;
  -- Stopped, unless Roam has a package waiting for them since: then that one starts by itself.
  if c.stops_on < p_today and exists (select 1 from fleet.company_plans w where w.organization_id = p_org and w.state = 'waiting' and w.level in ('custom', 'staff')) then return '{"is": "ok"}'; end if;
  if c.stops_on < p_today then return jsonb_build_object('is', case v_mode when 'on' then 'look_only' else 'choose_soon' end, 'why', 'stopped'); end if;
  t := fleet.plan_trial(p_org);
  if t.id is null then return jsonb_build_object('is', 'ok', 'until', c.stops_on); end if;
  if p_today <= t.ends_on then return jsonb_build_object('is', 'trial', 'until', t.ends_on); end if;
  -- Picked, or a custom package has its day: it starts by itself.
  if t.picked_level is not null or exists (select 1 from fleet.company_plans w where w.organization_id = p_org and w.state = 'waiting' and w.level = 'custom') then return '{"is": "ok"}'; end if;
  v_until := fleet.plan_trial_until(t);
  if p_today <= v_until then return jsonb_build_object('is', 'choose_soon', 'why', 'pick', 'until', v_until); end if;
  return jsonb_build_object('is', case v_mode when 'on' then 'look_only' else 'choose_soon' end, 'why', 'pick');
end $$;
create function fleet.plan_standing_of(p_org uuid) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('is', s.standing, 'why', s.why, 'from', s.from_on, 'until', s.until) from fleet.company_standings s where s.organization_id = p_org and s.to_on is null
$$;
-- Every step that touches a plan, a trial or more time ends with this. If one is missed, look only starts later, never sooner.
create function fleet.plan_stand(p_org uuid, p_today date default null) returns text language plpgsql set search_path to '' as $$
declare v_today date := coalesce(p_today, fleet.plan_today()); v jsonb := fleet.plan_stand_now(p_org, v_today); s fleet.company_standings;
begin
  if v is null then return null; end if;
  select * into s from fleet.company_standings where organization_id = p_org and to_on is null for update;
  if s.id is null or (s.standing, s.why) is distinct from (v ->> 'is', v ->> 'why') then
    update fleet.company_standings set to_on = greatest(v_today, from_on) where id = s.id;
    insert into fleet.company_standings (organization_id, standing, why, from_on, until) values (p_org, v ->> 'is', v ->> 'why', v_today, (v ->> 'until')::date);
  elsif s.until is distinct from (v ->> 'until')::date then
    update fleet.company_standings set until = (v ->> 'until')::date where id = s.id;
  else
    return s.standing;
  end if;
  update fleet.company_feature_copy set standing = fleet.plan_standing_of(p_org) where organization_id = p_org;
  return v ->> 'is';
end $$;
create function fleet.plan_stand_all() returns void language plpgsql set search_path to '' as $$
begin perform fleet.plan_stand(c.organization_id) from fleet.company_plans c where c.state = 'current'; end $$;

create or replace function fleet.plan_write_copy(p_org uuid) returns void language plpgsql security definer set search_path to '' as $$
declare v jsonb; v_old jsonb; w record;
begin
  select jsonb_object_agg(f.key, jsonb_build_object('state', f.state, 'why', f.why, 'paused', f.paused)) into v from fleet.plan_features(p_org) f;
  select c.states into v_old from fleet.company_feature_copy c where c.organization_id = p_org;
  if v is null then
    delete from fleet.company_feature_copy c where c.organization_id = p_org;
  else
    insert into fleet.company_feature_copy (organization_id, states, standing) values (p_org, v, fleet.plan_standing_of(p_org))
    on conflict (organization_id) do update set states = excluded.states, standing = excluded.standing, worked_out_at = now();
  end if;
  -- A week's steps follow the package, so the open weeks are worked out again when one of these three comes or goes.
  if exists (select 1 from unnest(array['fuel', 'tolls', 'driver_pay']) k where v_old is not null and (v_old -> k ->> 'state') is distinct from (v -> k ->> 'state')) then
    for w in select r.service_line, r.week_key from recon.week_runs r where r.organization_id = p_org::text and r.state <> 'closed' order by r.week_key desc limit 26 loop
      perform public.recon_enqueue_week_desk(p_org::text, w.service_line, w.week_key, 0);
    end loop;
  end if;
end $$;
create or replace function public.svc_plan_state(p_org uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('mode', (select s.mode from fleet.plan_settings s), 'standing', fleet.plan_standing_of(p_org),
    'states', (select jsonb_object_agg(f.key, jsonb_build_object('state', f.state, 'why', f.why, 'paused', f.paused)) from fleet.plan_features(p_org) f))
$$;
create or replace function public.svc_plan_copy(p_org uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('mode', (select s.mode from fleet.plan_settings s), 'states', c.states, 'standing', c.standing) from fleet.company_feature_copy c where c.organization_id = p_org
$$;
-- "30 days free" on the sign-up page, only while packages are for sale.
create function public.svc_plan_selling() returns jsonb language sql stable security definer set search_path to '' as $$ select jsonb_build_object('selling', s.selling, 'days', s.trial_days) from fleet.plan_settings s $$;

-- ── Weeks that began before look only ───────────────────────────────────────────────────────────
create function fleet.plan_last_weeks(p_org uuid) returns setof date language sql stable set search_path to '' as $$
  with me as (select s.from_on from fleet.company_standings s where s.organization_id = p_org and s.to_on is null and s.standing = 'look_only')
  select w.week from me, fleet.plan_old_weeks(p_org, me.from_on) w where w.kind in ('open', 'company_owes')
  union select r.week_key from me join recon.week_runs r on r.organization_id = p_org::text and r.week_key < me.from_on and r.state <> 'closed'
$$;
-- "2027-01-05", or a moment: the day it was in Jamaica. Anything else is no day.
create function fleet.plan_day(p_text text) returns date language plpgsql stable set search_path to '' as $$
begin
  if p_text ~ '^\d{4}-\d{2}-\d{2}$' then return p_text::date; end if;
  if p_text ~ '^\d{4}-\d{2}-\d{2}[T ]' then return case when p_text ~ '(Z|[+-]\d{2}(:?\d{2})?)$' then (p_text::timestamptz at time zone 'America/Jamaica')::date else left(p_text, 10)::date end; end if;
  return null;
exception when others then return null;
end $$;
-- The days a record belongs to. Null = no such record in this company.
create function fleet.plan_record_days(p_org uuid, p_kind text, p_id text) returns date[] language plpgsql stable set search_path to '' as $$
declare o text := p_org::text; v date[]; v_id uuid;
begin
  if p_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v_id := p_id::uuid; end if;
  case p_kind
    when 'trip' then select array_agg(t.date) into v from fleet.trips t where t.id = p_id and t.organization_id = o;
    when 'fuel_entry' then select array_agg(t.date) into v from fleet.fuel_entries t where t.id = p_id and t.organization_id = o;
    -- Only fuel and toll money: another expense isn't part of finishing a week.
    when 'money' then select array_agg(t.date) into v from fleet.transactions t where t.id = p_id and t.organization_id = o and (t.category ilike 'fuel%' or t.category ilike 'toll%');
    when 'split' then select array_agg(t.date) into v from fleet.transactions t where t.organization_id = o and p_id <> '' and coalesce(t.payload_json -> 'metadata' ->> 'fillGroupId', t.payload_json ->> 'fillGroupId') = p_id;
    when 'batch' then select coalesce(t.week_keys, array_remove(array[coalesce(t.data_start, t.period_start), t.data_end], null)) into v from fleet.import_batches t where t.id = p_id and t.organization_id = o;
    when 'import' then select array_agg(t.week_key) into v from recon.import_staging t where t.id = v_id and t.organization_id = o;
    when 'approval' then select array_agg(r.week_key) into v from recon.run_events e join recon.week_runs r on r.id = e.run_id where e.id::text = p_id and r.organization_id = o;
    when 'fuel_week' then select array_agg(t.week_start) into v from public.fuel_reconciliation_period t where t.id = p_id and t.org_id = p_org;
    when 'pay' then select array_agg(t.period_anchor) into v from ledger.settlement_movements t where t.organization_id = p_org and (t.id = v_id or (v_id is null and t.source_transaction_id = p_id));
    when 'pay_source' then select array_agg(t.period_anchor) into v from ledger.settlement_movements t where t.organization_id = p_org and t.source_transaction_id = p_id;
    when 'statement' then select array_agg(t.week_key) into v from ledger.week_statements t where t.id = v_id and t.organization_id = p_org;
    when 'driver_payment' then select array_agg(x.week_start) into v from fleet.driver_payments t join fleet.driver_payment_parts x on x.payment_id = t.id where t.id = v_id and t.organization_id = p_org;
    when 'payment_notice' then select array_agg(fleet.plan_day(coalesce(w ->> 'week', w ->> 'weekStart', w #>> '{}'))) into v from fleet.driver_payment_notices t cross join lateral jsonb_array_elements(t.weeks) w where t.id = v_id and t.organization_id = p_org;
    when 'kept_work' then select array_agg((t.captured_at at time zone 'America/Jamaica')::date) into v from fleet.driver_work_review t where t.id = v_id and t.organization_id = o;
    when 'charge' then select array_agg(t.week_key) into v from toll.charges t where t.id = v_id and t.organization_id = p_org;
    when 'payback' then select array_agg(t.week_key) into v from toll.paybacks t where t.id = v_id and t.organization_id = p_org;
    when 'dispute' then select array_remove(array[t.charge_week_key, t.posted_in_week_key], null) into v from toll.disputes t where t.id = v_id and t.organization_id = p_org;
    when 'suggestion' then select array_agg(w.week_key) into v from toll.suggestions t cross join lateral (select c.week_key from toll.charges c where c.id = t.charge_id union select b.week_key from toll.paybacks b where b.id = t.payback_id union select d.charge_week_key from toll.disputes d where d.id = t.dispute_id) w where t.id = v_id and t.organization_id = p_org;
    else return null;
  end case;
  return nullif(v, '{}');
end $$;
-- Does everything this change names belong to those weeks? p_named: days, records (kind, id, and "maybe" when it can be a new one). Nothing named = no.
create function fleet.plan_only_last_weeks(p_org uuid, p_named jsonb) returns boolean language plpgsql stable set search_path to '' as $$
declare v_days date[] := '{}'; v date[]; r jsonb; d text;
begin
  for d in select jsonb_array_elements_text(coalesce(p_named -> 'days', '[]')) loop
    if fleet.plan_day(d) is null then return false; end if;
    v_days := v_days || fleet.plan_day(d);
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_named -> 'records', '[]')) loop
    v := fleet.plan_record_days(p_org, r ->> 'kind', r ->> 'id');
    if v is null or array_position(v, null) is not null then
      if v is null and coalesce((r ->> 'maybe')::boolean, false) then continue; end if;
      return false;
    end if;
    v_days := v_days || v;
  end loop;
  return v_days <> '{}' and not exists (select 1 from unnest(v_days) x where date_trunc('week', x)::date not in (select fleet.plan_last_weeks(p_org)));
end $$;
create function public.svc_plan_last_weeks(p_org uuid, p_named jsonb) returns boolean language sql stable security definer set search_path to '' as $$ select fleet.plan_only_last_weeks(p_org, p_named) $$;

-- The browser sends toll work straight to the database, so the same question is asked here.
create function fleet.plan_toll_names(p_org uuid, p_intent text, p_body jsonb, p_deep integer default 0) returns jsonb language plpgsql stable set search_path to '' as $$
declare v_days jsonb := '[]'; v_records jsonb := '[]'; k text; q record; v jsonb;
begin
  if p_deep > 3 or p_body is null then return '{}'; end if;
  if p_intent in ('approve_request', 'reject_request', 'withdraw_request') then
    select a.intent, a.body into q from toll.approval_requests a where a.id::text = p_body ->> 'request_id' and a.organization_id = p_org;
    return case when found then fleet.plan_toll_names(p_org, q.intent, q.body, p_deep + 1) else '{}' end;
  elsif p_intent = 'request_approval' then return fleet.plan_toll_names(p_org, p_body ->> 'intent', p_body -> 'body', p_deep + 1);
  elsif p_intent in ('change_toll_settings', 'approve_settings_seed') then return '{}';
  end if;
  foreach k in array array['week_key', 'from_week', 'to_week', 'occurred_at', 'paid_on'] loop
    if nullif(p_body ->> k, '') is not null then v_days := v_days || to_jsonb(p_body ->> k); end if;
  end loop;
  for q in select * from (values ('charge_id', 'charge'), ('other_charge_id', 'charge'), ('payback_id', 'payback'), ('carried_fact_id', 'payback'), ('dispute_id', 'dispute'), ('suggestion_id', 'suggestion')) x (k, kind) loop
    if nullif(p_body ->> q.k, '') is not null then v_records := v_records || jsonb_build_object('kind', q.kind, 'id', p_body ->> q.k); end if;
  end loop;
  if nullif(p_body ->> 'decision_id', '') is not null then
    select d.intent, d.targets into q from toll.decisions d where d.id::text = p_body ->> 'decision_id' and d.organization_id = p_org;
    if not found then return '{}'; end if;
    v := fleet.plan_toll_names(p_org, q.intent, q.targets, p_deep + 1);
    if v = '{}' then return v; end if;
    v_days := v_days || (v -> 'days'); v_records := v_records || (v -> 'records');
  end if;
  if jsonb_typeof(p_body -> 'rows') = 'array' then
    if exists (select 1 from jsonb_array_elements(p_body -> 'rows') r where coalesce(r ->> 'occurred_at', r ->> 'paid_on', r ->> 'topped_up_on', r ->> 'request_at', r ->> 'pickup_at', r ->> 'dropoff_at') is null) then return '{}'; end if;
    v_days := v_days || coalesce((select jsonb_agg(distinct coalesce(r ->> 'occurred_at', r ->> 'paid_on', r ->> 'topped_up_on', r ->> 'request_at', r ->> 'pickup_at', r ->> 'dropoff_at')) from jsonb_array_elements(p_body -> 'rows') r), '[]');
  end if;
  return jsonb_build_object('days', v_days, 'records', v_records);
end $$;
create function fleet.plan_looks_only(p_org uuid) returns boolean language sql stable set search_path to '' as $$
  select (select s.mode from fleet.plan_settings s) = 'on' and exists (select 1 from fleet.company_standings s where s.organization_id = p_org and s.to_on is null and s.standing = 'look_only')
$$;
create or replace function fleet.plan_door(p_feature text, p_change boolean) returns boolean language plpgsql stable security definer set search_path to '' as $$
declare v_org uuid := toll_read.current_company(); v_state text;
begin
  if v_org is null or (select s.mode from fleet.plan_settings s) <> 'on' then return true; end if;
  if p_change and fleet.plan_looks_only(v_org) then raise exception using message = 'LOOK_ONLY', detail = jsonb_build_object('feature', p_feature)::text, errcode = 'P0001'; end if;
  select f.state into v_state from fleet.plan_features(v_org) f where f.key = p_feature;
  if not found or v_state = 'on' or (v_state = 'view' and not p_change) then return true; end if;
  raise exception using message = case when v_state = 'view' then 'VIEW_ONLY' else 'NOT_IN_PLAN' end, detail = jsonb_build_object('feature', p_feature)::text, errcode = 'P0001';
end $$;
create function fleet.toll_door(p_intent text, p_body jsonb) returns boolean language plpgsql stable security definer set search_path to '' as $$
declare v_org uuid := toll_read.current_company(); v_state text;
begin
  if v_org is null or not fleet.plan_looks_only(v_org) then return fleet.plan_door('tolls', true); end if;
  select f.state into v_state from fleet.plan_features(v_org) f where f.key = 'tolls';
  if v_state is distinct from 'on' then raise exception using message = case when v_state = 'view' then 'VIEW_ONLY' else 'NOT_IN_PLAN' end, detail = '{"feature": "tolls"}', errcode = 'P0001'; end if;
  if not fleet.plan_only_last_weeks(v_org, fleet.plan_toll_names(v_org, p_intent, p_body)) then raise exception using message = 'LOOK_ONLY', detail = '{"feature": "tolls"}', errcode = 'P0001'; end if;
  return true;
end $$;
revoke all on function fleet.toll_door(text, jsonb) from public, anon;
grant execute on function fleet.toll_door(text, jsonb) to authenticated, service_role;
create or replace function public.toll_v2_command(p_intent text, p_body jsonb) returns jsonb language sql set search_path to '' as $$ select case when fleet.toll_door(p_intent, p_body) then toll_write.command(p_intent, p_body) end; $$;

-- ── Automatic work ──────────────────────────────────────────────────────────────────────────────
-- Look only: it stops, except what keeps money right and clears private photos, and the weekly work for the weeks still to finish.
create function fleet.plan_rests(p_org uuid, p_feature text, p_automatic boolean) returns boolean language sql stable set search_path to '' as $$
  select fleet.plan_looks_only(p_org) and p_feature not in ('rental', 'inventory')
    and not (not p_automatic and p_feature in ('fuel', 'tolls', 'driver_pay') and exists (select 1 from fleet.plan_last_weeks(p_org)))
$$;
create or replace function fleet.plan_job_on(p_org uuid, p_feature text) returns boolean language sql stable set search_path to '' as $$
  select ((select s.mode from fleet.plan_settings s) = 'watch' or fleet.plan_on(p_org, p_feature)) and not fleet.plan_rests(p_org, p_feature, false)
    and not exists (select 1 from fleet.product_features f join fleet.product_features me on me.key = p_feature where f.key in (me.key, me.part_of) and f.paused_at is not null)
$$;
create or replace function fleet.plan_skips(p_feature text, p_automatic boolean default false) returns text[] language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(c.organization_id::text), '{}') from fleet.company_feature_copy c
  where ((select s.mode from fleet.plan_settings s) = 'on' and c.states -> p_feature ->> 'state' is distinct from 'on')
    or (p_automatic and coalesce((c.states -> p_feature ->> 'paused')::boolean, false))
    or (c.standing ->> 'is' = 'look_only' and fleet.plan_rests(c.organization_id, p_feature, p_automatic))
$$;

-- ── Plans: carried over, moved ──────────────────────────────────────────────────────────────────
create or replace function fleet.plan_next(p_from uuid, p_level text, p_why text, p_by text) returns uuid language sql set search_path to '' as $$
  insert into fleet.company_plans (organization_id, level, state, extra_reads, extra_reads_price_minor, keep_free, why, made_by)
  select organization_id, p_level, 'waiting', extra_reads, extra_reads_price_minor, keep_free, p_why, p_by from fleet.company_plans where id = p_from returning id
$$;
create or replace function fleet.plan_make_happen(p_change uuid) returns void language plpgsql set search_path to '' as $$
declare c fleet.company_feature_changes; v_old fleet.company_plans; v_new fleet.company_plans; v_lines text[]; v_pays boolean;
begin
  select * into c from fleet.company_feature_changes where id = p_change and state = 'waiting' for update;
  if c.id is null then return; end if;
  if c.kind = 'package' then
    select * into v_old from fleet.company_plans where organization_id = c.organization_id and state = 'current' for update;
    update fleet.company_plans set state = 'ended', ended_at = now(), row_version = row_version + 1 where id = v_old.id;
    -- What goes with the company, not with the package. The staff package and a custom one have no year and no last day.
    select fleet.plan_is_line_level(n.level) into v_pays from fleet.company_plans n where n.id = c.plan_id;
    update fleet.company_plans set state = 'current', starts_at = now(), extra_reads = v_old.extra_reads, extra_reads_price_minor = v_old.extra_reads_price_minor, keep_free = v_old.keep_free, row_version = row_version + 1,
      paid_by = case when v_pays then v_old.paid_by else 'month' end, year_from = case when v_pays then v_old.year_from end, year_to = case when v_pays then v_old.year_to end, year_paid_minor = case when v_pays then v_old.year_paid_minor end, year_again = v_pays and v_old.year_again, stops_on = case when v_pays then v_old.stops_on end
    where id = c.plan_id returning * into v_new;
    if not v_pays then update fleet.company_trials set ended_on = fleet.plan_today() where organization_id = c.organization_id and ended_on is null; end if;
    -- The company's list of services changes in the same step as its packages.
    v_lines := fleet.plan_lines_in(v_new.id);
    if v_pays then
      update public.organizations o set service_lines = v_lines, business_type = fleet.plan_business_type(v_lines) where o.id = c.organization_id and not fleet.plan_same(o.service_lines, v_lines);
    end if;
    perform fleet.plan_drop_paid_twice(c.organization_id);
  elsif c.kind = 'turn_off' then
    update fleet.company_plan_features set ended_at = now(), row_version = row_version + 1 where organization_id = c.organization_id and feature_key = c.feature_key and ended_at is null;
    insert into fleet.company_plan_features (organization_id, feature_key, kind, why, made_by) values (c.organization_id, c.feature_key, 'off', c.why, c.made_by);
  elsif c.kind in ('free_ends', 'remove') then
    update fleet.company_plan_features set ended_at = now(), row_version = row_version + 1 where id = c.plan_feature_id and ended_at is null;
  end if; -- take_away: the feature itself is marked; this row was only holding it
  update fleet.company_feature_changes set state = 'done', done_at = now() where id = c.id;
end $$;

-- The same as before, with the day a lower price starts.
drop function fleet.plan_move_lines(uuid, uuid, text, text[], text, text);
create function fleet.plan_move_lines(p_org uuid, p_from uuid, p_level text, p_lines text[], p_why text, p_by text, p_starts date default null) returns uuid language plpgsql set search_path to '' as $$
declare v_plan uuid; v_line text; k fleet.packages;
begin
  perform fleet.plan_drop_move(p_org);
  v_plan := fleet.plan_next(p_from, p_level, p_why, p_by);
  update fleet.company_plans set starts_on = p_starts where id = v_plan;
  perform fleet.plan_copy_lines(p_from, v_plan, p_lines);
  foreach v_line in array fleet.plan_minus(p_lines, fleet.plan_lines_in(p_from)) loop
    select * into k from fleet.packages x where x.service_line = v_line and x.level = p_level and x.state = 'live';
    if k.id is null then perform fleet.plan_stop('state', fleet.plan_line_name(v_line) || ' ' || initcap(p_level) || ' isn''t live yet.'); end if;
    perform fleet.plan_add_line(v_plan, v_line, k.current_version_id);
  end loop;
  return fleet.plan_lose(p_org, 'package', null, v_plan, null, p_why, p_by);
end $$;
drop function fleet.plan_set_lines(uuid, text[], jsonb, text, text);
create function fleet.plan_set_lines(p_org uuid, p_lines text[], p_modules jsonb, p_why text, p_by text, p_starts date default null) returns uuid language plpgsql set search_path to '' as $$
declare cur fleet.company_plans; v_lines text[]; v_old text[] := fleet.plan_company_lines(p_org); v_from uuid; v_say text; v_move fleet.company_plans;
begin
  select array_agg(x order by array_position(array['rideshare', 'rush_delivery', 'rental'], x)) into v_lines from (select distinct unnest(p_lines)) q (x);
  if v_lines is null or not (v_lines <@ array['rideshare', 'rush_delivery', 'rental']) then perform fleet.plan_stop('wrong', 'Pick at least one service.'); end if;
  select * into cur from fleet.company_plans where organization_id = p_org and state = 'current' for update;
  if not coalesce(fleet.plan_is_line_level(cur.level), false) then
    update public.organizations set service_lines = v_lines, business_type = fleet.plan_business_type(v_lines), enabled_modules = coalesce(p_modules, enabled_modules) where id = p_org;
    if not found then perform fleet.plan_stop('gone', 'We couldn''t find that company.'); end if;
    -- A move to packages for each service is waiting: it has to be for the services they have now, or its day would put the old ones back.
    select * into v_move from fleet.company_plans where organization_id = p_org and state = 'waiting';
    if fleet.plan_is_line_level(v_move.level) and not fleet.plan_same(v_lines, fleet.plan_lines_in(v_move.id)) then
      if not (v_lines <@ array['rideshare', 'rental']) then perform fleet.plan_stop('waiting', 'A move to ' || initcap(v_move.level) || ' is waiting, and Delivery has no packages yet. Cancel the move first.'); end if;
      perform fleet.plan_move_lines(p_org, v_move.id, v_move.level, v_lines, v_move.why, v_move.made_by, v_move.starts_on);
    end if;
    return null;
  end if;
  if fleet.plan_same(v_lines, v_old) then return null; end if;
  if not (v_lines <@ array['rideshare', 'rental']) then perform fleet.plan_stop('wrong', 'Delivery has no packages yet, so it can''t be added to a company that pays for each service.'); end if;
  v_say := fleet.plan_line_stuck(p_org, v_lines);
  if v_say is not null then perform fleet.plan_stop('stuck', v_say); end if;
  v_from := fleet.plan_latest(p_org);
  if exists (select 1 from fleet.company_plans w where w.organization_id = p_org and w.state = 'waiting' and w.id <> v_from) then perform fleet.plan_stop('waiting', 'A change of package is already waiting. Cancel it first.'); end if;
  return fleet.plan_move_lines(p_org, v_from, cur.level, v_lines, p_why, p_by, p_starts);
end $$;

-- ── The trial ───────────────────────────────────────────────────────────────────────────────────
-- A new company: 30 days of Standard in every service it picked, while packages are for sale. Otherwise the staff package, as before.
create or replace function fleet.plan_start_company() returns trigger language plpgsql security definer set search_path to '' as $$
declare v uuid; v_plan uuid; v_terms jsonb; s fleet.plan_settings; v_login uuid;
begin
  if new.product_line is distinct from 'fleet' or new.is_external then return null; end if;
  if not exists (select 1 from fleet.company_plans p where p.organization_id = new.id and p.state = 'current') then
    select * into s from fleet.plan_settings;
    if s.selling and new.service_lines <@ array['rideshare', 'rental'] then v_terms := fleet.plan_terms_of(new.service_lines, 'standard'); end if;
    if v_terms is not null then
      insert into fleet.company_plans (organization_id, level, why, made_by) values (new.id, 'standard', 'New company', 'Roam') returning id into v_plan;
      perform fleet.plan_add_agreed(v_plan, v_terms);
      -- One trial for each login. A second company chooses first, with the same 14 days.
      v_login := case when new.owner_id is not null and not exists (select 1 from fleet.company_trials t where t.owner_login = new.owner_id) then new.owner_id end;
      insert into fleet.company_trials (organization_id, owner_login, started_on, ends_on) values (new.id, v_login, fleet.plan_today(), fleet.plan_today() - 1 + case when v_login is null then 0 else s.trial_days end);
    else
      select p.current_version_id into v from fleet.packages p where p.level = 'staff' and p.state = 'live';
      if v is null then raise exception 'PLAN:no_start' using detail = 'New companies have no package to start on.'; end if;
      insert into fleet.company_plans (organization_id, level, why, made_by) values (new.id, 'staff', 'New company', 'Roam') returning id into v_plan;
      perform fleet.plan_add_line(v_plan, null, v);
    end if;
    perform fleet.plan_stand(new.id);
  else
    perform fleet.plan_write_copy(new.id); -- its services changed: Rental follows them
  end if;
  return null;
end $$;

-- Sign-up makes the company first and then says what it runs. On a trial that began today its packages are picked again for those services.
create function public.svc_plan_first_lines(p_org uuid, p_lines text[], p_modules jsonb, p_by text) returns void language plpgsql security definer set search_path to '' as $$
declare cur fleet.company_plans; t fleet.company_trials; v_lines text[]; v_terms jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('fleet-plans'));
  select * into cur from fleet.company_plans where organization_id = p_org and state = 'current' for update;
  t := fleet.plan_trial(p_org);
  if cur.level = 'standard' and t.started_on = fleet.plan_today() and t.picked_level is null and not exists (select 1 from fleet.vehicles v where v.organization_id = p_org::text) then
    select array_agg(x order by array_position(array['rideshare', 'rush_delivery', 'rental'], x)) into v_lines from (select distinct unnest(p_lines)) q (x);
    if v_lines <@ array['rideshare', 'rental'] then v_terms := fleet.plan_terms_of(v_lines, 'standard'); end if;
    delete from fleet.company_plan_lines where plan_id = cur.id and (v_terms is null or service_line <> all (v_lines));
    if v_terms is null then -- a service with no packages yet: the staff package, and the login keeps its trial for later
      delete from fleet.company_trials where id = t.id;
      update fleet.company_plans set level = 'staff' where id = cur.id;
      perform fleet.plan_add_line(cur.id, null, (select p.current_version_id from fleet.packages p where p.level = 'staff' and p.state = 'live'));
    else
      perform fleet.plan_add_agreed(cur.id, v_terms - fleet.plan_lines_in(cur.id));
    end if;
    update public.organizations set service_lines = v_lines, business_type = fleet.plan_business_type(v_lines), enabled_modules = coalesce(p_modules, enabled_modules) where id = p_org;
    perform fleet.plan_stand(p_org);
  else
    perform fleet.plan_set_lines(p_org, p_lines, p_modules, 'Services picked', p_by);
  end if;
end $$;

-- The services they will have once a change that waits is done.
create function fleet.plan_lines_next(p_org uuid) returns text[] language sql stable set search_path to '' as $$
  select coalesce((select fleet.plan_lines_in(w.id) from fleet.company_plans w where w.organization_id = p_org and w.state = 'waiting' and fleet.plan_is_line_level(w.level)), fleet.plan_company_lines(p_org))
$$;
-- A service added or taken off after the pick: the pick follows, and what was agreed for the others stays.
create function fleet.plan_pick_lines(p_org uuid) returns void language sql set search_path to '' as $$
  update fleet.company_trials t set picked_terms = (select jsonb_object_agg(x, coalesce(t.picked_terms -> x, fleet.plan_terms_of(array[x], t.picked_level, true) -> x)) from unnest(fleet.plan_lines_next(p_org)) x)
  where t.organization_id = p_org and t.ended_on is null and t.picked_level is not null
$$;

-- From a day on they pay for this package. The price starts that day; what goes, goes on a Monday.
create function fleet.plan_begin(p_org uuid, p_level text, p_terms jsonb, p_paid text, p_starts date, p_why text, p_by text) returns uuid language plpgsql set search_path to '' as $$
declare v_plan uuid; v_change uuid; v_year date := case when p_paid = 'year' then fleet.plan_first_from(p_starts) end;
begin
  update fleet.company_trials set ended_on = fleet.plan_today() where organization_id = p_org and ended_on is null;
  perform fleet.plan_drop_move(p_org);
  v_plan := fleet.plan_next((select c.id from fleet.company_plans c where c.organization_id = p_org and c.state = 'current'), p_level, p_why, p_by);
  update fleet.company_plans set starts_on = p_starts where id = v_plan;
  perform fleet.plan_add_agreed(v_plan, p_terms);
  update fleet.company_plans set paid_by = p_paid, year_from = v_year, year_to = fleet.plan_year_end(v_year), year_paid_minor = null, year_again = false, stops_on = null, row_version = row_version + 1 where organization_id = p_org and state = 'current';
  v_change := fleet.plan_lose(p_org, 'package', null, v_plan, null, p_why, p_by);
  perform fleet.plan_count_again(p_org, fleet.plan_today());
  return v_change;
end $$;

-- ── The owner ───────────────────────────────────────────────────────────────────────────────────
-- What a level costs them: what they agreed when they have it or picked it, else what it is sold for today.
create function fleet.plan_offer(p_org uuid, p_level text) returns jsonb language plpgsql stable set search_path to '' as $$
declare cur fleet.company_plans; w fleet.company_plans; t fleet.company_trials := fleet.plan_trial(p_org); v_lines text[] := fleet.plan_lines_next(p_org); v jsonb;
begin
  select * into cur from fleet.company_plans where organization_id = p_org and state = 'current';
  select * into w from fleet.company_plans where organization_id = p_org and state = 'waiting';
  if v_lines = '{}' or not (v_lines <@ array['rideshare', 'rental']) then return null; end if;
  if t.id is null and cur.level = p_level and (cur.stops_on is null or cur.stops_on >= fleet.plan_today()) then return fleet.plan_agreed(cur.id); end if;
  if t.id is null and w.level = p_level then return fleet.plan_agreed(w.id); end if;
  v := fleet.plan_terms_of(v_lines, p_level);
  if t.picked_level = p_level then return (select jsonb_object_agg(x, coalesce(t.picked_terms -> x, v -> x)) from unnest(v_lines) x); end if;
  return v;
end $$;
create function fleet.plan_months(p_terms jsonb) returns integer language sql immutable set search_path to '' as $$ select min((t.value ->> 'months')::integer) from jsonb_each(p_terms) t $$;

-- The first bills for a start on a day: the days left in the month, and for a year the year itself on the next 1st.
create function fleet.plan_first_bills(p_starts date, p_paid text, p_month bigint, p_package bigint, p_months integer) returns jsonb language sql immutable set search_path to '' as $$
  select coalesce(jsonb_agg(b.x order by b.n), '[]') from (
    select 1 as n, jsonb_build_object('kind', case when extract(day from p_starts) = 1 then 'month' else 'part' end, 'on', p_starts, 'to', fleet.plan_next_first(p_starts) - 1, 'minor', fleet.plan_part(p_month, p_starts)) as x
      where p_paid = 'month' or extract(day from p_starts) <> 1
    union all select 2, jsonb_build_object('kind', 'year', 'on', fleet.plan_first_from(p_starts), 'to', fleet.plan_year_end(fleet.plan_first_from(p_starts)), 'minor', p_package * p_months + (p_month - p_package)) where p_paid = 'year'
  ) b
$$;

create function fleet.plan_do_owner(p_org uuid, p_action text, p_data jsonb, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare
  cur fleet.company_plans; w fleet.company_plans; t fleet.company_trials; c fleet.company_feature_changes; v_today date := fleet.plan_today(); v_is text; v_level text; v_paid text; v_line text; v_lines text[]; v_terms jsonb; v_old_terms jsonb;
  v_running boolean; v_same boolean := false; v_dropped boolean := false; v_starts date; v_now text[]; v_then text[]; v_gone text[]; v_goes date; v_sum jsonb; v_month bigint; v_package bigint; v_old bigint; v_pay bigint; v_months integer; v_change uuid; v_bills jsonb := '[]'; v_add bigint; v_year date; v_out jsonb; v_costs jsonb; v_rises bigint;
begin
  select * into cur from fleet.company_plans where organization_id = p_org and state = 'current' for update;
  if cur.id is null then perform fleet.plan_stop('gone', 'Packages aren''t for this company.'); end if;
  if p_data ->> 'stamp' is distinct from cur.id || ':' || cur.row_version then perform fleet.plan_stop('changed', 'Your plan changed while this was open. Look at it again.'); end if;
  if p_data ?| array['priceMinor', 'minChargeMinor', 'prices', 'packageId', 'terms'] then perform fleet.plan_stop('wrong', 'Something went wrong. Refresh and try again.'); end if;
  if cur.level = 'staff' then perform fleet.plan_stop('state', 'Ask Roam to change your plan.'); end if;
  update fleet.company_plans set row_version = row_version + 1 where id = cur.id;
  v_is := fleet.plan_stand_now(p_org, v_today) ->> 'is';
  t := fleet.plan_trial(p_org);
  select * into w from fleet.company_plans where organization_id = p_org and state = 'waiting';
  if w.level in ('custom', 'staff') and p_action in ('choose', 'line_add', 'line_remove') then perform fleet.plan_stop('waiting', 'Roam already has a package waiting for you. Contact Roam to change it.'); end if;
  v_running := v_is = 'ok' and cur.paid_by = 'year' and cur.year_from <= v_today;
  v_old_terms := fleet.plan_agreed(fleet.plan_paying(p_org, v_today));
  v_old := (fleet.plan_total_of(p_org, v_old_terms) ->> 'packageMinor')::bigint;

  if p_action = 'stop' then
    if v_is = 'trial' and t.picked_level is not null then
      update fleet.company_trials set picked_level = null, picked_paid_by = null, picked_terms = null, picked_why = null, picked_by = null, picked_at = null where id = t.id;
      return jsonb_build_object('unpicked', true);
    end if;
    if v_is <> 'ok' or t.id is not null then perform fleet.plan_stop('state', 'You have nothing to stop. You pay nothing now.'); end if;
    if cur.stops_on is not null then perform fleet.plan_stop('has', 'Your plan already stops on ' || to_char(cur.stops_on, 'FMDD FMMonth') || '.'); end if;
    -- How they pay stays as it is until the plan is over, so keeping it changes nothing.
    update fleet.company_plans set stops_on = case when v_running then year_to else fleet.plan_next_first(v_today) - 1 end where id = cur.id returning stops_on into v_starts;
    return jsonb_build_object('stopsOn', v_starts);
  elsif p_action = 'keep' then
    if cur.stops_on is null or cur.stops_on < v_today then perform fleet.plan_stop('state', case when cur.stops_on is null then 'Your plan isn''t stopping.' else 'Your plan has stopped. Choose a package to start again.' end); end if;
    update fleet.company_plans set stops_on = null where id = cur.id;
    return '{"kept": true}';

  elsif p_action in ('line_add', 'line_remove') then
    v_line := p_data ->> 'line'; v_lines := fleet.plan_company_lines(p_org); v_level := cur.level;
    if not fleet.plan_is_line_level(cur.level) then perform fleet.plan_stop('state', 'Contact Roam to change your services.'); end if;
    if coalesce(v_line, '') not in ('rideshare', 'rental') then perform fleet.plan_stop('wrong', 'Pick a service.'); end if;
    if v_is = 'look_only' then perform fleet.plan_stop('look_only', 'Choose a package first.'); end if;
    if p_action = 'line_add' and v_line = any (v_lines) then
      if w.level = cur.level and not (v_line = any (fleet.plan_lines_in(w.id))) then perform fleet.plan_drop_move(p_org); return '{"kept": true}'; end if; -- it was coming off: it stays
      perform fleet.plan_stop('has', 'You already have ' || fleet.plan_line_name(v_line) || '.');
    end if;
    if p_action = 'line_remove' and not (v_line = any (v_lines)) then perform fleet.plan_stop('has', 'You don''t have ' || fleet.plan_line_name(v_line) || '.'); end if;
    if p_action = 'line_remove' and cardinality(v_lines) < 2 then perform fleet.plan_stop('wrong', 'You need at least one service. To end your plan, stop it.'); end if;
    if p_action = 'line_add' and v_line = 'rental' and p_data -> 'gctRegistered' is distinct from 'false'::jsonb then perform fleet.plan_stop('gct', 'Bills with GCT aren''t ready yet, so Rental can''t be added for a company that charges it.'); end if;
    v_terms := case p_action when 'line_add' then fleet.plan_agreed(cur.id) || fleet.plan_terms_of(array[v_line], cur.level) else fleet.plan_agreed(cur.id) - v_line end;
    -- In the free days they have Standard, and will pay for what they picked.
    v_costs := case when t.picked_level is null then v_terms when p_action = 'line_add' then t.picked_terms || fleet.plan_terms_of(array[v_line], t.picked_level) else t.picked_terms - v_line end;
    if v_terms is null or v_costs is null then perform fleet.plan_stop('gone', fleet.plan_line_name(v_line) || ' can''t be added yet.'); end if;
    v_starts := case when p_action = 'line_add' or v_is <> 'ok' then v_today when v_running then cur.year_to + 1 else fleet.plan_next_first(v_today) end;
    v_paid := case when v_running then 'year' else coalesce(t.picked_paid_by, 'month') end;

  elsif p_action = 'choose' then
    v_level := p_data ->> 'level'; v_paid := coalesce(p_data ->> 'paidBy', 'month');
    if not coalesce(fleet.plan_is_line_level(v_level), false) or v_paid not in ('month', 'year') then perform fleet.plan_stop('wrong', 'Pick a package.'); end if;
    if cur.level = 'custom' and v_is = 'ok' then perform fleet.plan_stop('state', 'Contact Roam to change your plan.'); end if;
    v_same := v_is = 'ok' and t.id is null and cur.level = v_level;
    if v_is = 'ok' and t.id is null and w.level = cur.level and not v_same and not fleet.plan_same(fleet.plan_lines_in(w.id), fleet.plan_lines_in(cur.id)) then
      perform fleet.plan_stop('waiting', 'One of your services is coming off. Keep it, or wait for that first.');
    end if;
    v_terms := fleet.plan_offer(p_org, v_level);
    if v_terms is null then perform fleet.plan_stop('gone', 'That package isn''t offered any more.'); end if;
    v_starts := case when v_is in ('choose_soon', 'look_only') then v_today when v_is = 'trial' then t.ends_on + 1 when t.id is not null then v_today -- the day after the trial, before the nightly run
      when v_same then null when fleet.plan_level_rank(v_level) > coalesce(fleet.plan_level_rank(cur.level), 0) then v_today when v_running then cur.year_to + 1 else fleet.plan_next_first(v_today) end;
  else perform fleet.plan_stop('wrong', 'That isn''t known.'); end if;

  -- The sum on the screen has to be the sum they get.
  v_costs := coalesce(v_costs, v_terms);
  v_sum := fleet.plan_total_of(p_org, v_costs);
  v_month := (v_sum ->> 'totalMinor')::bigint; v_package := (v_sum ->> 'packageMinor')::bigint; v_months := fleet.plan_months(v_costs);
  v_pay := case when v_paid = 'year' then v_package * v_months else v_month end;
  if not coalesce((p_data ->> 'preview')::boolean, false) then
    if jsonb_typeof(p_data -> 'sumMinor') is distinct from 'number' then perform fleet.plan_stop('needed', 'Look at the sum first.'); end if;
    if (p_data ->> 'sumMinor')::numeric <> v_pay then perform fleet.plan_stop('sum_changed', 'The amount has changed. Look at it again.', jsonb_build_object('sumMinor', v_pay)); end if;
  end if;

  if p_action = 'choose' then
    -- The lower price of a move that hasn't taken the features yet has begun: without the move they pay for what they have again, from today.
    if v_is = 'ok' and t.id is null and w.starts_on <= v_today then v_rises := case when v_starts = v_today then v_package else (fleet.plan_total_of(p_org, fleet.plan_agreed(cur.id)) ->> 'packageMinor')::bigint end - v_old; end if;
    if v_same then
      v_dropped := w.id is not null and w.level <> cur.level;
      if v_dropped then perform fleet.plan_drop_move(p_org); end if;
      if not v_dropped and cur.stops_on is null and v_paid = (case when v_running and not cur.year_again then 'month' else cur.paid_by end) then perform fleet.plan_stop('has', 'You already have that.'); end if;
    elsif v_is = 'trial' and t.picked_level = v_level and t.picked_paid_by = v_paid then perform fleet.plan_stop('has', 'You already picked that.');
    elsif w.id is not null and v_is = 'ok' then perform fleet.plan_drop_move(p_org);
    end if;
  end if;
  v_now := fleet.plan_have(p_org); v_then := fleet.plan_have(p_org, fleet.plan_terms_as_if(v_terms)); v_gone := fleet.plan_minus(v_now, v_then);
  if v_same then v_gone := '{}'; end if;
  if v_gone <> '{}' then v_goes := fleet.plan_next_monday(case when v_starts > v_today then v_starts - 1 else v_today end); end if;
  v_out := jsonb_build_object('waitsFor', case when v_gone && array['fuel', 'tolls', 'driver_pay'] then fleet.plan_waits_for(p_org, fleet.plan_next_monday(v_today)) end);

  if p_action = 'line_add' then
    perform fleet.plan_set_lines(p_org, v_lines || v_line, null, fleet.plan_line_name(v_line) || ' added', p_by);
    perform fleet.plan_pick_lines(p_org);
  elsif p_action = 'line_remove' then
    perform fleet.plan_set_lines(p_org, array_remove(v_lines, v_line), null, fleet.plan_line_name(v_line) || ' taken off', p_by, case when v_is = 'ok' then v_starts end);
    perform fleet.plan_pick_lines(p_org);
  elsif v_is = 'trial' then
    update fleet.company_trials set picked_level = v_level, picked_paid_by = v_paid, picked_terms = v_terms, picked_why = null, picked_by = p_by, picked_at = now() where id = t.id;
  elsif v_is in ('choose_soon', 'look_only') or t.id is not null then
    perform fleet.plan_begin(p_org, v_level, v_terms, v_paid, v_today, 'Chose ' || initcap(v_level), p_by);
  else
    if not v_same then
      v_change := fleet.plan_next(cur.id, v_level, 'Chose ' || initcap(v_level), p_by);
      update fleet.company_plans set starts_on = v_starts where id = v_change;
      perform fleet.plan_add_agreed(v_change, v_terms);
      v_change := fleet.plan_lose(p_org, 'package', null, v_change, null, 'Chose ' || initcap(v_level), p_by);
    end if;
    v_year := case when v_running then cur.year_from when v_paid = 'year' then coalesce(cur.year_from, case when v_starts > v_today then v_starts else fleet.plan_next_first(v_today) end) end;
    update fleet.company_plans set stops_on = null, year_again = v_running and v_paid = 'year', paid_by = case when v_year is null then 'month' else 'year' end, year_from = v_year, year_to = fleet.plan_year_end(v_year)
    where organization_id = p_org and state = 'current';
  end if;

  -- What is billed, and when. A rise during a month is added to the next bill; in a paid year it is for the months they pay of it.
  if v_rises > 0 and v_starts is distinct from v_today then
    v_add := fleet.plan_part(v_rises, v_today);
    if v_add > 0 then v_bills := jsonb_build_array(jsonb_build_object('kind', 'add', 'on', fleet.plan_next_first(v_today), 'minor', v_add, 'days', fleet.plan_next_first(v_today) - v_today)); end if;
  end if;
  if v_is <> 'ok' and p_action in ('line_add', 'line_remove') then null; -- nothing is paid yet
  elsif v_same then
    if v_paid = 'year' and not v_running then v_bills := v_bills || fleet.plan_first_bills(v_year, 'year', v_month, v_package, v_months);
    elsif v_paid = 'year' then v_bills := v_bills || fleet.plan_first_bills(cur.year_to + 1, 'year', v_month, v_package, v_months); end if;
  elsif v_is = 'ok' and t.id is null and v_starts = v_today then
    v_add := greatest(fleet.plan_part(v_package - v_old, v_today), 0);
    if v_running then v_add := v_add * v_months / 12; end if;
    if v_add > 0 then v_bills := jsonb_build_array(jsonb_build_object('kind', 'add', 'on', fleet.plan_next_first(v_today), 'minor', v_add, 'days', fleet.plan_next_first(v_today) - v_today)); end if;
    if v_paid = 'year' and not v_running then v_bills := v_bills || fleet.plan_first_bills(v_year, 'year', v_month, v_package, v_months); end if;
  else v_bills := v_bills || fleet.plan_first_bills(v_starts, v_paid, v_month, v_package, v_months); end if;

  select x.* into c from fleet.company_feature_changes x where x.organization_id = p_org and x.kind = 'package' and x.state = 'waiting';
  update fleet.plan_requests y set state = 'added', answered_by = p_by, answered_at = now() where y.organization_id = p_org and y.state in ('asked', 'team') and y.kind = 'package' and p_action = 'choose' and exists (select 1 from jsonb_each(v_terms) z where z.value ->> 'package' = y.package_id::text);
  return v_out || jsonb_build_object('level', v_level, 'paidBy', v_paid, 'line', v_line, 'startsOn', v_starts, 'picked', v_is = 'trial' and p_action = 'choose', 'kept', v_dropped, 'sumMinor', v_pay, 'monthMinor', v_month, 'yearMinor', v_package * v_months, 'packageMinor', v_package, 'monthsPaid', v_months, 'sum', v_sum, 'bills', v_bills,
    'gains', case when v_same then '[]'::jsonb else fleet.plan_named(fleet.plan_minus(v_then, v_now)) end, 'losses', fleet.plan_named(v_gone), 'goesOn', case when v_gone <> '{}' then coalesce(c.due_on, v_goes) end,
    -- If a week keeps the features longer than 14 days after the lower price began, that month's difference is charged.
    'staysMinor', case when v_gone <> '{}' and v_old > v_package and v_is = 'ok' or (v_gone <> '{}' and v_old > v_package and p_action = 'choose') then v_old - v_package end, 'staysFrom', case when v_gone <> '{}' then v_starts + 14 end);
end $$;

-- Roam picks a level for a company that is in its trial, has to choose, or has stopped. The same as the owner picking it, with a price of their own if Roam types one.
create function fleet.plan_do_pick_for(p_org uuid, p_data jsonb, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare cur fleet.company_plans; t fleet.company_trials := fleet.plan_trial(p_org); c fleet.company_feature_changes; v_level text := p_data ->> 'level'; v_lines text[]; v_terms jsonb; v_own jsonb; x record; v_typed boolean := false; v_why text; v_trial boolean; v_starts date := fleet.plan_today(); v_now text[]; v_then text[]; v_paid text; v_total jsonb;
begin
  select * into cur from fleet.company_plans where organization_id = p_org and state = 'current' for update;
  if p_data ->> 'stamp' is distinct from cur.id || ':' || cur.row_version then perform fleet.plan_stop('changed', 'Someone else changed this company first. Refresh to see it.'); end if;
  update fleet.company_plans set row_version = row_version + 1 where id = cur.id;
  v_lines := fleet.plan_lines_next(p_org);
  if v_lines = '{}' or not (v_lines <@ array['rideshare', 'rental']) then perform fleet.plan_stop('wrong', case when 'rush_delivery' = any (v_lines) then 'Delivery has no packages yet. Take Delivery off their services first.' else 'Pick their services first.' end); end if;
  v_terms := fleet.plan_terms_of(v_lines, v_level, true);
  if v_terms is null then perform fleet.plan_stop('state', initcap(v_level) || ' isn''t live yet for every service they have.'); end if;
  for x in select e.key, e.value from jsonb_each(v_terms) e loop
    v_own := coalesce(p_data -> 'prices' -> x.key, case when cardinality(v_lines) = 1 then p_data end, '{}');
    if v_own ? 'priceMinor' and fleet.plan_minor(v_own, 'priceMinor', 'The price') is distinct from (x.value ->> 'price')::bigint then v_typed := true; v_terms := jsonb_set(v_terms, array[x.key, 'price'], v_own -> 'priceMinor'); v_terms := jsonb_set(v_terms, array[x.key, 'own'], 'true'); end if;
    if v_own ? 'minChargeMinor' and fleet.plan_minor(v_own, 'minChargeMinor', 'The smallest monthly charge') is distinct from (x.value ->> 'least')::bigint then v_typed := true; v_terms := jsonb_set(v_terms, array[x.key, 'least'], v_own -> 'minChargeMinor'); v_terms := jsonb_set(v_terms, array[x.key, 'own'], 'true'); end if;
  end loop;
  v_why := fleet.plan_text(p_data, 'why', 'A reason', 200, v_typed);
  select jsonb_object_agg(e.key, case when e.value ? 'own' then (e.value - 'own') || jsonb_build_object('why', v_why) else e.value end) into v_terms from jsonb_each(v_terms) e;
  v_trial := v_starts <= t.ends_on;
  v_paid := coalesce(t.picked_paid_by, 'month');
  v_now := fleet.plan_have(p_org); v_then := fleet.plan_have(p_org, fleet.plan_terms_as_if(v_terms));
  if v_trial then
    v_starts := t.ends_on + 1;
    update fleet.company_trials set picked_level = v_level, picked_paid_by = v_paid, picked_terms = v_terms, picked_why = v_why, picked_by = p_by, picked_at = now() where id = t.id;
  else
    perform fleet.plan_begin(p_org, v_level, v_terms, v_paid, v_starts, coalesce(v_why, 'Moved to ' || initcap(v_level)), p_by);
  end if;
  v_total := fleet.plan_total_of(p_org, v_terms);
  select y.* into c from fleet.company_feature_changes y where y.organization_id = p_org and y.kind = 'package' and y.state = 'waiting';
  return jsonb_build_object('gains', fleet.plan_named(fleet.plan_minus(v_then, v_now)), 'losses', fleet.plan_named(fleet.plan_minus(v_now, v_then)), 'dueOn', case when not (v_then @> v_now) then coalesce(c.due_on, fleet.plan_next_monday(case when v_trial then v_starts - 1 else v_starts end)) end,
    'endsOn', null, 'waitsFor', fleet.plan_waits_for(p_org, fleet.plan_next_monday(fleet.plan_today())), 'alsoAdded', '[]'::jsonb, 'total', fleet.plan_total(p_org), 'then', v_total, 'picked', v_trial, 'startsOn', v_starts,
    'stamp', (select y.id || ':' || y.row_version from fleet.company_plans y where y.organization_id = p_org and y.state = 'current'));
end $$;

create function fleet.plan_do_more_time(p_org uuid, p_data jsonb, p_user uuid, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare t fleet.company_trials := fleet.plan_trial(p_org); v_until date; v_why text := fleet.plan_text(p_data, 'why', 'A reason', 200, true);
begin
  if t.id is null or t.ends_on >= fleet.plan_today() or t.picked_level is not null then perform fleet.plan_stop('state', 'Their free days aren''t over, so there is nothing to give more time for.'); end if;
  v_until := fleet.plan_day(p_data ->> 'until');
  if v_until is null or v_until <= greatest(fleet.plan_today(), fleet.plan_trial_until(t)) or v_until > fleet.plan_today() + 366 then perform fleet.plan_stop('wrong', 'Pick a day after ' || to_char(greatest(fleet.plan_today(), fleet.plan_trial_until(t)), 'FMDD FMMonth') || '.', '{"field": "until"}'); end if;
  insert into fleet.more_time (trial_id, until, why, made_by_id, made_by) values (t.id, v_until, v_why, p_user, p_by);
  return jsonb_build_object('until', v_until);
end $$;

-- ── Every hour ──────────────────────────────────────────────────────────────────────────────────
-- One company's part. Each step asks what is due, so a missed run is caught up by the next one and a second run changes nothing.
create function fleet.plan_hourly_one(p_org uuid, p_today date) returns jsonb language plpgsql set search_path to '' as $$
declare c fleet.company_feature_changes; cur fleet.company_plans; t fleet.company_trials; v_lost text[]; v_done integer := 0; v_wait integer := 0; v_price integer := 0; v_count integer := 0; v_first date := date_trunc('month', p_today)::date; v_kind text;
begin
  -- Vehicles and cards, once a month, for the 1st. A company that joined later in the month wasn't there to count.
  if exists (select 1 from public.organizations o where o.id = p_org and (o.created_at is null or (o.created_at at time zone 'America/Jamaica')::date <= v_first)) and fleet.plan_count(p_org, v_first) then v_count := 1; end if;
  -- A new package price, for companies it was also meant for.
  update fleet.company_plan_lines l set price_minor = l.next_price_minor, min_charge_minor = l.next_min_charge_minor, price_why = 'The package''s new price', next_price_minor = null, next_min_charge_minor = null, next_price_on = null
  from fleet.company_plans p where p.id = l.plan_id and p.state = 'current' and p.organization_id = p_org and l.next_price_on <= p_today;
  if found then v_price := 1; update fleet.company_plans set row_version = row_version + 1 where organization_id = p_org and state = 'current'; end if;
  -- A year ends: another one if they asked for it, else by the month.
  update fleet.company_plans p set row_version = p.row_version + 1, year_again = false, year_paid_minor = null, paid_by = case when p.year_again then 'year' else 'month' end, year_from = case when p.year_again then p.year_to + 1 end, year_to = case when p.year_again then fleet.plan_year_end(p.year_to + 1) end
  where p.organization_id = p_org and p.state = 'current' and p.year_to < p_today and (p.stops_on is null or p.stops_on >= p_today);
  -- The trial is over and they picked: that package starts, with what was agreed on the day they picked it.
  t := fleet.plan_trial(p_org);
  if t.ends_on < p_today and t.picked_level is not null then
    perform fleet.plan_pick_lines(p_org);
    t := fleet.plan_trial(p_org);
    perform fleet.plan_begin(p_org, t.picked_level, t.picked_terms, t.picked_paid_by, t.ends_on + 1, coalesce(t.picked_why, 'Chose ' || initcap(t.picked_level)), coalesce(t.picked_by, 'The owner'));
    insert into fleet.plan_commands (key, organization_id, action, data, why, made_by, result) values (gen_random_uuid(), p_org, 'happened', jsonb_build_object('kind', 'started', 'level', t.picked_level, 'paidBy', t.picked_paid_by), t.picked_why, 'Roam schedule', '{}');
  end if;
  select * into cur from fleet.company_plans where organization_id = p_org and state = 'current';
  -- The plan has stopped: a move the owner made before isn't wanted any more. A package from Roam is.
  if cur.stops_on < p_today and not exists (select 1 from fleet.company_plans w where w.organization_id = p_org and w.state = 'waiting' and w.level in ('custom', 'staff')) then perform fleet.plan_drop_move(p_org); end if;
  -- Features go on a Monday only. A move to start on a day of its own, that takes nothing away, happens on that day.
  for c in select * from fleet.company_feature_changes x where x.organization_id = p_org and x.state = 'waiting' and x.due_on <= p_today
    and (extract(isodow from p_today) = 1 or exists (select 1 from fleet.company_plans p where p.id = x.plan_id and p.starts_on is not null)) order by x.due_on, x.created_at loop
    v_lost := fleet.plan_minus(fleet.plan_have(p_org), fleet.plan_have(p_org, fleet.plan_change_as_if(c)));
    if (extract(isodow from p_today) <> 1 and cardinality(v_lost) > 0) or (v_lost && array['fuel', 'tolls', 'driver_pay'] and fleet.plan_held_up(fleet.plan_waits_for(p_org, p_today)))
      or (c.kind = 'package' and fleet.plan_move_stuck(p_org, c.plan_id) is not null) then
      v_wait := v_wait + 1;
    else
      perform fleet.plan_make_happen(c.id);
      insert into fleet.plan_commands (key, organization_id, action, data, why, made_by, result)
      values (gen_random_uuid(), p_org, 'happened', jsonb_build_object('kind', c.kind, 'feature', c.feature_key, 'lost', v_lost), c.why, 'Roam schedule', '{}');
      v_done := v_done + 1;
    end if;
  end loop;
  -- Reminders: 7 days before, on the last day, 7 days after. Once each, and only the newest when some were missed.
  t := fleet.plan_trial(p_org);
  if t.id is not null and t.picked_level is null and not exists (select 1 from fleet.company_plans w where w.organization_id = p_org and w.state = 'waiting' and w.level = 'custom') then
    v_kind := case when p_today >= t.ends_on + 7 then 'week_after' when p_today >= t.ends_on then 'last_day' when p_today >= t.ends_on - 7 and t.owner_login is not null then 'week_before' end;
    if v_kind is not null and not exists (select 1 from fleet.bill_notices n where n.trial_id = t.id and array_position(array['week_before', 'last_day', 'week_after'], n.kind) >= array_position(array['week_before', 'last_day', 'week_after'], v_kind)) then
      insert into fleet.bill_notices (organization_id, trial_id, kind, made_on) values (p_org, t.id, v_kind, p_today);
    end if;
  end if;
  perform fleet.plan_stand(p_org, p_today);
  return jsonb_build_object('done', v_done, 'waiting', v_wait, 'prices', v_price, 'counted', v_count);
end $$;
create or replace function fleet.plan_hourly(p_today date default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_today date := coalesce(p_today, fleet.plan_today()); o uuid; v jsonb; v_sum jsonb := '{"done": 0, "waiting": 0, "prices": 0, "counted": 0}'; v_failed jsonb := '[]';
begin
  perform pg_advisory_xact_lock(hashtext('fleet-plans'));
  set constraints all deferred;
  for o in select c.organization_id from fleet.company_plans c where c.state = 'current' order by 1 loop
    begin
      set constraints all deferred;
      v := fleet.plan_hourly_one(o, v_today);
      set constraints all immediate; -- checked now, so a mistake stays this company's own
      select jsonb_object_agg(k, (v_sum ->> k)::integer + (v ->> k)::integer) into v_sum from jsonb_object_keys(v_sum) k;
    exception when others then -- one company's trouble never stops the others: the run is marked as failed when everyone is done
      v_failed := v_failed || jsonb_build_object('organizationId', o, 'error', left(sqlerrm, 300));
    end;
  end loop;
  set constraints all deferred;
  return v_sum || jsonb_build_object('failed', v_failed);
end $$;
create procedure fleet.plan_hour() language plpgsql as $$
declare v jsonb;
begin
  v := fleet.plan_hourly();
  commit;
  -- A failed run is what the hourly job check looks for: it raises the Sentry alert.
  if v -> 'failed' <> '[]' then raise exception 'Fleet plans: % companies failed. %', jsonb_array_length(v -> 'failed'), v -> 'failed'; end if;
end $$;
select cron.alter_job(j.jobid, command => 'call fleet.plan_hour()') from cron.job j where j.jobname = 'fleet-plans-hourly';

-- ── The door for changes ────────────────────────────────────────────────────────────────────────
create or replace function public.svc_plan_command(p_key uuid, p_user uuid, p_by text, p_action text, p_org uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v jsonb; old fleet.plan_commands; r fleet.plan_requests; v_preview boolean := coalesce((p_data ->> 'preview')::boolean, false); v_level text;
begin
  if p_key is null then perform fleet.plan_stop('wrong', 'Something is missing. Try again.'); end if;
  perform pg_advisory_xact_lock(hashtext('fleet-plans'));
  select * into old from fleet.plan_commands where key = p_key;
  if old.key is not null then
    if old.action <> p_action or (p_org is not null and old.organization_id is distinct from p_org) then perform fleet.plan_stop('wrong', 'Something went wrong. Refresh and try again.'); end if;
    return old.result || '{"again": true}';
  end if;
  begin
    if p_action = 'custom_save' or (p_action = 'package_save' and exists (select 1 from fleet.packages k where k.id::text = p_data ->> 'packageId' and k.level = 'custom')) then v := fleet.plan_do_custom_save(p_data, p_by);
    elsif p_action = 'package_save' then v := fleet.plan_do_package_save(p_data, p_by);
    elsif p_action in ('package_live', 'package_retire', 'package_delete') then v := fleet.plan_do_package_state(p_action, p_data, p_by);
    elsif p_action in ('feature_price', 'feature_pause', 'feature_resume', 'feature_take_away', 'feature_bring_back') then v := fleet.plan_do_feature(p_action, p_data, p_by);
    elsif p_action = 'company_more_time' then v := fleet.plan_do_more_time(p_org, p_data, p_user, p_by);
    elsif p_action = 'company_package' then
      v_level := coalesce(p_data ->> 'level', (select k.level from fleet.packages k where k.id::text = p_data ->> 'packageId'));
      if fleet.plan_is_line_level(v_level) and (select c.level <> 'staff' and ((fleet.plan_trial(p_org)).id is not null or c.stops_on < fleet.plan_today()) from fleet.company_plans c where c.organization_id = p_org and c.state = 'current') then
        v := fleet.plan_do_pick_for(p_org, p_data || jsonb_build_object('level', v_level), p_by);
      else
        v := fleet.plan_do_company(p_org, p_action, p_data, p_by);
        -- Their own package, or the staff one, goes before what was picked.
        update fleet.company_trials set picked_level = null, picked_paid_by = null, picked_terms = null, picked_why = null, picked_by = null, picked_at = null where organization_id = p_org and ended_on is null and picked_level is not null;
      end if;
    elsif p_action like 'company\_%' then
      v := fleet.plan_do_company(p_org, p_action, p_data, p_by);
      if p_action like 'company\_line\_%' then
        perform fleet.plan_pick_lines(p_org);
        -- In the free days with a pick, what it will come to is what they picked.
        v := v || coalesce((select jsonb_build_object('then', fleet.plan_total_of(p_org, t.picked_terms)) from fleet.company_trials t where t.organization_id = p_org and t.ended_on is null and t.picked_level is not null), '{}');
      end if;
    elsif p_action in ('choose', 'line_add', 'line_remove', 'stop', 'keep') then v := fleet.plan_do_owner(p_org, p_action, p_data, p_by);
    elsif p_action in ('ask', 'team_ask', 'team_forward', 'team_dismiss') then v := fleet.plan_do_ask(p_org, p_action, p_data, p_user, p_by);
    elsif p_action = 'contact_sales' then v := fleet.plan_do_contact(p_org, p_data, p_user, p_by);
    elsif p_action = 'request_talked' then -- it stays in the list until they are on a package or Roam says no
      update fleet.plan_requests set talked_at = now(), talked_by = p_by where id::text = p_data ->> 'requestId' and state = 'asked' and kind = 'custom' returning * into r;
      if r.id is null then perform fleet.plan_stop('gone', 'That was already answered.'); end if;
      v := jsonb_build_object('requestId', r.id, 'organizationId', r.organization_id);
    elsif p_action = 'request_no' then
      update fleet.plan_requests set state = 'declined', answer = fleet.plan_text(p_data, 'why', 'A reason', 300, true), answered_by = p_by, answered_at = now() where id::text = p_data ->> 'requestId' and state = 'asked' returning * into r;
      if r.id is null then perform fleet.plan_stop('gone', 'That was already answered.'); end if;
      v := jsonb_build_object('requestId', r.id, 'organizationId', r.organization_id);
    elsif p_action = 'mode' then
      if coalesce(p_data ->> 'mode', '') not in ('watch', 'on') then perform fleet.plan_stop('wrong', 'Pick watch or on.'); end if;
      update fleet.plan_settings set mode = p_data ->> 'mode', updated_at = now(), updated_by = p_by where mode is not null;
      perform fleet.plan_stand_all(); -- back to watching ends look only for everybody at once
      v := jsonb_build_object('mode', p_data ->> 'mode');
    else perform fleet.plan_stop('wrong', 'That isn''t known.'); end if;
    if p_org is not null then perform fleet.plan_stand(p_org); end if;
    if v_preview then raise exception 'PLAN:undo'; end if;
  exception when others then
    if sqlerrm = 'PLAN:undo' then return v; end if;
    raise;
  end;
  insert into fleet.plan_commands (key, organization_id, action, data, why, made_by_id, made_by, result)
  values (p_key, coalesce(p_org, r.organization_id, (v ->> 'organizationId')::uuid), p_action, p_data - 'stamp' - 'phone' - 'contactName', -- whom to call stays on the request only
    p_data ->> 'why', p_user, p_by, v);
  return v;
end $$;

-- ── What the screens read ───────────────────────────────────────────────────────────────────────
create function fleet.plan_trial_of(p_org uuid) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('startedOn', t.started_on, 'endsOn', t.ends_on, 'daysLeft', greatest(t.ends_on - fleet.plan_today() + 1, 0), 'free', t.owner_login is not null, 'until', fleet.plan_trial_until(t),
    'notice', case when t.picked_level is null then (select n.kind from fleet.bill_notices n where n.trial_id = t.id order by array_position(array['week_before', 'last_day', 'week_after'], n.kind) desc limit 1) end,
    'level', t.picked_level, 'paidBy', t.picked_paid_by, 'pickedBy', t.picked_by, 'pickedAt', t.picked_at, 'startsOn', case when t.picked_level is not null then t.ends_on + 1 end, 'total', case when t.picked_level is not null then fleet.plan_total_of(p_org, t.picked_terms) end,
    'yearMinor', case when t.picked_paid_by = 'year' then (fleet.plan_total_of(p_org, t.picked_terms) ->> 'packageMinor')::bigint * fleet.plan_months(t.picked_terms) end)
  from fleet.company_trials t where t.organization_id = p_org and t.ended_on is null
$$;
create function fleet.plan_paid_of(p_org uuid) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('standing', fleet.plan_standing_of(p_org), 'trial', fleet.plan_trial_of(p_org), 'paidBy', c.paid_by, 'yearFrom', c.year_from, 'yearTo', c.year_to, 'yearAgain', c.year_again, 'stopsOn', c.stops_on,
    'total', fleet.plan_total(p_org, fleet.plan_paying(p_org, fleet.plan_today())), 'priceStartsOn', (select w.starts_on from fleet.company_plans w where w.organization_id = p_org and w.state = 'waiting' and fleet.plan_is_line_level(w.level)))
  from fleet.company_plans c where c.organization_id = p_org and c.state = 'current'
$$;
alter function fleet.plan_read_company(uuid, jsonb) rename to plan_company_facts;
create function fleet.plan_read_company(p_org uuid, p_data jsonb) returns jsonb language sql set search_path to '' as $$
  select fleet.plan_company_facts(p_org, p_data) || fleet.plan_paid_of(p_org) || jsonb_build_object('moreTime', (select coalesce(jsonb_agg(jsonb_build_object('until', m.until, 'why', m.why, 'by', m.made_by, 'at', m.created_at) order by m.created_at desc), '[]')
    from fleet.more_time m join fleet.company_trials t on t.id = m.trial_id where t.organization_id = p_org))
$$;

alter function fleet.plan_read_mine(uuid, jsonb) rename to plan_mine_facts;
-- The address old phone apps use. It sends no price at all: an installed app may not sell.
create function fleet.plan_read_mine(p_org uuid, p_data jsonb) returns jsonb language sql set search_path to '' as $$
  select (m.v - 'priceMinor' - 'minChargeMinor') || jsonb_build_object('total', jsonb_build_object('cars', m.v -> 'total' -> 'cars', 'steps', '[]'::jsonb, 'extras', '[]'::jsonb),
    'features', (select jsonb_agg(f - 'priceMinor' - 'chargedBy') from jsonb_array_elements(m.v -> 'features') f),
    'packages', (select coalesce(jsonb_agg(p - 'priceMinor' - 'minChargeMinor' - 'comesToMinor'), '[]') from jsonb_array_elements(m.v -> 'packages') p),
    'trial', (select jsonb_build_object('endsOn', t -> 'endsOn', 'daysLeft', t -> 'daysLeft', 'notice', t -> 'notice', 'picked', t -> 'level' <> 'null') from fleet.plan_trial_of(p_org) t where t is not null), 'stopsOn', (select c.stops_on from fleet.company_plans c where c.organization_id = p_org and c.state = 'current'))
  from (select fleet.plan_mine_facts(p_org, p_data) as v) m where m.v is not null
$$;
-- The website: the same, with prices, what each package comes to for their own vehicles, and what they can do.
create function fleet.plan_read_choices(p_org uuid, p_data jsonb) returns jsonb language plpgsql set search_path to '' as $$
declare cur fleet.company_plans; v jsonb := fleet.plan_mine_facts(p_org, p_data); v_can boolean; v_levels jsonb := '[]'; z text; v_terms jsonb; v_sum jsonb; v_months integer; v_lines text[]; w fleet.company_plans;
begin
  if v is null then return null; end if;
  select * into cur from fleet.company_plans where organization_id = p_org and state = 'current';
  select * into w from fleet.company_plans where organization_id = p_org and state = 'waiting';
  v_lines := fleet.plan_company_lines(p_org);
  v_can := fleet.plan_is_line_level(cur.level) or (cur.level = 'custom' and cur.stops_on < fleet.plan_today());
  if v_can then
    foreach z in array array['starter', 'standard', 'complete'] loop
      v_terms := fleet.plan_offer(p_org, z);
      if v_terms is null then continue; end if;
      v_sum := fleet.plan_total_of(p_org, v_terms); v_months := fleet.plan_months(v_terms);
      v_levels := v_levels || jsonb_build_object('level', z, 'name', (select t.value ->> 'name' from jsonb_each(v_terms) t order by t.key = 'rideshare' desc limit 1), 'words', (select k.words from jsonb_each(v_terms) t join fleet.packages k on k.id::text = t.value ->> 'package' order by t.key = 'rideshare' desc limit 1),
        'prices', (select jsonb_agg(jsonb_build_object('serviceLine', t.key, 'priceMinor', t.value -> 'price') order by t.key = 'rideshare' desc) from jsonb_each(v_terms) t), 'monthsPaid', v_months,
        'monthMinor', v_sum -> 'totalMinor', 'yearMinor', (v_sum ->> 'packageMinor')::bigint * v_months,
        'features', (select jsonb_agg(f.key order by f.sort) from fleet.product_features f where f.part_of is null and exists (select 1 from jsonb_each(v_terms) t join fleet.package_version_features x on x.version_id = (t.value ->> 'version')::uuid where x.feature_key = f.key)));
    end loop;
  end if;
  return v || fleet.plan_paid_of(p_org) || jsonb_build_object('stamp', cur.id || ':' || cur.row_version, 'level', cur.level, 'lines', v_lines, 'canChoose', v_can and v_levels <> '[]', 'levels', v_levels,
    'canAdd', case when fleet.plan_is_line_level(cur.level) and v_can then (select coalesce(jsonb_agg(x), '[]') from unnest(array['rideshare', 'rental']) x where not (x = any (v_lines)) and fleet.plan_terms_of(array[x], cur.level) is not null) else '[]' end,
    'next', case when w.id is not null and fleet.plan_is_line_level(w.level) then jsonb_build_object('level', w.level, 'name', fleet.plan_name(w.id), 'lines', fleet.plan_lines_in(w.id), 'priceOn', w.starts_on, 'dueOn', (select c.due_on from fleet.company_feature_changes c where c.plan_id = w.id and c.state = 'waiting'), 'total', fleet.plan_total(p_org, w.id)) end);
end $$;
create or replace function public.svc_plan_read(p_what text, p_org uuid, p_data jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v jsonb;
begin
  if p_what not in ('packages', 'sums', 'features', 'companies', 'company', 'requests', 'mine', 'choices') then raise exception 'PLAN:wrong' using detail = 'That isn''t known.'; end if;
  execute format('select fleet.%I($1, $2)', 'plan_read_' || p_what) into v using p_org, coalesce(p_data, '{}'::jsonb);
  return v;
end $$;

-- A trip kept while the company was look only is pay too, so it holds its week like a kept fill.
create or replace function public.svc_plan_waiting_work(p_org uuid, p_week date) returns table (id uuid, driver_id text, user_id uuid, work_type text, feature_key text, captured_at timestamptz, vehicle_id text, payload_json jsonb)
language sql stable security definer set search_path to '' as $$
  select w.id, w.driver_id, w.user_id, w.work_type, w.feature_key, w.captured_at, w.vehicle_id, w.payload_json from fleet.driver_work_review w
  where w.organization_id = p_org::text and w.status = 'needs_review' and (w.feature_key in ('fuel', 'split_fill', 'tolls') or (w.feature_key = 'base' and w.work_type = 'manual_trip'))
    and fleet.plan_work_week(w.captured_at, w.later_week) = p_week
    and fleet.plan_on(p_org, w.feature_key)
$$;

-- ── Everyone here today, and nothing gained or lost ─────────────────────────────────────────────
select fleet.plan_stand_all();
do $$
declare v text;
begin
  select string_agg(b.id::text, ', ') into v from plan_before b
  where not fleet.plan_same(b.have, fleet.plan_have(b.id)) or b.reads is distinct from private.ai_month_limit('company', b.id::text, to_char(fleet.plan_today(), 'YYYY-MM'));
  if v is not null then raise exception 'Stopped: features or photo reads changed for %', v; end if;
  if exists (select 1 from fleet.company_standings s where s.standing = 'look_only') then raise exception 'Stopped: nobody may be look only now'; end if;
end $$;

-- ── Only the server ─────────────────────────────────────────────────────────────────────────────
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as f, p.prokind from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'fleet' and p.proname like 'plan\_%' and p.proname <> 'plan_door') or (n.nspname = 'public' and p.proname like 'svc\_plan\_%') loop
    execute format('revoke all on %s %s from public, anon, authenticated', case r.prokind when 'p' then 'procedure' else 'function' end, r.f);
    execute format('grant execute on %s %s to service_role', case r.prokind when 'p' then 'procedure' else 'function' end, r.f);
  end loop;
end $$;
-- The same lock, written out so the repository check can read it.
revoke all on function public.svc_plan_state(uuid) from public, anon, authenticated;
revoke all on function public.svc_plan_copy(uuid) from public, anon, authenticated;
revoke all on function public.svc_plan_selling() from public, anon, authenticated;
revoke all on function public.svc_plan_last_weeks(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.svc_plan_first_lines(uuid, text[], jsonb, text) from public, anon, authenticated;
revoke all on function public.svc_plan_command(uuid, uuid, text, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.svc_plan_read(text, uuid, jsonb) from public, anon, authenticated;

notify pgrst, 'reload schema';

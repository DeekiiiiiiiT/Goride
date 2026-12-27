-- Roam Plug Admin B: People, Wanted, Health, Holds and the first page. Plan: docs/plans/plug-admin.md §6 to §8.
-- Only adds. Refusals are SQLSTATE PTxxx with { code } in DETAIL, only the server can call these.
-- Undo: unschedule plug-job-watch, put explorer.plug_log and partners.admin_needs back from 20261227120240, drop the functions and
-- the two job tables made here, drop the three suspended_ columns, and put admin_action_action_check back without asks_on.

-- 1. A person Roam stopped --------------------------------------------------------------------------
-- A mark in Roam Plug only: their login, other Roam apps and their business go on.
alter table explorer.profile add column suspended_at timestamptz, add column suspended_by uuid, add column suspended_reason text,
  add constraint profile_suspended_reason_check check (suspended_reason in ('fake_places', 'rude', 'wrong_reports', 'asked')),
  add constraint profile_suspended_whole check ((suspended_at is null) = (suspended_reason is null) and (suspended_at is null) = (suspended_by is null));
create index profile_newest_idx on explorer.profile (created_at desc, user_id desc);
create index profile_suspended_idx on explorer.profile (created_at desc, user_id desc) where suspended_at is not null;

create function explorer.plug_name(p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select nullif(btrim(p.display_name), '') from explorer.profile p where p.user_id = p_user), nullif(partners.person_name(p_user), 'Former staff'), 'Deleted account');
$$;
-- One line for looking, not one for every refresh of the same thing.
create function explorer.note_look(p_actor uuid, p_action text, p_target text, p_details text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from platform.admin_audit_log x where x.at > now() - interval '5 minutes' and x.product = 'plug' and x.actor_id = p_actor and x.action = p_action
      and x.target_id is not distinct from p_target and x.details is not distinct from p_details) then
    perform explorer.note_plug(p_actor, p_action, 'person', p_target, p_details);
  end if;
end $$;

-- Newest first. A search is logged. An email isn't kept whole in the log: it can't be edited, and a deleted account's email must go.
create function explorer.plug_people(p_actor uuid, p_q text, p_state text, p_before_at timestamptz, p_before_id uuid, p_limit integer) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_rows jsonb; v_next jsonb; v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100); v_q text := nullif(btrim(p_q), ''); v_like text := partners.like_words(v_q); v_found int;
begin
  perform partners.need_roam(p_actor, false);
  if length(v_q) < 3 then perform partners.fail('422', 'too_short', 'Type 3 letters or more.'); end if;
  with r as (
    select p.user_id, p.created_at, p.suspended_at, u.email, u.last_sign_in_at, row_number() over (order by p.created_at desc, p.user_id desc) as n from explorer.profile p join auth.users u on u.id = p.user_id and u.deleted_at is null
    where (p_state is null or (p.suspended_at is not null) = (p_state = 'suspended'))
      and (v_q is null or p.display_name ilike v_like or u.email ilike v_like or (nullif(btrim(p.display_name), '') is null and coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name') ilike v_like))
      and (p_before_id is null or (p.created_at, p.user_id) < (p_before_at, p_before_id))
    order by p.created_at desc, p.user_id desc limit v_limit + 1)
  select coalesce(jsonb_agg(jsonb_build_object('id', r.user_id, 'name', explorer.plug_name(r.user_id), 'email', r.email, 'joinedAt', r.created_at, 'lastIn', r.last_sign_in_at, 'state', case when r.suspended_at is null then 'active' else 'suspended' end) order by r.n) filter (where r.n <= v_limit), '[]'),
    case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('beforeAt', r.created_at::text, 'beforeId', r.user_id)) filter (where r.n = v_limit)) -> 0 end, count(*)
    into v_rows, v_next, v_found from r;
  if v_q is not null and p_before_id is null then
    perform explorer.note_look(p_actor, 'person_search', null, format('%s, %s found', case when v_q like '%@%' then left(v_q, 2) || '…@…' else left(v_q, 80) end, case when v_found > v_limit then v_limit || '+' else v_found::text end));
  end if;
  return jsonb_build_object('people', v_rows, 'next', v_next, 'counts', (select jsonb_build_object('all', count(*), 'active', count(*) filter (where p.suspended_at is null), 'suspended', count(*) filter (where p.suspended_at is not null)) from explorer.profile p));
end $$;

-- One person: only what rule 1 allows. Never a car, fuel, papers, a saved place, a search or where they are.
create function explorer.plug_person(p_actor uuid, p_user uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform partners.need_roam(p_actor, false);
  with sent as (
    select true as is_place, case when p.status in ('verified', 'learnt') then 'used' when p.status = 'pending' then 'pending' else 'not_used' end as state from explorer.pin_receipt r join places.place p on p.id = r.place_id where r.user_id = p_user
    union all select false, x.status from explorer.place_report x where x.user_id = p_user
    union all select false, x.status from explorer.fare_report x where x.user_id = p_user
    union all select false, x.status from explorer.route_suggestion x where x.user_id = p_user)
  select jsonb_build_object('id', p.user_id, 'name', explorer.plug_name(p.user_id), 'email', u.email, 'joinedAt', p.created_at, 'lastIn', u.last_sign_in_at, 'you', p.user_id = p_actor, 'staff', explorer.staff_access(p.user_id) is not null,
      'state', case when p.suspended_at is null then 'active' else 'suspended' end,
      'suspended', case when p.suspended_at is not null then jsonb_build_object('at', p.suspended_at, 'by', partners.person_name(p.suspended_by), 'reason', p.suspended_reason) end,
      'sent', (select jsonb_build_object('places', count(*) filter (where s.is_place), 'reports', count(*) filter (where not s.is_place), 'used', count(*) filter (where s.state = 'used'), 'notUsed', count(*) filter (where s.state = 'not_used')) from sent s),
      'businesses', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'role', m.role) order by lower(b.name), b.id), '[]') from partners.member m join partners.business b on b.id = m.business_id where m.user_id = p.user_id and m.status = 'active'))
    into v from explorer.profile p join auth.users u on u.id = p.user_id and u.deleted_at is null where p.user_id = p_user;
  if v is null then perform partners.fail('404', 'not_found', 'We couldn''t find that person.'); end if;
  perform explorer.note_look(p_actor, 'person_open', p_user::text, null);
  return v;
end $$;

-- p_reason empty: they can save and send again.
create function explorer.plug_suspend(p_actor uuid, p_user uuid, p_reason text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; p explorer.profile;
begin
  perform partners.need_roam(p_actor, true);
  v := partners.claim_request(p_actor, p_key, 'plug_suspend');
  if v is not null then return v; end if;
  select * into p from explorer.profile x where x.user_id = p_user for update;
  if p.user_id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that person.'); end if;
  if p_reason is not null and explorer.staff_access(p_user) is not null then perform partners.fail('409', 'is_staff', 'Roam staff can''t be suspended here.'); end if;
  if (p.suspended_at is not null) = (p_reason is not null) then
    perform partners.fail('409', 'already_checked', case when p_reason is null then 'This person was already reopened.' else format('%s already suspended this person.', partners.person_name(p.suspended_by)) end);
  end if;
  update explorer.profile set suspended_at = case when p_reason is not null then now() end, suspended_by = case when p_reason is not null then p_actor end, suspended_reason = p_reason where user_id = p_user;
  perform explorer.note_plug(p_actor, case when p_reason is null then 'person_reopen' else 'person_suspend' end, 'person', p_user::text, p_reason);
  return partners.finish_request(p_actor, p_key, jsonb_build_object('id', p_user, 'state', case when p_reason is null then 'active' else 'suspended' end));
end $$;
-- Every Roam app: a login has one list of sessions.
create function explorer.plug_sign_out(p_actor uuid, p_user uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform partners.need_roam(p_actor, true);
  v := partners.claim_request(p_actor, p_key, 'plug_sign_out');
  if v is not null then return v; end if;
  if not exists (select 1 from explorer.profile x where x.user_id = p_user) then perform partners.fail('404', 'not_found', 'We couldn''t find that person.'); end if;
  if partners.roam_role(p_actor) <> 'platform_owner' and explorer.staff_access(p_user) is not null and p_user <> p_actor then perform partners.fail('403', 'not_allowed', 'Only an owner can sign out Roam staff.'); end if;
  delete from auth.sessions s where s.user_id = p_user;
  perform explorer.note_plug(p_actor, 'person_sign_out', 'person', p_user::text);
  return partners.finish_request(p_actor, p_key, jsonb_build_object('id', p_user));
end $$;
-- Before and after the email. A repeat of one that went out says so and sends nothing.
create function explorer.plug_password_email(p_actor uuid, p_user uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_email text;
begin
  perform partners.need_roam(p_actor, true);
  v := partners.claim_request(p_actor, p_key, 'plug_password_email');
  if v ? 'sent' then return v; end if;
  select u.email into v_email from explorer.profile p join auth.users u on u.id = p.user_id and u.deleted_at is null where p.user_id = p_user;
  if not found then perform partners.fail('404', 'not_found', 'We couldn''t find that person.'); end if;
  if nullif(v_email, '') is null then perform partners.fail('409', 'no_email', 'This person has no email.'); end if;
  -- A try again counts too: the last one may have gone out.
  perform partners.need_limit('plug-password:' || p_user, 3, 3600, 'They got 3 emails this hour');
  perform partners.need_limit('plug-passwords:' || p_actor, 20, 3600, 'That''s 20 emails this hour');
  return jsonb_build_object('email', v_email);
end $$;
create function explorer.plug_password_email_sent(p_actor uuid, p_user uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform explorer.note_plug(p_actor, 'person_email', 'person', p_user::text);
  return partners.finish_request(p_actor, p_key, jsonb_build_object('sent', true));
end $$;

-- 2. Wanted: searches no shop could answer ----------------------------------------------------------
-- Only parts Roam knows and words from the catalogue (partners.known_words, the stores' own filter). Never who, never anything else that was typed.
create function explorer.wanted_since(p_since timestamptz) returns table (key text, part_id uuid, shown text, number text, maker text, make text, model text, day date, c bigint) language sql stable security definer set search_path = '' as $$
  with d as materialized (
    select s.query, s.part_id, v.make, v.model, (s.created_at at time zone 'America/Jamaica')::date as day, count(*) as c from places.demand_search s left join public.vehicle_catalog v on v.id = s.variant_id
      where s.created_at > p_since group by 1, 2, 3, 4, 5),
  w as materialized (select * from partners.known_words(array(select d.query from d where d.part_id is null group by d.query order by sum(d.c) desc, d.query limit 5000)))
  select 'part:' || d.part_id, d.part_id, m.name, m.oem_part_number, m.manufacturer, d.make, d.model, d.day, d.c from d join public.part_master m on m.id = d.part_id and m.catalog_decision = 'confirmed'
  union all select w.key, null, w.shown, null, null, d.make, d.model, d.day, d.c from d join w on w.query = d.query where d.part_id is null;
$$;
-- A number under 5 is never said, and a car only when 5 or more searches asked for that part on it.
create function explorer.wanted_list(p_since timestamptz, p_after text, p_limit integer) returns jsonb language sql stable security definer set search_path = '' as $$
  with w as materialized (select * from explorer.wanted_since(p_since)),
  k as (select w.key, w.part_id, (array_agg(w.shown order by w.c desc, length(w.shown) desc, w.shown collate "C" desc))[1] as shown, max(w.number) as number, max(w.maker) as maker, sum(w.c) as c from w group by 1, 2),
  r as (select k.*, row_number() over (order by k.c desc, k.key collate "C") as n from k),
  p as (select * from r where r.n > coalesce((select x.n from r x where x.key = p_after), case when p_after is null then 0 else 1000000000 end) order by r.n limit p_limit + 1)
  select jsonb_build_object('rows', coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'name', upper(left(p.shown, 1)) || substr(p.shown, 2), 'number', p.number, 'maker', p.maker, 'count', case when p.c >= 5 then p.c end,
      'cars', (select coalesce(jsonb_agg(x.car order by x.c desc, x.car), '[]') from (select w.make || ' ' || w.model as car, sum(w.c) as c from w where w.key = p.key and w.make is not null group by 1 having sum(w.c) >= 5 order by 2 desc, 1 limit 3) x)) order by p.n) filter (where p.n < (select min(q.n) from p q) + p_limit), '[]'),
    'most', (select case when max(r.c) >= 5 then max(r.c) end from r),
    'next', case when count(*) > p_limit then (array_agg(p.key order by p.n))[p_limit] end) from p;
$$;
create function explorer.plug_wanted(p_actor uuid, p_days integer, p_after text, p_limit integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.need_roam(p_actor, false);
  return explorer.wanted_list(now() - make_interval(days => p_days), p_after, least(greatest(coalesce(p_limit, 30), 1), 100));
end $$;
create function explorer.plug_wanted_one(p_actor uuid, p_wanted text, p_days integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_today date := (now() at time zone 'America/Jamaica')::date; v_step int := case when p_days <= 7 then 1 else 7 end; v_from date; v_first date := v_today - p_days + 1;
begin
  perform partners.need_roam(p_actor, false);
  v_from := case when v_step = 1 then v_first else date_trunc('week', v_first)::date end;
  with w as materialized (select * from explorer.wanted_since(v_first::timestamp at time zone 'America/Jamaica') x where x.key = p_wanted),
  car as (select w.make || ' ' || w.model as car, sum(w.c) as c from w where w.make is not null group by 1 having sum(w.c) >= 5 order by 2 desc, 1 limit 10)
  select jsonb_build_object('key', p_wanted, 'name', (select upper(left(w.shown, 1)) || substr(w.shown, 2) from w order by w.c desc, length(w.shown) desc, w.shown collate "C" desc limit 1), 'number', max(w.number), 'maker', max(w.maker),
      'count', case when sum(w.c) >= 5 then sum(w.c) end, 'step', case when v_step = 1 then 'day' else 'week' end,
      'times', case when sum(w.c) >= 5 then (select jsonb_agg(jsonb_build_object('from', g::date, 'count', (select coalesce(sum(w.c), 0) from w where w.day >= g::date and w.day < g::date + v_step)) order by g) from generate_series(v_from::timestamp, v_today::timestamp, make_interval(days => v_step)) g) end,
      'cars', (select coalesce(jsonb_agg(jsonb_build_object('car', car.car, 'count', car.c) order by car.c desc, car.car), '[]') from car),
      'other', case when sum(w.c) >= 5 then sum(w.c) - (select coalesce(sum(car.c), 0) from car) end) into v from w having count(*) > 0;
  if v is null then perform partners.fail('404', 'not_found', 'Nobody asked for this in that time.'); end if;
  return v;
end $$;

-- 3. Health -----------------------------------------------------------------------------------------
-- The timer's own list of runs is long and has no index by job. A small job reads only what's new and keeps one row for each of ours.
create table explorer.job_seen (job text primary key, last_at timestamptz not null, last_ok_at timestamptz, failing_since timestamptz, call_failing_since timestamptz);
create table explorer.job_watch (only_row boolean primary key default true check (only_row), read_to bigint not null default 0, at timestamptz not null default now());
insert into explorer.job_watch default values;
alter table explorer.job_seen enable row level security;
alter table explorer.job_watch enable row level security;
revoke all on explorer.job_seen, explorer.job_watch from public, anon, authenticated, service_role;
-- Ours, and how long one may stay quiet before it's late.
create function explorer.plug_jobs() returns table (job text, quiet interval) language sql immutable set search_path = '' as $$
  values ('partners-morning-list', interval '26 hours'), ('partners-morning-email', '30 minutes'), ('partners-morning-push', '30 minutes'), ('partners-hold-asks', '30 minutes'), ('plug-daily-alerts', '26 hours'),
    ('partners-closing-notice', '3 hours'), ('partners-photo-clean-up', '26 hours'), ('partners-clean-up', '26 hours'), ('partners-old-businesses', '26 hours'), ('plug-paper-reads-clean', '3 hours');
$$;
create function explorer.watch_jobs() returns void language plpgsql security definer set search_path = '' as $$
declare v_from bigint; v_to bigint;
begin
  select w.read_to into v_from from explorer.job_watch w for update;
  -- Stops before one that's still running, so its end isn't missed. One stuck for over an hour is passed.
  select coalesce(min(d.runid) filter (where d.end_time is null and d.start_time > now() - interval '1 hour') - 1, max(d.runid), v_from) into v_to from cron.job_run_details d where d.runid > v_from;
  with r as (select j.jobname as job, d.start_time as at, d.status = 'succeeded' as ok from cron.job_run_details d join cron.job j on j.jobid = d.jobid
      where d.runid > v_from and d.runid <= v_to and d.start_time is not null and d.status in ('succeeded', 'failed') and j.jobname in (select x.job from explorer.plug_jobs() x)),
    n as (select r.job, max(r.at) as last_at, max(r.at) filter (where r.ok) as ok_at, max(r.at) filter (where not r.ok) as bad_at from r group by 1),
    f as (select n.*, (select min(r.at) from r where r.job = n.job and not r.ok and r.at > coalesce(n.ok_at, '-infinity')) as failing from n)
  insert into explorer.job_seen as s (job, last_at, last_ok_at, failing_since) select f.job, f.last_at, f.ok_at, f.failing from f
    on conflict (job) do update set last_at = greatest(s.last_at, excluded.last_at), last_ok_at = greatest(s.last_ok_at, excluded.last_ok_at),
      failing_since = case when excluded.failing_since is null then null when excluded.last_ok_at is null then coalesce(s.failing_since, excluded.failing_since) else excluded.failing_since end;
  update explorer.job_watch set read_to = greatest(v_from, v_to), at = now();
end $$;
-- A job that asks a server function to do the work: the timer only knows it asked. The function says how it went.
create function partners.job_note(p_job text, p_ok boolean) returns void language sql security definer set search_path = '' as $$
  insert into explorer.job_seen as s (job, last_at, last_ok_at, call_failing_since) select x.job, now(), case when p_ok then now() end, case when not p_ok then now() end from explorer.plug_jobs() x where x.job = p_job
    on conflict (job) do update set call_failing_since = case when not p_ok then coalesce(s.call_failing_since, now()) end;
$$;
select cron.schedule('plug-job-watch', '*/5 * * * *', 'select explorer.watch_jobs()');

-- broken: nothing gets through. some: a few didn't, others did after.
create function explorer.health() returns jsonb language sql stable security definer set search_path = '' as $$
  with e as (select min(m.created_at) filter (where m.bad) as since, count(*) filter (where m.bad) as bad, count(*) filter (where m.stuck) as stuck, max(m.created_at) filter (where m.bad) as last_bad, max(m.sent_at) as last_ok
      from (select x.created_at, x.sent_at, x.status = 'failed' or s.stuck as bad, s.stuck from partners.morning_email x cross join lateral (select x.status in ('waiting', 'sending') and x.created_at < now() - interval '30 minutes' as stuck) s where x.created_at > now() - interval '24 hours'
        union all select coalesce(n.gave_up_at, n.sent_at), n.sent_at, n.gave_up_at is not null, false from partners.cleanup_notice n where coalesce(n.gave_up_at, n.sent_at) > now() - interval '24 hours') m),
  a as (select min(m.at) filter (where m.bad) as since, count(*) filter (where m.bad) as bad, 0::bigint as stuck, max(m.at) filter (where m.bad) as last_bad, max(m.at) filter (where m.ok) as last_ok from (
      select n.created_at as at, n.done_at is null and n.tries >= 5 as bad, n.done_at is not null as ok from partners.ask_notice n where n.created_at > now() - interval '24 hours'
      union all select p.created_at, p.status = 'failed', p.status = 'sent' from partners.morning_push p where p.created_at > now() - interval '24 hours') m),
  g as (select 'emails' as what, e.* from e union all select 'alerts', a.* from a),
  s as (select (select count(*) from explorer.paper_read r where r.created_at > now() - interval '24 hours') as used, coalesce((select x.paper_reads_a_day from explorer.app_setting x), 0) as most),
  j as (select p.job, d.last_at, least(d.failing_since, d.call_failing_since) as failing_since, w.at as watched, case when c.jobid is null then 'missing' when w.at < now() - interval '30 minutes' then 'stopped' when d.job is null then 'new' when coalesce(d.failing_since, d.call_failing_since) is not null then 'broken' when d.last_at < now() - p.quiet then 'late' else 'fine' end as state, row_number() over () as n
    from explorer.plug_jobs() p cross join explorer.job_watch w left join explorer.job_seen d on d.job = p.job left join cron.job c on c.jobname = p.job and c.active)
  select x.v || jsonb_build_object('problems', (select count(*) from jsonb_each(x.v - 'jobs') t where t.value ->> 'state' in ('broken', 'full')) + case when (select bool_or(j.state = 'stopped') from j) then 1 else (select count(*) from j where j.state in ('missing', 'broken', 'late')) end)
  from (select (select jsonb_object_agg(g.what, jsonb_build_object('state', case when g.bad = 0 then 'fine' when g.stuck > 0 or g.last_ok is null or g.last_ok < g.last_bad then 'broken' else 'some' end, 'since', case when g.bad > 0 then g.since end, 'count', g.bad)) from g)
    || jsonb_build_object('scans', (select jsonb_build_object('state', case when s.used >= s.most then 'full' else 'fine' end, 'used', s.used, 'most', s.most) from s),
      'jobs', (select jsonb_agg(jsonb_build_object('job', j.job, 'state', j.state, 'lastAt', j.last_at, 'since', case j.state when 'broken' then j.failing_since when 'late' then j.last_at when 'stopped' then j.watched end) order by j.n) from j)) as v) x;
$$;
create function explorer.plug_health(p_actor uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin perform partners.need_roam(p_actor, false); return explorer.health(); end $$;

-- 4. Holds, by shop. Never a customer ----------------------------------------------------------------
create function explorer.plug_holds(p_actor uuid, p_days integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.need_roam(p_actor, false);
  return (with a as (select x.location_id, count(*) as asked, count(*) filter (where x.status = 'yes') as yes, count(*) filter (where x.status = 'no') as no,
        count(*) filter (where x.ended_why = 'no_answer' or (x.status = 'asked' and x.answer_by <= now())) as missed from partners.hold_ask x where x.created_at > now() - make_interval(days => p_days) group by 1)
    select jsonb_build_object('asked', coalesce(sum(a.asked), 0), 'yes', coalesce(sum(a.yes), 0), 'no', coalesce(sum(a.no), 0), 'missed', coalesce(sum(a.missed), 0), 'allShops', count(*),
      'shops', (select coalesce(jsonb_agg(jsonb_build_object('id', t.location_id, 'shop', l.name, 'business', b.name, 'businessId', b.id, 'asked', t.asked, 'yes', t.yes, 'no', t.no, 'missed', t.missed) order by t.asked desc, lower(b.name), t.location_id), '[]')
        from (select * from a order by a.asked desc, a.location_id limit 100) t join partners.location l on l.id = t.location_id join partners.business b on b.id = l.business_id),
      'off', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'shop', l.name, 'business', b.name, 'businessId', b.id, 'parish', l.parish, 'offAt', l.asks_off_at) order by l.asks_off_at, l.id), '[]')
        from partners.location l join partners.business b on b.id = l.business_id and b.status = 'approved' where l.asks_off_at is not null and l.status = 'open')) from a);
end $$;
alter table partners.admin_action drop constraint admin_action_action_check, add constraint admin_action_action_check check (action in ('approve', 'suspend', 'reopen', 'link', 'shop_ok', 'shop_no', 'photo_ok', 'photo_no', 'asks_on'));
-- Only one that turned itself off after three misses. A shop that chose to stop turns it on itself.
create function explorer.plug_asks_on(p_actor uuid, p_shop uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; l partners.location;
begin
  perform partners.need_roam(p_actor, true);
  v := partners.claim_request(p_actor, p_key, 'plug_asks_on');
  if v is not null then return v; end if;
  select * into l from partners.location x where x.id = p_shop and x.status = 'open' for update;
  if l.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that shop.'); end if;
  if l.asks_on then perform partners.fail('409', 'already_checked', 'Asking is already on for this shop.'); end if;
  if l.asks_off_at is null then perform partners.fail('409', 'already_checked', 'This shop turned asking off itself.'); end if;
  update partners.location set asks_on = true, asks_since = now(), asks_off_at = null where id = p_shop;
  insert into partners.admin_action (actor_id, action, business_id, reason) values (p_actor, 'asks_on', l.business_id, l.name);
  return partners.finish_request(p_actor, p_key, jsonb_build_object('id', p_shop));
end $$;

-- 5. The first page -----------------------------------------------------------------------------------
create function explorer.plug_overview(p_actor uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.need_roam(p_actor, false);
  return jsonb_build_object('people', (select count(*) from explorer.profile), 'newPeople', (select count(*) from explorer.profile p where p.created_at > now() - interval '7 days'),
    'businesses', (select count(*) from partners.business b where b.status = 'approved'),
    'inStock', (select count(*) from partners.stock_item i join partners.business b on b.id = i.business_id and b.status = 'approved' where i.on_hand > 0 and i.archived_at is null),
    'wanted', explorer.wanted_list(now() - interval '30 days', null, 3) -> 'rows', 'health', explorer.health());
end $$;

-- The log knows people and shops that take asks again. The counts have Health. The rest is as it was; their grants stay.
create or replace function explorer.plug_log(p_actor uuid, p_who uuid, p_kind text, p_from date, p_to date, p_business uuid, p_before_at timestamptz, p_before_id text, p_limit integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_next jsonb; v_limit int := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_from timestamptz := p_from::timestamp at time zone 'America/Jamaica'; v_to timestamptz := (p_to + 1)::timestamp at time zone 'America/Jamaica';
  v_acts text[] := case p_kind when 'business' then array['approve', 'suspend', 'reopen'] when 'shop' then array['shop_ok', 'shop_no', 'asks_on'] when 'photo' then array['photo_ok', 'photo_no'] when 'part' then array['link'] end;
begin
  perform partners.need_roam(p_actor, false);
  with a as (
    select x.created_at as at, 'a' || x.id as id, x.actor_id, x.action, x.reason, x.business_id, x.stock_item_id, x.part_master_id, null::text as target, null::text as kind from partners.admin_action x
    where (p_kind is null or x.action = any (v_acts)) and (p_who is null or x.actor_id = p_who) and (p_business is null or x.business_id = p_business)
      and (v_from is null or x.created_at >= v_from) and (v_to is null or x.created_at < v_to)
      and (p_before_at is null or x.created_at < p_before_at or (x.created_at = p_before_at and ('a' || x.id) collate "C" < p_before_id collate "C"))
    order by x.created_at desc, ('a' || x.id) collate "C" desc limit v_limit + 1),
  p as (
    select x.at, 'p' || lpad(x.id::text, 19, '0') as id, x.actor_id, x.action, x.details as reason, null::uuid, null::uuid, null::uuid, x.target_id as target, x.kind from platform.admin_audit_log x
    where x.product = 'plug' and p_business is null and (p_kind is null or x.kind = p_kind) and (p_who is null or x.actor_id = p_who)
      and (v_from is null or x.at >= v_from) and (v_to is null or x.at < v_to)
      and (p_before_at is null or x.at < p_before_at or (x.at = p_before_at and ('p' || lpad(x.id::text, 19, '0')) collate "C" < p_before_id collate "C"))
    order by x.at desc, x.id desc limit v_limit + 1),
  r as (select b.*, row_number() over (order by b.at desc, b.id collate "C" desc) as n from (select * from a union all select * from p) b order by b.at desc, b.id collate "C" desc limit v_limit + 1)
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'at', r.at, 'who', partners.person_name(r.actor_id), 'action', r.action, 'reason', r.reason,
      'businessId', r.business_id, 'business', (select b.name from partners.business b where b.id = r.business_id),
      'item', (select i.name from partners.stock_item i where i.id = r.stock_item_id),
      'part', (select concat_ws(' ', m.manufacturer, m.name, m.oem_part_number) from public.part_master m where m.id = r.part_master_id),
      'target', case when r.action in ('staff_invite', 'staff_cancel_invite') then (select i.email from explorer.staff_invite i where i.id::text = r.target)
        when r.kind = 'staff' then partners.person_name(r.target::uuid) when r.kind = 'person' and r.target is not null then explorer.plug_name(r.target::uuid) end) order by r.n) filter (where r.n <= v_limit), '[]'),
    case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('beforeAt', r.at::text, 'beforeId', r.id)) filter (where r.n = v_limit)) -> 0 end
    into v_rows, v_next from r;
  return jsonb_build_object('actions', v_rows, 'next', v_next, 'people', (
    select coalesce(jsonb_agg(jsonb_build_object('userId', q.id, 'name', partners.person_name(q.id)) order by lower(partners.person_name(q.id)), q.id), '[]')
    from (select x.actor_id as id from partners.admin_action x where x.actor_id is not null union select x.actor_id from platform.admin_audit_log x where x.product = 'plug' and x.actor_id is not null) q));
end $$;
create or replace function partners.admin_needs(p_actor uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.need_roam(p_actor, false);
  return jsonb_build_object(
    'businesses', (select count(*) from partners.business b where b.status = 'waiting'),
    'shops', (select count(*) from (select 1 from partners.location l join partners.business b on b.id = l.business_id where l.status = 'open' and l.on_plug and l.lat is not null and b.status = 'approved'
      and l.plug_checked_for is distinct from partners.plug_print(l) and l.plug_refused_for is distinct from partners.plug_print(l) limit 1000) x),
    'photos', partners.admin_photos_to_check(p_actor, null, null, null) -> 'waiting',
    'unlinked', (select count(*) from (select 1 from partners.stock_item i join partners.business b on b.id = i.business_id and b.status <> 'closed' where i.part_master_id is null and i.archived_at is null limit 1000) x),
    'health', (explorer.health() ->> 'problems')::integer);
end $$;

-- 6. Only the server can call these ---------------------------------------------------------------
revoke all on function explorer.plug_name(uuid), explorer.note_look(uuid, text, text, text), explorer.plug_people(uuid, text, text, timestamptz, uuid, integer), explorer.plug_person(uuid, uuid), explorer.plug_suspend(uuid, uuid, text, text),
  explorer.plug_sign_out(uuid, uuid, text), explorer.plug_password_email(uuid, uuid, text), explorer.plug_password_email_sent(uuid, uuid, text), explorer.wanted_since(timestamptz), explorer.wanted_list(timestamptz, text, integer),
  explorer.plug_wanted(uuid, integer, text, integer), explorer.plug_wanted_one(uuid, text, integer), explorer.plug_jobs(), explorer.watch_jobs(), partners.job_note(text, boolean), explorer.health(), explorer.plug_health(uuid), explorer.plug_holds(uuid, integer),
  explorer.plug_asks_on(uuid, uuid, text), explorer.plug_overview(uuid) from public, anon, authenticated, service_role;
grant execute on function explorer.plug_people(uuid, text, text, timestamptz, uuid, integer), explorer.plug_person(uuid, uuid), explorer.plug_suspend(uuid, uuid, text, text), explorer.plug_sign_out(uuid, uuid, text),
  explorer.plug_password_email(uuid, uuid, text), explorer.plug_password_email_sent(uuid, uuid, text), explorer.plug_wanted(uuid, integer, text, integer), explorer.plug_wanted_one(uuid, text, integer), explorer.plug_health(uuid),
  explorer.plug_holds(uuid, integer), explorer.plug_asks_on(uuid, uuid, text), explorer.plug_overview(uuid), partners.job_note(text, boolean) to service_role;
notify pgrst, 'reload schema';

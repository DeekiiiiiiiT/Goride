-- Roam Plug Admin C: messages to people and businesses, and the settings (sections, support contacts, the scan limit).
-- Plan: docs/plans/plug-admin.md §6 rules 6 to 10 and 14, §7 and §8. Only adds. Only the server can call these.
-- Undo: unschedule plug-messages, drop private.invoke_plug_messages and the functions made here, put explorer.plug_jobs, explorer.health and
-- partners.home_tiles back from before, drop explorer.message_send, notification.message_id, explorer.message, explorer.contact and profile.country, delete the plug.go flag.

-- 1. Where a person uses Roam Plug --------------------------------------------------------------------
-- Said by the app when they choose one. Everyone so far is in the only country there is.
alter table explorer.profile add column country text references geo.country (code);
update explorer.profile set country = 'JM' where exists (select 1 from geo.country c where c.code = 'JM');
create index profile_news_idx on explorer.profile (country) where alert_news and suspended_at is null;

-- 2. Messages -------------------------------------------------------------------------------------------
create table explorer.message (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 60), body text not null check (length(body) between 1 and 160), link text,
  audience text not null check (audience in ('people', 'businesses')), country text not null references geo.country (code),
  status text not null default 'draft' check (status in ('draft', 'sending', 'sent', 'stopped')),
  version integer not null default 1, created_by uuid, at timestamptz not null default now(),
  tested_print text, tested_by uuid, tested_at timestamptz,
  sent_by uuid, sent_on date, total integer not null default 0, sent integer not null default 0, gave_up integer not null default 0, last_ok_at timestamptz,
  constraint message_link_fits check (link is null or (audience = 'people' and link in ('/parts/find', '/nearby', '/go', '/garage', '/fuel', '/garage/papers')) or (audience = 'businesses' and link in ('/stock', '/uploads/new', '/plug', '/holds', '/reorder'))),
  constraint message_sent_has_day check ((status = 'draft') = (sent_on is null))
);
-- One a day for each group and country, on that country's calendar. A stopped one counts: some of it went out.
create unique index message_one_a_day on explorer.message (audience, country, sent_on);
create index message_newest_idx on explorer.message (at desc, id desc);
create index message_sending_idx on explorer.message (id) where status = 'sending';
-- One row for each person and message, so nobody is ever on the list twice. For a business it is also the notice on their Home.
create table explorer.message_send (
  message_id uuid not null references explorer.message (id) on delete cascade, user_id uuid not null references auth.users (id) on delete cascade,
  state text not null default 'waiting' check (state in ('waiting', 'sending', 'sent', 'failed')), tries integer not null default 0,
  next_try_at timestamptz not null default now(), taken_until timestamptz, done_at timestamptz, seen_at timestamptz,
  primary key (message_id, user_id)
);
create index message_send_open_idx on explorer.message_send (message_id, next_try_at) where state in ('waiting', 'sending');
create index message_send_failed_idx on explorer.message_send (done_at) where state = 'failed';
create index message_send_user_idx on explorer.message_send (user_id);
alter table explorer.notification add column message_id uuid references explorer.message (id) on delete set null;
create unique index notification_message_idx on explorer.notification (message_id, user_id) where message_id is not null;

-- 3. How to reach Roam ----------------------------------------------------------------------------------
-- Empty: that button isn't shown. WhatsApp is kept the way the country writes a number, without a dial code.
create table explorer.contact (country text primary key references geo.country (code) on delete cascade, whatsapp text check (length(whatsapp) <= 20), email text check (length(email) <= 254), updated_at timestamptz not null default now(), updated_by uuid);
alter table explorer.message enable row level security;
alter table explorer.message_send enable row level security;
alter table explorer.contact enable row level security;
revoke all on explorer.message, explorer.message_send, explorer.contact from public, anon, authenticated, service_role;
-- The country packs are public and read this.
grant select on explorer.contact to service_role;
insert into public.platform_feature_flags (name, enabled) values ('plug.go', true) on conflict (name) do nothing;

-- 4. Who gets one ---------------------------------------------------------------------------------------
-- An account from an app that doesn't say its country yet is in the live one, while there is only one.
create function explorer.reach(p_audience text, p_country text) returns table (user_id uuid) language sql stable security definer set search_path = '' as $$
  select p.user_id from explorer.profile p join auth.users u on u.id = p.user_id and u.deleted_at is null
    where p_audience = 'people' and p.alert_news and p.suspended_at is null
      and (p.country = p_country or (p.country is null and (select count(*) = 1 and min(c.code) = p_country from geo.country c where c.status = 'live')))
  union select m.user_id from partners.member m join partners.business b on b.id = m.business_id and b.status = 'approved' and b.country = p_country join auth.users u on u.id = m.user_id and u.deleted_at is null
    where p_audience = 'businesses' and m.status = 'active' and m.role in ('owner', 'manager');
$$;
create function explorer.message_print(m explorer.message) returns text language sql immutable set search_path = '' as $$
  select md5(jsonb_build_array(m.title, m.body, m.link, m.audience, m.country)::text);
$$;
create function explorer.message_json(p_actor uuid, m explorer.message) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'title', m.title, 'body', m.body, 'link', m.link, 'audience', m.audience, 'country', m.country, 'countryName', (select c.name from geo.country c where c.code = m.country), 'status', m.status, 'version', m.version, 'at', m.at,
    'by', partners.person_name(coalesce(m.sent_by, m.created_by)), 'total', m.total, 'sent', m.sent, 'gaveUp', m.gave_up,
    'testedAt', case when m.status = 'draft' and m.tested_by = p_actor and m.tested_print = explorer.message_print(m) then m.tested_at end);
$$;
create function explorer.need_message(p_id uuid) returns explorer.message language plpgsql security definer set search_path = '' as $$
declare m explorer.message;
begin
  select * into m from explorer.message x where x.id = p_id for update;
  if m.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that message.'); end if;
  return m;
end $$;
create function explorer.need_draft(p_id uuid, p_version integer) returns explorer.message language plpgsql security definer set search_path = '' as $$
declare m explorer.message := explorer.need_message(p_id);
begin
  if m.status <> 'draft' then perform partners.fail('409', 'already_sent', format('%s already sent this.', partners.person_name(m.sent_by))); end if;
  if m.version is distinct from p_version then perform partners.fail('409', 'changed', 'Someone else changed this message. Open it again.'); end if;
  return m;
end $$;

-- 5. Write, test, send, stop ------------------------------------------------------------------------------
create function explorer.plug_messages(p_actor uuid, p_before_at timestamptz, p_before_id uuid, p_limit integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_limit int := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  perform partners.need_roam(p_actor, false);
  return (with r as (select m, m.at, m.id, row_number() over (order by m.at desc, m.id desc) as n from explorer.message m where p_before_id is null or (m.at, m.id) < (p_before_at, p_before_id) order by m.at desc, m.id desc limit v_limit + 1)
    select jsonb_build_object('messages', coalesce(jsonb_agg(explorer.message_json(p_actor, r.m) order by r.n) filter (where r.n <= v_limit), '[]'),
      'next', case when count(*) > v_limit then (jsonb_agg(jsonb_build_object('beforeAt', r.at::text, 'beforeId', r.id)) filter (where r.n = v_limit)) -> 0 end) from r);
end $$;
create function explorer.plug_message(p_actor uuid, p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m explorer.message;
begin
  perform partners.need_roam(p_actor, false);
  select * into m from explorer.message x where x.id = p_id;
  if m.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that message.'); end if;
  return explorer.message_json(p_actor, m);
end $$;
create function explorer.plug_reach(p_actor uuid, p_audience text, p_country text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.need_roam(p_actor, false);
  return jsonb_build_object('count', (select count(*) from explorer.reach(p_audience, p_country)), 'countries', (select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name) order by c.name), '[]') from geo.country c where c.status = 'live'));
end $$;
-- p_id empty: a new draft.
create function explorer.plug_save_message(p_actor uuid, p_id uuid, p_version integer, p_title text, p_body text, p_link text, p_audience text, p_country text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; m explorer.message;
begin
  perform explorer.need_owner(p_actor);
  v := partners.claim_request(p_actor, p_key, 'plug_save_message');
  if v is not null then return v; end if;
  if not exists (select 1 from geo.country c where c.code = p_country and c.status = 'live') then perform partners.fail('422', 'country', 'Pick a country.'); end if;
  if p_id is null then
    insert into explorer.message (title, body, link, audience, country, created_by) values (p_title, p_body, p_link, p_audience, p_country, p_actor) returning * into m;
    perform explorer.note_plug(p_actor, 'message_write', 'message', m.id::text, m.title);
  else
    m := explorer.need_draft(p_id, p_version);
    update explorer.message set title = p_title, body = p_body, link = p_link, audience = p_audience, country = p_country, version = version + 1, at = now() where id = p_id returning * into m;
    perform explorer.note_plug(p_actor, 'message_change', 'message', m.id::text, m.title);
  end if;
  return partners.finish_request(p_actor, p_key, explorer.message_json(p_actor, m));
end $$;
create function explorer.plug_drop_message(p_actor uuid, p_id uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; m explorer.message;
begin
  perform explorer.need_owner(p_actor);
  v := partners.claim_request(p_actor, p_key, 'plug_drop_message');
  if v is not null then return v; end if;
  m := explorer.need_message(p_id);
  if m.status <> 'draft' then perform partners.fail('409', 'already_sent', format('%s already sent this.', partners.person_name(m.sent_by))); end if;
  delete from explorer.message where id = p_id;
  perform explorer.note_plug(p_actor, 'message_delete', 'message', p_id::text, m.title);
  return partners.finish_request(p_actor, p_key, jsonb_build_object('id', p_id));
end $$;
-- To the person who asks. For people it is in their Alerts at once. For businesses the server sends an email, then says so with plug_message_tested.
create function explorer.plug_test_message(p_actor uuid, p_id uuid, p_version integer, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; m explorer.message; v_email text; v_said jsonb;
begin
  perform explorer.need_owner(p_actor);
  v := partners.claim_request(p_actor, p_key, 'plug_test_message');
  if v ? 'message' then return v; end if;
  m := explorer.need_draft(p_id, p_version);
  perform partners.need_limit('plug-message-test:' || p_actor, 10, 3600, 'That''s 10 tests this hour');
  v_said := jsonb_build_object('title', m.title, 'body', m.body, 'link', m.link, 'audience', m.audience);
  if m.audience = 'people' then
    if not exists (select 1 from explorer.profile p where p.user_id = p_actor) then perform partners.fail('409', 'no_plug', 'Open Roam Plug and sign in with this account first. The test goes to its Alerts.'); end if;
    insert into explorer.notification (user_id, title, body, kind, link) values (p_actor, m.title, m.body, 'news', m.link);
    return explorer.plug_message_tested(p_actor, p_id, explorer.message_print(m), p_key) || jsonb_build_object('push', v_said);
  end if;
  select u.email into v_email from auth.users u where u.id = p_actor;
  if nullif(v_email, '') is null then perform partners.fail('409', 'no_email', 'Your account has no email.'); end if;
  return jsonb_build_object('email', v_email, 'print', explorer.message_print(m), 'say', v_said);
end $$;
create function explorer.plug_message_tested(p_actor uuid, p_id uuid, p_print text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m explorer.message := explorer.need_message(p_id);
begin
  perform explorer.need_owner(p_actor);
  update explorer.message set tested_print = p_print, tested_by = p_actor, tested_at = now() where id = p_id and status = 'draft' returning * into m;
  perform explorer.note_plug(p_actor, 'message_test', 'message', p_id::text, m.title);
  return partners.finish_request(p_actor, p_key, jsonb_build_object('message', explorer.message_json(p_actor, m)));
end $$;
create function explorer.plug_send_message(p_actor uuid, p_id uuid, p_version integer, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; m explorer.message; v_day date; v_n integer;
begin
  perform explorer.need_owner(p_actor);
  v := partners.claim_request(p_actor, p_key, 'plug_send_message');
  if v is not null then return v; end if;
  m := explorer.need_draft(p_id, p_version);
  if m.tested_by is distinct from p_actor or m.tested_print is distinct from explorer.message_print(m) then perform partners.fail('409', 'test_first', 'Send it to yourself first.'); end if;
  select (now() at time zone c.time_zone)::date into v_day from geo.country c where c.code = m.country and c.status = 'live';
  if v_day is null then perform partners.fail('409', 'country', 'That country isn''t open.'); end if;
  -- Two at the same moment: the second waits here for the first, then finds the day taken.
  begin
    update explorer.message set status = 'sending', sent_on = v_day, sent_by = p_actor, at = now() where id = p_id;
  exception when unique_violation then
    perform partners.fail('409', 'one_a_day', case m.audience when 'people' then 'People here already got a message today. Send this one tomorrow.' else 'Businesses here already got a message today. Send this one tomorrow.' end);
  end;
  insert into explorer.message_send (message_id, user_id) select p_id, r.user_id from explorer.reach(m.audience, m.country) r;
  get diagnostics v_n = row_count;
  if v_n = 0 then perform partners.fail('409', 'nobody', 'Nobody would get this yet.'); end if;
  update explorer.message set total = v_n where id = p_id returning * into m;
  perform explorer.note_plug(p_actor, 'message_send', 'message', p_id::text, m.title);
  perform private.invoke_plug_messages();
  return partners.finish_request(p_actor, p_key, explorer.message_json(p_actor, m));
end $$;
-- What's left never goes, and one nobody opened yet goes from Alerts. A phone alert or an email that went can't be taken back.
create function explorer.plug_stop_message(p_actor uuid, p_id uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; m explorer.message;
begin
  perform explorer.need_owner(p_actor);
  v := partners.claim_request(p_actor, p_key, 'plug_stop_message');
  if v is not null then return v; end if;
  m := explorer.need_message(p_id);
  if m.status <> 'sending' then perform partners.fail('409', 'not_sending', case m.status when 'sent' then 'It already went to everyone.' when 'stopped' then 'It was already stopped.' else 'It isn''t being sent.' end); end if;
  update explorer.message set status = 'stopped' where id = p_id returning * into m;
  delete from explorer.message_send where message_id = p_id and state = 'waiting';
  delete from explorer.notification where message_id = p_id and read_at is null;
  perform explorer.note_plug(p_actor, 'message_stop', 'message', p_id::text, m.title);
  return partners.finish_request(p_actor, p_key, explorer.message_json(p_actor, m));
end $$;

-- 6. The sender --------------------------------------------------------------------------------------------
-- The message is locked first, by the sender and by Stop: a group is taken before the stop, or not at all.
-- People: written to Alerts here, in the same step as taking them. Only those with a phone set up are handed out.
create function explorer.take_message_sends(p_people integer, p_emails integer) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m explorer.message; v jsonb; v_done integer := 0; v_last integer; v_free integer; v_day timestamptz := partners.day_start(partners.today()); v_id uuid;
begin
  for v_id in select x.id from explorer.message x where x.status = 'sending' order by x.at, x.id loop
    select * into m from explorer.message x where x.id = v_id and x.status = 'sending' for update;
    continue when m.id is null;
    -- A run that never came back. The alert is in the app and may have reached the phone, so it isn't sent again. An email carries its own key: a repeat can't arrive twice.
    if m.audience = 'people' then
      update explorer.message_send set state = 'sent', done_at = now(), taken_until = null where message_id = v_id and state = 'sending' and taken_until < now();
      get diagnostics v_done = row_count;
      with t as (select s.user_id from explorer.message_send s where s.message_id = v_id and s.state = 'waiting' and s.next_try_at <= now() order by s.next_try_at, s.user_id limit least(greatest(p_people, 1), 1000)),
        p as (select t.user_id, exists (select 1 from explorer.push_subscription x where x.user_id = t.user_id) as phone from t),
        n as (insert into explorer.notification (user_id, title, body, kind, link, message_id) select p.user_id, m.title, m.body, 'news', m.link, v_id from p join explorer.profile f on f.user_id = p.user_id on conflict do nothing),
        u as (update explorer.message_send s set state = case when p.phone then 'sending' else 'sent' end, tries = s.tries + 1, taken_until = case when p.phone then now() + interval '5 minutes' end, done_at = case when not p.phone then now() end
          from p where s.message_id = v_id and s.user_id = p.user_id returning s.user_id, p.phone)
      select coalesce(jsonb_agg(jsonb_build_object('userId', u.user_id)) filter (where u.phone), '[]'), count(*) filter (where not u.phone) into v, v_last from u;
      v_done := v_done + v_last;
    else
      update explorer.message_send set state = 'waiting', next_try_at = now(), taken_until = null where message_id = v_id and state = 'sending' and taken_until < now();
      -- The email service has a day's limit. These share it with the morning emails and stop at 400, so shops still get theirs.
      perform pg_advisory_xact_lock(hashtextextended('partners.morning_emails', 0));
      v_free := 400 - coalesce((select c.count from partners.rate_count c where c.key = 'morning-emails:sent' and c.window_start = v_day), 0);
      if v_free <= 0 then update explorer.message_send set next_try_at = v_day + interval '1 day 8 hours' where message_id = v_id and state = 'waiting' and next_try_at <= now(); continue; end if;
      with t as (select s.user_id from explorer.message_send s where s.message_id = v_id and s.state = 'waiting' and s.next_try_at <= now() order by s.next_try_at, s.user_id limit least(greatest(p_emails, 1), 100, v_free)),
        p as (select t.user_id, nullif(btrim(u.email), '') as email from t join auth.users u on u.id = t.user_id),
        u as (update explorer.message_send s set state = case when p.email is not null then 'sending' else 'sent' end, tries = s.tries + 1, taken_until = case when p.email is not null then now() + interval '5 minutes' end, done_at = case when p.email is null then now() end
          from p where s.message_id = v_id and s.user_id = p.user_id returning s.user_id, p.email)
      select coalesce(jsonb_agg(jsonb_build_object('userId', u.user_id, 'email', u.email)) filter (where u.email is not null), '[]'), count(*) filter (where u.email is null) into v, v_done from u;
      if jsonb_array_length(v) > 0 then
        insert into partners.rate_count as c (key, window_start, count) values ('morning-emails:sent', v_day, jsonb_array_length(v)) on conflict (key, window_start) do update set count = c.count + excluded.count;
      end if;
    end if;
    if v_done > 0 then update explorer.message set sent = sent + v_done, last_ok_at = now() where id = v_id; end if;
    perform explorer.close_message(v_id);
    if jsonb_array_length(v) > 0 or v_done > 0 then
      return jsonb_build_object('id', v_id, 'audience', m.audience, 'title', m.title, 'body', m.body, 'link', m.link, 'to', v);
    end if;
  end loop;
  return null;
end $$;
-- Sent when nobody is left on the list. Someone who deleted their account is off it.
create function explorer.close_message(p_id uuid) returns void language sql security definer set search_path = '' as $$
  update explorer.message m set status = 'sent' where m.id = p_id and m.status = 'sending' and not exists (select 1 from explorer.message_send s where s.message_id = p_id and s.state in ('waiting', 'sending'));
$$;
-- How a group went. One that didn't get through waits longer each time, and is given up after 5.
create function explorer.finish_message_sends(p_id uuid, p_ok uuid[], p_bad uuid[]) returns void language plpgsql security definer set search_path = '' as $$
declare v_ok integer; v_gave integer;
begin
  perform 1 from explorer.message m where m.id = p_id for update;
  update explorer.message_send set state = 'sent', done_at = now(), taken_until = null where message_id = p_id and user_id = any (p_ok) and state = 'sending';
  get diagnostics v_ok = row_count;
  -- Stopped meanwhile: there is no next try.
  delete from explorer.message_send s using explorer.message m where m.id = p_id and m.status <> 'sending' and s.message_id = p_id and s.user_id = any (p_bad) and s.state = 'sending';
  update explorer.message_send set state = 'failed', done_at = now(), taken_until = null where message_id = p_id and user_id = any (p_bad) and state = 'sending' and tries >= 5;
  get diagnostics v_gave = row_count;
  update explorer.message_send set state = 'waiting', taken_until = null, next_try_at = now() + make_interval(mins => (2 ^ tries)::integer) where message_id = p_id and user_id = any (p_bad) and state = 'sending';
  update explorer.message set sent = sent + v_ok, gave_up = gave_up + v_gave, last_ok_at = case when v_ok > 0 then now() else last_ok_at end where id = p_id;
  perform explorer.close_message(p_id);
end $$;
-- Something to do now: someone's turn, a run that never came back, or a message whose last person left.
create function explorer.messages_due() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from explorer.message m where m.status = 'sending' and (not exists (select 1 from explorer.message_send s where s.message_id = m.id and s.state in ('waiting', 'sending'))
    or exists (select 1 from explorer.message_send s where s.message_id = m.id and ((s.state = 'waiting' and s.next_try_at <= now()) or (s.state = 'sending' and s.taken_until < now())))));
$$;
do $do$
declare
  v_base text := case
    when (select system_identifier from pg_catalog.pg_control_system()) = 7630662454903312404
      then 'https://csfllzzastacofsvcdsc.supabase.co'
    else 'http://kong:8000'
  end;
begin
  execute replace($fn$
create function private.invoke_plug_messages() returns bigint language plpgsql security definer set search_path = '' as $f$
declare secret text; req_id bigint;
begin
  if not explorer.messages_due() then return null; end if;
  select value into secret from private.fleet_ops_secrets where name = 'fleet_cron_secret';
  if secret is null or length(secret) < 8 then raise exception 'fleet_cron_secret missing'; end if;
  select net.http_post(
    url := '__BASE__/functions/v1/explorer/jobs/messages',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Fleet-Cron-Secret', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 90000
  ) into req_id;
  return req_id;
end $f$;
$fn$, '__BASE__', v_base);
end $do$;
revoke all on function private.invoke_plug_messages() from public, anon, authenticated, service_role;
select cron.schedule('plug-messages', '* * * * *', 'select private.invoke_plug_messages()');
-- The list of who goes after 30 days. The totals stay on the message.
create function explorer.tidy_messages() returns void language sql security definer set search_path = '' as $$
  delete from explorer.message_send s using explorer.message m where m.id = s.message_id and m.status in ('sent', 'stopped') and m.at < now() - interval '30 days';
$$;
select cron.schedule('plug-messages-clean', '35 8 * * *', 'select explorer.tidy_messages()');

-- 7. A business sees it on its Home ---------------------------------------------------------------------------
create function partners.my_notice(p_actor uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'title', m.title, 'body', m.body, 'link', m.link) from explorer.message_send s join explorer.message m on m.id = s.message_id and m.audience = 'businesses' and m.status in ('sending', 'sent')
    where s.user_id = p_actor and s.seen_at is null order by m.at desc, m.id limit 1;
$$;
create function partners.see_notice(p_actor uuid, p_id uuid) returns void language sql security definer set search_path = '' as $$
  -- The older ones too: closing one never brings up last week's.
  update explorer.message_send s set seen_at = now() from explorer.message m, explorer.message o where o.id = p_id and m.id = s.message_id and m.audience = 'businesses' and m.at <= o.at and s.user_id = p_actor and s.seen_at is null;
$$;
create or replace function partners.home_tiles(p_actor uuid, p_business uuid, p_shop uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role text;
begin
  v_role := partners.read_role(p_actor, p_business);
  return partners.stock_summary(p_business, p_shop) || jsonb_build_object('count', partners.running_count(p_business, p_shop), 'holds', partners.hold_totals(p_business, p_shop),
      'late', (select count(*) from partners.late_sale s where s.business_id = p_business and (p_shop is null or s.location_id = p_shop) and s.status = 'waiting'))
    || case when v_role = 'staff' then '{}' else jsonb_build_object('added', (select count(*) from jsonb_array_elements(partners.asks_json(p_business, null)) a where a ->> 'state' = 'added'), 'notice', partners.my_notice(p_actor)) end;
end $$;

-- 8. Settings ---------------------------------------------------------------------------------------------------
create function explorer.plug_settings(p_actor uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.need_roam(p_actor, false);
  return jsonb_build_object(
    'sections', (select coalesce(jsonb_agg(jsonb_build_object('name', f.name, 'on', f.enabled, 'since', case when not f.enabled then f.updated_at end) order by f.name), '[]') from public.platform_feature_flags f where f.name in ('plug.map_it', 'plug.fuel_log', 'plug.garage', 'plug.documents', 'plug.parts', 'plug.go')),
    'contacts', (select coalesce(jsonb_agg(jsonb_build_object('country', c.code, 'name', c.name, 'example', c.phone_example, 'dialCode', c.dial_code, 'whatsapp', x.whatsapp, 'email', x.email) order by c.name), '[]') from geo.country c left join explorer.contact x on x.country = c.code where c.status = 'live'),
    'scans', explorer.health() -> 'scans');
end $$;
create function explorer.plug_set_section(p_actor uuid, p_name text, p_on boolean, p_reason text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_was boolean;
begin
  perform explorer.need_owner(p_actor);
  v := partners.claim_request(p_actor, p_key, 'plug_set_section');
  if v is not null then return v; end if;
  if p_name not in ('plug.map_it', 'plug.fuel_log', 'plug.garage', 'plug.documents', 'plug.parts', 'plug.go') then perform partners.fail('404', 'not_found', 'We couldn''t find that section.'); end if;
  if not p_on and nullif(btrim(p_reason), '') is null then perform partners.fail('422', 'reason', 'Say why.'); end if;
  select f.enabled into v_was from public.platform_feature_flags f where f.name = p_name for update;
  if v_was = p_on then perform partners.fail('409', 'already_checked', case when p_on then 'It''s already on.' else 'It''s already off.' end); end if;
  insert into public.platform_feature_flags (name, enabled) values (p_name, p_on) on conflict (name) do update set enabled = excluded.enabled, updated_at = now();
  perform explorer.note_plug(p_actor, case when p_on then 'section_on' else 'section_off' end, 'settings', p_name,
    (select x.label from (values ('plug.map_it', 'Add a place'), ('plug.fuel_log', 'Fuel'), ('plug.garage', 'Vehicle'), ('plug.documents', 'Papers'), ('plug.parts', 'Parts'), ('plug.go', 'Go')) x (name, label) where x.name = p_name) || case when p_on then '' else ': ' || btrim(p_reason) end);
  return partners.finish_request(p_actor, p_key, jsonb_build_object('name', p_name, 'on', p_on));
end $$;
create function explorer.plug_set_contact(p_actor uuid, p_country text, p_whatsapp text, p_email text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_phone text; v_name text; v_like text;
begin
  perform explorer.need_owner(p_actor);
  v := partners.claim_request(p_actor, p_key, 'plug_set_contact');
  if v is not null then return v; end if;
  select c.name, c.phone_example into v_name, v_like from geo.country c where c.code = p_country and c.status = 'live';
  if v_name is null then perform partners.fail('404', 'not_found', 'We couldn''t find that country.'); end if;
  if nullif(btrim(p_whatsapp), '') is not null then
    v_phone := partners.local_phone(p_country, p_whatsapp);
    if v_phone is null then perform partners.fail('422', 'whatsapp', format('Check the WhatsApp number. It looks like %s.', v_like)); end if;
  end if;
  insert into explorer.contact (country, whatsapp, email, updated_by) values (p_country, v_phone, nullif(btrim(p_email), ''), p_actor)
    on conflict (country) do update set whatsapp = excluded.whatsapp, email = excluded.email, updated_by = excluded.updated_by, updated_at = now();
  perform explorer.note_plug(p_actor, 'contact_change', 'settings', p_country, v_name);
  return partners.finish_request(p_actor, p_key, jsonb_build_object('country', p_country, 'whatsapp', v_phone, 'email', nullif(btrim(p_email), '')));
end $$;
create function explorer.plug_set_scans(p_actor uuid, p_most integer, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_was integer;
begin
  perform explorer.need_owner(p_actor);
  v := partners.claim_request(p_actor, p_key, 'plug_set_scans');
  if v is not null then return v; end if;
  select s.paper_reads_a_day into v_was from explorer.app_setting s for update;
  update explorer.app_setting set paper_reads_a_day = p_most where only_row;
  if v_was <> p_most then perform explorer.note_plug(p_actor, 'scans_change', 'settings', null, format('%s to %s', v_was, p_most)); end if;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('most', p_most));
end $$;

-- 9. Health knows about messages ------------------------------------------------------------------------------------
-- As before, with the two new jobs, and with messages nobody could be given. Their grants stay.
create or replace function explorer.plug_jobs() returns table (job text, quiet interval) language sql immutable set search_path = '' as $$
  values ('partners-morning-list', interval '26 hours'), ('partners-morning-email', '30 minutes'), ('partners-morning-push', '30 minutes'), ('partners-hold-asks', '30 minutes'), ('plug-daily-alerts', '26 hours'), ('plug-messages', '10 minutes'),
    ('partners-closing-notice', '3 hours'), ('partners-photo-clean-up', '26 hours'), ('partners-clean-up', '26 hours'), ('partners-old-businesses', '26 hours'), ('plug-paper-reads-clean', '3 hours'), ('plug-messages-clean', '26 hours');
$$;
create or replace function explorer.health() returns jsonb language sql stable security definer set search_path = '' as $$
  with e as (select min(m.created_at) filter (where m.bad) as since, count(*) filter (where m.bad) as bad, count(*) filter (where m.stuck) as stuck, max(m.created_at) filter (where m.bad) as last_bad, max(m.sent_at) as last_ok
      from (select x.created_at, x.sent_at, x.status = 'failed' or s.stuck as bad, s.stuck from partners.morning_email x cross join lateral (select x.status in ('waiting', 'sending') and x.created_at < now() - interval '30 minutes' as stuck) s where x.created_at > now() - interval '24 hours'
        union all select coalesce(n.gave_up_at, n.sent_at), n.sent_at, n.gave_up_at is not null, false from partners.cleanup_notice n where coalesce(n.gave_up_at, n.sent_at) > now() - interval '24 hours'
        union all select s.done_at, null, true, false from explorer.message_send s join explorer.message x on x.id = s.message_id and x.audience = 'businesses' where s.state = 'failed' and s.done_at > now() - interval '24 hours'
        union all select x.last_ok_at, x.last_ok_at, false, false from explorer.message x where x.audience = 'businesses' and x.last_ok_at > now() - interval '24 hours') m),
  a as (select min(m.at) filter (where m.bad) as since, count(*) filter (where m.bad) as bad, 0::bigint as stuck, max(m.at) filter (where m.bad) as last_bad, max(m.at) filter (where m.ok) as last_ok from (
      select n.created_at as at, n.done_at is null and n.tries >= 5 as bad, n.done_at is not null as ok from partners.ask_notice n where n.created_at > now() - interval '24 hours'
      union all select p.created_at, p.status = 'failed', p.status = 'sent' from partners.morning_push p where p.created_at > now() - interval '24 hours'
        union all select s.done_at, true, false from explorer.message_send s join explorer.message x on x.id = s.message_id and x.audience = 'people' where s.state = 'failed' and s.done_at > now() - interval '24 hours'
        union all select x.last_ok_at, false, true from explorer.message x where x.audience = 'people' and x.last_ok_at > now() - interval '24 hours') m),
  g as (select 'emails' as what, e.* from e union all select 'alerts', a.* from a),
  s as (select (select count(*) from explorer.paper_read r where r.created_at > now() - interval '24 hours') as used, coalesce((select x.paper_reads_a_day from explorer.app_setting x), 0) as most),
  j as (select p.job, d.last_at, least(d.failing_since, d.call_failing_since) as failing_since, w.at as watched, case when c.jobid is null then 'missing' when w.at < now() - interval '30 minutes' then 'stopped' when d.job is null then 'new' when coalesce(d.failing_since, d.call_failing_since) is not null then 'broken' when d.last_at < now() - p.quiet then 'late' else 'fine' end as state, row_number() over () as n
    from explorer.plug_jobs() p cross join explorer.job_watch w left join explorer.job_seen d on d.job = p.job left join cron.job c on c.jobname = p.job and c.active)
  select x.v || jsonb_build_object('problems', (select count(*) from jsonb_each(x.v - 'jobs') t where t.value ->> 'state' in ('broken', 'full')) + case when (select bool_or(j.state = 'stopped') from j) then 1 else (select count(*) from j where j.state in ('missing', 'broken', 'late')) end)
  from (select (select jsonb_object_agg(g.what, jsonb_build_object('state', case when g.bad = 0 then 'fine' when g.stuck > 0 or g.last_ok is null or g.last_ok < g.last_bad then 'broken' else 'some' end, 'since', case when g.bad > 0 then g.since end, 'count', g.bad)) from g)
    || jsonb_build_object('scans', (select jsonb_build_object('state', case when s.used >= s.most then 'full' else 'fine' end, 'used', s.used, 'most', s.most) from s),
      'jobs', (select jsonb_agg(jsonb_build_object('job', j.job, 'state', j.state, 'lastAt', j.last_at, 'since', case j.state when 'broken' then j.failing_since when 'late' then j.last_at when 'stopped' then j.watched end) order by j.n) from j)) as v) x;
$$;

-- 10. Only the server can call these --------------------------------------------------------------------------------
do $do$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname as name, n.nspname as home from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where (n.nspname = 'explorer' and p.proname in ('reach', 'message_print', 'message_json', 'need_message', 'need_draft', 'plug_messages', 'plug_message', 'plug_reach', 'plug_save_message', 'plug_drop_message', 'plug_test_message', 'plug_message_tested', 'plug_send_message', 'plug_stop_message',
          'take_message_sends', 'close_message', 'finish_message_sends', 'messages_due', 'tidy_messages', 'plug_settings', 'plug_set_section', 'plug_set_contact', 'plug_set_scans'))
        or (n.nspname = 'partners' and p.proname in ('my_notice', 'see_notice')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
    if f.name like 'plug%' or f.name in ('take_message_sends', 'finish_message_sends', 'see_notice') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $do$;
notify pgrst, 'reload schema';

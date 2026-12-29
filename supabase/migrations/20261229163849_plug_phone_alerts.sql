-- Roam Plug: alerts in the phone app (docs/plans/plug-website.md §17).
-- Only adds, so the live server keeps working until the new one is out.
-- Undo: run take_message_sends from 20261227133147 again, then drop the five new functions and the table.

-- A phone that can get alerts. session_id = the sign-in it belongs to: when that sign-in ends, the alerts end.
-- It goes with the profile, which account deletion removes.
create table explorer.phone (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references explorer.profile (user_id) on delete cascade,
  session_id uuid not null unique,
  token text not null unique check (length(token) between 20 and 4096),
  app_version integer not null default 0 check (app_version >= 0),
  seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index phone_user_idx on explorer.phone (user_id);
create index phone_seen_idx on explorer.phone (seen_at);
alter table explorer.phone enable row level security;
revoke all on explorer.phone from public, anon, authenticated, service_role;

-- Saves this phone for this person and sign-in, or moves it to them. One sign-in is one phone: a new token replaces the old one.
create function explorer.save_phone(p_user uuid, p_session uuid, p_token text, p_version integer) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not partners.signed_in(p_user, p_session) then return false; end if;
  -- One at a time for a token and for a sign-in, always in this order.
  perform pg_advisory_xact_lock(hashtextextended('explorer.phone:' || p_token, 0));
  perform pg_advisory_xact_lock(hashtextextended('explorer.phone:' || p_session::text, 0));
  delete from explorer.phone where session_id = p_session and token <> p_token;
  insert into explorer.phone (user_id, session_id, token, app_version) values (p_user, p_session, p_token, p_version)
    on conflict (token) do update set user_id = excluded.user_id, session_id = excluded.session_id, app_version = excluded.app_version, seen_at = now();
  -- Not opened for 90 days, or signed out from somewhere else: gone. Ten phones is enough for anyone.
  delete from explorer.phone where seen_at < now() - interval '90 days';
  delete from explorer.phone p where p.user_id = p_user and not partners.signed_in(p.user_id, p.session_id);
  delete from explorer.phone where id in (select id from explorer.phone where user_id = p_user order by seen_at desc, id offset 10);
  return true;
end $$;

create function explorer.forget_phone(p_token text) returns void language sql security definer set search_path = '' as $$
  delete from explorer.phone where token = p_token;
$$;

-- Where to send someone's alerts: only phones still signed in as them.
create function explorer.phones_to_tell(p_user uuid) returns table (token text) language sql stable security definer set search_path = '' as $$
  select p.token from explorer.phone p where p.user_id = p_user and p.seen_at > now() - interval '90 days' and partners.signed_in(p.user_id, p.session_id);
$$;

-- For "Download my data".
create function explorer.my_phones(p_user uuid) returns table (app_version integer, seen_at timestamptz, created_at timestamptz) language sql stable security definer set search_path = '' as $$
  select p.app_version, p.seen_at, p.created_at from explorer.phone p where p.user_id = p_user order by p.created_at;
$$;

create function explorer.can_alert(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from explorer.push_subscription x where x.user_id = p_user) or exists (select 1 from explorer.phones_to_tell(p_user));
$$;

-- As before, but a phone with the app counts too.
create or replace function explorer.take_message_sends(p_people integer, p_emails integer) returns jsonb language plpgsql security definer set search_path = '' as $$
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
        p as (select t.user_id, explorer.can_alert(t.user_id) as phone from t),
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

do $$
declare f text;
begin
  foreach f in array array['save_phone(uuid, uuid, text, integer)', 'forget_phone(text)', 'phones_to_tell(uuid)', 'my_phones(uuid)', 'can_alert(uuid)'] loop
    execute 'revoke all on function explorer.' || f || ' from public, anon, authenticated, service_role';
    execute 'grant execute on function explorer.' || f || ' to service_role';
  end loop;
end $$;

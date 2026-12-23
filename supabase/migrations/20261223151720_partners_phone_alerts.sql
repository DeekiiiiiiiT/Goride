-- Roam Plug Partners: the morning alert on a phone (Android app).
-- Plan: docs/plans/plug-partners-auto-parts.md §16.23, rules P1-103 to P1-109.
-- The new column has a default and the email part is unchanged, so the live app and server keep working until theirs are out.
-- Undo: unschedule partners-morning-push, drop the new functions, tables and column, then run prepare_morning_emails from
-- 20261222234943 and delete_own_account from 20261222150511 again.

-- 1. Tables ---------------------------------------------------------------------------------------
alter table partners.member add column morning_push boolean not null default false;

-- A phone that can get alerts. session_id = the sign-in it belongs to: when that sign-in ends, the alerts end.
create table partners.phone (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  session_id uuid not null unique,
  token text not null unique check (length(token) between 20 and 4096),
  app_version integer not null default 0 check (app_version >= 0),
  seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index phone_user_idx on partners.phone (user_id);

-- One row for each person's phone, business and morning. No text and no names.
create table partners.morning_push (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references partners.member (id) on delete cascade,
  phone_id uuid not null references partners.phone (id) on delete cascade,
  day date not null,
  status text not null default 'waiting' check (status in ('waiting', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  next_try_at timestamptz not null default now(),
  taken_at timestamptz,
  ends_at timestamptz not null, -- 10:00 am: never sent after it
  created_at timestamptz not null default now(),
  unique (member_id, phone_id, day)
);
create index morning_push_open_idx on partners.morning_push (next_try_at) where status in ('waiting', 'sending');
create index morning_push_phone_idx on partners.morning_push (phone_id);

do $$
declare t text;
begin
  foreach t in array array['phone', 'morning_push'] loop
    execute format('alter table partners.%I enable row level security', t);
    execute format('revoke all on partners.%I from public, anon, authenticated, service_role', t);
  end loop;
end $$;

-- 2. Phones ---------------------------------------------------------------------------------------
create function partners.signed_in(p_user uuid, p_session uuid) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from auth.sessions s where s.id = p_session and s.user_id = p_user and (s.not_after is null or s.not_after > now()));
$$;

-- Saves this phone for this person and sign-in, or moves it to them. One sign-in is one phone: a new token replaces the old one.
create function partners.save_phone(p_actor uuid, p_session uuid, p_token text, p_version integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not partners.signed_in(p_actor, p_session) then perform partners.fail('401', 'signed_out', 'Please sign in again.'); end if;
  perform pg_advisory_xact_lock(hashtextextended('partners.phone:' || p_session::text, 0));
  delete from partners.phone where session_id = p_session and token <> p_token;
  -- What was waiting for the last person on this phone goes with them.
  delete from partners.phone where token = p_token and user_id <> p_actor;
  insert into partners.phone (user_id, session_id, token, app_version) values (p_actor, p_session, p_token, p_version)
    on conflict (token) do update set session_id = excluded.session_id, app_version = excluded.app_version, seen_at = now()
      where phone.user_id = excluded.user_id;
  -- Enough for anyone; keeps a stolen sign-in from filling the table.
  delete from partners.phone where id in (select id from partners.phone where user_id = p_actor order by seen_at desc, id offset 10);
end $$;

create function partners.forget_phone(p_token text) returns void language sql security definer set search_path = '' as $$
  delete from partners.phone where token = p_token;
$$;

-- For a test: is it one of their own phones, and can they get alerts at all?
create function partners.my_phone(p_actor uuid, p_token text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from partners.member m join partners.business b on b.id = m.business_id and b.status <> 'closed'
      where m.user_id = p_actor and m.status = 'active' and m.role <> 'staff') then
    perform partners.fail('403', 'not_allowed', 'Only owners and managers can do this.');
  end if;
  if not exists (select 1 from partners.phone p where p.token = p_token and p.user_id = p_actor and partners.signed_in(p.user_id, p.session_id)) then
    perform partners.fail('404', 'not_found', 'We couldn''t find that.');
  end if;
end $$;

-- 3. The switches ---------------------------------------------------------------------------------
create function partners.wants_morning_push(m partners.member) returns boolean language sql immutable set search_path = '' as $$
  select m.status = 'active' and m.role <> 'staff' and m.morning_push;
$$;

create function partners.get_morning_alerts(p_actor uuid, p_business uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.need_reports(p_actor, p_business);
  return (select jsonb_build_object('email', partners.wants_morning_email(m), 'push', m.morning_push,
      'phones', (select count(*) from partners.phone p where p.user_id = p_actor and partners.signed_in(p.user_id, p.session_id)))
    from partners.member m where m.business_id = p_business and m.user_id = p_actor);
end $$;

-- A person's own setting, so it also works while the business is suspended.
create function partners.set_morning_push(p_actor uuid, p_business uuid, p_on boolean, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform partners.need_member(p_actor, p_business, 'manager', true);
  v := partners.claim_request(p_actor, p_key, 'morning_push');
  if v is not null then return v; end if;
  update partners.member set morning_push = p_on where business_id = p_business and user_id = p_actor;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('push', p_on));
end $$;

-- 4. The morning ----------------------------------------------------------------------------------
-- The same as before with the phones added: same moment, same new parts. Still answers how many emails.
create or replace function partners.prepare_morning_emails() returns integer language plpgsql security definer set search_path = '' as $$
declare v_day date := partners.today(); b record; v_new integer; v_n integer; v_all integer := 0;
begin
  insert into partners.rate_count (key, window_start, count) values ('morning-emails:prepared', partners.day_start(v_day), 1) on conflict do nothing;
  if not found then return 0; end if;
  delete from partners.phone where seen_at < now() - interval '90 days';
  delete from partners.morning_push where created_at < now() - interval '30 days';
  for b in select x.id from partners.business x where x.status in ('waiting', 'approved') order by x.id loop
    begin
      create temp table if not exists morning_list (item_id uuid primary key, state text not null) on commit drop;
      truncate pg_temp.morning_list;
      insert into pg_temp.morning_list select r.item_id, r.state from partners.reorder_rows(b.id, 30, null) r;
      delete from partners.reorder_seen s using partners.stock_item i where i.id = s.stock_item_id and i.business_id = b.id
        and not exists (select 1 from pg_temp.morning_list t where t.item_id = s.stock_item_id);
      select count(*) into v_new from pg_temp.morning_list t left join partners.reorder_seen s on s.stock_item_id = t.item_id
        where s.stock_item_id is null or (t.state = 'out' and s.state <> 'out');
      insert into partners.reorder_seen as s (stock_item_id, state) select t.item_id, t.state from pg_temp.morning_list t
        on conflict (stock_item_id) do update set state = excluded.state, since = case when excluded.state = 'out' then now() else s.since end
        where s.state <> excluded.state;
      if v_new > 0 then
        insert into partners.morning_email (business_id, member_id, day, new_items)
          select b.id, m.id, v_day, v_new from partners.member m where m.business_id = b.id and partners.wants_morning_email(m)
            and not exists (select 1 from partners.morning_email e where e.member_id = m.id and e.status = 'waiting')
          on conflict do nothing;
        get diagnostics v_n = row_count; v_all := v_all + v_n;
        insert into partners.morning_push (member_id, phone_id, day, ends_at)
          select m.id, p.id, v_day, partners.day_start(v_day) + interval '10 hours' from partners.member m join partners.phone p on p.user_id = m.user_id and partners.signed_in(p.user_id, p.session_id)
          where m.business_id = b.id and partners.wants_morning_push(m)
          on conflict do nothing;
      end if;
    exception when others then
      raise warning 'morning email: business % left out (%)', b.id, sqlstate; -- the others still get theirs
    end;
  end loop;
  return v_all;
end $$;

-- Hands over up to 100 alerts and marks them sending. Everyone is checked again here. A run that stopped halfway is taken over
-- after 10 minutes: the phone replaces a message it already shows. Nothing goes out after 10:00 am.
create function partners.take_morning_pushes() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_day date := partners.today(); g record; v_new integer; v_out jsonb := '[]'; v jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('partners.morning_pushes', 0));
  update partners.morning_push set status = case when attempts >= 3 or ends_at <= now() then 'failed' else 'waiting' end
    where status = 'sending' and taken_at < now() - interval '10 minutes';
  update partners.morning_push set status = 'failed' where status = 'waiting' and ends_at <= now();
  for g in select m.business_id, array_agg(x.id) as ids
      from (select w.id, w.member_id from partners.morning_push w where w.status = 'waiting' and w.next_try_at <= now() order by w.next_try_at, w.id limit 100) x
      join partners.member m on m.id = x.member_id group by m.business_id loop
    select count(*) into v_new from partners.reorder_rows(g.business_id, 30, null) r
      where exists (select 1 from partners.reorder_seen s where s.stock_item_id = r.item_id and s.since >= partners.day_start(v_day));
    with going as (
      update partners.morning_push x set status = 'sending', attempts = x.attempts + 1, taken_at = now()
        from partners.member m join partners.business b on b.id = m.business_id and b.status in ('waiting', 'approved')
          join partners.phone p on p.user_id = m.user_id
        where v_new > 0 and x.id = any (g.ids) and m.id = x.member_id and p.id = x.phone_id
          and partners.wants_morning_push(m) and partners.signed_in(p.user_id, p.session_id)
        returning x.id, p.token, b.id as business_id, b.name, m.user_id
    )
    select jsonb_agg(jsonb_build_object('id', go.id, 'token', go.token, 'businessId', go.business_id, 'new', v_new,
        'business', case when (select count(*) from partners.member o join partners.business c on c.id = o.business_id and c.status <> 'closed'
          where o.user_id = go.user_id and o.status = 'active') > 1 then go.name end)) into v from going go;
    v_out := v_out || coalesce(v, '[]');
    -- Left, turned it off, signed out, or nothing new is left to buy.
    delete from partners.morning_push where id = any (g.ids) and status = 'waiting';
  end loop;
  return v_out;
end $$;

-- sent; gone = Google no longer knows the phone; failed = again after 5 minutes, then 15, then never.
create function partners.finish_morning_push(p_id uuid, p_result text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_result = 'gone' then
    delete from partners.phone p using partners.morning_push x where x.id = p_id and x.status = 'sending' and p.id = x.phone_id;
    return;
  end if;
  update partners.morning_push set
    status = case when p_result = 'sent' then 'sent' when attempts >= 3 then 'failed' else 'waiting' end,
    next_try_at = case when p_result = 'sent' then next_try_at else now() + case when attempts = 1 then interval '5 minutes' else interval '15 minutes' end end
  where id = p_id and status = 'sending';
end $$;

-- 5. Delete my account ----------------------------------------------------------------------------
-- The same function as in 20261222150511 with the phones added.
create or replace function platform.delete_own_account(p_user uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_check jsonb;
  v_files text[] := '{}';
  v_closed integer := 0;
  v_memberships integer := 0;
  v_driver_rows integer := 0;
  v_personal_keys text[] := array[
    'address', 'addressDocUrl', 'avatarUrl', 'bankInfo', 'contactInfo', 'controlNumber', 'dob',
    'email', 'homeAddress', 'homeLat', 'homeLng', 'homePinSource', 'licenseBackUrl', 'licenseClass',
    'licenseExpiry', 'licenseFrontUrl', 'licenseNumber', 'licenseToDrive', 'licenseUrl', 'nationality',
    'originalIssueDate', 'phone', 'proofOfAddressType', 'proofOfAddressUrl'
  ];
begin
  if p_user is null then
    raise exception 'user required';
  end if;

  -- Serialise two deletes of the same person (double tap, two phones).
  perform pg_advisory_xact_lock(hashtextextended('delete_own_account:' || p_user::text, 0));

  v_check := platform.account_deletion_check(p_user);
  if not coalesce((v_check ->> 'canDelete')::boolean, false) then
    return v_check || jsonb_build_object('deleted', false);
  end if;

  -- One-person companies: switch off, keep every record, drop the owner's contact details.
  with closed as (
    update public.organizations
    set status = 'deactivated',
        contact_email = null,
        contact_phone = null,
        billing_email = null,
        updated_at = now()
    where owner_id = p_user
      and status <> 'deactivated'
    returning id
  )
  select count(*) into v_closed from closed;

  update platform.ownership_transfers
  set status = 'cancelled'
  where status = 'pending'
    and (from_user_id = p_user or to_user_id = p_user);

  -- Leave every company (the company keeps the history; same reason as a driver leaving).
  with ended as (
    update fleet.workforce_memberships
    set status = 'ended',
        ended_at = now(),
        ended_by = p_user,
        ended_reason = 'worker_left',
        updated_at = now()
    where user_id = p_user
      and status <> 'ended'
    returning id
  )
  select count(*) into v_memberships from ended;

  -- Roam Plug Partners: leave every business, end invites sent by or to this person, drop their email.
  -- Businesses, sales and stock moves stay.
  update partners.member set status = 'removed', removed_at = now()
  where user_id = p_user and status = 'active';
  update partners.invite set revoked_at = now()
  where accepted_at is null and revoked_at is null
    and (created_by = p_user or email_norm = (select lower(btrim(u.email)) from auth.users u where u.id = p_user));
  update partners.invite set email = null
  where accepted_by = p_user or email_norm = (select lower(btrim(u.email)) from auth.users u where u.id = p_user);

  delete from platform.user_roles where user_id = p_user;
  delete from platform.staff_alert_phones where user_id = p_user;

  -- Company driver records: keep the row and the name (statements need them), drop the rest.
  select coalesce(array_agg(distinct f), '{}') into v_files
  from (
    select unnest(array[
      d.license_front_url, d.license_back_url, d.proof_of_address_url,
      d.payload_json ->> 'licenseFrontUrl', d.payload_json ->> 'licenseBackUrl',
      d.payload_json ->> 'licenseUrl', d.payload_json ->> 'proofOfAddressUrl',
      d.payload_json ->> 'addressDocUrl', d.payload_json ->> 'avatarUrl'
    ]) as f
    from fleet.drivers d
    where d.user_id = p_user::text or d.id = p_user::text
  ) files
  where f is not null and f <> '';

  with cleared as (
    update fleet.drivers d
    set email = null,
        phone = null,
        license_front_url = null,
        license_back_url = null,
        proof_of_address_url = null,
        assigned_vehicle_id = null,
        user_id = null,
        status = 'Inactive',
        payload_json = case
          when jsonb_typeof(d.payload_json) = 'object' then d.payload_json - v_personal_keys
          else d.payload_json
        end,
        updated_at = now()
    where d.user_id = p_user::text or d.id = p_user::text
    returning d.id
  )
  select count(*) into v_driver_rows from cleared;

  update public.driver_profiles
  set mode = 'independent',
      fleet_id = null,
      fleet_joined_at = null,
      first_name = null,
      last_name = null,
      display_name = null,
      phone = null,
      date_of_birth = null,
      gender = null,
      status = 'deactivated',
      deactivated_at = now(),
      deactivated_reason = 'account_deleted',
      deactivated_by = p_user,
      updated_at = now()
  where user_id = p_user;

  update delivery.courier_profiles
  set mode = 'independent',
      fleet_id = null,
      fleet_joined_at = null,
      fleet_role = null
  where user_id = p_user
    and fleet_id is not null;

  update platform.identities
  set primary_email = null,
      primary_phone = null,
      display_name = null,
      global_status = 'deleted',
      status_reason = 'account_deleted',
      status_changed_at = now(),
      status_changed_by = p_user,
      updated_at = now()
  where user_id = p_user;

  delete from public.kv_store_37f42386 where key = 'driver:' || p_user::text;

  -- Roam Plug: the profile cascades to cars, logs, reminders, notifications, pins and push links.
  delete from explorer.profile where user_id = p_user;
  delete from explorer.signup_intent where user_id = p_user;
  -- Roam Plug Partners: no more alerts on their phones.
  delete from partners.phone where user_id = p_user;

  insert into platform.permission_audit_log (actor_user_id, target_user_id, action, resource_type, metadata)
  values (
    p_user, p_user, 'account_deleted', 'user',
    jsonb_build_object(
      'companiesClosed', v_closed,
      'membershipsEnded', v_memberships,
      'driverRecordsCleared', v_driver_rows
    )
  );

  return jsonb_build_object(
    'deleted', true,
    'companiesClosed', v_closed,
    'membershipsEnded', v_memberships,
    'driverRecordsCleared', v_driver_rows,
    'files', to_jsonb(v_files)
  );
end;
$$;

-- 6. The timer ------------------------------------------------------------------------------------
-- Every 5 minutes: wake the server, only when an alert is waiting.
create function private.invoke_partners_morning_push() returns bigint
language plpgsql security definer set search_path to 'public', 'extensions', 'net', 'private' as $$
declare secret text; req_id bigint;
begin
  if not exists (select 1 from partners.morning_push where (status = 'waiting' and next_try_at <= now())
      or (status = 'sending' and taken_at < now() - interval '10 minutes')) then return null; end if;
  select value into secret from private.fleet_ops_secrets where name = 'fleet_cron_secret';
  if secret is null or length(secret) < 8 then raise exception 'fleet_cron_secret missing'; end if;
  select net.http_post(
    url := 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/partners/jobs/morning-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Fleet-Cron-Secret', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) into req_id;
  return req_id;
end $$;
alter function private.invoke_partners_morning_push() owner to postgres;
revoke all on function private.invoke_partners_morning_push() from public, anon, authenticated, service_role;
grant execute on function private.invoke_partners_morning_push() to postgres;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron missing; the morning alert is not scheduled';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'partners-morning-push';
  perform cron.schedule('partners-morning-push', '*/5 * * * *', 'select private.invoke_partners_morning_push()');
end $$;

-- 7. Only the server can call these ---------------------------------------------------------------
revoke all on function partners.signed_in(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function partners.wants_morning_push(partners.member) from public, anon, authenticated, service_role;
revoke all on function partners.save_phone(uuid, uuid, text, integer) from public, anon, authenticated, service_role;
revoke all on function partners.forget_phone(text) from public, anon, authenticated, service_role;
revoke all on function partners.my_phone(uuid, text) from public, anon, authenticated, service_role;
revoke all on function partners.get_morning_alerts(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function partners.set_morning_push(uuid, uuid, boolean, text) from public, anon, authenticated, service_role;
revoke all on function partners.prepare_morning_emails() from public, anon, authenticated, service_role;
revoke all on function partners.take_morning_pushes() from public, anon, authenticated, service_role;
revoke all on function partners.finish_morning_push(uuid, text) from public, anon, authenticated, service_role;
revoke all on function platform.delete_own_account(uuid) from public, anon, authenticated;
grant execute on function partners.save_phone(uuid, uuid, text, integer), partners.forget_phone(text), partners.my_phone(uuid, text),
  partners.get_morning_alerts(uuid, uuid), partners.set_morning_push(uuid, uuid, boolean, text), partners.take_morning_pushes(),
  partners.finish_morning_push(uuid, text), platform.delete_own_account(uuid) to service_role;
notify pgrst, 'reload schema';

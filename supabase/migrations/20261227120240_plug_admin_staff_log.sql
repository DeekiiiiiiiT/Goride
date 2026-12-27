-- Roam Plug Admin A: who may open it, invites, one log, and the counts in its menu. Plan: docs/plans/plug-admin.md §4, §7, §8.
-- Only adds: today's Partners Admin keeps working with this. Refusals are SQLSTATE PTxxx with { code } in DETAIL, a repeated
-- request key gets the first answer, only the server can call these.
-- Undo: put partners.roam_role, need_roam, admin_businesses, admin_photos_to_check, public.fleet_admin_audit_page and the two
-- platform deletion functions back from their last files, then drop explorer.staff_invite, explorer.staff and the functions made here.

-- 1. Tables ---------------------------------------------------------------------------------------
-- Roam staff who work in Roam Plug only. Never a role on the login: that once locked people out of other Roam apps.
create table explorer.staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  access text not null check (access in ('owner', 'support', 'viewer')),
  added_by uuid,
  created_at timestamptz not null default now(),
  removed_at timestamptz
);
create table explorer.staff_invite (
  id uuid primary key default gen_random_uuid(),
  email text not null check (length(email) between 3 and 254),
  email_norm text generated always as (lower(btrim(email))) stored,
  access text not null check (access in ('owner', 'support', 'viewer')),
  token_hash text not null unique,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid,
  cancelled_at timestamptz
);
create unique index staff_invite_one_open_idx on explorer.staff_invite (email_norm) where accepted_at is null and cancelled_at is null;
alter table explorer.staff enable row level security;
alter table explorer.staff_invite enable row level security;
revoke all on explorer.staff, explorer.staff_invite from public, anon, authenticated, service_role;
create index if not exists admin_audit_log_plug_idx on platform.admin_audit_log (at desc, id desc) where product = 'plug';

-- 2. Who is asking --------------------------------------------------------------------------------
-- The one place that decides. An active platform role wins, else the person's own row. Never the role inside a login.
create function explorer.staff_access(p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select case when r.name = 'superadmin' then 'platform_owner' else r.name end from platform.user_roles u join platform.roles r on r.id = u.role_id
      where u.user_id = p_user and u.status = 'active' and (u.expires_at is null or u.expires_at > now())
        and u.scope_type = 'global' and r.name in ('superadmin', 'platform_owner', 'platform_support', 'platform_analyst')
      order by array_position(array['superadmin', 'platform_owner', 'platform_support', 'platform_analyst'], r.name::text) limit 1),
    (select case s.access when 'owner' then 'platform_owner' when 'support' then 'platform_support' else 'platform_analyst' end
      from explorer.staff s where s.user_id = p_user and s.removed_at is null));
$$;
create or replace function partners.roam_role(p_actor uuid) returns text language sql stable security definer set search_path = '' as $$
  select explorer.staff_access(p_actor);
$$;
create or replace function partners.need_roam(p_actor uuid, p_change boolean) returns void language plpgsql stable set search_path = '' as $$
declare v text := partners.roam_role(p_actor);
begin
  if v is null then perform partners.fail('403', 'not_roam_staff', 'This page is for Roam staff.'); end if;
  if p_change and v = 'platform_analyst' then perform partners.fail('403', 'not_allowed', 'Viewers can look, but not change anything.'); end if;
end $$;
create function explorer.need_owner(p_actor uuid) returns void language plpgsql stable set search_path = '' as $$
begin
  perform partners.need_roam(p_actor, false);
  if partners.roam_role(p_actor) <> 'platform_owner' then perform partners.fail('403', 'not_allowed', 'Only an owner can do this.'); end if;
end $$;
-- Everyone who can open Plug Admin.
create function explorer.staff_ids() returns setof uuid language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u where u.deleted_at is null and explorer.staff_access(u.id) is not null
    and u.id in (select r.user_id from platform.user_roles r where r.status = 'active' and r.scope_type = 'global' union select s.user_id from explorer.staff s where s.removed_at is null);
$$;
-- Changes to who is an Owner go one at a time, so two Owners can't remove each other at once.
create function explorer.lock_staff() returns void language sql set search_path = '' as $$ select pg_advisory_xact_lock(hashtextextended('plug_admin_staff', 0)); $$;
create function explorer.another_owner(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from explorer.staff_ids() i where i <> p_user and explorer.staff_access(i) = 'platform_owner');
$$;
-- One line in the log. An invite's email isn't kept here, only which invite: the log can't be edited, a deleted account's email must go.
create function explorer.note_plug(p_actor uuid, p_action text, p_kind text, p_target text, p_details text default null) returns void language sql security definer set search_path = '' as $$
  insert into platform.admin_audit_log (actor_id, actor_name, action, kind, product, target_id, details) values (p_actor, '', p_action, p_kind, 'plug', p_target, p_details);
$$;

-- 3. Staff ----------------------------------------------------------------------------------------
create function explorer.short_access(p text) returns text language sql immutable set search_path = '' as $$
  select case p when 'platform_owner' then 'owner' when 'platform_support' then 'support' when 'platform_analyst' then 'viewer' end;
$$;
create function explorer.plug_admin_me(p_actor uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', partners.person_name(p_actor), 'access', explorer.short_access(explorer.staff_access(p_actor)));
$$;
create function explorer.plug_staff(p_actor uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.need_roam(p_actor, false);
  return jsonb_build_object(
    -- fixed: the access comes from Dominion and is changed there.
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', partners.person_name(u.id), 'email', u.email, 'access', explorer.short_access(explorer.staff_access(u.id)),
        'you', u.id = p_actor, 'fixed', x.fixed, 'secondStep', exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified'), 'lastHere', u.last_sign_in_at)
        order by u.id <> p_actor, array_position(array['platform_owner', 'platform_support', 'platform_analyst'], explorer.staff_access(u.id)), lower(partners.person_name(u.id)), u.id), '[]')
      from auth.users u cross join lateral (select exists (select 1 from platform.user_roles r join platform.roles n on n.id = r.role_id where r.user_id = u.id and r.status = 'active' and r.scope_type = 'global'
        and (r.expires_at is null or r.expires_at > now()) and n.name in ('superadmin', 'platform_owner', 'platform_support', 'platform_analyst')) as fixed) x
      where u.id in (select explorer.staff_ids())),
    'invites', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'access', i.access, 'endsAt', i.expires_at, 'ended', i.expires_at <= now(), 'sent', i.sent_at is not null) order by i.created_at desc, i.id), '[]')
      from explorer.staff_invite i where i.accepted_at is null and i.cancelled_at is null));
end $$;

create function explorer.plug_invite(p_actor uuid, p_email text, p_access text, p_token_hash text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; o explorer.staff_invite; v_id uuid;
begin
  perform explorer.need_owner(p_actor);
  v := partners.claim_request(p_actor, p_key, 'plug_invite');
  if v is not null then return v; end if;
  perform explorer.lock_staff();
  if exists (select 1 from auth.users u where u.id in (select explorer.staff_ids()) and lower(btrim(u.email)) = lower(btrim(p_email))) then
    perform partners.fail('409', 'already_staff', 'This person can already open Roam Plug Admin.');
  end if;
  select * into o from explorer.staff_invite i where i.email_norm = lower(btrim(p_email)) and i.accepted_at is null and i.cancelled_at is null for update;
  if o.id is not null and o.expires_at > now() then
    perform partners.fail('409', 'already_invited', 'You already invited this person. Send it again or cancel it.', jsonb_build_object('inviteId', o.id));
  end if;
  perform partners.need_limit('plug-invite:' || p_actor, 20, 86400, 'That''s 20 invites today');
  if o.id is not null then update explorer.staff_invite set cancelled_at = now() where id = o.id; end if;
  insert into explorer.staff_invite (email, access, token_hash, created_by) values (btrim(p_email), p_access, p_token_hash, p_actor) returning id into v_id;
  perform explorer.note_plug(p_actor, 'staff_invite', 'staff', v_id::text, p_access);
  return partners.finish_request(p_actor, p_key, jsonb_build_object('inviteId', v_id));
end $$;
create function explorer.need_open_invite(p_invite uuid) returns void language plpgsql set search_path = '' as $$
declare i explorer.staff_invite;
begin
  select * into i from explorer.staff_invite x where x.id = p_invite for update;
  if i.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that invite.'); end if;
  if i.accepted_at is not null then perform partners.fail('409', 'invite_used', 'This invite was already used.'); end if;
  if i.cancelled_at is not null then perform partners.fail('409', 'invite_ended', 'This invite was cancelled.'); end if;
end $$;
-- A new link and 7 new days. The old link stops working.
create function explorer.plug_resend_invite(p_actor uuid, p_invite uuid, p_token_hash text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform explorer.need_owner(p_actor);
  v := partners.claim_request(p_actor, p_key, 'plug_resend_invite');
  if v is not null then return v; end if;
  perform explorer.need_open_invite(p_invite);
  perform partners.need_limit('plug-invite:' || p_actor, 20, 86400, 'That''s 20 invites today');
  update explorer.staff_invite set token_hash = p_token_hash, sent_at = null, expires_at = now() + interval '7 days' where id = p_invite;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('inviteId', p_invite));
end $$;
create function explorer.plug_cancel_invite(p_actor uuid, p_invite uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform explorer.need_owner(p_actor);
  v := partners.claim_request(p_actor, p_key, 'plug_cancel_invite');
  if v is not null then return v; end if;
  perform explorer.need_open_invite(p_invite);
  update explorer.staff_invite set cancelled_at = now() where id = p_invite;
  perform explorer.note_plug(p_actor, 'staff_cancel_invite', 'staff', p_invite::text);
  return partners.finish_request(p_actor, p_key, jsonb_build_object('inviteId', p_invite));
end $$;
-- What the email says. Null: this link isn't the newest one, or it went out already.
create function explorer.plug_invite_mail(p_invite uuid, p_token_hash text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('email', i.email, 'access', i.access, 'by', partners.person_name(i.created_by)) from explorer.staff_invite i
  where i.id = p_invite and i.token_hash = p_token_hash and i.sent_at is null and i.accepted_at is null and i.cancelled_at is null;
$$;
create function explorer.plug_invite_sent(p_invite uuid, p_token_hash text) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_token_hash is not null then update explorer.staff_invite set sent_at = now() where id = p_invite and token_hash = p_token_hash; end if;
  return coalesce((select i.sent_at is not null from explorer.staff_invite i where i.id = p_invite), false);
end $$;

-- For someone holding the link, signed in. Whose email it was for is never said to someone else.
create function explorer.invite_state(p_user uuid, i explorer.staff_invite) returns text language sql stable security definer set search_path = '' as $$
  select case when i.id is null then 'ended' when i.accepted_at is not null then case when i.accepted_by = p_user then 'mine' else 'used' end when i.cancelled_at is not null then 'cancelled' when i.expires_at <= now() then 'expired'
    when u.id is null or lower(btrim(coalesce(u.email, ''))) <> i.email_norm then 'other_email' when u.email_confirmed_at is null then 'unconfirmed'
    when explorer.staff_access(p_user) is not null then 'staff' else 'open' end
  from (select 1) one left join auth.users u on u.id = p_user and u.deleted_at is null;
$$;
create function explorer.plug_look_invite(p_actor uuid, p_token_hash text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare i explorer.staff_invite; v text;
begin
  select * into i from explorer.staff_invite x where x.token_hash = p_token_hash;
  v := explorer.invite_state(p_actor, i);
  return jsonb_build_object('state', v) || case when v in ('open', 'unconfirmed') then jsonb_build_object('access', i.access, 'by', partners.person_name(i.created_by)) else '{}' end;
end $$;
create function explorer.plug_accept_invite(p_actor uuid, p_token_hash text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; i explorer.staff_invite; v_state text;
begin
  v := partners.claim_request(p_actor, p_key, 'plug_accept_invite');
  if v is not null then return v; end if;
  perform explorer.lock_staff();
  select * into i from explorer.staff_invite x where x.token_hash = p_token_hash for update;
  v_state := explorer.invite_state(p_actor, i);
  if v_state <> 'open' then
    perform partners.fail('409', 'invite_' || v_state, case v_state when 'mine' then 'You already used this invite.' when 'used' then 'This invite was already used.' when 'cancelled' then 'This invite was cancelled.'
      when 'expired' then 'This invite has ended.' when 'other_email' then 'This invite is for another email.' when 'unconfirmed' then 'Confirm your email first.' when 'staff' then 'You can already open Roam Plug Admin.' else 'This invite has ended.' end);
  end if;
  insert into explorer.staff (user_id, access, added_by) values (p_actor, i.access, i.created_by)
    on conflict (user_id) do update set access = excluded.access, added_by = excluded.added_by, created_at = now(), removed_at = null;
  update explorer.staff_invite set accepted_at = now(), accepted_by = p_actor where id = i.id;
  perform explorer.note_plug(p_actor, 'staff_join', 'staff', p_actor::text, i.access);
  return partners.finish_request(p_actor, p_key, jsonb_build_object('access', i.access));
end $$;

-- p_access empty: take them off.
create function explorer.plug_set_staff(p_actor uuid, p_user uuid, p_access text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; s explorer.staff; v_was text;
begin
  perform explorer.lock_staff(); -- first: the other Owner's change is seen, also when it took this one's access away
  perform explorer.need_owner(p_actor);
  v := partners.claim_request(p_actor, p_key, 'plug_set_staff');
  if v is not null then return v; end if;
  if p_user = p_actor then perform partners.fail('409', 'yourself', 'You can''t change your own access. Ask another owner.'); end if;
  select * into s from explorer.staff x where x.user_id = p_user and x.removed_at is null for update;
  v_was := explorer.short_access(explorer.staff_access(p_user));
  if v_was is null then perform partners.fail('404', 'not_found', 'This person is no longer on the list.'); end if;
  if exists (select 1 from platform.user_roles u join platform.roles r on r.id = u.role_id where u.user_id = p_user and u.status = 'active' and (u.expires_at is null or u.expires_at > now())
      and u.scope_type = 'global' and r.name in ('superadmin', 'platform_owner', 'platform_support', 'platform_analyst')) then
    perform partners.fail('409', 'from_dominion', 'This access is changed in Dominion.');
  end if;
  if v_was = 'owner' and p_access is distinct from 'owner' and not explorer.another_owner(p_user) then perform partners.fail('409', 'last_owner', 'There has to be an owner. Add another one first.'); end if;
  if p_access is not distinct from s.access then return partners.finish_request(p_actor, p_key, jsonb_build_object('id', p_user, 'access', p_access)); end if;
  if p_access is null then
    update explorer.staff set removed_at = now() where user_id = p_user;
    update explorer.staff_invite set cancelled_at = now() where accepted_at is null and cancelled_at is null and email_norm = (select lower(btrim(u.email)) from auth.users u where u.id = p_user);
  else update explorer.staff set access = p_access where user_id = p_user; end if;
  perform explorer.note_plug(p_actor, case when p_access is null then 'staff_remove' else 'staff_change' end, 'staff', p_user::text, coalesce(p_access, v_was));
  return partners.finish_request(p_actor, p_key, jsonb_build_object('id', p_user, 'access', p_access));
end $$;

-- 4. One log --------------------------------------------------------------------------------------
-- Partners' own log and the plug lines of the platform's log, newest first. Nothing from another app. p_before: the last row's time and id.
create function explorer.plug_log(p_actor uuid, p_who uuid, p_kind text, p_from date, p_to date, p_business uuid, p_before_at timestamptz, p_before_id text, p_limit integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_next jsonb; v_limit int := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_from timestamptz := p_from::timestamp at time zone 'America/Jamaica'; v_to timestamptz := (p_to + 1)::timestamp at time zone 'America/Jamaica';
  v_acts text[] := case p_kind when 'business' then array['approve', 'suspend', 'reopen'] when 'shop' then array['shop_ok', 'shop_no'] when 'photo' then array['photo_ok', 'photo_no'] when 'part' then array['link'] end;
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
        when r.kind = 'staff' then partners.person_name(r.target::uuid) end) order by r.n) filter (where r.n <= v_limit), '[]'),
    case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('beforeAt', r.at::text, 'beforeId', r.id)) filter (where r.n = v_limit)) -> 0 end
    into v_rows, v_next from r;
  return jsonb_build_object('actions', v_rows, 'next', v_next, 'people', (
    select coalesce(jsonb_agg(jsonb_build_object('userId', q.id, 'name', partners.person_name(q.id)) order by lower(partners.person_name(q.id)), q.id), '[]')
    from (select x.actor_id as id from partners.admin_action x where x.actor_id is not null union select x.actor_id from platform.admin_audit_log x where x.product = 'plug' and x.actor_id is not null) q));
end $$;

-- 5. What waits: the counts in the menu and under the bell ------------------------------------------
create function partners.admin_needs(p_actor uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.need_roam(p_actor, false);
  return jsonb_build_object(
    'businesses', (select count(*) from partners.business b where b.status = 'waiting'),
    'shops', (select count(*) from (select 1 from partners.location l join partners.business b on b.id = l.business_id where l.status = 'open' and l.on_plug and l.lat is not null and b.status = 'approved'
      and l.plug_checked_for is distinct from partners.plug_print(l) and l.plug_refused_for is distinct from partners.plug_print(l) limit 1000) x),
    'photos', partners.admin_photos_to_check(p_actor, null, null, null) -> 'waiting',
    'unlinked', (select count(*) from (select 1 from partners.stock_item i join partners.business b on b.id = i.business_id and b.status <> 'closed' where i.part_master_id is null and i.archived_at is null limit 1000) x));
end $$;

-- 6. Businesses by area, with what each one sells ---------------------------------------------------
drop function partners.admin_businesses(uuid, text, text, text, uuid, integer);
create function partners.admin_businesses(p_actor uuid, p_status text, p_query text, p_after_name text, p_after_id uuid, p_limit integer, p_parish text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_next jsonb; v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100); v_q text := nullif(btrim(p_query), '');
begin
  perform partners.need_roam(p_actor, false);
  with r as (
    select b.*, partners.cleanup_json(b) as cleanup, row_number() over (order by lower(b.name), b.id) as n from partners.business b
    where (p_status is null or b.status = p_status) and (v_q is null or b.name ilike partners.like_words(v_q) or b.parish ilike partners.like_words(v_q)) and (p_parish is null or b.parish = p_parish)
      and (p_after_id is null or (lower(b.name), b.id) > (lower(p_after_name), p_after_id))
    order by lower(b.name), b.id limit v_limit + 1)
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'parish', r.parish, 'status', r.status, 'signedUpAt', r.created_at, 'cleanup', r.cleanup,
      'sections', (select coalesce(jsonb_object_agg(s.section, s.is_on), '{}') from partners.business_section s where s.business_id = r.id),
      'shops', (select count(*) from partners.location l where l.business_id = r.id and l.status = 'open'),
      'items', (select count(*) from partners.stock_item i where i.business_id = r.id and i.archived_at is null)) order by r.n) filter (where r.n <= v_limit), '[]'),
    case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('afterName', r.name, 'afterId', r.id)) filter (where r.n = v_limit)) -> 0 end
    into v_rows, v_next from r;
  return jsonb_build_object('businesses', v_rows, 'next', v_next, 'counts', (
    select jsonb_build_object('waiting', count(*) filter (where status = 'waiting'), 'approved', count(*) filter (where status = 'approved'),
      'suspended', count(*) filter (where status = 'suspended'), 'closed', count(*) filter (where status = 'closed')) from partners.business));
end $$;
-- How many photos Roam said yes and no to, for the two tabs on a business's page.
create function partners.admin_photo_counts(p_actor uuid, p_business uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.need_roam(p_actor, false);
  return (select jsonb_build_object('yes', count(*) filter (where p.plug_answer = 'yes'), 'no', count(*) filter (where p.plug_answer = 'no')) from partners.photo p where p.business_id = p_business and p.plug_answer is not null);
end $$;

-- 7. Fleet Admin's log leaves Roam Plug's lines out -------------------------------------------------
CREATE OR REPLACE FUNCTION public.fleet_admin_audit_page(p_actor uuid DEFAULT NULL::uuid, p_org text DEFAULT NULL::text, p_kind text DEFAULT NULL::text, p_since timestamp with time zone DEFAULT NULL::timestamp with time zone, p_q text DEFAULT NULL::text, p_before_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_id bigint DEFAULT NULL::bigint, p_limit integer DEFAULT 50, p_all_products boolean DEFAULT false, p_org_email text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'platform', 'public'
AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'at', r.at,
    'actorId', r.actor_id,
    'actorName', r.actor_name,
    'action', r.action,
    'kind', r.kind,
    'targetId', r.target_id,
    'targetEmail', r.target_email,
    'orgId', r.org_id,
    'details', r.details
  ) ORDER BY r.at DESC, r.id DESC), '[]'::jsonb)
  FROM (
    SELECT *
    FROM platform.admin_audit_log a
    WHERE (p_all_products OR a.product NOT IN ('enterprise', 'plug'))
      AND (p_actor IS NULL OR a.actor_id = p_actor)
      -- Older rows have no company id; a company's owner email finds those.
      AND (p_org IS NULL OR a.org_id = p_org OR (p_org_email IS NOT NULL AND a.org_id IS NULL AND lower(a.target_email) = lower(p_org_email)))
      AND (p_kind IS NULL OR a.kind = p_kind)
      AND (p_since IS NULL OR a.at >= p_since)
      AND (p_before_at IS NULL OR (a.at, a.id) < (p_before_at, coalesce(p_before_id, 9223372036854775807)))
      AND (
        p_q IS NULL OR p_q = ''
        OR a.details ILIKE '%' || p_q || '%'
        OR a.target_email ILIKE '%' || p_q || '%'
        OR a.actor_name ILIKE '%' || p_q || '%'
        OR a.action ILIKE '%' || p_q || '%'
      )
    ORDER BY a.at DESC, a.id DESC
    LIMIT least(greatest(coalesce(p_limit, 50), 1), 5000)
  ) r;
$function$;

-- 8. Deleting an account --------------------------------------------------------------------------
-- Both are their last versions (20261226105822 and 20261222150511) with the parts about Roam Plug Admin added.
CREATE OR REPLACE FUNCTION platform.account_deletion_check(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_block record;
begin
  if p_user is null then
    raise exception 'user required';
  end if;
  select * into v_block
  from platform.account_deletion_blockers(p_user)
  order by other_people desc
  limit 1;
  if found then
    return jsonb_build_object(
      'canDelete', false,
      'blocker', 'owns_company',
      'company', jsonb_build_object(
        'id', v_block.organization_id,
        'name', v_block.organization_name,
        'otherPeople', v_block.other_people
      )
    );
  end if;
  -- The last owner of an open Roam Plug Partners business hands it over or closes it first.
  select b.id, b.name, (
    select count(*) from partners.member o where o.business_id = b.id and o.status = 'active' and o.user_id <> p_user
  )::integer as other_people into v_block
  from partners.member m
  join partners.business b on b.id = m.business_id and b.status <> 'closed'
  where m.user_id = p_user and m.role = 'owner' and m.status = 'active'
    and not exists (
      select 1 from partners.member o
      where o.business_id = b.id and o.role = 'owner' and o.status = 'active' and o.user_id <> p_user
    )
  order by b.created_at
  limit 1;
  if found then
    return jsonb_build_object(
      'canDelete', false,
      'blocker', 'last_partner_owner',
      'company', jsonb_build_object('id', v_block.id, 'name', v_block.name, 'otherPeople', v_block.other_people)
    );
  end if;
  -- The last Owner of Roam Plug Admin adds another one first.
  if explorer.staff_access(p_user) = 'platform_owner' and not explorer.another_owner(p_user) then
    return jsonb_build_object('canDelete', false, 'blocker', 'last_plug_owner', 'company', null);
  end if;
  return jsonb_build_object('canDelete', true, 'blocker', null, 'company', null);
end;
$function$;

CREATE OR REPLACE FUNCTION platform.delete_own_account(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

  -- Two Owners of Roam Plug Admin deleting at once: the second one sees that the first is gone.
  if explorer.staff_access(p_user) = 'platform_owner' then perform explorer.lock_staff(); end if;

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

  -- Roam Plug Admin: their access, and the invites sent to them. Open invites they sent end.
  delete from explorer.staff where user_id = p_user;
  delete from explorer.staff_invite where accepted_by = p_user or email_norm = (select lower(btrim(u.email)) from auth.users u where u.id = p_user);
  update explorer.staff_invite set cancelled_at = now() where created_by = p_user and accepted_at is null and cancelled_at is null;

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

  -- Where each company paid them.
  delete from fleet.driver_bank_accounts b
  where b.driver_id = p_user::text
    or b.driver_id in (
      select unnest(array[d.id, d.payload_json ->> 'driverId']) from fleet.drivers d
      where d.user_id = p_user::text or d.id = p_user::text
    );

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
$function$;

-- 8b. One business, with its email. The rest is as it was; its grants stay. ------------------------
CREATE OR REPLACE FUNCTION partners.admin_business(p_actor uuid, p_business uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb;
begin
  perform partners.need_roam(p_actor, false);
  select jsonb_build_object('id', b.id, 'name', b.name, 'phone', b.phone, 'email', b.email, 'parish', b.parish, 'status', b.status, 'statusReason', b.status_reason,
    'signedUpAt', b.created_at, 'approvedAt', b.approved_at, 'closedAt', b.closed_at, 'cleanup', partners.cleanup_json(b),
    'staff', (select count(*) from partners.member m where m.business_id = b.id and m.status = 'active'),
    'sections', (select coalesce(jsonb_object_agg(s.section, s.is_on), '{}') from partners.business_section s where s.business_id = b.id),
    'shops', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'address', l.address, 'parish', l.parish, 'phone', l.phone,
      'hours', l.hours, 'lat', l.lat, 'lng', l.lng, 'status', l.status, 'plug', partners.plug_json(l)) order by l.created_at, l.id), '[]') from partners.location l where l.business_id = b.id),
    'stock', partners.stock_summary(b.id)) into v from partners.business b where b.id = p_business;
  if v is null then perform partners.fail('404', 'not_found', 'We couldn''t find that business.'); end if;
  return v;
end $function$;

-- 9. Only the server can call these ---------------------------------------------------------------
revoke all on function explorer.staff_access(uuid), explorer.need_owner(uuid), explorer.staff_ids(), explorer.lock_staff(), explorer.another_owner(uuid), explorer.note_plug(uuid, text, text, text, text), explorer.short_access(text),
  explorer.plug_admin_me(uuid), explorer.plug_staff(uuid), explorer.plug_invite(uuid, text, text, text, text), explorer.need_open_invite(uuid), explorer.plug_resend_invite(uuid, uuid, text, text), explorer.plug_cancel_invite(uuid, uuid, text),
  explorer.plug_invite_mail(uuid, text), explorer.plug_invite_sent(uuid, text), explorer.invite_state(uuid, explorer.staff_invite), explorer.plug_look_invite(uuid, text), explorer.plug_accept_invite(uuid, text, text), explorer.plug_set_staff(uuid, uuid, text, text),
  explorer.plug_log(uuid, uuid, text, date, date, uuid, timestamptz, text, integer), partners.admin_needs(uuid), partners.admin_businesses(uuid, text, text, text, uuid, integer, text), partners.admin_photo_counts(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function explorer.staff_access(uuid), explorer.plug_admin_me(uuid), explorer.plug_staff(uuid), explorer.plug_invite(uuid, text, text, text, text), explorer.plug_resend_invite(uuid, uuid, text, text), explorer.plug_cancel_invite(uuid, uuid, text),
  explorer.plug_invite_mail(uuid, text), explorer.plug_invite_sent(uuid, text), explorer.plug_look_invite(uuid, text), explorer.plug_accept_invite(uuid, text, text), explorer.plug_set_staff(uuid, uuid, text, text),
  explorer.plug_log(uuid, uuid, text, date, date, uuid, timestamptz, text, integer), partners.admin_needs(uuid), partners.admin_businesses(uuid, text, text, text, uuid, integer, text), partners.admin_photo_counts(uuid, uuid) to service_role;
notify pgrst, 'reload schema';

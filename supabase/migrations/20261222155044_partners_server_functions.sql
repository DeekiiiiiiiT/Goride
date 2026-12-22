-- Roam Plug Partners, slice 2: sign-up, people, shops, item details, stock lists, Roam's actions, and every read.
-- Plan: docs/plans/plug-partners-auto-parts.md §4, §5, §9. Same rules as the stock functions: the person, the role
-- and the business are checked here, a repeated request key gets the first answer, refusals are SQLSTATE PTxxx
-- with { code } in DETAIL. Cost is only in an answer to an owner or manager. Only the server can call these.
-- Undo: drop the functions below; no data is changed by this file.

-- Who is asking --------------------------------------------------------------------------------
-- For looking: works while suspended, not when closed.
create function partners.read_role(p_actor uuid, p_business uuid) returns text language plpgsql stable set search_path = '' as $$
declare v_role text; v_member text; v_status text;
begin
  select m.role, m.status, b.status into v_role, v_member, v_status
    from partners.member m join partners.business b on b.id = m.business_id
    where m.business_id = p_business and m.user_id = p_actor;
  if v_role is null then perform partners.fail('404', 'not_found', 'We couldn''t find that.'); end if;
  if v_member <> 'active' then perform partners.fail('403', 'removed', 'You no longer have access to this business.'); end if;
  if v_status = 'closed' then perform partners.fail('423', 'closed', 'This business is closed.'); end if;
  return v_role;
end $$;

-- Owner actions on people: one at a time per business, also while suspended.
create function partners.need_owner(p_actor uuid, p_business uuid) returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from partners.business b where b.id = p_business for update;
  perform partners.need_member(p_actor, p_business, 'owner', true);
end $$;

-- The person's Roam role from the database (never from their sign-in token), or null.
create function partners.roam_role(p_actor uuid) returns text language sql stable security definer set search_path = '' as $$
  select r.name from platform.user_roles u join platform.roles r on r.id = u.role_id
  where u.user_id = p_actor and u.status = 'active' and (u.expires_at is null or u.expires_at > now())
    and u.scope_type = 'global' and r.name in ('superadmin', 'platform_owner', 'platform_support', 'platform_analyst')
  order by array_position(array['superadmin', 'platform_owner', 'platform_support', 'platform_analyst'], r.name::text) limit 1;
$$;

create function partners.need_roam(p_actor uuid, p_change boolean) returns void language plpgsql stable set search_path = '' as $$
declare v text := partners.roam_role(p_actor);
begin
  if v is null then perform partners.fail('403', 'not_roam_staff', 'This page is for Roam staff.'); end if;
  if p_change and v = 'platform_analyst' then perform partners.fail('403', 'not_allowed', 'Analysts can look, but not change anything.'); end if;
end $$;

-- The first answer to a request that already worked, for actions after which the person may no longer be allowed to ask.
create function partners.first_answer(p_actor uuid, p_key text, p_action text) returns jsonb language sql stable set search_path = '' as $$
  select r.result from partners.request_log r where r.scope = 'user:' || p_actor and r.request_key = split_part(p_key, '|', 1)
    and split_part(r.action, '|', 1) = p_action and split_part(r.action, '|', 2) = split_part(p_key, '|', 2);
$$;

-- People choose their own name and it goes into the invite email: one line, 80 letters at most.
create function partners.person_name(p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select coalesce((
    select left(regexp_replace(coalesce(nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(btrim(u.raw_user_meta_data ->> 'name'), ''),
      nullif(split_part(u.email, '@', 1), '')), '\s+', ' ', 'g'), 80)
    from auth.users u where u.id = p_user and u.deleted_at is null), 'Former staff');
$$;

create function partners.need_limit(p_key text, p_max integer, p_seconds integer, p_message text) returns void language plpgsql set search_path = '' as $$
declare v integer := partners.take_token(p_key, p_max, p_seconds);
begin
  if v is not null then perform partners.fail('429', 'too_many', p_message, jsonb_build_object('retryAfter', v)); end if;
end $$;

-- Me and my business ----------------------------------------------------------------------------
create function partners.me(p_actor uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'name', partners.person_name(p_actor),
    'roamRole', partners.roam_role(p_actor),
    'businesses', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'status', b.status, 'statusReason', b.status_reason,
        'role', m.role, 'memberId', m.id,
        'sections', (select coalesce(jsonb_object_agg(s.section, s.is_on), '{}') from partners.business_section s where s.business_id = b.id),
        'shops', case when b.status = 'closed' then '[]' else (
          select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'parish', l.parish, 'status', l.status) order by l.created_at, l.id), '[]')
          from partners.location l where l.business_id = b.id) end) order by lower(b.name), b.id)
      from partners.member m join partners.business b on b.id = m.business_id
      where m.user_id = p_actor and m.status = 'active'), '[]'));
$$;

create function partners.get_business(p_actor uuid, p_business uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.read_role(p_actor, p_business);
  return (select jsonb_build_object('id', b.id, 'name', b.name, 'phone', b.phone, 'email', b.email, 'parish', b.parish,
      'status', b.status, 'statusReason', b.status_reason,
      -- Names only, for the "who" filter on Moves. Removed people stay: their moves are still there.
      'people', (select coalesce(jsonb_agg(jsonb_build_object('userId', m.user_id, 'name', partners.person_name(m.user_id)) order by m.created_at), '[]')
                 from partners.member m where m.business_id = b.id))
    from partners.business b where b.id = p_business);
end $$;

create function partners.write_shop(p_actor uuid, p_business uuid, p_shop uuid, d jsonb) returns uuid language plpgsql set search_path = '' as $$
declare v uuid := p_shop;
begin
  if p_shop is null then
    insert into partners.location (business_id, name, address, parish, phone, hours, lat, lng, created_by)
    values (p_business, btrim(d ->> 'name'), nullif(btrim(d ->> 'address'), ''), d ->> 'parish', nullif(btrim(d ->> 'phone'), ''),
      coalesce(d -> 'hours', '{}'), (d ->> 'lat')::float8, (d ->> 'lng')::float8, p_actor) returning id into v;
  else
    update partners.location l set
      name = case when d ? 'name' then btrim(d ->> 'name') else l.name end,
      address = case when d ? 'address' then nullif(btrim(d ->> 'address'), '') else l.address end,
      parish = case when d ? 'parish' then d ->> 'parish' else l.parish end,
      phone = case when d ? 'phone' then nullif(btrim(d ->> 'phone'), '') else l.phone end,
      hours = case when d ? 'hours' then d -> 'hours' else l.hours end,
      lat = case when d ? 'lat' then (d ->> 'lat')::float8 else l.lat end,
      lng = case when d ? 'lng' then (d ->> 'lng')::float8 else l.lng end
    where l.id = p_shop;
  end if;
  return v;
end $$;

-- Join: business, owner, first shop and sections together.
create function partners.join_business(p_actor uuid, p_data jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; b uuid; l uuid; d jsonb := p_data -> 'business';
begin
  v := partners.claim_request(p_actor, p_key, 'join');
  if v is not null then return v; end if;
  perform partners.need_limit('join:' || p_actor, 3, 3600, 'You''ve added a few businesses just now. Try again in an hour.');
  insert into partners.business (name, phone, email, parish, created_by)
    values (btrim(d ->> 'name'), nullif(btrim(d ->> 'phone'), ''), nullif(btrim(d ->> 'email'), ''), d ->> 'parish', p_actor) returning id into b;
  insert into partners.member (business_id, user_id, role, created_by) values (b, p_actor, 'owner', p_actor);
  l := partners.write_shop(p_actor, b, null, p_data -> 'shop');
  insert into partners.business_section (business_id, section, is_on, created_by)
    select b, s, s = 'auto_parts', p_actor from unnest(array['auto_parts', 'mechanics', 'facilities', 'online_services']) s;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('businessId', b, 'shopId', l));
end $$;

create function partners.edit_business(p_actor uuid, p_business uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform 1 from partners.business b where b.id = p_business for update;
  perform partners.need_member(p_actor, p_business, 'owner');
  v := partners.claim_request(p_actor, p_key, 'edit_business');
  if v is not null then return v; end if;
  update partners.business b set
    name = case when d ? 'name' then btrim(d ->> 'name') else b.name end,
    phone = case when d ? 'phone' then nullif(btrim(d ->> 'phone'), '') else b.phone end,
    email = case when d ? 'email' then nullif(btrim(d ->> 'email'), '') else b.email end,
    parish = case when d ? 'parish' then d ->> 'parish' else b.parish end
  where b.id = p_business;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('businessId', p_business));
end $$;

create function partners.close_business(p_actor uuid, p_business uuid, p_name text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_name text;
begin
  select b.name into v_name from partners.business b where b.id = p_business for update;
  v := partners.first_answer(p_actor, p_key, 'close_business');
  if v is not null then return v; end if;
  perform partners.need_member(p_actor, p_business, 'owner');
  v := partners.claim_request(p_actor, p_key, 'close_business');
  if v is not null then return v; end if;
  if lower(btrim(coalesce(p_name, ''))) <> lower(btrim(v_name)) then
    perform partners.fail('422', 'name_mismatch', 'Type the business name to confirm.');
  end if;
  update partners.business set status = 'closed', status_reason = null, closed_at = now(), closed_by = p_actor where id = p_business;
  update partners.invite set revoked_at = now() where business_id = p_business and accepted_at is null and revoked_at is null;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('businessId', p_business));
end $$;

-- Shops ------------------------------------------------------------------------------------------
create function partners.list_shops(p_actor uuid, p_business uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.read_role(p_actor, p_business);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'address', l.address, 'parish', l.parish, 'phone', l.phone,
      'hours', l.hours, 'lat', l.lat, 'lng', l.lng, 'status', l.status,
      'items', (select count(*) from partners.stock_item i where i.location_id = l.id and i.archived_at is null)) order by l.created_at, l.id), '[]')
    from partners.location l where l.business_id = p_business);
end $$;

create function partners.save_shop(p_actor uuid, p_business uuid, p_shop uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform partners.need_member(p_actor, p_business, 'owner');
  v := partners.claim_request(p_actor, p_key, 'save_shop');
  if v is not null then return v; end if;
  if p_shop is not null then perform partners.need_open_location(p_business, p_shop); end if;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('shopId', partners.write_shop(p_actor, p_business, p_shop, d)));
end $$;

create function partners.close_shop(p_actor uuid, p_business uuid, p_shop uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform partners.need_member(p_actor, p_business, 'owner');
  v := partners.claim_request(p_actor, p_key, 'close_shop');
  if v is not null then return v; end if;
  -- Waits for any stock change in this shop, then the table's own rule refuses if stock is left.
  perform 1 from partners.location l where l.id = p_shop and l.business_id = p_business for update;
  perform partners.need_open_location(p_business, p_shop);
  update partners.location set status = 'closed' where id = p_shop;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('shopId', p_shop));
end $$;

-- People -----------------------------------------------------------------------------------------
create function partners.list_people(p_actor uuid, p_business uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if partners.read_role(p_actor, p_business) <> 'owner' then perform partners.fail('403', 'not_allowed', 'Only owners can do this.'); end if;
  return jsonb_build_object(
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', partners.person_name(m.user_id), 'email', u.email,
        'role', m.role, 'isMe', m.user_id = p_actor) order by m.created_at, m.id), '[]')
      from partners.member m join auth.users u on u.id = m.user_id where m.business_id = p_business and m.status = 'active'),
    'invites', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'role', i.role, 'expiresAt', i.expires_at,
        'expired', i.expires_at <= now(), 'sentAt', i.sent_at) order by i.created_at desc, i.id), '[]')
      from partners.invite i where i.business_id = p_business and i.accepted_at is null and i.revoked_at is null));
end $$;

create function partners.need_invite_limits(p_business uuid) returns void language plpgsql set search_path = '' as $$
begin
  perform partners.need_limit('invite:' || p_business, 10, 3600, 'That''s a lot of invites. Try again in an hour.');
  perform partners.need_limit('invite:' || p_business, 30, 86400, 'That''s a lot of invites for one day. Try again tomorrow.');
  perform partners.need_limit('invite:all', 500, 86400, 'We can''t send more invites today. Try again tomorrow.');
end $$;

create function partners.send_invite(p_actor uuid, p_business uuid, p_email text, p_role text, p_token_hash text, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; o partners.invite; v_id uuid;
begin
  perform 1 from partners.business b where b.id = p_business for update;
  perform partners.need_member(p_actor, p_business, 'owner');
  v := partners.claim_request(p_actor, p_key, 'send_invite');
  if v is not null then return v; end if;
  if exists (select 1 from partners.member m join auth.users u on u.id = m.user_id
             where m.business_id = p_business and m.status = 'active' and lower(btrim(u.email)) = lower(btrim(p_email))) then
    perform partners.fail('409', 'already_member', 'This person is already in your business.');
  end if;
  select * into o from partners.invite i where i.business_id = p_business and i.email_norm = lower(btrim(p_email))
    and i.accepted_at is null and i.revoked_at is null for update;
  if o.id is not null and o.expires_at > now() then
    perform partners.fail('409', 'already_invited', 'You already invited this person. Send it again or cancel it.', jsonb_build_object('inviteId', o.id));
  end if;
  perform partners.need_invite_limits(p_business);
  if o.id is not null then update partners.invite set revoked_at = now() where id = o.id; end if;
  insert into partners.invite (business_id, email, role, token_hash, created_by)
    values (p_business, btrim(p_email), p_role, p_token_hash, p_actor) returning id into v_id;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('inviteId', v_id));
end $$;

create function partners.need_open_invite(p_business uuid, p_invite uuid) returns void language plpgsql set search_path = '' as $$
declare i partners.invite;
begin
  select * into i from partners.invite x where x.id = p_invite and x.business_id = p_business for update;
  if i.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that invite.'); end if;
  if i.accepted_at is not null then perform partners.fail('409', 'invite_used', 'This invite was already used.'); end if;
  if i.revoked_at is not null then perform partners.fail('409', 'invite_ended', 'This invite was cancelled.'); end if;
end $$;

create function partners.resend_invite(p_actor uuid, p_business uuid, p_invite uuid, p_token_hash text, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform partners.need_owner(p_actor, p_business);
  v := partners.claim_request(p_actor, p_key, 'resend_invite');
  if v is not null then return v; end if;
  perform partners.need_open_invite(p_business, p_invite);
  perform partners.need_invite_limits(p_business);
  update partners.invite set token_hash = p_token_hash, expires_at = now() + interval '7 days', sent_at = null where id = p_invite;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('inviteId', p_invite));
end $$;

-- What the email needs, only for the link just made. A repeated request has another token, so nothing is sent twice.
create function partners.invite_to_send(p_invite uuid, p_token_hash text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('email', i.email, 'role', i.role, 'business', b.name, 'by', partners.person_name(i.created_by))
  from partners.invite i join partners.business b on b.id = i.business_id
  where i.id = p_invite and i.token_hash = p_token_hash and i.sent_at is null and i.accepted_at is null and i.revoked_at is null;
$$;

create function partners.invite_sent(p_invite uuid, p_token_hash text) returns void language sql security definer set search_path = '' as $$
  update partners.invite set sent_at = now() where id = p_invite and token_hash = p_token_hash;
$$;

create function partners.invite_was_sent(p_invite uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select i.sent_at is not null from partners.invite i where i.id = p_invite), false);
$$;

create function partners.revoke_invite(p_actor uuid, p_business uuid, p_invite uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform partners.need_owner(p_actor, p_business);
  v := partners.claim_request(p_actor, p_key, 'revoke_invite');
  if v is not null then return v; end if;
  perform partners.need_open_invite(p_business, p_invite);
  update partners.invite set revoked_at = now() where id = p_invite;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('inviteId', p_invite));
end $$;

-- What the invite page shows to someone holding the link.
create function partners.look_at_invite(p_token_hash text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare i partners.invite; b partners.business;
begin
  select * into i from partners.invite x where x.token_hash = p_token_hash;
  if i.id is null then perform partners.fail('404', 'invite_ended', 'This invite doesn''t work any more. Ask the owner for a new one.'); end if;
  select * into b from partners.business x where x.id = i.business_id;
  return jsonb_build_object('business', b.name, 'businessId', b.id, 'email', i.email, 'role', i.role,
    'state', case when i.accepted_at is not null then 'used' when i.revoked_at is not null or b.status = 'closed' then 'ended'
                  when i.expires_at <= now() then 'expired' else 'open' end);
end $$;

create function partners.accept_invite(p_actor uuid, p_token_hash text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; i partners.invite; v_status text; v_email text; v_business uuid;
begin
  v := partners.claim_request(p_actor, p_key, 'accept_invite');
  if v is not null then return v; end if;
  -- The business first, like every other change to people, so two changes can't block each other.
  select x.business_id into v_business from partners.invite x where x.token_hash = p_token_hash;
  select b.status into v_status from partners.business b where b.id = v_business for update;
  select * into i from partners.invite x where x.token_hash = p_token_hash for update;
  if i.id is null or i.revoked_at is not null or v_status = 'closed' then
    perform partners.fail('409', 'invite_ended', 'This invite doesn''t work any more. Ask the owner for a new one.');
  end if;
  if i.accepted_at is not null then perform partners.fail('409', 'invite_used', 'This invite was already used. Ask the owner for a new one.'); end if;
  if i.expires_at <= now() then perform partners.fail('409', 'invite_expired', 'This invite ran out. Ask the owner for a new one.'); end if;
  -- The email the person proved is theirs, read from the sign-in records.
  select lower(btrim(u.email)) into v_email from auth.users u where u.id = p_actor and u.email_confirmed_at is not null;
  if v_email is distinct from i.email_norm then
    perform partners.fail('403', 'wrong_email', format('Sign in as %s to accept.', i.email), jsonb_build_object('email', i.email));
  end if;
  if v_status = 'suspended' then perform partners.fail('423', 'suspended', 'This business is suspended. Try again later.'); end if;
  insert into partners.member as m (business_id, user_id, role, created_by) values (i.business_id, p_actor, i.role, i.created_by)
    on conflict (business_id, user_id) do update set role = excluded.role, status = 'active', removed_at = null where m.status = 'removed';
  update partners.invite set accepted_at = now(), accepted_by = p_actor where id = i.id;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('businessId', i.business_id));
end $$;

create function partners.lock_member(p_business uuid, p_member uuid) returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from partners.member m where m.id = p_member and m.business_id = p_business and m.status = 'active' for update;
  if not found then perform partners.fail('404', 'not_found', 'We couldn''t find that person.'); end if;
end $$;

create function partners.change_role(p_actor uuid, p_business uuid, p_member uuid, p_role text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  v := partners.first_answer(p_actor, p_key, 'change_role');
  if v is not null then return v; end if;
  perform partners.need_owner(p_actor, p_business);
  v := partners.claim_request(p_actor, p_key, 'change_role');
  if v is not null then return v; end if;
  perform partners.lock_member(p_business, p_member);
  update partners.member set role = p_role where id = p_member;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('memberId', p_member, 'role', p_role));
end $$;

create function partners.remove_member(p_actor uuid, p_business uuid, p_member uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  v := partners.first_answer(p_actor, p_key, 'remove_member');
  if v is not null then return v; end if;
  perform partners.need_owner(p_actor, p_business);
  v := partners.claim_request(p_actor, p_key, 'remove_member');
  if v is not null then return v; end if;
  perform partners.lock_member(p_business, p_member);
  update partners.member set status = 'removed', removed_at = now() where id = p_member;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('memberId', p_member));
end $$;

-- Item details -----------------------------------------------------------------------------------
create function partners.edit_item(p_actor uuid, p_business uuid, p_item uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; i partners.stock_item; v_dup uuid; v_sku text; v_barcode text;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'edit_item');
  if v is not null then return v; end if;
  select * into i from partners.stock_item x where x.id = p_item and x.business_id = p_business;
  if i.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
  perform partners.need_open_location(p_business, i.location_id);
  perform partners.lock_new_items(i.location_id);
  i := partners.lock_item(p_business, p_item);
  v_sku := coalesce(nullif(btrim(d ->> 'sku'), ''), i.sku);
  v_barcode := case when d ? 'barcode' then nullif(btrim(d ->> 'barcode'), '') else i.barcode end;
  select x.id into v_dup from partners.stock_item x
    where x.location_id = i.location_id and x.id <> i.id and (upper(x.sku) = upper(v_sku) or x.barcode = v_barcode) limit 1;
  if v_dup is not null then perform partners.fail('409', 'duplicate_item', 'Already in your stock.', jsonb_build_object('itemId', v_dup)); end if;
  update partners.stock_item x set
    part_master_id = case when d ? 'partMasterId' then nullif(d ->> 'partMasterId', '')::uuid else x.part_master_id end,
    name = case when d ? 'name' then btrim(d ->> 'name') else x.name end,
    brand = case when d ? 'brand' then nullif(btrim(d ->> 'brand'), '') else x.brand end,
    part_number = case when d ? 'partNumber' then nullif(btrim(d ->> 'partNumber'), '') else x.part_number end,
    condition = case when d ? 'condition' then d ->> 'condition' else x.condition end,
    part_type = case when d ? 'partType' then nullif(d ->> 'partType', '') else x.part_type end,
    price_jmd = case when d ? 'price' then round((d ->> 'price')::numeric, 2) else x.price_jmd end,
    cost_jmd = case when d ? 'cost' then round((d ->> 'cost')::numeric, 2) else x.cost_jmd end,
    shelf_spot = case when d ? 'shelfSpot' then nullif(btrim(d ->> 'shelfSpot'), '') else x.shelf_spot end,
    low_stock_at = case when d ? 'lowStockAt' then (d ->> 'lowStockAt')::integer else x.low_stock_at end,
    sku = v_sku, barcode = v_barcode
  where x.id = i.id;
  return partners.finish_request(p_actor, p_key, partners.counts_json(i.id));
end $$;

create function partners.archive_item(p_actor uuid, p_business uuid, p_item uuid, p_archive boolean, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; i partners.stock_item;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, case when p_archive then 'archive_item' else 'restore_item' end);
  if v is not null then return v; end if;
  select * into i from partners.stock_item x where x.id = p_item and x.business_id = p_business;
  if i.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
  perform partners.need_open_location(p_business, i.location_id);
  select * into i from partners.stock_item x where x.id = p_item for update;
  if p_archive and (i.on_hand > 0 or i.faulty_on_hand > 0) then
    perform partners.fail('409', 'has_stock', 'Sell, correct or move the stock first.', jsonb_build_object('itemId', i.id, 'onHand', i.on_hand, 'faulty', i.faulty_on_hand));
  end if;
  update partners.stock_item set archived_at = case when p_archive then coalesce(archived_at, now()) end where id = i.id;
  return partners.finish_request(p_actor, p_key, partners.counts_json(i.id) || jsonb_build_object('archived', p_archive));
end $$;

-- Reading stock ----------------------------------------------------------------------------------
create function partners.item_json(i partners.stock_item, p_cost boolean) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'shopId', i.location_id, 'name', i.name, 'brand', i.brand, 'partNumber', i.part_number,
    'condition', i.condition, 'partType', i.part_type, 'price', i.price_jmd, 'shelfSpot', i.shelf_spot, 'sku', i.sku, 'barcode', i.barcode,
    'lowStockAt', i.low_stock_at, 'onHand', i.on_hand, 'faulty', i.faulty_on_hand, 'linked', i.part_master_id is not null,
    'archived', i.archived_at is not null, 'updatedAt', i.updated_at)
    || case when p_cost then jsonb_build_object('cost', i.cost_jmd) else '{}' end;
$$;

-- Search words are plain text: %, _ and \ mean themselves.
create function partners.like_words(p text) returns text language sql immutable set search_path = '' as $$
  select '%' || replace(replace(replace(btrim(p), '\', '\\'), '%', '\%'), '_', '\_') || '%';
$$;
create function partners.number_norm(p text) returns text language sql immutable set search_path = '' as $$
  select nullif(upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')), '');
$$;

-- f: shop, q, low, out, notLinked, faulty, condition, partType, archived, sort (name|count|recent), afterKey, afterId, limit
create function partners.list_stock(p_actor uuid, p_business uuid, f jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v_key text; v_type text; v_cmp text := '>'; v_dir text := 'asc'; v_rows jsonb; v_next jsonb; v_exact uuid[];
  v_q text := nullif(btrim(f ->> 'q'), ''); v_shop uuid := (f ->> 'shop')::uuid; v_limit int := least(greatest(coalesce((f ->> 'limit')::int, 50), 1), 100);
begin
  v_role := partners.read_role(p_actor, p_business);
  case coalesce(f ->> 'sort', 'name')
    when 'count' then v_key := 'i.on_hand'; v_type := 'integer';
    when 'recent' then v_key := 'i.updated_at'; v_type := 'timestamptz'; v_cmp := '<'; v_dir := 'desc';
    else v_key := 'lower(i.name)'; v_type := 'text';
  end case;
  execute format($q$
    with r as (
      select i as item, %1$s as k, i.id as id, row_number() over (order by %1$s %3$s, i.id %3$s) as n
      from partners.stock_item i
      where i.business_id = $1 and ($2 is null or i.location_id = $2)
        and (i.archived_at is not null) = coalesce(($3 ->> 'archived')::boolean, false)
        and ($4 is null or i.name ilike partners.like_words($4) or i.brand ilike partners.like_words($4) or i.sku ilike partners.like_words($4)
             or i.barcode = $4 or i.part_number_norm like partners.number_norm($4) || '%%')
        and (not coalesce(($3 ->> 'low')::boolean, false) or (i.on_hand > 0 and i.on_hand <= i.low_stock_at))
        and (not coalesce(($3 ->> 'out')::boolean, false) or i.on_hand = 0)
        and (not coalesce(($3 ->> 'notLinked')::boolean, false) or i.part_master_id is null)
        and (not coalesce(($3 ->> 'faulty')::boolean, false) or i.faulty_on_hand > 0)
        and ($3 ->> 'condition' is null or i.condition = $3 ->> 'condition')
        and ($3 ->> 'partType' is null or i.part_type = $3 ->> 'partType')
        and ($3 ->> 'afterId' is null or (%1$s, i.id) %2$s (($3 ->> 'afterKey')::%4$s, ($3 ->> 'afterId')::uuid))
      order by %1$s %3$s, i.id %3$s limit $5 + 1)
    select coalesce(jsonb_agg(partners.item_json(r.item, $6) order by r.n) filter (where r.n <= $5), '[]'),
      case when max(r.n) > $5 then (jsonb_agg(jsonb_build_object('afterKey', r.k::text, 'afterId', r.id)) filter (where r.n = $5)) -> 0 end
    from r $q$, v_key, v_cmp, v_dir, v_type)
    into v_rows, v_next using p_business, v_shop, f, v_q, v_limit, v_role <> 'staff';
  -- A scanned barcode or a typed SKU opens its item straight away.
  if v_q is not null then
    select array_agg(i.id) into v_exact from partners.stock_item i
      where i.business_id = p_business and (v_shop is null or i.location_id = v_shop) and i.archived_at is null
        and (upper(i.sku) = upper(v_q) or i.barcode = v_q);
  end if;
  return jsonb_build_object('items', v_rows, 'next', v_next, 'exactId', case when cardinality(v_exact) = 1 then v_exact[1] end);
end $$;

create function partners.home_tiles(p_actor uuid, p_business uuid, p_shop uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.read_role(p_actor, p_business);
  return partners.stock_summary(p_business, p_shop);
end $$;

create function partners.get_item(p_actor uuid, p_business uuid, p_item uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role text; i partners.stock_item;
begin
  v_role := partners.read_role(p_actor, p_business);
  select * into i from partners.stock_item x where x.id = p_item and x.business_id = p_business;
  if i.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
  return partners.item_json(i, v_role <> 'staff') || jsonb_build_object('part', (
    select jsonb_build_object('id', p.id, 'name', p.name, 'manufacturer', p.manufacturer, 'partNumber', p.oem_part_number)
    from public.part_master p where p.id = i.part_master_id));
end $$;

-- Moves ------------------------------------------------------------------------------------------
create function partners.move_json(m partners.stock_move, p_cost boolean) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'at', m.created_at, 'kind', m.kind, 'bucket', m.bucket, 'qty', m.qty_change, 'price', m.unit_price_jmd,
    'reason', m.reason, 'note', m.note, 'shopId', m.location_id, 'who', partners.person_name(m.created_by),
    'item', (select jsonb_build_object('id', i.id, 'name', i.name, 'sku', i.sku, 'partNumber', i.part_number) from partners.stock_item i where i.id = m.stock_item_id),
    'otherShopId', case when m.kind in ('transfer_out', 'transfer_in') then
      (select o.location_id from partners.stock_move o where o.pair_id = m.pair_id and o.id <> m.id limit 1) end,
    'saleId', m.sale_id,
    'saleParts', case when m.sale_id is not null then (select count(*) from partners.stock_move o where o.sale_id = m.sale_id) end,
    'returned', case when m.kind = 'sold' then (select coalesce(sum(r.qty_change), 0) from partners.stock_move r where r.returns_move_id = m.id
      and not exists (select 1 from partners.stock_move u where u.undoes_move_id = r.id)) end,
    'undoneAt', (select u.created_at from partners.stock_move u where u.undoes_move_id = m.id),
    'undoes', (select jsonb_build_object('id', o.id, 'kind', o.kind, 'at', o.created_at) from partners.stock_move o where o.id = m.undoes_move_id))
    || case when p_cost then jsonb_build_object('cost', m.unit_cost_jmd) else '{}' end;
$$;

-- f: kinds[], from, to (Jamaica dates), who, shop, item, q, afterAt, afterSeq, limit
create function partners.list_moves(p_actor uuid, p_business uuid, f jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v_rows jsonb; v_next jsonb; v_q text := nullif(btrim(f ->> 'q'), '');
  v_limit int := least(greatest(coalesce((f ->> 'limit')::int, 50), 1), 100);
  v_from timestamptz := (f ->> 'from')::date::timestamp at time zone 'America/Jamaica';
  v_to timestamptz := ((f ->> 'to')::date + 1)::timestamp at time zone 'America/Jamaica';
begin
  v_role := partners.read_role(p_actor, p_business);
  with r as (
    select m as move, m.created_at, m.seq, row_number() over (order by m.created_at desc, m.seq desc) as n
    from partners.stock_move m
    where m.business_id = p_business
      and (f -> 'kinds' is null or (f -> 'kinds') ? m.kind)
      and (v_from is null or m.created_at >= v_from) and (v_to is null or m.created_at < v_to)
      and (f ->> 'who' is null or m.created_by = (f ->> 'who')::uuid)
      and (f ->> 'shop' is null or m.location_id = (f ->> 'shop')::uuid)
      and (f ->> 'item' is null or m.stock_item_id = (f ->> 'item')::uuid)
      and (v_q is null or exists (select 1 from partners.stock_item i where i.id = m.stock_item_id
        and (i.name ilike partners.like_words(v_q) or i.sku ilike partners.like_words(v_q) or i.barcode = v_q
             or i.part_number_norm like partners.number_norm(v_q) || '%')))
      and (f ->> 'afterAt' is null or (m.created_at, m.seq) < ((f ->> 'afterAt')::timestamptz, (f ->> 'afterSeq')::bigint))
    order by m.created_at desc, m.seq desc limit v_limit + 1)
  select coalesce(jsonb_agg(partners.move_json(r.move, v_role <> 'staff') order by r.n) filter (where r.n <= v_limit), '[]'),
    case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('afterAt', r.created_at::text, 'afterSeq', r.seq)) filter (where r.n = v_limit)) -> 0 end
    into v_rows, v_next from r;
  return jsonb_build_object('moves', v_rows, 'next', v_next);
end $$;

create function partners.get_sale(p_actor uuid, p_business uuid, p_sale uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role text; s partners.sale;
begin
  v_role := partners.read_role(p_actor, p_business);
  select * into s from partners.sale x where x.id = p_sale and x.business_id = p_business;
  if s.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that sale.'); end if;
  return (select jsonb_build_object('id', s.id, 'at', s.created_at, 'who', partners.person_name(s.created_by), 'shopId', s.location_id, 'note', s.note,
      'total', sum(-m.qty_change * m.unit_price_jmd), 'lines', jsonb_agg(partners.move_json(m, v_role <> 'staff') order by m.seq),
      'undoBlocked', case
        when bool_and(exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id)) then 'already_undone'
        when bool_or(exists (select 1 from partners.stock_move r where r.returns_move_id = m.id
          and not exists (select 1 from partners.stock_move u where u.undoes_move_id = r.id))) then 'has_return' end)
    from partners.stock_move m where m.sale_id = s.id);
end $$;

-- Catalogue: confirmed parts and the cars they fit -------------------------------------------------
-- Cars that may take the parts of these groups: the listed car, the same car in another trim, its sister cars, and for
-- engine parts any car with that engine. parts_for_vehicle has the last word on each.
create function partners.maybe_cars(p_groups uuid[]) returns table (car_id uuid, year_from integer, listed boolean)
language sql stable set search_path = '' as $$
  with seed as (
    select l.vehicle_catalog_id as id, l.year_from, g.fit_scope from public.part_listing l
      join public.part_interchange_group g on g.id = l.interchange_group_id where l.interchange_group_id = any (p_groups)
    union
    select d.vehicle_catalog_id, d.year_from, g.fit_scope from public.part_fit_derived d
      join public.part_interchange_group g on g.id = d.interchange_group_id
      where d.interchange_group_id = any (p_groups) and d.status = 'live' and public.parts_auto_match_enabled()
  ), car as (
    select s.year_from, s.fit_scope, v.* from seed s join public.vehicle_catalog v on v.id = s.id
  ), fam as (
    select distinct p2.id, c.year_from from (select distinct platform_id, year_from from car where platform_id is not null) c
      join public.vehicle_platform p on p.id = c.platform_id
      join public.vehicle_platform p2 on p2.id = p.id or p2.id = p.parent_id or p2.parent_id = p.id or p2.parent_id = p.parent_id
  ), hit as (
    select c.id, c.year_from, true as listed from (select s.id, s.year_from from seed s) c
    union all select v.id, fam.year_from, false from fam join public.vehicle_catalog v on v.platform_id = fam.id
    union all select v.id, c.year_from, false from (select distinct lower(make) mk, lower(model) md, upper(btrim(coalesce(chassis_code, ''))) ch, year_from from car) c
      join public.vehicle_catalog v on lower(v.make) = c.mk and lower(v.model) = c.md and upper(btrim(coalesce(v.chassis_code, ''))) = c.ch
    union all select v.id, c.year_from, false from (select distinct engine_family_id, year_from from car where fit_scope = 'powertrain' and engine_family_id is not null) c
      join public.vehicle_catalog v on v.engine_family_id = c.engine_family_id
  )
  select v.id, max(h.year_from), bool_or(h.listed) from hit h join public.vehicle_catalog v on v.id = h.id
  where v.retired_at is null and v.merged_into_id is null group by v.id;
$$;

create function partners.car_json(v public.vehicle_catalog) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', v.id, 'make', v.make, 'model', v.model, 'yearFrom', nullif(v.production_start_year, 0), 'yearTo', nullif(v.production_end_year, 0),
    'trim', coalesce(nullif(v.catalog_trim, ''), v.trim_series), 'frame', v.chassis_code, 'engine', v.engine_code, 'drive', v.drivetrain, 'fuel', v.fuel_type);
$$;

-- "Fits these cars". At most 80 cars are checked, listed ones first; `more` says when there were others.
create function partners.item_fits(p_actor uuid, p_business uuid, p_item uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare i partners.stock_item; p public.part_master; v jsonb; v_all int;
begin
  perform partners.read_role(p_actor, p_business);
  select * into i from partners.stock_item x where x.id = p_item and x.business_id = p_business;
  if i.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
  select * into p from public.part_master x where x.id = i.part_master_id;
  if p.id is null then return '{"cars":[],"more":false}'; end if;
  with maybe as (
    select c.*, count(*) over () as n_all from partners.maybe_cars(array[p.interchange_group_id]) c order by c.listed desc, c.car_id limit 80
  ), fits as (
    select v2 as car, m.n_all, v2.make, v2.model, v2.production_start_year,
      exists (select 1 from public.parts_for_vehicle(v2.id, p.maintenance_component_id, greatest(v2.production_start_year, m.year_from)) f
              where f.part_id = p.id and f.match_status = 'live') as ok
    from maybe m join public.vehicle_catalog v2 on v2.id = m.car_id
  )
  select coalesce(jsonb_agg(partners.car_json(car) order by make, model, production_start_year) filter (where ok), '[]'), coalesce(max(n_all), 0)
    into v, v_all from fits;
  return jsonb_build_object('cars', v, 'more', v_all > 80);
end $$;

create function partners.may_use_catalogue(p_actor uuid) returns void language plpgsql stable set search_path = '' as $$
begin
  if not exists (select 1 from partners.member m join partners.business b on b.id = m.business_id
                 where m.user_id = p_actor and m.status = 'active' and b.status <> 'closed') and partners.roam_role(p_actor) is null then
    perform partners.fail('403', 'not_allowed', 'Add your business first.');
  end if;
end $$;

-- No make: makes and models with listed parts. With make and model: that car's versions.
create function partners.catalogue_cars(p_actor uuid, p_make text, p_model text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_groups uuid[];
begin
  perform partners.may_use_catalogue(p_actor);
  select array_agg(distinct p.interchange_group_id) into v_groups from public.part_master p where p.catalog_decision = 'confirmed' and p.interchange_group_id is not null;
  if p_make is null or p_model is null then
    return (select jsonb_build_object('models', coalesce(jsonb_agg(jsonb_build_object('make', q.make, 'model', q.model) order by lower(q.make), lower(q.model)), '[]'))
      from (select min(v.make) as make, min(v.model) as model from partners.maybe_cars(v_groups) c join public.vehicle_catalog v on v.id = c.car_id
            group by lower(btrim(v.make)), lower(btrim(v.model))) q);
  end if;
  return (select jsonb_build_object('cars', coalesce(jsonb_agg(partners.car_json(v) order by v.production_start_year, v.catalog_trim, v.id), '[]'))
    from partners.maybe_cars(v_groups) c join public.vehicle_catalog v on v.id = c.car_id
    where lower(btrim(v.make)) = lower(btrim(p_make)) and lower(btrim(v.model)) = lower(btrim(p_model)));
end $$;

-- Confirmed parts by words or number, or the ones that fit a car.
create function partners.catalogue_parts(p_actor uuid, p_query text, p_car uuid, p_year integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_words text := nullif(btrim(p_query), ''); v jsonb;
begin
  perform partners.may_use_catalogue(p_actor);
  if v_words is null and p_car is null then return '{"parts":[],"more":false}'; end if;
  with fits as materialized (
    select f.part_id, string_agg(distinct f.position, ', ') as pos from public.parts_for_vehicle(p_car, null, p_year) f
    where p_car is not null and f.match_status = 'live' group by f.part_id
  ), r as (
    select p.*, t.plain_name as type_name, fits.pos, row_number() over (order by lower(coalesce(t.plain_name, p.name)), lower(p.name), p.manufacturer, p.id) as n
    from public.part_master p
    left join public.maintenance_service_categories t on t.id = p.maintenance_component_id
    left join fits on fits.part_id = p.id
    where p.catalog_decision = 'confirmed' and (p_car is null or fits.part_id is not null)
      and (v_words is null or p.name ilike partners.like_words(v_words) or p.manufacturer ilike partners.like_words(v_words)
           or t.plain_name ilike partners.like_words(v_words) or partners.number_norm(p.oem_part_number) like partners.number_norm(v_words) || '%')
    order by n limit 201
  )
  select jsonb_build_object('parts', coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'manufacturer', r.manufacturer,
      'partNumber', r.oem_part_number, 'type', coalesce(r.type_name, r.name), 'position', r.pos) order by r.n) filter (where r.n <= 200), '[]'),
    'more', count(*) > 200) into v from r;
  return v;
end $$;

-- Stock lists --------------------------------------------------------------------------------------
create function partners.start_upload(p_actor uuid, p_business uuid, p_shop uuid, p_file text, p_fingerprint text, p_rows integer, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; b partners.upload_batch;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'start_upload');
  if v is not null then return v; end if;
  perform partners.need_open_location(p_business, p_shop);
  if p_rows > 5000 then perform partners.fail('413', 'too_many_rows', 'A file can have 5,000 rows at most. Split it and load each part.'); end if;
  perform pg_advisory_xact_lock(hashtextextended('partners.upload:' || p_shop::text, 0));
  select * into b from partners.upload_batch x where x.location_id = p_shop and x.file_fingerprint = p_fingerprint and x.status = 'loaded';
  if b.id is not null then
    perform partners.fail('409', 'already_loaded', 'You already loaded this file here.', jsonb_build_object('batchId', b.id, 'loadedAt', b.loaded_at));
  end if;
  perform partners.need_limit('upload:' || p_actor, 10, 3600, 'That''s a lot of files. Try again in an hour.');
  perform partners.need_limit('upload:' || p_actor, 30, 86400, 'That''s a lot of files for one day. Try again tomorrow.');
  -- The same person starting the same file again carries on with their first try.
  select * into b from partners.upload_batch x where x.location_id = p_shop and x.file_fingerprint = p_fingerprint
    and x.created_by = p_actor and x.status in ('receiving', 'checked') order by x.created_at desc limit 1 for update;
  if b.id is null then
    insert into partners.upload_batch (business_id, location_id, file_name, file_fingerprint, rows_total, created_by)
      values (p_business, p_shop, p_file, p_fingerprint, p_rows, p_actor) returning * into b;
  else
    delete from partners.upload_row where batch_id = b.id;
    update partners.upload_batch set status = 'receiving', file_name = p_file, rows_total = p_rows, rows_skipped = 0 where id = b.id;
  end if;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('batchId', b.id));
end $$;

create function partners.need_batch(p_business uuid, p_batch uuid) returns partners.upload_batch language plpgsql set search_path = '' as $$
declare b partners.upload_batch;
begin
  select * into b from partners.upload_batch where id = p_batch and business_id = p_business for update;
  if b.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that file.'); end if;
  return b;
end $$;

-- p_rows: [{ rowNo, raw, data, problem }], cleaned by the server. Sending a page again replaces it, so no request key is needed.
create function partners.put_upload_rows(p_actor uuid, p_business uuid, p_batch uuid, p_rows jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare b partners.upload_batch; v_got int;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  b := partners.need_batch(p_business, p_batch);
  if b.status <> 'receiving' then perform partners.fail('409', 'not_receiving', 'This file was already checked. Start again.'); end if;
  if exists (select 1 from jsonb_array_elements(p_rows) r where (r ->> 'rowNo')::int not between 1 and b.rows_total) then
    perform partners.fail('422', 'rows', 'Those rows don''t belong to this file. Start again.');
  end if;
  insert into partners.upload_row (batch_id, row_no, raw, data, result, problem)
    select b.id, (r ->> 'rowNo')::int, r -> 'raw', coalesce(r -> 'data', '{}'), case when r ->> 'problem' is null then 'new' else 'skipped' end, r ->> 'problem'
    from jsonb_array_elements(p_rows) r
    on conflict (batch_id, row_no) do update set raw = excluded.raw, data = excluded.data, result = excluded.result, problem = excluded.problem, part_master_id = null;
  update partners.upload_batch set updated_at = now() where id = b.id;
  select count(*) into v_got from partners.upload_row where batch_id = b.id;
  return jsonb_build_object('received', v_got, 'total', b.rows_total);
end $$;

-- Works out new, updated and skipped rows and the catalogue part each one means. Changes no stock.
create function partners.check_upload(p_actor uuid, p_business uuid, p_batch uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare b partners.upload_batch; v_got int;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  b := partners.need_batch(p_business, p_batch);
  if b.status = 'receiving' then
    select count(*) into v_got from partners.upload_row where batch_id = b.id;
    if v_got <> b.rows_total then
      perform partners.fail('409', 'rows_missing', 'Some rows didn''t arrive. Try again.', jsonb_build_object('received', v_got, 'total', b.rows_total));
    end if;
    perform partners.skip_repeated_rows(b.id);
    update partners.upload_row u set result = q.result, problem = q.problem
    from (
      select k.row_no, case when k.n > 1 then 'skipped' when k.n = 1 then 'updated' else 'new' end as result,
        case when k.n > 1 then 'This matches more than one of your parts' end as problem
      from (select r.row_no, coalesce(cardinality(partners.match_upload_row(b.location_id, b.id, r.data)), 0) as n
            from partners.upload_row r where r.batch_id = b.id and r.result <> 'skipped') k
    ) q where u.batch_id = b.id and u.row_no = q.row_no;
    -- One exact confirmed part: same maker, same number.
    update partners.upload_row u set part_master_id = q.id
    from (
      select r.row_no, (array_agg(p.id))[1] as id
      from partners.upload_row r join public.part_master p on p.catalog_decision = 'confirmed'
        and partners.number_norm(p.oem_part_number) = partners.number_norm(r.data ->> 'partNumber')
        and lower(btrim(p.manufacturer)) = lower(btrim(r.data ->> 'brand'))
      where r.batch_id = b.id and r.result <> 'skipped' group by r.row_no having count(*) = 1
    ) q where u.batch_id = b.id and u.row_no = q.row_no;
    update partners.upload_batch set status = 'checked',
      rows_skipped = (select count(*) from partners.upload_row r where r.batch_id = b.id and r.result = 'skipped') where id = b.id;
  elsif b.status = 'failed' then
    perform partners.fail('409', 'not_receiving', 'This file is too old. Start again.');
  end if;
  return jsonb_build_object('batchId', b.id);
end $$;

create function partners.batch_json(b partners.upload_batch) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', b.id, 'shopId', b.location_id, 'fileName', b.file_name, 'status', b.status, 'who', partners.person_name(b.created_by),
    'at', b.created_at, 'loadedAt', b.loaded_at, 'total', b.rows_total, 'loaded', b.rows_loaded, 'skipped', b.rows_skipped);
$$;

-- p_show: all, new, updated, skipped or matched.
create function partners.get_upload(p_actor uuid, p_business uuid, p_batch uuid, p_show text, p_after integer, p_limit integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare b partners.upload_batch; v_rows jsonb; v_last int; v_limit int := least(greatest(coalesce(p_limit, 50), 1), 500); v_n int;
begin
  if partners.read_role(p_actor, p_business) = 'staff' then perform partners.fail('403', 'not_allowed', 'Only owners and managers can do this.'); end if;
  select * into b from partners.upload_batch where id = p_batch and business_id = p_business;
  if b.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that file.'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('rowNo', q.row_no, 'result', q.result, 'problem', q.problem, 'raw', q.raw, 'data', q.data,
      'itemId', q.stock_item_id, 'part', (select jsonb_build_object('id', p.id, 'name', p.name, 'manufacturer', p.manufacturer, 'partNumber', p.oem_part_number)
        from public.part_master p where p.id = q.part_master_id)) order by q.row_no) filter (where q.n <= v_limit), '[]'),
    max(q.row_no) filter (where q.n = v_limit), count(*) into v_rows, v_last, v_n
  from (select r.*, row_number() over (order by r.row_no) as n from partners.upload_row r
        where r.batch_id = b.id and r.row_no > coalesce(p_after, 0)
          and (coalesce(p_show, 'all') = 'all' or r.result = p_show or (p_show = 'matched' and r.part_master_id is not null))
        order by r.row_no limit v_limit + 1) q;
  return partners.batch_json(b) || jsonb_build_object('rows', v_rows, 'next', case when v_n > v_limit then v_last end,
    'counts', (select jsonb_build_object('new', count(*) filter (where r.result = 'new'), 'updated', count(*) filter (where r.result = 'updated'),
      'skipped', count(*) filter (where r.result = 'skipped'), 'matched', count(*) filter (where r.part_master_id is not null))
      from partners.upload_row r where r.batch_id = b.id));
end $$;

create function partners.list_uploads(p_actor uuid, p_business uuid, p_before timestamptz, p_limit integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if partners.read_role(p_actor, p_business) = 'staff' then perform partners.fail('403', 'not_allowed', 'Only owners and managers can do this.'); end if;
  return (select jsonb_build_object('uploads', coalesce(jsonb_agg(partners.batch_json(q) order by q.loaded_at desc), '[]'))
    from (select * from partners.upload_batch b where b.business_id = p_business and b.status = 'loaded' and (p_before is null or b.loaded_at < p_before)
          order by b.loaded_at desc limit least(greatest(coalesce(p_limit, 50), 1), 100)) q);
end $$;

-- Roam Plug Admin. No partner person's name or email in any of these, and no cost. ------------------
create function partners.admin_businesses(p_actor uuid, p_status text, p_query text, p_after_name text, p_after_id uuid, p_limit integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_next jsonb; v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100); v_q text := nullif(btrim(p_query), '');
begin
  perform partners.need_roam(p_actor, false);
  with r as (
    select b.*, row_number() over (order by lower(b.name), b.id) as n from partners.business b
    where (p_status is null or b.status = p_status) and (v_q is null or b.name ilike partners.like_words(v_q) or b.parish ilike partners.like_words(v_q))
      and (p_after_id is null or (lower(b.name), b.id) > (lower(p_after_name), p_after_id))
    order by lower(b.name), b.id limit v_limit + 1)
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'parish', r.parish, 'status', r.status, 'signedUpAt', r.created_at,
      'shops', (select count(*) from partners.location l where l.business_id = r.id and l.status = 'open'),
      'items', (select count(*) from partners.stock_item i where i.business_id = r.id and i.archived_at is null)) order by r.n) filter (where r.n <= v_limit), '[]'),
    case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('afterName', r.name, 'afterId', r.id)) filter (where r.n = v_limit)) -> 0 end
    into v_rows, v_next from r;
  return jsonb_build_object('businesses', v_rows, 'next', v_next, 'counts', (
    select jsonb_build_object('waiting', count(*) filter (where status = 'waiting'), 'approved', count(*) filter (where status = 'approved'),
      'suspended', count(*) filter (where status = 'suspended'), 'closed', count(*) filter (where status = 'closed')) from partners.business));
end $$;

create function partners.admin_business(p_actor uuid, p_business uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  perform partners.need_roam(p_actor, false);
  select jsonb_build_object('id', b.id, 'name', b.name, 'phone', b.phone, 'parish', b.parish, 'status', b.status, 'statusReason', b.status_reason,
    'signedUpAt', b.created_at, 'approvedAt', b.approved_at, 'closedAt', b.closed_at,
    'staff', (select count(*) from partners.member m where m.business_id = b.id and m.status = 'active'),
    'sections', (select coalesce(jsonb_object_agg(s.section, s.is_on), '{}') from partners.business_section s where s.business_id = b.id),
    'shops', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'address', l.address, 'parish', l.parish, 'phone', l.phone,
      'hours', l.hours, 'lat', l.lat, 'lng', l.lng, 'status', l.status) order by l.created_at, l.id), '[]') from partners.location l where l.business_id = b.id),
    'stock', partners.stock_summary(b.id)) into v from partners.business b where b.id = p_business;
  if v is null then perform partners.fail('404', 'not_found', 'We couldn''t find that business.'); end if;
  return v;
end $$;

create function partners.admin_set_status(p_actor uuid, p_business uuid, p_action text, p_reason text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; b partners.business; v_new text;
begin
  perform partners.need_roam(p_actor, true);
  v := partners.claim_request(p_actor, p_key, 'admin:' || p_action);
  if v is not null then return v; end if;
  select * into b from partners.business x where x.id = p_business for update;
  if b.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that business.'); end if;
  if p_action in ('suspend', 'reopen') and nullif(btrim(p_reason), '') is null then perform partners.fail('422', 'reason', 'Say why.'); end if;
  v_new := case
    when p_action = 'approve' and b.status = 'waiting' then 'approved'
    when p_action = 'suspend' and b.status in ('waiting', 'approved') then 'suspended'
    -- Back to what it was: a business Roam never approved goes back to waiting.
    when p_action = 'reopen' and b.status in ('suspended', 'closed') then case when b.approved_at is null then 'waiting' else 'approved' end end;
  if v_new is null then
    perform partners.fail('409', 'wrong_status', format('This business is %s now.', case b.status when 'waiting' then 'waiting for its check' else b.status end),
      jsonb_build_object('status', b.status));
  end if;
  if p_action = 'reopen' and not exists (select 1 from partners.member m where m.business_id = b.id and m.role = 'owner' and m.status = 'active') then
    perform partners.fail('409', 'no_owner', 'This business has no owner any more, so it can''t be reopened.');
  end if;
  update partners.business set status = v_new, status_reason = case when p_action = 'suspend' then btrim(p_reason) end,
    approved_at = case when p_action = 'approve' then now() else approved_at end, approved_by = case when p_action = 'approve' then p_actor else approved_by end,
    closed_at = null, closed_by = null where id = b.id;
  insert into partners.admin_action (actor_id, action, business_id, reason) values (p_actor, p_action, b.id, nullif(btrim(p_reason), ''));
  return partners.finish_request(p_actor, p_key, jsonb_build_object('businessId', b.id, 'status', v_new));
end $$;

create function partners.admin_unlinked(p_actor uuid, p_query text, p_business uuid, p_after_name text, p_after_id uuid, p_limit integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_next jsonb; v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100); v_q text := nullif(btrim(p_query), '');
begin
  perform partners.need_roam(p_actor, false);
  with r as (
    select i.id, i.name, i.brand, i.part_number, i.condition, i.business_id, b.name as store, row_number() over (order by lower(i.name), i.id) as n
    from partners.stock_item i join partners.business b on b.id = i.business_id and b.status <> 'closed'
    where i.part_master_id is null and i.archived_at is null and (p_business is null or i.business_id = p_business)
      and (v_q is null or i.name ilike partners.like_words(v_q) or i.brand ilike partners.like_words(v_q) or i.part_number_norm like partners.number_norm(v_q) || '%')
      and (p_after_id is null or (lower(i.name), i.id) > (lower(p_after_name), p_after_id))
    order by lower(i.name), i.id limit v_limit + 1)
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'brand', r.brand, 'partNumber', r.part_number, 'condition', r.condition,
      'businessId', r.business_id, 'store', r.store) order by r.n) filter (where r.n <= v_limit), '[]'),
    case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('afterName', r.name, 'afterId', r.id)) filter (where r.n = v_limit)) -> 0 end
    into v_rows, v_next from r;
  return jsonb_build_object('items', v_rows, 'next', v_next);
end $$;

-- One store's unlinked items with the same maker and number as this part.
create function partners.admin_link_preview(p_actor uuid, p_business uuid, p_part uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.need_roam(p_actor, false);
  return (select jsonb_build_object('items', coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'brand', i.brand, 'partNumber', i.part_number,
      'condition', i.condition, 'shop', l.name) order by lower(i.name), i.id), '[]'))
    from public.part_master p join partners.stock_item i on i.business_id = p_business and i.part_master_id is null and i.archived_at is null
      and i.part_number_norm = partners.number_norm(p.oem_part_number) and lower(btrim(i.brand)) = lower(btrim(p.manufacturer))
    join partners.location l on l.id = i.location_id where p.id = p_part and p.catalog_decision = 'confirmed');
end $$;

create function partners.admin_link(p_actor uuid, p_business uuid, p_part uuid, p_items uuid[], p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_id uuid; v_n int := 0;
begin
  perform partners.need_roam(p_actor, true);
  v := partners.claim_request(p_actor, p_key, 'admin:link');
  if v is not null then return v; end if;
  if (select count(*) from partners.stock_item i where i.id = any (p_items) and i.business_id = p_business) <> (select count(distinct x) from unnest(p_items) x) then
    perform partners.fail('404', 'not_found', 'We couldn''t find those parts in this store.');
  end if;
  for v_id in select i.id from partners.stock_item i where i.id = any (p_items) order by i.id for update loop
    update partners.stock_item set part_master_id = p_part where id = v_id and part_master_id is null;
    if found then
      insert into partners.admin_action (actor_id, action, business_id, stock_item_id, part_master_id) values (p_actor, 'link', p_business, v_id, p_part);
      v_n := v_n + 1;
    end if;
  end loop;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('linked', v_n));
end $$;

create function partners.admin_log(p_actor uuid, p_who uuid, p_from date, p_to date, p_after_at timestamptz, p_after_id uuid, p_limit integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_next jsonb; v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  perform partners.need_roam(p_actor, false);
  with r as (
    select a.*, row_number() over (order by a.created_at desc, a.id desc) as n from partners.admin_action a
    where (p_who is null or a.actor_id = p_who)
      and (p_from is null or a.created_at >= p_from::timestamp at time zone 'America/Jamaica')
      and (p_to is null or a.created_at < (p_to + 1)::timestamp at time zone 'America/Jamaica')
      and (p_after_id is null or (a.created_at, a.id) < (p_after_at, p_after_id))
    order by a.created_at desc, a.id desc limit v_limit + 1)
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'at', r.created_at, 'who', partners.person_name(r.actor_id), 'action', r.action, 'reason', r.reason,
      'businessId', r.business_id, 'business', (select b.name from partners.business b where b.id = r.business_id),
      'item', (select i.name from partners.stock_item i where i.id = r.stock_item_id),
      'part', (select concat_ws(' ', p.manufacturer, p.name, p.oem_part_number) from public.part_master p where p.id = r.part_master_id)) order by r.n)
      filter (where r.n <= v_limit), '[]'),
    case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('afterAt', r.created_at::text, 'afterId', r.id)) filter (where r.n = v_limit)) -> 0 end
    into v_rows, v_next from r;
  return jsonb_build_object('actions', v_rows, 'next', v_next, 'people', (
    select coalesce(jsonb_agg(jsonb_build_object('userId', q.actor_id, 'name', partners.person_name(q.actor_id))), '[]')
    from (select distinct actor_id from partners.admin_action) q));
end $$;

-- Only these can be called, and only by the server. Everything else above is a helper. -------------
revoke all on all functions in schema partners from public, anon, authenticated;
do $$
declare r record; v_open text[] := array['roam_role', 'me', 'get_business', 'join_business', 'edit_business', 'close_business', 'list_shops', 'save_shop', 'close_shop',
  'list_people', 'send_invite', 'resend_invite', 'invite_to_send', 'invite_sent', 'invite_was_sent', 'revoke_invite', 'look_at_invite', 'accept_invite', 'change_role', 'remove_member',
  'edit_item', 'archive_item', 'list_stock', 'home_tiles', 'get_item', 'list_moves', 'get_sale', 'item_fits', 'catalogue_cars', 'catalogue_parts',
  'start_upload', 'put_upload_rows', 'check_upload', 'get_upload', 'list_uploads',
  'admin_businesses', 'admin_business', 'admin_set_status', 'admin_unlinked', 'admin_link_preview', 'admin_link', 'admin_log'];
  v_done int := 0;
begin
  for r in select p.oid::regprocedure as f, p.proname from pg_proc p where p.pronamespace = 'partners'::regnamespace loop
    if r.proname = any (v_open) then
      execute format('grant execute on function %s to service_role', r.f); v_done := v_done + 1;
    end if;
  end loop;
  if v_done <> cardinality(v_open) then raise exception 'expected % functions, found %', cardinality(v_open), v_done; end if;
end $$;
notify pgrst, 'reload schema';

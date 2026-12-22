-- Delete my account now knows about Roam Plug Partners (plan §8 "Account deletion").
-- Same two functions as 20261215112915_delete_own_account.sql with the partner parts added; nothing else changed.
-- Undo: run those two functions again from that file.

create or replace function platform.account_deletion_check(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
  return jsonb_build_object('canDelete', true, 'blocker', null, 'company', null);
end;
$$;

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

revoke all on function platform.account_deletion_check(uuid) from public, anon, authenticated;
revoke all on function platform.delete_own_account(uuid) from public, anon, authenticated;
grant execute on function platform.account_deletion_check(uuid) to service_role;
grant execute on function platform.delete_own_account(uuid) to service_role;

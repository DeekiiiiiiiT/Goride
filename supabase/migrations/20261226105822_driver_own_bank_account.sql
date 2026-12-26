-- Driver bank payments, slice 3 (docs/plans/driver-bank-payments.md): the driver's own bank account.
-- The driver saves it in Roam Driver, the fleet sees where to pay them, and it goes when it is no longer needed.
-- Goes live before the server. The old copies are taken out by 20261226105823, after the server and web are live.

-- 1. The driver saves their own account ------------------------------------------------------------
-- p: org, driverId (their main id), driverIds[], accountName, bankName, branch, accountNumber, accountType, seen (updated_at the phone showed, or null)
create or replace function fleet.save_driver_bank_account(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org uuid := (p ->> 'org')::uuid;
  v_driver text := p ->> 'driverId';
  v_ids text[] := array(select jsonb_array_elements_text(p -> 'driverIds'));
  v_name text := btrim(coalesce(p ->> 'accountName', ''));
  v_bank text := btrim(coalesce(p ->> 'bankName', ''));
  v_branch text := btrim(coalesce(p ->> 'branch', ''));
  v_number text := coalesce(p ->> 'accountNumber', '');
  v_type text := p ->> 'accountType';
  v_old fleet.driver_bank_accounts%rowtype;
  v_had boolean;
begin
  if v_name = '' or length(v_name) > 80 or v_bank = '' or length(v_bank) > 80 or v_branch = '' or length(v_branch) > 80
     or v_number !~ '^[0-9]{5,20}$' or v_type is null or v_type not in ('savings', 'chequing') then
    raise exception 'Check the account details.' using errcode = 'P0001', hint = 'INVALID_DETAILS';
  end if;
  if not exists (select 1 from fleet.drivers d where d.organization_id = v_org::text and d.id = v_driver) then
    raise exception 'That driver was not found.' using errcode = 'P0001', hint = 'DRIVER_NOT_FOUND';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('driver_bank_account:' || v_org::text || ':' || v_driver, 0));
  select * into v_old from fleet.driver_bank_accounts
  where organization_id = v_org and driver_id = any (v_ids || v_driver)
  order by driver_id = v_driver desc limit 1 for update;
  v_had := found;
  -- The same details again (a lost answer, a second tap) change nothing.
  if v_had and (v_old.account_name, v_old.bank_name, v_old.branch, v_old.account_number, coalesce(v_old.account_type, ''))
     = (v_name, v_bank, v_branch, v_number, v_type) then
    return jsonb_build_object('changed', false);
  end if;
  if nullif(p ->> 'seen', '')::timestamptz is distinct from (case when v_had then v_old.updated_at end) then
    raise exception 'Your bank account was changed on another phone. Look at it again.' using errcode = 'P0001', hint = 'STALE_DETAILS';
  end if;
  -- One row per driver, under their main id.
  delete from fleet.driver_bank_accounts where organization_id = v_org and driver_id = any (v_ids) and driver_id <> v_driver;
  insert into fleet.driver_bank_accounts as b (organization_id, driver_id, account_name, bank_name, branch, account_number, account_type,
    details_changed_at, created_at, updated_at)
  values (v_org, v_driver, v_name, v_bank, v_branch, v_number, v_type, clock_timestamp(), now(), clock_timestamp())
  on conflict (organization_id, driver_id) do update set
    account_name = excluded.account_name, bank_name = excluded.bank_name, branch = excluded.branch,
    account_number = excluded.account_number, account_type = excluded.account_type,
    details_changed_at = excluded.details_changed_at, checked_by = null, checked_at = null, updated_at = excluded.updated_at;
  return jsonb_build_object('changed', true, 'last4Before', nullif(right(v_old.account_number, 4), ''), 'last4After', right(v_number, 4));
end;
$function$;

-- "I checked this with the driver" (rule 32), for exactly the details that were on the screen.
-- p: org, driverIds[], changedAt, actor
create or replace function fleet.check_driver_bank_account(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_ids text[] := array(select jsonb_array_elements_text(p -> 'driverIds'));
  v_row fleet.driver_bank_accounts%rowtype;
begin
  select * into v_row from fleet.driver_bank_accounts
  where organization_id = (p ->> 'org')::uuid and driver_id = any (v_ids)
  order by updated_at desc limit 1 for update;
  if not found or v_row.details_changed_at is distinct from nullif(p ->> 'changedAt', '')::timestamptz then
    raise exception 'The driver just changed their bank account. Look at it again.' using errcode = 'P0001', hint = 'STALE_DETAILS';
  end if;
  if v_row.checked_at is not null or v_row.details_changed_at is null then
    return jsonb_build_object('changed', false);
  end if;
  update fleet.driver_bank_accounts set checked_by = p ->> 'actor', checked_at = clock_timestamp()
  where organization_id = v_row.organization_id and driver_id = v_row.driver_id;
  return jsonb_build_object('changed', true, 'last4', right(v_row.account_number, 4));
end;
$function$;

create or replace function public.svc_driver_money(p_action text, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
begin
  return case p_action
    when 'post_transfer' then fleet.post_driver_transfer(p)
    when 'link_transfer' then fleet.link_driver_transfer(p)
    when 'unlink_line' then fleet.unlink_driver_line(p)
    when 'reverse_transfer' then fleet.reverse_driver_transfer(p)
    when 'use_kept' then fleet.use_kept_driver_money(p)
    when 'give_back' then fleet.give_back_kept_driver_money(p)
    when 'clear_payout' then fleet.clear_driver_payout(p)
    when 'save_pay_account' then fleet.save_pay_account(p)
    when 'save_notice' then fleet.save_driver_notice(p)
    when 'decline_notice' then fleet.decline_driver_notice(p)
    when 'pay_seen' then fleet.driver_pay_seen(p)
    when 'save_bank_account' then fleet.save_driver_bank_account(p)
    when 'check_bank_account' then fleet.check_driver_bank_account(p)
  end;
end;
$function$;

-- 2. A driver who left -----------------------------------------------------------------------------
-- 90 days after leaving, their account goes when nothing is owed either way, no money is kept, and no
-- message or payout waits. At most 100 a run.
create or replace function fleet.clean_left_driver_bank_accounts()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_n integer;
begin
  with gone as (
    select b.organization_id, b.driver_id
    from fleet.driver_bank_accounts b
    left join fleet.drivers d on d.id = b.driver_id
    cross join lateral (
      select array_remove(array[b.driver_id, d.user_id, d.payload_json ->> 'driverId'], null) as ids
    ) x
    where exists (
        select 1 from fleet.workforce_memberships m
        where m.organization_id = b.organization_id and m.user_id::text = any (x.ids)
          and m.status = 'ended' and m.ended_at < now() - interval '90 days'
      )
      and not exists (
        select 1 from fleet.workforce_memberships m
        where m.organization_id = b.organization_id and m.user_id::text = any (x.ids)
          and (m.status <> 'ended' or m.ended_at >= now() - interval '90 days')
      )
      -- The same open weeks as fleet.driver_open_owed, whichever side owes.
      and not exists (
        select 1 from ledger.driver_financial_periods w
        where w.organization_id = b.organization_id and w.driver_id = any (x.ids)
          and abs(w.settlement_amount) >= 0.01
          and w.closed_at is null and w.status <> 'closed'
          and coalesce(w.metadata -> 'periodFrozen', 'false'::jsonb) <> 'true'::jsonb
          and coalesce(w.metadata -> 'signedWeek', 'false'::jsonb) <> 'true'::jsonb
          and coalesce(w.metadata -> 'financeCore' ->> 'signedAt', '') = ''
          and coalesce(w.metadata -> 'financeCore' ->> 'balanceMovedTo', '') = ''
          and coalesce(w.metadata -> 'financeCore' ->> 'legacyCleanup', '') = ''
          and not exists (
            select 1 from fleet.finance_period_locks k
            where k.organization_id = b.organization_id::text and k.week_start = w.period_anchor
          )
      )
      and not exists (
        select 1 from fleet.driver_payments t
        where t.organization_id = b.organization_id and t.driver_id = any (x.ids) and t.status = 'posted' and t.kept_minor > 0
      )
      and not exists (
        select 1 from fleet.driver_payment_notices n
        where n.organization_id = b.organization_id and n.driver_id = any (x.ids) and n.status = 'sent'
      )
      and not exists (
        select 1 from ledger.settlement_movements s
        where s.organization_id = b.organization_id and s.driver_id = any (x.ids) and s.kind = 'pay' and s.status = 'pending'
      )
    order by b.organization_id, b.driver_id
    limit 100
  )
  delete from fleet.driver_bank_accounts b using gone g
  where b.organization_id = g.organization_id and b.driver_id = g.driver_id;
  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;

do $$
declare
  f regprocedure;
begin
  foreach f in array array[
    'fleet.save_driver_bank_account(jsonb)', 'fleet.check_driver_bank_account(jsonb)', 'fleet.clean_left_driver_bank_accounts()'
  ]::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $$;
revoke all on function public.svc_driver_money(text, jsonb) from public, anon, authenticated;
grant execute on function public.svc_driver_money(text, jsonb) to service_role;
-- The account changes only through the functions above.
revoke insert, update, delete on table fleet.driver_bank_accounts, public.fleet_driver_bank_accounts from service_role;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron missing; the clean-up is not scheduled';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'driver-bank-accounts-clean-up';
  perform cron.schedule('driver-bank-accounts-clean-up', '25 8 * * *', 'select fleet.clean_left_driver_bank_accounts()'); -- 3:25 am in Jamaica
end $$;

-- 3. Delete my account -----------------------------------------------------------------------------
-- The same function as in 20261223151720 with the driver's bank accounts added.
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
$$;

-- Close direct database access that skipped the company and role checks.
--
-- 1. driver_profiles: a policy open to everyone (it was meant for the server only) let any
--    visitor read and change every driver's record, and new rows could name any company.
-- 2. organizations: an owner could change their own plan, modules and payout switches.
-- 3. Company rules that also trusted user_metadata, which people can edit themselves.
-- 4. Role look-ups that answered about anybody, tables with no row rules, and new tables
--    that were opened to visitors automatically.
-- The server (service_role) keeps full access throughout.

begin;

-- 1. Driver profiles -------------------------------------------------------------------

drop policy if exists "Service role full access" on public.driver_profiles;

revoke all on public.driver_profiles from anon;
revoke all on public.driver_profiles from authenticated;
grant select, insert, update on public.driver_profiles to authenticated;

-- current_user is only 'authenticated' when the app writes directly. Server functions run as
-- service_role or as the function's owner, so they still set these fields.
create or replace function public.driver_profiles_keep_server_fields()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.fleet_id := null;
    new.fleet_joined_at := null;
    new.fleet_role := null;
    new.dispatch_pilot := false;
    new.manual_start_trip_enabled := true;
    new.background_check_date := null;
    new.suspended_reason := null;
    new.suspended_by := null;
    new.deactivated_reason := null;
    new.deactivated_by := null;
    return new;
  end if;

  new.id := old.id;
  new.user_id := old.user_id;
  new.created_at := old.created_at;
  new.fleet_id := old.fleet_id;
  new.fleet_joined_at := old.fleet_joined_at;
  new.fleet_role := old.fleet_role;
  -- A company's driver can't turn themselves into an independent one.
  if old.fleet_id is not null then
    new.mode := old.mode;
  end if;
  new.status := old.status;
  new.dispatch_pilot := old.dispatch_pilot;
  new.manual_start_trip_enabled := old.manual_start_trip_enabled;
  -- A person may ask for a background check; only the server gives the result.
  if not (old.background_check_status is null and new.background_check_status = 'pending') then
    new.background_check_status := old.background_check_status;
  end if;
  new.background_check_date := old.background_check_date;
  new.suspended_at := old.suspended_at;
  new.suspended_reason := old.suspended_reason;
  new.suspended_by := old.suspended_by;
  new.deactivated_at := old.deactivated_at;
  new.deactivated_reason := old.deactivated_reason;
  new.deactivated_by := old.deactivated_by;
  return new;
end;
$$;

revoke all on function public.driver_profiles_keep_server_fields() from public, anon, authenticated;

drop trigger if exists trg_driver_profiles_keep_server_fields on public.driver_profiles;
create trigger trg_driver_profiles_keep_server_fields
  before insert or update on public.driver_profiles
  for each row execute function public.driver_profiles_keep_server_fields();

-- The trigger now protects those fields, so the update rule only has to say whose row it is.
drop policy if exists "Drivers can update own profile" on public.driver_profiles;
create policy "Drivers can update own profile" on public.driver_profiles
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- 2. Companies ---------------------------------------------------------------------------

revoke all on public.organizations from anon;
revoke all on public.organizations from authenticated;
grant select on public.organizations to authenticated;
-- Contact details only. Plan, modules, payouts, two-step rule, owner and status belong to the server.
grant update (
  name, contact_email, contact_phone, billing_email,
  address_line1, address_line2, city, state_province, postal_code, country
) on public.organizations to authenticated;

-- 3. Company rules: only the trusted sign-in record counts ---------------------------------

do $$
declare
  p record;
  cleaned text;
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where coalesce(qual, '') || coalesce(with_check, '') like '%user_metadata%'
  loop
    if p.with_check is not null then
      raise exception 'Unexpected write rule using user_metadata: %.% %', p.schemaname, p.tablename, p.policyname;
    end if;
    cleaned := regexp_replace(
      p.qual,
      ',\s*\(\(auth\.jwt\(\) -> ''user_metadata''::text\) ->> ''[A-Za-z_]+''::text\)',
      '', 'g');
    if cleaned like '%user_metadata%' then
      raise exception 'Could not clean rule %.% %', p.schemaname, p.tablename, p.policyname;
    end if;
    execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename, cleaned);
  end loop;
end;
$$;

-- 4a. Role look-ups answer about the caller only (staff and the server may ask about anyone) ----

create or replace function public.rbac_may_ask_about(p_user_id uuid)
returns boolean
language sql
stable security definer
set search_path to ''
as $$
  select coalesce(auth.role(), '') not in ('authenticated', 'anon')
      or p_user_id is not distinct from auth.uid()
      or platform.is_platform_user(auth.uid());
$$;
revoke all on function public.rbac_may_ask_about(uuid) from public, anon, authenticated;
grant execute on function public.rbac_may_ask_about(uuid) to service_role;

create or replace function public.rbac_is_platform_user(p_user_id uuid)
returns boolean language sql stable security definer set search_path to 'platform', 'public'
as $$ select public.rbac_may_ask_about(p_user_id) and platform.is_platform_user(p_user_id); $$;

create or replace function public.rbac_user_has_permission(p_user_id uuid, p_permission_key text)
returns boolean language sql stable security definer set search_path to 'platform', 'public'
as $$ select public.rbac_may_ask_about(p_user_id) and platform.user_has_permission(p_user_id, p_permission_key); $$;

create or replace function public.rbac_user_has_product_access(p_user_id uuid, p_product_key text)
returns boolean language sql stable security definer set search_path to 'platform', 'public'
as $$ select public.rbac_may_ask_about(p_user_id) and platform.user_has_product_access(p_user_id, p_product_key); $$;

create or replace function public.rbac_user_max_role_level(p_user_id uuid)
returns integer language sql stable security definer set search_path to 'platform', 'public'
as $$ select case when public.rbac_may_ask_about(p_user_id) then platform.user_max_role_level(p_user_id) end; $$;

create or replace function public.rbac_user_permission_keys(p_user_id uuid)
returns text[] language sql stable security definer set search_path to 'platform', 'public'
as $$ select case when public.rbac_may_ask_about(p_user_id) then platform.user_permission_keys(p_user_id) else '{}'::text[] end; $$;

-- 4b. Server-only tables that had no row rules. No app reads them directly. --------------------

do $$
declare t text;
begin
  foreach t in array array[
    'platform.ownership_transfers',
    'fleet.dual_write_metrics', 'fleet.expense_bill_lines', 'fleet.expense_bill_payments',
    'fleet.expense_bills', 'fleet.expense_coverage_periods', 'fleet.finance_period_lines',
    'fleet.finance_statement_alerts', 'fleet.inv_alert_rule', 'fleet.module_purchases',
    'fleet.toll_tag_assignments', 'fleet.workforce_memberships'
  ] loop
    if to_regclass(t) is not null then
      execute format('alter table %s enable row level security', t);
      execute format('revoke all on %s from anon, authenticated', t);
    end if;
  end loop;
end;
$$;

-- 4c. A new table is closed until its migration opens it on purpose. ----------------------------

alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema fleet revoke all on tables from authenticated;
alter default privileges for role postgres in schema platform revoke all on tables from authenticated;

commit;

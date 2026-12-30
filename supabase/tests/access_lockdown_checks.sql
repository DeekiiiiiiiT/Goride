-- Checks for *_access_lockdown.sql. Test copy only; everything is rolled back.
-- docker exec -i <db container> psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/access_lockdown_checks.sql
begin;

insert into auth.users (id, email, aud, role, raw_app_meta_data, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-0000000000a1', 'lock-driver@local.test', 'authenticated', 'authenticated', '{"role":"driver"}', '{}'),
  ('aaaaaaaa-0000-4000-8000-0000000000a2', 'lock-other@local.test', 'authenticated', 'authenticated', '{"role":"driver"}', '{}'),
  ('aaaaaaaa-0000-4000-8000-0000000000a3', 'lock-owner@local.test', 'authenticated', 'authenticated', '{"role":"admin"}', '{}');
delete from public.driver_profiles where user_id::text like 'aaaaaaaa-0000-4000-8000-%';
insert into public.organizations (id, owner_id, name) values
  ('bbbbbbbb-0000-4000-8000-0000000000b1', 'aaaaaaaa-0000-4000-8000-0000000000a3', 'Lock Co');
insert into public.driver_profiles (user_id, mode, fleet_id, status) values
  ('aaaaaaaa-0000-4000-8000-0000000000a2', 'fleet', 'bbbbbbbb-0000-4000-8000-0000000000b1', 'active');

create function pg_temp.sign_in(uid text, meta jsonb default '{}') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated', 'user_metadata', meta)::text, true);
$$;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;

-- A visitor reads and changes nothing
set local role anon;
do $$ begin
  perform 1 from public.driver_profiles;
  raise exception 'FAILED: a visitor can read driver profiles';
exception when insufficient_privilege then raise notice 'ok: a visitor cannot read driver profiles'; end $$;
do $$ begin
  perform 1 from public.organizations;
  raise exception 'FAILED: a visitor can read companies';
exception when insufficient_privilege then raise notice 'ok: a visitor cannot read companies'; end $$;
reset role;

-- A new driver sets themselves up, and can't name a company
select pg_temp.sign_in('aaaaaaaa-0000-4000-8000-0000000000a1');
set local role authenticated;
insert into public.driver_profiles (user_id, mode, fleet_id, status, display_name)
  values ('aaaaaaaa-0000-4000-8000-0000000000a1', 'independent', 'bbbbbbbb-0000-4000-8000-0000000000b1', 'pending', 'New Driver');
select pg_temp.check((select count(*) from public.driver_profiles) = 1, 'a driver sees only their own profile');
select pg_temp.check((select fleet_id is null from public.driver_profiles), 'a new profile cannot name a company');
update public.driver_profiles set phone = '+18765550123', onboarding_complete = true, mode = 'independent', fleet_id = null
  where user_id = 'aaaaaaaa-0000-4000-8000-0000000000a1';
select pg_temp.check((select onboarding_complete and phone = '+18765550123' from public.driver_profiles), 'finishing setup still saves');
update public.driver_profiles set fleet_id = 'bbbbbbbb-0000-4000-8000-0000000000b1', status = 'active',
  dispatch_pilot = true, background_check_status = 'passed';
select pg_temp.check((select fleet_id is null and status = 'pending' and not dispatch_pilot and background_check_status is null
  from public.driver_profiles), 'company, status and checks cannot be self-changed');
update public.driver_profiles set background_check_status = 'pending';
select pg_temp.check((select background_check_status = 'pending' from public.driver_profiles), 'asking for a background check still works');
do $$ begin
  insert into public.driver_profiles (user_id, mode, status) values ('aaaaaaaa-0000-4000-8000-0000000000a3', 'independent', 'pending');
  raise exception 'FAILED: a driver made a profile for someone else';
exception when insufficient_privilege then raise notice 'ok: no profile for someone else'; end $$;
update public.driver_profiles set display_name = 'hacked' where user_id = 'aaaaaaaa-0000-4000-8000-0000000000a2';
reset role;
select pg_temp.check((select display_name is distinct from 'hacked' from public.driver_profiles where user_id = 'aaaaaaaa-0000-4000-8000-0000000000a2'), 'another driver''s profile is out of reach');

-- A company's driver can't go independent, and sees their company
select pg_temp.sign_in('aaaaaaaa-0000-4000-8000-0000000000a2');
set local role authenticated;
update public.driver_profiles set mode = 'independent';
select pg_temp.check((select mode = 'fleet' from public.driver_profiles), 'a company driver stays a company driver');
select pg_temp.check((select count(*) from public.organizations where id = 'bbbbbbbb-0000-4000-8000-0000000000b1') = 1, 'a driver still sees their company name');
reset role;

-- The server still links and unlinks
set local role service_role;
update public.driver_profiles set fleet_id = null, status = 'suspended' where user_id = 'aaaaaaaa-0000-4000-8000-0000000000a2';
select pg_temp.check((select fleet_id is null and status = 'suspended' from public.driver_profiles where user_id = 'aaaaaaaa-0000-4000-8000-0000000000a2'), 'the server can still change those fields');
reset role;

-- An owner edits contact details, never the plan
select pg_temp.sign_in('aaaaaaaa-0000-4000-8000-0000000000a3');
set local role authenticated;
update public.organizations set contact_phone = '+18765550000' where id = 'bbbbbbbb-0000-4000-8000-0000000000b1';
select pg_temp.check((select contact_phone = '+18765550000' from public.organizations), 'an owner can edit contact details');
do $$ declare col text; begin
  foreach col in array array['subscription_tier','enabled_modules','subscribed_products','fleet_org_payout_enabled','require_owner_mfa','status','owner_id','service_lines','product_line'] loop
    begin
      execute format('update public.organizations set %I = %I', col, col);
      raise exception 'FAILED: an owner can change %', col;
    exception when insufficient_privilege then null; end;
  end loop;
  raise notice 'ok: plan, modules and switches are closed to owners';
end $$;
select pg_temp.check(not public.rbac_is_platform_user('aaaaaaaa-0000-4000-8000-0000000000a2'), 'role look-up: nothing about others');
select pg_temp.check(public.rbac_user_permission_keys('aaaaaaaa-0000-4000-8000-0000000000a2') = '{}', 'permission look-up: nothing about others');
reset role;

select pg_temp.check(not exists (select 1 from pg_policies where coalesce(qual,'')||coalesce(with_check,'') like '%user_metadata%'), 'no rule trusts user_metadata');
create table public.lock_probe (id int);
select pg_temp.check(not has_table_privilege('anon', 'public.lock_probe', 'select') and not has_table_privilege('authenticated', 'public.lock_probe', 'select')
  and has_table_privilege('service_role', 'public.lock_probe', 'select'), 'a new table starts closed to apps and open to the server');
select pg_temp.check(not has_table_privilege('authenticated', 'fleet.expense_bills', 'select') and
  (select relrowsecurity from pg_class where oid = 'fleet.expense_bills'::regclass), 'bills are server only');
rollback;

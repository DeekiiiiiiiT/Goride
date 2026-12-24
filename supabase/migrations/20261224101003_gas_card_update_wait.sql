-- Fleet Admin gas cards: staff choose how long Update now waits between updates (0 = no wait). It was a fixed 30 minutes and 6 a day.
alter table fleet.jaa_auto add column wait_minutes integer not null default 30 check (wait_minutes between 0 and 1440);

-- Earliest time Update now works again (null = now). The schedule isn't held back.
create or replace function fleet.jaa_auto_next_at()
returns timestamptz language sql stable security definer set search_path = '' as $$
  select max(r.started_at) + make_interval(mins => a.wait_minutes)
  from fleet.jaa_auto a join fleet.jaa_auto_run r on true
  group by a.wait_minutes
  having max(r.started_at) + make_interval(mins => a.wait_minutes) > now()
$$;

-- p_wait null (an older copy of the server) leaves the wait as it is.
drop function public.jaa_auto_settings_save(boolean, text[], boolean, text);
create function public.jaa_auto_settings_save(p_on boolean, p_times text[], p_tell boolean, p_actor text, p_wait integer default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_times time[];
begin
  if exists (select 1 from unnest(p_times) t where t !~ '^([01]\d|2[0-3]):[0-5]\d$') then raise exception 'Pick a time.' using errcode = 'P0422'; end if;
  v_times := array(select distinct t::time from unnest(p_times) t order by 1);
  if cardinality(v_times) not between 1 and 3 then raise exception 'Pick one to three times a day.' using errcode = 'P0422'; end if;
  if p_wait not between 0 and 1440 then raise exception 'Pick a wait from none to a day.' using errcode = 'P0422'; end if;
  if p_on and (select login_state from fleet.jaa_auto) in ('none', 'refused') then raise exception 'Save a JAA login first.' using errcode = 'P0422'; end if;
  update fleet.jaa_auto set schedule_on = p_on, times = v_times, tell_failed = p_tell, wait_minutes = coalesce(p_wait, wait_minutes), updated_by = p_actor, updated_at = now() where id;
  perform private.jaa_gas_schedule();
end $$;

create or replace function public.jaa_auto_overview()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a fleet.jaa_auto; v_code text;
begin
  perform fleet.jaa_auto_close_stale();
  select * into a from fleet.jaa_auto;
  select code into v_code from places.gas_card_program where mode = 'roam_managed'
  order by (status = 'active') desc, (code = (select company_code from fleet.jaa_auto_run where outcome = 'done' order by started_at desc limit 1)) desc nulls last, code limit 1;
  return jsonb_build_object(
    'username', a.username, 'loginState', a.login_state, 'loginAt', a.login_at,
    'scheduleOn', a.schedule_on, 'times', (select jsonb_agg(to_char(t, 'HH24:MI') order by t) from unnest(a.times) t), 'tellFailed', a.tell_failed, 'waitMinutes', a.wait_minutes,
    'running', exists (select 1 from fleet.jaa_auto_run where outcome = 'running'),
    'nextAllowedAt', fleet.jaa_auto_next_at(),
    'companyCode', v_code,
    'check', case when v_code is null then null else public.gas_card_check(v_code) end,
    'fleets', case when v_code is null then '[]'::jsonb else public.gas_card_fleet_balances(v_code) end,
    'fees', coalesce((select jsonb_agg(jsonb_build_object('fromMonth', to_char(from_month, 'YYYY-MM'), 'amount', amount) order by from_month desc)
      from fleet.gas_card_fee where company_code = v_code), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('receipt', p.receipt, 'paidOn', p.paid_on, 'amount', p.amount, 'cancelled', p.cancelled_at is not null,
        'shares', (select coalesce(jsonb_agg(jsonb_build_object('organizationId', s.organization_id, 'amount', s.amount) order by s.organization_id), '[]'::jsonb)
          from fleet.gas_card_payment_share s where s.company_code = p.company_code and s.receipt = p.receipt)) order by p.paid_on desc, p.receipt desc)
      from (select * from fleet.gas_card_payment where company_code = v_code order by paid_on desc, receipt desc limit 50) p), '[]'::jsonb),
    'runs', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'startedAt', r.started_at, 'finishedAt', r.finished_at,
        'by', case when r.started_by = 'schedule' then 'Schedule' else coalesce(fleet.jaa_staff_name(nullif(r.started_by, '')::uuid), 'Roam staff') end,
        'outcome', r.outcome, 'reason', r.reason, 'result', r.result) order by r.started_at desc)
      from (select * from fleet.jaa_auto_run order by started_at desc limit 20) r), '[]'::jsonb));
end $$;

revoke all on function fleet.jaa_auto_next_at() from public, anon, authenticated;
revoke all on function public.jaa_auto_settings_save(boolean,text[],boolean,text,integer) from public, anon, authenticated;
grant execute on function public.jaa_auto_settings_save(boolean,text[],boolean,text,integer) to service_role;
revoke all on function public.jaa_auto_overview() from public, anon, authenticated;

notify pgrst, 'reload schema';

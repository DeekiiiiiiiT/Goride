-- Gas cards: when JAA's website is slow or down at a planned time, Roam tries again by itself 20 minutes later, then an
-- hour after that, then leaves it to the next planned time. Only a login JAA has accepted is used, so a wrong password
-- is never sent again and again.
alter table fleet.jaa_auto add column if not exists retry_at timestamptz;
comment on column fleet.jaa_auto.retry_at is 'When a failed planned update is tried again; null when nothing waits.';

-- The planned times before (or at) and after a moment, in Jamaica time.
create or replace function fleet.jaa_auto_slots(p_at timestamptz, out last_at timestamptz, out next_at timestamptz)
language sql stable set search_path to '' as $$
  select max(s) filter (where s <= p_at), min(s) filter (where s > p_at)
  from fleet.jaa_auto a, unnest(a.times) t, generate_series(-1, 1) d,
    lateral (select (((p_at at time zone 'America/Jamaica')::date + d) + t) at time zone 'America/Jamaica' as s) x
$$;
revoke all on function fleet.jaa_auto_slots(timestamptz) from public, anon, authenticated;

-- Runs once, at the minute it was planned for. The job takes itself off first, so it can't come back next year.
create or replace function private.jaa_gas_retry() returns void
language plpgsql security definer set search_path to '' as $$
declare v_at timestamptz;
begin
  select retry_at into v_at from fleet.jaa_auto for update;
  update fleet.jaa_auto set retry_at = null where id;
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'jaa-gas-update-retry';
  -- Too old (the database was down at that minute), or someone's own update has worked since.
  if v_at is null or v_at < now() - interval '10 minutes'
    or (select outcome from fleet.jaa_auto_run order by started_at desc limit 1) is distinct from 'failed' then return; end if;
  perform private.invoke_jaa_gas_update();
end $$;
revoke all on function private.jaa_gas_retry() from public, anon, authenticated;

create or replace function private.jaa_gas_retry_plan() returns void
language plpgsql security definer set search_path to '' as $$
declare a fleet.jaa_auto; v_last timestamptz; v_next timestamptz; v_at timestamptz; v_utc timestamp;
begin
  select * into a from fleet.jaa_auto for update;
  if not a.schedule_on or a.login_state <> 'ok' then return; end if;
  select last_at, next_at into v_last, v_next from fleet.jaa_auto_slots(now());
  -- The planned update is try 1.
  v_at := date_trunc('minute', now()) + case (select count(*) from fleet.jaa_auto_run where started_by = 'schedule' and started_at >= v_last)
    when 1 then interval '20 minutes' when 2 then interval '1 hour' end;
  -- The next planned update is about as soon: leave it to that one.
  if v_at is null or v_at > v_next - interval '10 minutes' then return; end if;
  if not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then return; end if;
  v_utc := v_at at time zone 'UTC';
  perform cron.schedule('jaa-gas-update-retry', to_char(v_utc, 'FMMI FMHH24 FMDD FMMM') || ' *', 'select private.jaa_gas_retry()');
  update fleet.jaa_auto set retry_at = v_at where id;
end $$;
revoke all on function private.jaa_gas_retry_plan() from public, anon, authenticated;

create or replace function public.jaa_auto_fail(p_run uuid, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare v_by text;
begin
  update fleet.jaa_auto_run set outcome = 'failed', finished_at = clock_timestamp(), reason = left(p_reason, 40)
  where id = p_run and outcome = 'running' returning started_by into v_by;
  if v_by = 'schedule' and p_reason in ('site_down', 'slow') then
    -- Planning another try never stops the failure from being recorded.
    begin perform private.jaa_gas_retry_plan();
    exception when others then raise log 'jaa_gas_retry_plan: %', sqlstate; end;
  end if;
end $$;
revoke all on function public.jaa_auto_fail(uuid, text) from public, anon, authenticated;
grant execute on function public.jaa_auto_fail(uuid, text) to service_role;

-- A new schedule, a new login, no login or a refused one: a try that was waiting goes too ('jaa-gas-update-%').
create or replace function private.jaa_gas_schedule() returns void
language plpgsql security definer set search_path to '' as $$
declare a fleet.jaa_auto; i int;
begin
  update fleet.jaa_auto set retry_at = null where retry_at is not null;
  if not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then return; end if;
  select * into a from fleet.jaa_auto;
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname like 'jaa-gas-update-%';
  if a.schedule_on and a.login_state in ('unchecked', 'ok') then
    for i in 1 .. cardinality(a.times) loop
      perform cron.schedule('jaa-gas-update-' || i, private.jaa_cron_line('{0,1,2,3,4,5,6}', a.times[i]), 'select private.invoke_jaa_gas_update()');
    end loop;
  end if;
end $$;
revoke all on function private.jaa_gas_schedule() from public, anon, authenticated;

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
    'retryAt', case when a.retry_at > now() and (select outcome from fleet.jaa_auto_run order by started_at desc limit 1) = 'failed' then a.retry_at end,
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
revoke all on function public.jaa_auto_overview() from public, anon, authenticated;
grant execute on function public.jaa_auto_overview() to service_role;

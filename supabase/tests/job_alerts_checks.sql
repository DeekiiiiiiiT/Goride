-- Checks for *_job_alerts.sql. Test copy only; everything is rolled back.
-- docker exec -i <db container> psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/job_alerts_checks.sql
begin isolation level repeatable read; -- the real jobs of this database keep running meanwhile

create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;

-- A clean start: no history, one weekly, one nightly and one every-minute job.
delete from net._http_response; delete from private.job_calls; delete from private.job_alerts;
delete from ledger.finance_doctor_runs; delete from ledger.finance_recon_runs;
create temp table t_jobs as select cron.schedule('t-minute', '* * * * *', 'select 1') as minute_job, cron.schedule('t-weekly', '0 1 * * 1', 'select private.invoke_petrojam_sync()') as weekly_job,
  (select jobid from cron.job where jobname = 'fleet-finance-doctor-nightly') as doctor_job, (select jobid from cron.job where jobname = 'fleet-finance-recon-nightly') as recon_job;
create sequence pg_temp.run_no start 9000000000;
create function pg_temp.begin_hour() returns void language sql as $$
  update private.job_watch_state set read_to_run = coalesce((select max(runid) from cron.job_run_details), 0), read_to_response = now() - interval '1 hour';
  delete from net._http_response;
$$;
create function pg_temp.ran(p_job bigint, p_status text, p_ago interval default '10 minutes', p_message text default '') returns void language sql as $$
  insert into cron.job_run_details (jobid, runid, command, status, return_message, start_time, end_time)
  select p_job, nextval('pg_temp.run_no'), (select command from cron.job where jobid = p_job), p_status, p_message, now() - p_ago, case when p_status <> 'running' then now() - p_ago end;
$$;
create function pg_temp.open_keys() returns text[] language sql as $$ select coalesce(array_agg(problem_key order by problem_key), '{}') from private.job_alerts where recovered_at is null $$;
create function pg_temp.scan_keys() returns text[] language sql as $$ select coalesce(array_agg(x->>'key' order by x->>'key'), '{}') from jsonb_array_elements(public.job_alerts_scan()) x $$;

-- ── jobs ──
select pg_temp.begin_hour();
select pg_temp.ran((select minute_job from t_jobs), s) from unnest(array['succeeded', 'succeeded', 'succeeded', 'failed']) s;
select pg_temp.check(pg_temp.scan_keys() = '{}', 'one blip of an every-minute job is quiet');
select pg_temp.begin_hour();
select pg_temp.ran((select minute_job from t_jobs), 'failed') from generate_series(1, 3);
select pg_temp.ran((select weekly_job from t_jobs), 'failed', '10 minutes', 'ERROR: no such table');
select pg_temp.check(pg_temp.scan_keys() = array['job:t-minute', 'job:t-weekly'], 'jobs that keep failing, and a rare job that failed once, are reported');
select pg_temp.check((select detail like '%no such table%' from private.job_alerts where problem_key = 'job:t-weekly'), 'with the reason');
select public.job_alerts_mark(id) from private.job_alerts where problem_key = 'job:t-minute';
select public.job_alerts_mark(id, 'offline') from private.job_alerts where problem_key = 'job:t-weekly';

-- ── once per problem; an unsent one is tried again ──
update private.job_alerts set tried_at = now() - interval '1 hour';
select pg_temp.begin_hour();
select pg_temp.ran((select minute_job from t_jobs), 'failed') from generate_series(1, 5);
select pg_temp.check(pg_temp.scan_keys() = array['job:t-weekly'], 'a sent alert is not sent again while it lasts; one that could not be sent is');
select pg_temp.check((select times_seen = 2 from private.job_alerts where problem_key = 'job:t-minute'), 'the lasting problem is counted');
select pg_temp.check((select last_error = 'offline' and tries = 2 and sent_at is null from private.job_alerts where problem_key = 'job:t-weekly'), 'and why it was not sent is on record');
select pg_temp.begin_hour();
select pg_temp.ran((select minute_job from t_jobs), 'succeeded');
select pg_temp.check(pg_temp.scan_keys() = '{}' and pg_temp.open_keys() = array['job:t-weekly'], 'it recovers when the job works again');
select pg_temp.begin_hour();
select pg_temp.ran((select minute_job from t_jobs), 'failed') from generate_series(1, 3);
select pg_temp.check(pg_temp.scan_keys() = array['job:t-minute'], 'and is reported again when it comes back');

-- ── a run that is still going is read next time ──
select pg_temp.begin_hour();
select pg_temp.ran((select weekly_job from t_jobs), 'running');
select pg_temp.ran((select weekly_job from t_jobs), 'succeeded');
select public.job_alerts_scan();
select pg_temp.check((select read_to_run from private.job_watch_state) < (select max(runid) - 1 from cron.job_run_details), 'the reader waits for a run that is still going');

-- ── calls ──
update cron.job_run_details set end_time = now(), status = 'succeeded' where end_time is null;
delete from private.job_alerts;
select pg_temp.begin_hour();
insert into private.job_calls (request_id, job) values (900001, 'evidence-cleanup');
insert into net._http_response (id, status_code, timed_out, error_msg, headers, content, created) values
  (900001, null, true, 'Timeout of 5000 ms reached', null, null, now() - interval '20 minutes'),
  (900002, 502, false, null, '{"X-Roam-Function":"fleet-toll-cron"}', '{"error":"x"}', now() - interval '20 minutes'),
  (900003, 200, false, null, '{"x-roam-function":"fleet-fuel-cron"}', '{}', now() - interval '20 minutes'),
  (900004, 500, false, null, '{}', '{}', now() - interval '20 minutes'),
  (900005, 500, false, null, '{"x-roam-function":"finance-doctor"}', '{}', now() - interval '20 minutes');
select pg_temp.check(pg_temp.scan_keys() = array['call:evidence-cleanup', 'call:fleet-toll-cron'], 'failed calls are named by the note or by the answer; one unnamed blip is quiet');
select pg_temp.begin_hour();
select pg_temp.ran((select weekly_job from t_jobs), 'succeeded', '21 minutes');
insert into net._http_response (id, status_code, timed_out, headers, content, created) values
  (900010, 200, false, '{"x-roam-function":"fleet-toll-cron"}', '{}', now() - interval '20 minutes'),
  (900011, 500, false, '{}', '{}', now() - interval '20 minutes');
select pg_temp.check(pg_temp.scan_keys() = array['maybe:t-weekly'], 'an unnamed failed call is tied to the rare job that ran just before it');
select pg_temp.check(pg_temp.open_keys() = array['call:evidence-cleanup', 'maybe:t-weekly'], 'a good answer ends the call problem');

-- ── nightly money checks ──
delete from private.job_alerts;
select pg_temp.begin_hour();
select pg_temp.ran((select doctor_job from t_jobs), 'succeeded', '40 minutes');
select pg_temp.check(pg_temp.scan_keys() = array['finance-doctor:run'], 'a check that started and saved nothing is reported');
insert into ledger.finance_doctor_runs (ok, blocking, report, ran_at) values (false, true, '{"problems":["C1: 2 cash payouts posted twice","C2: 1 trip tolls booked as a charge","C2: 1 trip tolls posted twice"]}', now() - interval '39 minutes');
select pg_temp.check(pg_temp.scan_keys() = array['finance-doctor:money:C1:', 'finance-doctor:money:C2:'], 'a red ledger check is reported, one alert per check');
select pg_temp.check(pg_temp.open_keys() = array['finance-doctor:money:C1:', 'finance-doctor:money:C2:'], 'and the missing run has recovered');
insert into ledger.finance_doctor_runs (ok, blocking, report) values (true, false, '{"problems":[]}');
insert into ledger.finance_recon_runs (ok, drift_count, details) values (false, 3, '[{"kind":"FUEL_X","severity":"critical"},{"kind":"FARE_Y","severity":"warning"},{"kind":"TOLL_Z","severity":"warning"}]');
select pg_temp.check(pg_temp.scan_keys() = array['finance-recon:drift:FUEL_X', 'finance-recon:drift:small'], 'week differences are reported: each serious kind, and the small ones together');
select pg_temp.check(pg_temp.open_keys() = array['finance-recon:drift:FUEL_X', 'finance-recon:drift:small'], 'a green ledger check ends its alerts');
insert into ledger.finance_recon_runs (ok, drift_count, details, ran_at) values (false, 0, '[{"kind":"RUN_FAILED","message":"column does not exist"}]', now() + interval '1 second');
select pg_temp.check(pg_temp.scan_keys() = array['finance-recon:run'], 'a crashed week check is reported');

-- ── the calls themselves ──
insert into private.fleet_ops_secrets (name, value) values ('fleet_cron_secret', 'not-a-real-secret') on conflict (name) do nothing;
create temp table t_calls as select 'finance-doctor' as job, private.invoke_finance_doctor() as id union all select 'finance-recon', private.invoke_finance_recon()
  union all select 'evidence-cleanup', private.invoke_evidence_cleanup() union all select 'fuel-period-job-sweep', private.invoke_fuel_period_job_sweep()
  union all select 'job-alerts', private.invoke_job_alerts();
select pg_temp.check(count(*) = 5 and min(q.timeout_milliseconds) >= 120000 and bool_and(c.job = t.job), 'job calls wait at least two minutes and are noted')
  from t_calls t join net.http_request_queue q on q.id = t.id join private.job_calls c on c.request_id = t.id;

-- ── schedules and access ──
select pg_temp.check(not exists (select 1 from cron.job where jobname = 'rush-trip-recon-daily'), 'the job with the empty address is gone');
select pg_temp.check((select count(*) from cron.job where jobname in ('pgss-daily-reset', 'ledger-io-snapshots-hourly', 'job-alerts-hourly') and active) = 3, 'the disk guards are still scheduled');
select pg_temp.check(not bool_or(has_function_privilege(r, p.oid, 'execute')), 'visitors and signed-in people cannot read or mark alerts')
  from pg_proc p cross join unnest(array['anon', 'authenticated']) r where p.proname in ('job_alerts_scan', 'job_alerts_mark', 'call_edge_job', 'invoke_job_alerts');
-- Live refuses an UPDATE or DELETE with no WHERE when it comes through the API, so the server functions may not have one.
select pg_temp.check(count(*) > 0 and bool_and(s ~* '\mwhere\M'), 'every update and delete in the alert functions says which rows')
  from pg_proc p cross join regexp_split_to_table(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), ';') s
  where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname in ('job_alerts_scan', 'job_alerts_mark', 'job_alert_set', 'job_alert_nightly_run')
    and s ~* '\m(update\s+[a-z_.]+\s+(as\s+)?([a-z_]+\s+)?set|delete\s+from)\M';

rollback;

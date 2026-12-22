/**
 * Keep the test copy's scheduled jobs on this computer.
 *
 * The migrations are live's, so the database functions that wake the edge functions
 * (`private.invoke_*`, `private.*_functions_url`, the new-order push trigger) contain the live
 * address. Migrations are never rewritten; after a start or a reset, the LOCAL copies of those
 * functions are pointed at the slot's own API instead.
 *
 * `kong` is the API gateway's name on every slot's own Docker network, so the same address always
 * means "this slot". (127.0.0.1 inside the database container is the database, not the API.)
 */
import { localSql } from './testcopyLocal.mjs';

const LOCAL_JOBS_ORIGIN = 'http://kong:8000';
/** Any hosted Supabase project, not only today's live one. */
const HOSTED = 'https?://[a-z0-9-]+\\.supabase\\.(co|in)';

/** Functions in our own schemas that still name a hosted project. */
const HOSTED_FUNCTIONS = `
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where p.prokind in ('f', 'p') and p.proname <> 'testcopy_keep_calls_local'
    and n.nspname not in ('pg_catalog', 'information_schema', 'extensions', 'net', 'cron')
    and p.prosrc ~* '${HOSTED}'`;

/** Jobs that wake an edge function. */
const CALLING_JOBS = "command ~* '(invoke_|vehicle_picture_minute_tick|net\\.http_)'";
/** Jobs that may still run with real outside keys: the fuel photo reader and its station checks. */
const REAL_KEY_JOBS = "('fuel-photo-read', 'station-check-release')";
/** Wakes the week calculator on Google Cloud; the test copy has no login for it, so it stays off. */
const NO_LOCAL_SERVER = "('recon-worker-wake')";

/**
 * Point every scheduled call at this slot. Safe to run again.
 * realKeys (TESTCOPY_REAL_KEYS=1): storage and AI are then LIVE services, so jobs that could delete
 * files or spend money by themselves are paused; the next normal start turns them on again.
 */
export function keepJobsLocal({ realKeys = false } = {}) {
  localSql(`
begin;
-- Safety net: whatever queues a call (a migration applied later puts the live address back), a call
-- to a hosted Supabase project is turned to this slot before it is sent.
create or replace function private.testcopy_keep_calls_local() returns trigger
language plpgsql set search_path to '' as $fn$
begin
  new.url := pg_catalog.regexp_replace(new.url, '^${HOSTED}', '${LOCAL_JOBS_ORIGIN}', 'i');
  return new;
end;
$fn$;
create or replace trigger testcopy_keep_calls_local
  before insert or update of url on net.http_request_queue
  for each row execute function private.testcopy_keep_calls_local();
update net.http_request_queue set url = url where url ~* '^${HOSTED}';

do $do$
declare f record;
begin
  for f in select p.oid ${HOSTED_FUNCTIONS} loop
    execute regexp_replace(pg_get_functiondef(f.oid), '${HOSTED}', '${LOCAL_JOBS_ORIGIN}', 'gi');
  end loop;
end;
$do$;
update private.fleet_ops_secrets
  set value = regexp_replace(value, '${HOSTED}', '${LOCAL_JOBS_ORIGIN}', 'i')
  where name = 'functions_base_url' and value ~* '${HOSTED}';
do $do$
begin
  perform cron.alter_job(jobid, active := ${realKeys ? `jobname in ${REAL_KEY_JOBS}` : `jobname not in ${NO_LOCAL_SERVER}`})
  from cron.job where ${CALLING_JOBS};
end;
$do$;
commit;`);
}

/** Rows for pnpm testcopy:check (read-only). */
export function jobChecks() {
  const count = (sql) => Number(localSql(sql));
  const fix = 'start the slot again (pnpm testcopy), which points its jobs at this computer';
  return [
    {
      rule: 'no database function names a hosted Supabase address',
      problems: count(`select count(*) ${HOSTED_FUNCTIONS};`),
      fix,
    },
    {
      rule: 'no scheduled job, saved address or waiting call names a hosted Supabase address',
      problems: count(`select (select count(*) from cron.job where command ~* '${HOSTED}')
        + (select count(*) from private.fleet_ops_secrets where name = 'functions_base_url' and value ~* '${HOSTED}')
        + (select count(*) from net.http_request_queue where url ~* '${HOSTED}');`),
      fix,
    },
    {
      rule: 'the guard that turns calls to live back to this computer is on',
      problems: count(`select 1 - count(*) from pg_trigger
        where tgrelid = 'net.http_request_queue'::regclass and tgname = 'testcopy_keep_calls_local' and tgenabled in ('O', 'A');`),
      fix,
    },
  ];
}

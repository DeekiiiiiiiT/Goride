/**
 * Opens an unlocked copy inside a sealed local container: no network, scheduled jobs off.
 * Used by the checks (fake data) and by the practice restore (docs/plans/nightly-backup.md, Phase 3).
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export function docker(args, options = {}) {
  const r = spawnSync('docker', args, { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, ...options });
  if (r.status !== 0 && !options.allowFail) throw new Error(`docker ${args[0]} failed: ${(r.stderr || '').trim().slice(-600)}`);
  return r;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Starts an empty Supabase database that can reach nothing. The caller removes it. */
export async function sealedDatabase(name, image) {
  docker(['run', '-d', '--name', name, '--network', 'none', '-e', 'POSTGRES_PASSWORD=sealed-local-only', image,
    'postgres', '-c', 'config_file=/etc/postgresql/postgresql.conf', '-c', 'cron.launch_active_jobs=off']);
  // The image starts, sets itself up, and restarts: wait for the second "ready".
  for (let i = 0; i < 90; i++) {
    const log = docker(['logs', name], { allowFail: true });
    if (`${log.stdout}${log.stderr}`.split('database system is ready to accept connections').length > 2) return;
    await wait(1000);
  }
  throw new Error('the sealed database did not start');
}

export function sql(container, query, db = 'postgres') {
  return docker(['exec', '-i', '-e', 'PGPASSWORD=sealed-local-only', container, 'psql', '-h', '127.0.0.1', '-U', 'supabase_admin', '-d', db, '-XqAt', '-v', 'ON_ERROR_STOP=1'], { input: query }).stdout.trim();
}

/** Replaces the container's empty database with the copy. Returns the errors pg_restore reported. */
export function restoreInto(container, dumpPath, rolesPath, extrasPath) {
  docker(['cp', dumpPath, `${container}:/tmp/database.dump`]);
  docker(['cp', rolesPath, `${container}:/tmp/roles.sql`]);
  const exec = (args) => docker(['exec', '-e', 'PGPASSWORD=sealed-local-only', container, ...args], { allowFail: true });
  // Supabase's own roles are already there, so "already exists" is expected here.
  exec(['psql', '-h', '127.0.0.1', '-U', 'supabase_admin', '-d', 'template1', '-Xq', '-f', '/tmp/roles.sql']);
  sql(container, 'drop database postgres with (force);', 'template1');
  sql(container, 'create database postgres template template0;', 'template1');
  const r = exec(['pg_restore', '-h', '127.0.0.1', '-U', 'supabase_admin', '-d', 'postgres', '-j', '4', '/tmp/database.dump']);
  putBackQueues(container, JSON.parse(readFileSync(extrasPath, 'utf8')));
  return (r.stderr || '').split('\n').filter((l) => l.includes('error:'));
}

/** The job queues: make any that are missing, list the rest, then put their waiting work back. */
function putBackQueues(container, extras) {
  const quoted = (v) => `'${JSON.stringify(v).replaceAll("'", "''")}'`;
  const { 'pgmq.meta': queues = [], ...tables } = extras;
  const lines = [];
  for (const q of queues) {
    if (!/^[a-z0-9_]+$/.test(q.queue_name)) throw new Error('unexpected queue name in the copy');
    lines.push(`select pgmq.create('${q.queue_name}') where to_regclass('pgmq.q_${q.queue_name}') is null;`);
    lines.push(`insert into pgmq.meta select * from json_populate_record(null::pgmq.meta, ${quoted(q)}) on conflict do nothing;`);
  }
  for (const [table, rows] of Object.entries(tables)) {
    if (!rows.length) continue;
    lines.push(`insert into ${table} overriding system value select * from json_populate_recordset(null::${table}, ${quoted(rows)});`);
    if (table.startsWith('pgmq.q_')) lines.push(`select setval(pg_get_serial_sequence('${table}', 'msg_id'), (select max(msg_id) from ${table}));`);
  }
  if (lines.length) sql(container, lines.join('\n'));
}

/** What must be the same on both sides, as one comparable object. Extensions bring their own parts, so those are left out. */
export const FINGERPRINT = `
select json_build_object(
  'accounts', (select count(*) from auth.users),
  'rules', (select count(*) from pg_policies),
  'jobs', (select count(*) from cron.job),
  'functions', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
    and not exists (select 1 from pg_depend d where d.deptype = 'e' and d.objid = p.oid)),
  'triggers', (select count(*) from pg_trigger t where not tgisinternal and not exists (select 1 from pg_depend d where d.deptype = 'e' and d.objid = t.tgrelid)),
  'rows', (select json_object_agg(t, n order by t) from (
    select format('%I.%I', n.nspname, c.relname) t,
      (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text::bigint n
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
      and format('%I.%I', n.nspname, c.relname) not in ('net._http_response', 'net.http_request_queue', 'cron.job_run_details')) x)
);`;

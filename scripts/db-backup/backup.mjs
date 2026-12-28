#!/usr/bin/env node
/**
 * Nightly backup job (docs/plans/nightly-backup.md). Runs in Google Cloud as a Cloud Run job.
 *
 * Copies the database, checks the copy, locks it with age for the owner's two keys, and stores it in
 * the separate backup account. It can lock a backup but not open one, and it never deletes anything.
 *
 * Settings (secrets come from Secret Manager; a missing one stops the run by name):
 *   PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSSLROOTCERT   the read-only login
 *   BACKUP_AGE_RECIPIENTS      public keys, comma separated: main and spare
 *   BACKUP_S3_ENDPOINT BACKUP_BUCKET BACKUP_ACCESS_KEY_ID BACKUP_SECRET_ACCESS_KEY
 *   SENTRY_CRON_URL            check-in address; required, because silence must be noticed
 *   FILES_BUCKETS              live file buckets to copy, comma separated. Empty: database only
 *   FILES_S3_ENDPOINT FILES_ACCESS_KEY_ID FILES_SECRET_ACCESS_KEY   read-only key for those
 *   BACKUP_SETTINGS BACKUP_STORAGE_KEY   any of the above grouped as JSON, to use fewer secrets
 *   BACKUP_ALLOW_SMALLER=1     accept one copy that is much smaller, after a planned clean-up
 *   BACKUP_RETRY_SECONDS       wait before the one retry (default 600)
 *   BACKUP_LOCK_WAIT           how long to wait for a table someone is changing (default 60s)
 */
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Bucket } from './s3.mjs';
import { EXTENSION_ROWS, LOG_TABLES, missingTables, nameFor, newestNote, plannedFiles, redact, tooSmall } from './rules.mjs';

const REQUIRED = [
  'PGHOST', 'PGPORT', 'PGUSER', 'PGPASSWORD', 'PGDATABASE', 'PGSSLMODE', 'BACKUP_AGE_RECIPIENTS', 'BACKUP_S3_ENDPOINT',
  'BACKUP_BUCKET', 'BACKUP_ACCESS_KEY_ID', 'BACKUP_SECRET_ACCESS_KEY', 'SENTRY_CRON_URL',
];
const FILES_REQUIRED = ['FILES_S3_ENDPOINT', 'FILES_ACCESS_KEY_ID', 'FILES_SECRET_ACCESS_KEY'];
const env = { ...group('BACKUP_SETTINGS'), ...group('BACKUP_STORAGE_KEY'), ...process.env };
const secrets = ['PGPASSWORD', 'BACKUP_SECRET_ACCESS_KEY', 'FILES_SECRET_ACCESS_KEY', 'SENTRY_CRON_URL'].map((n) => env[n]);
/** Never repeats the text: it can hold a key. */
function group(name) {
  try {
    return JSON.parse(process.env[name] || '{}');
  } catch {
    console.error(`${name} is not valid JSON`);
    return {};
  }
}
const say = (message) => console.log(redact(message, secrets));

/** Children get only what they need; no storage keys. */
const childEnv = Object.fromEntries(
  Object.entries(env).filter(([k]) => /^(PG[A-Z]+|PATH|HOME|LANG|TMPDIR)$/.test(k)),
);

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8').on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err = (err + d).slice(-200_000)));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${cmd} failed: ${reason(err)}`))));
  });
}

/** The error lines only: pg_dump repeats its whole command, which hides the reason. */
function reason(text) {
  const lines = text.trim().split('\n');
  const errors = lines.filter((l) => /error|fatal/i.test(l) && !l.includes('Command was'));
  return (errors.length ? errors : lines.slice(-2)).map((l) => l.slice(0, 200)).join(' | ');
}

async function sha256(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

/** One run at a time: a database lock that lasts as long as this connection. Null when another run has it. */
function takeTurn() {
  return new Promise((resolve, reject) => {
    const child = spawn('psql', ['-XqAt', '-v', 'ON_ERROR_STOP=1'], { env: childEnv, stdio: ['pipe', 'pipe', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => (err = (err + d).slice(-500)));
    child.stdin.on('error', () => {});
    child.on('error', reject);
    child.on('close', () => reject(new Error(`could not open the database: ${err.trim()}`)));
    child.stdout.once('data', (d) => {
      const release = () => child.stdin.end();
      if (String(d).trim() === 't') return resolve(release);
      release();
      resolve(null);
    });
    child.stdin.write("select pg_try_advisory_lock(hashtext('roam-nightly-backup'));\n");
  });
}

const checkInId = randomUUID();
/** Sentry being down must not stop a backup; a missing "ok" raises the alarm by itself. */
async function tellSentry(status) {
  try {
    const url = new URL(env.SENTRY_CRON_URL);
    url.searchParams.set('status', status);
    url.searchParams.set('check_in_id', checkInId);
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) say(`Alarm service answered ${res.status} to "${status}".`);
  } catch {
    say(`Alarm service could not be reached for "${status}".`);
  }
}

/** Main and spare. With one key only, losing it would lose every backup. */
function recipients() {
  const keys = [...new Set(env.BACKUP_AGE_RECIPIENTS.split(',').map((s) => s.trim()).filter(Boolean))];
  if (keys.length < 2) throw new Error('BACKUP_AGE_RECIPIENTS needs two different keys: main and spare');
  return keys.flatMap((k) => ['-r', k]);
}

async function lockAndStore(bucket, key, path) {
  const locked = `${path}.age`;
  await run('age', [...recipients(), '-o', locked, path]);
  const hash = await sha256(locked);
  await bucket.putFile(key, locked, hash);
  const { size } = await stat(locked);
  await rm(locked);
  return { key, bytes: size, sha256: hash };
}

async function backUpDatabase(bucket, dir) {
  const at = new Date();
  const dump = join(dir, 'database.dump');
  const roles = join(dir, 'roles.sql');
  await run('pg_dump', ['-Fc', `--lock-wait-timeout=${env.BACKUP_LOCK_WAIT || '60s'}`, ...LOG_TABLES.map((t) => `--exclude-table-data=${t}`), '-f', dump]);
  await run('pg_dumpall', ['--roles-only', '--no-role-passwords', '-f', roles]);
  // pg_dump leaves out rows kept in an extension's own tables (the job queues). Keep them beside it.
  const extras = join(dir, 'extension-rows.json');
  await writeFile(extras, await run('psql', ['-XqAt', '-v', 'ON_ERROR_STOP=1', '-c', EXTENSION_ROWS]));

  const contents = await run('pg_restore', ['--list', dump]);
  const missing = missingTables(contents);
  if (missing.length) throw new Error(`the copy is missing ${missing.join(', ')}`);
  // The list is only the front of the file; this reads every row, so a damaged copy is caught here.
  await run('pg_restore', ['-f', '/dev/null', dump]);
  const { size } = await stat(dump);
  const last = await newestNote(bucket);
  if (tooSmall(size, last?.dumpBytes) && env.BACKUP_ALLOW_SMALLER !== '1') {
    throw new Error(`the copy is ${size} bytes, far below the last good one (${last.dumpBytes})`);
  }

  const version = (await run('psql', ['-XqAtc', 'show server_version'])).trim();
  const tables = (contents.match(/ TABLE DATA /g) ?? []).length;
  const store = async (folder) => {
    const files = [
      await lockAndStore(bucket, `${folder}/database.dump.age`, dump),
      await lockAndStore(bucket, `${folder}/roles.sql.age`, roles),
      await lockAndStore(bucket, `${folder}/extension-rows.json.age`, extras),
    ];
    // The note goes last: a folder without one is an unfinished copy and never counts.
    await bucket.putText(`${folder}/note.json`, JSON.stringify({ madeAt: at.toISOString(), postgres: version, tables, dumpBytes: size, files }, null, 2));
  };
  const { daily, monthly, monthPrefix } = nameFor(at);
  await store(daily);
  const haveMonth = (await bucket.list(monthPrefix)).some((o) => o.key.endsWith('/note.json'));
  if (!haveMonth) await store(monthly);
  say(`Database stored: ${size} bytes, ${tables} tables${haveMonth ? '' : ', and kept as this month\'s copy'}.`);
}

/** Every file once a month into a new folder, then only what is new or changed. */
async function backUpFiles(bucket, dir) {
  const month = new Date().toISOString().slice(0, 7);
  let copied = 0;
  const failures = [];
  for (const name of env.FILES_BUCKETS.split(',').map((s) => s.trim()).filter(Boolean)) {
    const live = new Bucket({ endpoint: env.FILES_S3_ENDPOINT, bucket: name, accessKeyId: env.FILES_ACCESS_KEY_ID, secretAccessKey: env.FILES_SECRET_ACCESS_KEY });
    const prefix = `files/${month}/${name}/`;
    let todo = plannedFiles(await live.list(), await bucket.list(prefix), prefix);
    const worker = async (n) => {
      for (let item = todo.shift(); item; item = todo.shift()) {
        const path = join(dir, `file-${n}`);
        try {
          await live.getFile(item.from, path);
          await lockAndStore(bucket, item.to, path);
          copied += 1;
        } catch (error) {
          // Deleted in the app since the list was made: nothing to keep. Anything else must not stop the other files.
          if (error.status !== 404) failures.push(error.message);
        } finally {
          await rm(path, { force: true });
          await rm(`${path}.age`, { force: true });
        }
      }
    };
    // The job's disk is its memory: small files four at a time, large ones alone.
    const large = todo.filter((f) => f.size > 50_000_000);
    todo = todo.filter((f) => f.size <= 50_000_000);
    await Promise.all([0, 1, 2, 3].map(worker));
    todo = large;
    await worker(0);
  }
  say(`Files stored: ${copied} new or changed.`);
  if (failures.length) throw new Error(`${failures.length} files could not be copied, first: ${failures[0]}`);
}

async function withRetry(label, work) {
  for (let attempt = 1; ; attempt++) {
    const dir = await mkdtemp(join(tmpdir(), 'backup-'));
    try {
      return await work(dir);
    } catch (error) {
      say(`${label}, try ${attempt}: ${error.message}`);
      if (attempt === 2) throw error;
      await new Promise((r) => setTimeout(r, Number(env.BACKUP_RETRY_SECONDS || 600) * 1000));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}

async function main() {
  const needed = env.FILES_BUCKETS ? [...REQUIRED, ...FILES_REQUIRED] : REQUIRED;
  const missing = needed.filter((n) => !env[n]?.trim());
  if (missing.length) {
    if (env.SENTRY_CRON_URL) await tellSentry('error');
    throw new Error(`Missing setting: ${missing.join(', ')}`);
  }
  let release;
  try {
    recipients();
    release = await withRetry('Database sign-in', takeTurn);
    if (!release) return say('Another backup is running. Nothing to do.');
    await tellSentry('in_progress');
    const bucket = new Bucket({ endpoint: env.BACKUP_S3_ENDPOINT, bucket: env.BACKUP_BUCKET, accessKeyId: env.BACKUP_ACCESS_KEY_ID, secretAccessKey: env.BACKUP_SECRET_ACCESS_KEY });
    await withRetry('Database copy', (dir) => backUpDatabase(bucket, dir));
    if (env.FILES_BUCKETS) await withRetry('File copy', (dir) => backUpFiles(bucket, dir));
    await tellSentry('ok');
  } catch (error) {
    await tellSentry('error');
    throw error;
  } finally {
    release?.();
  }
}

main().catch((error) => {
  say(`BACKUP FAILED: ${error.message}`);
  process.exitCode = 1;
});
